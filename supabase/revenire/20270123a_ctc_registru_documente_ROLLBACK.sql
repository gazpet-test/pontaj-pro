-- Revenire 20270123a_ctc_registru_documente. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate EXACT ce a pus migrarea: view-ul v_ctc_registru, cele 4 tabele ctc_registru_serii / _documente / _semnaturi / _intentii (cu politicile, trigger-ele,
--   indexurile și secvențele lor), cele 21 de funcții ale registrului (v_proprii), iar pe ctc_documente_carte (20260930h): trigger-ul trg_ctc_doc_sursa_garda,
--   indexul ctc_documente_carte_referinta_idx, coloana referinta_id și CHECK-urile extinse — refăcute EXACT ca în 20260930h (aceleași nume și definiții).
--   NU atinge S0a (20270122a: profilul, configurațiile, unitățile, PCCVI-ul, funcțiile ei), S2b (20270121a), autorizațiile, Izometria sau Execuția.
-- Refuz pe date (L14): orice rând în tabelele registrului (serii, documente, bife, chei de intenție) SAU orice rând ctc_documente_carte pe o sursă nouă
--   (buletin_ndt / probe / registru) ori cu referinta_id = refuz, nimic schimbat (CHECK-urile 20260930h nu le-ar accepta; golirea e o decizie separată).
-- Starea EXACTĂ a migrării e verificată sub lock: tabelele (RLS, proprietar, drepturi, politica), detaliul celor 21 de funcții (tip / limbaj / definer /
--   volatil / strict / leakproof / proprietar / config / întoarce / acl / corp_md5), trigger-ele exacte, CHECK-urile extinse de pe ctc_documente_carte,
--   indexurile, view-ul, și că nimic din afara migrării nu depinde de obiectele ei; altă stare = refuz cu câmpul care diferă.
-- ORDINEA: întâi UI-ul (fila „Registru” din „Schelet carte”; fără BD ecranul arată „încă neactiv”), apoi această revenire. S0a se poate reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270123a_ctc_registru_documente_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270123120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 4 tabele noi și pe ctc_documente_carte, SHARE ROW EXCLUSIVE NOWAIT pe ctc_carti și pe tabelele S0a referite
--   de FK-urile care dispar; ocupat = 55P03 imediat, nimic schimbat; ÎNAINTEA verificărilor de date (L14). Probe: scripts/pglite/test_ctc_registru_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270123a_ctc_registru_documente_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270123a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270123a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270123a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270123a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270123a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_registru_serii') IS NULL OR to_regclass('public.ctc_registru_documente') IS NULL OR to_regclass('public.ctc_registru_semnaturi') IS NULL
     OR to_regclass('public.ctc_registru_intentii') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270123a revenire: lipseste un tabel al migrarii / coloana referinta_id; nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_carti, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_profil_pozitii IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.ctc_documente_carte
  IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_date bigint; r record; v_are jsonb;
  -- funcțiile migrării, EXACT după nume (dependențele dintre ele sunt permise; orice altă funcție nu)
  v_proprii constant text[] := ARRAY['fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda'];
  v_tabele constant text[] := ARRAY['ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii'];
BEGIN
  -- date (L14): revenirea nu le pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_registru_serii) + (SELECT count(*) FROM public.ctc_registru_documente)
       + (SELECT count(*) FROM public.ctc_registru_semnaturi) + (SELECT count(*) FROM public.ctc_registru_intentii) INTO v_date;
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270123a revenire: exista % randuri in registru (serii / documente / bife / chei); golirea lor e o decizie separata; nimic schimbat', v_date;
  END IF;
  SELECT count(*) INTO v_date FROM public.ctc_documente_carte d WHERE d.referinta_id IS NOT NULL OR d.sursa NOT IN ('upload', 'arhiva_comenzi');
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270123a revenire: exista % documente ale cartilor pe sursele noi (buletin_ndt / probe / registru); CHECK-urile 20260930h nu le accepta; nimic schimbat', v_date;
  END IF;
  -- tabelele: RLS, proprietar, drepturi, politica (ca postcondiția migrării)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_registru_serii', 'fn_ctc_carte_drept(carte_id, false)'), ('ctc_registru_documente', 'fn_ctc_carte_drept(carte_id, false)'),
      ('ctc_registru_semnaturi', 'fn_ctc_carte_drept(carte_id, false)'), ('ctc_registru_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd = 'r'
                        AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                        AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270123a revenire: starea nu e cea din 20270123a (tabelul %: RLS / proprietar / drepturi / politica)', r.t;
    END IF;
  END LOOP;
  -- nimic străin nu depinde de tabelele noi (FK-uri din alte tabele, view-uri în afara v_ctc_registru)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
                   AND rw.ev_class IS DISTINCT FROM to_regclass('public.v_ctc_registru')) THEN
    RAISE EXCEPTION '20270123a revenire: alte obiecte (FK / view) depind de tabelele migrarii; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_registru') AND c.relkind = 'v' AND c.reloptions @> ARRAY['security_invoker=on']) THEN
    RAISE EXCEPTION '20270123a revenire: v_ctc_registru lipseste sau nu e security_invoker';
  END IF;
  -- trigger-ele exacte (tabelele noi + garda surselor de pe ctc_documente_carte)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_registru_serii', 'trg_ctc_registru_serie_garda', 'public.fn_ctc_registru_serie_garda()', 23),
      ('ctc_registru_documente', 'trg_ctc_registru_doc_garda', 'public.fn_ctc_registru_doc_garda()', 23),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semn_garda', 'public.fn_ctc_registru_semn_garda()', 23),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentie_garda', 'public.fn_ctc_registru_intentie_garda()', 23),
      ('ctc_registru_serii', 'trg_ctc_registru_serii_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_serii', 'trg_ctc_registru_serii_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_documente', 'trg_ctc_registru_documente_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_documente', 'trg_ctc_registru_documente_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semnaturi_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semnaturi_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentii_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentii_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_documente_carte', 'trg_ctc_doc_sursa_garda', 'public.fn_ctc_doc_sursa_garda()', 31)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270123a revenire: trigger-ul %.% nu e cel din 20270123a', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 12
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_documente_carte_updated_at, trg_ctc_doc_sursa_garda' THEN
    RAISE EXCEPTION '20270123a revenire: alte trigger-e pe tabelele migrarii / pe ctc_documente_carte';
  END IF;
  -- CHECK-urile extinse de pe ctc_documente_carte sunt EXACT cele livrate (altfel revenirea ar reface peste altă stare)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_documente_carte_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text, ''buletin_ndt''::text, ''probe''::text, ''registru''::text])))'),
      ('ctc_documente_carte_fisier_bucket_check', 'CHECK ((fisier_bucket = ANY (ARRAY[''ctc-documente''::text, ''comenzi-furnizor''::text, ''izo-ndt''::text, ''executie-contracte''::text])))'),
      ('ctc_doc_sursa_coerenta', 'CHECK ((((sursa = ''upload''::text) AND (fisier_bucket = ''ctc-documente''::text) AND (referinta_id IS NULL)) OR ((sursa = ''arhiva_comenzi''::text) AND (fisier_bucket = ''comenzi-furnizor''::text) AND (referinta_id IS NULL)) OR ((sursa = ''buletin_ndt''::text) AND (fisier_bucket = ''izo-ndt''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL)) OR ((sursa = ''probe''::text) AND (fisier_bucket = ''executie-contracte''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL)) OR ((sursa = ''registru''::text) AND (fisier_bucket = ''ctc-documente''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL))))')
    ) v(nume, def) LOOP
    IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.conname = r.nume AND k.contype = 'c')
       IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION '20270123a revenire: CHECK-ul ctc_documente_carte.% nu e cel din 20270123a', r.nume;
    END IF;
  END LOOP;
  -- definițiile EXACTE (Jakarinos r1 P2): view-ul (amprenta textului deparsat, aceeași constantă în postcondiția migrării), toate indexurile tabelelor
  -- registrului + indexul nou de pe ctc_documente_carte, politica RESTRICTIVE de pe ctc_documente_carte
  IF (SELECT md5(pg_get_viewdef('public.v_ctc_registru'::regclass))) IS DISTINCT FROM '369529008bce0a529222c76498a79886' THEN  -- VIEW_MD5_20270123a
    RAISE EXCEPTION '20270123a revenire: v_ctc_registru nu are definitia livrata';
  END IF;
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
       WHERE i.indrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)) OR i.indexrelid = to_regclass('public.ctc_documente_carte_referinta_idx'))
     IS DISTINCT FROM 'CREATE INDEX ctc_documente_carte_referinta_idx ON public.ctc_documente_carte USING btree (sursa, referinta_id) WHERE (referinta_id IS NOT NULL) | CREATE INDEX ctc_registru_documente_carte_ix ON public.ctc_registru_documente USING btree (carte_id, tip_document, id) | CREATE INDEX ctc_registru_documente_istoric_ix ON public.ctc_registru_documente USING btree (serie_id, numar_canonic) WHERE (numar_canonic IS NOT NULL) | CREATE UNIQUE INDEX ctc_registru_documente_curent_uq ON public.ctc_registru_documente USING btree (document_uid) WHERE (stare <> ''anulat''::text) | CREATE UNIQUE INDEX ctc_registru_documente_numar_uq ON public.ctc_registru_documente USING btree (serie_id, numar) WHERE ((numar IS NOT NULL) AND (versiune = 1)) | CREATE UNIQUE INDEX ctc_registru_documente_pkey ON public.ctc_registru_documente USING btree (id) | CREATE UNIQUE INDEX ctc_registru_documente_versiune_uq ON public.ctc_registru_documente USING btree (document_uid, versiune) | CREATE UNIQUE INDEX ctc_registru_intentii_pkey ON public.ctc_registru_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_registru_semnaturi_pkey ON public.ctc_registru_semnaturi USING btree (id) | CREATE UNIQUE INDEX ctc_registru_semnaturi_rol_uq ON public.ctc_registru_semnaturi USING btree (document_id, rol) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_registru_serii_cheie_uq ON public.ctc_registru_serii USING btree (carte_id, volum, cheie) NULLS NOT DISTINCT | CREATE UNIQUE INDEX ctc_registru_serii_id_carte_uq ON public.ctc_registru_serii USING btree (id, carte_id) | CREATE UNIQUE INDEX ctc_registru_serii_pkey ON public.ctc_registru_serii USING btree (id)' THEN  -- INDEXURI_20270123a
    RAISE EXCEPTION '20270123a revenire: indexurile registrului / ctc_documente_carte_referinta_idx nu sunt cele livrate';
  END IF;
  IF (SELECT string_agg(polname::text || ':' || polcmd::text || ':' || CASE WHEN polpermissive THEN 'p' ELSE 'r' END, ', ' ORDER BY polname::text) FROM pg_policy WHERE polrelid = 'public.ctc_documente_carte'::regclass)
       IS DISTINCT FROM 'ctc_documente_carte_delete:d:p, ctc_documente_carte_insert:a:p, ctc_documente_carte_select:r:p, ctc_documente_carte_surse_noi_r:r:r, ctc_documente_carte_update:w:p'
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass AND p.polname = 'ctc_documente_carte_surse_noi_r'
                      AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                      AND pg_get_expr(p.polqual, p.polrelid) = '((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text])) OR fn_ctc_carte_drept(carte_id, false))') THEN
    RAISE EXCEPTION '20270123a revenire: politicile ctc_documente_carte nu sunt cele din 20270123a';
  END IF;
  -- Jakarinos r2 P2: TOATE politicile ctc_documente_carte, complet (nume, comandă, permisiv, roluri, USING, WITH CHECK) = amprenta livrată (aceeași
  -- expresie și constantă în postcondiția migrării)
  IF (SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
                            || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
                            || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass) IS DISTINCT FROM '523412f8c95fd03d671ec58b5c768a7f' THEN  -- POLITICI_DOC_MD5_20270123a
    RAISE EXCEPTION '20270123a revenire: politicile ctc_documente_carte (roluri / expresii) nu sunt cele livrate';
  END IF;
  -- coloana referinta_id: doar CHECK-ul coerenței și indexul livrat o folosesc
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id'
                AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid = (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.conname = 'ctc_doc_sursa_coerenta'))
                AND NOT (d.classid = 'pg_class'::regclass AND d.objid = to_regclass('public.ctc_documente_carte_referinta_idx'))
                AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid = (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND tg.tgname = 'trg_ctc_doc_sursa_garda'))) THEN
    RAISE EXCEPTION '20270123a revenire: alte obiecte depind de ctc_documente_carte.referinta_id; nimic schimbat';
  END IF;
  -- detaliul livrat al funcțiilor, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270123a (generate de scripts/pglite/test_ctc_registru_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_registru_optiuni()', 'fn_ctc_registru_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ca50d4fb33b08f0dfd44a60510bc45b7')),
      ('fn_ctc_registru_tranzitie_permisa(text,text)', 'fn_ctc_registru_tranzitie_permisa', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'fd2292c1b17efdec49c34e84903cb488')),
      ('fn_ctc_registru_cheie_serie(text,text,text)', 'fn_ctc_registru_cheie_serie', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4fddfe09fe917f59521422fb8ce72ad3')),
      ('fn_ctc_registru_serie_garda()', 'fn_ctc_registru_serie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '77c87f2c158cbeddcaf4b23954bb7d3a')),
      ('fn_ctc_registru_doc_garda()', 'fn_ctc_registru_doc_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'b1ccb451f9cba934e346b53e708361e6')),
      ('fn_ctc_registru_semn_garda()', 'fn_ctc_registru_semn_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '13871eea784fdda12ba4744450f5f1e5')),
      ('fn_ctc_registru_intentie_garda()', 'fn_ctc_registru_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '8e305b4bb530e00ebeff82ff4f981db3')),
      ('fn_ctc_registru_refuz_stergere()', 'fn_ctc_registru_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '73011c81a32edcc2529ce454f1754e0d')),
      ('fn_ctc_registru_intentie(uuid,text,text)', 'fn_ctc_registru_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'cee67bdc916dbfc014a8bc5a5c99893a')),
      ('fn_ctc_registru_aloca(bigint,bigint)', 'fn_ctc_registru_aloca', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'postgres:EXECUTE', 'corp_md5', 'b13411659824602f68c16beddf739cc5')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ed7820745daf0c3112bfb561b62aa96b')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '19b5f32b8912bba4b375df26b8bd896d')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '21908a42a5b3ab02d910acba6322b0c5')),
      ('fn_ctc_registru_anuleaza(uuid,bigint,text)', 'fn_ctc_registru_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '26b7e058fdf8256bf55475e87764d869')),
      ('fn_ctc_registru_scan(uuid,bigint,text)', 'fn_ctc_registru_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a52aa4353cf7ccb5ea21249f4c7d3e3e')),
      ('fn_ctc_registru_avanseaza(uuid,bigint,text)', 'fn_ctc_registru_avanseaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd68d67c72d3978d7fe2cca81b72f22b5')),
      ('fn_ctc_registru_bifa(uuid,bigint,text,integer,text,date)', 'fn_ctc_registru_bifa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2cdc7288e22a62ecf410d54ba22ff296')),
      ('fn_ctc_registru_bifa_retrage(uuid,bigint,text)', 'fn_ctc_registru_bifa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '8daf657cecd4be64037861a6a7cee511')),
      ('fn_ctc_registru_serie_istorica(uuid,bigint,text,text,text)', 'fn_ctc_registru_serie_istorica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '789064109a3b024e9ae29c1729f1a8b0')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '15e0a8fc685afd90e53a93ed2be0c69a')),
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bf50869744311117b0eb7f0d473bfb64'))
      -- <<< DETALII 20270123a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270123a revenire: starea nu e cea din 20270123a (%: lipseste sau are supraincarcari)', r.nume;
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
      RAISE EXCEPTION '20270123a revenire: starea nu e cea din 20270123a (%): %', r.nume, v_rau;
    END IF;
    -- nimic din afara migrării nu depinde de funcție (catalog: doar obiectele migrării; apeluri textuale în alte funcții)
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure(r.fn) AND d.deptype = 'n'
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid IN (
                            to_regclass('public.ctc_registru_serii'), to_regclass('public.ctc_registru_documente'), to_regclass('public.ctc_registru_semnaturi'),
                            to_regclass('public.ctc_registru_intentii')) OR (tg.tgrelid = 'public.ctc_documente_carte'::regclass AND tg.tgname = 'trg_ctc_doc_sursa_garda')))
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid IN (
                            to_regclass('public.ctc_registru_serii'), to_regclass('public.ctc_registru_documente'), to_regclass('public.ctc_registru_semnaturi'),
                            to_regclass('public.ctc_registru_intentii'))))
                 AND NOT (d.classid = 'pg_rewrite'::regclass AND d.objid IN (SELECT rw.oid FROM pg_rewrite rw WHERE rw.ev_class = to_regclass('public.v_ctc_registru')))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_proprii))))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270123a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
END $stare$;

-- ordinea inversă a migrării: garda surselor și coloana de pe ctc_documente_carte (CHECK-urile 20260930h refăcute), view-ul, RPC-urile care întorc
-- tipul-rând al unui tabel nou, tabelele (copiii întâi), apoi restul funcțiilor
DROP POLICY ctc_documente_carte_surse_noi_r ON public.ctc_documente_carte;
DROP TRIGGER trg_ctc_doc_sursa_garda ON public.ctc_documente_carte;
DROP FUNCTION public.fn_ctc_doc_sursa_garda();
DROP INDEX public.ctc_documente_carte_referinta_idx;
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_doc_sursa_coerenta;
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_sursa_check;
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_fisier_bucket_check;
ALTER TABLE public.ctc_documente_carte DROP COLUMN referinta_id;
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_sursa_check CHECK (sursa IN ('upload','arhiva_comenzi'));
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_fisier_bucket_check CHECK (fisier_bucket IN ('ctc-documente','comenzi-furnizor'));
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_doc_sursa_coerenta CHECK (
    (sursa = 'upload' AND fisier_bucket = 'ctc-documente')
    OR (sursa = 'arhiva_comenzi' AND fisier_bucket = 'comenzi-furnizor')
  );
DROP VIEW public.v_ctc_registru;
DROP FUNCTION public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text);
DROP FUNCTION public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text);
DROP FUNCTION public.fn_ctc_registru_bifa_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date);
DROP FUNCTION public.fn_ctc_registru_avanseaza(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_registru_anuleaza(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_registru_versiune_noua(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_registru_tipareste(uuid, bigint);
DROP FUNCTION public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean);
DROP FUNCTION public.fn_ctc_registru_aloca(bigint, bigint);
DROP TABLE public.ctc_registru_semnaturi;
DROP TABLE public.ctc_registru_documente;
DROP TABLE public.ctc_registru_serii;
DROP TABLE public.ctc_registru_intentii;
DROP FUNCTION public.fn_ctc_registru_intentie(uuid, text, text);
DROP FUNCTION public.fn_ctc_registru_refuz_stergere();
DROP FUNCTION public.fn_ctc_registru_intentie_garda();
DROP FUNCTION public.fn_ctc_registru_semn_garda();
DROP FUNCTION public.fn_ctc_registru_doc_garda();
DROP FUNCTION public.fn_ctc_registru_serie_garda();
DROP FUNCTION public.fn_ctc_registru_cheie_serie(text, text, text);
DROP FUNCTION public.fn_ctc_registru_tranzitie_permisa(text, text);
DROP FUNCTION public.fn_ctc_registru_optiuni();

DO $post$
DECLARE v_rau text; r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'ctc\_registru%' OR c.relname = 'v_ctc_registru'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_registru%' OR p.proname = 'fn_ctc_doc_sursa_garda'))
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'ctc\_registru%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_registru%' OR tg.tgname = 'trg_ctc_doc_sursa_garda')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270123a revenire post: au ramas obiecte';
  END IF;
  -- ctc_documente_carte: EXACT ca în 20260930h (CHECK-urile surselor, trigger-ul updated_at)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_documente_carte_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text])))'),
      ('ctc_documente_carte_fisier_bucket_check', 'CHECK ((fisier_bucket = ANY (ARRAY[''ctc-documente''::text, ''comenzi-furnizor''::text])))'),
      ('ctc_doc_sursa_coerenta', 'CHECK ((((sursa = ''upload''::text) AND (fisier_bucket = ''ctc-documente''::text)) OR ((sursa = ''arhiva_comenzi''::text) AND (fisier_bucket = ''comenzi-furnizor''::text))))')
    ) v(nume, def) LOOP
    IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.conname = r.nume AND k.contype = 'c' AND k.convalidated)
       IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION '20270123a revenire post: CHECK-ul ctc_documente_carte.% nu e cel din 20260930h', r.nume;
    END IF;
  END LOOP;
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_updated_at' THEN RAISE EXCEPTION '20270123a revenire post: triggerele ctc_documente_carte: %', v_rau; END IF;
  SELECT string_agg(polname::text || ':' || polcmd::text || ':' || CASE WHEN polpermissive THEN 'p' ELSE 'r' END, ', ' ORDER BY polname::text) INTO v_rau
    FROM pg_policy WHERE polrelid = 'public.ctc_documente_carte'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_delete:d:p, ctc_documente_carte_insert:a:p, ctc_documente_carte_select:r:p, ctc_documente_carte_update:w:p'
     OR (SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
                               || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
                               || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text))
           FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass) IS DISTINCT FROM '940e0b2f6c176c9188792baec41bb6df' THEN  -- POLITICI_DOC_VECHI_MD5_20270123a
    RAISE EXCEPTION '20270123a revenire post: politicile ctc_documente_carte: %', v_rau;
  END IF;
  -- S0a (20270122a) e încă acolo, neatinsă: tabelele ei și funcțiile chemate de registru
  IF to_regclass('public.ctc_carte_configuratii') IS NULL OR to_regclass('public.ctc_profil_pozitii') IS NULL
     OR to_regprocedure('public.fn_ctc_carte_drept(bigint, boolean)') IS NULL OR to_regprocedure('public.fn_ctc_config_optiuni()') IS NULL THEN
    RAISE EXCEPTION '20270123a revenire post: obiectele 20270122a (S0a) lipsesc';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270123a_ctc_registru_documente_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270123a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270123a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
