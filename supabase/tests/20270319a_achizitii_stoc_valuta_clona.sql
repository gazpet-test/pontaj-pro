-- Proba pe CLONA pentru 20270319a (intrarea in stoc din comenzi in valuta). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA
-- aplicarea migrarii prin runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270319a_achizitii_stoc_valuta_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Ce dovedeste:
--   B.  corpul livrat (md5) si, daca pe clona exista o linie de comanda EUR cu pret diferit de 0 gata de intrare in stoc (comanda eligibila:
--       fara servicii, status cu receptie), intrarea ei: miscarea EXISTA, pretul miscarii = NULL si motivul cu pretul in valuta (moneda scrisa
--       ca pe comanda); o linie RON, daca exista: pretul ramane al liniei; o linie cu pret 0 in alta moneda decat lei, daca exista: pretul
--       miscarii = 0 (nu NULL), fara marcaj. Lipsa unei astfel de linii = "NEACOPERIT" (nu esec). Un NULL in verificari = esec.
--   Apelul se face ca utilizator logat (rol authenticated + JWT de owner), pe calea ecranelor.
-- Iesirea: NOTICE "OK ..." / "NEACOPERIT ..." si, la final, "PROBA_20270319a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;

-- 0. preconditii: migrarea aplicata (corpul livrat), owner pentru JWT
DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)')) IS DISTINCT FROM '9c8cdceedb8d9a9db4de97580a0fa4dd' THEN
    RAISE EXCEPTION 'PROBA: 20270319a nu e aplicata pe clona (corpul livrat lipseste)';
  END IF;
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA: niciun owner pe clona'; END IF;
  IF has_function_privilege('anon', 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: drepturile pe fn_cf_intra_stoc nu sunt cele din 20270110a';
  END IF;
  RAISE NOTICE 'OK migrarea aplicata; drepturile functiei de intrare in stoc = cele de azi';
END $pre$;
SELECT set_config('request.jwt.claim.sub', current_setting('proba.owner'), true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('proba.owner'))::text, true);

-- B. intrarea in stoc: o linie EUR cu pret (nu 0), o linie RON si o linie cu pret 0 in alta moneda decat lei, daca exista, cate 0.001 din
--    cantitatea primita neintrata
DO $b$
DECLARE v_l record; v_r jsonb; v_m record; v_caz text;
BEGIN
  FOREACH v_caz IN ARRAY ARRAY['EUR', 'RON', 'ZERO'] LOOP
    -- linia aleasa trebuie sa fie si ELIGIBILA pentru intrare (aceleasi conditii ca fn_cf_linie_pregateste_intern, 20270110a: comanda
    -- fara servicii, in statusurile cu receptie), altfel refuzul legitim al RPC-ului ar trece drept esec al probei
    SELECT l.id, l.pret_unitar, c.numar_comanda, btrim(c.moneda) AS moneda_sursa INTO v_l
      FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
     WHERE CASE v_caz
             WHEN 'EUR' THEN upper(btrim(coalesce(c.moneda, ''))) = 'EUR' AND l.pret_unitar <> 0
             WHEN 'RON' THEN upper(btrim(coalesce(c.moneda, ''))) = 'RON'
             ELSE upper(btrim(coalesce(c.moneda, ''))) NOT IN ('RON', 'LEI') AND l.pret_unitar = 0
           END
       AND l.intrare_reconciliata AND l.pret_unitar IS NOT NULL
       AND l.cantitate_primita - l.cantitate_intrata_stoc >= 0.001 AND (c.livrare_tip = 'sediu' OR c.proiect_id IS NOT NULL)
       AND c.este_servicii IS FALSE AND c.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc')
       AND l.denumire IS NOT NULL AND l.um IS NOT NULL
     ORDER BY l.id LIMIT 1;
    IF v_l.id IS NULL THEN
      RAISE NOTICE 'NEACOPERIT B %: nicio linie % gata de intrare in stoc pe clona', v_caz, v_caz;
      CONTINUE;
    END IF;
    -- apelul ca utilizator logat (owner), ca din ecran
    SET LOCAL ROLE authenticated;
    v_r := public.fn_cf_intra_stoc(gen_random_uuid(), v_l.id, 0.001, false);
    RESET ROLE;
    SELECT sm.pret_unitar, sm.motiv INTO v_m FROM public.stocuri_miscari sm WHERE sm.id = (v_r ->> 'miscare_id')::bigint;
    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: miscarea % intoarsa de RPC nu exista', v_caz, coalesce(v_r ->> 'miscare_id', 'NULL'); END IF;
    -- predicatele complete trebuie sa fie TRUE (un NULL in pret / motiv nu trece drept "OK"); moneda din motiv = cea din comanda, asa cum e scrisa
    IF v_caz = 'EUR' THEN
      IF (v_m.pret_unitar IS NULL AND v_m.motiv LIKE '%fara curs: cost necunoscut in lei' AND v_m.motiv LIKE '% ' || v_l.moneda_sursa || ' / %') IS NOT TRUE THEN
        RAISE EXCEPTION 'PROBA B EUR: miscarea are pret % / motiv "%"', coalesce(v_m.pret_unitar::text, 'NULL'), coalesce(v_m.motiv, 'NULL');
      END IF;
    ELSIF v_caz = 'RON' THEN
      IF (v_m.pret_unitar = v_l.pret_unitar AND v_m.motiv NOT LIKE '%fara curs%') IS NOT TRUE THEN
        RAISE EXCEPTION 'PROBA B RON: miscarea are pret % (linia %) / motiv "%"', coalesce(v_m.pret_unitar::text, 'NULL'), v_l.pret_unitar, coalesce(v_m.motiv, 'NULL');
      END IF;
    ELSIF (v_m.pret_unitar = 0 AND v_m.motiv NOT LIKE '%fara curs%') IS NOT TRUE THEN
      RAISE EXCEPTION 'PROBA B ZERO: miscarea are pret % (asteptat 0) / motiv "%"', coalesce(v_m.pret_unitar::text, 'NULL'), coalesce(v_m.motiv, 'NULL');
    END IF;
    RAISE NOTICE 'OK B %: pretul miscarii % (comanda %)', v_caz, coalesce(v_m.pret_unitar::text, 'NULL (necunoscut in lei)'), v_l.numar_comanda;
  END LOOP;
END $b$;

SELECT 'PROBA_20270319a_GATA' AS rezultat;
ROLLBACK;
