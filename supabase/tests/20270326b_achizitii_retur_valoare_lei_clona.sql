-- Proba pe CLONA pentru 20270326b (anularea returului pune la loc valoarea in lei a marfii returnate). O ruleaza sesiunea coordonatoare,
-- DOAR pe clona, DUPA aplicarea migrarii prin runner (apply -> revenire -> re-apply). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270326b_achizitii_retur_valoare_lei_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Datele probei sunt CREATE DE EA (comenzi PROBA326B_*, repere PROBA326B_S<n>_<txid>, la sediu, fara proiect / furnizor), ca utilizator logat
-- (rol authenticated + JWT de owner), prin RPC-urile REALE: fn_cf_receptie_adauga, fn_cf_intra_stoc, fn_cf_retur_inregistreaza,
-- fn_cf_retur_anuleaza. Asteptarile sunt aritmetica (review r63 pe PR #1540 r5, P1.4), nu codul:
--   S1 (cazul din review): comanda RON, 100 buc x 10 lei intra in stoc (100 buc, cost 10, valoare 1.000); retur integral (0 buc, costul ramane 10;
--      miscarea returului poarta pretul 10); comanda EUR la curs 5, 1 buc x 10 EUR intra (1 buc, cost 50); anularea returului -> 101 buc,
--      valoare 1.050 lei (50 + 100 x 10), cost mediu 1050 / 101 = 10,3960 (nu 5.050 lei / cost 50); miscarea anularii poarta pretul 10.
--   S2 (pretul lipseste pe miscarea returului: pozitia avea costul necunoscut): pozitie 100 buc cu cost NECUNOSCUT; comanda EUR curs 5, 2 buc x
--      10 EUR intra (102 buc, costul ramane necunoscut - 20270325b); retur 2 (miscarea returului fara pret, 100 buc); anularea intra FARA pret
--      (r4: fara cost memorat = comportamentul de azi), 102 buc, costul ramane necunoscut.
--   S3 (review r63 pe #1541, P1.4 - retur facut INAINTEA migrarii, deci fara cost memorat pe miscare): comanda RON 10 buc x 20 lei + comanda RON
--      10 buc x 40 lei = 20 buc, cost 30, 600 lei; retur 5 buc din prima comanda cu miscarea FARA pret (pe clona istoricul miscarilor e protejat,
--      deci miscarea "veche" se obtine facand returul cat costul pozitiei e necunoscut - costul il scoate / il pune la loc omul in Magazie,
--      aici direct pe stocuri, ca owner); costul pus la loc 30 -> 15 x 30 = 450 lei; anularea -> 20 buc x 30 = 600 lei (ca azi / main), nu
--      15 x 30 + 5 x 20 = 550 lei (pretul liniei); miscarea anularii fara pret.
-- Iesirea: NOTICE "OK S1".."OK S3" si, la final, "PROBA_20270326b_GATA neacoperite=0".
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_temp;

DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)')) IS DISTINCT FROM '06542dcc985ecce458e3af3564254a15'
     OR (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cf_retur_anuleaza(uuid, bigint, text)')) IS DISTINCT FROM '32a3bd0e7a5273707ab6b290a07df431' THEN
    RAISE EXCEPTION 'PROBA: 20270326b nu e aplicata pe clona (corpurile fn_cf_retur_inregistreaza / fn_cf_retur_anuleaza nu sunt cele livrate)';
  END IF;
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM '3a3e3e5fc7fb9feefea0b0b50e0a257a' THEN
    RAISE EXCEPTION 'PROBA: 20270325b nu e aplicata pe clona (corpul fn_stocuri_aplica_miscare nu e cel livrat)';
  END IF;
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA: niciun owner pe clona'; END IF;
  PERFORM set_config('proba.sufix', txid_current()::text, true);
  PERFORM set_config('proba.neacoperit', '0', true);
  IF EXISTS (SELECT 1 FROM public.stocuri s WHERE s.material_denumire LIKE 'PROBA326B_%') OR EXISTS (SELECT 1 FROM public.comenzi_furnizor c WHERE c.numar_comanda LIKE 'PROBA326B_%') THEN
    RAISE EXCEPTION 'PROBA: a ramas ceva PROBA326B_* de la o rulare anterioara';
  END IF;
  RAISE NOTICE 'OK migrarea 20270326b aplicata (si 20270325b)';
END $pre$;
SELECT set_config('request.jwt.claim.sub', current_setting('proba.owner'), true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('proba.owner'))::text, true);

-- ajutoare: o comanda emisa cu o linie, receptionata si intrata in stoc la sediu prin RPC-urile reale; intoarce id-ul liniei
CREATE FUNCTION pg_temp.p_intra(p_nr text, p_moneda text, p_curs numeric, p_reper text, p_cant numeric, p_pret numeric) RETURNS bigint LANGUAGE plpgsql AS $h$
DECLARE v_cf bigint; v_l bigint; v_j jsonb;
BEGIN
  INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron) VALUES (p_nr, 'sediu', p_moneda, 'emisa', p_curs) RETURNING id INTO v_cf;
  INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (v_cf, p_reper, 'buc', p_cant, p_pret) RETURNING id INTO v_l;
  v_j := public.fn_cf_receptie_adauga(gen_random_uuid(), v_l, p_cant, NULL);
  UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = v_cf;
  v_j := public.fn_cf_intra_stoc(gen_random_uuid(), v_l, p_cant, false);
  RETURN v_l;
END $h$;
CREATE FUNCTION pg_temp.p_stoc(p_reper text) RETURNS TABLE (cantitate numeric, cost_mediu numeric, valoare numeric) LANGUAGE sql AS $h$
  SELECT s.cantitate, s.cost_mediu, round(s.cantitate * s.cost_mediu, 2) FROM public.stocuri s WHERE s.locatie_tip = 'sediu' AND s.locatie_id IS NULL AND s.material_denumire = p_reper
$h$;
-- pretul de pe miscarea de stoc a unui retur / a unei anulari (randul din comenzi_furnizor_retururi); lipsa randului / miscarii = eroare, nu NULL
CREATE FUNCTION pg_temp.p_pret_miscare(p_retur bigint) RETURNS numeric LANGUAGE plpgsql AS $h$
DECLARE v_mid bigint; v_pret numeric; v_gasit boolean;
BEGIN
  SELECT t.stoc_miscare_id INTO v_mid FROM public.comenzi_furnizor_retururi t WHERE t.id = p_retur;
  IF NOT FOUND OR v_mid IS NULL THEN RAISE EXCEPTION 'PROBA: returul / anularea % nu are miscare de stoc', p_retur; END IF;
  SELECT m.pret_unitar, true INTO v_pret, v_gasit FROM public.stocuri_miscari m WHERE m.id = v_mid;
  IF v_gasit IS NOT TRUE THEN RAISE EXCEPTION 'PROBA: miscarea % nu exista', v_mid; END IF;
  RETURN v_pret;
END $h$;
GRANT EXECUTE ON FUNCTION pg_temp.p_intra(text, text, numeric, text, numeric, numeric), pg_temp.p_stoc(text), pg_temp.p_pret_miscare(bigint) TO authenticated;

-- S1: cazul din review (P1.4)
DO $s1$
DECLARE v_s text := current_setting('proba.sufix'); v_r text := 'PROBA326B_S1_' || current_setting('proba.sufix');
  v_la bigint; v_lb bigint; v_j jsonb; v_ret bigint; v_anul bigint; v_st record; v_p numeric;
BEGIN
  SET LOCAL ROLE authenticated;
  v_la := pg_temp.p_intra('PROBA326B_A_' || v_s, 'RON', NULL, v_r, 100, 10);
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r);
  IF NOT FOUND OR (v_st.cantitate = 100 AND round(v_st.cost_mediu, 4) = 10) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: dupa intrarea 100 x 10 lei stocul e % buc / cost % (asteptat 100 / 10)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  v_j := public.fn_cf_retur_inregistreaza(gen_random_uuid(), v_la, 100, 100, 'sediu', NULL, 'Proba 20270326b: retur integral', NULL, false);
  v_ret := (v_j ->> 'retur_id')::bigint;
  IF v_ret IS NULL THEN RAISE EXCEPTION 'PROBA S1: returul nu a intors retur_id (%)', v_j; END IF;
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r);
  IF (v_st.cantitate = 0 AND round(v_st.cost_mediu, 4) = 10) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: dupa returul integral stocul e % buc / cost % (asteptat 0 / 10)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  v_p := pg_temp.p_pret_miscare(v_ret);
  IF (round(v_p, 4) = 10) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: miscarea returului poarta pretul % (asteptat 10 = costul mediu in lei la plecare)', coalesce(v_p::text, 'NULL');
  END IF;
  v_lb := pg_temp.p_intra('PROBA326B_B_' || v_s, 'EUR', 5, v_r, 1, 10);
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r);
  IF (v_st.cantitate = 1 AND round(v_st.cost_mediu, 4) = 50) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: dupa intrarea 1 x 10 EUR la curs 5 stocul e % buc / cost % (asteptat 1 / 50)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  v_j := public.fn_cf_retur_anuleaza(gen_random_uuid(), v_ret, 'Proba 20270326b: anulare retur');
  v_anul := (v_j ->> 'anulare_id')::bigint;
  IF v_anul IS NULL OR (v_j ->> 'pus_inapoi_in_stoc')::numeric IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'PROBA S1: anularea nu a pus 100 buc la loc (%)', v_j; END IF;
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r);
  IF (v_st.cantitate = 101) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: dupa anulare stocul e % buc (asteptat 101)', coalesce(v_st.cantitate::text, 'NULL');
  END IF;
  IF (v_st.valoare = 1050.00 AND round(v_st.cost_mediu, 4) = 10.3960) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: dupa anulare valoarea stocului e % lei, cost % (asteptat 1050.00 / 10.3960; azi: 5050 / 50)', coalesce(v_st.valoare::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  v_p := pg_temp.p_pret_miscare(v_anul);
  IF (round(v_p, 4) = 10) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S1: miscarea anularii poarta pretul % (asteptat 10 = valoarea marfii returnate)', coalesce(v_p::text, 'NULL');
  END IF;
  RAISE NOTICE 'OK S1: retur integral 100 x 10 lei, intrare 1 x 10 EUR la curs 5, anulare -> 101 buc, valoare 1050.00 lei, cost 10.3960 (miscarile poarta pretul 10)';
  RESET ROLE;
END $s1$;

-- S2: pozitia cu cost necunoscut -> miscarea returului fara pret -> anularea intra fara pret (ca azi), costul ramane necunoscut
-- S3: retur fara cost memorat (ca unul dinaintea migrarii) pe o pozitie cu cost cunoscut -> anularea nu schimba valoarea fata de azi (600 lei)
DO $s2$
DECLARE v_s text := current_setting('proba.sufix'); v_r2 text := 'PROBA326B_S2_' || current_setting('proba.sufix'); v_r3 text := 'PROBA326B_S3_' || current_setting('proba.sufix');
  v_l bigint; v_j jsonb; v_ret bigint; v_anul bigint; v_st record; v_p numeric;
BEGIN
  -- pozitia cu cost necunoscut se seamana ca utilizatorul probei (scrierea directa in stocuri e retrasa de la authenticated din 20270320a)
  RESET ROLE;
  INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('sediu', NULL, v_r2, 'buc', 100, NULL);
  SET LOCAL ROLE authenticated;
  -- S2: EUR la curs 5
  v_l := pg_temp.p_intra('PROBA326B_C_' || v_s, 'EUR', 5, v_r2, 2, 10);
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r2);
  IF (v_st.cantitate = 102) IS NOT TRUE OR v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S2: dupa intrarea pe pozitia cu cost necunoscut stocul e % buc / cost % (asteptat 102 / necunoscut)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  v_j := public.fn_cf_retur_inregistreaza(gen_random_uuid(), v_l, 2, 2, 'sediu', NULL, 'Proba 20270326b: retur din pozitie fara cost', NULL, false);
  v_ret := (v_j ->> 'retur_id')::bigint;
  IF pg_temp.p_pret_miscare(v_ret) IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S2: miscarea returului dintr-o pozitie cu cost necunoscut are pret scris (%)', pg_temp.p_pret_miscare(v_ret);
  END IF;
  v_j := public.fn_cf_retur_anuleaza(gen_random_uuid(), v_ret, 'Proba 20270326b: anulare retur');
  v_anul := (v_j ->> 'anulare_id')::bigint;
  v_p := pg_temp.p_pret_miscare(v_anul);
  IF v_p IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S2: miscarea anularii poarta pretul % (asteptat fara pret: returul n-avea cost memorat)', v_p;
  END IF;
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r2);
  IF (v_st.cantitate = 102) IS NOT TRUE OR v_st.cost_mediu IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S2: dupa anulare stocul e % buc / cost % (asteptat 102 / necunoscut: 20270325b)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL');
  END IF;
  RAISE NOTICE 'OK S2: retur fara pret pe miscare (cost necunoscut) -> anularea fara pret (ca azi); costul ramane necunoscut';
  -- S3: cazul din review r63 #1541 (P1.4): 10 x 20 + 10 x 40 lei, retur 5 fara cost memorat, anulare = 600 lei
  v_l := pg_temp.p_intra('PROBA326B_D_' || v_s, 'RON', NULL, v_r3, 10, 20);
  PERFORM pg_temp.p_intra('PROBA326B_E_' || v_s, 'RON', NULL, v_r3, 10, 40);
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r3);
  IF (v_st.cantitate = 20 AND round(v_st.cost_mediu, 4) = 30 AND v_st.valoare = 600.00) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S3: dupa 10 x 20 + 10 x 40 lei stocul e % buc / cost % / % lei (asteptat 20 / 30 / 600)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL'), coalesce(v_st.valoare::text, 'NULL');
  END IF;
  -- returul "de dinaintea migrarii": miscarea lui fara cost memorat (costul pozitiei scos cat se face returul, apoi pus la loc 30, ca in Magazie)
  RESET ROLE;
  UPDATE public.stocuri SET cost_mediu = NULL WHERE locatie_tip = 'sediu' AND locatie_id IS NULL AND material_denumire = v_r3;
  SET LOCAL ROLE authenticated;
  v_j := public.fn_cf_retur_inregistreaza(gen_random_uuid(), v_l, 5, 5, 'sediu', NULL, 'Proba 20270326b: retur fara cost memorat', NULL, false);
  v_ret := (v_j ->> 'retur_id')::bigint;
  IF pg_temp.p_pret_miscare(v_ret) IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S3: miscarea returului are pret scris (%) - nu simuleaza un retur fara cost memorat', pg_temp.p_pret_miscare(v_ret);
  END IF;
  RESET ROLE;
  UPDATE public.stocuri SET cost_mediu = 30 WHERE locatie_tip = 'sediu' AND locatie_id IS NULL AND material_denumire = v_r3;
  SET LOCAL ROLE authenticated;
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r3);
  IF (v_st.cantitate = 15 AND v_st.valoare = 450.00) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S3: dupa retur stocul e % buc / % lei (asteptat 15 / 450)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.valoare::text, 'NULL');
  END IF;
  v_j := public.fn_cf_retur_anuleaza(gen_random_uuid(), v_ret, 'Proba 20270326b: anulare retur vechi');
  v_anul := (v_j ->> 'anulare_id')::bigint;
  v_p := pg_temp.p_pret_miscare(v_anul);
  IF v_p IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S3: miscarea anularii poarta pretul % (asteptat fara pret, ca azi; cu pretul liniei 20 valoarea ar fi 550 lei)', v_p;
  END IF;
  SELECT * INTO v_st FROM pg_temp.p_stoc(v_r3);
  IF (v_st.cantitate = 20 AND round(v_st.cost_mediu, 4) = 30 AND v_st.valoare = 600.00) IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S3: dupa anulare stocul e % buc / cost % / % lei (asteptat 20 / 30 / 600, ca azi; 550 = pretul liniei)', coalesce(v_st.cantitate::text, 'NULL'), coalesce(v_st.cost_mediu::text, 'NULL'), coalesce(v_st.valoare::text, 'NULL');
  END IF;
  RAISE NOTICE 'OK S3: retur fara cost memorat (5 din 10 x 20 + 10 x 40) -> anularea fara pret, 20 buc x 30 = 600 lei (ca azi, nu 550)';
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $s2$;

SELECT 'PROBA_20270326b_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
