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

-- ── t_mp: dreptul MP-ului + status + „ajutat de” ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z1'); s record;
BEGIN
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9203, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- neprezent nicaieri
  UPDATE public.instruiri_proiect_setari SET ajutor_permis_employee_id = 9202 WHERE proiect_id = p1;
  BEGIN UPDATE public.instruiri_proiect_setari SET nr_pv = 77 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT * INTO s FROM public.fn_instruiri_semnatura_status(z) WHERE employee_id = 9202;
  IF NOT FOUND OR s.are_activa OR s.asteptare_id IS NOT NULL THEN RAISE EXCEPTION 't_mp: status initial'; END IF;
  BEGIN PERFORM public.fn_instruiri_semnatura_status((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'z2')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege OR no_data_found THEN NULL; END;
  RAISE NOTICE 't_mp ok';
END $t$;

-- ── t_srv: ce face functia publică (service_role = aici rolul postgres, EXECUTE explicit) ──
RESET ROLE;
DO $t$
DECLARE tok text := (SELECT v FROM ir_fix WHERE k = 'token1'); h text := encode(sha256(convert_to((SELECT v FROM ir_fix WHERE k = 'token1'), 'UTF8')), 'hex'); id1 bigint; id2 bigint; a bigint; n int; i int; hh text;
BEGIN
  -- valideaza: doar citire; necunoscut / invalid = NULL
  IF public.fn_instruiri_invitatie_valideaza(h) IS DISTINCT FROM 9202 THEN RAISE EXCEPTION 't_srv: valideaza'; END IF;
  IF public.fn_instruiri_invitatie_valideaza(h) IS DISTINCT FROM 9202 THEN RAISE EXCEPTION 't_srv: valideaza nu consuma'; END IF;
  IF public.fn_instruiri_invitatie_valideaza(repeat('0', 64)) IS NOT NULL OR public.fn_instruiri_invitatie_valideaza('xyz') IS NOT NULL OR public.fn_instruiri_invitatie_valideaza(NULL) IS NOT NULL THEN RAISE EXCEPTION 't_srv: token necunoscut'; END IF;
  -- depune: cale / dimensiuni invalide = EXCEPTIE si tokenul ramane NECONSUMAT (tranzactia se anuleaza)
  FOR i IN 1..8 LOOP
    BEGIN PERFORM public.fn_instruiri_semnatura_depune(h, (ARRAY['9203/2026-12-14_abcdef12.png', '9202/../x/2026-12-14_abcdef12.png', '9202/2026-12-14_ABCDEF12.png', '9202/2026-12-14_abcdef12.jpg', '9202/2026-12-14_abc.png', '/9202/2026-12-14_abcdef12.png', '9202/2026-12-14_abcdef12.png/x', NULL])[i], 5000, 600, 200); RAISE EXCEPTION 'cale % trebuia refuzata', i; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  FOR i IN 1..8 LOOP
    BEGIN PERFORM public.fn_instruiri_semnatura_depune(h, '9202/2026-12-14_abcdef12.png', (ARRAY[50, 400000, NULL, 5000, 5000, 5000, 5000, 5000])[i], (ARRAY[600, 600, 600, 100, 3000, 600, 600, NULL])[i], (ARRAY[200, 200, 200, 200, 200, 30, 900, 200])[i]); RAISE EXCEPTION 'dimensiune % trebuia refuzata', i; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  IF public.fn_instruiri_invitatie_valideaza(h) IS DISTINCT FROM 9202 THEN RAISE EXCEPTION 't_srv: tokenul s-a consumat desi depunerea a esuat'; END IF;
  -- depune valid: consum + rand in asteptare legat de invitatie
  id1 := public.fn_instruiri_semnatura_depune(h, '9202/2026-12-14_abcdef12.png', 5000, 600, 200);
  IF id1 IS NULL OR NOT EXISTS (SELECT 1 FROM public.instruiri_semnatura_asteptare a JOIN public.instruiri_semnatura_invitatii i ON i.id = a.invitatie_id
                                 WHERE a.id = id1 AND a.stare = 'asteptare' AND a.employee_id = 9202 AND i.token_hash = h AND i.folosit_la IS NOT NULL) THEN RAISE EXCEPTION 't_srv: depunere'; END IF;
  IF public.fn_instruiri_semnatura_depune(h, '9202/2026-12-14_abcdef99.png', 5000, 600, 200) IS NOT NULL THEN RAISE EXCEPTION 't_srv: a doua folosire'; END IF;
  IF public.fn_instruiri_invitatie_valideaza(h) IS NOT NULL THEN RAISE EXCEPTION 't_srv: token folosit inca valid'; END IF;
  IF public.fn_instruiri_semnatura_depune(repeat('0', 64), '9202/2026-12-14_abcdef12.png', 5000, 600, 200) IS NOT NULL OR public.fn_instruiri_semnatura_depune(NULL, 'x', 1, 1, 1) IS NOT NULL THEN RAISE EXCEPTION 't_srv: token necunoscut la depunere'; END IF;
  -- expirat
  UPDATE public.instruiri_semnatura_invitatii SET creat_la = now() - interval '3 days', expira_la = now() - interval '1 day' WHERE id = (SELECT min(id) FROM public.instruiri_semnatura_invitatii WHERE folosit_la IS NULL);
  hh := (SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE expira_la < now());
  IF public.fn_instruiri_invitatie_valideaza(hh) IS NOT NULL OR public.fn_instruiri_semnatura_depune(hh, '9202/2026-12-14_abcdef12.png', 5000, 600, 200) IS NOT NULL THEN RAISE EXCEPTION 't_srv: expirat'; END IF;
  -- o semnatura noua inlocuieste pe cea in asteptare (un singur „asteptare” pe om)
  hh := (SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE folosit_la IS NULL AND expira_la > now() ORDER BY id LIMIT 1);
  id2 := public.fn_instruiri_semnatura_depune(hh, '9202/2026-12-15_abcdef34.png', 6000, 700, 220);
  IF id2 IS NULL OR (SELECT stare FROM public.instruiri_semnatura_asteptare WHERE id = id1) <> 'inlocuita' OR (SELECT count(*) FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9202 AND stare = 'asteptare') <> 1 THEN RAISE EXCEPTION 't_srv: inlocuire'; END IF;
  INSERT INTO ir_fix VALUES ('ast_veche', id1::text), ('ast_noua', id2::text);
  -- limita de rata ATOMICA: 8 / token, 30 / IP, 300 global, in 10 minute; peste limita nu se mai scrie nimic
  hh := repeat('a', 64);
  FOR i IN 1..8 LOOP a := public.fn_instruiri_semnatura_admite(repeat('b', 64), hh); IF a IS NULL THEN RAISE EXCEPTION 't_srv: admitere % sub limita token', i; END IF; PERFORM public.fn_instruiri_semnatura_rezultat(a, 'token'); END LOOP;
  IF public.fn_instruiri_semnatura_admite(repeat('b', 64), hh) IS NOT NULL THEN RAISE EXCEPTION 't_srv: a 9-a pe token'; END IF;
  IF (SELECT count(*) FROM public.instruiri_semnatura_incercari WHERE token_hash = hh) <> 8 THEN RAISE EXCEPTION 't_srv: peste limita nu se scrie'; END IF;
  IF public.fn_instruiri_semnatura_admite(repeat('c', 64), repeat('d', 64)) IS NULL THEN RAISE EXCEPTION 't_srv: alt IP + alt token'; END IF;
  FOR i IN 1..29 LOOP IF public.fn_instruiri_semnatura_admite(repeat('e', 64), NULL) IS NULL THEN RAISE EXCEPTION 't_srv: IP sub limita %', i; END IF; END LOOP;
  IF public.fn_instruiri_semnatura_admite(repeat('e', 64), NULL) IS NULL THEN RAISE EXCEPTION 't_srv: a 30-a pe IP trebuia admisa'; END IF;
  IF public.fn_instruiri_semnatura_admite(repeat('e', 64), NULL) IS NOT NULL THEN RAISE EXCEPTION 't_srv: a 31-a pe IP'; END IF;
  IF public.fn_instruiri_semnatura_admite('zz', NULL) IS NOT NULL OR public.fn_instruiri_semnatura_admite(NULL, NULL) IS NOT NULL OR public.fn_instruiri_semnatura_admite(repeat('f', 64), 'nu-e-hash') IS NOT NULL THEN RAISE EXCEPTION 't_srv: hash invalid / NULL'; END IF;
  UPDATE public.instruiri_semnatura_incercari SET la = now() - interval '11 minutes';
  IF public.fn_instruiri_semnatura_admite(repeat('b', 64), hh) IS NULL OR public.fn_instruiri_semnatura_admite(repeat('e', 64), NULL) IS NULL THEN RAISE EXCEPTION 't_srv: fereastra de 10 minute'; END IF;
  INSERT INTO public.instruiri_semnatura_incercari (ip_hash) SELECT repeat('9', 64) FROM generate_series(1, 300);   -- global
  IF public.fn_instruiri_semnatura_admite(repeat('7', 64), NULL) IS NOT NULL THEN RAISE EXCEPTION 't_srv: limita globala'; END IF;
  DELETE FROM public.instruiri_semnatura_incercari;
  BEGIN PERFORM public.fn_instruiri_semnatura_rezultat(1, 'altceva'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  RAISE NOTICE 't_srv ok';
END $t$;

-- ── t_confirma: confirmarea umană, legată de rândul EXACT previzualizat ──
INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ, observatii) VALUES (9202, '9202/veche.png', 'veche.png', true, 'incarcata de HR');
-- un rând HR obisnuit, inactiv, cu un text care SEAMANA cu marcajul vechi: NU trebuie confundat cu o semnatura venita prin link
INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ, observatii) VALUES (9202, '9202/falsa.png', 'falsa.png', false, 'instruiri-link: în așteptare confirmare');
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE noua bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'ast_noua');
BEGIN
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(noua); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- viewer pe alt proiect
  BEGIN PERFORM public.fn_instruiri_semnatura_respinge(noua); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_confirma (neautorizat) ok';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z1'); veche bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'ast_veche'); noua bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'ast_noua'); s record;
BEGIN
  SELECT * INTO s FROM public.fn_instruiri_semnatura_status(z) WHERE employee_id = 9202;
  IF NOT s.are_activa OR s.asteptare_id IS DISTINCT FROM noua THEN RAISE EXCEPTION 't_confirma: status (activa %, asteptare %)', s.are_activa, s.asteptare_id; END IF;   -- rândul HR „fals” nu se vede ca in asteptare
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(veche); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- cea veche (inlocuita) nu se mai poate confirma
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(-5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(NULL); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.fn_instruiri_semnatura_confirma(noua);
  RESET ROLE;
  IF (SELECT stare FROM public.instruiri_semnatura_asteptare WHERE id = noua) <> 'confirmata' OR (SELECT decis_de FROM public.instruiri_semnatura_asteptare WHERE id = noua) <> 'f0000000-0000-4000-8000-00000000000b'::uuid THEN RAISE EXCEPTION 't_confirma: stare'; END IF;
  IF (SELECT activ FROM public.hr_semnaturi_electronice WHERE fisier_path = '9202/veche.png') IS NOT FALSE OR (SELECT count(*) FROM public.hr_semnaturi_electronice WHERE employee_id = 9202 AND activ AND deleted_at IS NULL) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.hr_semnaturi_electronice WHERE fisier_path = '9202/2026-12-15_abcdef34.png' AND activ AND observatii LIKE 'instruiri-link #%confirmata de f0000000-0000-4000-8000-00000000000b%' AND uploadat_de = 'f0000000-0000-4000-8000-00000000000b')
     OR (SELECT activ FROM public.hr_semnaturi_electronice WHERE fisier_path = '9202/falsa.png') IS NOT FALSE THEN RAISE EXCEPTION 't_confirma: hr dupa confirmare'; END IF;
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(noua); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- a doua oara
  RAISE NOTICE 't_confirma ok';
END $t$;

-- ── t_versiune: între previzualizare și confirmare vine o semnătură NOUĂ → confirmarea celei previzualizate refuză; apoi respingere ──
RESET ROLE;
DO $t$
DECLARE hh text; r jsonb; a bigint; b bigint;
BEGIN
  hh := (SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE folosit_la IS NULL AND expira_la > now() ORDER BY id LIMIT 1);
  a := public.fn_instruiri_semnatura_depune(hh, '9202/2026-12-16_abcdef56.png', 6000, 700, 220);
  INSERT INTO ir_fix VALUES ('prev', a::text);
  hh := (SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE folosit_la IS NULL AND expira_la > now() ORDER BY id LIMIT 1);
  b := public.fn_instruiri_semnatura_depune(hh, '9202/2026-12-16_abcdef78.png', 6000, 700, 220);
  INSERT INTO ir_fix VALUES ('nou', b::text);
END $t$;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE prev bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'prev'); nou bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'nou');
BEGIN
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(prev); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- operatorul a vazut „prev”, dar acum e „nou”
  PERFORM public.fn_instruiri_semnatura_respinge(nou);
  BEGIN PERFORM public.fn_instruiri_semnatura_respinge(nou); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 't_versiune ok';
END $t$;

-- ── t_privilegii: functiile pentru service_role / interne nu pot fi chemate de clienti; tabelele noi nu se ating; anon nimic ──
DO $t$ BEGIN
  BEGIN PERFORM public.fn_instruiri_semnatura_admite(repeat('a', 64), NULL); RAISE EXCEPTION 'admite'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_rezultat(1, 'ok'); RAISE EXCEPTION 'rezultat'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_valideaza(repeat('0', 64)); RAISE EXCEPTION 'valideaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_depune(repeat('0', 64), '9202/2026-12-14_abcdef12.png', 5000, 600, 200); RAISE EXCEPTION 'depune'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_poate_semnatura(9202); RAISE EXCEPTION 'poate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_semnatura_incercari; RAISE EXCEPTION 'jurnal'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_semnatura_asteptare; RAISE EXCEPTION 'asteptare select'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_semnatura_asteptare (employee_id, invitatie_id, fisier_path, fisier_size_bytes, width_px, height_px) VALUES (9202, 1, 'x', 1, 1, 1); RAISE EXCEPTION 'asteptare insert'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ) VALUES (9202, 'x', 'x', true); RAISE EXCEPTION 'hr direct'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_privilegii ok';
END $t$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $t$ BEGIN
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'telefon'); RAISE EXCEPTION 'anon creeaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_depune(repeat('0', 64), 'x', 1, 1, 1); RAISE EXCEPTION 'anon depune'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_status(1); RAISE EXCEPTION 'anon status'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_anon ok';
END $t$;
RESET ROLE;
ROLLBACK;
