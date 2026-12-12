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
DO $t$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE is_owner IS NOT TRUE) THEN RAISE EXCEPTION 'PROBA INVALIDA: clona nu are niciun profil non-owner'; END IF;
END $t$;
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM profiles WHERE is_owner IS NOT TRUE ORDER BY id LIMIT 1), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $t$ DECLARE r record; BEGIN
  SELECT nr_documente_expirate AS exp, nr_scadente_30_zile AS s30 INTO r FROM v_kpi_logistica;
  IF r.exp <> 2 OR r.s30 <> 1 THEN RAISE EXCEPTION 'PROBA PICATA (non-owner): expirate=%, scadente30=%', r.exp, r.s30; END IF;
  RAISE NOTICE 'PROBA OK (non-owner): expirate=%, scadente30=%', r.exp, r.s30;
END $t$;
RESET ROLE;
-- paritate cu ecranul pe implementarea REALĂ: blocul de mai sus trece prin view-ul v_kpi_logistica câte un document pentru fiecare valoare permisă de
-- CHECK (Functional = numărat; Nefunctional și In service = NU), deci decizia SQL pe fiecare stare e verificată direct; regula din ecran
-- (activStationar) are aceleași trei cazuri în src/lib/logisticaActivStationar.test.js, iar lista stărilor e comparată din fișierul migrării.
ROLLBACK;
