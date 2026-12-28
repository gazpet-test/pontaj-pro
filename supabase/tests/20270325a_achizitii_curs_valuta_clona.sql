-- Proba pe CLONA pentru 20270325a (cursul comenzilor in alta moneda si intrarea in stoc in lei). O ruleaza sesiunea coordonatoare, DOAR pe
-- clona, DUPA aplicarea migrarii prin runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270325a_achizitii_curs_valuta_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Datele probei sunt CREATE DE EA (comenzi PROBA325_*, reper PROBA325_R_<txid>, la sediu, fara proiect / furnizor), ca utilizator logat
-- (rol authenticated + JWT de owner), pe calea ecranelor (INSERT / UPDATE pe tabele, RPC fn_cf_intra_stoc).
-- Ce dovedeste (orice abatere = EXCEPTION, ON_ERROR_STOP, ROLLBACK):
--   A. regula serverului: emiterea in EUR fara curs = refuz CF_CURS_LIPSA (la INSERT si la trecerea draft -> emisa); cu curs = trece; RON cu
--      curs = refuz CF_CURS_INUTIL; dupa dovada de receptie, schimbarea cursului / monedei = refuz CF_CURS_INGHETAT; inghetarea e permanenta
--      (marcajul curs_inghetat_la ramane si daca statusul se intoarce la emisa; marcajul nu se sterge de mana); pragul de aprobare (2.500
--      lei) pe server: cursul care duce o comanda emisa fara aprobare peste prag = refuz CF_PRAG_APROBARE, emiterea la prag fara aprobare =
--      refuz, cu aprobarea completa trece (A7, review r5).
--   B. scenariul 5.200 lei pe ACELASI reper nou: 100 buc x 10 EUR la curs 5 -> miscare 50 lei, stoc 100 buc, cost 50, valoare 5.000;
--      + 1 buc x 200 RON -> 101 buc, valoare 5.200 (nu 20.200); + 100 buc gratuite (0 EUR) -> 201 buc, valoare tot 5.200, cost 5200/201.
--      Valorile asteptate sunt aritmetica (nu codul); costul mediu se compara cu 4 zecimale, valoarea cu 2.
--   C. comenzile VECHI (emise in alta moneda, fara curs), daca exista pe clona: schimbarea monedei in alta valuta fara curs = refuz (CF_CURS_LIPSA,
--      sau CF_CURS_INGHETAT daca are dovada de receptie); completarea cursului e permisa (si dupa receptie; cu dovada, marcajul inghetarii se
--      pune atunci); apoi schimbarea lui = refuz CF_CURS_INGHETAT daca are dovada de receptie; o linie a ei gata de intrare: fara curs = refuz
--      CF_CURS_LIPSA (nimic scris), cu cursul completat = pretul miscarii = pretul liniei x curs, rotunjit la 4 zecimale. Lipsa unei astfel de
--      comenzi = "NEACOPERIT C" (nu esec); A si B sunt pe date proprii si nu pot fi neacoperite (A5 e neacoperit doar daca statusul nu se poate
--      intoarce pe clona din alt motiv, spus in NOTICE).
-- Iesirea: NOTICE "OK ..." / "NEACOPERIT ..." si, la final, "PROBA_20270325a_GATA neacoperite=<n>"; n > 0 inseamna ca sectiunea C NU a fost
-- dovedita pe clona (se spune in raport, nu se trece sub tacere).
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_temp;

-- 0. preconditii: migrarea aplicata (corpul livrat, coloana, trigger-ul), owner pentru JWT
DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)')) IS DISTINCT FROM '6f873b96f17e15219ea2171a9ed81621'
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor'::regclass AND t.tgname = 'trg_cf_curs_valuta') THEN
    RAISE EXCEPTION 'PROBA: 20270325a nu e aplicata pe clona (corpul livrat / coloana / trigger-ul lipsesc)';
  END IF;
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA: niciun owner pe clona'; END IF;
  IF has_function_privilege('anon', 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: drepturile pe fn_cf_intra_stoc nu sunt cele de azi';
  END IF;
  PERFORM set_config('proba.sufix', txid_current()::text, true);
  PERFORM set_config('proba.neacoperit', '0', true);
  RAISE NOTICE 'OK migrarea aplicata; drepturile functiei de intrare in stoc = cele de azi';
END $pre$;
SELECT set_config('request.jwt.claim.sub', current_setting('proba.owner'), true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('proba.owner'))::text, true);

-- A. regula serverului pe comenzi create de proba (ca utilizator logat)
DO $a$
DECLARE v_s text := current_setting('proba.sufix'); v_id bigint; v_lid bigint; v_curs numeric; v_marcaj timestamptz; v_a5 text := 'inghetarea ramane si cu statusul intors la emisa;';
BEGIN
  SET LOCAL ROLE authenticated;
  -- A1: INSERT emisa in EUR fara curs = refuz
  BEGIN
    INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('PROBA325_A1_' || v_s, 'sediu', 'EUR', 'emisa');
    RAISE EXCEPTION 'PROBA A1: emiterea in EUR fara curs a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_LIPSA:%' THEN RAISE; END IF;
  END;
  -- A2: draft EUR fara curs = ok; draft -> emisa fara curs = refuz; cu curs 5 -> emisa = ok
  INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('PROBA325_A2_' || v_s, 'sediu', 'EUR', 'draft') RETURNING id INTO v_id;
  BEGIN
    UPDATE public.comenzi_furnizor SET status = 'emisa' WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A2: trecerea la emisa in EUR fara curs a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_LIPSA:%' THEN RAISE; END IF;
  END;
  UPDATE public.comenzi_furnizor SET curs_ron = 5, status = 'emisa' WHERE id = v_id;
  SELECT curs_ron INTO v_curs FROM public.comenzi_furnizor WHERE id = v_id;
  IF (v_curs = 5) IS NOT TRUE THEN RAISE EXCEPTION 'PROBA A2: cursul nu s-a scris (%)', coalesce(v_curs::text, 'NULL'); END IF;
  -- A3: RON cu curs = refuz
  BEGIN
    INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron) VALUES ('PROBA325_A3_' || v_s, 'sediu', 'RON', 'draft', 5);
    RAISE EXCEPTION 'PROBA A3: comanda in RON cu curs a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_INUTIL:%' THEN RAISE; END IF;
  END;
  -- A4: inainte de receptie cursul se schimba (5 -> 4.9); dupa dovada de receptie (status receptionata) cursul si moneda nu se mai schimba
  UPDATE public.comenzi_furnizor SET curs_ron = 4.9 WHERE id = v_id;
  INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_id, 'PROBA325_RA_' || v_s, 'buc', 2, 10) RETURNING id INTO v_lid;
  UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = v_id;
  BEGIN
    UPDATE public.comenzi_furnizor SET curs_ron = 6 WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A4: schimbarea cursului dupa receptie a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_INGHETAT:%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.comenzi_furnizor SET moneda = 'RON', curs_ron = NULL WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A4: schimbarea monedei dupa receptie a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_INGHETAT:%' THEN RAISE; END IF;
  END;
  SELECT curs_ron, curs_inghetat_la INTO v_curs, v_marcaj FROM public.comenzi_furnizor WHERE id = v_id;
  IF (v_curs = 4.9) IS NOT TRUE THEN RAISE EXCEPTION 'PROBA A4: cursul s-a schimbat totusi (%)', coalesce(v_curs::text, 'NULL'); END IF;
  IF v_marcaj IS NULL THEN RAISE EXCEPTION 'PROBA A4: marcajul inghetarii (curs_inghetat_la) lipseste dupa receptie'; END IF;
  -- A5: inghetarea e permanenta: daca statusul se poate intoarce la emisa (alte reguli ale clonei pot refuza intoarcerea - atunci A5 e
  -- neacoperit, spus), cursul tot nu se mai schimba (marcajul ramane)
  BEGIN
    UPDATE public.comenzi_furnizor SET status = 'emisa' WHERE id = v_id;
  EXCEPTION WHEN OTHERS THEN
    v_a5 := 'A5 NEACOPERIT (statusul nu se poate intoarce pe clona: ' || left(SQLERRM, 80) || ');';
    PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::int + 1)::text, true);
  END;
  IF v_a5 NOT LIKE 'A5 NEACOPERIT%' THEN
    BEGIN
      UPDATE public.comenzi_furnizor SET curs_ron = 6 WHERE id = v_id;
      RAISE EXCEPTION 'PROBA A5: schimbarea cursului dupa intoarcerea statusului la emisa a trecut';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'CF_CURS_INGHETAT:%' THEN RAISE; END IF;
    END;
    SELECT curs_inghetat_la INTO v_marcaj FROM public.comenzi_furnizor WHERE id = v_id;
    IF v_marcaj IS NULL THEN RAISE EXCEPTION 'PROBA A5: marcajul inghetarii a disparut la intoarcerea statusului'; END IF;
  END IF;
  -- A6: marcajul inghetarii nu se sterge / muta de mana
  BEGIN
    UPDATE public.comenzi_furnizor SET curs_inghetat_la = NULL WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A6: stergerea marcajului inghetarii a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_INGHETAT:%' THEN RAISE; END IF;
  END;
  -- A7 (review r5): pragul de aprobare (2.500 lei) pe server. 500 buc x 1 EUR la 4.99 = 2.495 lei: draft -> emisa direct; cursul 5.01 (2.505 lei)
  -- pe comanda emisa fara aprobare = refuz CF_PRAG_APROBARE, cursul ramane; 4.98 (2.490 lei) trece. Asteptarile sunt aritmetica, nu codul.
  INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron) VALUES ('PROBA325_A7_' || v_s, 'sediu', 'EUR', 'draft', 4.99) RETURNING id INTO v_id;
  INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_id, 'PROBA325_RA7_' || v_s, 'buc', 500, 1);
  UPDATE public.comenzi_furnizor SET status = 'emisa' WHERE id = v_id;
  BEGIN
    UPDATE public.comenzi_furnizor SET curs_ron = 5.01 WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A7: schimbarea cursului peste pragul de aprobare (5.01 x 500 EUR = 2505 lei) a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%' THEN RAISE; END IF;
  END;
  UPDATE public.comenzi_furnizor SET curs_ron = 4.98 WHERE id = v_id;
  SELECT curs_ron INTO v_curs FROM public.comenzi_furnizor WHERE id = v_id;
  IF (v_curs = 4.98) IS NOT TRUE THEN RAISE EXCEPTION 'PROBA A7: cursul sub prag (4.98) nu s-a scris (%)', coalesce(v_curs::text, 'NULL'); END IF;
  -- A7b: RON, 1 x 2.500 lei = exact la prag: draft -> emisa fara aprobare = refuz; cu aprobarea completa (un aprobator pe "aprobat") trece
  INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('PROBA325_A7B_' || v_s, 'sediu', 'RON', 'draft') RETURNING id INTO v_id;
  INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_id, 'PROBA325_RA7B_' || v_s, 'buc', 1, 2500);
  BEGIN
    UPDATE public.comenzi_furnizor SET status = 'emisa' WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A7b: emiterea la exact 2500 lei fara aprobare a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%' THEN RAISE; END IF;
  END;
  -- aprobarea pe calea ecranului (politicile 20270320a): aprobatorul (aici owner-ul logat) e adaugat "in asteptare", apoi decide singur
  INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status) VALUES (v_id, current_setting('proba.owner')::uuid, 'in_asteptare');
  UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = v_id AND profile_id = current_setting('proba.owner')::uuid;
  BEGIN
    UPDATE public.comenzi_furnizor SET status = 'emisa' WHERE id = v_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'PROBA A7b: emiterea cu aprobarea completa a fost refuzata (%)', left(SQLERRM, 120);
  END;
  -- A8 (review r5, runda 2): pragul si pe LINIILE comenzii emise (PROBA325_A7: 500 x 1 EUR la 4.98 = 2.490 lei). Pretul 1.01 (505 EUR = 2.514,90 lei)
  -- = refuz, pretul ramane 1; cantitatea 400 (scadere) trece; un reper nou 100 x 1.1 (+ 548 lei) = refuz; un reper nou 1 x 1 trece
  SELECT c.id INTO v_id FROM public.comenzi_furnizor c WHERE c.numar_comanda = 'PROBA325_A7_' || v_s;
  BEGIN
    UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.01 WHERE comanda_furnizor_id = v_id;
    RAISE EXCEPTION 'PROBA A8: marirea pretului reperului peste prag (1.01 x 500 EUR la 4.98 = 2514.9 lei) a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%' THEN RAISE; END IF;
  END;
  IF (SELECT l.pret_unitar FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_id) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'PROBA A8: pretul reperului s-a schimbat desi serverul a refuzat';
  END IF;
  BEGIN
    UPDATE public.comenzi_furnizor_linii SET cantitate = 400 WHERE comanda_furnizor_id = v_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'PROBA A8: scaderea cantitatii reperului (400) a fost refuzata (%)', left(SQLERRM, 120);
  END;
  BEGIN
    INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_id, 'PROBA325_RA8_' || v_s, 'buc', 100, 1.1);
    RAISE EXCEPTION 'PROBA A8: reperul nou peste prag (400 x 1 + 100 x 1.1 = 510 EUR la 4.98 = 2539.8 lei) a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_id, 'PROBA325_RA8B_' || v_s, 'buc', 1, 1);
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'PROBA A8: reperul nou sub prag (401 EUR = 1996.98 lei) a fost refuzat (%)', left(SQLERRM, 120);
  END;
  -- A9 (review r5, runda 3): ocolirea prin comutarea "telefonica": comanda emisa (401 EUR) trecuta pe fara_formular, reperele cresc liber
  -- (1.5 x 401 = 601.5 EUR la 4.98 = 2.995,47 lei), intoarcerea in formala fara aprobare = refuz (judecata ca o emitere), ramane telefonica;
  -- cu reperele readuse sub prag, intoarcerea trece
  UPDATE public.comenzi_furnizor SET fara_formular = true WHERE id = v_id;
  BEGIN
    UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE comanda_furnizor_id = v_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'PROBA A9: pe comanda telefonica cresterea reperelor a fost refuzata (%)', left(SQLERRM, 120);
  END;
  BEGIN
    UPDATE public.comenzi_furnizor SET fara_formular = false WHERE id = v_id;
    RAISE EXCEPTION 'PROBA A9: intoarcerea din telefonica in formala peste prag (601.5 EUR la 4.98 = 2995.47 lei) a trecut';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%' THEN RAISE; END IF;
  END;
  IF (SELECT c.fara_formular FROM public.comenzi_furnizor c WHERE c.id = v_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA A9: comanda a devenit formala desi serverul a refuzat';
  END IF;
  UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1 WHERE comanda_furnizor_id = v_id;
  BEGIN
    UPDATE public.comenzi_furnizor SET fara_formular = false WHERE id = v_id;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'PROBA A9: intoarcerea in formala sub prag (401 EUR) a fost refuzata (%)', left(SQLERRM, 120);
  END;
  RESET ROLE;
  RAISE NOTICE 'OK A: CF_CURS_LIPSA la INSERT si la draft -> emisa; emitere cu curs; CF_CURS_INUTIL pe RON; CF_CURS_INGHETAT dupa receptie (curs si moneda); % marcajul nu se sterge de mana; CF_PRAG_APROBARE peste 2500 lei fara aprobare (curs 5.01 pe 500 EUR la 4.99; RON 2500 la emitere; cu aprobarea completa trece); liniile comenzii emise nu o trec peste prag (A8); nici comutarea telefonica -> formala (A9)', v_a5;
END $a$;

-- B. scenariul 5.200 lei pe acelasi reper nou (EUR curs 5 -> RON -> gratuit EUR)
DO $b$
DECLARE
  v_s text := current_setting('proba.sufix'); v_reper text := 'PROBA325_R_' || current_setting('proba.sufix');
  v_id bigint; v_lid bigint; v_r jsonb; v_m record; v_st record; v_pas text;
  -- (nume, moneda, curs, cantitate, pret, pret asteptat al miscarii, cantitate / cost mediu / valoare asteptate dupa pas)
  v_pasi text[][] := ARRAY[['EUR', 'EUR', '5', '100', '10', '50', '100', '50.0000', '5000.00'],
                           ['RON', 'RON', NULL, '1', '200', '200', '101', '51.4851', '5200.00'],
                           ['ZERO', 'EUR', '5', '100', '0', '0', '201', '25.8706', '5200.00']];
  i int;
BEGIN
  IF EXISTS (SELECT 1 FROM public.stocuri s WHERE s.material_denumire = v_reper) THEN RAISE EXCEPTION 'PROBA B: reperul % exista deja pe clona', v_reper; END IF;
  FOR i IN 1..3 LOOP
    v_pas := v_pasi[i][1];
    SET LOCAL ROLE authenticated;
    INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron)
    VALUES ('PROBA325_B_' || v_pas || '_' || v_s, 'sediu', v_pasi[i][2], 'emisa', v_pasi[i][3]::numeric) RETURNING id INTO v_id;
    -- comanda EUR e de 5.000 lei: ca in productie, are aprobarea completa (altfel pragul pe linii, A8, o refuza)
    IF v_pas = 'EUR' THEN
      INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status) VALUES (v_id, current_setting('proba.owner')::uuid, 'in_asteptare');
      UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = v_id AND profile_id = current_setting('proba.owner')::uuid;
    END IF;
    INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar)
    VALUES (v_id, v_reper, 'buc', v_pasi[i][4]::numeric, v_pasi[i][5]::numeric) RETURNING id INTO v_lid;
    -- dovada de receptie pe comanda: la intrare, serverul pune cantitatea primita = cea comandata (20270110a)
    UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = v_id;
    v_r := public.fn_cf_intra_stoc(gen_random_uuid(), v_lid, v_pasi[i][4]::numeric, false);
    RESET ROLE;
    SELECT sm.pret_unitar, sm.motiv INTO v_m FROM public.stocuri_miscari sm WHERE sm.id = (v_r ->> 'miscare_id')::bigint;
    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: miscarea % intoarsa de RPC nu exista', v_pas, coalesce(v_r ->> 'miscare_id', 'NULL'); END IF;
    IF (v_m.pret_unitar = v_pasi[i][6]::numeric) IS NOT TRUE THEN
      RAISE EXCEPTION 'PROBA B %: pretul miscarii % (asteptat %) / motiv "%"', v_pas, coalesce(v_m.pret_unitar::text, 'NULL'), v_pasi[i][6], coalesce(v_m.motiv, 'NULL');
    END IF;
    IF v_pas = 'EUR' AND (v_m.motiv LIKE '% - 10 EUR x curs 5 = 50 lei') IS NOT TRUE THEN RAISE EXCEPTION 'PROBA B EUR: motivul fara marcajul conversiei: "%"', coalesce(v_m.motiv, 'NULL'); END IF;
    IF v_pas <> 'EUR' AND (v_m.motiv NOT LIKE '% x curs %') IS NOT TRUE THEN RAISE EXCEPTION 'PROBA B %: motivul are marcaj de conversie: "%"', v_pas, coalesce(v_m.motiv, 'NULL'); END IF;
    SELECT s.cantitate, s.cost_mediu, round(s.cantitate * s.cost_mediu, 2) AS valoare INTO v_st
      FROM public.stocuri s WHERE s.locatie_tip = 'sediu' AND s.locatie_id IS NULL AND s.material_denumire = v_reper;
    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %: pozitia de stoc a reperului nu exista', v_pas; END IF;
    IF (v_st.cantitate = v_pasi[i][7]::numeric AND round(v_st.cost_mediu, 4) = v_pasi[i][8]::numeric AND v_st.valoare = v_pasi[i][9]::numeric) IS NOT TRUE THEN
      RAISE EXCEPTION 'PROBA B %: stoc % buc, cost %, valoare % (asteptat % / % / %)', v_pas, coalesce(v_st.cantitate::text, 'NULL'),
        coalesce(v_st.cost_mediu::text, 'NULL'), coalesce(v_st.valoare::text, 'NULL'), v_pasi[i][7], v_pasi[i][8], v_pasi[i][9];
    END IF;
    RAISE NOTICE 'OK B %: miscare % lei; stoc % buc, cost mediu %, valoare % lei', v_pas, v_m.pret_unitar, v_st.cantitate, round(v_st.cost_mediu, 4), v_st.valoare;
  END LOOP;
END $b$;

-- C. comenzile vechi in alta moneda, fara curs (daca exista pe clona)
DO $c$
DECLARE v_c record; v_l record; v_r jsonb; v_m record; v_curs numeric := 5; v_asteptat numeric; v_marcaj timestamptz; v_alta text;
BEGIN
  -- comanda veche eligibila: emisa in alta moneda, fara curs, cu o linie cu pret (nu 0) gata de intrare in stoc (aceleasi conditii ca
  -- fn_cf_linie_pregateste_intern, 20270110a, INCLUSIV dovada de receptie pe linie / comanda - fara ea C1 ar primi CF_FARA_RECEPTIE, nu
  -- CF_CURS_LIPSA; review r5 P2); de preferat una CU dovada de receptie in antet
  SELECT c.id, c.numar_comanda, c.moneda, l.id AS linie_id, l.pret_unitar,
         (c.receptie_mp_la IS NOT NULL OR c.receptie_achizitii_la IS NOT NULL OR c.status IN ('receptionata', 'in_stoc') OR l.cantitate_primita IS NOT NULL OR l.cantitate_intrata_stoc > 0) AS dovada,
         -- C1c are sens doar cand dovada sta EXCLUSIV in antet (status / campuri), marcajul lipseste si nicio linie nu poarta dovada
         (c.curs_inghetat_la IS NULL AND (c.receptie_mp_la IS NOT NULL OR c.receptie_achizitii_la IS NOT NULL OR c.status IN ('receptionata', 'in_stoc'))
          AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = c.id
                            AND (l2.cantitate_primita IS NOT NULL OR l2.cantitate_intrata_stoc > 0 OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_receptii r WHERE r.linie_id = l2.id)))) AS dovada_doar_antet
    INTO v_c
    FROM public.comenzi_furnizor c JOIN public.comenzi_furnizor_linii l ON l.comanda_furnizor_id = c.id
   WHERE upper(btrim(coalesce(c.moneda, ''))) NOT IN ('RON', 'LEI') AND c.curs_ron IS NULL
     AND c.este_servicii IS FALSE AND c.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') AND (c.livrare_tip = 'sediu' OR c.proiect_id IS NOT NULL)
     AND l.intrare_reconciliata AND l.pret_unitar IS NOT NULL AND l.pret_unitar <> 0 AND l.denumire IS NOT NULL AND l.um IS NOT NULL
     AND coalesce(l.cantitate_primita, l.cantitate) - l.cantitate_intrata_stoc >= 0.001
     AND public.fn_cf_dovada_receptie_intern(l, c)
     AND c.numar_comanda NOT LIKE 'PROBA325_%'
   ORDER BY (c.receptie_mp_la IS NOT NULL OR c.receptie_achizitii_la IS NOT NULL OR c.status IN ('receptionata', 'in_stoc')) DESC, l.id
   LIMIT 1;
  IF v_c.id IS NULL THEN
    PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT C: nicio comanda veche in alta moneda, fara curs, cu o linie gata de intrare in stoc pe clona';
    RETURN;
  END IF;
  SET LOCAL ROLE authenticated;
  -- C1: fara curs, intrarea in stoc e refuzata (nimic scris)
  BEGIN
    v_r := public.fn_cf_intra_stoc(gen_random_uuid(), v_c.linie_id, 0.001, false);
    RAISE EXCEPTION 'PROBA C1: intrarea in stoc fara curs a trecut (comanda %)', v_c.numar_comanda;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_CURS_LIPSA:%' THEN RAISE; END IF;
  END;
  -- C1b: mostenirea nu lasa schimbarea monedei in alta valuta fara curs (CF_CURS_LIPSA; cu dovada de receptie, moneda e deja inghetata)
  v_alta := CASE WHEN upper(btrim(v_c.moneda)) = 'USD' THEN 'EUR' ELSE 'USD' END;
  BEGIN
    UPDATE public.comenzi_furnizor SET moneda = v_alta WHERE id = v_c.id;
    RAISE EXCEPTION 'PROBA C1b: schimbarea monedei % -> % fara curs a trecut (comanda %)', btrim(v_c.moneda), v_alta, v_c.numar_comanda;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE (CASE WHEN v_c.dovada THEN 'CF_CURS_INGHETAT:%' ELSE 'CF_CURS_LIPSA:%' END) THEN RAISE; END IF;
  END;
  -- C1c: comanda veche cu dovada DOAR in antet (receptionata INAINTEA migrarii, fara marcaj, fara dovada pe linii): prima scriere care ii
  -- intoarce statusul si ii goleste campurile de receptie trebuie sa puna marcajul din dovada randului VECHI (cu dovada si pe linii, marcajul
  -- s-ar pune oricum din randul nou si proba n-ar dovedi nimic: atunci NEACOPERIT C1c); scrierea se anuleaza apoi (sub-bloc), comanda ramane cum era
  IF v_c.dovada AND NOT v_c.dovada_doar_antet THEN
    PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT C1c: comanda veche % are marcaj sau dovada pe linii; cazul "dovada doar in antet" nu se poate dovedi pe ea', v_c.numar_comanda;
  END IF;
  IF v_c.dovada_doar_antet THEN
    BEGIN
      UPDATE public.comenzi_furnizor SET status = 'emisa', receptie_mp_la = NULL, receptie_achizitii_la = NULL WHERE id = v_c.id;
      SELECT curs_inghetat_la INTO v_marcaj FROM public.comenzi_furnizor WHERE id = v_c.id;
      IF v_marcaj IS NULL THEN RAISE EXCEPTION 'PROBA C1c: comanda veche % cu statusul intors si campurile de receptie golite, marcajul inghetarii lipseste', v_c.numar_comanda; END IF;
      RAISE EXCEPTION USING ERRCODE = 'P0325', MESSAGE = 'C1c: anulez scrierea de proba';
    EXCEPTION
      WHEN SQLSTATE 'P0325' THEN NULL;   -- sub-blocul s-a anulat: statusul si campurile sunt la loc
      WHEN OTHERS THEN
        IF SQLERRM LIKE 'PROBA C1c%' THEN RAISE; END IF;
        PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::int + 1)::text, true);
        RAISE NOTICE 'NEACOPERIT C1c: statusul comenzii vechi nu s-a putut intoarce pe clona (%)', left(SQLERRM, 80);
    END;
  END IF;
  -- C2: completarea cursului lipsa e permisa (si cu dovada de receptie; atunci marcajul inghetarii se pune)
  UPDATE public.comenzi_furnizor SET curs_ron = v_curs WHERE id = v_c.id;
  SELECT curs_inghetat_la INTO v_marcaj FROM public.comenzi_furnizor WHERE id = v_c.id;
  IF v_c.dovada AND v_marcaj IS NULL THEN RAISE EXCEPTION 'PROBA C2: comanda % are dovada de receptie, dar marcajul inghetarii lipseste', v_c.numar_comanda; END IF;
  -- C3: cu dovada de receptie, cursul scris nu se mai schimba
  IF v_c.dovada THEN
    BEGIN
      UPDATE public.comenzi_furnizor SET curs_ron = v_curs + 1 WHERE id = v_c.id;
      RAISE EXCEPTION 'PROBA C3: schimbarea cursului dupa receptie a trecut (comanda %)', v_c.numar_comanda;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'CF_CURS_INGHETAT:%' THEN RAISE; END IF;
    END;
  END IF;
  -- C4: cu cursul completat, intrarea in stoc scrie pretul liniei x curs, rotunjit la 4 zecimale
  v_r := public.fn_cf_intra_stoc(gen_random_uuid(), v_c.linie_id, 0.001, false);
  RESET ROLE;
  SELECT sm.pret_unitar, sm.motiv INTO v_m FROM public.stocuri_miscari sm WHERE sm.id = (v_r ->> 'miscare_id')::bigint;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROBA C4: miscarea % intoarsa de RPC nu exista', coalesce(v_r ->> 'miscare_id', 'NULL'); END IF;
  v_asteptat := round(v_c.pret_unitar * v_curs, 4);
  IF (v_m.pret_unitar = v_asteptat AND v_m.motiv LIKE '% x curs 5 = %') IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA C4: pretul miscarii % (asteptat %) / motiv "%"', coalesce(v_m.pret_unitar::text, 'NULL'), v_asteptat, coalesce(v_m.motiv, 'NULL');
  END IF;
  RAISE NOTICE 'OK C: comanda veche % (%): fara curs refuz CF_CURS_LIPSA; moneda nu se schimba fara curs; curs completat; % pretul miscarii % = % x 5', v_c.numar_comanda, btrim(v_c.moneda),
    CASE WHEN v_c.dovada THEN 'CF_CURS_INGHETAT la schimbare;' ELSE '(fara dovada de receptie, schimbarea nu s-a testat);' END, v_m.pret_unitar, v_c.pret_unitar;
END $c$;

SELECT 'PROBA_20270325a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
