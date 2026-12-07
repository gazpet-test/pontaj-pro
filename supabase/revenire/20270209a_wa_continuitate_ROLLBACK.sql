-- Revenire 20270209a_wa_continuitate. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270209a: vederea v_wa_fire_rezumat, cele 5 tabele wa_* (cu trigger-ele, politicile, indexurile, cheile lor), cele 18 funcții wa_* din public,
--   cele 16 funcții din schema wa, schema wa și rolul wa_colector (cu setările lui și cu apartenența implicită ADMIN a creatorului NOSUPERUSER, dacă există).
--   Nu atinge employees / profiles (FK-ul dispare cu tabelul).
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
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare IN ('queued', 'sending', 'dry_run_ok', 'expediere')) AS trimiteri_in_curs,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare IN ('sending', 'dry_run_ok', 'expediere') AND t.lacat_pana < now()) AS trimiteri_lacat_expirat,
         (f.stare <> 'inchis' AND f.termen_revenire IS NOT NULL AND f.termen_revenire < now()) AS termen_depasit,
         (f.stare = 'asteapta' AND f.intrebare_la IS NOT NULL AND f.intrebare_la < now() - interval '3 days') AS asteapta_de_mult,
         k.ultima_reusita_la AS colectare_reusita_la, k.gol_semnalat_la AS colectare_gol_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id
    LEFT JOIN public.wa_colectari k ON k.contact_id = f.contact_id AND k.cont = f.cont;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_col text; v_cst text; v_idx text; v_pol text; v_acl text; v_rls text; v_n bigint;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- refuz pe date: niciun rând în tabelele noi (contactele = configurarea owner-ului; firele / mesajele / trimiterile / progresul = istoric)
  SELECT (SELECT count(*) FROM public.wa_contacte) + (SELECT count(*) FROM public.wa_fire) + (SELECT count(*) FROM public.wa_mesaje) + (SELECT count(*) FROM public.wa_trimiteri) + (SELECT count(*) FROM public.wa_colectari) INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270209a revenire: exista % randuri in tabelele wa_* (contacte / fire / mesaje / trimiteri / progres): se exporta si se decide separat; nimic schimbat', v_n;
  END IF;
  -- inventarul EXACT al funcțiilor (18 în public, 16 în wa) + detaliul livrat al fiecăreia, câmp cu câmp; o singură supraîncărcare fiecare
  IF (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%')
     IS DISTINCT FROM 'wa_apelant_owner,wa_colectari_garda,wa_contacte_garda,wa_e_owner,wa_fire_garda,wa_mesaje_garda,wa_noapte,wa_norm_numar,wa_op,wa_owner_curatare_retentie,wa_owner_mesaj_prelucrat,wa_owner_trimitere_pune,wa_owner_trimitere_rezolva,wa_refuz,wa_text_canonic,wa_text_hash,wa_tranzitie_permisa,wa_trimiteri_garda'
     OR (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace)
        IS DISTINCT FROM 'curatare_retentie,lacate_expirate,owner_mesaj_prelucrat,owner_trimitere_rezolva,refuz_json,srv_colectare_stare,srv_curatare_retentie,srv_fir_actualizeaza,srv_fir_deschide,srv_lacate_expirate,srv_lista_alba,srv_mesaje_scrie,srv_trimitere_marcheaza,srv_trimitere_preia,srv_trimitere_pune,trimitere_pune_intern' THEN
    RAISE EXCEPTION '20270209a revenire: inventarul functiilor wa nu e cel livrat (o migrare ulterioara se revine intai); nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270209a (generate de scripts/pglite/test_wa_continuitate_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('wa.curatare_retentie(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'ae2de7ac74072f97e4a04f6157b54e25', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.lacate_expirate(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'b31c6ce4fde14f96ccae0320a7bc6df4', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.owner_mesaj_prelucrat(bigint,bigint)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '11e3e14217ea7acf1d2e7f415f33ead6', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.owner_trimitere_rezolva(bigint,text,text)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'e464b837357241bbf39a4030c5b4292e', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.refuz_json(text,text)', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', '0d23b8d4a4d011e9d1a93db726015ab9', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_colectare_stare(bigint,text,text,boolean,boolean,text)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '067fb99add2b52206827d8a82b872824', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_curatare_retentie(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '34bf5c57ee9ff60ef43e0d3eef0e9933', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_fir_actualizeaza(bigint,integer,jsonb)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '26e45f195d01a44c41439808822f1e5f', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_fir_deschide(bigint,text,text,text,text,text,text,timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '70b3a735ac40ab35fae931c21d8e6071', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_lacate_expirate(timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'eb562e680fd2732c5e893542652b5c6f', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_lista_alba()', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 's', 'corp_md5', '04a01a8fa6658279e79d21831a8c0ec3', 'intoarce', 'TABLE(contact_id bigint, cont text, employee_id integer, eticheta_wa text, numar text, fire_deschise bigint, reper_cheie text, reper_ora timestamp with time zone, ultima_reusita_la timestamp with time zone, gol_semnalat_la timestamp with time zone)', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_mesaje_scrie(bigint,text,jsonb)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'cf185f801222ee6a7495d53248b68b64', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_trimitere_marcheaza(uuid,integer,text,text,timestamp with time zone,text)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '7cc4902b56bc1dc74adc805f0e912ef5', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('wa.srv_trimitere_preia(uuid,text,integer,text,timestamp with time zone)', jsonb_build_object('acl', 'postgres:EXECUTE, wa_colector:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '713b1655c454600677ad7cf2b4d0adfc', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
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
      ('public.wa_owner_mesaj_prelucrat(bigint,bigint)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '3add5902817de3ad48ecbb9cf6775c5d', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_trimitere_pune(uuid,text,bigint,bigint,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', 'b1fca1e63dd2589c980863be9852e41e', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_owner_trimitere_rezolva(bigint,text,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'true', 'volatil', 'v', 'corp_md5', '0bf41c163378cdd5181bb6944a653b82', 'intoarce', 'jsonb', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_refuz()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', '7f26154e3660fd7a93180fb44d566622', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_text_canonic(text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', '3385166b3e604bb1b437252246bc53eb', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_text_hash(text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', 'a1af82b60bba26441640de36f3afa32c', 'intoarce', 'text', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_tranzitie_permisa(text,text)', jsonb_build_object('acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'sql', 'strict', 'false', 'definer', 'false', 'volatil', 'i', 'corp_md5', 'bd006f670559de15eb8ef289da21bed1', 'intoarce', 'boolean', 'leakproof', 'false', 'proprietar', 'postgres')),
      ('public.wa_trimiteri_garda()', jsonb_build_object('acl', 'postgres:EXECUTE', 'tip', 'f', 'config', 'search_path=public, pg_temp', 'limbaj', 'plpgsql', 'strict', 'false', 'definer', 'false', 'volatil', 'v', 'corp_md5', 'ba08bc32e662044cf3a76c62ea9ebcc3', 'intoarce', 'trigger', 'leakproof', 'false', 'proprietar', 'postgres'))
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
  -- structura EXACTĂ a tabelelor, pe DEFINIȚII (Jakarinos r1 P2-8): coloanele (tip / NOT NULL / default, în ordine), constrângerile (nume + fel + textul deparsat;
  -- fără NOT NULL de tip 'n' — PG 17 vs 18), indexurile (nume + definiția), politicile (nume, comandă, permisivă, roluri, USING, WITH CHECK), ACL-ul tabelului (sortat),
  -- RLS / FORCE. Un CHECK înlocuit sub același nume, o politică rescrisă sau un GRANT în plus = refuz.
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270209a (generate de scripts/pglite/test_wa_continuitate_local.mjs --scrie-detalii)
      ('wa_colectari', 'contact_id:bigint:true:-:-:-:-,cont:text:true:-:-:-:-,reper_cheie:text:false:-:-:-:-,reper_ora:timestamp with time zone:false:-:-:-:-,ultima_colectare_la:timestamp with time zone:true:now():-:-:-,ultima_reusita_la:timestamp with time zone:false:-:-:-:-,gol_semnalat_la:timestamp with time zone:false:-:-:-:-,gol_nota:text:false:-:-:-:-,ultimul_rezultat:text:false:-:-:-:-', 'wa_colectari_cont_ck:c:CHECK ((cont = ANY (ARRAY[''owner''::text, ''asistent''::text]))),wa_colectari_contact_fk:f:FOREIGN KEY (contact_id) REFERENCES wa_contacte(id) ON DELETE RESTRICT,wa_colectari_gol_nota_ck:c:CHECK (((gol_nota IS NULL) OR ((length(gol_nota) <= 300) AND (gol_nota !~ ''[[:cntrl:]]''::text)))),wa_colectari_pk:p:PRIMARY KEY (contact_id, cont),wa_colectari_reper_ck:c:CHECK (((reper_cheie IS NULL) OR (reper_cheie ~ ''^[A-Za-z0-9_@.:=+/-]{6,200}$''::text))),wa_colectari_reper_ora_ck:c:CHECK (((reper_cheie IS NULL) = (reper_ora IS NULL))),wa_colectari_rezultat_ck:c:CHECK (((ultimul_rezultat IS NULL) OR ((length(ultimul_rezultat) <= 300) AND (ultimul_rezultat !~ ''[[:cntrl:]]''::text))))', 'wa_colectari_pk:CREATE UNIQUE INDEX wa_colectari_pk ON public.wa_colectari USING btree (contact_id, cont)', 'wa_colectari_owner_select:r:true:{authenticated}:wa_e_owner():-', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'true:false'),
      ('wa_contacte', 'id:bigint:true:-:a:-:-,employee_id:integer:true:-:-:-:-,numar:text:true:-:-:-:-,eticheta_wa:text:true:-:-:-:-,activ:boolean:true:true:-:-:-,nota:text:false:-:-:-:-,versiune:integer:true:1:-:-:-,creat_de:uuid:false:-:-:-:-,creat_la:timestamp with time zone:true:now():-:-:-,actualizat_de:uuid:false:-:-:-:-,actualizat_la:timestamp with time zone:true:now():-:-:-', 'wa_contacte_employee_fk:f:FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,wa_contacte_eticheta_ck:c:CHECK (((eticheta_wa <> ''''::text) AND (length(eticheta_wa) <= 100) AND (eticheta_wa !~ ''[[:cntrl:]]''::text))),wa_contacte_nota_ck:c:CHECK (((nota IS NULL) OR (length(nota) <= 500))),wa_contacte_numar_ck:c:CHECK ((numar ~ ''^[1-9][0-9]{7,14}$''::text)),wa_contacte_numar_uq:u:UNIQUE (numar),wa_contacte_pkey:p:PRIMARY KEY (id),wa_contacte_versiune_ck:c:CHECK ((versiune >= 1))', 'wa_contacte_employee_idx:CREATE INDEX wa_contacte_employee_idx ON public.wa_contacte USING btree (employee_id),wa_contacte_numar_uq:CREATE UNIQUE INDEX wa_contacte_numar_uq ON public.wa_contacte USING btree (numar),wa_contacte_pkey:CREATE UNIQUE INDEX wa_contacte_pkey ON public.wa_contacte USING btree (id)', 'wa_contacte_owner_insert:a:true:{authenticated}:-:wa_e_owner(),wa_contacte_owner_select:r:true:{authenticated}:wa_e_owner():-,wa_contacte_owner_update:w:true:{authenticated}:wa_e_owner():wa_e_owner()', 'authenticated:INSERT, authenticated:SELECT, authenticated:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'true:false'),
      ('wa_fire', 'id:bigint:true:-:a:-:-,contact_id:bigint:true:-:-:-:-,cont:text:true:-:-:-:-,tema:text:true:-:-:-:-,acord_text:text:false:-:-:-:-,acord_referinta:text:false:-:-:-:-,intrebare_deschisa:text:false:-:-:-:-,intrebare_la:timestamp with time zone:false:-:-:-:-,promisiuni:text:false:-:-:-:-,termen_revenire:timestamp with time zone:false:-:-:-:-,stare:text:true:''deschis''::text:-:-:-,inchis_la:timestamp with time zone:false:-:-:-:-,rezumat_decizii:text:false:-:-:-:-,continut_sters_la:timestamp with time zone:false:-:-:-:-,versiune:integer:true:1:-:-:-,creat_de:uuid:false:-:-:-:-,creat_la:timestamp with time zone:true:now():-:-:-,actualizat_de:uuid:false:-:-:-:-,actualizat_la:timestamp with time zone:true:now():-:-:-', 'wa_fire_acord_ref_ck:c:CHECK (((acord_referinta IS NULL) OR ((length(acord_referinta) <= 200) AND (acord_referinta !~ ''[[:cntrl:]]''::text)))),wa_fire_acord_text_ck:c:CHECK (((acord_text IS NULL) OR (length(acord_text) <= 2000))),wa_fire_cont_ck:c:CHECK ((cont = ANY (ARRAY[''owner''::text, ''asistent''::text]))),wa_fire_contact_fk:f:FOREIGN KEY (contact_id) REFERENCES wa_contacte(id) ON DELETE RESTRICT,wa_fire_inchis_ck:c:CHECK (((stare = ''inchis''::text) = (inchis_la IS NOT NULL))),wa_fire_intrebare_ck:c:CHECK (((intrebare_deschisa IS NULL) OR (length(intrebare_deschisa) <= 2000))),wa_fire_intrebare_la_ck:c:CHECK (((intrebare_deschisa IS NULL) = (intrebare_la IS NULL))),wa_fire_pkey:p:PRIMARY KEY (id),wa_fire_promisiuni_ck:c:CHECK (((promisiuni IS NULL) OR (length(promisiuni) <= 2000))),wa_fire_rezumat_ck:c:CHECK (((rezumat_decizii IS NULL) OR (length(rezumat_decizii) <= 4000))),wa_fire_stare_ck:c:CHECK ((stare = ANY (ARRAY[''deschis''::text, ''asteapta''::text, ''inchis''::text]))),wa_fire_sters_ck:c:CHECK (((continut_sters_la IS NULL) OR (stare = ''inchis''::text))),wa_fire_tema_ck:c:CHECK (((tema <> ''''::text) AND (length(tema) <= 200) AND (tema !~ ''[[:cntrl:]]''::text))),wa_fire_versiune_ck:c:CHECK ((versiune >= 1))', 'wa_fire_contact_idx:CREATE INDEX wa_fire_contact_idx ON public.wa_fire USING btree (contact_id, cont),wa_fire_deschis_uq:CREATE UNIQUE INDEX wa_fire_deschis_uq ON public.wa_fire USING btree (contact_id, cont, lower(tema)) WHERE (stare <> ''inchis''::text),wa_fire_pkey:CREATE UNIQUE INDEX wa_fire_pkey ON public.wa_fire USING btree (id),wa_fire_termen_idx:CREATE INDEX wa_fire_termen_idx ON public.wa_fire USING btree (termen_revenire) WHERE (stare <> ''inchis''::text)', 'wa_fire_owner_insert:a:true:{authenticated}:-:wa_e_owner(),wa_fire_owner_select:r:true:{authenticated}:wa_e_owner():-,wa_fire_owner_update:w:true:{authenticated}:wa_e_owner():wa_e_owner()', 'authenticated:INSERT, authenticated:SELECT, authenticated:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'true:false'),
      ('wa_mesaje', 'id:bigint:true:-:a:-:-,contact_id:bigint:true:-:-:-:-,cont:text:true:-:-:-:-,fir_id:bigint:false:-:-:-:-,directie:text:true:-:-:-:-,tip:text:true:''text''::text:-:-:-,ora_mesaj:timestamp with time zone:true:-:-:-:-,text:text:false:-:-:-:-,atasament_ref:text:false:-:-:-:-,cheie_sursa:text:true:-:-:-:-,colectat_la:timestamp with time zone:true:now():-:-:-,colectat_de:text:true:-:-:-:-,prelucrat_la:timestamp with time zone:false:-:-:-:-,prelucrat_de:uuid:false:-:-:-:-,sters_la:timestamp with time zone:false:-:-:-:-', 'wa_mesaje_atasament_ck:c:CHECK (((atasament_ref IS NULL) OR ((length(atasament_ref) <= 300) AND (atasament_ref !~ ''[[:cntrl:]]''::text)))),wa_mesaje_cheie_ck:c:CHECK ((cheie_sursa ~ ''^[A-Za-z0-9_@.:=+/-]{6,200}$''::text)),wa_mesaje_cheie_uq:u:UNIQUE (cont, cheie_sursa),wa_mesaje_colectat_de_ck:c:CHECK ((colectat_de = ANY (ARRAY[''colector''::text, ''trimitere''::text, ''owner''::text]))),wa_mesaje_cont_ck:c:CHECK ((cont = ANY (ARRAY[''owner''::text, ''asistent''::text]))),wa_mesaje_contact_fk:f:FOREIGN KEY (contact_id) REFERENCES wa_contacte(id) ON DELETE RESTRICT,wa_mesaje_directie_ck:c:CHECK ((directie = ANY (ARRAY[''trimis''::text, ''primit''::text]))),wa_mesaje_fir_fk:f:FOREIGN KEY (fir_id) REFERENCES wa_fire(id) ON DELETE RESTRICT,wa_mesaje_pkey:p:PRIMARY KEY (id),wa_mesaje_prelucrat_ck:c:CHECK ((((prelucrat_la IS NULL) = (prelucrat_de IS NULL)) OR (colectat_de = ''trimitere''::text))),wa_mesaje_sters_ck:c:CHECK (((sters_la IS NULL) OR ((text IS NULL) AND (atasament_ref IS NULL)))),wa_mesaje_text_ck:c:CHECK (((text IS NULL) OR (length(text) <= 20000))),wa_mesaje_tip_ck:c:CHECK ((tip = ANY (ARRAY[''text''::text, ''poza''::text, ''document''::text, ''vocal''::text, ''video''::text, ''sticker''::text, ''altul''::text])))', 'wa_mesaje_cheie_uq:CREATE UNIQUE INDEX wa_mesaje_cheie_uq ON public.wa_mesaje USING btree (cont, cheie_sursa),wa_mesaje_contact_idx:CREATE INDEX wa_mesaje_contact_idx ON public.wa_mesaje USING btree (contact_id, cont, ora_mesaj DESC),wa_mesaje_fir_idx:CREATE INDEX wa_mesaje_fir_idx ON public.wa_mesaje USING btree (fir_id, ora_mesaj),wa_mesaje_neprelucrate_idx:CREATE INDEX wa_mesaje_neprelucrate_idx ON public.wa_mesaje USING btree (colectat_la) WHERE ((prelucrat_la IS NULL) AND (directie = ''primit''::text)),wa_mesaje_pkey:CREATE UNIQUE INDEX wa_mesaje_pkey ON public.wa_mesaje USING btree (id)', 'wa_mesaje_owner_select:r:true:{authenticated}:wa_e_owner():-', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'true:false'),
      ('wa_trimiteri', 'id:bigint:true:-:a:-:-,cheie_idempotenta:uuid:true:-:-:-:-,cont:text:true:-:-:-:-,contact_id:bigint:true:-:-:-:-,fir_id:bigint:false:-:-:-:-,text:text:false:-:-:-:-,text_hash:text:true:-:-:-:-,stare:text:true:''queued''::text:-:-:-,lacat_pana:timestamp with time zone:false:-:-:-:-,lacat_generatie:integer:true:0:-:-:-,lacat_de:text:false:-:-:-:-,noapte_acord:text:false:-:-:-:-,rezultat:text:false:-:-:-:-,trimis_la:timestamp with time zone:false:-:-:-:-,mesaj_id:bigint:false:-:-:-:-,rezolvat_de:uuid:false:-:-:-:-,rezolvat_la:timestamp with time zone:false:-:-:-:-,rezolvare_nota:text:false:-:-:-:-,sters_la:timestamp with time zone:false:-:-:-:-,sursa:text:true:-:-:-:-,creat_de:uuid:false:-:-:-:-,creat_la:timestamp with time zone:true:now():-:-:-,actualizat_la:timestamp with time zone:true:now():-:-:-', 'wa_trimiteri_cheie_uq:u:UNIQUE (cheie_idempotenta),wa_trimiteri_cont_ck:c:CHECK ((cont = ANY (ARRAY[''owner''::text, ''asistent''::text]))),wa_trimiteri_contact_fk:f:FOREIGN KEY (contact_id) REFERENCES wa_contacte(id) ON DELETE RESTRICT,wa_trimiteri_fir_fk:f:FOREIGN KEY (fir_id) REFERENCES wa_fire(id) ON DELETE RESTRICT,wa_trimiteri_generatie_ck:c:CHECK ((lacat_generatie >= 0)),wa_trimiteri_hash_ck:c:CHECK ((text_hash ~ ''^[0-9a-f]{64}$''::text)),wa_trimiteri_lacat_ck:c:CHECK (((stare = ANY (ARRAY[''sending''::text, ''dry_run_ok''::text, ''expediere''::text])) = (lacat_pana IS NOT NULL))),wa_trimiteri_lacat_de_ck:c:CHECK (((lacat_de IS NULL) OR ((lacat_de <> ''''::text) AND (length(lacat_de) <= 120) AND (lacat_de !~ ''[[:cntrl:]]''::text)))),wa_trimiteri_mesaj_ck:c:CHECK (((mesaj_id IS NULL) OR (stare = ''sent''::text))),wa_trimiteri_mesaj_fk:f:FOREIGN KEY (mesaj_id) REFERENCES wa_mesaje(id) ON DELETE RESTRICT,wa_trimiteri_noapte_ck:c:CHECK (((noapte_acord IS NULL) OR (((length(noapte_acord) >= 8) AND (length(noapte_acord) <= 300)) AND (noapte_acord !~ ''[[:cntrl:]]''::text)))),wa_trimiteri_pkey:p:PRIMARY KEY (id),wa_trimiteri_rezolvare_ck:c:CHECK (((rezolvare_nota IS NULL) OR (length(rezolvare_nota) <= 500))),wa_trimiteri_rezolvat_ck:c:CHECK (((rezolvat_la IS NULL) = (rezolvat_de IS NULL))),wa_trimiteri_rezultat_ck:c:CHECK (((rezultat IS NULL) OR ((length(rezultat) <= 300) AND (rezultat !~ ''[[:cntrl:]]''::text)))),wa_trimiteri_sent_ck:c:CHECK (((stare = ''sent''::text) = (trimis_la IS NOT NULL))),wa_trimiteri_stare_ck:c:CHECK ((stare = ANY (ARRAY[''queued''::text, ''sending''::text, ''dry_run_ok''::text, ''expediere''::text, ''sent''::text, ''failed''::text, ''incert''::text]))),wa_trimiteri_sursa_ck:c:CHECK ((sursa = ANY (ARRAY[''server''::text, ''owner''::text]))),wa_trimiteri_sursa_creat_ck:c:CHECK (((sursa = ''owner''::text) = (creat_de IS NOT NULL))),wa_trimiteri_text_ck:c:CHECK (((text IS NULL) OR ((text <> ''''::text) AND (length(text) <= 4096)))),wa_trimiteri_text_prezent_ck:c:CHECK (((text IS NOT NULL) OR (sters_la IS NOT NULL)))', 'wa_trimiteri_cheie_uq:CREATE UNIQUE INDEX wa_trimiteri_cheie_uq ON public.wa_trimiteri USING btree (cheie_idempotenta),wa_trimiteri_contact_idx:CREATE INDEX wa_trimiteri_contact_idx ON public.wa_trimiteri USING btree (contact_id, cont),wa_trimiteri_fir_idx:CREATE INDEX wa_trimiteri_fir_idx ON public.wa_trimiteri USING btree (fir_id),wa_trimiteri_pkey:CREATE UNIQUE INDEX wa_trimiteri_pkey ON public.wa_trimiteri USING btree (id),wa_trimiteri_stare_idx:CREATE INDEX wa_trimiteri_stare_idx ON public.wa_trimiteri USING btree (stare, creat_la) WHERE (stare <> ALL (ARRAY[''sent''::text, ''failed''::text]))', 'wa_trimiteri_owner_select:r:true:{authenticated}:wa_e_owner():-', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'true:false'),
      ('(secvente)', 'wa_contacte_id_seq:postgres:postgres:SELECT,postgres:UPDATE,postgres:USAGE:wa_contacte.id:i:bigint/1/1/1/9223372036854775807/1/false,wa_fire_id_seq:postgres:postgres:SELECT,postgres:UPDATE,postgres:USAGE:wa_fire.id:i:bigint/1/1/1/9223372036854775807/1/false,wa_mesaje_id_seq:postgres:postgres:SELECT,postgres:UPDATE,postgres:USAGE:wa_mesaje.id:i:bigint/1/1/1/9223372036854775807/1/false,wa_trimiteri_id_seq:postgres:postgres:SELECT,postgres:UPDATE,postgres:USAGE:wa_trimiteri.id:i:bigint/1/1/1/9223372036854775807/1/false', '-', '-', '-', '-', '-')
      -- <<< STRUCTURA 20270209a
    ) v(t, coloane, constrangeri, indexuri, politici, acl, rls) LOOP
    IF r.t = '(secvente)' THEN
      -- secvențele identity: proprietar, ACL (sortat), coloana deținută (pg_depend); comparate ca un singur șir (Jakarinos r2 P2-5)
      SELECT string_agg(s.relname || ':' || pg_get_userbyid(s.relowner) || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                 SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d FROM aclexplode(coalesce(s.relacl, acldefault('s', s.relowner))) e) a), '-')
               || ':' || coalesce((SELECT t.relname || '.' || at.attname || ':' || dp.deptype::text FROM pg_depend dp JOIN pg_class t ON t.oid = dp.refobjid JOIN pg_attribute at ON at.attrelid = dp.refobjid AND at.attnum = dp.refobjsubid
                                    WHERE dp.classid = 'pg_class'::regclass AND dp.objid = s.oid AND dp.refclassid = 'pg_class'::regclass AND dp.deptype IN ('a', 'i') LIMIT 1), '-')
               -- parametrii structurali din pg_sequence: tip / start / pas / min / max / cache / ciclu (Jakarinos r3 P2-3: ALTER SEQUENCE … INCREMENT BY 2 = refuz)
               || ':' || coalesce((SELECT format_type(q.seqtypid, NULL) || '/' || q.seqstart || '/' || q.seqincrement || '/' || q.seqmin || '/' || q.seqmax || '/' || q.seqcache || '/' || q.seqcycle::text
                                     FROM pg_sequence q WHERE q.seqrelid = s.oid), '-'),
               ',' ORDER BY s.relname COLLATE "C")
        INTO v_col FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'wa\_%';
      IF v_col IS DISTINCT FROM r.coloane THEN
        RAISE EXCEPTION '20270209a revenire: secventele wa_* nu sunt in starea livrata (proprietar / drepturi / coloana detinuta / parametri); nimic schimbat';
      END IF;
      CONTINUE;
    END IF;
    -- coloanele: tip, NOT NULL, implicit, identitate (a / d / -), generată, ACL-ul coloanei (sortat)
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
                      || ':' || coalesce(nullif(a.attidentity::text, ''), '-') || ':' || coalesce(nullif(a.attgenerated::text, ''), '-')
                      || ':' || coalesce((SELECT string_agg(x.d, ';' ORDER BY x.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d FROM aclexplode(a.attacl) e) x), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t) AND k.contype <> 'n';
    SELECT string_agg(i.indexname || ':' || i.indexdef, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    SELECT coalesce(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polname COLLATE "C"), '-')
      INTO v_pol FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t);
    SELECT (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
      INTO v_acl, v_rls FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t);
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri OR v_pol IS DISTINCT FROM r.politici OR v_acl IS DISTINCT FROM r.acl OR v_rls IS DISTINCT FROM r.rls THEN
      RAISE EXCEPTION '20270209a revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri / politici / drepturi / RLS schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- trigger-ele (15), vederea (definiția deparsată pe același server + security_invoker + ACL), schema wa (ACL), rolul (nu e membru nicăieri; membrii lui = doar
  -- ADMIN-ul implicit al creatorului NOSUPERUSER, dacă există)
  -- inventarul trigger-elor = TOATE trigger-ele proprii ale celor 5 tabele (oricum s-ar numi; un trigger străin ar dispărea tacit cu DROP TABLE) + orice trg_wa_*
  -- de oriunde (Jakarinos r3 P2-3); fiecare pe DEFINIȚIA COMPLETĂ deparsată (pg_get_triggerdef: evenimente, UPDATE OF <coloane>, WHEN, funcție, argumente)
  -- + starea activării (Jakarinos r4 P2); search_path-ul tranzacției e fixat în $pre$ (public, pg_temp), deci deparsarea e aceeași ca la livrare
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ' | ' ORDER BY tg.tgname COLLATE "C")
           FROM pg_trigger tg WHERE NOT tg.tgisinternal
            AND (tg.tgname LIKE 'trg\_wa\_%' OR tg.tgrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari'))))
        IS DISTINCT FROM 'trg_wa_colectari_fara_stergere:O:CREATE TRIGGER trg_wa_colectari_fara_stergere BEFORE DELETE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_colectari_fara_truncate:O:CREATE TRIGGER trg_wa_colectari_fara_truncate BEFORE TRUNCATE ON public.wa_colectari FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_colectari_garda:O:CREATE TRIGGER trg_wa_colectari_garda BEFORE INSERT OR UPDATE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION wa_colectari_garda()'
          || ' | trg_wa_contacte_fara_stergere:O:CREATE TRIGGER trg_wa_contacte_fara_stergere BEFORE DELETE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_contacte_fara_truncate:O:CREATE TRIGGER trg_wa_contacte_fara_truncate BEFORE TRUNCATE ON public.wa_contacte FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_contacte_garda:O:CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION wa_contacte_garda()'
          || ' | trg_wa_fire_fara_stergere:O:CREATE TRIGGER trg_wa_fire_fara_stergere BEFORE DELETE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_fire_fara_truncate:O:CREATE TRIGGER trg_wa_fire_fara_truncate BEFORE TRUNCATE ON public.wa_fire FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_fire_garda:O:CREATE TRIGGER trg_wa_fire_garda BEFORE INSERT OR UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION wa_fire_garda()'
          || ' | trg_wa_mesaje_fara_stergere:O:CREATE TRIGGER trg_wa_mesaje_fara_stergere BEFORE DELETE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_mesaje_fara_truncate:O:CREATE TRIGGER trg_wa_mesaje_fara_truncate BEFORE TRUNCATE ON public.wa_mesaje FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_mesaje_garda:O:CREATE TRIGGER trg_wa_mesaje_garda BEFORE INSERT OR UPDATE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION wa_mesaje_garda()'
          || ' | trg_wa_trimiteri_fara_stergere:O:CREATE TRIGGER trg_wa_trimiteri_fara_stergere BEFORE DELETE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_trimiteri_fara_truncate:O:CREATE TRIGGER trg_wa_trimiteri_fara_truncate BEFORE TRUNCATE ON public.wa_trimiteri FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
          || ' | trg_wa_trimiteri_garda:O:CREATE TRIGGER trg_wa_trimiteri_garda BEFORE INSERT OR UPDATE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_trimiteri_garda()'
     OR pg_get_viewdef(to_regclass('public.v_wa_fire_rezumat')) IS DISTINCT FROM pg_get_viewdef(to_regclass('pg_temp.rev_20270209a_vedere_livrata'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_wa_fire_rezumat') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres' AND c.reloptions::text[] = ARRAY['security_invoker=on']
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                             FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                          = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
     OR NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa' AND pg_get_userbyid(n.nspowner) = 'postgres'
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                             FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) e) a) = 'postgres:CREATE, postgres:USAGE, wa_colector:USAGE')
     -- rolul: atributele și setările EXACT ca la livrare (parola nu se poate citi: e tratată separat — poate fi pusă după aplicare; DROP ROLE o scoate)
     OR NOT EXISTS (SELECT 1 FROM pg_roles ro WHERE ro.rolname = 'wa_colector' AND ro.rolcanlogin AND NOT ro.rolinherit AND NOT ro.rolbypassrls AND NOT ro.rolsuper AND NOT ro.rolcreaterole
                      AND NOT ro.rolcreatedb AND NOT ro.rolreplication AND ro.rolconnlimit = 3 AND ro.rolvaliduntil IS NULL
                      -- TOATE setările rolului din pg_db_role_setting (globale '*' și pe fiecare bază, inclusiv alte baze): EXACT cele două globale (Jakarinos r3 P2-2)
                      AND coalesce((SELECT string_agg(CASE WHEN s.setdatabase = 0 THEN '*' ELSE coalesce((SELECT d.datname::text FROM pg_database d WHERE d.oid = s.setdatabase), '?' || s.setdatabase) END
                                                      || '=' || (SELECT string_agg(c, ';' ORDER BY c) FROM unnest(s.setconfig) c), '|' ORDER BY s.setdatabase)
                                      FROM pg_db_role_setting s WHERE s.setrole = ro.oid), '-') = '*=idle_in_transaction_session_timeout=30s;statement_timeout=20s')
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = 'wa_colector'::regrole)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole
                 AND NOT (m.member = to_regrole(current_user)::oid AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option AND EXISTS (SELECT 1 FROM pg_roles g WHERE g.oid = m.grantor AND g.rolsuper)))
     OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole) > 1 THEN
    RAISE EXCEPTION '20270209a revenire: trigger-ele / vederea / schema / rolul nu sunt in starea livrata; nimic schimbat';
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
                 -- doar politicile PROPRII (pe cele 5 tabele wa_*): politicile vechi cu prefixul wa_ de pe whatsapp_imports_log / whatsapp_messages_processed NU sunt ale migrării
                 AND NOT (d.classid = 'pg_policy'::regclass AND EXISTS (SELECT 1 FROM pg_policy po WHERE po.oid = d.objid
                            AND po.polrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari'))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND EXISTS (SELECT 1 FROM pg_proc p2 WHERE p2.oid = d.objid AND ((p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'wa\_%') OR p2.pronamespace = 'wa'::regnamespace))))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'wa') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname LIKE 'wa\_%')
                   AND p.prosrc ~* '[[:<:]](wa\.(srv_|owner_|curatare_retentie|lacate_expirate|refuz_json|trimitere_pune_intern)|wa_(contacte|fire|mesaje|trimiteri|colectari|e_owner|norm_numar|text_hash|text_canonic|noapte|tranzitie_permisa|apelant_owner|owner_)|v_wa_fire_rezumat)')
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
  -- politicile tuturor celorlalte tabele (inclusiv cele vechi wa_imports_* / wa_msgs_* de pe tabelele whatsapp_*), recomparate în $post$: revenirea nu le atinge
  PERFORM set_config('gazpet.wa_rev_politici_altele', (SELECT md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text
                            || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY n.nspname, c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE NOT (n.nspname = 'public' AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari'))), true);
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
DROP FUNCTION wa.owner_mesaj_prelucrat(bigint, bigint);
DROP FUNCTION wa.owner_trimitere_rezolva(bigint, text, text);
DROP FUNCTION wa.srv_curatare_retentie(timestamptz);
DROP FUNCTION wa.curatare_retentie(timestamptz);
DROP FUNCTION wa.srv_fir_actualizeaza(bigint, integer, jsonb);
DROP FUNCTION wa.srv_fir_deschide(bigint, text, text, text, text, text, text, timestamptz);
DROP FUNCTION wa.srv_lacate_expirate(timestamptz);
DROP FUNCTION wa.lacate_expirate(timestamptz);
DROP FUNCTION wa.srv_trimitere_marcheaza(uuid, integer, text, text, timestamptz, text);
DROP FUNCTION wa.srv_trimitere_preia(uuid, text, integer, text, timestamptz);
DROP FUNCTION wa.srv_trimitere_pune(uuid, text, bigint, bigint, text);
DROP FUNCTION wa.trimitere_pune_intern(uuid, text, bigint, bigint, text, text, uuid);
DROP FUNCTION wa.srv_colectare_stare(bigint, text, text, boolean, boolean, text);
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
     -- politicile: EXACT cele 9 ale migrării, după nume (pe orice tabel); NU prefixul wa_ — politicile vechi wa_imports_* / wa_msgs_* de pe whatsapp_imports_log /
     -- whatsapp_messages_processed (existente pe producție, neatinse) ar face postcondiția să pice mereu
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname IN ('wa_colectari_owner_select', 'wa_contacte_owner_insert', 'wa_contacte_owner_select', 'wa_contacte_owner_update',
                  'wa_fire_owner_insert', 'wa_fire_owner_select', 'wa_fire_owner_update', 'wa_mesaje_owner_select', 'wa_trimiteri_owner_select'))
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
  IF (SELECT md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text
                            || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY n.nspname, c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace)
     IS DISTINCT FROM current_setting('gazpet.wa_rev_politici_altele') THEN
    RAISE EXCEPTION '20270209a revenire: postconditie: politicile altor tabele s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270209a_wa_continuitate_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270209a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270209a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
