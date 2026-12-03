-- Revenire 20270201a_ctc_citire_proiect_carte. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune EXACT starea de dinainte: politicile de citire ale celor 9 tabele (expresiile 20270122a / 20270123a), vederea v_ctc_carte_schelet (20270122a
--   VERBATIM), corpurile garda surselor (20270123a), fn_ctc_subtraversare_salveaza / _anuleaza (20270130a / 20270129a) și fn_ctc_pccvi_coloane_salveaza
--   (20270131a) VERBATIM (CREATE OR REPLACE: aceeași semnătură, același proprietar, aceleași drepturi și comentarii); scoate trigger-ul de constrângere
--   trg_ctc_doc_sursa_garda_final_ins / _upd / _del și funcțiile fn_ctc_doc_sursa_garda_final / fn_ctc_carte_citire. ATENȚIE: revenirea redă citirea
--   cărților altor proiecte conturilor restrânse și scoate verificarea surselor de la sfârșitul instrucțiunii (se cere explicit). Nu atinge date.
-- Cheile S4a scrise după migrare (rezultat cu „rand”) rămân în jurnal; corpul 20270131a le citește doar rand_id + versiune (compatibil).
-- Starea EXACTĂ a migrării e verificată sub lock: inventarul fn_ctc_ (114 + cele 2 noi), detaliul celor 6 funcții = cel livrat, politicile / trigger-ele /
--   vederea livrate, nimic altceva nu depinde de cele 2 funcții noi; altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — doar politici / trigger pe tabele ctc_*, corpuri fn_ctc_*, vederea CTC; nimic izo_* / executie_* / storage.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270201a_ctc_citire_proiect_carte_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270201120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: aceleași ca la migrare (ACCESS EXCLUSIVE NOWAIT pe cele 9 tabele + vederea), ÎNAINTEA verificărilor de stare; ocupat = 55P03, nimic schimbat.
--   Probe: scripts/pglite/test_ctc_citire_proiect_local.mjs. Fișierul e GENERAT: scripts/pglite/genereaza_20270201a.cjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270201a_ctc_citire_proiect_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270201a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270201a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270201a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270201a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270201a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.fn_ctc_carte_citire(bigint)') IS NULL OR to_regprocedure('public.fn_ctc_doc_sursa_garda_final()') IS NULL THEN
    RAISE EXCEPTION '20270201a revenire: migrarea 20270201a nu e aplicata (lipsesc fn_ctc_carte_citire / fn_ctc_doc_sursa_garda_final); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_documente_carte, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari, public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.v_ctc_carte_schelet IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_necunoscute text;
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
  -- doar funcții fn_ctc_ din lista celor 116 (o migrare de după aceasta, aplicată = refuz: se revine întâi ea)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270201a revenire: functii fn_ctc_ necunoscute (in afara celor 116; o migrare ulterioara se revine intai): %; nimic schimbat', v_necunoscute;
  END IF;
  PERFORM set_config('gazpet.citacc_rev_nfn', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  -- cele 6 funcții au detaliul LIVRAT de 20270201a
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270201a (aceleași ca în $post$-ul migrării; generate de scripts/pglite/genereaza_20270201a.cjs)
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'd26c7f0b7ce5396b41c20e60e51feb94')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd576d79e1e1e2a4238d1b3f88a7f68b7')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '347ca3a95ba9737ef44bbdbd3f59de35')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c3a9842f64f3df36f92c7cc02230348b')),
      ('fn_ctc_carte_citire(bigint)', 'fn_ctc_carte_citire', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4827d750a7732ec642c96f2739199c78')),
      ('fn_ctc_doc_sursa_garda_final()', 'fn_ctc_doc_sursa_garda_final', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '2372591558d91c623a300484cd276c38'))
      -- <<< DETALII 20270201a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270201a revenire: starea nu e cea din 20270201a (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270201a revenire: starea nu e cea din 20270201a (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- politicile, trigger-ele, vederea = cele livrate
  IF (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari',
             'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte'))
     IS DISTINCT FROM 'c37e558dcc0a7b962d2329b1261e4606'  -- POLITICI_MD5_NOI
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text
                           || ':' || coalesce(tg.tgoldtable::text, '-') || ':' || coalesce(tg.tgnewtable::text, '-') || ':' || tg.tgnargs || ':' || (tg.tgqual IS NULL)::text,
                           ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal)
        IS DISTINCT FROM 'ctc_documente_carte_updated_at:set_updated_at():19:O:false:-:-:0:true,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:-:-:0:true,trg_ctc_doc_sursa_garda_final_del:fn_ctc_doc_sursa_garda_final():8:O:false:vechi:-:0:true,trg_ctc_doc_sursa_garda_final_ins:fn_ctc_doc_sursa_garda_final():4:O:false:-:noi:0:true,trg_ctc_doc_sursa_garda_final_upd:fn_ctc_doc_sursa_garda_final():16:O:false:vechi:noi:0:true'
     OR (SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass))) IS DISTINCT FROM '0925f19ebfc0d93272ad378789472dae' THEN  -- VIEW_MD5_NOU
    RAISE EXCEPTION '20270201a revenire: politicile / trigger-ele / vederea nu sunt cele din 20270201a; nimic schimbat';
  END IF;
  -- nimic în afara politicilor / vederii / trigger-ului livrate nu depinde de cele 2 funcții noi (catalog + apeluri textuale)
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
               AND d.refobjid IN (to_regprocedure('public.fn_ctc_carte_citire(bigint)'), to_regprocedure('public.fn_ctc_doc_sursa_garda_final()'))
               AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT po.oid FROM pg_policy po WHERE po.polrelid IN (
                          'public.ctc_carte_configuratii'::regclass, 'public.ctc_carte_unitati'::regclass, 'public.ctc_pccvi_randuri'::regclass,
                          'public.ctc_pccvi_confirmari'::regclass, 'public.ctc_registru_serii'::regclass, 'public.ctc_registru_documente'::regclass,
                          'public.ctc_registru_semnaturi'::regclass, 'public.ctc_registru_intentii'::regclass, 'public.ctc_documente_carte'::regclass)))
               AND NOT (d.classid = 'pg_rewrite'::regclass AND d.objid IN (SELECT rw.oid FROM pg_rewrite rw WHERE rw.ev_class = 'public.v_ctc_carte_schelet'::regclass))
               AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND tg.tgname IN ('trg_ctc_doc_sursa_garda_final_ins', 'trg_ctc_doc_sursa_garda_final_upd', 'trg_ctc_doc_sursa_garda_final_del'))))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname IN ('fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'))
                   AND p.prosrc ~* '[[:<:]](fn_ctc_carte_citire|fn_ctc_doc_sursa_garda_final)[[:>:]]') THEN
    RAISE EXCEPTION '20270201a revenire: alte obiecte depind de fn_ctc_carte_citire / fn_ctc_doc_sursa_garda_final; nimic schimbat';
  END IF;
END $stare$;

-- ─── Trigger-ul de constrângere, politicile și vederea (nu mai cheamă funcțiile noi), apoi funcțiile noi ─────────────────────────────────────
DROP TRIGGER trg_ctc_doc_sursa_garda_final_ins ON public.ctc_documente_carte;
DROP TRIGGER trg_ctc_doc_sursa_garda_final_upd ON public.ctc_documente_carte;
DROP TRIGGER trg_ctc_doc_sursa_garda_final_del ON public.ctc_documente_carte;
ALTER POLICY ctc_carte_configuratii_select ON public.ctc_carte_configuratii USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_pccvi_randuri_select ON public.ctc_pccvi_randuri USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_pccvi_confirmari_select ON public.ctc_pccvi_confirmari USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_registru_serii_select ON public.ctc_registru_serii USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_registru_documente_select ON public.ctc_registru_documente USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_registru_semnaturi_select ON public.ctc_registru_semnaturi USING (public.fn_ctc_carte_drept(carte_id, false));
ALTER POLICY ctc_registru_intentii_select ON public.ctc_registru_intentii USING (creat_de = auth.uid() AND public.fn_ctc_drept(false));
ALTER POLICY ctc_documente_carte_surse_noi_r ON public.ctc_documente_carte USING (sursa IN ('upload', 'arhiva_comenzi') OR public.fn_ctc_carte_drept(carte_id, false));
CREATE OR REPLACE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS
SELECT c.id AS carte_id,
       k.id AS configuratie_id, k.versiune AS configuratie_versiune, k.creat_la AS configuratie_la,
       pv.id AS profil_versiune_id, pv.versiune AS profil_versiune, p.cod AS profil_cod, p.denumire AS profil_denumire,
       k.volume,
       (CASE WHEN k.id IS NULL THEN NULL ELSE
          (SELECT count(*)::integer FROM unnest(ARRAY[k.plansa_pvla, k.forma_tabel_sudura, k.locul_probelor, k.cuplari_dupa_proba_finala, k.inchidere_dupa_proba_finala,
                                                     k.locul_etalonarilor, k.isc_pe_fd, k.informare_autoritati, k.pachet_proba, k.pachet_lansare]) s WHERE s = 'necunoscut')
          + (SELECT count(*)::integer FROM jsonb_each_text(k.numerotare) n WHERE n.value = 'necunoscut') END) AS setari_necunoscute,
       (SELECT count(*)::integer FROM public.ctc_carte_unitati u WHERE u.carte_id = c.id AND u.stare = 'activa') AS unitati_active,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) AS pccvi_randuri,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id AND r.stare = 'extras') AS pccvi_extrase,
       (CASE WHEN NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) THEN 'lipsa'
             WHEN kc.carte_id IS NULL THEN 'neconfirmat'
             WHEN kc.amprenta IS DISTINCT FROM public.fn_ctc_pccvi_amprenta(c.id) THEN 'schimbat'
             ELSE 'confirmat' END) AS pccvi_stare,
       kc.confirmat_la AS pccvi_confirmat_la
  FROM public.ctc_carti c
  LEFT JOIN public.ctc_carte_configuratii k ON k.carte_id = c.id AND k.stare = 'activa'
  LEFT JOIN public.ctc_profil_versiuni pv ON pv.id = k.profil_versiune_id
  LEFT JOIN public.ctc_profiluri p ON p.id = pv.profil_id
  LEFT JOIN public.ctc_pccvi_confirmari kc ON kc.carte_id = c.id
 -- doar pentru conturile cu dreptul scheletului: un cont doar cu steagul vechi can_access_ctc vede cartea, dar RLS i-ar ascunde configurația și
 -- PCCVI-ul, iar rândul ar minți („fără configurație”, „PCCVI lipsă”) — Jakarinos r1 (a). Fără drept = niciun rând (ecranul spune „fără drept”).
 WHERE public.fn_ctc_drept(false);
DROP FUNCTION public.fn_ctc_doc_sursa_garda_final();
DROP FUNCTION public.fn_ctc_carte_citire(bigint);

-- ─── Corpurile aplicate (20270123a / 20270130a / 20270129a / 20270131a), VERBATIM ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_b record; v_p record; v_r record; v_vechi_nou boolean; v_nou boolean;
BEGIN
  v_vechi_nou := TG_OP IN ('UPDATE', 'DELETE') AND OLD.sursa NOT IN ('upload', 'arhiva_comenzi');
  v_nou := TG_OP IN ('INSERT', 'UPDATE') AND NEW.sursa NOT IN ('upload', 'arhiva_comenzi');
  IF NOT v_vechi_nou AND NOT v_nou THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL OR (v_vechi_nou AND NOT public.fn_ctc_carte_drept(OLD.carte_id, true))
     OR (TG_OP <> 'DELETE' AND NOT public.fn_ctc_carte_drept(NEW.carte_id, true)) THEN
    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NOT v_nou THEN
    NEW.referinta_id := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND v_vechi_nou AND NEW.sursa = OLD.sursa AND NEW.carte_id = OLD.carte_id AND NEW.referinta_id IS NOT DISTINCT FROM OLD.referinta_id
     AND NEW.fisier_bucket = OLD.fisier_bucket AND NEW.fisier_path IS NOT DISTINCT FROM OLD.fisier_path AND NEW.fisier_nume IS NOT DISTINCT FROM OLD.fisier_nume
     AND NEW.fisier_size_bytes IS NOT DISTINCT FROM OLD.fisier_size_bytes AND NEW.cfd_id IS NOT DISTINCT FROM OLD.cfd_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = NEW.carte_id) THEN
    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere configurația cărții (proiectul cărții se îngheață odată cu ea)' USING ERRCODE = '23514';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
  IF NEW.sursa = 'buletin_ndt' THEN
    SELECT b.proiect_id, b.fisier_path, b.fisier_nume, b.stare INTO v_b FROM public.sud_buletine b WHERE b.id = NEW.referinta_id FOR SHARE;
    -- dreptul pe buletine (S2b) ȘI citirea fișierului: politicile izo-ndt cer fn_sud_drept(proiect, 'citire'), pe care scrierea nu o implică
    IF v_b.proiect_id IS NULL OR v_proiect IS NULL OR v_b.proiect_id <> v_proiect OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)
       OR NOT public.fn_sud_drept(v_b.proiect_id, 'citire') THEN
      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';
    END IF;
    IF v_b.stare <> 'confirmat' THEN RAISE EXCEPTION 'ctc: doar un buletin NDT confirmat intră în carte (acesta e %)', v_b.stare USING ERRCODE = '23514'; END IF;
    NEW.fisier_bucket := 'izo-ndt'; NEW.fisier_path := v_b.fisier_path; NEW.fisier_nume := v_b.fisier_nume;
  ELSIF NEW.sursa = 'probe' THEN
    SELECT p.proiect_id, p.fisier_path, p.fisier_nume INTO v_p FROM public.executie_probe_presiune p WHERE p.id = NEW.referinta_id FOR SHARE;
    IF v_p.proiect_id IS NULL OR v_proiect IS NULL OR v_p.proiect_id <> v_proiect OR NOT public.fn_executie_proiect_permis(v_p.proiect_id, false) THEN
      RAISE EXCEPTION 'ctc: proba de presiune nu există, nu e a proiectului cărții sau nu ai dreptul pe ea' USING ERRCODE = '42501';
    END IF;
    IF v_p.fisier_path IS NULL THEN RAISE EXCEPTION 'ctc: proba de presiune nu are fișier' USING ERRCODE = '23514'; END IF;
    NEW.fisier_bucket := 'executie-contracte'; NEW.fisier_path := v_p.fisier_path; NEW.fisier_nume := v_p.fisier_nume;
  ELSIF NEW.sursa = 'registru' THEN
    SELECT d.carte_id, d.stare, d.sursa_fisier, d.tip_document, d.numar, d.numar_tiparit, d.versiune INTO v_r
      FROM public.ctc_registru_documente d WHERE d.id = NEW.referinta_id FOR SHARE;
    IF v_r.carte_id IS NULL OR v_r.carte_id <> NEW.carte_id THEN
      RAISE EXCEPTION 'ctc: documentul din registru nu există sau nu e al cărții' USING ERRCODE = '42501';
    END IF;
    IF v_r.stare NOT IN ('semnat', 'in_carte') OR v_r.sursa_fisier IS NULL THEN
      RAISE EXCEPTION 'ctc: doar un document semnat (cu scan) din registru intră în carte (acesta e %)', v_r.stare USING ERRCODE = '23514';
    END IF;
    NEW.fisier_bucket := 'ctc-documente'; NEW.fisier_path := v_r.sursa_fisier;
    NEW.fisier_nume := v_r.tip_document || ' nr. ' || coalesce(v_r.numar::text, v_r.numar_tiparit, 'fără număr') || ' v' || v_r.versiune || '.pdf';
  ELSE
    RAISE EXCEPTION 'ctc: sursă necunoscută' USING ERRCODE = '22023';
  END IF;
  NEW.fisier_size_bytes := NULL; NEW.cfd_id := NULL;
  RETURN NEW;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_salveaza(p_cheie uuid, p_carte bigint, p_subtraversare bigint, p_versiune integer, p_cod text, p_denumire text,
  p_unitate bigint, p_tronson bigint, p_km_start_m integer, p_km_end_m integer, p_lungime_teava_m numeric, p_tip text, p_lungime_tub_m numeric,
  p_metoda text, p_planse jsonb, p_executie text, p_data_executie date, p_observatii text, p_motiv text)
RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_s public.ctc_subtraversari%ROWTYPE; v_o jsonb := public.fn_ctc_subtraversari_optiuni();
  v_cod text := upper(regexp_replace(coalesce(p_cod, ''), '[[:space:]]+', '', 'g')); v_categorie text;
  -- textele fără alb (spațiu / tab / rând nou) la capete; doar alb = gol (review r1 P2-1)
  v_den text := regexp_replace(coalesce(p_denumire, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_obs text := nullif(regexp_replace(coalesce(p_observatii, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''); v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_teava numeric; v_tub numeric; v_planse jsonb;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF v_proiect IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_proiect IS NULL THEN
    RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514';
  END IF;
  IF v_cod !~ (v_o ->> 'cod_re') THEN
    RAISE EXCEPTION 'ctc: codul subtraversării = TA / TD / THC / TCF + numărul (1…999, fără zerouri în față, fără literă la final), ex. TA4, TD14, TCF2, THC' USING ERRCODE = '22023';
  END IF;
  v_categorie := substring(v_cod FROM '^(THC|TCF|TA|TD)');
  IF v_den = '' OR length(v_den) > 200 OR length(v_obs) > 500 THEN
    RAISE EXCEPTION 'ctc: denumirea e obligatorie (max. 200); observațiile max. 500' USING ERRCODE = '22023';
  END IF;
  -- planșele: un tablou (NULL = nicio planșă); numărul unei planșe fără alb la capete (doar dacă e text: alt tip rămâne și e refuzat de formă)
  IF p_planse IS NOT NULL AND jsonb_typeof(p_planse) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'ctc: planșele se dau ca listă [{numar, fel}] (lista goală = necunoscute)' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e.x) = 'object' AND jsonb_typeof(e.x -> 'numar') = 'string'
                                 THEN jsonb_set(e.x, '{numar}', to_jsonb(regexp_replace(e.x ->> 'numar', '^[[:space:]]+|[[:space:]]+$', '', 'g')))
                                 ELSE e.x END ORDER BY e.i), '[]'::jsonb)
    INTO v_planse FROM jsonb_array_elements(coalesce(p_planse, '[]'::jsonb)) WITH ORDINALITY e(x, i);
  IF NOT public.fn_ctc_subtraversari_planse_valide(v_planse) THEN
    RAISE EXCEPTION 'ctc: planșele = cel mult % pe subtraversare, fiecare cu numărul (1…% caractere) și felul (detaliu de execuție / plan de situație / altul / necunoscut), fără numere repetate',
      v_o ->> 'planse_max', v_o ->> 'plansa_max_caractere' USING ERRCODE = '22023';
  END IF;
  IF (p_km_start_m IS NULL) <> (p_km_end_m IS NULL) OR p_km_start_m < 0 OR p_km_end_m < p_km_start_m THEN
    RAISE EXCEPTION 'ctc: km de la–la: ambele sau niciunul (necunoscut), pozitive, de la ≤ până la' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_teava_m <= 0 OR p_lungime_teava_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_teava_m <> round(p_lungime_teava_m, 2)
     OR p_lungime_tub_m <= 0 OR p_lungime_tub_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_tub_m <> round(p_lungime_tub_m, 2) THEN
    RAISE EXCEPTION 'ctc: lungimile sunt pozitive, cel mult 100000 m, cu cel mult 2 zecimale (lipsa = necunoscut)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică (32.5 = 32.50): aceeași cerere scrisă altfel are aceeași amprentă a cheii de intenție (rotunjirea e exactă după verificarea de mai sus)
  v_teava := round(p_lungime_teava_m, 2); v_tub := round(p_lungime_tub_m, 2);
  IF p_tip IS NULL OR NOT (v_o -> 'tipuri' ? p_tip) OR p_metoda IS NULL OR NOT (v_o -> 'metode' ? p_metoda)
     OR p_executie IS NULL OR NOT (v_o -> 'executie' ? p_executie) THEN
    RAISE EXCEPTION 'ctc: tipul / metoda / starea execuției sunt din liste (necunoscut se alege explicit)' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_tub_m IS NOT NULL AND NOT (v_o -> 'tipuri_cu_tub' ? p_tip) THEN
    RAISE EXCEPTION 'ctc: lungimea tubului de protecție se dă doar la tipul tub_protectie (la lest / fir curent nu se aplică)' USING ERRCODE = '22023';
  END IF;
  IF p_data_executie IS NOT NULL AND (p_executie <> 'executat' OR p_data_executie > (now() AT TIME ZONE 'Europe/Bucharest')::date OR p_data_executie < DATE '2000-01-01') THEN
    RAISE EXCEPTION 'ctc: data execuției se dă doar la „executat”, nu în viitor și nu înainte de 2000 (lipsa = necunoscută)' USING ERRCODE = '22023';
  END IF;
  IF (p_subtraversare IS NULL) <> (p_versiune IS NULL) OR (p_subtraversare IS NULL) <> (v_motiv IS NULL) OR length(v_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: crearea nu are motiv; o modificare cere subtraversarea și versiunea citite și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'salveaza', md5(jsonb_build_array(p_carte, p_subtraversare, p_versiune, v_cod, v_den, p_unitate, p_tronson,
             p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, v_planse, p_executie, p_data_executie, v_obs, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  -- review r1 P1-1 (20270129a): după lock-ul cărții (FOR KEY SHARE) și după configurația activă (care îngheață proiectul, S0a), proiectul se RECITEȘTE și
  -- dreptul se REVERIFICĂ pe proiectul efectiv; refuzul anulează și cheia de intenție (aceeași tranzacție).
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte); subtraversările se adaugă după configurare' USING ERRCODE = '23514';
  END IF;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte FOR SHARE;
  END IF;
  IF p_subtraversare IS NOT NULL THEN
    SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare AND x.carte_id = p_carte FOR UPDATE;
    IF v_s.id IS NULL THEN RAISE EXCEPTION 'ctc: subtraversarea nu există în această carte' USING ERRCODE = '23514'; END IF;
    IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e anulată; nu se mai modifică' USING ERRCODE = '23514'; END IF;
    IF v_s.versiune IS DISTINCT FROM p_versiune THEN
      RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
    END IF;
  END IF;
  -- mesajele de unicitate pentru ecran (indexurile unice rămân garanția, L16)
  IF EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.carte_id = p_carte AND x.cod = v_cod AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: codul % e deja folosit de o subtraversare activă a cărții', v_cod USING ERRCODE = '23505';
  END IF;
  IF p_unitate IS NOT NULL AND EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.unitate_id = p_unitate AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: unitatea aleasă e deja legată de altă subtraversare activă' USING ERRCODE = '23505';
  END IF;
  IF p_subtraversare IS NULL THEN
    INSERT INTO public.ctc_subtraversari (carte_id, proiect_id, categorie, cod, denumire, unitate_id, tronson_id, km_start_m, km_end_m, lungime_teava_m, tip,
                                          lungime_tub_m, metoda, planse, executie, data_executie, observatii, creat_de, actualizat_de)
    VALUES (p_carte, v_proiect, v_categorie, v_cod, v_den, p_unitate, p_tronson, p_km_start_m, p_km_end_m, v_teava, p_tip,
            v_tub, p_metoda, v_planse, p_executie, p_data_executie, v_obs, auth.uid(), auth.uid())
    RETURNING * INTO v_s;
  ELSE
    UPDATE public.ctc_subtraversari x SET categorie = v_categorie, cod = v_cod, denumire = v_den, unitate_id = p_unitate, tronson_id = p_tronson,
           km_start_m = p_km_start_m, km_end_m = p_km_end_m, lungime_teava_m = v_teava, tip = p_tip, lungime_tub_m = v_tub,
           metoda = p_metoda, planse = v_planse, executie = p_executie, data_executie = p_data_executie, observatii = v_obs,
           versiune = x.versiune + 1, motiv_modificare = v_motiv
     WHERE x.id = v_s.id RETURNING * INTO v_s;
  END IF;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_s public.ctc_subtraversari%ROWTYPE; v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
BEGIN
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare;
  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) OR NOT public.fn_executie_proiect_permis(v_s.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_motiv IS NULL OR length(v_motiv) > 500 OR p_versiune IS NULL THEN
    RAISE EXCEPTION 'ctc: anularea cere versiunea citită și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_subtraversare, p_versiune, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_s.carte_id FOR KEY SHARE;
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare FOR UPDATE;
  IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e deja anulată' USING ERRCODE = '23514'; END IF;
  IF v_s.versiune IS DISTINCT FROM p_versiune THEN
    RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
  END IF;
  UPDATE public.ctc_subtraversari x SET stare = 'anulata', motiv_anulare = v_motiv WHERE x.id = p_subtraversare RETURNING * INTO v_s;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_coloane_salveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_coloane jsonb)
RETURNS public.ctc_pccvi_coloane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_carte bigint; v_proiect bigint; v_k public.ctc_pccvi_coloane%ROWTYPE;
  v_f text[]; v_s text[]; v_b text[];
BEGIN
  SELECT r.carte_id INTO v_carte FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF NOT public.fn_ctc_pccvi_coloane_valide(p_coloane) THEN
    RAISE EXCEPTION 'ctc: coloanele = formular / semnatari / bm_cerute (listă fără dubluri sau null = necunoscut) și sondaj_proiectant / isc_participa / granularitate (din liste)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică a listelor (ordinea din listele S4a): aceeași cerere scrisă altfel = aceeași amprentă și același rând
  v_f := CASE WHEN jsonb_typeof(p_coloane -> 'formular') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_formulare')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'formular' ? x ORDER BY i) END;
  v_s := CASE WHEN jsonb_typeof(p_coloane -> 'semnatari') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_semnatari')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'semnatari' ? x ORDER BY i) END;
  v_b := CASE WHEN jsonb_typeof(p_coloane -> 'bm_cerute') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('bm')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'bm_cerute' ? x ORDER BY i) END;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'pccvi_coloane', md5(jsonb_build_array(p_rand, p_versiune_citita, v_f, v_s, p_coloane ->> 'sondaj_proiectant',
             p_coloane ->> 'isc_participa', p_coloane ->> 'granularitate', v_b)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand; RETURN v_k;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand FOR UPDATE;
  SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand FOR UPDATE;
  IF v_k.versiune IS DISTINCT FROM p_versiune_citita THEN
    RAISE EXCEPTION 'ctc: coloanele rândului s-au schimbat între timp (acum %); reîncarcă', coalesce('v' || v_k.versiune, 'fără coloane') USING ERRCODE = '40001';
  END IF;
  IF v_k.rand_id IS NOT NULL AND v_k.formular IS NOT DISTINCT FROM v_f AND v_k.semnatari IS NOT DISTINCT FROM v_s AND v_k.bm_cerute IS NOT DISTINCT FROM v_b
     AND v_k.sondaj_proiectant = p_coloane ->> 'sondaj_proiectant' AND v_k.isc_participa = p_coloane ->> 'isc_participa' AND v_k.granularitate = p_coloane ->> 'granularitate' THEN
    RAISE EXCEPTION 'ctc: coloanele sunt identice cu cele salvate' USING ERRCODE = '23505';
  END IF;
  IF v_k.rand_id IS NULL THEN
    INSERT INTO public.ctc_pccvi_coloane (rand_id, carte_id, proiect_id, formular, semnatari, sondaj_proiectant, isc_participa, granularitate, bm_cerute, versiune, actualizat_de)
    VALUES (p_rand, v_carte, v_proiect, v_f, v_s, p_coloane ->> 'sondaj_proiectant', p_coloane ->> 'isc_participa', p_coloane ->> 'granularitate', v_b, 1, auth.uid())
    RETURNING * INTO v_k;
  ELSE
    UPDATE public.ctc_pccvi_coloane k SET formular = v_f, semnatari = v_s, sondaj_proiectant = p_coloane ->> 'sondaj_proiectant', isc_participa = p_coloane ->> 'isc_participa',
           granularitate = p_coloane ->> 'granularitate', bm_cerute = v_b, versiune = k.versiune + 1
     WHERE k.rand_id = p_rand RETURNING * INTO v_k;
  END IF;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  RETURN v_k;
END $f$;

DO $post$
DECLARE r record; v_are jsonb; v_rau text;
BEGIN
  -- cele 4 funcții = detaliul aplicat înainte, câmp cu câmp (corpul VERBATIM, același proprietar / drepturi)
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII APLICATE (= rândurile DETALII din revenirile 20270123a / 20270130a / 20270131a)
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bf50869744311117b0eb7f0d473bfb64')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd77914f3db3fd1d8d39820c6d1952660')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aae5752f979a19e518eed78befc22ca6'))
      -- <<< DETALII APLICATE
    ) v(fn, nume, livrat) LOOP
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
      FROM (SELECT jsonb_object_keys(coalesce(v_are, '{}'::jsonb)) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270201a revenire: postconditie: functia % (%)', r.nume, v_rau;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%') IS DISTINCT FROM current_setting('gazpet.citacc_rev_nfn')::integer - 2
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final')) THEN
    RAISE EXCEPTION '20270201a revenire: postconditie: functiile noi nu au fost scoase';
  END IF;
  IF (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari',
             'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte'))
     IS DISTINCT FROM '9eea162116bb9b39b7bcd9c338e105ce'  -- POLITICI_MD5_VECHI
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text
                           || ':' || coalesce(tg.tgoldtable::text, '-') || ':' || coalesce(tg.tgnewtable::text, '-') || ':' || tg.tgnargs || ':' || (tg.tgqual IS NULL)::text,
                           ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal)
        IS DISTINCT FROM 'ctc_documente_carte_updated_at:set_updated_at():19:O:false:-:-:0:true,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:-:-:0:true'
     OR (SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass))) IS DISTINCT FROM '650bc90d0438de66c2eee5e0fe66a166'  -- VIEW_MD5_VECHI
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_ctc_carte_schelet'::regclass AND c.reloptions = ARRAY['security_invoker=on']
                      AND c.relacl::text = '{postgres=arwdDxtm/postgres,authenticated=r/postgres}') THEN
    RAISE EXCEPTION '20270201a revenire: postconditie: politicile / trigger-ele / vederea nu sunt cele de dinainte';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270201a_ctc_citire_proiect_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270201a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270201a revenire: starea de dinainte repusa (politicile, vederea, 4 corpuri; trigger-ele de la sfarsitul instructiunii si cele 2 functii noi scoase)';
END $post$;
