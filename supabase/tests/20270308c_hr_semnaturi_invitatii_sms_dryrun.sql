-- DRY 20270308c_hr_semnaturi_invitatii_sms: se rulează DUPĂ aplicarea migrării, într-o singură tranzacție cu ROLLBACK la final, pe clona PG17
-- (psql -v ON_ERROR_STOP=1 -f, ca superuser; identitățile: SET LOCAL ROLE authenticated / service_role + claims JWT). Nimic nu rămâne, nimic nu pleacă
-- (nu se cheamă edge-ul: tokenul îl cere aici direct RPC-ul, ca service_role). Rulat și local, întreg: scripts/pglite/test_hr_semnaturi_invitatii_local.mjs (J).
-- Conturi SINTETICE: h = HR (date personale + hr editor + sms editor), x = sms editor + hr admin FĂRĂ date personale, n = fără drepturi.
-- Angajați: 9301, 9302 (activi, mobil), 9303 (inactiv), 9304 (fără mobil).
-- Rezervarea (fn_sms_rezerva) se simulează ca postgres cu triggerele oprite (session_replication_role = replica), DOAR pentru starea lotului / mesajelor
-- probei: nu depinde de kill-switch-ul / plafoanele clonei.
BEGIN;
CREATE TEMP TABLE hs_fix (k text PRIMARY KEY, v text);
GRANT ALL ON hs_fix TO PUBLIC;
DO $fix$
BEGIN
  INSERT INTO public.employees (id, name, department, active, telefon) VALUES
    (9301, 'HS UNU', 'Executie', true, '0700009301'), (9302, 'HS DOI', 'Executie', true, '0700009302'),
    (9303, 'HS INACTIV', 'Executie', false, '0700009303'), (9304, 'HS FARA MOBIL', 'Executie', true, NULL);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000003a1'), ('f0000000-0000-4000-8000-0000000003a2'), ('f0000000-0000-4000-8000-0000000003a3')
    ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, can_access_personal_data, role) VALUES
    ('f0000000-0000-4000-8000-0000000003a1', false, true, 'teren'), ('f0000000-0000-4000-8000-0000000003a2', false, false, 'teren'),
    ('f0000000-0000-4000-8000-0000000003a3', false, false, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, can_access_personal_data = EXCLUDED.can_access_personal_data, role = EXCLUDED.role;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
    ('f0000000-0000-4000-8000-0000000003a1', 'hr', 'editor'), ('f0000000-0000-4000-8000-0000000003a1', 'sms', 'editor'),
    ('f0000000-0000-4000-8000-0000000003a2', 'hr', 'admin'), ('f0000000-0000-4000-8000-0000000003a2', 'sms', 'editor');
END $fix$;

-- ── t_hr: lista, previzualizarea, refuzurile, crearea lotului ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000003a1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000003a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE j jsonb; r jsonb;
BEGIN
  j := public.fn_hr_semnaturi_invitatii_lista();
  IF (j ->> 'total')::int IS DISTINCT FROM jsonb_array_length(j -> 'randuri') THEN RAISE EXCEPTION 't_hr: total <> randuri'; END IF;
  SELECT x INTO r FROM jsonb_array_elements(j -> 'randuri') x WHERE (x ->> 'id')::int = 9301;
  IF r IS NULL OR r ->> 'stare' IS DISTINCT FROM 'fara' OR (r ->> 'mobil')::boolean IS NOT TRUE OR r ->> 'telefon_mascat' IS DISTINCT FROM '07** *** 301' THEN
    RAISE EXCEPTION 't_hr: randul 9301 %', r;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'randuri') x WHERE (x ->> 'id')::int = 9303) THEN RAISE EXCEPTION 't_hr: inactivul apare in lista'; END IF;
  j := public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301, 9302, 9304], true);
  IF (j ->> 'nr_destinatari')::int IS DISTINCT FROM 2 OR (j ->> 'excluse_fara_mobil')::int IS DISTINCT FROM 1 OR j -> 'lot_id' IS DISTINCT FROM 'null'::jsonb
     OR j ->> 'text_final' IS DISTINCT FROM 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile' THEN
    RAISE EXCEPTION 't_hr: previzualizare %', j;
  END IF;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301, 9303], true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[]::integer[], true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301, 9301], true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- crearea cere cheia intenției (L04)
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301, 9302], false); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  j := public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301, 9302], false, 'f0000000-0000-4000-8000-00000000c001'::uuid);
  IF j ->> 'lot_id' IS NULL OR (j ->> 'nr_destinatari')::int IS DISTINCT FROM 2 OR (j ->> 'reluat')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 't_hr: creare %', j; END IF;
  INSERT INTO hs_fix VALUES ('lot1', j ->> 'lot_id');
  -- reîncercarea cu ACEEAȘI cheie (răspuns pierdut) = același lot, nimic nou
  r := public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9302, 9301], false, 'f0000000-0000-4000-8000-00000000c001'::uuid);
  IF r ->> 'lot_id' IS DISTINCT FROM j ->> 'lot_id' OR (r ->> 'reluat')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_hr: reincercare %', r; END IF;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301], false, 'f0000000-0000-4000-8000-00000000c001'::uuid); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN unique_violation THEN NULL; END;
  -- același om, încă în coada unui lot neanulat, cu o intenție NOUĂ: refuz
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9302], false, gen_random_uuid()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  SELECT x INTO r FROM jsonb_array_elements(public.fn_hr_semnaturi_invitatii_lista() -> 'randuri') x WHERE (x ->> 'id')::int = 9301;
  IF r ->> 'stare' IS DISTINCT FROM 'sms_in_coada' THEN RAISE EXCEPTION 't_hr: dupa creare 9301 %', r; END IF;
  -- tokenul NU e al clientului
  BEGIN PERFORM public.fn_hr_semnatura_sms_emite(gen_random_uuid()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_hr ok';
END $t$;

-- ── t_x: SMS fără dreptul HR — nici lista, nici lotul HR; un lot cu textul-șablon creat direct în modulul SMS (tokenul va fi refuzat mai jos) ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000003a2', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000003a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE j jsonb;
BEGIN
  BEGIN PERFORM public.fn_hr_semnaturi_invitatii_lista(); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301], true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  j := public.fn_sms_lot_intern_creeaza(p_text => 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile',
                                        p_departamente => NULL::text[], p_angajati => ARRAY[9302], p_doar_preview => false);
  INSERT INTO hs_fix VALUES ('lotx', j ->> 'lot_id');
  RAISE NOTICE 't_x ok';
END $t$;

-- ── t_n: fără drepturi ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000003a3', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000003a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  BEGIN PERFORM public.fn_hr_semnaturi_invitatii_lista(); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_hr_semnatura_sms_lot_creeaza(ARRAY[9301], true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_n ok';
END $t$;

-- ── rezervarea simulată (ca postgres, fără triggere, doar loturile probei) + id-urile mesajelor ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
SET LOCAL session_replication_role = replica;
UPDATE public.sms_loturi SET stare = 'in_trimitere', aprobat_de = creat_de, aprobat_la = now()
 WHERE id IN (SELECT v::uuid FROM hs_fix WHERE k IN ('lot1', 'lotx'));
UPDATE public.sms_mesaje SET stare = 'necunoscut', furnizor = 'simulator', rezervat_la = now()
 WHERE lot_id IN (SELECT v::uuid FROM hs_fix WHERE k IN ('lot1', 'lotx')) AND stare = 'in_coada';
SET LOCAL session_replication_role = origin;
INSERT INTO hs_fix SELECT 'm' || m.destinatar_id, m.id::text FROM public.sms_mesaje m WHERE m.lot_id = (SELECT v::uuid FROM hs_fix WHERE k = 'lot1');
INSERT INTO hs_fix SELECT 'mx', m.id::text FROM public.sms_mesaje m WHERE m.lot_id = (SELECT v::uuid FROM hs_fix WHERE k = 'lotx');

-- ── t_edge: tokenul, ca funcția edge (service_role, fără JWT) ──
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SET LOCAL ROLE service_role;
DO $t$
DECLARE j jsonb;
BEGIN
  j := public.fn_hr_semnatura_sms_emite((SELECT v::uuid FROM hs_fix WHERE k = 'm9301'));
  IF j ->> 'token' !~ '^[0-9a-f]{64}$' OR (j ->> 'employee_id')::int IS DISTINCT FROM 9301 THEN RAISE EXCEPTION 't_edge: token %', j ->> 'employee_id'; END IF;
  INSERT INTO hs_fix VALUES ('tok', j ->> 'token');
  BEGIN PERFORM public.fn_hr_semnatura_sms_emite((SELECT v::uuid FROM hs_fix WHERE k = 'm9301')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN unique_violation THEN NULL; END;
  -- lotul creat direct în modulul SMS de un cont fără drept HR: refuz
  BEGIN PERFORM public.fn_hr_semnatura_sms_emite((SELECT v::uuid FROM hs_fix WHERE k = 'mx')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_edge ok';
END $t$;

-- ── t_bd: ce a rămas în BD (ca postgres): doar sha256, canal sms, legat de mesaj, 7 zile, în numele HR-ului ──
RESET ROLE;
DO $t$
DECLARE i record; v_tok text := (SELECT v FROM hs_fix WHERE k = 'tok');
BEGIN
  SELECT * INTO i FROM public.instruiri_semnatura_invitatii x WHERE x.sms_mesaj_id = (SELECT v::uuid FROM hs_fix WHERE k = 'm9301');
  IF NOT FOUND OR i.canal <> 'sms' OR i.employee_id <> 9301 OR i.token_hash <> encode(sha256(convert_to(v_tok, 'UTF8')), 'hex')
     OR i.expira_la - i.creat_la <> interval '7 days' OR i.creat_de IS DISTINCT FROM 'f0000000-0000-4000-8000-0000000003a1'::uuid OR i.folosit_la IS NOT NULL THEN
    RAISE EXCEPTION 't_bd: invitatia sms';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii x WHERE x.token_hash = v_tok) THEN RAISE EXCEPTION 't_bd: tokenul in clar in BD'; END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii x WHERE x.sms_mesaj_id = (SELECT v::uuid FROM hs_fix WHERE k = 'mx')) THEN RAISE EXCEPTION 't_bd: invitatie pe lotul fara drept HR'; END IF;
  RAISE NOTICE 't_bd ok';
END $t$;

-- ── t_semnatura: depunerea pe pagina publică (service_role) → în așteptare → aprobată de HR ──
SET LOCAL ROLE service_role;
DO $t$
BEGIN
  INSERT INTO hs_fix VALUES ('ast', public.fn_instruiri_semnatura_depune(encode(sha256(convert_to((SELECT v FROM hs_fix WHERE k = 'tok'), 'UTF8')), 'hex'),
                                                                         '9301/2026-12-21_abcdef12.png', 5000, 600, 200)::text);
  RAISE NOTICE 't_semnatura depusa';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000003a1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000003a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE r jsonb;
BEGIN
  SELECT x INTO r FROM jsonb_array_elements(public.fn_hr_semnaturi_invitatii_lista() -> 'randuri') x WHERE (x ->> 'id')::int = 9301;
  IF r ->> 'stare' IS DISTINCT FROM 'asteptare' OR r -> 'asteptare' ->> 'cale' IS DISTINCT FROM '9301/2026-12-21_abcdef12.png' THEN RAISE EXCEPTION 't_semnatura: asteptare %', r; END IF;
  PERFORM public.fn_instruiri_semnatura_confirma((SELECT v::bigint FROM hs_fix WHERE k = 'ast'));
  SELECT x INTO r FROM jsonb_array_elements(public.fn_hr_semnaturi_invitatii_lista() -> 'randuri') x WHERE (x ->> 'id')::int = 9301;
  IF r ->> 'stare' IS DISTINCT FROM 'aprobat' OR (r ->> 'activa_din_link')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_semnatura: aprobat %', r; END IF;
  -- 9302: ultimul mesaj (lotul fără drept HR) e rezervat acum, fără token: „în lucru” (nici eșuat, nici trimis) — L05
  SELECT x INTO r FROM jsonb_array_elements(public.fn_hr_semnaturi_invitatii_lista() -> 'randuri') x WHERE (x ->> 'id')::int = 9302;
  IF r ->> 'stare' IS DISTINCT FROM 'sms_in_lucru' THEN RAISE EXCEPTION 't_semnatura: 9302 (mesaj rezervat acum, fara invitatie) %', r; END IF;
  -- INSERT direct cu canalul sms (clientul): refuz pe CHECK
  BEGIN
    INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la)
    VALUES (9302, repeat('a', 64), 'sms', 'f0000000-0000-4000-8000-0000000003a1', now() + interval '1 day');
    RAISE EXCEPTION 'nu trebuia';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 't_semnatura ok';
END $t$;

RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'dryrun 20270308c: TOATE OK'; END $t$;
ROLLBACK;
