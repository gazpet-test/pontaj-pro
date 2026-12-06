-- DRY 20270209a_wa_continuitate: se ruleaza DUPA 20270209a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f)
-- sau pe PGlite (scripts/pglite/test_wa_continuitate_local.mjs, sectiunea 3). Nimic nu ramane scris.
-- Conturi, contact si fir SINTETICE (create aici, in tranzactie): numarul contactului e fictiv; persoana = primul angajat existent (doar id-ul, nimic citit din el).
-- Conturile: ow = owner; ni = autentificat fara drept. Pasii owner ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat (auth.uid(), current_user);
-- functiile de server ruleaza ca postgres (garda le accepta din sesiunea postgres; pe productie scripturile vin cu rolul wa_colector).
-- Valorile asteptate vin din antetul migrarii si din specificatie (docs/wa/CONTINUITATE_WHATSAPP.md), scrise de mana aici (L25).
--   t_rls        non-owner vede 0 randuri; owner vede contactul; inserarea directa in mesaje / coada fara marcaj = 42501 (si ca postgres); DELETE = 42501
--   t_colectare  lot de 2 mesaje → inserate 2; acelasi lot → existente 2, 0 diferite; acelasi mesaj cu alt text → diferit, originalul ramane; progresul doar pe
--                reper persistat (REPER_NEPERSISTAT altfel)
--   t_coada      pune (queued) → aceeasi cheie + acelasi text = existent → alt text = CONFLICT_CHEIE → preluare ziua (generatia 1) → marcare cu generatia 0 =
--                GENERATIE_VECHE → dry_run_ok → sent cu jurnal atomic → TERMINAL la repreluare; incert → owner rezolva (sent, jurnal)
--   t_retentie   firul inchis: la 89 de zile nimic; la 91 textul / atasamentele golite, randurile si rezumatul raman, firul nu se mai redeschide
-- NUMARATORILE sunt limitate la obiectele sintetice ale dry-run-ului.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE v_emp integer; v_c bigint; v_f bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270209a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270209a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('wa.srv_mesaje_scrie(bigint, text, jsonb)') IS NULL OR to_regclass('public.wa_fire') IS NULL THEN
    RAISE EXCEPTION 'DRY 20270209a PRECONDITIE: migrarea 20270209a nu e aplicata (functiile / tabelele lipsesc)';
  END IF;
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000209d1'), ('f0000000-0000-4000-8000-0000000209d2') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, role) VALUES ('f0000000-0000-4000-8000-0000000209d1', true, 'teren'), ('f0000000-0000-4000-8000-0000000209d2', false, 'teren') ON CONFLICT (id) DO NOTHING;
  SELECT min(e.id) INTO v_emp FROM public.employees e;
  IF v_emp IS NULL THEN RAISE EXCEPTION 'DRY 20270209a PRECONDITIE: employees e gol'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000209d1', true);
  INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (v_emp, '+40 710 009 999', 'DRY WA Contact') RETURNING id INTO v_c;
  INSERT INTO public.wa_fire (contact_id, cont, tema, acord_text, intrebare_deschisa) VALUES (v_c, 'asistent', 'DRY tema de proba', 'acord de proba', 'intrebare de proba?') RETURNING id INTO v_f;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('dry.c', v_c::text, true); PERFORM set_config('dry.f', v_f::text, true);
  IF (SELECT creat_de FROM public.wa_contacte WHERE id = v_c) IS DISTINCT FROM 'f0000000-0000-4000-8000-0000000209d1'::uuid THEN RAISE EXCEPTION 'DRY 20270209a fixturi FAIL: provenienta contactului'; END IF;
  RAISE NOTICE 'DRY 20270209a fixturi ok: contact %, fir %', v_c, v_f;
END $fix$;

CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ow' THEN 'f0000000-0000-4000-8000-0000000209d1' WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000209d2' END::uuid $f$;
CREATE FUNCTION pg_temp.pv_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.pv_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.pv_u(k) THEN RAISE EXCEPTION 'pv_ca: identitate gresita (% / %)', current_user, auth.uid(); END IF;
END $f$;
CREATE FUNCTION pg_temp.pv_pg() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'pv_pg: nu s-a revenit la postgres'; END IF;
END $f$;

DO $t_rls$
DECLARE v_c bigint := current_setting('dry.c')::bigint; v_n bigint; v_cod text;
BEGIN
  PERFORM pg_temp.pv_ca('ni');
  SELECT count(*) INTO v_n FROM public.wa_contacte WHERE id = v_c;
  IF v_n <> 0 THEN RAISE EXCEPTION 't_rls FAIL: non-owner vede % contacte (asteptat 0)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.v_wa_fire_rezumat;
  IF v_n <> 0 THEN RAISE EXCEPTION 't_rls FAIL: non-owner vede % randuri in vedere (asteptat 0)', v_n; END IF;
  BEGIN
    INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '0710009998', 'x'); v_cod := 'SCRIS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '42501' THEN RAISE EXCEPTION 't_rls FAIL: non-owner a putut insera contact (%)', v_cod; END IF;
  PERFORM pg_temp.pv_pg();
  PERFORM pg_temp.pv_ca('ow');
  SELECT count(*) INTO v_n FROM public.wa_contacte WHERE id = v_c;
  IF v_n <> 1 THEN RAISE EXCEPTION 't_rls FAIL: owner vede % contacte (asteptat 1)', v_n; END IF;
  BEGIN
    DELETE FROM public.wa_contacte WHERE id = v_c; v_cod := 'STERS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '42501' THEN RAISE EXCEPTION 't_rls FAIL: DELETE pe contact de owner: % (asteptat 42501)', v_cod; END IF;
  BEGIN
    INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (v_c, 'asistent', 'primit', now(), 'x', 'dry_cheie_000001', 'colector'); v_cod := 'SCRIS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '42501' THEN RAISE EXCEPTION 't_rls FAIL: owner a putut scrie direct in mesaje (%)', v_cod; END IF;
  PERFORM pg_temp.pv_pg();
  BEGIN
    INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (v_c, 'asistent', 'primit', now(), 'x', 'dry_cheie_000001', 'colector'); v_cod := 'SCRIS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '42501' THEN RAISE EXCEPTION 't_rls FAIL: postgres fara marcaj a putut scrie direct in mesaje (%)', v_cod; END IF;
  BEGIN
    DELETE FROM public.wa_fire WHERE id = current_setting('dry.f')::bigint; v_cod := 'STERS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '42501' THEN RAISE EXCEPTION 't_rls FAIL: DELETE pe fir ca postgres: % (asteptat 42501)', v_cod; END IF;
  RAISE NOTICE 'DRY 20270209a t_rls OK';
END $t_rls$;

DO $t_colectare$
DECLARE v_c bigint := current_setting('dry.c')::bigint; r jsonb; v_lot jsonb;
BEGIN
  v_lot := jsonb_build_array(jsonb_build_object('cheie_sursa', 'dry_cheie_000001', 'directie', 'primit', 'ora_mesaj', '2026-12-06T10:00:00+02:00', 'text', 'mesaj de proba 1'),
                             jsonb_build_object('cheie_sursa', 'dry_cheie_000002', 'directie', 'trimis', 'ora_mesaj', '2026-12-06T10:05:00+02:00', 'text', 'raspuns de proba'));
  r := wa.srv_mesaje_scrie(v_c, 'asistent', v_lot);
  IF (r ->> 'ok') IS DISTINCT FROM 'true' OR (r ->> 'inserate')::int <> 2 THEN RAISE EXCEPTION 't_colectare FAIL: primul lot %', r; END IF;
  r := wa.srv_mesaje_scrie(v_c, 'asistent', v_lot);
  IF (r ->> 'inserate')::int <> 0 OR (r ->> 'existente')::int <> 2 OR jsonb_array_length(r -> 'diferite') <> 0 THEN RAISE EXCEPTION 't_colectare FAIL: fereastra suprapusa %', r; END IF;
  r := wa.srv_mesaje_scrie(v_c, 'asistent', jsonb_build_array(jsonb_build_object('cheie_sursa', 'dry_cheie_000001', 'directie', 'primit', 'ora_mesaj', '2026-12-06T10:00:00+02:00', 'text', 'EDITAT')));
  IF jsonb_array_length(r -> 'diferite') <> 1 OR (SELECT text FROM public.wa_mesaje WHERE cont = 'asistent' AND cheie_sursa = 'dry_cheie_000001') <> 'mesaj de proba 1' THEN
    RAISE EXCEPTION 't_colectare FAIL: mesajul editat a suprascris originalul %', r;
  END IF;
  r := wa.srv_mesaje_scrie(v_c, 'asistent', jsonb_build_array(jsonb_build_object('cheie_sursa', 'abc', 'directie', 'primit', 'ora_mesaj', '2026-12-06T10:00:00+02:00')));
  IF (r ->> 'cod') IS DISTINCT FROM 'MESAJ_INVALID' THEN RAISE EXCEPTION 't_colectare FAIL: lot invalid acceptat %', r; END IF;
  r := wa.srv_colectare_stare(v_c, 'asistent', 'dry_cheie_nepersistat', now(), true, false, 'x');
  IF (r ->> 'cod') IS DISTINCT FROM 'REPER_NEPERSISTAT' THEN RAISE EXCEPTION 't_colectare FAIL: progres pe reper nepersistat %', r; END IF;
  r := wa.srv_colectare_stare(v_c, 'asistent', 'dry_cheie_000002', '2026-12-06T10:05:00+02:00', true, false, 'CITIT_OK 2');
  IF (r ->> 'ok') IS DISTINCT FROM 'true' OR (SELECT reper_cheie FROM public.wa_colectari WHERE contact_id = v_c AND cont = 'asistent') <> 'dry_cheie_000002' THEN RAISE EXCEPTION 't_colectare FAIL: progres %', r; END IF;
  IF (SELECT count(*) FROM wa.srv_lista_alba() l WHERE l.contact_id = v_c AND l.cont = 'asistent' AND l.reper_cheie = 'dry_cheie_000002') <> 1 THEN RAISE EXCEPTION 't_colectare FAIL: lista alba'; END IF;
  RAISE NOTICE 'DRY 20270209a t_colectare OK';
END $t_colectare$;

DO $t_coada$
DECLARE v_c bigint := current_setting('dry.c')::bigint; v_f bigint := current_setting('dry.f')::bigint; r jsonb; v_id bigint;
  k1 constant uuid := 'd0000000-0000-4000-8000-0000000209c1'; k2 constant uuid := 'd0000000-0000-4000-8000-0000000209c2';
  zi constant timestamptz := '2026-12-07T10:00:00+02:00'; noapte constant timestamptz := '2026-12-07T23:00:00+02:00';
BEGIN
  r := wa.srv_trimitere_pune(k1, 'asistent', v_c, v_f, E'Buna,\r\nai primit PV-ul?  \n');
  IF (r ->> 'ok') IS DISTINCT FROM 'true' OR (r ->> 'existent') <> 'false' OR (r ->> 'stare') <> 'queued' THEN RAISE EXCEPTION 't_coada FAIL: pune %', r; END IF;
  r := wa.srv_trimitere_pune(k1, 'asistent', v_c, v_f, E'Buna,\nai primit PV-ul?');
  IF (r ->> 'existent') <> 'true' THEN RAISE EXCEPTION 't_coada FAIL: aceeasi cheie + acelasi text nu e existent %', r; END IF;
  r := wa.srv_trimitere_pune(k1, 'asistent', v_c, v_f, 'alt text');
  IF (r ->> 'cod') IS DISTINCT FROM 'CONFLICT_CHEIE' THEN RAISE EXCEPTION 't_coada FAIL: alt text pe aceeasi cheie %', r; END IF;
  r := wa.srv_trimitere_preia(k1, 'dry-executor', 300, NULL, noapte);
  IF (r ->> 'cod') IS DISTINCT FROM 'NOAPTE' THEN RAISE EXCEPTION 't_coada FAIL: preluarea noaptea fara acord %', r; END IF;
  r := wa.srv_trimitere_preia(k1, 'dry-executor', 300, NULL, zi);
  IF (r ->> 'ok') IS DISTINCT FROM 'true' OR (r ->> 'generatie')::int <> 1 OR (r ->> 'numar') <> '40710009999' OR (r ->> 'text') <> E'Buna,\nai primit PV-ul?' THEN RAISE EXCEPTION 't_coada FAIL: preia %', r; END IF;
  r := wa.srv_trimitere_marcheaza(k1, 0, 'dry_run_ok', 'x', NULL, NULL);
  IF (r ->> 'cod') IS DISTINCT FROM 'GENERATIE_VECHE' THEN RAISE EXCEPTION 't_coada FAIL: generatia veche acceptata %', r; END IF;
  r := wa.srv_trimitere_marcheaza(k1, 1, 'dry_run_ok', 'DRY_RUN_OK', NULL, NULL);
  IF (r ->> 'stare') IS DISTINCT FROM 'dry_run_ok' THEN RAISE EXCEPTION 't_coada FAIL: dry_run_ok %', r; END IF;
  r := wa.srv_trimitere_marcheaza(k1, 1, 'sent', 'SENT_OK', '2026-12-07T10:01:00+02:00', NULL);
  IF (r ->> 'stare') IS DISTINCT FROM 'sent' OR (r ->> 'mesaj_id') IS NULL THEN RAISE EXCEPTION 't_coada FAIL: sent %', r; END IF;
  IF (SELECT m.directie || '|' || m.colectat_de || '|' || m.cheie_sursa FROM public.wa_trimiteri t JOIN public.wa_mesaje m ON m.id = t.mesaj_id WHERE t.cheie_idempotenta = k1) <> 'trimis|trimitere|trimitere:' || k1::text THEN
    RAISE EXCEPTION 't_coada FAIL: jurnalul trimiterii';
  END IF;
  r := wa.srv_trimitere_preia(k1, 'dry-executor', 300, NULL, zi);
  IF (r ->> 'cod') IS DISTINCT FROM 'TERMINAL' THEN RAISE EXCEPTION 't_coada FAIL: repreluarea unei trimiteri sent %', r; END IF;
  -- incert → owner rezolvă
  r := wa.srv_trimitere_pune(k2, 'asistent', v_c, v_f, 'al doilea mesaj');
  r := wa.srv_trimitere_preia(k2, 'dry-executor', 300, NULL, zi);
  r := wa.srv_trimitere_marcheaza(k2, 1, 'incert', 'SENT_PENDING (fara bifa)', NULL, NULL);
  IF (r ->> 'stare') IS DISTINCT FROM 'incert' THEN RAISE EXCEPTION 't_coada FAIL: incert %', r; END IF;
  SELECT id INTO v_id FROM public.wa_trimiteri WHERE cheie_idempotenta = k2;
  PERFORM pg_temp.pv_ca('ni');
  BEGIN
    r := public.wa_owner_trimitere_rezolva(v_id, 'sent', 'x'); r := jsonb_build_object('cod', 'A_TRECUT');
  EXCEPTION WHEN OTHERS THEN r := jsonb_build_object('cod', SQLSTATE); END;
  IF (r ->> 'cod') <> '42501' THEN RAISE EXCEPTION 't_coada FAIL: non-owner a rezolvat (%)', r ->> 'cod'; END IF;
  PERFORM pg_temp.pv_pg();
  PERFORM pg_temp.pv_ca('ow');
  r := public.wa_owner_trimitere_rezolva(v_id, 'sent', 'am verificat conversatia: livrat');
  IF (r ->> 'ok') IS DISTINCT FROM 'true' OR (r ->> 'mesaj_id') IS NULL THEN RAISE EXCEPTION 't_coada FAIL: rezolvarea %', r; END IF;
  IF (SELECT count(*) FROM public.v_wa_fire_rezumat v WHERE v.id = v_f AND v.trimiteri_incerte = 0 AND v.mesaje_neprelucrate = 1) <> 1 THEN RAISE EXCEPTION 't_coada FAIL: vederea dupa rezolvare'; END IF;
  PERFORM pg_temp.pv_pg();
  RAISE NOTICE 'DRY 20270209a t_coada OK';
END $t_coada$;

DO $t_retentie$
DECLARE v_f bigint := current_setting('dry.f')::bigint; r jsonb; v_cod text;
BEGIN
  PERFORM pg_temp.pv_ca('ow');
  UPDATE public.wa_fire SET stare = 'inchis', rezumat_decizii = 'DRY: decizie de proba' WHERE id = v_f;
  PERFORM pg_temp.pv_pg();
  r := wa.srv_curatare_retentie(now() + interval '89 days');
  IF (r ->> 'fire')::int <> 0 OR (SELECT count(*) FROM public.wa_mesaje WHERE fir_id IS NULL AND sters_la IS NOT NULL) <> 0 THEN RAISE EXCEPTION 't_retentie FAIL: la 89 de zile s-a golit ceva %', r; END IF;
  r := wa.srv_curatare_retentie(now() + interval '91 days');
  IF (r ->> 'fire')::int <> 1 OR (SELECT count(*) FROM public.wa_mesaje WHERE contact_id = current_setting('dry.c')::bigint AND (text IS NOT NULL OR sters_la IS NULL)) <> 0
     OR (SELECT rezumat_decizii || ':' || (continut_sters_la IS NOT NULL)::text FROM public.wa_fire WHERE id = v_f) <> 'DRY: decizie de proba:true' THEN
    RAISE EXCEPTION 't_retentie FAIL: la 91 de zile %', r;
  END IF;
  PERFORM pg_temp.pv_ca('ow');
  BEGIN
    UPDATE public.wa_fire SET stare = 'deschis' WHERE id = v_f; v_cod := 'REDESCHIS';
  EXCEPTION WHEN OTHERS THEN v_cod := SQLSTATE; END;
  IF v_cod <> '23514' THEN RAISE EXCEPTION 't_retentie FAIL: firul golit s-a redeschis (%)', v_cod; END IF;
  PERFORM pg_temp.pv_pg();
  RAISE NOTICE 'DRY 20270209a t_retentie OK';
END $t_retentie$;

DO $gata$ BEGIN RAISE NOTICE 'DRY 20270209a TOTUL OK (urmeaza ROLLBACK: nimic ramane scris)'; END $gata$;
ROLLBACK;
