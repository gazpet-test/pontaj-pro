-- Revenire 20270118a_probe_oferta_tronsoane. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Readuce Ofertare › Oferte probe la starea dinainte: scoate RPC-ul fn_probe_oferta_salveaza, tabelul probe_oferta_tronsoane (cu trigger-ul, politicile,
--   indexul și secvența lui) și readuce cele două politici de citire pe probe_calcule (probe_calc_teren_citire, probe_calc_teren_filtru) la textul
--   EXACT din 20261114a. probe_oferte și calc_id-ul fiecărei oferte rămân neatinse (oferta = primul / singurul ei tronson, ca înainte).
-- ORDINEA: întâi UI-ul (ecranul fără tronsoane: salvarea revine pe calea de azi la PGRST202), apoi această revenire.
-- Refuz pe date (L14): orice ofertă cu MAI MULT de un tronson, orice tronson cu etichetă și orice tronson care nu e exact calculul ofertei (ordine 1,
--   calc_id = probe_oferte.calc_id) = refuz, nimic schimbat — revenirea nu pierde tronsoane în tăcere (ofertele se reduc întâi la un tronson, de un om).
--   Starea EXACTĂ a migrării e verificată sub lock: politicile pe cele trei tabele, trigger-ul gărzii, detaliul complet al RPC-ului (aceleași câmpuri ca
--   amprenta) și faptul că nimic din afara migrării nu depinde de tabel / RPC; altă stare = refuz cu câmpul care diferă.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270118a_probe_oferta_tronsoane_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270118120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri (L06, aceeași ordine ca migrarea, apoi tabelul nou): ACCESS EXCLUSIVE NOWAIT pe probe_calcule, SHARE ROW EXCLUSIVE NOWAIT pe probe_oferte,
--   ACCESS EXCLUSIVE NOWAIT pe probe_oferta_tronsoane (ocupat = 55P03 imediat, nimic schimbat), ÎNAINTEA verificărilor (L14); lock_timeout 100 ms
--   pentru cele implicite. O salvare (RPC) pornită în timpul revenirii: ori a comis înainte de lock (și e văzută de verificări), ori așteaptă și pică
--   după revenire (tabelul / funcția nu mai există). Probe: scripts/pglite/test_probe_oferta_tronsoane_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270118a_probe_oferta_tronsoane_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270118a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270118a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270118a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270118a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270118a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.probe_oferte') IS NULL OR to_regclass('public.probe_calcule') IS NULL OR to_regclass('public.probe_oferta_tronsoane') IS NULL THEN
    RAISE EXCEPTION '20270118a revenire: lipseste probe_oferte / probe_calcule / probe_oferta_tronsoane (migrarea nu e aplicata)';
  END IF;
END $pre$;

LOCK TABLE public.probe_calcule IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.probe_oferte IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.probe_oferta_tronsoane IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_multi integer; v_et integer; v_strain integer; v_are jsonb; v_livrat jsonb;
BEGIN
  -- date noi (L14): oferte cu mai multe tronsoane, etichete, tronsoane care nu sunt calculul ofertei
  SELECT count(*) INTO v_multi FROM (SELECT t.oferta_id FROM public.probe_oferta_tronsoane t GROUP BY t.oferta_id HAVING count(*) > 1) x;
  SELECT count(*) FILTER (WHERE t.eticheta IS NOT NULL),
         count(*) FILTER (WHERE t.ordine <> 1 OR o.calc_id IS DISTINCT FROM t.calc_id)
    INTO v_et, v_strain FROM public.probe_oferta_tronsoane t JOIN public.probe_oferte o ON o.id = t.oferta_id;
  IF v_multi > 0 OR v_et > 0 OR v_strain > 0 THEN
    RAISE EXCEPTION '20270118a revenire: exista tronsoane care s-ar pierde (% oferte cu mai multe tronsoane, % etichete, % tronsoane diferite de calculul ofertei); se reduc intai la un tronson; nimic schimbat',
      v_multi, v_et, v_strain;
  END IF;
  -- politicile, exact starea migrării
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume)) INTO v_rau
    FROM (VALUES
      -- >>> POLITICI 20270118a
      ('probe_calcule.probe_calc_teren_citire', 'r|permisiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND ((EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))) OR (EXISTS ( SELECT 1 FROM probe_oferta_tronsoane t WHERE (t.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_delete', 'd|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|-'),
      ('probe_calcule.probe_calc_teren_filtru', 'r|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (((beneficiar_tip IS NULL) AND (status = ''planificata''::text)) OR (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))) OR (EXISTS ( SELECT 1 FROM probe_oferta_tronsoane t WHERE (t.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_insert', 'a|restrictiva|{authenticated}|-|((auth.uid() IS NOT NULL) AND (probe_teren_drept(true) OR ((beneficiar_tip IS NULL) AND (status = ''planificata''::text) AND fn_are_acces_ofertare())))'),
      ('probe_calcule.probe_calc_teren_update', 'w|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)')
      -- <<< POLITICI 20270118a
    ) a(nume, def)
    FULL JOIN (SELECT c.relname || '.' || p.polname AS nume,
                      p.polcmd::text || '|' || CASE WHEN p.polpermissive THEN 'permisiva' ELSE 'restrictiva' END || '|'
                      || (SELECT array_agg(pg_get_userbyid(x) ORDER BY pg_get_userbyid(x))::text FROM unnest(p.polroles) x) || '|'
                      || regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]]+', ' ', 'g') AS def
                 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                WHERE p.polrelid IN ('public.probe_oferte'::regclass, 'public.probe_calcule'::regclass, 'public.probe_oferta_tronsoane'::regclass)
                  AND (c.relname <> 'probe_calcule' OR p.polname LIKE 'probe\_calc\_teren\_%')) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a revenire: politicile nu sunt cele din 20270118a: %', v_rau; END IF;
  -- trigger-ul gărzii EXACT și singurul ne-intern pe tabelul nou
  IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferta_tronsoane'::regclass AND tg.tgname = 'probe_oferta_tronsoane_calc_guard'
                   AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.probe_teren_oferta_guard()') AND tg.tgtype = 23
                   AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(tg.tgattr::int2[]) k(n)
                          JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'calc_id')
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.probe_oferta_tronsoane'::regclass AND NOT tgisinternal) <> 1 THEN
    RAISE EXCEPTION '20270118a revenire: triggerul garzii nu e cel din 20270118a (functie / moment / evenimente / coloane / stare / lista)';
  END IF;
  -- detaliul livrat al RPC-ului, câmp cu câmp (aceleași expresii ca blocul AMPRENTA_L15 v1 / revenirea 20270111a)
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_probe_oferta_salveaza') <> 1
     OR to_regprocedure('public.fn_probe_oferta_salveaza(bigint, jsonb, jsonb, bigint[])') IS NULL THEN
    RAISE EXCEPTION '20270118a revenire: starea nu e cea din 20270118a (fn_probe_oferta_salveaza: lipseste sau are supraincarcari)';
  END IF;
  v_livrat :=
    -- DETALIU-START salveaza
    jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false',
      'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint',
      'acl', 'authenticated:EXECUTE, postgres:EXECUTE',
      'corp_md5', '93ab3e2f7b46ce2f8d830403bc99c879', 'sqlbody_md5', '-');
    -- DETALIU-END salveaza
  SELECT jsonb_build_object(
           'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
           'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
           'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
           'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                           || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
           'corp_md5', md5(replace(p.prosrc, chr(13), '')),
           'sqlbody_md5', coalesce(md5(replace(pg_get_function_sqlbody(p.oid), chr(13), '')), '-'))
    INTO v_are
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_probe_oferta_salveaza(bigint, jsonb, jsonb, bigint[])');
  SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(v_livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
    INTO v_rau
    FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(v_livrat)) c
   WHERE (v_are ->> k) IS DISTINCT FROM (v_livrat ->> k);
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270118a revenire: starea nu e cea din 20270118a (fn_probe_oferta_salveaza): %', v_rau;
  END IF;
  -- nimic din afara migrării nu depinde de tabel / RPC: în catalog doar obiectele proprii ale tabelului (tipul rândului, secvența, indecșii,
  --   constrângerile, politicile proprii, trigger-ul) și cele două politici pe probe_calcule; textual, nicio altă funcție nu le numește
  IF EXISTS (SELECT 1 FROM pg_depend d
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.probe_oferta_tronsoane'::regclass
                AND d.deptype = 'n'
                AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT p.oid FROM pg_policy p
                           WHERE (p.polrelid = 'public.probe_calcule'::regclass AND p.polname IN ('probe_calc_teren_citire', 'probe_calc_teren_filtru'))
                              OR p.polrelid = 'public.probe_oferta_tronsoane'::regclass))
                AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = 'public.probe_oferta_tronsoane'::regclass))
                AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferta_tronsoane'::regclass))
                AND NOT (d.classid = 'pg_class'::regclass AND d.objid IN (SELECT i.indexrelid FROM pg_index i WHERE i.indrelid = 'public.probe_oferta_tronsoane'::regclass)))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
                  AND d.refobjid = to_regprocedure('public.fn_probe_oferta_salveaza(bigint, jsonb, jsonb, bigint[])'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.confrelid = 'public.probe_oferta_tronsoane'::regclass)
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND p.proname <> 'fn_probe_oferta_salveaza'
                   AND (p.prosrc ~ '[[:<:]]probe_oferta_tronsoane[[:>:]]' OR p.prosrc ~ '[[:<:]]fn_probe_oferta_salveaza[[:>:]]')) THEN
    RAISE EXCEPTION '20270118a revenire: alte obiecte depind de probe_oferta_tronsoane / fn_probe_oferta_salveaza';
  END IF;
END $stare$;

-- ordinea: politicile vechi pe probe_calcule (nu mai numesc tabelul nou), RPC-ul, apoi tabelul (cu trigger-ul, politicile, indecșii, secvența lui)
ALTER POLICY probe_calc_teren_citire ON public.probe_calcule USING (auth.uid() IS NOT NULL AND (public.probe_teren_drept(false) OR (public.fn_are_acces_ofertare() AND EXISTS(SELECT 1 FROM public.probe_oferte o WHERE o.calc_id=probe_calcule.id))));
ALTER POLICY probe_calc_teren_filtru ON public.probe_calcule USING (auth.uid() IS NOT NULL AND (public.probe_teren_drept(false) OR (public.fn_are_acces_ofertare() AND ((beneficiar_tip IS NULL AND status='planificata') OR EXISTS(SELECT 1 FROM public.probe_oferte o WHERE o.calc_id=probe_calcule.id)))));
DROP FUNCTION public.fn_probe_oferta_salveaza(bigint, jsonb, jsonb, bigint[]);
DROP TABLE public.probe_oferta_tronsoane;

DO $post$
DECLARE v_rau text;
BEGIN
  -- absența TUTUROR obiectelor noi (după nume, oricare semnătură)
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_probe_oferta_salveaza')
     OR to_regclass('public.probe_oferta_tronsoane') IS NOT NULL OR to_regclass('public.probe_oferta_tronsoane_id_seq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'probe_oferta_tronsoane_calc_guard') THEN
    RAISE EXCEPTION '20270118a revenire post: au ramas obiecte';
  END IF;
  -- politicile pe probe_oferte / probe_calcule = cele din 20261004b / 20261114a
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume)) INTO v_rau
    FROM (VALUES
      -- >>> POLITICI 20261114a
      ('probe_calcule.probe_calc_teren_citire', 'r|permisiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))))))|-'),
      ('probe_calcule.probe_calc_teren_delete', 'd|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|-'),
      ('probe_calcule.probe_calc_teren_filtru', 'r|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (((beneficiar_tip IS NULL) AND (status = ''planificata''::text)) OR (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_insert', 'a|restrictiva|{authenticated}|-|((auth.uid() IS NOT NULL) AND (probe_teren_drept(true) OR ((beneficiar_tip IS NULL) AND (status = ''planificata''::text) AND fn_are_acces_ofertare())))'),
      ('probe_calcule.probe_calc_teren_update', 'w|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))'),
      ('probe_oferte.probe_oferte_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)')
      -- <<< POLITICI 20261114a
    ) a(nume, def)
    FULL JOIN (SELECT c.relname || '.' || p.polname AS nume,
                      p.polcmd::text || '|' || CASE WHEN p.polpermissive THEN 'permisiva' ELSE 'restrictiva' END || '|'
                      || (SELECT array_agg(pg_get_userbyid(x) ORDER BY pg_get_userbyid(x))::text FROM unnest(p.polroles) x) || '|'
                      || regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]]+', ' ', 'g') AS def
                 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                WHERE p.polrelid IN ('public.probe_oferte'::regclass, 'public.probe_calcule'::regclass)
                  AND (c.relname = 'probe_oferte' OR p.polname LIKE 'probe\_calc\_teren\_%')) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a revenire post: politicile probe_oferte / probe_calcule: %', v_rau; END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270118a_probe_oferta_tronsoane_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270118a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270118a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
