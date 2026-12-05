-- Revenire 20270204b_ctc_implicite_profil_carte. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270204b: implicitele configurației pe profil (ctc_config_implicite, cu seed-ul Transgaz v1), jurnalul cheilor de intenție
--   (ctc_carte_intentii), cele 5 funcții noi (fn_ctc_carte_creare_drept, fn_ctc_implicite_refuz, fn_ctc_carte_intentie_garda, fn_ctc_carte_intentie,
--   fn_ctc_carte_creeaza) și trigger-ele lor. Nu atinge ctc_carti, configurațiile / regulile cărților create prin RPC (rămân: sunt date S0a / S4a ale cărții),
--   S0a, S4a sau alte module.
-- Refuz pe date (L14), nimic schimbat: orice cheie de intenție scrisă (ctc_carte_intentii) — istoricul creărilor prin RPC; scoaterea lui e o decizie separată.
-- Starea EXACTĂ a migrării e verificată sub lock: inventarul fn_ctc_ (116 + cele 5 noi), detaliul celor 5 funcții = cel livrat (blocul DETALII, generat de
--   proba PGlite), tabelele noi (RLS, drepturi, politici, trigger-e), că nimic din afara 20270204b nu depinde de ele (FK, vederi, catalog, apeluri textuale);
--   altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — revenirea scoate doar obiectele ctc_config_implicite / ctc_carte_intentii / fn_ctc_carte_* / fn_ctc_implicite_refuz; nimic izo_* /
--   executie_* / storage.
-- ORDINEA: întâi UI-ul (PR-ul de ecran revenit: CtcCarti.jsx pe inserarea directă), apoi această revenire.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270204b_ctc_implicite_profil_carte_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270204130001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 2 tabele noi, apoi SHARE ROW EXCLUSIVE NOWAIT pe ținta FK-ului (ctc_profil_versiuni), ÎNAINTEA verificărilor
--   de date; ocupat = 55P03 imediat, nimic schimbat. Probe: scripts/pglite/test_ctc_implicite_profil_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204b_ctc_implicite_profil_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270204b revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270204b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270204b revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270204b revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270204b revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])') IS NULL
     OR to_regclass('public.ctc_config_implicite') IS NULL OR to_regclass('public.ctc_carte_intentii') IS NULL THEN
    RAISE EXCEPTION '20270204b revenire: migrarea 20270204b nu e aplicata (lipsesc fn_ctc_carte_creeaza / ctc_config_implicite / ctc_carte_intentii); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_carte_intentii, public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_necunoscute text; v_n bigint; v_col text; v_cst text; v_idx text;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'];
  v_noi constant text[] := ARRAY['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
  v_tabele constant text[] := ARRAY['ctc_config_implicite', 'ctc_carte_intentii'];
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- doar funcții fn_ctc_ din lista celor 116 + cele 5 noi (o migrare de după aceasta, aplicată = refuz: se revine întâi ea)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine || v_noi);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270204b revenire: functii fn_ctc_ necunoscute (in afara celor 116 + 5; o migrare ulterioara se revine intai): %; nimic schimbat', v_necunoscute;
  END IF;
  -- numărul funcțiilor fn_ctc_ de acum (postcondiția cere exact acest număr minus cele 5 scoase)
  PERFORM set_config('gazpet.impl_rev_nfn', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  -- refuz pe date: cheile de intenție scrise = istoricul creărilor prin RPC
  SELECT count(*) INTO v_n FROM public.ctc_carte_intentii;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270204b revenire: jurnalul cheilor are % randuri (carti create prin RPC); scoaterea lui e o decizie separata; nimic schimbat', v_n;
  END IF;
  -- refuz pe date: implicitele = EXACT seed-ul livrat (un rând, transgaz v1, numerotarea S0-1 / S0-2, 10 × necunoscut, {conducta}, sursa); orice alt rând
  -- sau altă valoare = versiuni noi ale implicitelor dintr-o migrare ulterioară (evoluția prevăzută de decizia owner-ului): se revine întâi aceea
  -- (Jakarinos r1 P1-3). Sub lock-ul ACCESS EXCLUSIVE de mai sus.
  SELECT count(*) INTO v_n FROM public.ctc_config_implicite;
  IF v_n <> 1
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1
            AND i.numerotare = '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
            AND i.volume = ARRAY['conducta']::text[]
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala,
                                                   i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 10
            AND i.sursa = 'Decizia owner-ului din 04.12.2026: numerotarea S0-1 / S0-2 (SPEC_CARTE_TEHNICA_TRONSOANE v1.3 D2) si volumul Conducta; celelalte setari nedecise (necunoscut) pana la raspunsul owner-ului') <> 1 THEN
    RAISE EXCEPTION '20270204b revenire: implicitele nu sunt exact seed-ul livrat (% randuri; versiuni noi dintr-o migrare ulterioara se revin intai); nimic schimbat', v_n;
  END IF;
  -- structura EXACTĂ a tabelelor 20270204b (coloanele: tip / NOT NULL / default, în ordine; constrângerile: nume + fel; indexurile: nume): o migrare
  -- ulterioară care le-a schimbat (ex. o coloană nouă cu date puse prin DEFAULT) = refuz — DROP TABLE ar șterge și ce nu e al acestei migrări
  -- (Jakarinos r2 P1-2); se revine întâi aceea. Constantele = structura livrată, generate de proba PGlite (fără deparsarea CHECK-urilor: stabile între versiuni).
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270204b (generate de scripts/pglite/test_ctc_implicite_profil_local.mjs --scrie-detalii)
      ('ctc_carte_intentii', 'cheie:uuid:true:-,operatie:text:true:-,amprenta:text:true:-,rezultat:jsonb:false:-,creat_de:uuid:true:-,creat_la:timestamp with time zone:true:now()', 'ctc_carte_intentii_amprenta_ck:c,ctc_carte_intentii_amprenta_not_null:n,ctc_carte_intentii_cheie_not_null:n,ctc_carte_intentii_creat_de_not_null:n,ctc_carte_intentii_creat_la_not_null:n,ctc_carte_intentii_operatie_ck:c,ctc_carte_intentii_operatie_not_null:n,ctc_carte_intentii_pkey:p,ctc_carte_intentii_rezultat_ck:c', 'ctc_carte_intentii_pkey'),
      ('ctc_config_implicite', 'profil_versiune_id:bigint:true:-,numerotare:jsonb:true:-,plansa_pvla:text:true:-,forma_tabel_sudura:text:true:-,locul_probelor:text:true:-,cuplari_dupa_proba_finala:text:true:-,inchidere_dupa_proba_finala:text:true:-,locul_etalonarilor:text:true:-,isc_pe_fd:text:true:-,informare_autoritati:text:true:-,pachet_proba:text:true:-,pachet_lansare:text:true:-,volume:text[]:true:-,sursa:text:true:-', 'ctc_config_implicite_cuplari_ck:c,ctc_config_implicite_cuplari_dupa_proba_finala_not_null:n,ctc_config_implicite_etalonari_ck:c,ctc_config_implicite_forma_ck:c,ctc_config_implicite_forma_tabel_sudura_not_null:n,ctc_config_implicite_inchidere_ck:c,ctc_config_implicite_inchidere_dupa_proba_finala_not_null:n,ctc_config_implicite_informare_autoritati_not_null:n,ctc_config_implicite_informare_ck:c,ctc_config_implicite_isc_ck:c,ctc_config_implicite_isc_pe_fd_not_null:n,ctc_config_implicite_locul_etalonarilor_not_null:n,ctc_config_implicite_locul_probelor_not_null:n,ctc_config_implicite_numerotare_ck:c,ctc_config_implicite_numerotare_not_null:n,ctc_config_implicite_pachet_lansare_ck:c,ctc_config_implicite_pachet_lansare_not_null:n,ctc_config_implicite_pachet_proba_ck:c,ctc_config_implicite_pachet_proba_not_null:n,ctc_config_implicite_pkey:p,ctc_config_implicite_plansa_ck:c,ctc_config_implicite_plansa_pvla_not_null:n,ctc_config_implicite_probe_ck:c,ctc_config_implicite_profil_versiune_id_fkey:f,ctc_config_implicite_profil_versiune_id_not_null:n,ctc_config_implicite_sursa_ck:c,ctc_config_implicite_sursa_not_null:n,ctc_config_implicite_volume_ck:c,ctc_config_implicite_volume_not_null:n', 'ctc_config_implicite_pkey')
      -- <<< STRUCTURA 20270204b
    ) v(t, coloane, constrangeri, indexuri) LOOP
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t);
    SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri THEN
      RAISE EXCEPTION '20270204b revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- detaliul livrat al celor 5 funcții noi, câmp cu câmp; o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270204b (generate de scripts/pglite/test_ctc_implicite_profil_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_carte_creare_drept()', 'fn_ctc_carte_creare_drept', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'da8ca3293cbedc6bddf16376efff0221')),
      ('fn_ctc_carte_creeaza(uuid,bigint,bigint,bigint,bigint,text,text,text,date,text,text,text[])', 'fn_ctc_carte_creeaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b0f089e2cce499439a064635ffb5fb68')),
      ('fn_ctc_carte_intentie(uuid,text,text)', 'fn_ctc_carte_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', '00350e88771c0fe24f8a76a1ee985b7a')),
      ('fn_ctc_carte_intentie_garda()', 'fn_ctc_carte_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'd3c23694f74aabb9c687eb21bb7f9a63')),
      ('fn_ctc_implicite_refuz()', 'fn_ctc_implicite_refuz', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'e70d75c61881b8afb75f798c64b7bbc5'))
      -- <<< DETALII 20270204b
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270204b revenire: starea nu e cea din 20270204b (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.' || r.fn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270204b revenire: starea nu e cea din 20270204b (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- tabelele noi: RLS / drepturi / o politică fiecare (expresia EXACTĂ); trigger-ele EXACT cele 5 ale migrării
  IF EXISTS (SELECT 1 FROM unnest(v_tabele) t JOIN pg_class c ON c.oid = to_regclass('public.' || t)
              WHERE NOT c.relrowsecurity OR c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'postgres'
                 OR has_table_privilege('authenticated', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
                 OR has_table_privilege('authenticated', c.oid, 'DELETE') OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('service_role', c.oid, 'SELECT')
                 OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) <> 1)
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.ctc_config_implicite'::regclass AND p.polname = 'ctc_config_implicite_select' AND p.polcmd::text = 'r'
                      AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = 'fn_ctc_drept(false)')
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.ctc_carte_intentii'::regclass AND p.polname = 'ctc_carte_intentii_select' AND p.polcmd::text = 'r'
                      AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                      AND md5(pg_get_expr(p.polqual, p.polrelid)) = '38aef1413c58c658c3bb66a403e801af')  -- POLITICA_INTENTII_MD5
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
        IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O' THEN
    RAISE EXCEPTION '20270204b revenire: tabelele 20270204b nu sunt in starea livrata (RLS / drepturi / politici / trigger-e); nimic schimbat';
  END IF;
  -- nimic din afara 20270204b nu depinde de tabelele noi (FK, vederi) sau de funcțiile noi (catalog + apeluri textuale, fără deosebire de majuscule)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
                 AND d.refobjid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi))
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT po.oid FROM pg_policy po WHERE po.polrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi))))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname = ANY (v_noi))
                   AND p.prosrc ~* '[[:<:]](ctc_config_implicite|ctc_carte_intentii|fn_ctc_carte_creare_drept|fn_ctc_implicite_refuz|fn_ctc_carte_intentie_garda|fn_ctc_carte_intentie|fn_ctc_carte_creeaza)[[:>:]]') THEN
    RAISE EXCEPTION '20270204b revenire: alte obiecte depind de tabelele / functiile 20270204b; nimic schimbat';
  END IF;
  -- datele existente (postcondiția: neatinse) și politicile ctc_carti
  PERFORM set_config('gazpet.impl_rev_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
                                              || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
                                              || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g), true);
  PERFORM set_config('gazpet.impl_rev_politici', (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass), true);
END $stare$;

-- ordinea: RPC-ul și unealta cheii (citesc tabelele noi), tabelele (cu trigger-ele și politicile lor), apoi funcțiile trigger-elor și dreptul
DROP FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]);
DROP FUNCTION public.fn_ctc_carte_intentie(uuid, text, text);
DROP TABLE public.ctc_carte_intentii;
DROP TABLE public.ctc_config_implicite;
DROP FUNCTION public.fn_ctc_carte_intentie_garda();
DROP FUNCTION public.fn_ctc_implicite_refuz();
DROP FUNCTION public.fn_ctc_carte_creare_drept();

DO $post$
DECLARE v_n integer;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'ctc\_config\_implicite%' OR c.relname LIKE 'ctc\_carte\_intentii%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND p.proname IN ('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_config\_implicite%' OR tg.tgname LIKE 'trg\_ctc\_carte\_intentii%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'ctc\_config\_implicite%' OR t.typname LIKE 'ctc\_carte\_intentii%')) THEN
    RAISE EXCEPTION '20270204b revenire: postconditie: obiecte 20270204b ramase';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%';
  IF v_n <> current_setting('gazpet.impl_rev_nfn')::integer - 5
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)) THEN
    RAISE EXCEPTION '20270204b revenire: postconditie: % functii fn_ctc_ (asteptat % = cele de dinainte fara cele 5; toate din lista celor 116 de dupa 20270201a)', v_n, current_setting('gazpet.impl_rev_nfn')::integer - 5;
  END IF;
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
     IS DISTINCT FROM current_setting('gazpet.impl_rev_date')
     OR (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass) IS DISTINCT FROM current_setting('gazpet.impl_rev_politici')
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat' THEN
    RAISE EXCEPTION '20270204b revenire: postconditie: datele / politicile / trigger-ele ctc_carti s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204b_ctc_implicite_profil_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270204b revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270204b revenire: starea de dinainte repusa (% functii fn_ctc_, fara tabelele / functiile 20270204b) la % ms de la BEGIN', v_n, round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
