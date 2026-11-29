-- DRY 20270119a_polite_alerte_asigurari: se ruleaza DUPA 20270119a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_polite_alerte_asigurari_local.mjs). Nimic nu ramane scris; nu se trimite
-- nimic (fn_polite_alerte_rezerva NU se cheama aici: doar proba, care scrie randuri 'proba' anulate la ROLLBACK).
-- Conturi SINTETICE (fara date reale): own = owner (lista e doar a owner-ului), fin = cont fara drepturi. Fiecare pas ruleaza ca rolul
--   authenticated cu JWT-ul contului (ambele surse: request.jwt.claim.sub si request.jwt.claims), verificat la fiecare pas: auth.uid(),
--   current_user, rol fara BYPASSRLS.
--   t_lista    owner-ul adauga un destinatar Asigurari (adresa @gazpet.ro); refuzate (23514): Asigurari fara adresa, cu alt fel decat adresa,
--              cu adresa din afara domeniului, adresa scoasa ulterior, departament necunoscut; contul fara drepturi = 42501 (RLS neschimbat);
--   t_jurnal   jurnalul accepta departamentul asigurari; un departament necunoscut = 23514;
--   t_proba    o polita sintetica pe un contract existent (citit, nu modificat), care expira peste 10 zile: proba owner-ului scrie pentru
--              destinatarul Asigurari exact cate un rand pe fiecare polita in prag azi (numarate independent, din fn_polite_scadente),
--              cu departamentele {asigurari}, inclusiv randul politei sintetice.
-- FIXTURI: pe clona, daca profiles / contracte_polite cer alte coloane NOT NULL, se completeaza doar aici.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; v_own boolean; v_em text;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270119a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270119a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'polite_dest_asigurari_check') THEN
    RAISE EXCEPTION 't_lista FAIL: migrarea 20270119a nu e aplicata (polite_dest_asigurari_check lipseste)';
  END IF;
  FOR u, v_own, v_em IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000119a1'::uuid, true, 'dry.owner.0119@gazpet.ro'),
                                              ('f0000000-0000-4000-8000-0000000119a2'::uuid, false, 'dry.fin.0119@gazpet.ro')) v LOOP
    IF to_regclass('auth.users') IS NOT NULL THEN
      EXECUTE 'INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING' USING u;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass AND attname = 'role' AND NOT attisdropped) THEN
      EXECUTE 'INSERT INTO public.profiles (id, email, is_owner, role) VALUES ($1, $2, $3, ''teren'') ON CONFLICT (id) DO NOTHING' USING u, v_em, v_own;
    ELSE
      INSERT INTO public.profiles (id, email, is_owner) VALUES (u, v_em, v_own) ON CONFLICT (id) DO NOTHING;
    END IF;
  END LOOP;
END $fix$;
CREATE FUNCTION pg_temp.rd_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'own' THEN 'f0000000-0000-4000-8000-0000000119a1' ELSE 'f0000000-0000-4000-8000-0000000119a2' END::uuid $f$;
CREATE FUNCTION pg_temp.rd_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.rd_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.rd_u(k)
     OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'rd_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.rd_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'rd_postgres: rol %', current_user; END IF;
END $f$;
-- un destinatar scris ca owner-ul (RLS + triggerul de normalizare active); întoarce id-ul
CREATE FUNCTION pg_temp.rd_dest(k text, dep text, fel text, em text) RETURNS bigint LANGUAGE plpgsql AS $f$
DECLARE v bigint;
BEGIN
  PERFORM pg_temp.rd_ca(k);
  INSERT INTO public.polite_alerte_destinatari (departament, fel, nume, email) VALUES (dep, fel, 'DRY ' || dep, em) RETURNING id INTO v;
  PERFORM pg_temp.rd_postgres();
  RETURN v;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.rd_u(text), pg_temp.rd_ca(text), pg_temp.rd_postgres() TO authenticated;

-- ── t_lista ──
DO $t$
DECLARE v bigint; r record;
BEGIN
  v := pg_temp.rd_dest('own', 'asigurari', 'adresa', '  Dry.Asigurari.0119@Gazpet.RO ');
  IF v IS NULL OR (SELECT email FROM public.polite_alerte_destinatari WHERE id = v) IS DISTINCT FROM 'dry.asigurari.0119@gazpet.ro'
     OR (SELECT tipuri FROM public.polite_alerte_destinatari WHERE id = v) IS DISTINCT FROM ARRAY['GBE', 'CAR', 'GPL', 'avans', 'altul']
     OR (SELECT creat_de FROM public.polite_alerte_destinatari WHERE id = v) IS DISTINCT FROM pg_temp.rd_u('own') THEN
    RAISE EXCEPTION 't_lista FAIL: destinatarul Asigurari nu s-a scris normalizat (adresa, toate tipurile, autorul)';
  END IF;
  PERFORM set_config('dry.dest', v::text, true);
  FOR r IN SELECT * FROM (VALUES
      ('asigurari', 'adresa', NULL, 'Asigurari fara adresa'),
      ('asigurari', 'adresa', '   ', 'Asigurari cu adresa goala'),
      ('asigurari', 'sef_santier', NULL, 'Asigurari cu fel sef_santier'),
      ('asigurari', 'owneri', NULL, 'Asigurari cu fel owneri'),
      ('asigurari', 'adresa', 'cineva@exemplu.test', 'Asigurari cu adresa din afara domeniului'),
      ('necunoscut', 'adresa', 'dry.x.0119@gazpet.ro', 'departament necunoscut')
    ) x(dep, fel, em, ce) LOOP
    BEGIN
      PERFORM pg_temp.rd_dest('own', r.dep, r.fel, r.em);
      RAISE EXCEPTION 't_lista FAIL: % acceptat', r.ce;
    EXCEPTION WHEN check_violation THEN PERFORM pg_temp.rd_postgres();
    END;
  END LOOP;
  -- adresa scoasă ulterior (PATCH direct, ca ecranul) = refuz
  BEGIN
    PERFORM pg_temp.rd_ca('own');
    UPDATE public.polite_alerte_destinatari SET email = NULL WHERE id = v;
    RAISE EXCEPTION 't_lista FAIL: adresa scoasa de pe un destinatar Asigurari';
  EXCEPTION WHEN check_violation THEN PERFORM pg_temp.rd_postgres();
  END;
  -- contul fără drepturi: RLS-ul listei (doar owner) neschimbat
  BEGIN
    PERFORM pg_temp.rd_dest('fin', 'asigurari', 'adresa', 'dry.fin.0119@gazpet.ro');
    RAISE EXCEPTION 't_lista FAIL: cont fara drepturi a adaugat in lista';
  EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
  END;
  PERFORM pg_temp.rd_ca('fin');
  IF EXISTS (SELECT 1 FROM public.polite_alerte_destinatari) THEN RAISE EXCEPTION 't_lista FAIL: contul fara drepturi vede lista'; END IF;
  PERFORM pg_temp.rd_postgres();
  RAISE NOTICE 'DRY 20270119a t_lista OK';
END $t$;

-- ── t_jurnal ──
DO $t$
BEGIN
  INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare)
  VALUES ('dry0119|15|-|dry.asigurari.0119@gazpet.ro', gen_random_uuid(), DATE '2026-12-01', 'contract', 0, '15', ARRAY['asigurari'], 'dry.asigurari.0119@gazpet.ro', '{}'::jsonb, 'proba');
  BEGIN
    INSERT INTO public.polite_alerte_jurnal (cheie, lot, zi, sursa, ref_id, prag, departamente, destinatar_email, rand, stare)
    VALUES ('dry0119|15|-|x', gen_random_uuid(), DATE '2026-12-01', 'contract', 0, '15', ARRAY['asigurari', 'necunoscut'], NULL, '{}'::jsonb, 'proba');
    RAISE EXCEPTION 't_jurnal FAIL: departament necunoscut acceptat in jurnal';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  DELETE FROM public.polite_alerte_jurnal WHERE cheie = 'dry0119|15|-|dry.asigurari.0119@gazpet.ro';
  RAISE NOTICE 'DRY 20270119a t_jurnal OK';
END $t$;

-- ── t_proba ──
DO $t$
DECLARE v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date; v_ct bigint; v_pol bigint; v_asteptat integer; v_are integer; v_alt integer;
  v_r jsonb;
BEGIN
  SELECT min(id) INTO v_ct FROM public.contracte_terti;
  IF v_ct IS NULL THEN RAISE EXCEPTION 't_proba FAIL: niciun contract pe care sa pun polita sintetica'; END IF;
  INSERT INTO public.contracte_polite (contract_id, tip, asigurator, nr_polita, data_expirare, status)
  VALUES (v_ct, 'CAR', 'DRY ASIGURATOR', 'DRY-0119', v_azi + 10, 'activa') RETURNING id INTO v_pol;
  -- așteptat, numărat independent: polițele din prag azi (o singură definiție, fn_polite_scadente), fără cele deja anunțate acestei adrese
  SELECT count(*) INTO v_asteptat FROM public.fn_polite_scadente(v_azi) s
   WHERE s.prag IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.polite_alerte_jurnal j WHERE j.stare <> 'proba'
                       AND j.cheie = s.cheie || '|' || s.prag || '|' || coalesce(s.data_expirare::text, '-') || '|dry.asigurari.0119@gazpet.ro');
  IF v_asteptat < 1 THEN RAISE EXCEPTION 't_proba FAIL: polita sintetica nu e in prag (%)', v_asteptat; END IF;
  PERFORM pg_temp.rd_ca('own');
  v_r := public.fn_polite_alerte_proba(v_azi);
  PERFORM pg_temp.rd_postgres();
  SELECT count(*) FILTER (WHERE j.departamente = ARRAY['asigurari']), count(*) FILTER (WHERE j.departamente <> ARRAY['asigurari'])
    INTO v_are, v_alt
    FROM public.polite_alerte_jurnal j WHERE j.stare = 'proba' AND j.lot = (v_r ->> 'lot')::uuid AND j.destinatar_email = 'dry.asigurari.0119@gazpet.ro';
  IF v_are IS DISTINCT FROM v_asteptat OR v_alt <> 0 THEN
    RAISE EXCEPTION 't_proba FAIL: destinatarul Asigurari are % randuri {asigurari} (astept %) si % cu alte departamente', v_are, v_asteptat, v_alt;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.polite_alerte_jurnal j WHERE j.stare = 'proba' AND j.lot = (v_r ->> 'lot')::uuid
                   AND j.destinatar_email = 'dry.asigurari.0119@gazpet.ro' AND j.ref_id = v_pol AND j.sursa = 'contract' AND j.prag = '15'
                   AND j.rand ->> 'nr_polita' = 'DRY-0119') THEN
    RAISE EXCEPTION 't_proba FAIL: polita sintetica lipseste din proba destinatarului Asigurari';
  END IF;
  RAISE NOTICE 'DRY 20270119a t_proba OK (% polite in prag azi pentru Asigurari)', v_are;
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270119a TOTUL OK'; END $t$;
ROLLBACK;
