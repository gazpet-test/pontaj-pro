-- DRY 20270226a_instruiri_trimitere_nas: se ruleaza DUPA aplicarea migrarii (peste 20270225a), intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -v ON_ERROR_STOP=1 -f, ca superuser). Conturi SINTETICE: a = owner, b = MP (editor DOAR pe P1), c = fara drept. Zi de test: luni 2027-03-15 (EET, UTC+2).
BEGIN;
CREATE TEMP TABLE ir_fix (k text PRIMARY KEY, v text);
GRANT ALL ON ir_fix TO PUBLIC;
DO $fix$
DECLARE v bigint; z bigint;
BEGIN
  INSERT INTO public.employees (id, name, department, active) VALUES (9501, 'TR MP', 'Executie', true), (9502, 'TR SEF', 'Executie', true), (9503, 'TR OM', 'Executie', true);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000a1'), ('f0000000-0000-4000-8000-0000000000b1'), ('f0000000-0000-4000-8000-0000000000c1') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role, email) VALUES ('f0000000-0000-4000-8000-0000000000a1', true, NULL, 'teren', 'owner@test.ro'),
    ('f0000000-0000-4000-8000-0000000000b1', false, 9501, 'teren', ' MP@Test.ro '), ('f0000000-0000-4000-8000-0000000000c1', false, 9502, 'teren', 'sef@test.ro')
    ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role, email = EXCLUDED.email;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id, sef_santier_employee_id) VALUES ('TR-P1', 'Trimitere P1', 9501, 9502) RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p1', v::text);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000000b1', v, 'editor');
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES (v, true);
END $fix$;

-- dosar confirmat luni 15.03.2027 (prin RPC-urile reale, ca MP)
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000b1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; h text;
BEGIN
  z := public.fn_instruiri_zi_deschide(p1, DATE '2027-03-15'); INSERT INTO ir_fix VALUES ('z', z::text);
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9503,"tronson_cod":"T1","echipa":"A"}]'::jsonb, true);
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb);
  PERFORM public.fn_instruiri_rezerva_numere(z);
  h := encode(sha256(convert_to('9503:2:T1:1:A', 'UTF8')), 'hex');
  PERFORM public.fn_instruiri_confirma_zi(z, p1::text || '/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', h);
END $t$;
RESET ROLE;
UPDATE public.instruiri_zi SET confirmat_la = TIMESTAMPTZ '2027-03-15 08:00:00+02' WHERE id = (SELECT v::bigint FROM ir_fix WHERE k = 'z');

-- ── ferestrele de trimitere (ca service_role) ──
DO $t$
DECLARE z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z'); r record; n int;
BEGIN
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-15 08:04:59+02'); IF n <> 0 THEN RAISE EXCEPTION 'trimitere: inainte de 5 minute'; END IF;
  SELECT * INTO r FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-15 08:05:00+02');
  IF NOT FOUND OR r.zi_id <> z OR NOT r.cale_ok OR r.destinatari <> ARRAY['mp@test.ro', 'sef@test.ro'] OR r.lipsa <> ARRAY[]::text[] THEN RAISE EXCEPTION 'trimitere: la 5 minute (destinatari normalizati, cale ok, nimic lipsa): %', r; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-15 08:59:59+02'); IF n <> 1 THEN RAISE EXCEPTION 'trimitere: 08:59:59 trebuie inca permis'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-15 09:00:00+02'); IF n <> 0 THEN RAISE EXCEPTION 'trimitere: NICIODATA de la 09:00'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-16 08:30:00+02'); IF n <> 0 THEN RAISE EXCEPTION 'trimitere: alta zi'; END IF;
  -- vara (EEST, UTC+3): 08:30 locale = 05:30 UTC; dosar de vara confirmat la 08:00 locale; 08:59 locale permis, 09:00 locale nu
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z, TIMESTAMPTZ '2027-03-15 09:00:00+02')) THEN RAISE EXCEPTION 'revendicare dupa 09:00'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z, TIMESTAMPTZ '2027-03-15 08:04:00+02')) THEN RAISE EXCEPTION 'revendicare inainte de 5 minute'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z, TIMESTAMPTZ '2027-03-15 08:10:00+02')) THEN RAISE EXCEPTION 'revendicare valida respinsa'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z, TIMESTAMPTZ '2027-03-15 08:10:00+02')) THEN RAISE EXCEPTION 'a doua revendicare trebuia refuzata'; END IF;
  IF (SELECT count(*) FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-15 08:10:00+02')) <> 0 THEN RAISE EXCEPTION 'dosarul revendicat mai apare in lista'; END IF;
  RESET ROLE;
  RAISE NOTICE 'ferestre + revendicare ok';
END $t$;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);   -- campul email pe profil il schimba doar owner-ul
-- rolurile fara adresa valida: „lipsa” (MP si sef configurati; aceeasi persoana pe ambele roluri = o adresa)
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); l text[];
BEGIN
  UPDATE public.profiles SET email = NULL WHERE id = 'f0000000-0000-4000-8000-0000000000c1';
  IF public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY['sef de santier'] OR public.fn_instruiri_destinatari(p1, false) <> ARRAY['mp@test.ro'] THEN RAISE EXCEPTION 'lipsa sef'; END IF;
  IF public.fn_instruiri_destinatari_lipsa(p1, true) <> ARRAY[]::text[] THEN RAISE EXCEPTION 'alerta: doar MP conteaza'; END IF;
  UPDATE public.profiles SET email = 'nu-e-email' WHERE id = 'f0000000-0000-4000-8000-0000000000b1';
  IF public.fn_instruiri_destinatari_lipsa(p1, true) <> ARRAY['MP'] OR public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY['MP', 'sef de santier'] THEN RAISE EXCEPTION 'lipsa MP'; END IF;
  UPDATE public.profiles SET email = ' MP@Test.ro ' WHERE id = 'f0000000-0000-4000-8000-0000000000b1'; UPDATE public.profiles SET email = 'sef@test.ro' WHERE id = 'f0000000-0000-4000-8000-0000000000c1';
  UPDATE public.executie_proiecte SET sef_santier_employee_id = 9501 WHERE id = p1;   -- aceeasi persoana MP si sef: o singura adresa, nimic lipsa
  IF public.fn_instruiri_destinatari(p1, false) <> ARRAY['mp@test.ro'] OR public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY[]::text[] THEN RAISE EXCEPTION 'aceeasi persoana'; END IF;
  UPDATE public.executie_proiecte SET sef_santier_employee_id = 9502 WHERE id = p1;
  -- adresa peste 254 de caractere (trece regex-ul, dar edge-ul o respinge): aceeasi regula in SQL => rolul e „lipsa”, nu se trimite doar la celalalt rol
  UPDATE public.profiles SET email = repeat('a', 250) || '@test.ro' WHERE id = 'f0000000-0000-4000-8000-0000000000c1';
  IF public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY['sef de santier'] OR public.fn_instruiri_destinatari(p1, false) <> ARRAY['mp@test.ro'] THEN RAISE EXCEPTION 'adresa de peste 254 de caractere trebuia sa fie lipsa'; END IF;
  UPDATE public.profiles SET email = repeat('a', 245) || '@test.ro' WHERE id = 'f0000000-0000-4000-8000-0000000000c1';   -- exact 254: acceptata
  IF public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY[]::text[] OR cardinality(public.fn_instruiri_destinatari(p1, false)) <> 2 THEN RAISE EXCEPTION 'adresa de 254 de caractere trebuia acceptata'; END IF;
  UPDATE public.profiles SET email = 'sef@test.ro' WHERE id = 'f0000000-0000-4000-8000-0000000000c1';
  RAISE NOTICE 'destinatari lipsa ok';
END $t$;

-- ── confirmat de ALTCINEVA decat MP / sef / owner: nu intra in trimiterea AUTOMATA (ramane manuala); owner / sef: intra ──
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; n int; orig uuid;
BEGIN
  INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES (p1, DATE '2027-03-22', 'confirmat', p1::text || '/instruiri/2027-03-22/instruiri_2027-03-22_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1', TIMESTAMPTZ '2027-03-22 08:00:00+02') RETURNING id INTO z;
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000d1') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role, email) VALUES ('f0000000-0000-4000-8000-0000000000d1', false, 9503, 'teren', 'om@test.ro') ON CONFLICT (id) DO UPDATE SET is_owner = false, employee_id = 9503, email = 'om@test.ro';
  orig := 'f0000000-0000-4000-8000-0000000000b1';
  UPDATE public.instruiri_zi SET confirmat_de = 'f0000000-0000-4000-8000-0000000000d1' WHERE id = z;   -- scriitor simplu (nu MP / sef / owner)
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-22 08:30:00+02') WHERE zi_id = z; IF n <> 0 THEN RAISE EXCEPTION 'confirmat de un scriitor simplu: nu trebuia sa intre in trimiterea automata'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z, TIMESTAMPTZ '2027-03-22 08:30:00+02')) THEN RAISE EXCEPTION 'revendicare pe dosar confirmat de un scriitor simplu'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_zi SET confirmat_de = 'f0000000-0000-4000-8000-0000000000a1' WHERE id = z;   -- owner
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-22 08:30:00+02') WHERE zi_id = z; IF n <> 1 THEN RAISE EXCEPTION 'confirmat de owner: trebuia sa intre'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_zi SET confirmat_de = 'f0000000-0000-4000-8000-0000000000c1' WHERE id = z;   -- seful de santier (9502)
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-22 08:30:00+02') WHERE zi_id = z; IF n <> 1 THEN RAISE EXCEPTION 'confirmat de sef: trebuia sa intre'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_zi SET confirmat_de = orig WHERE id = z;
  -- roluri NESETATE pe proiect = lipsa (ambii destinatari sunt ceruti)
  UPDATE public.executie_proiecte SET sef_santier_employee_id = NULL WHERE id = p1;
  IF public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY['sef de santier'] OR public.fn_instruiri_destinatari_lipsa(p1, true) <> ARRAY[]::text[] THEN RAISE EXCEPTION 'sef nesetat trebuia sa fie lipsa'; END IF;
  UPDATE public.executie_proiecte SET mp_employee_id = NULL WHERE id = p1;
  IF public.fn_instruiri_destinatari_lipsa(p1, true) <> ARRAY['MP'] OR public.fn_instruiri_destinatari_lipsa(p1, false) <> ARRAY['MP', 'sef de santier'] THEN RAISE EXCEPTION 'MP nesetat trebuia sa fie lipsa'; END IF;
  UPDATE public.executie_proiecte SET mp_employee_id = 9501, sef_santier_employee_id = 9502 WHERE id = p1;
  RAISE NOTICE 'confirmat de / roluri nesetate ok';
END $t$;

-- ── rezultatul ──
DO $t$
DECLARE z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z'); r record;
BEGIN
  SET LOCAL ROLE service_role;
  BEGIN PERFORM public.fn_instruiri_trimitere_rezultat(z, 'altceva', NULL, NULL, NULL); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.fn_instruiri_trimitere_rezultat(z, 'trimis', ARRAY['mp@test.ro', 'sef@test.ro'], 're_123', NULL) IS DISTINCT FROM 'trimis' THEN RAISE EXCEPTION 'rezultat trimis respins'; END IF;
  SELECT status, trimitere_stare, trimis_catre, trimitere_id_extern, trimis_la IS NOT NULL AS la INTO r FROM public.instruiri_zi WHERE id = z;
  IF r.status <> 'trimis' OR r.trimitere_stare <> 'trimis' OR r.trimis_catre <> ARRAY['mp@test.ro', 'sef@test.ro'] OR r.trimitere_id_extern <> 're_123' OR NOT r.la THEN RAISE EXCEPTION 'rezultat: stare gresita %', r; END IF;
  IF public.fn_instruiri_trimitere_rezultat(z, 'esuat', NULL, NULL, 'x') IS NOT NULL THEN RAISE EXCEPTION 'rezultat dupa trimis trebuia refuzat'; END IF;
  RESET ROLE;
  RAISE NOTICE 'rezultat ok';
END $t$;

-- ── dosar nou (marți 16.03.2027) pentru esec / necunoscut / expirare / manual ──
RESET ROLE;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); d date; z bigint; h text; k int;
BEGIN
  -- trei dosare confirmate direct (marcate cu date alese; calea PDF valida pentru fiecare)
  FOR k IN 1..3 LOOP
    d := DATE '2027-03-15' + k;   -- 16, 17, 18
    INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la)
    VALUES (p1, d, 'confirmat', p1::text || '/instruiri/' || to_char(d, 'YYYY-MM-DD') || '/instruiri_' || to_char(d, 'YYYY-MM-DD') || '_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1',
            (d::text || ' 08:00:00+02')::timestamptz) RETURNING id INTO z;
    INSERT INTO ir_fix VALUES ('z' || k, z::text);
  END LOOP;
END $t$;
DO $t$
DECLARE z1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z1'); z2 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z2'); z3 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z3'); r record; n int;
BEGIN
  SET LOCAL ROLE service_role;
  -- esec: stare 'esuat' cu eroare; nu se retrimite singur (nu mai e „netrimis”)
  -- revendicarea intoarce datele CITITE DUPA revendicare: calea PDF schimbata intre listare si revendicare apare cu valoarea noua
  SELECT l.pdf_path INTO r FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-16 08:10:00+02') l WHERE l.zi_id = z1;
  RESET ROLE;
  UPDATE public.instruiri_zi SET pdf_path = (SELECT proiect_id::text FROM public.instruiri_zi WHERE id = z1) || '/instruiri/2027-03-16/instruiri_2027-03-16_zz99aa.pdf' WHERE id = z1;
  SET LOCAL ROLE service_role;
  SELECT * INTO r FROM public.fn_instruiri_trimitere_revendica(z1, TIMESTAMPTZ '2027-03-16 08:10:00+02');
  IF r.zi_id IS DISTINCT FROM z1 OR r.pdf_path NOT LIKE '%_zz99aa.pdf' OR NOT r.cale_ok OR r.proiect_nume IS NULL OR r.destinatari IS NULL OR r.lipsa IS NULL THEN RAISE EXCEPTION 'z1 revendicare: rand incomplet sau cu date vechi %', r; END IF;
  IF public.fn_instruiri_trimitere_rezultat(z1, 'esuat', NULL, NULL, 'Resend 422') IS DISTINCT FROM 'esuat' THEN RAISE EXCEPTION 'z1 esuat'; END IF;
  SELECT status, trimitere_stare, trimitere_eroare INTO r FROM public.instruiri_zi WHERE id = z1;
  IF r.status <> 'confirmat' OR r.trimitere_stare <> 'esuat' OR r.trimitere_eroare <> 'Resend 422' THEN RAISE EXCEPTION 'z1 stare %', r; END IF;
  IF (SELECT count(*) FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-03-16 08:30:00+02')) <> 0 THEN RAISE EXCEPTION 'dosarul esuat reapare automat'; END IF;
  -- „trimis” fara destinatari = necunoscut (mailul poate fi plecat): nu se marcheaza trimis
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z2, TIMESTAMPTZ '2027-03-17 08:10:00+02')) THEN RAISE EXCEPTION 'z2 revendicare'; END IF;
  IF public.fn_instruiri_trimitere_rezultat(z2, 'trimis', ARRAY[]::text[], 're_x', NULL) IS DISTINCT FROM 'necunoscut' THEN RAISE EXCEPTION 'z2 rezultat'; END IF;
  IF (SELECT trimitere_stare FROM public.instruiri_zi WHERE id = z2) <> 'necunoscut' OR (SELECT status FROM public.instruiri_zi WHERE id = z2) <> 'confirmat' THEN RAISE EXCEPTION 'z2: trimis fara destinatari trebuia sa fie necunoscut'; END IF;
  -- anulat in timpul trimiterii => necunoscut
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(z3, TIMESTAMPTZ '2027-03-18 08:10:00+02')) THEN RAISE EXCEPTION 'z3 revendicare'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_zi SET status = 'anulat' WHERE id = z3;
  SET LOCAL ROLE service_role;
  IF public.fn_instruiri_trimitere_rezultat(z3, 'trimis', ARRAY['mp@test.ro'], 're_y', NULL) IS DISTINCT FROM 'necunoscut' THEN RAISE EXCEPTION 'z3 rezultat'; END IF;
  IF (SELECT trimitere_stare FROM public.instruiri_zi WHERE id = z3) <> 'necunoscut' OR (SELECT status FROM public.instruiri_zi WHERE id = z3) <> 'anulat' THEN RAISE EXCEPTION 'z3: anulat in timpul trimiterii trebuia sa fie necunoscut'; END IF;
  RESET ROLE;
  RAISE NOTICE 'esec / necunoscut ok';
END $t$;

-- ── confirmare tarzie (planul beneficiarului): de la 08:54 in ziua dosarului => eligibil imediat (nu mai exista rulare cu 5 minute dupa si inainte de 09:00); inainte de 08:54 => 5 minute; alta zi => 5 minute ──
RESET ROLE;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; za bigint; zb bigint; zc bigint; d date; n int;
BEGIN
  FOR d IN SELECT x::date FROM generate_series(DATE '2027-04-12', DATE '2027-04-14', interval '1 day') x LOOP
    INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la)
    VALUES (p1, d, 'confirmat', p1::text || '/instruiri/' || to_char(d, 'YYYY-MM-DD') || '/instruiri_' || to_char(d, 'YYYY-MM-DD') || '_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1',
            CASE d WHEN DATE '2027-04-12' THEN TIMESTAMPTZ '2027-04-12 08:56:00+03' WHEN DATE '2027-04-13' THEN TIMESTAMPTZ '2027-04-13 08:30:00+03' ELSE TIMESTAMPTZ '2027-04-13 08:56:00+03' END)
    RETURNING id INTO z;
    IF d = DATE '2027-04-12' THEN za := z; ELSIF d = DATE '2027-04-13' THEN zb := z; ELSE zc := z; END IF;
  END LOOP;
  SET LOCAL ROLE service_role;
  -- za: confirmat 08:56 in ziua dosarului => eligibil imediat (08:56:30), NU inainte de confirmare (08:55:59), NU de la 09:00
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-12 08:56:30+03') WHERE zi_id = za) THEN RAISE EXCEPTION 'confirmare tarzie: trebuia sa fie eligibila imediat'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-12 08:55:59+03') WHERE zi_id = za) THEN RAISE EXCEPTION 'eligibil inainte de confirmare'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-12 09:00:00+03') WHERE zi_id = za) THEN RAISE EXCEPTION 'confirmare tarzie: nimic de la 09:00'; END IF;
  -- confirmare de la 08:59:00 (prima rulare ar fi la 09:00): NICIODATA automat, nici la 08:59:30, nici la 08:59:59
  RESET ROLE; UPDATE public.instruiri_zi SET confirmat_la = TIMESTAMPTZ '2027-04-12 08:59:10+03' WHERE id = za; SET LOCAL ROLE service_role;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-12 08:59:30+03') WHERE zi_id = za) OR EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(za, TIMESTAMPTZ '2027-04-12 08:59:59+03')) THEN RAISE EXCEPTION 'confirmare de la 08:59 trimisa automat'; END IF;
  RESET ROLE; UPDATE public.instruiri_zi SET confirmat_la = TIMESTAMPTZ '2027-04-12 08:58:59+03' WHERE id = za; SET LOCAL ROLE service_role;
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-12 08:59:00+03') WHERE zi_id = za) THEN RAISE EXCEPTION 'confirmare 08:58:59 trebuia eligibila la prima rulare (08:59:00)'; END IF;
  RESET ROLE; UPDATE public.instruiri_zi SET confirmat_la = TIMESTAMPTZ '2027-04-12 08:56:00+03' WHERE id = za; SET LOCAL ROLE service_role;
  -- zb: confirmat 08:30 => regula de 5 minute (nu eligibil la 08:34:59, eligibil la 08:35:00)
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-13 08:34:59+03') WHERE zi_id = zb) THEN RAISE EXCEPTION 'zb: inainte de 5 minute'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-13 08:35:00+03') WHERE zi_id = zb) THEN RAISE EXCEPTION 'zb: dupa 5 minute'; END IF;
  -- zc: dosarul zilei 14.04, dar confirmat in ALTA zi la 08:56 => NU e „tarzie in ziua dosarului”: regula de 5 minute (de 14.04 08:00 e eligibil: confirmat de ieri)
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-14 08:00:00+03') WHERE zi_id = zc) THEN RAISE EXCEPTION 'zc: confirmat de ieri trebuia eligibil prin regula de 5 minute'; END IF;
  -- revendicarea aplica aceeasi regula
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(za, TIMESTAMPTZ '2027-04-12 08:55:59+03')) THEN RAISE EXCEPTION 'revendicare inainte de confirmare'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(za, TIMESTAMPTZ '2027-04-12 09:00:00+03')) THEN RAISE EXCEPTION 'revendicare tarzie dupa 09:00'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fn_instruiri_trimitere_revendica(za, TIMESTAMPTZ '2027-04-12 08:57:00+03')) THEN RAISE EXCEPTION 'revendicare tarzie valida respinsa'; END IF;
  RESET ROLE;
  DELETE FROM public.instruiri_zi WHERE id IN (za, zb, zc);   -- nu influenteaza blocurile urmatoare (expirare / alerte)
  RAISE NOTICE 'confirmare tarzie ok';
END $t$;

-- ── expirarea „in_curs” fara raspuns ──
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; n int;
BEGIN
  INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la, trimitere_stare, trimitere_pornita_la)
  VALUES (p1, DATE '2027-03-19', 'confirmat', p1::text || '/instruiri/2027-03-19/instruiri_2027-03-19_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1', TIMESTAMPTZ '2027-03-19 08:00:00+02', 'in_curs', TIMESTAMPTZ '2027-03-19 08:10:00+02') RETURNING id INTO z;
  SET LOCAL ROLE service_role;
  IF public.fn_instruiri_trimitere_expira(TIMESTAMPTZ '2027-03-19 08:24:59+02') <> 0 THEN RAISE EXCEPTION 'expirare prea devreme'; END IF;
  IF public.fn_instruiri_trimitere_expira(TIMESTAMPTZ '2027-03-19 08:25:01+02') <> 1 THEN RAISE EXCEPTION 'expirare dupa 15 minute'; END IF;
  RESET ROLE;
  IF (SELECT trimitere_stare FROM public.instruiri_zi WHERE id = z) <> 'necunoscut' THEN RAISE EXCEPTION 'expirat netrecut in necunoscut'; END IF;
  RAISE NOTICE 'expirare ok';
END $t$;

-- ── alertele: ferestre, luni–sambata, o singura data, MP ──
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); r record; n int; a bigint; dest text[]; lip text[]; nume text;
BEGIN
  SET LOCAL ROLE service_role;
  -- vineri 2027-03-26: fara dosar. 08:29 nimic; 08:30 tip 0830; 08:50 tip 0850; 09:00 nimic
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 08:29:59+02') WHERE proiect_id = p1; IF n <> 0 THEN RAISE EXCEPTION 'alerta inainte de 08:30'; END IF;
  SELECT * INTO r FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 08:30:00+02') WHERE proiect_id = p1;
  IF NOT FOUND OR r.tip <> '0830' OR r.destinatari <> ARRAY['mp@test.ro'] OR r.lipsa <> ARRAY[]::text[] THEN RAISE EXCEPTION 'alerta 08:30: %', r; END IF;
  SELECT * INTO r FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 08:49:59+02') WHERE proiect_id = p1; IF NOT FOUND OR r.tip <> '0830' THEN RAISE EXCEPTION 'alerta 08:49:59'; END IF;
  SELECT * INTO r FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 08:50:00+02') WHERE proiect_id = p1; IF NOT FOUND OR r.tip <> '0850' THEN RAISE EXCEPTION 'alerta 08:50'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 09:00:00+02') WHERE proiect_id = p1; IF n <> 0 THEN RAISE EXCEPTION 'alerta de la 09:00'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-28 08:35:00+02') WHERE proiect_id = p1; IF n <> 0 THEN RAISE EXCEPTION 'alerta duminica'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-27 08:35:00+02') WHERE proiect_id = p1; IF n <> 1 THEN RAISE EXCEPTION 'alerta sambata trebuia permisa'; END IF;
  -- revendicare: o singura data; nu in afara ferestrei
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_alerta_revendica(p1, DATE '2027-03-26', '0830', TIMESTAMPTZ '2027-03-26 08:51:00+02')) THEN RAISE EXCEPTION 'alerta 0830 revendicata dupa fereastra'; END IF;
  -- revendicarea intoarce randul CITIT DUPA revendicare: id + destinatarii MP-ului de ACUM (adresa schimbata intre listare si revendicare apare cu valoarea noua)
  RESET ROLE; UPDATE public.profiles SET email = 'mp.nou@test.ro' WHERE id = 'f0000000-0000-4000-8000-0000000000b1'; SET LOCAL ROLE service_role;
  SELECT al.alerta_id, al.destinatari, al.lipsa, al.proiect_nume INTO a, dest, lip, nume FROM public.fn_instruiri_alerta_revendica(p1, DATE '2027-03-26', '0830', TIMESTAMPTZ '2027-03-26 08:31:00+02') al;
  IF a IS NULL OR dest <> ARRAY['mp.nou@test.ro'] OR lip <> ARRAY[]::text[] OR nume IS NULL THEN RAISE EXCEPTION 'alerta revendicare: rand incomplet sau cu date vechi % % %', a, dest, lip; END IF;
  RESET ROLE; UPDATE public.profiles SET email = ' MP@Test.ro ' WHERE id = 'f0000000-0000-4000-8000-0000000000b1'; SET LOCAL ROLE service_role;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_alerta_revendica(p1, DATE '2027-03-26', '0830', TIMESTAMPTZ '2027-03-26 08:32:00+02')) THEN RAISE EXCEPTION 'alerta revendicata de doua ori'; END IF;
  IF (SELECT count(*) FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-03-26 08:33:00+02') WHERE proiect_id = p1 AND tip = '0830') <> 0 THEN RAISE EXCEPTION 'alerta trimisa mai apare'; END IF;
  IF public.fn_instruiri_alerta_rezultat(a, 'trimis', ARRAY['mp@test.ro'], NULL) IS DISTINCT FROM 'trimis' THEN RAISE EXCEPTION 'alerta rezultat'; END IF;
  IF public.fn_instruiri_alerta_rezultat(a, 'esuat', NULL, 'x') IS NOT NULL THEN RAISE EXCEPTION 'alerta rezultat dupa trimis'; END IF;
  -- cu dosar confirmat azi: nicio alerta (dosarul z4 confirmat vineri)
  RESET ROLE;
  INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES (p1, DATE '2027-04-02', 'confirmat', p1::text || '/instruiri/2027-04-02/instruiri_2027-04-02_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1', TIMESTAMPTZ '2027-04-02 08:00:00+03');
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-04-02 08:35:00+03') WHERE proiect_id = p1; IF n <> 0 THEN RAISE EXCEPTION 'alerta cu dosar confirmat'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_proiect_setari SET instruiri_active = false WHERE proiect_id = p1;
  SET LOCAL ROLE service_role;
  SELECT count(*) INTO n FROM public.fn_instruiri_alerte_de_facut(TIMESTAMPTZ '2027-04-03 08:35:00+03') WHERE proiect_id = p1; IF n <> 0 THEN RAISE EXCEPTION 'alerta pe proiect oprit'; END IF;
  RESET ROLE;
  UPDATE public.instruiri_proiect_setari SET instruiri_active = true WHERE proiect_id = p1;
  RAISE NOTICE 'alerte ok';
END $t$;

-- ── cale PDF + NAS + folder_nas ──
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; r record;
BEGIN
  INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES (p1, DATE '2027-04-05', 'confirmat', '999/instruiri/2027-04-05/instruiri_2027-04-05_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1', TIMESTAMPTZ '2027-04-05 08:00:00+03') RETURNING id INTO z;
  INSERT INTO ir_fix VALUES ('zrau', z::text);
  SET LOCAL ROLE service_role;
  SELECT * INTO r FROM public.fn_instruiri_trimitere_de_facut(TIMESTAMPTZ '2027-04-05 08:30:00+03') WHERE zi_id = z;
  IF NOT FOUND OR r.cale_ok THEN RAISE EXCEPTION 'cale gresita (alt proiect) trebuia sa dea cale_ok = false'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_nas_de_facut(50)) THEN RAISE EXCEPTION 'nas: proiect FARA folder_nas nu trebuie sa intre in coada'; END IF;
  RESET ROLE;
  IF public.fn_instruiri_cale_pdf_ok(1, DATE '2027-04-05', '1/instruiri/2027-04-05/../x/instruiri_2027-04-05_ab.pdf') THEN RAISE EXCEPTION 'cale cu ..'; END IF;   -- intern: doar superuser / functiile DEFINER
END $t$;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z'); zr bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'zrau'); r record; bad text; n int;
BEGIN
  FOREACH bad IN ARRAY ARRAY['../x', 'a/b', 'a\b', ' x', 'x ', '.ascuns', 'a..b', 'x:y', repeat('a', 121), ''] LOOP
    BEGIN UPDATE public.instruiri_proiect_setari SET folder_nas = bad WHERE proiect_id = p1; RAISE EXCEPTION 'folder invalid acceptat: %', bad; EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  UPDATE public.instruiri_proiect_setari SET folder_nas = 'Lot 1 - Prunișor (Jupa), 2027' WHERE proiect_id = p1;
  SET LOCAL ROLE service_role;
  SELECT * INTO r FROM public.fn_instruiri_nas_de_facut(50) WHERE zi_id = z; IF NOT FOUND OR NOT r.cale_ok OR r.folder_nas <> 'Lot 1 - Prunișor (Jupa), 2027' THEN RAISE EXCEPTION 'nas: %', r; END IF;
  -- marcarea cere calea PDF-ului dosarului + cale NAS valida; false cand nu marcheaza nimic
  BEGIN PERFORM public.fn_instruiri_nas_marcheaza(z, 'x.pdf', ''); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.fn_instruiri_nas_marcheaza(z, 'alt/pdf.pdf', 'Proiecte_in_Executie/L/instruiri zilnice/x.pdf') THEN RAISE EXCEPTION 'marcare cu alt PDF trebuia respinsa'; END IF;
  -- rotatia: dosarul cu cale gresita esueaza si iese din coada 10 minute; dosarul bun nu e blocat de el
  IF NOT public.fn_instruiri_nas_esec(zr, 'calea PDF invalida') THEN RAISE EXCEPTION 'esec notat'; END IF;
  SELECT count(*) INTO n FROM public.fn_instruiri_nas_de_facut(50) WHERE zi_id = zr; IF n <> 0 THEN RAISE EXCEPTION 'dosarul esuat recent mai e in coada'; END IF;
  RESET ROLE;
  IF (SELECT nas_incercari FROM public.instruiri_zi WHERE id = zr) <> 1 OR (SELECT nas_eroare FROM public.instruiri_zi WHERE id = zr) <> 'calea PDF invalida' THEN RAISE EXCEPTION 'nas: evidenta esecului'; END IF;
  UPDATE public.instruiri_zi SET nas_ultima_incercare = now() - interval '11 minutes' WHERE id = zr;
  SET LOCAL ROLE service_role;
  IF (SELECT zi_id FROM public.fn_instruiri_nas_de_facut(50) ORDER BY 1 LIMIT 1) IS NULL OR NOT EXISTS (SELECT 1 FROM public.fn_instruiri_nas_de_facut(50) WHERE zi_id = zr) THEN RAISE EXCEPTION 'dupa 10 minute dosarul esuat revine in coada'; END IF;
  -- ordinea: cel NEINCERCAT (z) inaintea celui incercat acum 11 minute (zr)
  IF (SELECT zi_id FROM public.fn_instruiri_nas_de_facut(50) LIMIT 1) <> z THEN RAISE EXCEPTION 'rotatie: neincercatul trebuia sa fie primul'; END IF;
  -- destinatia trebuie sa fie folderul CURENT al proiectului: alt folder (setare schimbata intre listare si marcare) / alt subfolder => respins, dosarul ramane nemarcat
  IF public.fn_instruiri_nas_marcheaza(z, p1::text || '/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', 'Proiecte_in_Executie/Alt folder/instruiri zilnice/x.pdf') THEN RAISE EXCEPTION 'marcare cu alt folder trebuia respinsa'; END IF;
  IF public.fn_instruiri_nas_marcheaza(z, p1::text || '/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', 'Proiecte_in_Executie/Lot 1 - Prunișor (Jupa), 2027/alt subfolder/x.pdf') THEN RAISE EXCEPTION 'marcare cu alt subfolder trebuia respinsa'; END IF;
  IF (SELECT nas_synced FROM public.instruiri_zi WHERE id = z) THEN RAISE EXCEPTION 'marcarea respinsa a marcat totusi'; END IF;
  IF NOT public.fn_instruiri_nas_marcheaza(z, p1::text || '/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', 'Proiecte_in_Executie/Lot 1 - Prunișor (Jupa), 2027/instruiri zilnice/x.pdf') THEN RAISE EXCEPTION 'nas marcheaza'; END IF;
  IF public.fn_instruiri_nas_marcheaza(z, p1::text || '/instruiri/2027-03-15/instruiri_2027-03-15_ab12cd.pdf', 'alt/loc.pdf') THEN RAISE EXCEPTION 'nas marcheaza a doua oara'; END IF;
  IF public.fn_instruiri_nas_esec(z, 'dupa copiere') THEN RAISE EXCEPTION 'esec pe un dosar deja copiat trebuia ignorat'; END IF;
  IF EXISTS (SELECT 1 FROM public.fn_instruiri_nas_de_facut(50) WHERE zi_id = z) THEN RAISE EXCEPTION 'nas: dosarul copiat mai apare'; END IF;
  RESET ROLE;
  RAISE NOTICE 'cale + nas ok';
END $t$;

-- ── „Trimite acum” (manual): drepturi, fereastra, confirmare, stari ──
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); d date := DATE '2027-04-06'; z bigint;
BEGIN
  INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES (p1, d, 'confirmat', p1::text || '/instruiri/2027-04-06/instruiri_2027-04-06_ab12cd.pdf', 'f0000000-0000-4000-8000-0000000000b1', TIMESTAMPTZ '2027-04-06 08:00:00+03') RETURNING id INTO z;
  INSERT INTO ir_fix VALUES ('zm', z::text);
END $t$;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000b1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE zm bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'zm'); r record;
BEGIN
  -- „acum” real nu e 06.04.2027: dosarul e de alta zi => tarziu = true => cere confirmare
  BEGIN PERFORM * FROM public.fn_instruiri_trimite_manual_revendica(zm, false); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT trimitere_stare FROM public.instruiri_zi WHERE id = zm) <> 'netrimis' THEN RAISE EXCEPTION 'refuzul a schimbat starea'; END IF;
  SELECT * INTO r FROM public.fn_instruiri_trimite_manual_revendica(zm, true);
  IF NOT FOUND OR r.zi_id <> zm OR NOT r.tarziu OR NOT r.cale_ok OR r.destinatari <> ARRAY['mp@test.ro', 'sef@test.ro'] OR r.lipsa <> ARRAY[]::text[] THEN RAISE EXCEPTION 'manual: %', r; END IF;
  IF (SELECT trimitere_stare FROM public.instruiri_zi WHERE id = zm) <> 'in_curs' THEN RAISE EXCEPTION 'manual: nu e in_curs'; END IF;
  BEGIN PERFORM * FROM public.fn_instruiri_trimite_manual_revendica(zm, true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- deja in curs
  RAISE NOTICE 'manual ok';
END $t$;
RESET ROLE;
-- cont fara drept pe proiect
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);   -- garda de acces cere un actor cu drept (owner)
INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('TR-P2', 'Trimitere P2');
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000000c1', (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'TR-P2'), 'viewer');   -- cont RESTRANS, doar pe alt proiect
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000c1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE zm bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'zm');
BEGIN
  BEGIN PERFORM * FROM public.fn_instruiri_trimite_manual_revendica(zm, true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- clientii NU pot chema functiile de serviciu
  BEGIN PERFORM public.fn_instruiri_trimitere_revendica(zm, now()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.fn_instruiri_trimitere_de_facut(now()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_destinatari(1, false); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_destinatari_lipsa(1, false); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_nas_esec(1, 'x'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET trimitere_stare = 'trimis' WHERE id = zm; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_alerte; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'fara drept ok';
END $t$;
-- manual: ora „tarziu” se citeste dupa lock cu clock_timestamp() (now() = inceputul tranzactiei: o cursa care trece de 09:00 in asteptarea lock-ului nu poate fi simulata determinist; se verifica forma)
DO $t$
DECLARE d text := pg_get_functiondef('public.fn_instruiri_trimite_manual_revendica(bigint,boolean)'::regprocedure);
BEGIN
  IF d NOT LIKE '%v_acum := clock_timestamp()%' OR d LIKE '%(now() AT TIME ZONE%' THEN RAISE EXCEPTION 'manual: ora trebuie citita dupa lock cu clock_timestamp()'; END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'dryrun 20270226a ok'; END $t$;
ROLLBACK;
