-- Revenire 20270130b_ctc_acces_proiect_carte. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune EXACT corpurile 20270122a / 20270123a ale celor 16 funcții (VERBATIM, CREATE OR REPLACE: aceeași semnătură, același proprietar, aceleași drepturi
--   și comentarii); amprentele = blocurile DETALII din revenirile 20270122a / 20270123a (verificat de proba PGlite). ATENȚIE: revenirea scoate din nou
--   verificarea accesului pe proiect din cele 16 funcții (se cere explicit). Nu atinge date, politici, drepturi, alte funcții.
-- Starea EXACTĂ a migrării e verificată sub lock: inventarul celor 89 de funcții fn_ctc_ (cu 20270131a aplicată = refuz: S4a cere corpurile de aici și
--   se revine ÎNTÂI), detaliul celor 16 funcții = cel livrat de 20270130b; altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — doar corpuri fn_ctc_*; nimic izo_* / sud_* / executie_*.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270130b_ctc_acces_proiect_carte_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270130130001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: SHARE ROW EXCLUSIVE NOWAIT pe ctc_carti (același ca la migrare), ÎNAINTEA verificărilor de stare; ocupat = 55P03 imediat, nimic schimbat.
--   Probe: scripts/pglite/test_ctc_acces_proiect_carte_local.mjs. Fișierul e GENERAT: scripts/pglite/genereaza_20270130b.cjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130b_ctc_acces_proiect_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270130b revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270130b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270130b revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270130b revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270130b revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_carti') IS NULL OR to_regprocedure('public.fn_ctc_pccvi_confirma(bigint, text)') IS NULL THEN
    RAISE EXCEPTION '20270130b revenire: S0a nu e aplicata (ctc_carti / fn_ctc_pccvi_confirma lipsesc); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;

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
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
BEGIN
  -- doar funcții fn_ctc_ din lista celor 89 (cu S4a aplicată = refuz: se revine întâi 20270131a, care cere corpurile 20270130b)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270130b revenire: functii fn_ctc_ necunoscute (in afara celor 89; 20270131a aplicata se revine intai): %; nimic schimbat', v_necunoscute;
  END IF;
  -- cele 16 funcții au detaliul LIVRAT de 20270130b
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270130b (aceleași ca în $post$-ul migrării; generate de scripts/pglite/genereaza_20270130b.cjs)
      ('fn_ctc_config_noua(bigint,bigint,jsonb,text)', 'fn_ctc_config_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_configuratii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'dd8cdc8707d73b6e8d699b71ce8c438e')),
      ('fn_ctc_unitate_adauga(bigint,text,text,text,text,text,integer,integer,jsonb,bigint,text)', 'fn_ctc_unitate_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e29328cd7e4f24871fc3158454b5642a')),
      ('fn_ctc_unitate_retrage(bigint,text)', 'fn_ctc_unitate_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ae02ab79ce289e6cb17ca9dc83a16192')),
      ('fn_ctc_pccvi_rand_salveaza(bigint,text,text,text,boolean,text,text)', 'fn_ctc_pccvi_rand_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '21d0e0be0a59a41d1c8185e908afe50f')),
      ('fn_ctc_pccvi_confirma(bigint,text)', 'fn_ctc_pccvi_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_confirmari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '18a0230f4e73a26b19fbc73d5c78755c')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '79237e262d0fd13799683dd18d99613f')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '85be8b9838d021fc7a28b78c4f6812e2')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a4e38d9ab217b0037dbe6ee2e071e3ae')),
      ('fn_ctc_registru_anuleaza(uuid,bigint,text)', 'fn_ctc_registru_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'fc2170e5476f73fd1d5a84e068b3cb50')),
      ('fn_ctc_registru_scan(uuid,bigint,text)', 'fn_ctc_registru_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '57bbec70394a49880df68df67460f343')),
      ('fn_ctc_registru_avanseaza(uuid,bigint,text)', 'fn_ctc_registru_avanseaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2ada3a6132c46b80fb3e178eed656f01')),
      ('fn_ctc_registru_bifa(uuid,bigint,text,integer,text,date)', 'fn_ctc_registru_bifa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aec76107c4f858d004d8d68d011b11da')),
      ('fn_ctc_registru_bifa_retrage(uuid,bigint,text)', 'fn_ctc_registru_bifa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '64a177d7eef02ac5988961ae2ee87ed3')),
      ('fn_ctc_registru_serie_istorica(uuid,bigint,text,text,text)', 'fn_ctc_registru_serie_istorica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5b9f3136611707f65bcb1b2f427b8d2b')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '1f5bdd149f1447560d3ba3d58443dd93')),
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '5d946404087b3af728302b492cf71b6a'))
      -- <<< DETALII 20270130b
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270130b revenire: starea nu e cea din 20270130b (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270130b revenire: starea nu e cea din 20270130b (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
END $stare$;

-- ─── Corpurile 20270122a / 20270123a, VERBATIM ────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_config_noua(p_carte bigint, p_profil_versiune_id bigint, p_setari jsonb, p_motiv text)
RETURNS public.ctc_carte_configuratii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_activa public.ctc_carte_configuratii%ROWTYPE; v_noua public.ctc_carte_configuratii%ROWTYPE;
        v_ver integer; v_volume text[];
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul configurației lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  IF NOT public.fn_ctc_config_setari_valide(p_setari) THEN
    RAISE EXCEPTION 'ctc: setările configurației nu sunt din listele permise (fiecare setare, numerotarea pe tip de document și volumele sunt obligatorii și enumerate)' USING ERRCODE = '22023';
  END IF;
  -- L01: cartea, apoi configurațiile ei
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
                  WHERE v.id = p_profil_versiune_id AND v.stare = 'activa' AND p.activ) THEN
    RAISE EXCEPTION 'ctc: versiunea de profil nu există sau nu e activă' USING ERRCODE = '22023';
  END IF;
  v_volume := ARRAY(SELECT jsonb_array_elements_text(p_setari -> 'volume'));
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte ORDER BY k.id FOR UPDATE;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR SHARE;
  SELECT k.* INTO v_activa FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF FOUND
     AND v_activa.profil_versiune_id = p_profil_versiune_id AND v_activa.numerotare = (p_setari -> 'numerotare')
     AND v_activa.plansa_pvla = (p_setari ->> 'plansa_pvla') AND v_activa.forma_tabel_sudura = (p_setari ->> 'forma_tabel_sudura')
     AND v_activa.locul_probelor = (p_setari ->> 'locul_probelor') AND v_activa.cuplari_dupa_proba_finala = (p_setari ->> 'cuplari_dupa_proba_finala')
     AND v_activa.inchidere_dupa_proba_finala = (p_setari ->> 'inchidere_dupa_proba_finala') AND v_activa.locul_etalonarilor = (p_setari ->> 'locul_etalonarilor')
     AND v_activa.isc_pe_fd = (p_setari ->> 'isc_pe_fd') AND v_activa.informare_autoritati = (p_setari ->> 'informare_autoritati')
     AND v_activa.pachet_proba = (p_setari ->> 'pachet_proba') AND v_activa.pachet_lansare = (p_setari ->> 'pachet_lansare')
     AND v_activa.volume = v_volume THEN
    RAISE EXCEPTION 'ctc: configurația e identică cu versiunea activă %; nu se creează o versiune nouă', v_activa.versiune USING ERRCODE = '23505';
  END IF;
  -- volumele nu se pot scoate cât au unități active (Jakarinos r1 P2): unitatea rămâne în volumul ei; se retrage întâi
  IF EXISTS (SELECT 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume))) THEN
    RAISE EXCEPTION 'ctc: configurația scoate un volum care are unități active (%); unitățile se retrag întâi',
      (SELECT string_agg(DISTINCT u.volum, ', ') FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume)))
      USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(max(k.versiune), 0) + 1 INTO v_ver FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte;
  UPDATE public.ctc_carte_configuratii k SET stare = 'inlocuita', inlocuita_la = now() WHERE k.carte_id = p_carte AND k.stare = 'activa';
  INSERT INTO public.ctc_carte_configuratii (carte_id, versiune, stare, profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor,
      cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, motiv, creat_de)
  VALUES (p_carte, v_ver, 'activa', p_profil_versiune_id, p_setari -> 'numerotare', p_setari ->> 'plansa_pvla', p_setari ->> 'forma_tabel_sudura', p_setari ->> 'locul_probelor',
      p_setari ->> 'cuplari_dupa_proba_finala', p_setari ->> 'inchidere_dupa_proba_finala', p_setari ->> 'locul_etalonarilor', p_setari ->> 'isc_pe_fd',
      p_setari ->> 'informare_autoritati', p_setari ->> 'pachet_proba', p_setari ->> 'pachet_lansare', v_volume, btrim(p_motiv), auth.uid())
  RETURNING * INTO v_noua;
  RETURN v_noua;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_unitate_adauga(p_carte bigint, p_tip text, p_cod text, p_denumire text, p_volum text, p_localizare text,
                                              p_km_start_m integer, p_km_end_m integer, p_segmente jsonb, p_tronson_id bigint, p_pozitie_in_carte text)
RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_u public.ctc_carte_unitati%ROWTYPE; v_ordine integer;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea unităților' USING ERRCODE = '23514';
  END IF;
  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul nu e în configurația activă a cărții' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR UPDATE;
  SELECT coalesce(max(u.ordine), 0) + 10 INTO v_ordine FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte;
  INSERT INTO public.ctc_carte_unitati (carte_id, tip, cod, denumire, volum, localizare, km_start_m, km_end_m, segmente, tronson_id, pozitie_in_carte, ordine, creat_de)
  VALUES (p_carte, p_tip, btrim(p_cod), btrim(p_denumire), p_volum, p_localizare, p_km_start_m, p_km_end_m, p_segmente, p_tronson_id,
          coalesce(p_pozitie_in_carte, 'normala'), v_ordine, auth.uid())
  RETURNING * INTO v_u;
  RETURN v_u;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_unitate_retrage(p_unitate bigint, p_motiv text) RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_u public.ctc_carte_unitati%ROWTYPE; v_carte bigint;
BEGIN
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  SELECT u.carte_id INTO v_carte FROM public.ctc_carte_unitati u WHERE u.id = p_unitate;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  SELECT u.* INTO v_u FROM public.ctc_carte_unitati u WHERE u.id = p_unitate FOR UPDATE;
  IF v_u.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: unitatea e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_carte_unitati u SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE u.id = p_unitate RETURNING * INTO v_u;
  RETURN v_u;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_rand_salveaza(p_carte bigint, p_identificator text, p_tip_cerinta text, p_descriere text, p_faza_determinanta boolean,
                                                   p_piesa_ceruta text, p_stare text)
RETURNS public.ctc_pccvi_randuri
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_r public.ctc_pccvi_randuri%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT r.* INTO v_r FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte AND r.identificator = btrim(p_identificator) FOR UPDATE;
  IF FOUND THEN
    UPDATE public.ctc_pccvi_randuri r
       SET tip_cerinta = p_tip_cerinta, descriere = btrim(p_descriere), faza_determinanta = coalesce(p_faza_determinanta, false),
           piesa_ceruta = nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), stare = p_stare
     WHERE r.id = v_r.id RETURNING * INTO v_r;
  ELSE
    INSERT INTO public.ctc_pccvi_randuri (carte_id, identificator, tip_cerinta, descriere, faza_determinanta, piesa_ceruta, sursa, stare, creat_de, actualizat_de)
    VALUES (p_carte, btrim(p_identificator), p_tip_cerinta, btrim(p_descriere), coalesce(p_faza_determinanta, false),
            nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), 'manual', p_stare, auth.uid(), auth.uid())
    RETURNING * INTO v_r;
  END IF;
  RETURN v_r;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_confirma(p_carte bigint, p_observatii text) RETURNS public.ctc_pccvi_confirmari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_extrase integer; v_amp text; v_k public.ctc_pccvi_confirmari%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_observatii IS NOT NULL AND length(p_observatii) > 1000 THEN RAISE EXCEPTION 'ctc: observațiile depășesc 1000 de caractere' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte ORDER BY r.id FOR UPDATE;
  SELECT count(*), count(*) FILTER (WHERE r.stare = 'extras') INTO v_n, v_extrase FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte;
  IF v_n = 0 THEN RAISE EXCEPTION 'ctc: PCCVI-ul nu are rânduri; nu există ce confirma' USING ERRCODE = '23514'; END IF;
  IF v_extrase > 0 THEN RAISE EXCEPTION 'ctc: % rânduri PCCVI sunt doar extrase (neconfirmate / nerespinse)', v_extrase USING ERRCODE = '23514'; END IF;
  v_amp := public.fn_ctc_pccvi_amprenta(p_carte);
  INSERT INTO public.ctc_pccvi_confirmari (carte_id, amprenta, nr_randuri, observatii, confirmat_de, confirmat_la)
  VALUES (p_carte, v_amp, v_n, nullif(btrim(coalesce(p_observatii, '')), ''), auth.uid(), now())
  ON CONFLICT (carte_id) DO UPDATE SET amprenta = EXCLUDED.amprenta, nr_randuri = EXCLUDED.nr_randuri, observatii = EXCLUDED.observatii,
    confirmat_de = EXCLUDED.confirmat_de, confirmat_la = EXCLUDED.confirmat_la
  RETURNING * INTO v_k;
  RETURN v_k;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_emite(p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text;
        v_roluri text[]; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_tipareste IS NULL OR p_pozitie_cod IS NULL THEN
    RAISE EXCEPTION 'ctc: emiterea cere poziția din profil și alegerea tipăririi' USING ERRCODE = '22023';
  END IF;
  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL
     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN
    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'emite', md5(jsonb_build_array(p_carte, p_pozitie_cod, p_unitate, p_proba,
             (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(coalesce(p_roluri_extra, '{}')) r), p_tipareste)::text));
  IF v_rez IS NOT NULL THEN
    SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez;
    RETURN v_d;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea registrului' USING ERRCODE = '23514';
  END IF;
  v_tip := public.fn_ctc_registru_optiuni() -> 'pozitii_tip' ->> p_pozitie_cod;
  SELECT z.* INTO v_poz FROM public.ctc_profil_pozitii z WHERE z.profil_versiune_id = v_cfg.profil_versiune_id AND z.cod = p_pozitie_cod AND z.tip = 'generat';
  IF v_tip IS NULL OR v_poz.id IS NULL THEN
    RAISE EXCEPTION 'ctc: poziția % nu e o piesă generată a profilului configurației, emisă din registru', p_pozitie_cod USING ERRCODE = '22023';
  END IF;
  IF public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? v_tip THEN
    RAISE EXCEPTION 'ctc: tipul % nu intră în registru până la decizia owner-ului (S0 §4, întrebarea 1)', v_tip USING ERRCODE = '23514';
  END IF;
  IF NOT (v_poz.volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul poziției (%) nu e în configurația activă a cărții', v_poz.volum USING ERRCODE = '23514';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte AND u.stare = 'activa' AND u.volum = v_poz.volum FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții, în volumul poziției' USING ERRCODE = '23514'; END IF;
  END IF;
  -- proba: ÎNTÂI accesul la proiectul cărții în Execuție (refuz generic, independent de id: fără oracol pe existența probelor unui proiect nepermis;
  -- Jakarinos r1 P1 / r2 P1), APOI apartenența probei la proiect (contul vede deja proiectul, deci 23514 nu dezvăluie nimic)
  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';
  END IF;
  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';
  END IF;
  v_roluri := ARRAY(SELECT DISTINCT r FROM unnest(v_poz.roluri_semnatari || coalesce(p_roluri_extra, '{}')) r ORDER BY r);
  INSERT INTO public.ctc_registru_documente (carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, versiune, stare,
                                             roluri_cerute, creat_de, actualizat_de)
  VALUES (p_carte, v_poz.volum, v_tip, v_poz.id, p_unitate, p_proba, 'emis', 1, 'ciorna', v_roluri, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  IF p_tipareste THEN v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id); END IF;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_tipareste(p_cheie uuid, p_document bigint) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'tipareste', md5(jsonb_build_array(p_document)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă' USING ERRCODE = '23514'; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'ciorna' THEN RAISE EXCEPTION 'ctc: doar o ciornă se tipărește (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id);
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_versiune_noua(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_v public.ctc_registru_documente%ROWTYPE; v_n public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 450 THEN
    RAISE EXCEPTION 'ctc: motivul versiunii noi lipsește sau e prea lung (max. 450)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_n FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_n; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT d.* INTO v_v FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_v.stare NOT IN ('tiparit', 'semnat', 'in_carte') THEN
    RAISE EXCEPTION 'ctc: versiune nouă doar pentru versiunea curentă a unui document tipărit (documentul e %)', v_v.stare USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = 'Înlocuit de versiunea ' || (v_v.versiune + 1) || ': ' || btrim(p_motiv)
   WHERE d.id = v_v.id;
  INSERT INTO public.ctc_registru_documente (document_uid, carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, politica, configuratie_id,
      serie_id, numar, numar_tiparit, numar_canonic, versiune, versiune_precedenta_id, motiv_versiune, stare, roluri_cerute, creat_de, actualizat_de)
  VALUES (v_v.document_uid, v_v.carte_id, v_v.volum, v_v.tip_document, v_v.pozitie_id, v_v.unitate_id, v_v.proba_id, v_v.origine, v_v.politica, v_v.configuratie_id,
      v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit', v_v.roluri_cerute, auth.uid(), auth.uid())
  RETURNING * INTO v_n;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_n.id WHERE i.cheie = p_cheie;
  RETURN v_n;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_anuleaza(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul anulării lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare = 'anulat' THEN RAISE EXCEPTION 'ctc: documentul e deja anulat' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = btrim(p_motiv) WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_scan(p_cheie uuid, p_document bigint, p_cale text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cale IS NULL OR left(p_cale, length('registru/' || v_carte || '/' || p_document || '/')) <> 'registru/' || v_carte || '/' || p_document || '/' THEN
    RAISE EXCEPTION 'ctc: scanul stă sub registru/<carte>/<document>/' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'scan', md5(jsonb_build_array(p_document, p_cale)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: scanul se încarcă pe un document tipărit, înainte de semnare (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN
    RAISE EXCEPTION 'ctc: fișierul scanului nu există în arhiva CTC' USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_documente d SET sursa_fisier = p_cale WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_avanseaza(p_cheie uuid, p_document bigint, p_stare text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_lipsa text;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_stare IS NULL OR p_stare NOT IN ('semnat', 'in_carte') THEN
    RAISE EXCEPTION 'ctc: avansarea duce doar în semnat sau în carte (tipărirea și anularea au RPC-urile lor)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'avanseaza', md5(jsonb_build_array(p_document, p_stare)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF NOT public.fn_ctc_registru_tranzitie_permisa(v_d.stare, p_stare) THEN
    RAISE EXCEPTION 'ctc: tranziția % → % nu e permisă în registru', v_d.stare, p_stare USING ERRCODE = '23514';
  END IF;
  IF p_stare = 'semnat' THEN
    IF v_d.sursa_fisier IS NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere scanul documentului' USING ERRCODE = '23514'; END IF;
    SELECT string_agg(r, ', ' ORDER BY r) INTO v_lipsa FROM unnest(v_d.roluri_cerute) r
     WHERE NOT EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi z WHERE z.document_id = v_d.id AND z.rol = r AND z.stare = 'activa');
    IF v_lipsa IS NOT NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere bifa pe fiecare rol (lipsă: %)', v_lipsa USING ERRCODE = '23514'; END IF;
  END IF;
  UPDATE public.ctc_registru_documente d SET stare = p_stare WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa(p_cheie uuid, p_document bigint, p_rol text, p_employee integer, p_extern text, p_data date)
RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_rol IS NULL OR p_data IS NULL OR (p_employee IS NULL) = (nullif(btrim(coalesce(p_extern, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'ctc: bifa cere rolul, data și exact un semnatar (angajat sau extern)' USING ERRCODE = '22023';
  END IF;
  IF p_data > (now() AT TIME ZONE 'Europe/Bucharest')::date THEN
    RAISE EXCEPTION 'ctc: data semnării nu poate fi în viitor' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa', md5(jsonb_build_array(p_document, p_rol, p_employee, nullif(btrim(coalesce(p_extern, '')), ''), p_data)::text));
  IF v_rez IS NOT NULL THEN SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = v_rez; RETURN v_z; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se pun pe un document tipărit (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  IF NOT (p_rol = ANY (v_d.roluri_cerute)) THEN RAISE EXCEPTION 'ctc: rolul % nu e cerut pe acest document', p_rol USING ERRCODE = '23514'; END IF;
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN
    RAISE EXCEPTION 'ctc: angajatul nu există' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_semnaturi (document_id, carte_id, rol, employee_id, extern_nume, data_semnare, creat_de)
  VALUES (v_d.id, v_d.carte_id, p_rol, p_employee, nullif(btrim(coalesce(p_extern, '')), ''), p_data, auth.uid())
  RETURNING * INTO v_z;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa_retrage(p_cheie uuid, p_semnatura bigint, p_motiv text) RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_doc bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT z.carte_id, z.document_id INTO v_carte, v_doc FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa_retrage', md5(jsonb_build_array(p_semnatura, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = v_rez; RETURN v_z; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_doc FOR UPDATE;
  SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se retrag doar cât documentul e tipărit (după semnare = versiune nouă, D13)' USING ERRCODE = '23514'; END IF;
  IF v_z.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: bifa e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_semnaturi z SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE z.id = p_semnatura RETURNING * INTO v_z;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_serie_istorica(p_cheie uuid, p_carte bigint, p_volum text, p_eticheta text, p_descriere text)
RETURNS public.ctc_registru_serii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_volum IS NULL OR p_eticheta IS NULL OR btrim(p_eticheta) !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'
     OR p_descriere IS NULL OR btrim(p_descriere) = '' OR length(p_descriere) > 500 THEN
    RAISE EXCEPTION 'ctc: seria istorică cere volumul, eticheta (max. 30, litere / cifre) și semnificația ei (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'serie_istorica', md5(jsonb_build_array(p_carte, p_volum, btrim(p_eticheta), btrim(p_descriere))::text));
  IF v_rez IS NOT NULL THEN SELECT s.* INTO v_s FROM public.ctc_registru_serii s WHERE s.id = v_rez; RETURN v_s; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND OR NOT (p_volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul seriei istorice nu e în configurația activă a cărții' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_serii (carte_id, volum, cheie, istorica, eticheta, descriere, creat_de, confirmata_de, confirmata_la)
  VALUES (p_carte, p_volum, 'istorica:' || btrim(p_eticheta), true, btrim(p_eticheta), btrim(p_descriere), auth.uid(), auth.uid(), now())
  RETURNING * INTO v_s;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_import_istoric(p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,
                                                     p_numar_tiparit text, p_numar_canonic text)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_proiect bigint; v_s public.ctc_registru_serii%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE;
        v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_pozitie_cod IS NULL OR p_numar_tiparit IS NULL OR btrim(p_numar_tiparit) = '' OR length(p_numar_tiparit) > 60
     OR p_numar_canonic IS NULL OR btrim(p_numar_canonic) = '' OR length(btrim(p_numar_canonic)) > 60 THEN
    RAISE EXCEPTION 'ctc: importul istoric cere poziția, numărul tipărit (integral, max. 60) și forma lui canonică confirmată' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă' USING ERRCODE = '23514'; END IF;
  SELECT s.* INTO v_s FROM public.ctc_registru_serii s WHERE s.id = p_serie FOR SHARE;
  IF NOT v_s.istorica THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;
  v_tip := public.fn_ctc_registru_optiuni() -> 'pozitii_tip' ->> p_pozitie_cod;
  SELECT z.* INTO v_poz FROM public.ctc_profil_pozitii z WHERE z.profil_versiune_id = v_cfg.profil_versiune_id AND z.cod = p_pozitie_cod AND z.tip = 'generat';
  IF v_tip IS NULL OR v_poz.id IS NULL OR v_poz.volum <> v_s.volum THEN
    RAISE EXCEPTION 'ctc: poziția % nu e o piesă generată a profilului configurației, în volumul seriei istorice', p_pozitie_cod USING ERRCODE = '22023';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = 'activa' AND u.volum = v_s.volum FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții, în volumul seriei' USING ERRCODE = '23514'; END IF;
  END IF;
  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';
  END IF;
  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_documente (carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, serie_id,
                                             numar_tiparit, numar_canonic, versiune, stare, roluri_cerute, creat_de, actualizat_de)
  VALUES (v_carte, v_s.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', v_s.id,
          p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', v_poz.roluri_semnatari, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;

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

DO $post$
DECLARE r record; v_are jsonb; v_rau text;
BEGIN
  -- cele 16 funcții = detaliul 20270122a / 20270123a, câmp cu câmp (corpul VERBATIM, același proprietar / drepturi)
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII APLICATE 20270122a / 20270123a (= blocurile DETALII din revenirile lor)
      ('fn_ctc_config_noua(bigint,bigint,jsonb,text)', 'fn_ctc_config_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_configuratii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd58f73d505183b51655745d70227f1ca')),
      ('fn_ctc_unitate_adauga(bigint,text,text,text,text,text,integer,integer,jsonb,bigint,text)', 'fn_ctc_unitate_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd89a2915d63a97ef74a93b84818015c7')),
      ('fn_ctc_unitate_retrage(bigint,text)', 'fn_ctc_unitate_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'feb98eb8a54a49895b06ab654b3668b3')),
      ('fn_ctc_pccvi_rand_salveaza(bigint,text,text,text,boolean,text,text)', 'fn_ctc_pccvi_rand_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5fc2dfe18d797c02b4de09dfc4ece97b')),
      ('fn_ctc_pccvi_confirma(bigint,text)', 'fn_ctc_pccvi_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_confirmari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2486f93588ec9505531a4780003ae5ba')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'cc5e442dde8645faed412f5decea1a01')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '19b5f32b8912bba4b375df26b8bd896d')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '21908a42a5b3ab02d910acba6322b0c5')),
      ('fn_ctc_registru_anuleaza(uuid,bigint,text)', 'fn_ctc_registru_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '26b7e058fdf8256bf55475e87764d869')),
      ('fn_ctc_registru_scan(uuid,bigint,text)', 'fn_ctc_registru_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a52aa4353cf7ccb5ea21249f4c7d3e3e')),
      ('fn_ctc_registru_avanseaza(uuid,bigint,text)', 'fn_ctc_registru_avanseaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd68d67c72d3978d7fe2cca81b72f22b5')),
      ('fn_ctc_registru_bifa(uuid,bigint,text,integer,text,date)', 'fn_ctc_registru_bifa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2cdc7288e22a62ecf410d54ba22ff296')),
      ('fn_ctc_registru_bifa_retrage(uuid,bigint,text)', 'fn_ctc_registru_bifa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '8daf657cecd4be64037861a6a7cee511')),
      ('fn_ctc_registru_serie_istorica(uuid,bigint,text,text,text)', 'fn_ctc_registru_serie_istorica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '789064109a3b024e9ae29c1729f1a8b0')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'dc23079d3f647d3d7448fb07f45b905e')),
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bf50869744311117b0eb7f0d473bfb64'))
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
      RAISE EXCEPTION '20270130b revenire: postconditie: functia % (%)', r.nume, v_rau;
    END IF;
  END LOOP;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130b_ctc_acces_proiect_carte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270130b revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270130b revenire: corpurile 20270122a / 20270123a repuse (16 functii)';
END $post$;
