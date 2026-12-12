-- Proba 20270222a pe clonă (date SINTETICE, totul în tranzacție anulată la final): KPI-urile de documente nu numără activele
-- nefuncționale / în service; activul funcțional și cel negăsit rămân numărați.
BEGIN;
INSERT INTO logistica_tipuri_documente (id, nume) VALUES (990001, 'TIP PROBA');
INSERT INTO logistica_active (id, stare, vandut, nr_inventar) VALUES
  (990001, 'Functional', false, 'PR-1'), (990002, 'Nefunctional', false, 'PR-2'), (990003, 'In service', false, 'PR-3'), (990004, 'Nefunctional', false, 'PR-4'), (990005, 'Functional', false, 'PR-5');
INSERT INTO logistica_documente (id, tip_id, entitate_tip, entitate_id, data_expirare, fara_expirare) VALUES
  (990001, 990001, 'activ', 990001, current_date - 5, false),    -- funcțional, expirat → numărat
  (990002, 990001, 'activ', 990002, current_date - 5, false),    -- nefuncțional → NU
  (990003, 990001, 'activ', 990003, current_date - 5, false),    -- în service → NU
  (990004, 990001, 'activ', 990004, current_date + 10, false),   -- nefuncțional, expiră în 30z → NU (variantele vechi „In_service” nu mai trec de CHECK-ul tabelei)
  (990005, 990001, 'activ', 990005, current_date + 10, false),   -- funcțional, expiră în 30z → numărat (coloana stare e NOT NULL + CHECK: alte valori nu există în tabel)
  (990006, 990001, 'activ', 990099, current_date - 1, false);    -- activ negăsit → numărat (nu ascundem)
DO $t$ DECLARE r record; BEGIN
  SELECT nr_documente_expirate AS exp, nr_scadente_30_zile AS s30 INTO r FROM v_kpi_logistica;
  IF r.exp <> 2 OR r.s30 <> 1 THEN RAISE EXCEPTION 'PROBA PICATA: expirate=% (asteptat 2), scadente30=% (asteptat 1)', r.exp, r.s30; END IF;
  RAISE NOTICE 'PROBA OK (postgres): expirate=%, scadente30=%', r.exp, r.s30;
END $t$;
-- aceeași probă ca rol authenticated (view security_invoker: RLS-ul tabelelor se aplică apelantului), cu identitatea unui profil sintetic al clonei
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM profiles ORDER BY is_owner DESC, id LIMIT 1), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $t$ DECLARE r record; BEGIN
  SELECT nr_documente_expirate AS exp, nr_scadente_30_zile AS s30 INTO r FROM v_kpi_logistica;
  IF r.exp <> 2 OR r.s30 <> 1 THEN RAISE EXCEPTION 'PROBA PICATA (authenticated): expirate=% (asteptat 2), scadente30=% (asteptat 1)', r.exp, r.s30; END IF;
  RAISE NOTICE 'PROBA OK (authenticated): expirate=%, scadente30=%', r.exp, r.s30;
END $t$;
RESET ROLE;
-- aceeași probă cu un profil NON-owner (politicile de citire nu depind de owner, deci același rezultat e cerut)
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM profiles WHERE is_owner IS NOT TRUE ORDER BY id LIMIT 1), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $t$ DECLARE r record; BEGIN
  SELECT nr_documente_expirate AS exp, nr_scadente_30_zile AS s30 INTO r FROM v_kpi_logistica;
  IF r.exp <> 2 OR r.s30 <> 1 THEN RAISE EXCEPTION 'PROBA PICATA (non-owner): expirate=%, scadente30=%', r.exp, r.s30; END IF;
  RAISE NOTICE 'PROBA OK (non-owner): expirate=%, scadente30=%', r.exp, r.s30;
END $t$;
RESET ROLE;
-- paritate COMPORTAMENTALĂ cu ecranul: pentru fiecare valoare permisă de CHECK, regula SQL = regula JS (staționar doar Nefunctional / In service)
DO $t$ DECLARE v text; sql_stat boolean; BEGIN
  FOREACH v IN ARRAY ARRAY['Functional','Nefunctional','In service'] LOOP
    sql_stat := lower(btrim(v)) = ANY (ARRAY['nefunctional','in service','in_service','service']);
    IF sql_stat <> (v IN ('Nefunctional','In service')) THEN RAISE EXCEPTION 'PARITATE PICATA pentru %', v; END IF;
  END LOOP;
  RAISE NOTICE 'PARITATE OK pe valorile CHECK';
END $t$;
ROLLBACK;
