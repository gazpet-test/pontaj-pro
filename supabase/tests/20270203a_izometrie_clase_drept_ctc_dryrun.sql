-- DRY 20270203a: numai pe baza dispensabila, dupa migrare; date sintetice, ROLLBACK.
-- Fixture din dryrun 20270121a; tipuri si constrangeri productie. Identitate authenticated fara BYPASSRLS.
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE dc_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON dc_fix TO authenticated;

DO $fix$
DECLARE v1 bigint; v2 bigint; t1 bigint; t2 bigint; k1 bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES
    (9331, 'DRY CTC MP UNU', 'Executie'), (9332, 'DRY CTC RESP UNU', 'CTC'), (9333, 'DRY CTC EXEC', 'Executie'), (9334, 'DRY CTC RETRAS', 'CTC'),
    (9335, 'DRY CTC VIITOR', 'CTC'), (9336, 'DRY CTC FARA MODUL', 'CTC'), (9337, 'DRY CTC RESTRANS', 'CTC'), (9338, 'DRY CTC EXECUTIE', 'Executie'),
    (9339, 'DRY CTC FARA CONT', 'CTC');
  -- conturile a..i → uuid-uri sintetice f3000000-…-0000000000<XY> (XY hexa, aceeasi harta ca pg_temp.dc_u)
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT ('f3000000-0000-4000-8000-0000000000' || s)::uuid FROM unnest(ARRAY['a1','b1','c1','d1','e1','f1','71','81','91']) s
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3000000-0000-4000-8000-0000000000b1', false, 9331, 'teren'),
    ('f3000000-0000-4000-8000-0000000000c1', false, 9332, 'teren'), ('f3000000-0000-4000-8000-0000000000d1', false, 9333, 'teren'),
    ('f3000000-0000-4000-8000-0000000000e1', false, 9334, 'teren'), ('f3000000-0000-4000-8000-0000000000f1', false, 9335, 'teren'),
    ('f3000000-0000-4000-8000-000000000071', false, 9336, 'teren'), ('f3000000-0000-4000-8000-000000000081', false, 9337, 'teren'),
    ('f3000000-0000-4000-8000-000000000091', false, 9338, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true), ('ctc', NULL, 'CTC', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
    ('f3000000-0000-4000-8000-0000000000b1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000c1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000d1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000e1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000f1', 'ctc', 'editor'),
    ('f3000000-0000-4000-8000-000000000081', 'ctc', 'editor'), ('f3000000-0000-4000-8000-000000000091', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P1', 'Dry drept CTC P1', 9331) RETURNING id INTO v1;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P2', 'Dry drept CTC P2', NULL) RETURNING id INTO v2;
  INSERT INTO dc_fix VALUES ('p1', v1), ('p2', v2);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v1, 'TR12') RETURNING id INTO t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v2, 'TR12') RETURNING id INTO t2;
  INSERT INTO dc_fix VALUES ('t1', t1), ('t2', t2);
  -- pachetul: DOAR coloanele obligatorii ale productiei (proiect_id, tronson_id; tabelul NU are coloana „cod”: numar_document / cod_document_full le
  -- pune triggerul productiei), ca in fixtura 20270114a trecuta pe clona
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id) VALUES (v1, t1) RETURNING id INTO k1;
  INSERT INTO dc_fix VALUES ('k1', k1);
  -- h: acces restrans la proiecte (20261209a) — doar P1
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f3000000-0000-4000-8000-000000000081', v1, 'viewer');
  RAISE NOTICE 'DRY 20270121a fixturi ok: P1 % P2 % azi %', v1, v2, public._hr_azi();
END $fix$;
CREATE FUNCTION pg_temp.dc_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM dc_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.dc_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'e' THEN 'e1' WHEN 'f' THEN 'f1'
                                                     WHEN 'g' THEN '71' WHEN 'h' THEN '81' WHEN 'i' THEN '91' END)::uuid
$f$;
CREATE FUNCTION pg_temp.dc_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.dc_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.dc_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.dc_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;

SET LOCAL ROLE authenticated;
DO $test$
DECLARE c text; proiect bigint; tronson bigint; sursa bigint; cale text; alt text; astept boolean; rez text;
BEGIN
  PERFORM pg_temp.dc_ca('a');
  PERFORM public.fn_ctc_responsabil_adauga(9332, NULL, 'CTC activ');
  sursa := public.fn_ctc_responsabil_adauga(9334, NULL, 'CTC retras');
  PERFORM public.fn_ctc_responsabil_retrage(sursa, 'retras pentru proba');
  PERFORM public.fn_ctc_responsabil_adauga(9335, public._hr_azi() + 1, 'CTC viitor');
  PERFORM public.fn_ctc_responsabil_adauga(9336, NULL, 'CTC fara modul');
  PERFORM public.fn_ctc_responsabil_adauga(9337, NULL, 'CTC numai pe P1');
  PERFORM public.fn_ctc_responsabil_adauga(9338, NULL, 'CTC cu executie');
  -- Matrice independenta: owner / MP / CTC, citirea proiectului obligatorie pentru CTC.
  FOREACH c IN ARRAY ARRAY['a','b','c','d','e','f','g','h','i'] LOOP
    PERFORM pg_temp.dc_ca(c);
    FOREACH proiect IN ARRAY ARRAY[pg_temp.dc_id('p1'), pg_temp.dc_id('p2')] LOOP
      astept := c IN ('a','c','i') OR (c IN ('b','h') AND proiect = pg_temp.dc_id('p1'));
      IF public.fn_sud_drept_clase(proiect) IS DISTINCT FROM astept THEN
        RAISE EXCEPTION 'matrice drept clase: cont % proiect %', c, proiect;
      END IF;
    END LOOP;
  END LOOP;
  proiect := pg_temp.dc_id('p1'); tronson := pg_temp.dc_id('t1');
  -- CTC activ, MP si owner: ciclul complet, aceleasi validari / CAS / provenienta.
  FOREACH c IN ARRAY ARRAY['c','b','a'] LOOP
    PERFORM pg_temp.dc_ca(c);
    cale := proiect || '/' || tronson || '/clase-' || gen_random_uuid() || '.txt';
    INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES ('izo-sud-doc',cale,auth.uid(),auth.uid()::text);
    sursa := public.fn_sud_clase_incarca(tronson,cale,'clase.txt',repeat('a',64),NULL);
    IF NOT EXISTS (SELECT 1 FROM public.sud_clase_surse WHERE id = sursa AND incarcat_de = auth.uid() AND stare = 'ciorna') THEN
      RAISE EXCEPTION 'provenienta incarcarii';
    END IF;
    -- Ceilalti nu pot incarca, confirma sau anula nici macar o ciorna existenta.
    FOREACH alt IN ARRAY ARRAY['d','e','f','g'] LOOP
      PERFORM pg_temp.dc_ca(alt);
      PERFORM pg_temp.dc_astept('storage','cont fara drept',pg_temp.dc_cod(format('INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES (''izo-sud-doc'',%L,auth.uid(),auth.uid()::text)',proiect || '/' || tronson || '/clase-' || gen_random_uuid() || '.txt')),'42501');
      PERFORM pg_temp.dc_astept('clase','incarca refuzat',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_incarca(%s,%L,''x'',%L,NULL)',tronson,cale,repeat('b',64))),'42501');
      PERFORM pg_temp.dc_astept('clase','confirma refuzat',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_confirma(%s,1,''[{"km_de":0,"km_pana":100,"clasa":"2"}]'')',sursa)),'42501');
      PERFORM pg_temp.dc_astept('clase','anuleaza refuzat',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_anuleaza(%s,1,''proba'')',sursa)),'42501');
    END LOOP;
    PERFORM pg_temp.dc_ca(c);
    PERFORM pg_temp.dc_astept('clase','versiune veche',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_confirma(%s,99,''[]'')',sursa)),'40001');
    PERFORM pg_temp.dc_astept('clase','suprapunere',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_confirma(%s,1,''[{"km_de":0,"km_pana":100,"clasa":"2"},{"km_de":50,"km_pana":150,"clasa":"3"}]'')',sursa)),'22023');
    IF public.fn_sud_clase_confirma(sursa,1,'[{"km_de":0,"km_pana":100,"clasa":"2"}]') <> 1 THEN RAISE EXCEPTION 'confirmare'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sud_clase_surse WHERE id = sursa AND confirmat_de = auth.uid() AND versiune = 2 AND stare = 'confirmat') THEN RAISE EXCEPTION 'provenienta confirmarii'; END IF;
    PERFORM pg_temp.dc_astept('clase','anulare CAS',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_anuleaza(%s,1,''proba'')',sursa)),'40001');
    PERFORM public.fn_sud_clase_anuleaza(sursa,2,'corectie clase');
    IF NOT EXISTS (SELECT 1 FROM public.sud_clase_surse WHERE id = sursa AND anulat_de = auth.uid() AND versiune = 3 AND stare = 'anulat')
       OR EXISTS (SELECT 1 FROM public.sud_clase_interval WHERE sursa_id = sursa AND NOT anulat) THEN RAISE EXCEPTION 'anulare'; END IF;
    -- Si ciorna se poate anula (corectia nu cere confirmare prealabila).
    sursa := public.fn_sud_clase_incarca(tronson,cale,'clase.txt',repeat('a',64),NULL);
    PERFORM public.fn_sud_clase_anuleaza(sursa,1,'corectie ciorna');
  END LOOP;
  PERFORM pg_temp.dc_ca('c');
  PERFORM pg_temp.dc_astept('clase','scriere directa',pg_temp.dc_cod(format('UPDATE public.sud_clase_surse SET versiune=99 WHERE id=%s',sursa)),'42501');
  PERFORM pg_temp.dc_astept('coordonate','RPC ramane MP',pg_temp.dc_cod(format('SELECT public.fn_sud_coord_incarca(%s,%L,''x'',%L,NULL,NULL)',tronson,cale,repeat('b',64))),'42501');
  -- Regex exact: cale, nume, extensie si proprietar. Pozitivul a fost exercitat mai sus.
  FOREACH alt IN ARRAY ARRAY['coord-00000000-0000-4000-8000-000000000001.txt','clase-00000000-0000-4000-8000-000000000001Xtxt','clase-ABCDEF00-0000-4000-8000-000000000001.txt','clase-00000000-0000-4000-8000-000000000001.txt.bak','x/clase-00000000-0000-4000-8000-000000000001.txt'] LOOP
    PERFORM pg_temp.dc_astept('storage',alt,pg_temp.dc_cod(format('INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES (''izo-sud-doc'',%L,auth.uid(),auth.uid()::text)',proiect || '/' || tronson || '/' || alt)),'42501');
  END LOOP;
  -- CTC restrans la P1 nu poate atinge P2 (nici RPC, nici Storage).
  PERFORM pg_temp.dc_ca('h');
  cale := pg_temp.dc_id('p2') || '/' || pg_temp.dc_id('t2') || '/clase-00000000-0000-4000-8000-000000000001.txt';
  PERFORM pg_temp.dc_astept('proiect','RPC P2',pg_temp.dc_cod(format('SELECT public.fn_sud_clase_incarca(%s,%L,''x'',%L,NULL)',pg_temp.dc_id('t2'),cale,repeat('b',64))),'42501');
  PERFORM pg_temp.dc_astept('proiect','storage P2',pg_temp.dc_cod(format('INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES (''izo-sud-doc'',%L,auth.uid(),auth.uid()::text)',cale)),'42501');
  RAISE NOTICE 'DRY 20270203a clase / coordonate / storage / CAS / roluri OK';
END $test$;
RESET ROLE;
ROLLBACK;
