-- Revenire 20270130a_ctc_subtraversari_tcf_planse. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune EXACT starea 20270129a: coloana plansa (text, CHECK-ul ei), lista de categorii cu CF și RPC-ul de salvare cu p_plansa (corpurile 20270129a
--   VERBATIM: amprentele = blocul DETALII al revenirii 20270129a, verificat de proba PGlite), scoate validatorul planșelor. Datele se întorc FĂRĂ PIERDERE:
--   lista [] → NULL, [{numar: X, fel: necunoscut}] → X. Nu atinge cheile de intenție, istoricul, garda, anularea, politicile, indexurile, alte module.
-- Refuz pe date (L14), nimic schimbat: (1) un cod TCF (20270129a nu-l are: CF înseamnă altceva acum; recodificarea e o decizie umană), (2) o listă care
--   nu încape în planșa unică: mai multe planșe sau o planșă cu felul cunoscut (detaliu de execuție / plan de situație / altul). Golirea / corectura lor e o
--   decizie separată (prin ecran, cu motiv).
-- Starea EXACTĂ a migrării e verificată sub lock: detaliul celor 9 funcții S6, coloana planse și CHECK-urile exacte, trigger-ele, că nimic din afara S6 nu
--   depinde de validatorul planșelor sau de RPC-ul de salvare; altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — revenirea schimbă doar ctc_subtraversari și funcțiile fn_ctc_subtravers*; nimic izo_* / executie_*
-- ORDINEA: întâi UI-ul (PR-ul de ecran S6+ revenit: fila veche cu planșa unică), apoi această revenire; 20270129a se poate reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270130120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe ctc_subtraversari (singurul tabel schimbat), ÎNAINTEA verificărilor de date; ocupat = 55P03 imediat, nimic schimbat.
--   Probe: scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130a_ctc_subtraversari_tcf_planse_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270130a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270130a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270130a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270130a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270130a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_subtraversari') IS NULL OR to_regprocedure('public.fn_ctc_subtraversari_planse_valide(jsonb)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270130a revenire: migrarea 20270130a nu e aplicata (lipsesc coloana planse / validatorul planselor); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_subtraversari IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_n bigint; r record; v_are jsonb;
  -- funcțiile S6 după 20270130a, EXACT după nume (dependențele dintre ele sunt permise; orice altă funcție nu)
  v_proprii constant text[] := ARRAY['fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda', 'fn_ctc_subtraversare_intentie_garda',
                                     'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere', 'fn_ctc_subtraversare_intentie',
                                     'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
  v_tabele constant text[] := ARRAY['ctc_subtraversari', 'ctc_subtraversari_intentii', 'ctc_subtraversari_istoric'];
BEGIN
  -- date (L14): revenirea nu pierde în tăcere ce 20270129a nu poate ține
  SELECT count(*) INTO v_n FROM public.ctc_subtraversari x WHERE x.categorie = 'TCF' OR x.cod LIKE 'TCF%';
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270130a revenire: exista % subtraversari cu codul TCF (active sau anulate); 20270129a nu are acest cod (recodificarea e o decizie separata); nimic schimbat', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.ctc_subtraversari x
   WHERE jsonb_array_length(x.planse) > 1 OR (jsonb_array_length(x.planse) = 1 AND x.planse -> 0 ->> 'fel' IS DISTINCT FROM 'necunoscut');
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270130a revenire: % subtraversari au mai multe planse sau o plansa cu felul cunoscut (20270129a tine o singura plansa, fara fel); nimic schimbat', v_n;
  END IF;
  -- coloana planse și CHECK-urile EXACTE ale 20270130a
  IF (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped) IS DISTINCT FROM 'jsonb:true:''[]''::jsonb'
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped)
     OR (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c')
        IS DISTINCT FROM 'ctc_subtraversari_anulata_ck: CHECK (((stare = ''anulata''::text) = ((motiv_anulare IS NOT NULL) AND (anulata_de IS NOT NULL) AND (anulata_la IS NOT NULL)))) | ctc_subtraversari_categorie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''categorii''::text) ? categorie)) | ctc_subtraversari_categorie_ck: CHECK ((cod ~ ((''^''::text || categorie) || ''([1-9][0-9]{0,2})?$''::text))) | ctc_subtraversari_cod_check: CHECK ((cod ~ (fn_ctc_subtraversari_optiuni() ->> ''cod_re''::text))) | ctc_subtraversari_denumire_check: CHECK (((denumire ~ ''[^[:space:]]''::text) AND (denumire !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(denumire) <= 200))) | ctc_subtraversari_executie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''executie''::text) ? executie)) | ctc_subtraversari_executie_ck: CHECK (((executie = ''executat''::text) OR (data_executie IS NULL))) | ctc_subtraversari_km_ck: CHECK ((((km_start_m IS NULL) = (km_end_m IS NULL)) AND ((km_start_m IS NULL) OR (km_start_m <= km_end_m)))) | ctc_subtraversari_km_end_m_check: CHECK (((km_end_m IS NULL) OR (km_end_m >= 0))) | ctc_subtraversari_km_start_m_check: CHECK (((km_start_m IS NULL) OR (km_start_m >= 0))) | ctc_subtraversari_lungime_teava_m_check: CHECK (((lungime_teava_m IS NULL) OR ((lungime_teava_m > (0)::numeric) AND (lungime_teava_m <= (100000)::numeric)))) | ctc_subtraversari_lungime_tub_m_check: CHECK (((lungime_tub_m IS NULL) OR ((lungime_tub_m > (0)::numeric) AND (lungime_tub_m <= (100000)::numeric)))) | ctc_subtraversari_metoda_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''metode''::text) ? metoda)) | ctc_subtraversari_motiv_anulare_check: CHECK (((motiv_anulare IS NULL) OR ((motiv_anulare ~ ''[^[:space:]]''::text) AND (motiv_anulare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_anulare) <= 500)))) | ctc_subtraversari_motiv_modificare_check: CHECK (((motiv_modificare IS NULL) OR ((motiv_modificare ~ ''[^[:space:]]''::text) AND (motiv_modificare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_modificare) <= 500)))) | ctc_subtraversari_observatii_check: CHECK (((observatii IS NULL) OR ((observatii ~ ''[^[:space:]]''::text) AND (observatii !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(observatii) <= 500)))) | ctc_subtraversari_planse_check: CHECK (fn_ctc_subtraversari_planse_valide(planse)) | ctc_subtraversari_stare_check: CHECK ((stare = ANY (ARRAY[''activa''::text, ''anulata''::text]))) | ctc_subtraversari_tip_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''tipuri''::text) ? tip)) | ctc_subtraversari_tub_ck: CHECK (((lungime_tub_m IS NULL) OR ((fn_ctc_subtraversari_optiuni() -> ''tipuri_cu_tub''::text) ? tip))) | ctc_subtraversari_versiune_check: CHECK ((versiune >= 1)) | ctc_subtraversari_versiune_ck: CHECK (((versiune = 1) = (motiv_modificare IS NULL)))' THEN  -- CK_20270130a
    RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (coloana planse / CHECK-urile ctc_subtraversari); nimic schimbat';
  END IF;
  -- review r1 P2-2: securitatea tabelelor S6 EXACT (RLS activ, fără FORCE, proprietar, drepturile exacte, fără drepturi pe coloane, o politică exactă);
  -- o derivă aici = refuz (revenirea nu păstrează în tăcere un acces lărgit)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_subtraversari_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))'),
      ('ctc_subtraversari_istoric', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (tabelul %: RLS / proprietar / drepturi / politica); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- trigger-ele tabelelor S6: exact cele 9 din 20270129a (neschimbate de 20270130a)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', 'trg_ctc_subtraversare_garda', 'public.fn_ctc_subtraversare_garda()', 23),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversare_intentie_garda', 'public.fn_ctc_subtraversare_intentie_garda()', 23),
      ('ctc_subtraversari', 'trg_ctc_subtraversare_istoric', 'public.fn_ctc_subtraversare_istoric_scrie()', 17),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_modificare', 'public.fn_ctc_subtraversare_refuz_stergere()', 27),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270130a revenire: trigger-ul %.% nu e cel din 20270130a', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 9 THEN
    RAISE EXCEPTION '20270130a revenire: alte trigger-e pe tabelele S6';
  END IF;
  -- review r2 P2: indexurile EXACTE ale tabelelor S6 (cele 2 unice parțiale sunt garanția L16 a codului / unității; 20270130a nu le schimbă)
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
       WHERE i.indrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     IS DISTINCT FROM 'CREATE INDEX ctc_subtraversari_carte_ix ON public.ctc_subtraversari USING btree (carte_id, km_start_m, id) | CREATE INDEX ctc_subtraversari_istoric_rand_ix ON public.ctc_subtraversari_istoric USING btree (subtraversare_id, id) | CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari USING btree (carte_id, cod) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_subtraversari_intentii_pkey ON public.ctc_subtraversari_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_subtraversari_istoric_pkey ON public.ctc_subtraversari_istoric USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_pkey ON public.ctc_subtraversari USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari USING btree (unitate_id) WHERE ((stare = ''activa''::text) AND (unitate_id IS NOT NULL))'
     OR EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)) AND NOT (i.indisvalid AND i.indisready AND i.indislive)) THEN
    RAISE EXCEPTION '20270130a revenire: indexurile tabelelor S6 nu sunt cele livrate (20270129a / 20270130a); nimic schimbat';
  END IF;
  -- detaliul livrat al funcțiilor S6, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270130a (generate de scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618')),
      ('fn_ctc_subtraversare_garda()', 'fn_ctc_subtraversare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '92c12e8f269fa5e3e9e2ad69dfda0b67')),
      ('fn_ctc_subtraversare_intentie(uuid,text,text)', 'fn_ctc_subtraversare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'eacbda5cad7ae27246c078f3ad9ddc40')),
      ('fn_ctc_subtraversare_intentie_garda()', 'fn_ctc_subtraversare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_subtraversare_istoric_scrie()', 'fn_ctc_subtraversare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '694edc21412339db2b6dd341e2db3491')),
      ('fn_ctc_subtraversare_refuz_stergere()', 'fn_ctc_subtraversare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '063fd446d26625f313c6667de57b8833')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd77914f3db3fd1d8d39820c6d1952660')),
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '554e6b2e9edaff9f57bf56818a58eb44')),
      ('fn_ctc_subtraversari_planse_valide(jsonb)', 'fn_ctc_subtraversari_planse_valide', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e7bb71b1a8de3aa692ab895c6d8ec187'))
      -- <<< DETALII 20270130a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (%: lipseste sau are supraincarcari)', r.nume;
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
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (%): %', r.nume, v_rau;
    END IF;
  END LOOP;
  -- nimic din afara S6 nu depinde de funcțiile schimbate / scoase (validatorul, salvarea, listele): catalogul (în afara tabelelor S6 și a funcțiilor S6) și
  -- apelurile textuale în alte funcții, fără deosebire de majuscule
  FOR r IN SELECT * FROM (VALUES ('fn_ctc_subtraversari_planse_valide(jsonb)', 'fn_ctc_subtraversari_planse_valide'),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza'),
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni')) v(fn, nume) LOOP
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure('public.' || r.fn) AND d.deptype = 'n'
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_proprii))))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                     AND p.prosrc ~* ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270130a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
  -- o vedere / o funcție străină care citește coloana planse (catalogul vede vederile; corpurile se caută textual) = refuz
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_subtraversari'::regclass)
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                   AND p.prosrc ~* '[[:<:]]ctc_subtraversari[[:>:]]') THEN
    RAISE EXCEPTION '20270130a revenire: alte obiecte (vederi / functii) citesc tabelul ctc_subtraversari; nimic schimbat';
  END IF;
END $stare$;

-- ordinea: RPC-ul nou (scrie planse), CHECK-urile pe liste + coloana înapoi (aceeași poziție), validatorul, listele 20270129a, CHECK-urile 20270129a
-- (revalidate pe rândurile întoarse), RPC-ul 20270129a. Corpurile = 20270129a VERBATIM.
DROP FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text);
ALTER TABLE public.ctc_subtraversari
  DROP CONSTRAINT ctc_subtraversari_planse_check,
  DROP CONSTRAINT ctc_subtraversari_categorie_check,
  DROP CONSTRAINT ctc_subtraversari_cod_check,
  ALTER COLUMN planse DROP DEFAULT,
  ALTER COLUMN planse DROP NOT NULL;
ALTER TABLE public.ctc_subtraversari
  ALTER COLUMN planse TYPE text USING (CASE jsonb_array_length(planse) WHEN 0 THEN NULL ELSE planse -> 0 ->> 'numar' END);
ALTER TABLE public.ctc_subtraversari RENAME COLUMN planse TO plansa;
DROP FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb);
CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'CF'),
    'cod_re', '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$',
    'tipuri', jsonb_build_array('lest', 'tub_protectie', 'fir_curent', 'necunoscut'),
    'tipuri_cu_tub', jsonb_build_array('tub_protectie'),
    'metode', jsonb_build_array('sapatura_deschisa', 'foraj_orizontal', 'necunoscut'),
    'executie', jsonb_build_array('planificat', 'executat'),
    'lungime_max_m', 100000,
    'izometrie_cheie', jsonb_build_object('TD', '@TD'),
    'operatii', jsonb_build_array('salveaza', 'anuleaza'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversari_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversari_optiuni() IS 'CTC (S6): listele subtraversărilor — categoriile codului, forma canonică a codului, tipurile (lest / tub de protecție / fir curent / necunoscut), metodele, starea execuției, categoriile cu traversarea în cheia Izometriei, operațiile. Singura definiție; o citesc CHECK-urile, garda, RPC-urile și ecranul. 20270129a.';
ALTER TABLE public.ctc_subtraversari
  ADD CONSTRAINT ctc_subtraversari_categorie_check CHECK (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? categorie),
  ADD CONSTRAINT ctc_subtraversari_cod_check CHECK (cod ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')),
  ADD CONSTRAINT ctc_subtraversari_plansa_check CHECK (plansa IS NULL OR (plansa ~ '[^[:space:]]' AND plansa !~ '^[[:space:]]|[[:space:]]$' AND length(plansa) <= 60));
COMMENT ON TABLE public.ctc_subtraversari IS '[CTC S6] Subtraversările proiectului cărții: cod (TA / TD / THC / CF + număr), denumire, tronson și unitate opționale, km, lungimi, tip (lest / tub de protecție / fir curent / necunoscut), metodă, planșă, execuție. NULL = necunoscut. Editare = versiune + motiv (istoric); fără ștergere: anulare cu motiv. Scriere doar prin RPC-uri. 20270129a.';
CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(p_cheie uuid, p_carte bigint, p_subtraversare bigint, p_versiune integer, p_cod text, p_denumire text,
  p_unitate bigint, p_tronson bigint, p_km_start_m integer, p_km_end_m integer, p_lungime_teava_m numeric, p_tip text, p_lungime_tub_m numeric,
  p_metoda text, p_plansa text, p_executie text, p_data_executie date, p_observatii text, p_motiv text)
RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_s public.ctc_subtraversari%ROWTYPE; v_o jsonb := public.fn_ctc_subtraversari_optiuni();
  v_cod text := upper(regexp_replace(coalesce(p_cod, ''), '[[:space:]]+', '', 'g')); v_categorie text;
  -- textele fără alb (spațiu / tab / rând nou) la capete; doar alb = gol (review r1 P2-1)
  v_den text := regexp_replace(coalesce(p_denumire, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'); v_plansa text := nullif(regexp_replace(coalesce(p_plansa, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_obs text := nullif(regexp_replace(coalesce(p_observatii, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''); v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_teava numeric; v_tub numeric;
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
    RAISE EXCEPTION 'ctc: codul subtraversării = TA / TD / THC / CF + numărul (1…999, fără zerouri în față), ex. TA4, TD14, THC' USING ERRCODE = '22023';
  END IF;
  v_categorie := substring(v_cod FROM '^(THC|TA|TD|CF)');
  IF v_den = '' OR length(v_den) > 200 OR length(v_plansa) > 60 OR length(v_obs) > 500 THEN
    RAISE EXCEPTION 'ctc: denumirea e obligatorie (max. 200); planșa max. 60; observațiile max. 500' USING ERRCODE = '22023';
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
             p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, v_plansa, p_executie, p_data_executie, v_obs, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  -- review r1 P1-1: proiectul citit mai sus poate fi vechi (o carte FĂRĂ schelet își poate schimba proiectul și primi prima configurație într-o
  -- tranzacție concurentă care ține cartea FOR UPDATE). După lock-ul cărții (FOR KEY SHARE: proiect_id e coloană a unei chei unice, deci o mutare ar
  -- cere FOR UPDATE și ar aștepta după noi) și după configurația activă (care îngheață proiectul, S0a), proiectul se RECITEȘTE și dreptul se
  -- REVERIFICĂ pe proiectul efectiv; refuzul anulează și cheia de intenție (aceeași tranzacție).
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
                                          lungime_tub_m, metoda, plansa, executie, data_executie, observatii, creat_de, actualizat_de)
    VALUES (p_carte, v_proiect, v_categorie, v_cod, v_den, p_unitate, p_tronson, p_km_start_m, p_km_end_m, v_teava, p_tip,
            v_tub, p_metoda, v_plansa, p_executie, p_data_executie, v_obs, auth.uid(), auth.uid())
    RETURNING * INTO v_s;
  ELSE
    UPDATE public.ctc_subtraversari x SET categorie = v_categorie, cod = v_cod, denumire = v_den, unitate_id = p_unitate, tronson_id = p_tronson,
           km_start_m = p_km_start_m, km_end_m = p_km_end_m, lungime_teava_m = v_teava, tip = p_tip, lungime_tub_m = v_tub,
           metoda = p_metoda, plansa = v_plansa, executie = p_executie, data_executie = p_data_executie, observatii = v_obs,
           versiune = x.versiune + 1, motiv_modificare = v_motiv
     WHERE x.id = v_s.id RETURNING * INTO v_s;
  END IF;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) IS 'CTC (S6): subtraversarea unei cărți — creare sau modificare cu CAS pe identitatea + versiunea citite (40001) și motiv; codul canonic, legăturile opționale (unitate, tronson), km, lungimi, tip, metodă, planșă, execuție. Fără drept = 42501. 20270129a.';

DO $post$
DECLARE r record; v_are jsonb; v_rau text;
BEGIN
  -- starea 20270129a EXACTĂ: cele 8 funcții (detaliul livrat = DETALII din revenirea 20270129a), coloana plansa text, CHECK-urile 20270129a
  FOR r IN SELECT * FROM (VALUES
      -- >>> STARE 20270129a (= DETALII din supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql; verificat de proba PGlite)
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd46b51166fe4ae8ed9c92054765fb687')),
      ('fn_ctc_subtraversare_garda()', 'fn_ctc_subtraversare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '92c12e8f269fa5e3e9e2ad69dfda0b67')),
      ('fn_ctc_subtraversare_intentie_garda()', 'fn_ctc_subtraversare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_subtraversare_istoric_scrie()', 'fn_ctc_subtraversare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '694edc21412339db2b6dd341e2db3491')),
      ('fn_ctc_subtraversare_refuz_stergere()', 'fn_ctc_subtraversare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '063fd446d26625f313c6667de57b8833')),
      ('fn_ctc_subtraversare_intentie(uuid,text,text)', 'fn_ctc_subtraversare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'eacbda5cad7ae27246c078f3ad9ddc40')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,text,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3dfcd63cdbfbcd9eab3ecde2ed12b323')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618'))
      -- <<< STARE 20270129a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270130a revenire post: % lipseste sau are supraincarcari', r.nume;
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
      RAISE EXCEPTION '20270130a revenire post: % nu e cea din 20270129a: %', r.nume, v_rau;
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_ctc_subtraversari_planse_valide(jsonb)') IS NOT NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_subtravers%') <> 8
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped)
     OR (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.atthasdef::text FROM pg_attribute a
          WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped) IS DISTINCT FROM 'text:false:false'
     OR (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c')
        IS DISTINCT FROM 'ctc_subtraversari_anulata_ck: CHECK (((stare = ''anulata''::text) = ((motiv_anulare IS NOT NULL) AND (anulata_de IS NOT NULL) AND (anulata_la IS NOT NULL)))) | ctc_subtraversari_categorie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''categorii''::text) ? categorie)) | ctc_subtraversari_categorie_ck: CHECK ((cod ~ ((''^''::text || categorie) || ''([1-9][0-9]{0,2})?$''::text))) | ctc_subtraversari_cod_check: CHECK ((cod ~ (fn_ctc_subtraversari_optiuni() ->> ''cod_re''::text))) | ctc_subtraversari_denumire_check: CHECK (((denumire ~ ''[^[:space:]]''::text) AND (denumire !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(denumire) <= 200))) | ctc_subtraversari_executie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''executie''::text) ? executie)) | ctc_subtraversari_executie_ck: CHECK (((executie = ''executat''::text) OR (data_executie IS NULL))) | ctc_subtraversari_km_ck: CHECK ((((km_start_m IS NULL) = (km_end_m IS NULL)) AND ((km_start_m IS NULL) OR (km_start_m <= km_end_m)))) | ctc_subtraversari_km_end_m_check: CHECK (((km_end_m IS NULL) OR (km_end_m >= 0))) | ctc_subtraversari_km_start_m_check: CHECK (((km_start_m IS NULL) OR (km_start_m >= 0))) | ctc_subtraversari_lungime_teava_m_check: CHECK (((lungime_teava_m IS NULL) OR ((lungime_teava_m > (0)::numeric) AND (lungime_teava_m <= (100000)::numeric)))) | ctc_subtraversari_lungime_tub_m_check: CHECK (((lungime_tub_m IS NULL) OR ((lungime_tub_m > (0)::numeric) AND (lungime_tub_m <= (100000)::numeric)))) | ctc_subtraversari_metoda_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''metode''::text) ? metoda)) | ctc_subtraversari_motiv_anulare_check: CHECK (((motiv_anulare IS NULL) OR ((motiv_anulare ~ ''[^[:space:]]''::text) AND (motiv_anulare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_anulare) <= 500)))) | ctc_subtraversari_motiv_modificare_check: CHECK (((motiv_modificare IS NULL) OR ((motiv_modificare ~ ''[^[:space:]]''::text) AND (motiv_modificare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_modificare) <= 500)))) | ctc_subtraversari_observatii_check: CHECK (((observatii IS NULL) OR ((observatii ~ ''[^[:space:]]''::text) AND (observatii !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(observatii) <= 500)))) | ctc_subtraversari_plansa_check: CHECK (((plansa IS NULL) OR ((plansa ~ ''[^[:space:]]''::text) AND (plansa !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(plansa) <= 60)))) | ctc_subtraversari_stare_check: CHECK ((stare = ANY (ARRAY[''activa''::text, ''anulata''::text]))) | ctc_subtraversari_tip_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''tipuri''::text) ? tip)) | ctc_subtraversari_tub_ck: CHECK (((lungime_tub_m IS NULL) OR ((fn_ctc_subtraversari_optiuni() -> ''tipuri_cu_tub''::text) ? tip))) | ctc_subtraversari_versiune_check: CHECK ((versiune >= 1)) | ctc_subtraversari_versiune_ck: CHECK (((versiune = 1) = (motiv_modificare IS NULL)))' THEN  -- CK_20270129a
    RAISE EXCEPTION '20270130a revenire post: ctc_subtraversari nu e in starea 20270129a (validatorul / coloana plansa / CHECK-urile)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130a_ctc_subtraversari_tcf_planse_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270130a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270130a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
