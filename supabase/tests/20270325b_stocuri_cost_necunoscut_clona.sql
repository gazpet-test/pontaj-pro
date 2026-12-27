-- Proba pe CLONA pentru 20270325b (costul mediu necunoscut ramane necunoscut la o intrare cu pret). O ruleaza sesiunea coordonatoare, DOAR
-- pe clona, DUPA aplicarea migrarii prin runner (apply -> revenire -> re-apply). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270325b_stocuri_cost_necunoscut_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Datele probei sunt CREATE DE EA (repere PROBA325B_<caz>_<txid>, la sediu), prin pozitii de stoc scrise direct si miscari inserate direct
-- (trigger-ul e acelasi pe orice cale: comenzi, transferuri, ajustari). Asteptarile sunt aritmetica, nu codul:
--   S1 (cazul din review): 100 buc cu cost NECUNOSCUT + 1 buc la 50 lei -> 101 buc, costul ramane NECUNOSCUT (nu 50 => 5.050 lei);
--   S2 pozitie noua, 10 buc la 50 -> cost 50;            S3 pozitie GOALA (0 buc, cost necunoscut) + 5 buc la 20 -> cost 20 (ca azi);
--   S4 10 buc la 10 + 10 buc la 30 -> 20 buc, cost 20;   S5 10 buc la 10 + 5 buc FARA pret -> 15 buc, cost 10;
--   S6 100 buc cost necunoscut, iesire 10 -> 90 buc, cost necunoscut;  S7 (transfer) destinatie 20 buc cost necunoscut + transfer_in 5 buc la
--   pretul sursei 12 -> 25 buc, costul destinatiei ramane necunoscut.
-- Iesirea: NOTICE "OK S1".."OK S7" si, la final, "PROBA_20270325b_GATA".
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;

DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM 'e737cc4f4e40c4d6621abd5f46709433' THEN
    RAISE EXCEPTION 'PROBA: 20270325b nu e aplicata pe clona (corpul fn_stocuri_aplica_miscare nu e cel livrat)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.stocuri_miscari'::regclass AND t.tgname = 'trg_stocuri_aplica_miscare' AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'PROBA: trigger-ul trg_stocuri_aplica_miscare lipseste sau e dezactivat';
  END IF;
  PERFORM set_config('proba.sufix', txid_current()::text, true);
  RAISE NOTICE 'OK migrarea 20270325b aplicata; trigger-ul activ';
END $pre$;

DO $s$
DECLARE
  v_s text := current_setting('proba.sufix'); v_r text; v_st record;
  -- (caz, cantitate initiala sau NULL = pozitie absenta, cost initial, delta, pret, tip, cantitate asteptata, cost asteptat sau 'NULL')
  v_cazuri text[][] := ARRAY[
    ['S1', '100', NULL, '1', '50', 'intrare', '101', NULL],
    ['S2', NULL, NULL, '10', '50', 'intrare', '10', '50'],
    ['S3', '0', NULL, '5', '20', 'intrare', '5', '20'],
    ['S4', '10', '10', '10', '30', 'intrare', '20', '20'],
    ['S5', '10', '10', '5', NULL, 'intrare', '15', '10'],
    ['S6', '100', NULL, '-10', NULL, 'iesire', '90', NULL],
    ['S7', '20', NULL, '5', '12', 'transfer_in', '25', NULL]];
  i int;
BEGIN
  FOR i IN 1..7 LOOP
    v_r := 'PROBA325B_' || v_cazuri[i][1] || '_' || v_s;
    IF EXISTS (SELECT 1 FROM public.stocuri s WHERE s.material_denumire = v_r) THEN RAISE EXCEPTION 'PROBA %: reperul % exista deja pe clona', v_cazuri[i][1], v_r; END IF;
    IF v_cazuri[i][2] IS NOT NULL THEN
      INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu)
      VALUES ('sediu', NULL, v_r, 'buc', v_cazuri[i][2]::numeric, v_cazuri[i][3]::numeric);
    END IF;
    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, pret_unitar)
    VALUES ('sediu', NULL, v_r, 'buc', v_cazuri[i][4]::numeric, v_cazuri[i][6], 'Proba 20270325b ' || v_cazuri[i][1], v_cazuri[i][5]::numeric);
    SELECT s.cantitate, s.cost_mediu INTO v_st FROM public.stocuri s WHERE s.locatie_tip = 'sediu' AND s.locatie_id IS NULL AND s.material_denumire = v_r;
    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA %: pozitia de stoc a reperului nu exista dupa miscare', v_cazuri[i][1]; END IF;
    IF (v_st.cantitate = v_cazuri[i][7]::numeric) IS NOT TRUE THEN
      RAISE EXCEPTION 'PROBA %: cantitatea % (asteptat %)', v_cazuri[i][1], coalesce(v_st.cantitate::text, 'NULL'), v_cazuri[i][7];
    END IF;
    IF v_cazuri[i][8] IS NULL THEN
      IF v_st.cost_mediu IS NOT NULL THEN
        RAISE EXCEPTION 'PROBA %: costul mediu a devenit % (asteptat: ramane necunoscut / NULL)', v_cazuri[i][1], v_st.cost_mediu;
      END IF;
    ELSIF (round(v_st.cost_mediu, 4) = v_cazuri[i][8]::numeric) IS NOT TRUE THEN
      RAISE EXCEPTION 'PROBA %: costul mediu % (asteptat %)', v_cazuri[i][1], coalesce(v_st.cost_mediu::text, 'NULL'), v_cazuri[i][8];
    END IF;
    RAISE NOTICE 'OK %: % buc, cost mediu %', v_cazuri[i][1], v_st.cantitate, coalesce(v_st.cost_mediu::text, 'necunoscut');
  END LOOP;
END $s$;

SELECT 'PROBA_20270325b_GATA' AS rezultat;
ROLLBACK;
