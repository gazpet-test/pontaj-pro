-- Revenire 20270212a_ctc_ndt_incarcare. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate jurnalul public.ndt_aut_jurnal și cele 13 funcții fn_ndt_aut_*. NU atinge documentele / firmele scrise din CTC: sunt rânduri obișnuite
--   ale Ofertării (categoria autorizatie_ndt, aceeași gardă 20270111a) și rămân acolo, cu fișierele lor.
-- ORDINEA: întâi UI-ul (butoanele de încărcare / corectare din CTC), apoi edge-ul ctc-ndt-incarca (oprit / scos), apoi această revenire.
--   Dacă edge-ul rămâne: RPC-ul lipsă → 503 „încă neactivă”, nimic urcat (rezervarea e primul pas, fail-closed).
-- Refuz pe date (L14): orice rând în jurnal (istoricul încărcărilor din CTC) = refuz, nimic schimbat — istoricul se exportă / se lămurește
--   întâi, de un om. Starea EXACTĂ a migrării e verificată sub lock: coloanele, constrângerile, indexurile, RLS / politici / drepturi ale
--   jurnalului, detaliul complet al celor 13 funcții și faptul că nimic din afara migrării nu depinde de ele; altă stare = refuz cu câmpul.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270212a_ctc_ndt_incarcare_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270212120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe public.ndt_aut_jurnal (ocupat = 55P03 imediat, nimic schimbat), ÎNAINTEA verificărilor (L14): un RPC
--   în zbor ține lock pe jurnal, deci după lock niciun RPC nu mai scrie; lock_timeout 100 ms pentru cele implicite.
--   Probe: scripts/pglite/test_ctc_ndt_incarcare_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270212a_ctc_ndt_incarcare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270212a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270212a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270212a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270212a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270212a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ndt_aut_jurnal') IS NULL THEN RAISE EXCEPTION '20270212a revenire: lipseste public.ndt_aut_jurnal (migrarea nu e aplicata)'; END IF;
END $pre$;

LOCK TABLE public.ndt_aut_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_n integer; v_apl integer; r record; v_are jsonb;
BEGIN
  -- date noi (L14): istoricul încărcărilor din CTC — revenirea nu îl pierde în tăcere
  SELECT count(*), count(*) FILTER (WHERE stare = 'aplicat') INTO v_n, v_apl FROM public.ndt_aut_jurnal;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270212a revenire: jurnalul are % randuri (% aplicate); istoricul se exporta / se lamureste intai; nimic schimbat', v_n, v_apl;
  END IF;
  -- tabelul, exact starea migrării: coloanele, constrângerile, indexurile, RLS fără politici / triggere, drepturi doar postgres
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ':nn' ELSE '' END
                    || coalesce(':' || pg_get_expr(ad.adbin, ad.adrelid), ''), ', ' ORDER BY a.attnum) INTO v_rau
    FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
   WHERE a.attrelid = 'public.ndt_aut_jurnal'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_rau IS DISTINCT FROM 'cheie:uuid:nn, actiune:text:nn, stare:text:nn, creat_de:uuid:nn, creat_la:timestamp with time zone:nn:now(), finalizat_la:timestamp with time zone, partener_id:bigint:nn, document_id:bigint, versiune:text, hash:text:nn, cerere:jsonb:nn, inainte:jsonb, cale:text, cale_veche:text, sha256:text, marime:bigint, motiv:text, verificat_la:timestamp with time zone' THEN
    RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (coloanele ndt_aut_jurnal): %', v_rau;
  END IF;
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CONSTRANGERI 20270212a
      ('ndt_aut_jurnal_actiune_ck', 'CHECK ((actiune = ANY (ARRAY[''firma_noua''::text, ''incarca_nou''::text, ''inlocuieste_fisier''::text, ''corecteaza''::text])))'),
      ('ndt_aut_jurnal_cale_veche_ck', 'CHECK (((cale_veche IS NULL) OR ((actiune = ''inlocuieste_fisier''::text) AND (stare = ''aplicat''::text))))'),
      ('ndt_aut_jurnal_document_ck', 'CHECK ((((actiune <> ''firma_noua''::text) OR (document_id IS NULL)) AND ((actiune <> ''incarca_nou''::text) OR ((stare = ''aplicat''::text) = (document_id IS NOT NULL))) AND ((actiune <> ALL (ARRAY[''inlocuieste_fisier''::text, ''corecteaza''::text])) OR (document_id IS NOT NULL))))'),
      ('ndt_aut_jurnal_final_ck', 'CHECK (((stare = ''rezervat''::text) = (finalizat_la IS NULL)))'),
      ('ndt_aut_jurnal_fisier_ck', 'CHECK ((((actiune <> ALL (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR ((cale IS NOT NULL) AND (sha256 IS NOT NULL) AND (marime IS NOT NULL) AND (sha256 ~ ''^[0-9a-f]{64}$''::text) AND ((marime >= 1) AND (marime <= 20971520)) AND (cale = ((((''parteneri/''::text || (partener_id)::text) || ''/ndt/''::text) || (cheie)::text) || ''.pdf''::text)))) AND ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR ((cale IS NULL) AND (sha256 IS NULL) AND (marime IS NULL)))))'),
      ('ndt_aut_jurnal_hash_ck', 'CHECK ((hash ~ ''^[0-9a-f]{32}$''::text))'),
      ('ndt_aut_jurnal_imediat_ck', 'CHECK (((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR (stare = ''aplicat''::text)))'),
      ('ndt_aut_jurnal_motiv_ck', 'CHECK (((stare = ''abandonat''::text) = (motiv IS NOT NULL)))'),
      ('ndt_aut_jurnal_pkey', 'PRIMARY KEY (cheie)'),
      ('ndt_aut_jurnal_stare_ck', 'CHECK ((stare = ANY (ARRAY[''rezervat''::text, ''aplicat''::text, ''abandonat''::text])))'),
      ('ndt_aut_jurnal_verificat_ck', 'CHECK ((((NOT ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) AND (stare = ''aplicat''::text))) OR (verificat_la IS NOT NULL)) AND ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR (verificat_la IS NULL))))'),
      ('ndt_aut_jurnal_versiune_ck', 'CHECK (((actiune = ANY (ARRAY[''inlocuieste_fisier''::text, ''corecteaza''::text])) = (versiune IS NOT NULL)))')
      -- <<< CONSTRANGERI 20270212a
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.ndt_aut_jurnal'::regclass AND contype <> 'n') c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (constrangerile ndt_aut_jurnal): %', v_rau; END IF;
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index i WHERE i.indrelid = 'public.ndt_aut_jurnal'::regclass)
     IS DISTINCT FROM 'CREATE INDEX ndt_aut_jurnal_document_ix ON public.ndt_aut_jurnal USING btree (document_id, creat_la) | CREATE UNIQUE INDEX ndt_aut_jurnal_pkey ON public.ndt_aut_jurnal USING btree (cheie)'
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)
     OR (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)
     OR pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)) <> 'postgres'
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ndt_aut_jurnal'::regclass AND a.attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.ndt_aut_jurnal'::regclass)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.ndt_aut_jurnal'::regclass AND NOT tgisinternal)
     OR EXISTS (SELECT 1 FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass), acldefault('r', 10))) e
                 WHERE pg_get_userbyid(e.grantee) <> 'postgres' OR e.grantee = 0)
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ndt_aut_jurnal'::regclass
                  AND d.classid IN ('pg_rewrite'::regclass, 'pg_trigger'::regclass, 'pg_constraint'::regclass)
                  AND NOT (d.classid = 'pg_constraint'::regclass AND (SELECT conrelid FROM pg_constraint WHERE oid = d.objid) = 'public.ndt_aut_jurnal'::regclass)) THEN
    RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (indexuri / RLS / FORCE RLS / politici / triggere / proprietar / drepturi pe tabel sau coloane / vederi sau FK spre jurnal)';
  END IF;
  -- detaliul livrat al funcțiilor, câmp cu câmp (aceleași expresii ca revenirea 20270111a)
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALIU 20270212a
      ('public.fn_ndt_aut_date_valide(jsonb)', 'fn_ndt_aut_date_valide', 'plpgsql', 'false', 's', 'jsonb', 'postgres:EXECUTE', '7a01260df18ee26aae933d898839dc77'),
      ('public.fn_ndt_aut_cui_valid(text)', 'fn_ndt_aut_cui_valid', 'plpgsql', 'false', 'i', 'text', 'postgres:EXECUTE', '151678eb942c1d6ba7d1c7fda3d1127b'),
      ('public.fn_ndt_aut_cheie_ms(uuid)', 'fn_ndt_aut_cheie_ms', 'sql', 'false', 'i', 'bigint', 'postgres:EXECUTE', '990dd48a9f958e3ce93bcd6e405bd04f'),
      ('public.fn_ndt_aut_versiune(bigint)', 'fn_ndt_aut_versiune', 'sql', 'false', 's', 'text', 'postgres:EXECUTE', '5ae6651a78adacc4239584f17791d7a5'),
      ('public.fn_ndt_aut_firma_noua(uuid, text, text)', 'fn_ndt_aut_firma_noua', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', '47afd382676f875beb69fa942075a062'),
      ('public.fn_ndt_aut_firme()', 'fn_ndt_aut_firme', 'plpgsql', 'true', 's', 'TABLE(id bigint, nume text, cui text, activ boolean, abandonat boolean)', 'authenticated:EXECUTE, postgres:EXECUTE', 'c84201bc4b4c2ce9e3dd13306d4e4d0b'),
      ('public.fn_ndt_aut_detalii(bigint)', 'fn_ndt_aut_detalii', 'plpgsql', 'true', 's', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', 'f8cb849025ace11540e317ed435e2f16'),
      ('public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb)', 'fn_ndt_aut_corecteaza', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', '709a73012a3c75e90a1946a9e120cfb8'),
      ('public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint)', 'fn_ndt_aut_rezerva', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', 'ab11ae0e523d4f67e036048cf20ba2f2'),
      ('public.fn_ndt_aut_confirma(uuid, text)', 'fn_ndt_aut_confirma', 'plpgsql', 'true', 'v', 'jsonb', 'postgres:EXECUTE, service_role:EXECUTE', '59b7e247b72351e7e0598cd9095d886c'),
      ('public.fn_ndt_aut_finalizeaza(uuid)', 'fn_ndt_aut_finalizeaza', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', 'adcc6730ed0a3160e3f6a3b5a19bb2de'),
      ('public.fn_ndt_aut_abandoneaza(uuid)', 'fn_ndt_aut_abandoneaza', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', 'bcb48041af47365ee5e99f8431ea7c6d'),
      ('public.fn_ndt_aut_intentie(uuid)', 'fn_ndt_aut_intentie', 'plpgsql', 'true', 'v', 'jsonb', 'authenticated:EXECUTE, postgres:EXECUTE', 'e38ed6e567cf7345f5221a7ff227ae8e')
      -- <<< DETALIU 20270212a
    ) v(fn, nume, limbaj, definer, volatil, intoarce, acl, corp_md5) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (%: lipseste sau are supraincarcari)', r.nume;
    END IF;
    SELECT jsonb_build_object(
             'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
             'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
             'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
             'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                      SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                             || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
             'corp_md5', md5(replace(p.prosrc, chr(13), '')))
      INTO v_are
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure(r.fn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(x.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_build_object('tip', 'f', 'limbaj', r.limbaj, 'definer', r.definer, 'volatil', r.volatil, 'strict', 'false', 'leakproof', 'false',
                                      'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', r.intoarce, 'acl', r.acl,
                                      'corp_md5', r.corp_md5) AS livrat) x
      CROSS JOIN LATERAL (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(x.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (x.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (%): %', r.nume, v_rau;
    END IF;
    -- nimic din afara migrării nu depinde de funcție (catalog + apeluri textuale în alte funcții)
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure(r.fn))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND p.proname NOT LIKE 'fn\_ndt\_aut\_%'
                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270212a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ndt\_aut\_%') <> 13 THEN
    RAISE EXCEPTION '20270212a revenire: starea nu e cea din 20270212a (alte functii fn_ndt_aut_)';
  END IF;
END $stare$;

-- întâi RPC-urile (cele cu tipul rândului jurnalului în corp nu creează dependențe de catalog, dar ordinea rămâne: funcții → tabel)
DROP FUNCTION public.fn_ndt_aut_abandoneaza(uuid);
DROP FUNCTION public.fn_ndt_aut_intentie(uuid);
DROP FUNCTION public.fn_ndt_aut_finalizeaza(uuid);
DROP FUNCTION public.fn_ndt_aut_confirma(uuid, text);
DROP FUNCTION public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint);
DROP FUNCTION public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb);
DROP FUNCTION public.fn_ndt_aut_detalii(bigint);
DROP FUNCTION public.fn_ndt_aut_firme();
DROP FUNCTION public.fn_ndt_aut_firma_noua(uuid, text, text);
DROP FUNCTION public.fn_ndt_aut_versiune(bigint);
DROP FUNCTION public.fn_ndt_aut_cheie_ms(uuid);
DROP FUNCTION public.fn_ndt_aut_cui_valid(text);
DROP FUNCTION public.fn_ndt_aut_date_valide(jsonb);
DROP TABLE public.ndt_aut_jurnal;

DO $post$
BEGIN
  -- absența TUTUROR obiectelor noi (după nume, oricare semnătură)
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_ndt\_aut\_%')
     OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'ndt\_aut\_%')
     OR EXISTS (SELECT 1 FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typname LIKE '%ndt\_aut\_jurnal') THEN
    RAISE EXCEPTION '20270212a revenire post: au ramas obiecte';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270212a_ctc_ndt_incarcare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270212a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270212a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
