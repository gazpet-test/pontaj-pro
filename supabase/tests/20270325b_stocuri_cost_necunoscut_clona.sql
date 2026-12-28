-- Proba pe CLONA pentru 20270325b (costul mediu necunoscut ramane necunoscut la o intrare cu pret). O ruleaza sesiunea coordonatoare, DOAR
-- pe clona, DUPA aplicarea migrarii prin runner (apply -> revenire -> re-apply). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270325b_stocuri_cost_necunoscut_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Datele probei sunt CREATE DE EA (repere PROBA325B_<caz>_<txid>, la sediu), prin pozitii de stoc scrise direct si miscari inserate direct
-- (trigger-ul e acelasi pe orice cale: comenzi, transferuri, ajustari), cu tipurile REALE de miscare din CHECK-ul stocuri_miscari_tip_check
-- (20270110a: intrare_achizitie, ajustare_plus, consum_proiect, transfer_in ...; un tip inventat ar fi refuzat inaintea verificarii costului).
-- Asteptarile sunt aritmetica, nu codul:
--   S1 (cazul din review): 100 buc cu cost NECUNOSCUT + 1 buc la 50 lei -> 101 buc, costul ramane NECUNOSCUT (nu 50 => 5.050 lei);
--   S2 pozitie noua, 10 buc la 50 -> cost 50;            S3 pozitie GOALA (0 buc, cost necunoscut) + 5 buc la 20 -> cost 20 (ca azi);
--   S4 10 buc la 10 + 10 buc la 30 -> 20 buc, cost 20;   S5 10 buc la 10 + 5 buc FARA pret (ajustare_plus) -> 15 buc, cost 10;
--   S6 100 buc cost necunoscut, iesire 10 (consum_proiect) -> 90 buc, cost necunoscut;  S7 (transfer) destinatie 20 buc cost necunoscut + transfer_in 5 buc la
--   pretul sursei 12 -> 25 buc, costul destinatiei ramane necunoscut;  S8 (review runda 2) destinatie 10 buc la 20 + transfer_in 1 buc FARA
--   pret (sursa cu cost necunoscut) -> 11 buc, costul destinatiei devine necunoscut (nu 20 => 220 lei);  S9 = S8 prin RPC-ul real al
--   transferului (fn_transfer_executa, sediu -> primul proiect de pe clona): sursa 5 buc fara cost -> 1 buc la proiect peste 10 x 20 -> 11, necunoscut;
--   S10 (review runda 3) transportul direct real (fn_cf_intra_stoc cu transfer la proiect) al unei linii FARA pret: sediul 10 x 20 si proiectul
--   10 x 20 -> sediul 10 / necunoscut, proiectul 11 / necunoscut (azi: sediul ramanea la 20 si proiectul primea 20 ca pret "cunoscut").
-- Iesirea: NOTICE "OK S1".."OK S10" (S9 / S10 "NEACOPERIT" daca pe clona nu exista niciun proiect) si, la final, "PROBA_20270325b_GATA neacoperite=<n>".
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;

DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM '3a3e3e5fc7fb9feefea0b0b50e0a257a' THEN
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
    ['S1', '100', NULL, '1', '50', 'intrare_achizitie', '101', NULL],
    ['S2', NULL, NULL, '10', '50', 'intrare_achizitie', '10', '50'],
    ['S3', '0', NULL, '5', '20', 'intrare_achizitie', '5', '20'],
    ['S4', '10', '10', '10', '30', 'intrare_achizitie', '20', '20'],
    ['S5', '10', '10', '5', NULL, 'ajustare_plus', '15', '10'],
    ['S6', '100', NULL, '-10', NULL, 'consum_proiect', '90', NULL],
    ['S7', '20', NULL, '5', '12', 'transfer_in', '25', NULL],
    ['S8', '10', '20', '1', NULL, 'transfer_in', '11', NULL]];
  i int;
BEGIN
  FOR i IN 1..8 LOOP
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

-- S9: acelasi caz prin RPC-ul real al transferului (fn_transfer_executa trimite pe transfer_in pretul = costul sursei, aici NULL), ca owner
-- logat (functia cere auth.uid() si dreptul de stoc); sursa = sediu (5 buc, cost necunoscut), destinatia = primul proiect de pe clona (10 x 20)
DO $s9$
DECLARE
  v_s text := current_setting('proba.sufix'); v_r text := 'PROBA325B_S9_' || current_setting('proba.sufix'); v_r2 text := 'PROBA325B_S10_' || current_setting('proba.sufix');
  v_p bigint; v_st record; v_tr bigint; v_cf bigint; v_lid bigint; v_j jsonb;
BEGIN
  SELECT min(p.id) INTO v_p FROM public.executie_proiecte p;
  IF v_p IS NULL THEN
    PERFORM set_config('proba.neacoperit', '1', true);
    RAISE NOTICE 'NEACOPERIT S9: pe clona nu exista niciun proiect (executie_proiecte), transferul real si transportul direct (S10) nu se pot proba';
    RETURN;
  END IF;
  PERFORM set_config('proba.neacoperit', '0', true);
  PERFORM set_config('request.jwt.claim.sub', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner ORDER BY p.id LIMIT 1), true);
  IF current_setting('request.jwt.claim.sub', true) IS NULL OR current_setting('request.jwt.claim.sub', true) = '' THEN
    RAISE EXCEPTION 'PROBA S9: niciun owner in profiles pe clona';
  END IF;
  INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('sediu', NULL, v_r, 'buc', 5, NULL);
  INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('proiect', v_p, v_r, 'buc', 10, 20);
  v_tr := public.fn_transfer_executa('sediu', NULL, 'proiect', v_p, 'Proba 20270325b S9',
            jsonb_build_array(jsonb_build_object('material_denumire', v_r, 'um', 'buc', 'cantitate', 1)));
  SELECT s.cantitate, s.cost_mediu INTO v_st FROM public.stocuri s WHERE s.locatie_tip = 'proiect' AND s.locatie_id = v_p AND s.material_denumire = v_r;
  IF NOT FOUND OR (v_st.cantitate = 11) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S9: destinatia are % buc dupa transferul real #% (asteptat 11)', coalesce(v_st.cantitate::text, 'NULL'), v_tr;
  END IF;
  IF v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S9: costul destinatiei a ramas % dupa un transfer din sursa cu cost necunoscut (asteptat: necunoscut / NULL)', v_st.cost_mediu;
  END IF;
  SELECT s.cantitate, s.cost_mediu INTO v_st FROM public.stocuri s WHERE s.locatie_tip = 'sediu' AND s.locatie_id IS NULL AND s.material_denumire = v_r;
  IF (v_st.cantitate = 4) IS NOT TRUE OR v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S9: sursa are % buc / cost % (asteptat 4 / necunoscut)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  RAISE NOTICE 'OK S9: transferul real #% din sursa fara cost: destinatia 11 buc, cost necunoscut; sursa 4 buc', v_tr;
  -- S10 (review runda 3): transportul direct real (fn_cf_intra_stoc cu transfer la proiect) al unei linii FARA pret: sediul 10 x 20 si proiectul
  -- 10 x 20 -> intrarea fara pret face sediul necunoscut, transferul duce NULL spre proiect -> sediul 10 / necunoscut, proiectul 11 / necunoscut
  -- (azi: sediul ramanea la 20 si proiectul primea 20 ca pret "cunoscut"). Comanda de proba: EUR cu curs, emisa apoi receptionata, pe proiect.
  INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('sediu', NULL, v_r2, 'buc', 10, 20);
  INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('proiect', v_p, v_r2, 'buc', 10, 20);
  INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron, proiect_id)
  VALUES ('PROBA325B_S10_' || v_s, 'santier', 'EUR', 'emisa', 5, v_p) RETURNING id INTO v_cf;
  INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_cf, v_r2, 'buc', 1, NULL) RETURNING id INTO v_lid;
  UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = v_cf;
  v_j := public.fn_cf_intra_stoc(gen_random_uuid(), v_lid, 1, true);
  SELECT s.cantitate, s.cost_mediu INTO v_st FROM public.stocuri s WHERE s.locatie_tip = 'sediu' AND s.locatie_id IS NULL AND s.material_denumire = v_r2;
  IF (v_st.cantitate = 10) IS NOT TRUE OR v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S10: sediul are % buc / cost % dupa transportul direct fara pret (asteptat 10 / necunoscut)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  SELECT s.cantitate, s.cost_mediu INTO v_st FROM public.stocuri s WHERE s.locatie_tip = 'proiect' AND s.locatie_id = v_p AND s.material_denumire = v_r2;
  IF NOT FOUND OR (v_st.cantitate = 11) IS NOT TRUE OR v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S10: proiectul are % buc / cost % dupa transportul direct fara pret (asteptat 11 / necunoscut)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  IF EXISTS (SELECT 1 FROM public.stocuri_miscari m WHERE m.material_denumire = v_r2 AND m.tip IN ('intrare_achizitie', 'transfer_in') AND m.pret_unitar IS NOT NULL) THEN
    RAISE EXCEPTION 'PROBA S10: o miscare a transportului direct fara pret are pret scris';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'OK S10: transportul direct real (intrare #%) al unei linii fara pret: sediul 10 / necunoscut, proiectul 11 / necunoscut', coalesce(v_j ->> 'miscare_id', '?');
END $s9$;

SELECT 'PROBA_20270325b_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
