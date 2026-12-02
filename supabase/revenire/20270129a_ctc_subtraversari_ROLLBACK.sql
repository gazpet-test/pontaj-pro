-- Revenire 20270129a_ctc_subtraversari. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate EXACT ce a pus migrarea: cele 3 tabele ctc_subtraversari / ctc_subtraversari_intentii / ctc_subtraversari_istoric (cu politicile, trigger-ele,
--   indexurile, secvențele și FK-ul spre ctc_carti) și cele 8 funcții (v_proprii). Migrarea nu a schimbat obiecte existente (în afara trigger-elor interne
--   ale FK-ului pe ctc_carti, care pleacă odată cu tabelul); revenirea nu atinge S0a / S0b / S9a, Execuția, Izometria.
-- Refuz pe date (L14): orice rând în tabelele S6 = refuz, nimic schimbat (golirea e o decizie separată).
-- Starea EXACTĂ a migrării e verificată sub lock: tabelele (RLS, proprietar, drepturi, politica), detaliul celor 8 funcții, trigger-ele exacte, indexurile
--   și că nimic din afara migrării nu depinde de obiectele ei; altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — revenirea scoate doar obiectele ctc_subtravers* / fn_ctc_subtravers* (FK doar spre ctc_carti); nimic izo_* / executie_tronsoane
-- ORDINEA: întâi UI-ul (fila „Subtraversări”; fără BD ecranul arată „încă neactiv”), apoi această revenire. S9a / S0b / S0a se pot reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270129120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 3 tabele noi; ocupat = 55P03 imediat, nimic schimbat; ÎNAINTEA verificărilor de date (L14). DROP TABLE
--   ctc_subtraversari scoate și FK-ul spre ctc_carti (lock scurt pe ctc_carti, sub plafonul de 2000). Probe: scripts/pglite/test_ctc_subtraversari_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270129a_ctc_subtraversari_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270129a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270129a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270129a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270129a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270129a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_subtraversari') IS NULL OR to_regclass('public.ctc_subtraversari_intentii') IS NULL OR to_regclass('public.ctc_subtraversari_istoric') IS NULL THEN
    RAISE EXCEPTION '20270129a revenire: lipseste un tabel al migrarii; nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_subtraversari, public.ctc_subtraversari_intentii, public.ctc_subtraversari_istoric IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_date bigint; r record; v_are jsonb;
  -- funcțiile migrării, EXACT după nume (dependențele dintre ele sunt permise; orice altă funcție nu)
  v_proprii constant text[] := ARRAY['fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversare_garda', 'fn_ctc_subtraversare_intentie_garda',
                                     'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere', 'fn_ctc_subtraversare_intentie',
                                     'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
  v_tabele constant text[] := ARRAY['ctc_subtraversari', 'ctc_subtraversari_intentii', 'ctc_subtraversari_istoric'];
BEGIN
  -- date (L14): revenirea nu le pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_subtraversari) + (SELECT count(*) FROM public.ctc_subtraversari_intentii) + (SELECT count(*) FROM public.ctc_subtraversari_istoric)
    INTO v_date;
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270129a revenire: exista % randuri in tabelele S6 (subtraversari / chei / istoric); golirea lor e o decizie separata; nimic schimbat', v_date;
  END IF;
  -- tabelele: RLS, proprietar, drepturi, politica (ca postcondiția migrării)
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
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r'
                        AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                        AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270129a revenire: starea nu e cea din 20270129a (tabelul %: RLS / proprietar / drepturi / politica)', r.t;
    END IF;
  END LOOP;
  -- nimic străin nu depinde de tabelele noi (FK-uri din alte tabele, view-uri); FK-urile tabelelor noi = EXACT cele două livrate
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     -- review r1 P2-2: definițiile COMPLETE (coloane, țintă, acțiuni, validare, deferrable), nu doar perechea de tabele
     OR (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ': ' || pg_get_constraintdef(k.oid) || ' ' || k.convalidated::text || '/' || k.condeferrable::text,
                           ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.contype = 'f' AND k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
        IS DISTINCT FROM 'ctc_subtraversari.ctc_subtraversari_carte_id_fkey: FOREIGN KEY (carte_id) REFERENCES ctc_carti(id) true/false | '
                         'ctc_subtraversari_istoric.ctc_subtraversari_istoric_subtraversare_id_fkey: FOREIGN KEY (subtraversare_id) REFERENCES ctc_subtraversari(id) true/false' THEN
    RAISE EXCEPTION '20270129a revenire: alte obiecte (FK / view) depind de tabelele migrarii sau FK-urile lor nu sunt cele livrate; nimic schimbat';
  END IF;
  -- review r1 P2-3: o funcție străină care numește un tabel S6 în corp (dependență pe care catalogul nu o înregistrează) = refuz, nimic schimbat
  SELECT string_agg(DISTINCT p.oid::regprocedure::text, ', ') INTO v_rau FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
     AND p.prosrc ~* '[[:<:]]ctc_subtraversari(_intentii|_istoric)?[[:>:]]';
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270129a revenire: functii din afara migrarii numesc tabelele S6: %; nimic schimbat', v_rau;
  END IF;
  -- trigger-ele exacte ale tabelelor noi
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
      RAISE EXCEPTION '20270129a revenire: trigger-ul %.% nu e cel din 20270129a', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 9 THEN
    RAISE EXCEPTION '20270129a revenire: alte trigger-e pe tabelele migrarii';
  END IF;
  -- indexurile EXACTE ale tabelelor noi
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
       WHERE i.indrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     IS DISTINCT FROM 'CREATE INDEX ctc_subtraversari_carte_ix ON public.ctc_subtraversari USING btree (carte_id, km_start_m, id) | CREATE INDEX ctc_subtraversari_istoric_rand_ix ON public.ctc_subtraversari_istoric USING btree (subtraversare_id, id) | CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari USING btree (carte_id, cod) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_subtraversari_intentii_pkey ON public.ctc_subtraversari_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_subtraversari_istoric_pkey ON public.ctc_subtraversari_istoric USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_pkey ON public.ctc_subtraversari USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari USING btree (unitate_id) WHERE ((stare = ''activa''::text) AND (unitate_id IS NOT NULL))' THEN  -- INDEXURI_20270129a
    RAISE EXCEPTION '20270129a revenire: indexurile tabelelor S6 nu sunt cele livrate';
  END IF;
  -- detaliul livrat al funcțiilor, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270129a (generate de scripts/pglite/test_ctc_subtraversari_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd46b51166fe4ae8ed9c92054765fb687')),
      ('fn_ctc_subtraversare_garda()', 'fn_ctc_subtraversare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '92c12e8f269fa5e3e9e2ad69dfda0b67')),
      ('fn_ctc_subtraversare_intentie_garda()', 'fn_ctc_subtraversare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_subtraversare_istoric_scrie()', 'fn_ctc_subtraversare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '694edc21412339db2b6dd341e2db3491')),
      ('fn_ctc_subtraversare_refuz_stergere()', 'fn_ctc_subtraversare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '063fd446d26625f313c6667de57b8833')),
      ('fn_ctc_subtraversare_intentie(uuid,text,text)', 'fn_ctc_subtraversare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'eacbda5cad7ae27246c078f3ad9ddc40')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,text,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3dfcd63cdbfbcd9eab3ecde2ed12b323')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618'))
      -- <<< DETALII 20270129a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270129a revenire: starea nu e cea din 20270129a (%: lipseste sau are supraincarcari)', r.nume;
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
      RAISE EXCEPTION '20270129a revenire: starea nu e cea din 20270129a (%): %', r.nume, v_rau;
    END IF;
    -- nimic din afara migrării nu depinde de funcție (catalog: doar obiectele migrării; apeluri textuale în alte funcții, fără deosebire de majuscule —
    -- identificatorii fără ghilimele se normalizează, deci PUBLIC.FN_CTC_… cheamă aceeași funcție; review r2 P2)
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure(r.fn) AND d.deptype = 'n'
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT p.oid FROM pg_policy p WHERE p.polrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_proprii))))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                     AND p.prosrc ~* ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270129a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
END $stare$;

-- ordinea inversă a migrării: RPC-urile care întorc tipul-rând al tabelului, tabelele (copiii întâi), apoi restul funcțiilor (lista CHECK-urilor la urmă)
DROP FUNCTION public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text);
DROP FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text);
DROP TABLE public.ctc_subtraversari_istoric;
DROP TABLE public.ctc_subtraversari_intentii;
DROP TABLE public.ctc_subtraversari;
DROP FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text);
DROP FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
DROP FUNCTION public.fn_ctc_subtraversare_istoric_scrie();
DROP FUNCTION public.fn_ctc_subtraversare_intentie_garda();
DROP FUNCTION public.fn_ctc_subtraversare_garda();
DROP FUNCTION public.fn_ctc_subtraversari_optiuni();

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\_subtravers%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_subtravers%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_subtravers%') THEN
    RAISE EXCEPTION '20270129a revenire post: au ramas obiecte';
  END IF;
  -- ctc_carti: fără FK-uri rămase dinspre tabelele S6; trigger-ul S0a încă acolo
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = 'public.ctc_carti'::regclass AND k.conname LIKE 'ctc\_subtravers%')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_carti'::regclass AND tg.tgname = 'trg_ctc_carti_proiect_inghetat' AND NOT tg.tgisinternal) THEN
    RAISE EXCEPTION '20270129a revenire post: ctc_carti nu e in starea de dinainte (FK ramas / trigger-ul S0a lipsa)';
  END IF;
  -- S9a (20270126a) și S0a (20270122a) sunt încă acolo, neatinse
  IF to_regclass('public.ctc_sudura_executii') IS NULL OR to_regclass('public.ctc_carte_unitati') IS NULL
     OR to_regprocedure('public.fn_ctc_carte_drept(bigint, boolean)') IS NULL THEN
    RAISE EXCEPTION '20270129a revenire post: obiectele S0a / S9a lipsesc';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270129a_ctc_subtraversari_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270129a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270129a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
