-- Version 20270204120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
-- 20270204a_izometrie_inventar_tronson: export cumulativ, fara modificari de date sau de drepturi pe proiect.
-- O singura tranzactie a runnerului. Amprenta globala L15 v2 si manifest generat pe clona de coordonator.
-- RPC-urile de pachet raman identice. Storage foloseste un pachet al tronsonului doar drept dosar.
-- R6: sursele se compara integral, cu multiplicitate; modificarile ulterioare produc export depasit.
-- L06: tronson -> deblocare; fara pachet FOR UPDATE, fara ciclu cu RPC-urile vechi.
DO $pre$
DECLARE v_plafon text; v_x text; v_lipsa text[]; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204a_izometrie_inventar_tronson:' || txid_current() THEN
    RAISE EXCEPTION '20270204a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270204a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270204a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  -- plafonul total = ceasul de tranzacție PostgreSQL 17, pus de runner înainte de BEGIN (sursa 'session'), citit calificat + marcajul prologului
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270204a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270204a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20261225a / 20261226a / 20261131j, identic)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270204a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  IF to_regprocedure('public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb)') IS NOT NULL
     OR to_regprocedure('public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid IN ('public.sud_exporturi'::regclass,'public.sud_export_deblocari'::regclass) AND attname='tronson_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'inventar tronson: obiecte noi deja existente';
  END IF;
  -- L14: lock-urile DDL inainte de verificari; nu se modifica date la aplicare.
  LOCK TABLE public.sud_export_deblocari, public.sud_exporturi IN ACCESS EXCLUSIVE MODE NOWAIT;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'inventar tronson: porti neverzi PRE'; END IF;
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_sud_export_inregistreaza(bigint,text,jsonb,bigint,text)')) IS DISTINCT FROM '027413e5b45bd549c4e626e1839a01ca' THEN RAISE EXCEPTION 'inventar tronson: dependenta fn_sud_export_inregistreaza schimbata'; END IF;
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_sud_export_deblocheaza(bigint,text,text,jsonb)')) IS DISTINCT FROM '200393e36cb62efef45efff41dae173f' THEN RAISE EXCEPTION 'inventar tronson: dependenta fn_sud_export_deblocheaza schimbata'; END IF;
  IF EXISTS (SELECT 1 FROM public.sud_exporturi WHERE tip NOT IN ('izo','inventar') OR pachet_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.sud_export_deblocari WHERE tip NOT IN ('izo','inventar') OR pachet_id IS NULL) THEN
    RAISE EXCEPTION 'inventar tronson: date legacy neasteptate';
  END IF;
END $pre$;

ALTER TABLE public.sud_export_deblocari
  ADD COLUMN tronson_id bigint REFERENCES public.executie_tronsoane(id),
  ALTER COLUMN pachet_id DROP NOT NULL,
  DROP CONSTRAINT sud_export_deblocari_tip_check,
  ADD CONSTRAINT sud_export_deblocari_tip_check CHECK (tip IN ('izo','inventar','inventar_tronson')),
  ADD CONSTRAINT sud_export_deblocari_scope_ck CHECK (
    (tip = 'inventar_tronson' AND tronson_id IS NOT NULL AND pachet_id IS NULL)
    OR (tip IN ('izo','inventar') AND pachet_id IS NOT NULL AND tronson_id IS NULL));
CREATE INDEX sud_export_deblocari_tronson_ix ON public.sud_export_deblocari (tronson_id, creat_la DESC) WHERE tronson_id IS NOT NULL;
ALTER TABLE public.sud_exporturi
  ADD COLUMN tronson_id bigint REFERENCES public.executie_tronsoane(id),
  ALTER COLUMN pachet_id DROP NOT NULL,
  DROP CONSTRAINT sud_exporturi_tip_check,
  ADD CONSTRAINT sud_exporturi_tip_check CHECK (tip IN ('izo','inventar','inventar_tronson')),
  ADD CONSTRAINT sud_exporturi_scope_ck CHECK (
    (tip = 'inventar_tronson' AND tronson_id IS NOT NULL AND pachet_id IS NULL)
    OR (tip IN ('izo','inventar') AND pachet_id IS NOT NULL AND tronson_id IS NULL));
CREATE INDEX sud_exporturi_tronson_ix ON public.sud_exporturi (tronson_id, creat_la DESC) WHERE tronson_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_sud_export_tronson_deblocheaza(p_tronson bigint, p_motiv text, p_lipsuri jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_id bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  -- L06: tronson FOR UPDATE, apoi INSERT deblocare (FK spre acelasi parinte).
  SELECT proiect_id INTO v_proiect FROM public.executie_tronsoane WHERE id = p_tronson FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: pachet inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(v_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect deblocheaza exportul' USING ERRCODE = '42501'; END IF;

  IF length(btrim(coalesce(p_motiv, ''))) < 5 THEN RAISE EXCEPTION 'sud: motivul deblocarii e obligatoriu' USING ERRCODE = '22023'; END IF;
  IF p_lipsuri IS NULL OR jsonb_typeof(p_lipsuri) <> 'array' OR jsonb_array_length(p_lipsuri) = 0 OR octet_length(p_lipsuri::text) > 500000 THEN
    RAISE EXCEPTION 'sud: lista lipsurilor e obligatorie' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.sud_export_deblocari (proiect_id, tronson_id, pachet_id, tip, motiv, lipsuri, creat_de)
  VALUES (v_proiect, p_tronson, NULL, 'inventar_tronson', btrim(p_motiv), p_lipsuri, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_sud_export_tronson_inregistreaza(p_tronson bigint, p_fotografie jsonb, p_deblocare_id bigint, p_fisier_path text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_tronson bigint; v_id bigint; d public.sud_export_deblocari%ROWTYPE; v_rau text; p_tip constant text := 'inventar_tronson';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  -- L06: tronson FOR UPDATE -> deblocare FOR UPDATE; niciun lock pe pachet.
  SELECT proiect_id, id INTO v_proiect, v_tronson FROM public.executie_tronsoane WHERE id = p_tronson FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: pachet inexistent' USING ERRCODE = '22023'; END IF;

  IF p_fotografie IS NULL OR jsonb_typeof(p_fotografie) <> 'object' OR octet_length(p_fotografie::text) > 2000000
     OR jsonb_typeof(p_fotografie->'buletine') IS DISTINCT FROM 'array' OR jsonb_typeof(p_fotografie->'eliminate') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_fotografie->'metode') IS DISTINCT FROM 'array' OR jsonb_typeof(p_fotografie->'lipsuri_blocante') IS DISTINCT FROM 'array'
     OR coalesce(jsonb_typeof(p_fotografie->'avertismente'), 'array') <> 'array' OR length(p_fisier_path) > 500 THEN
    RAISE EXCEPTION 'sud: fotografia exportului e incompleta (buletine, eliminate, metode, lipsuri_blocante)' USING ERRCODE = '22023';
  END IF;
  IF p_fotografie->>'tip' IS DISTINCT FROM 'inventar_tronson'
     OR p_fotografie->'tronson' IS DISTINCT FROM (SELECT jsonb_build_object('id', t.id, 'proiect_id', t.proiect_id, 'cod', t.cod) FROM public.executie_tronsoane t WHERE t.id = p_tronson)
     OR p_fisier_path IS NULL OR p_fisier_path !~ '^[0-9]{1,18}/[^/]+[.]xlsx$'
     OR p_fisier_path ~ '[\\]' OR split_part(p_fisier_path, '/', 2) IN ('.', '..')
     OR NOT EXISTS (SELECT 1 FROM public.executie_pachete_lansare p WHERE p.id::text = split_part(p_fisier_path, '/', 1)
                       AND p.tronson_id = v_tronson AND p.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'sud: tinta sau calea inventarului tronson invalidata' USING ERRCODE = '22023';
  END IF;
  IF p_tip = 'inventar_tronson' AND (jsonb_typeof(p_fotografie->'coordonate') IS DISTINCT FROM 'array' OR jsonb_typeof(p_fotografie->'pachete') IS DISTINCT FROM 'array'
     OR coalesce(jsonb_typeof(p_fotografie->'clase'), 'lipsa') NOT IN ('null', 'object')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_fotografie->'coordonate') e WHERE jsonb_typeof(e) <> 'number' OR e #>> '{}' !~ '^[0-9]{1,18}$')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_fotografie->'pachete') e
                 WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e->'id') IS DISTINCT FROM 'number' OR e->>'id' !~ '^[0-9]{1,18}$'
                    OR jsonb_typeof(e->'amprenta') IS DISTINCT FROM 'string' OR e->>'amprenta' !~ '^[0-9a-f]{32}$'
                    OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) k WHERE k NOT IN ('id', 'amprenta')))
     OR (jsonb_typeof(p_fotografie->'clase') = 'object'
         AND (jsonb_typeof(p_fotografie->'clase'->'id') IS DISTINCT FROM 'number' OR p_fotografie->'clase'->>'id' !~ '^[0-9]{1,18}$'
              OR jsonb_typeof(p_fotografie->'clase'->'versiune') IS DISTINCT FROM 'number' OR p_fotografie->'clase'->>'versiune' !~ '^[0-9]{1,9}$'
              OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_fotografie->'clase') k WHERE k NOT IN ('id', 'versiune'))))) THEN
    RAISE EXCEPTION 'sud: fotografia inventarului e incompleta (coordonate [id], clase {id, versiune} sau null, pachete [{id, amprenta}])' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_fotografie->'buletine') e
              WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(e->'versiune') IS DISTINCT FROM 'number'
                 OR e->>'id' !~ '^[0-9]{1,18}$' OR e->>'versiune' !~ '^[0-9]{1,9}$')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_fotografie->'eliminate') e WHERE jsonb_typeof(e) <> 'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_fotografie->'metode') e WHERE jsonb_typeof(e) <> 'string') THEN
    RAISE EXCEPTION 'sud: elementele fotografiei au alt tip (buletine {id, versiune} intregi, eliminate / metode text)' USING ERRCODE = '22023';
  END IF;
  IF p_deblocare_id IS NULL THEN
    -- exportul complet: oricine are dreptul de export (ca exportul de azi), doar fără lipsuri blocante
    IF public.fn_sud_drept(v_proiect, 'export') IS NOT TRUE THEN RAISE EXCEPTION 'sud: fara drept de export pe proiect' USING ERRCODE = '42501'; END IF;
    IF jsonb_array_length(p_fotografie->'lipsuri_blocante') > 0 THEN
      RAISE EXCEPTION 'sud: exportul are lipsuri blocante; cere deblocarea managerului de proiect' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF public.fn_sud_drept(v_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect' USING ERRCODE = '42501'; END IF;
    SELECT * INTO d FROM public.sud_export_deblocari WHERE id = p_deblocare_id FOR UPDATE;
    IF NOT FOUND OR d.tronson_id IS DISTINCT FROM p_tronson OR d.proiect_id IS DISTINCT FROM v_proiect OR d.pachet_id IS NOT NULL OR d.tip <> p_tip OR d.creat_de <> auth.uid() OR d.folosit_la IS NOT NULL
       OR d.creat_la < now() - interval '1 hour' OR d.lipsuri IS DISTINCT FROM p_fotografie->'lipsuri_blocante' THEN
      RAISE EXCEPTION 'sud: deblocarea nu e valabila pentru acest export' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- sursele: aceleași ca acum (mulțimi întregi, cu dublurile numărate) + pachetul și rândurile lui (amprenta serverului)
  SELECT string_agg(x, ', ' ORDER BY x) INTO v_rau FROM (
    SELECT 'buletine' AS x
     WHERE (SELECT coalesce(array_agg(k ORDER BY k), '{}') FROM (SELECT (e->>'id') || ':' || (e->>'versiune') AS k
                                                                    FROM jsonb_array_elements(p_fotografie->'buletine') e) fb)
           IS DISTINCT FROM
           (SELECT coalesce(array_agg(k ORDER BY k), '{}') FROM (SELECT b.id::text || ':' || b.versiune::text AS k FROM public.sud_buletine b
                                                                   WHERE b.tronson_id = v_tronson AND b.proiect_id = v_proiect AND b.stare = 'confirmat') sb)
    UNION ALL
    SELECT 'eliminate' WHERE (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM jsonb_array_elements_text(p_fotografie->'eliminate') x)
      IS DISTINCT FROM (SELECT coalesce(array_agg(cheie ORDER BY cheie), '{}') FROM public.sud_suduri_eliminate WHERE tronson_id = v_tronson AND activ)
    UNION ALL
    SELECT 'metode' WHERE (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM jsonb_array_elements_text(p_fotografie->'metode') x)
      IS DISTINCT FROM coalesce((SELECT metode FROM public.sud_metode_proiect WHERE proiect_id = v_proiect), '{}')

    -- inventarul: pozițiile active, sursa claselor și pachetele tronsonului, ca mulțimi întregi (doar la tip = 'inventar')
    UNION ALL
    SELECT 'coordonate' WHERE p_tip = 'inventar_tronson'
      AND (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM jsonb_array_elements_text(p_fotografie->'coordonate') x)
          IS DISTINCT FROM (SELECT coalesce(array_agg(c.id::text ORDER BY c.id::text), '{}') FROM public.sud_coordonate c
                             WHERE c.tronson_id = v_tronson AND c.proiect_id = v_proiect AND c.stare = 'activ')
    UNION ALL
    SELECT 'clase' WHERE p_tip = 'inventar_tronson'
      AND p_fotografie->'clase' IS DISTINCT FROM coalesce((SELECT jsonb_build_object('id', s.id, 'versiune', s.versiune) FROM public.sud_clase_surse s
                                                             WHERE s.tronson_id = v_tronson AND s.proiect_id = v_proiect AND s.stare = 'confirmat'), 'null'::jsonb)
    UNION ALL
    SELECT 'pachete' WHERE p_tip = 'inventar_tronson'
      AND (SELECT coalesce(array_agg(k ORDER BY k), '{}') FROM (SELECT (e->>'id') || ':' || (e->>'amprenta') AS k FROM jsonb_array_elements(p_fotografie->'pachete') e) fp)
          IS DISTINCT FROM (SELECT coalesce(array_agg(k ORDER BY k), '{}') FROM (SELECT p.id::text || ':' || public.fn_sud_amprenta_pachet(p.id) AS k
                                                                                    FROM public.executie_pachete_lansare p
                                                                                   WHERE p.tronson_id = v_tronson AND p.proiect_id = v_proiect) sp)
  ) z;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: sursele s-au schimbat intre verificare si export (%); reincarca fereastra', v_rau USING ERRCODE = '40001'; END IF;
  IF p_deblocare_id IS NOT NULL THEN UPDATE public.sud_export_deblocari SET folosit_la = now() WHERE id = d.id; END IF;
  INSERT INTO public.sud_exporturi (proiect_id, tronson_id, pachet_id, tip, fotografie, incomplet, deblocare_id, fisier_path, creat_de)
  VALUES (v_proiect, p_tronson, NULL, p_tip, p_fotografie, p_deblocare_id IS NOT NULL, p_deblocare_id, p_fisier_path, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $f$;

REVOKE ALL ON FUNCTION public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb), public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb), public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text) TO authenticated;

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb)') AND md5(replace(p.prosrc, chr(13), ''))='3551940113bb8a6ba945fe5222807f40'
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=public, pg_temp'] AND p.provolatile='v' AND l.lanname='plpgsql'
      AND pg_get_userbyid(p.proowner)='postgres' AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN
    RAISE EXCEPTION 'inventar tronson: functie sau ACL schimbata fn_sud_export_tronson_deblocheaza';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)') AND md5(replace(p.prosrc, chr(13), ''))='32a72fe194c24ad2c030a629f406620a'
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=public, pg_temp'] AND p.provolatile='v' AND l.lanname='plpgsql'
      AND pg_get_userbyid(p.proowner)='postgres' AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN
    RAISE EXCEPTION 'inventar tronson: functie sau ACL schimbata fn_sud_export_tronson_inregistreaza';
  END IF;
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'inventar tronson: porti neverzi POST'; END IF;
  IF has_table_privilege('authenticated','public.sud_exporturi','INSERT') OR has_table_privilege('authenticated','public.sud_export_deblocari','UPDATE') THEN
    RAISE EXCEPTION 'inventar tronson: scriere directa permisa';
  END IF;
END $post$;
