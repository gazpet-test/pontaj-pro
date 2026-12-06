-- Revenire 20270209a_wa_continuitate. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270209a: vederea v_wa_fire_rezumat, cele 5 tabele wa_* (cu trigger-ele, politicile, indexurile, cheile lor), cele 18 funcții wa_* din public,
--   cele 12 funcții din schema wa, schema wa și rolul wa_colector (cu setările lui). Nu atinge employees / profiles (FK-ul dispare cu tabelul).
-- Refuz pe date (L14), nimic schimbat: ORICE rând în wa_contacte / wa_fire / wa_mesaje / wa_trimiteri / wa_colectari (contactele sunt configurare a owner-ului, restul
--   istoric: se exportă și se decide separat); starea nu e EXACT cea livrată (inventarul funcțiilor + detaliul fiecăreia — corp, DEFINER, proprietar, ACL —, structura
--   tabelelor, politicile, trigger-ele, definiția vederii: o migrare ulterioară se revine întâi ea); alte obiecte depind de tabelele / funcțiile / rolul wa.
-- Dacă rolul a primit o parolă (LOGIN) după aplicare, DROP ROLE o scoate și pe ea: conexiunile scripturilor de pe server trebuie oprite ÎNAINTE (altfel DROP ROLE
--   refuză cât rolul are sesiuni deschise: 55006, nimic schimbat).
-- IZO_PORTI: neatins — revenirea atinge doar obiectele wa_* / schema wa / rolul wa_colector; nimic izo_* / executie_* / storage / profiles; niciun GRANT pe public.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270209a_wa_continuitate_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270209120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 5 tabele (copiii întâi), SHARE ROW EXCLUSIVE NOWAIT pe employees (FK-ul scos), ÎNAINTEA verificărilor de date; ocupat = 55P03
--   imediat, nimic schimbat. Probe: scripts/pglite/test_wa_continuitate_local.mjs (aplicare → revenire → starea inițială EXACT → reaplicare; refuzurile).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270209a_wa_continuitate_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270209a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270209a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270209a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270209a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270209a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wa_colector') OR to_regnamespace('wa') IS NULL
     OR to_regclass('public.wa_contacte') IS NULL OR to_regclass('public.wa_fire') IS NULL OR to_regclass('public.wa_mesaje') IS NULL OR to_regclass('public.wa_trimiteri') IS NULL
     OR to_regclass('public.wa_colectari') IS NULL OR to_regclass('public.v_wa_fire_rezumat') IS NULL OR to_regprocedure('wa.srv_lista_alba()') IS NULL THEN
    RAISE EXCEPTION '20270209a revenire: migrarea 20270209a nu e aplicata (rolul / schema / tabelele / functiile lipsesc); nimic schimbat';
  END IF;
  -- rolul nu are sesiuni deschise (DROP ROLE ar refuza după ce am șters restul; verificăm înainte de orice)
  IF EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.usename = 'wa_colector') THEN
    RAISE EXCEPTION '20270209a revenire: rolul wa_colector are sesiuni deschise (opreste scripturile de pe server intai); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.wa_trimiteri, public.wa_mesaje, public.wa_colectari, public.wa_fire, public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- definiția LIVRATĂ a vederii (textul din migrare), ca vedere temporară: deparsarea ei pe ACEST server se compară cu deparsarea vederii din bază (tiparul 20270206a)
CREATE TEMP VIEW rev_20270209a_vedere_livrata AS
  SELECT f.id, f.contact_id, c.employee_id, c.eticheta_wa, c.activ AS contact_activ, f.cont, f.tema, f.acord_text, f.acord_referinta, f.intrebare_deschisa, f.intrebare_la,
         f.promisiuni, f.termen_revenire, f.stare, f.inchis_la, f.rezumat_decizii, f.continut_sters_la, f.versiune, f.creat_la, f.actualizat_la,
         (SELECT max(m.ora_mesaj) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'trimis') AS ultimul_trimis_la,
         (SELECT max(m.ora_mesaj) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'primit') AS ultimul_primit_la,
         (SELECT count(*) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'primit' AND m.prelucrat_la IS NULL) AS mesaje_neprelucrate,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare = 'incert') AS trimiteri_incerte,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare IN ('queued', 'sending', 'dry_run_ok')) AS trimiteri_in_curs,
         (f.stare <> 'inchis' AND f.termen_revenire IS NOT NULL AND f.termen_revenire < now()) AS termen_depasit,
         (f.stare = 'asteapta' AND f.intrebare_la IS NOT NULL AND f.intrebare_la < now() - interval '3 days') AS asteapta_de_mult,
         k.ultima_reusita_la AS colectare_reusita_la, k.gol_semnalat_la AS colectare_gol_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id
    LEFT JOIN public.wa_colectari k ON k.contact_id = f.contact_id AND k.cont = f.cont;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_col text; v_cst text; v_idx text; v_n bigint;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- refuz pe date: niciun rând în tabelele noi (contactele = configurarea owner-ului; firele / mesajele / trimiterile / progresul = istoric)
  SELECT (SELECT count(*) FROM public.wa_contacte) + (SELECT count(*) FROM public.wa_fire) + (SELECT count(*) FROM public.wa_mesaje) + (SELECT count(*) FROM public.wa_trimiteri) + (SELECT count(*) FROM public.wa_colectari) INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270209a revenire: exista % randuri in tabelele wa_* (contacte / fire / mesaje / trimiteri / progres): se exporta si se decide separat; nimic schimbat', v_n;
  END IF;
  -- inventarul EXACT al funcțiilor (18 în public, 12 în wa) + detaliul livrat al fiecăreia, câmp cu câmp; o singură supraîncărcare fiecare
  IF (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%')
     IS DISTINCT FROM 'wa_apelant_owner,wa_colectari_garda,wa_contacte_garda,wa_e_owner,wa_fire_garda,wa_mesaje_garda,wa_noapte,wa_norm_numar,wa_op,wa_owner_curatare_retentie,wa_owner_mesaj_prelucrat,wa_owner_trimitere_pune,wa_owner_trimitere_rezolva,wa_refuz,wa_text_canonic,wa_text_hash,wa_tranzitie_permisa,wa_trimiteri_garda'
     OR (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace)
        IS DISTINCT FROM 'curatare_retentie,refuz_json,srv_colectare_stare,srv_curatare_retentie,srv_fir_actualizeaza,srv_fir_deschide,srv_lista_alba,srv_mesaje_scrie,srv_trimitere_marcheaza,srv_trimitere_preia,srv_trimitere_pune,trimitere_pune_intern' THEN
    RAISE EXCEPTION '20270209a revenire: inventarul functiilor wa nu e cel livrat (o migrare ulterioara se revine intai); nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270209a (generate de scripts/pglite/test_wa_continuitate_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('wa.curatare_retentie(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '5c5909d10c45272c7bf48829cf116c3f', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.refuz_json(text,text)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', '0d23b8d4a4d011e9d1a93db726015ab9', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_colectare_stare(bigint,text,text,timestamp with time zone,boolean,boolean,text)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '53df0647dce01e3e077fd0303dcf1752', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_curatare_retentie(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '34bf5c57ee9ff60ef43e0d3eef0e9933', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_fir_actualizeaza(bigint,integer,jsonb)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '26e45f195d01a44c41439808822f1e5f', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_fir_deschide(bigint,text,text,text,text,text,text,timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '04fd8c47a3654d7956e89e247e575f59', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_lista_alba()', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 's', 'corp_md5', '04a01a8fa6658279e79d21831a8c0ec3', 'intoarce', 'TABLE(contact_id bigint, cont text, employee_id integer, eticheta_wa text, numar text, fire_deschise bigint, reper_cheie text, reper_ora timestamp with time zone, ultima_reusita_la timestamp with time zone, gol_semnalat_la timestamp with time zone)', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_mesaje_scrie(bigint,text,jsonb)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'a4f0cce8173eee00b95e11b2ddc2ccc6', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_trimitere_marcheaza(uuid,integer,text,text,timestamp with time zone,text)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '3816449f2d7a6a2cad333871b6027ad3', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_trimitere_preia(uuid,text,integer,text,timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'fa3aa52edc21e5636d52f81befc40c5a', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_trimitere_pune(uuid,text,bigint,bigint,text)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '8053644ba1f7bca52651f2edcd7da80a', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.trimitere_pune_intern(uuid,text,bigint,bigint,text,text,uuid)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'd47ed89d8319a96ccf7a3438620f177c', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_apelant_owner()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 's', 'corp_md5', '069d2b7acd48174bc5aacc60ffd22194', 'intoarce', 'uuid', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_colectari_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '749eb1b3e47b207b7dcb89af18ef703a', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_contacte_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '657c812f009b530317b2a69649aeccea', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_e_owner()', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'true', 'volatil', 's', 'corp_md5', 'd08616a016f2f9721bfe4acacfb0b6cf', 'intoarce', 'boolean', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_fire_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '5caad816f67185f9d4049cd25d8a2195', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_mesaje_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '6685eb26d07c0a98aaa953a4b4828c57', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_noapte(timestamp with time zone)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 's', 'corp_md5', '8ff79b3d5d60a08103112df9df27e4f3', 'intoarce', 'boolean', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_norm_numar(text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', 'a8b8ff8bc02db2b1f2d12000f6e4689c', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_op()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 's', 'corp_md5', '0eefd5f5b1803d6b7b56b09ccb258e7b', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_curatare_retentie()', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'da5f234173b83c5d77826aec7fc7086f', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_mesaj_prelucrat(bigint,bigint)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '11e3e14217ea7acf1d2e7f415f33ead6', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_trimitere_pune(uuid,text,bigint,bigint,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'b1fca1e63dd2589c980863be9852e41e', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_trimitere_rezolva(bigint,text,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'e4a1d5a53f561b602cda2b85bbeecdbe', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_refuz()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '7f26154e3660fd7a93180fb44d566622', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_text_canonic(text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', '7fb1124f7cad757e4d2b2eb6039a0534', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_text_hash(text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', 'a1af82b60bba26441640de36f3afa32c', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_tranzitie_permisa(text,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', '3ec29a1e37f885a34f85d3f2345e80d6', 'intoarce', 'boolean', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_trimiteri_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '8940f0e65570ad0fefd101f1bb90ce85', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres'))
      -- <<< DETALII 20270209a
    ) v(fn, livrat) LOOP
    IF to_regprocedure(r.fn) IS NULL THEN RAISE EXCEPTION '20270209a revenire: functia % lipseste; nimic schimbat', r.fn; END IF;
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
      RAISE EXCEPTION '20270209a revenire: starea nu e cea din 20270209a (%): %; nimic schimbat', r.fn, v_rau;
    END IF;
  END LOOP;
  -- structura EXACTĂ a tabelelor (coloanele: tip / NOT NULL / default, în ordine; constrângerile: nume + fel, fără NOT NULL de tip 'n' — PG 17 vs 18; indexurile: nume)
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270209a (generate de scripts/pglite/test_wa_continuitate_local.mjs --scrie-detalii)
      ('wa_colectari', 'contact_id:bigint:true:-,cont:text:true:-,reper_cheie:text:false:-,reper_ora:timestamp with time zone:false:-,ultima_colectare_la:timestamp with time zone:true:now(),ultima_reusita_la:timestamp with time zone:false:-,gol_semnalat_la:timestamp with time zone:false:-,gol_nota:text:false:-,ultimul_rezultat:text:false:-', 'wa_colectari_cont_ck:c,wa_colectari_contact_fk:f,wa_colectari_gol_nota_ck:c,wa_colectari_pk:p,wa_colectari_reper_ck:c,wa_colectari_reper_ora_ck:c,wa_colectari_rezultat_ck:c', 'wa_colectari_pk'),
      ('wa_contacte', 'id:bigint:true:-,employee_id:integer:true:-,numar:text:true:-,eticheta_wa:text:true:-,activ:boolean:true:true,nota:text:false:-,versiune:integer:true:1,creat_de:uuid:false:-,creat_la:timestamp with time zone:true:now(),actualizat_de:uuid:false:-,actualizat_la:timestamp with time zone:true:now()', 'wa_contacte_employee_fk:f,wa_contacte_eticheta_ck:c,wa_contacte_nota_ck:c,wa_contacte_numar_ck:c,wa_contacte_numar_uq:u,wa_contacte_pkey:p,wa_contacte_versiune_ck:c', 'wa_contacte_employee_idx,wa_contacte_numar_uq,wa_contacte_pkey'),
      ('wa_fire', 'id:bigint:true:-,contact_id:bigint:true:-,cont:text:true:-,tema:text:true:-,acord_text:text:false:-,acord_referinta:text:false:-,intrebare_deschisa:text:false:-,intrebare_la:timestamp with time zone:false:-,promisiuni:text:false:-,termen_revenire:timestamp with time zone:false:-,stare:text:true:''deschis''::text,inchis_la:timestamp with time zone:false:-,rezumat_decizii:text:false:-,continut_sters_la:timestamp with time zone:false:-,versiune:integer:true:1,creat_de:uuid:false:-,creat_la:timestamp with time zone:true:now(),actualizat_de:uuid:false:-,actualizat_la:timestamp with time zone:true:now()', 'wa_fire_acord_ref_ck:c,wa_fire_acord_text_ck:c,wa_fire_cont_ck:c,wa_fire_contact_fk:f,wa_fire_inchis_ck:c,wa_fire_intrebare_ck:c,wa_fire_intrebare_la_ck:c,wa_fire_pkey:p,wa_fire_promisiuni_ck:c,wa_fire_rezumat_ck:c,wa_fire_stare_ck:c,wa_fire_sters_ck:c,wa_fire_tema_ck:c,wa_fire_versiune_ck:c', 'wa_fire_contact_idx,wa_fire_deschis_uq,wa_fire_pkey,wa_fire_termen_idx'),
      ('wa_mesaje', 'id:bigint:true:-,contact_id:bigint:true:-,cont:text:true:-,fir_id:bigint:false:-,directie:text:true:-,tip:text:true:''text''::text,ora_mesaj:timestamp with time zone:true:-,text:text:false:-,atasament_ref:text:false:-,cheie_sursa:text:true:-,colectat_la:timestamp with time zone:true:now(),colectat_de:text:true:-,prelucrat_la:timestamp with time zone:false:-,prelucrat_de:uuid:false:-,sters_la:timestamp with time zone:false:-', 'wa_mesaje_atasament_ck:c,wa_mesaje_cheie_ck:c,wa_mesaje_cheie_uq:u,wa_mesaje_colectat_de_ck:c,wa_mesaje_cont_ck:c,wa_mesaje_contact_fk:f,wa_mesaje_directie_ck:c,wa_mesaje_fir_fk:f,wa_mesaje_pkey:p,wa_mesaje_prelucrat_ck:c,wa_mesaje_sters_ck:c,wa_mesaje_text_ck:c,wa_mesaje_tip_ck:c', 'wa_mesaje_cheie_uq,wa_mesaje_contact_idx,wa_mesaje_fir_idx,wa_mesaje_neprelucrate_idx,wa_mesaje_pkey'),
      ('wa_trimiteri', 'id:bigint:true:-,cheie_idempotenta:uuid:true:-,cont:text:true:-,contact_id:bigint:true:-,fir_id:bigint:false:-,text:text:false:-,text_hash:text:true:-,stare:text:true:''queued''::text,lacat_pana:timestamp with time zone:false:-,lacat_generatie:integer:true:0,lacat_de:text:false:-,noapte_acord:text:false:-,rezultat:text:false:-,trimis_la:timestamp with time zone:false:-,mesaj_id:bigint:false:-,rezolvat_de:uuid:false:-,rezolvat_la:timestamp with time zone:false:-,rezolvare_nota:text:false:-,sters_la:timestamp with time zone:false:-,sursa:text:true:-,creat_de:uuid:false:-,creat_la:timestamp with time zone:true:now(),actualizat_la:timestamp with time zone:true:now()', 'wa_trimiteri_cheie_uq:u,wa_trimiteri_cont_ck:c,wa_trimiteri_contact_fk:f,wa_trimiteri_fir_fk:f,wa_trimiteri_generatie_ck:c,wa_trimiteri_hash_ck:c,wa_trimiteri_lacat_ck:c,wa_trimiteri_lacat_de_ck:c,wa_trimiteri_mesaj_ck:c,wa_trimiteri_mesaj_fk:f,wa_trimiteri_noapte_ck:c,wa_trimiteri_pkey:p,wa_trimiteri_rezolvare_ck:c,wa_trimiteri_rezolvat_ck:c,wa_trimiteri_rezultat_ck:c,wa_trimiteri_sent_ck:c,wa_trimiteri_stare_ck:c,wa_trimiteri_sursa_ck:c,wa_trimiteri_sursa_creat_ck:c,wa_trimiteri_text_ck:c,wa_trimiteri_text_prezent_ck:c', 'wa_trimiteri_cheie_uq,wa_trimiteri_contact_idx,wa_trimiteri_fir_idx,wa_trimiteri_pkey,wa_trimiteri_stare_idx')
      -- <<< STRUCTURA 20270209a
    ) v(t, coloane, constrangeri, indexuri) LOOP
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t) AND k.contype <> 'n';
    SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri THEN
      RAISE EXCEPTION '20270209a revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- politicile (9), trigger-ele (15), vederea (definiția deparsată pe același server + security_invoker), rolul (fără membri / apartenențe)
  IF (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text, ',' ORDER BY c.relname, p.polname COLLATE "C") FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'wa\_%')
     IS DISTINCT FROM 'wa_colectari.wa_colectari_owner_select:r,wa_contacte.wa_contacte_owner_insert:a,wa_contacte.wa_contacte_owner_select:r,wa_contacte.wa_contacte_owner_update:w,'
       || 'wa_fire.wa_fire_owner_insert:a,wa_fire.wa_fire_owner_select:r,wa_fire.wa_fire_owner_update:w,wa_mesaje.wa_mesaje_owner_select:r,wa_trimiteri.wa_trimiteri_owner_select:r'
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || (tg.tgqual IS NULL)::text, ',' ORDER BY tg.tgname COLLATE "C")
           FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgname LIKE 'trg\_wa\_%')
        IS DISTINCT FROM 'trg_wa_colectari_fara_stergere:wa_refuz():11:O:true,trg_wa_colectari_fara_truncate:wa_refuz():34:O:true,trg_wa_colectari_garda:wa_colectari_garda():23:O:true,'
          || 'trg_wa_contacte_fara_stergere:wa_refuz():11:O:true,trg_wa_contacte_fara_truncate:wa_refuz():34:O:true,trg_wa_contacte_garda:wa_contacte_garda():23:O:true,'
          || 'trg_wa_fire_fara_stergere:wa_refuz():11:O:true,trg_wa_fire_fara_truncate:wa_refuz():34:O:true,trg_wa_fire_garda:wa_fire_garda():23:O:true,'
          || 'trg_wa_mesaje_fara_stergere:wa_refuz():11:O:true,trg_wa_mesaje_fara_truncate:wa_refuz():34:O:true,trg_wa_mesaje_garda:wa_mesaje_garda():23:O:true,'
          || 'trg_wa_trimiteri_fara_stergere:wa_refuz():11:O:true,trg_wa_trimiteri_fara_truncate:wa_refuz():34:O:true,trg_wa_trimiteri_garda:wa_trimiteri_garda():23:O:true'
     OR pg_get_viewdef(to_regclass('public.v_wa_fire_rezumat')) IS DISTINCT FROM pg_get_viewdef(to_regclass('pg_temp.rev_20270209a_vedere_livrata'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_wa_fire_rezumat') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres' AND c.reloptions::text[] = ARRAY['security_invoker=on'])
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole OR m.member = 'wa_colector'::regrole) THEN
    RAISE EXCEPTION '20270209a revenire: politicile / trigger-ele / vederea / rolul nu sunt in starea livrata; nimic schimbat';
  END IF;
  -- nimic din afara 20270209a nu depinde de tabele (FK-uri străine, vederi), de funcții (catalog + apeluri textuale în alte funcții) sau de rol (obiecte deținute / drepturi)
  IF EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.contype = 'f' AND c.relname NOT LIKE 'wa\_%'
              AND k.confrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'wa\_%'))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid JOIN pg_class v ON v.oid = rw.ev_class
                 WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass AND v.relname NOT IN ('v_wa_fire_rezumat', 'rev_20270209a_vedere_livrata')
                   AND d.refobjid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'wa\_%'))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_proc p ON p.oid = d.refobjid WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
                 AND ((p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') OR p.pronamespace = 'wa'::regnamespace)
                 AND NOT (d.classid = 'pg_trigger'::regclass AND EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.oid = d.objid AND tg.tgname LIKE 'trg\_wa\_%'))
                 AND NOT (d.classid = 'pg_policy'::regclass AND EXISTS (SELECT 1 FROM pg_policy po WHERE po.oid = d.objid AND po.polname LIKE 'wa\_%'))
                 AND NOT (d.classid = 'pg_proc'::regclass AND EXISTS (SELECT 1 FROM pg_proc p2 WHERE p2.oid = d.objid AND ((p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'wa\_%') OR p2.pronamespace = 'wa'::regnamespace))))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'wa') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname LIKE 'wa\_%')
                   AND p.prosrc ~* '[[:<:]](wa\.(srv_|curatare_retentie|refuz_json|trimitere_pune_intern)|wa_(contacte|fire|mesaje|trimiteri|colectari|e_owner|norm_numar|text_hash|text_canonic|noapte|tranzitie_permisa|apelant_owner|owner_)|v_wa_fire_rezumat)')
     OR EXISTS (SELECT 1 FROM pg_shdepend sd JOIN pg_database db ON db.oid = sd.dbid WHERE sd.refclassid = 'pg_authid'::regclass AND sd.refobjid = 'wa_colector'::regrole AND db.datname = current_database()
                 AND NOT (sd.classid = 'pg_namespace'::regclass AND sd.objid = 'wa'::regnamespace)
                 AND NOT (sd.classid = 'pg_proc'::regclass AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = sd.objid AND p.pronamespace = 'wa'::regnamespace))) THEN
    RAISE EXCEPTION '20270209a revenire: alte obiecte depind de tabelele / functiile / rolul wa (FK-uri, vederi, apeluri, drepturi); nimic schimbat';
  END IF;
  -- vecinii (employees / profiles), recomparați în $post$: politici, trigger-e proprii, drepturi, rânduri
  PERFORM set_config('gazpet.wa_rev_vecini', (SELECT md5(coalesce(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
    || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles')), '-')
    || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
    || '#' || (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text, true);
END $stare$;

-- ordinea: vederea temporară a comparației (depinde de tabele), vederea, tabelele (copiii întâi; trigger-ele și politicile cad cu ele), funcțiile, schema, rolul
DROP VIEW pg_temp.rev_20270209a_vedere_livrata;
DROP VIEW public.v_wa_fire_rezumat;
DROP TABLE public.wa_trimiteri;
DROP TABLE public.wa_mesaje;
DROP TABLE public.wa_colectari;
DROP TABLE public.wa_fire;
DROP TABLE public.wa_contacte;
DROP FUNCTION public.wa_owner_trimitere_pune(uuid, text, bigint, bigint, text);
DROP FUNCTION public.wa_owner_trimitere_rezolva(bigint, text, text);
DROP FUNCTION public.wa_owner_mesaj_prelucrat(bigint, bigint);
DROP FUNCTION public.wa_owner_curatare_retentie();
DROP FUNCTION wa.srv_curatare_retentie(timestamptz);
DROP FUNCTION wa.curatare_retentie(timestamptz);
DROP FUNCTION wa.srv_fir_actualizeaza(bigint, integer, jsonb);
DROP FUNCTION wa.srv_fir_deschide(bigint, text, text, text, text, text, text, timestamptz);
DROP FUNCTION wa.srv_trimitere_marcheaza(uuid, integer, text, text, timestamptz, text);
DROP FUNCTION wa.srv_trimitere_preia(uuid, text, integer, text, timestamptz);
DROP FUNCTION wa.srv_trimitere_pune(uuid, text, bigint, bigint, text);
DROP FUNCTION wa.trimitere_pune_intern(uuid, text, bigint, bigint, text, text, uuid);
DROP FUNCTION wa.srv_colectare_stare(bigint, text, text, timestamptz, boolean, boolean, text);
DROP FUNCTION wa.srv_mesaje_scrie(bigint, text, jsonb);
DROP FUNCTION wa.srv_lista_alba();
DROP FUNCTION wa.refuz_json(text, text);
DROP FUNCTION public.wa_colectari_garda();
DROP FUNCTION public.wa_trimiteri_garda();
DROP FUNCTION public.wa_mesaje_garda();
DROP FUNCTION public.wa_fire_garda();
DROP FUNCTION public.wa_contacte_garda();
DROP FUNCTION public.wa_op();
DROP FUNCTION public.wa_refuz();
DROP FUNCTION public.wa_apelant_owner();
DROP FUNCTION public.wa_e_owner();
DROP FUNCTION public.wa_tranzitie_permisa(text, text);
DROP FUNCTION public.wa_noapte(timestamptz);
DROP FUNCTION public.wa_text_hash(text);
DROP FUNCTION public.wa_text_canonic(text);
DROP FUNCTION public.wa_norm_numar(text);
REVOKE ALL ON SCHEMA wa FROM wa_colector;
DROP SCHEMA wa;
DROP ROLE wa_colector;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wa_colector') OR to_regnamespace('wa') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'wa\_%' OR c.relname LIKE 'v\_wa\_%'))
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'wa\_%' OR t.typname LIKE 'v\_wa\_%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgname LIKE 'trg\_wa\_%')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'wa\_%')
     OR EXISTS (SELECT 1 FROM pg_db_role_setting s WHERE s.setrole <> 0 AND NOT EXISTS (SELECT 1 FROM pg_roles ro WHERE ro.oid = s.setrole)) THEN
    RAISE EXCEPTION '20270209a revenire: postconditie: au ramas obiecte wa (rol / schema / functii / tabele / tipuri / trigger-e / politici / setari)';
  END IF;
  IF (SELECT md5(coalesce(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
     || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles')), '-')
     || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
     || '#' || (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text
     IS DISTINCT FROM current_setting('gazpet.wa_rev_vecini') THEN
    RAISE EXCEPTION '20270209a revenire: postconditie: employees / profiles s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270209a_wa_continuitate_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270209a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270209a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
