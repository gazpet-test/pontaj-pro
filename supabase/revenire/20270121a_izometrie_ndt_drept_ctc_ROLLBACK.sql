-- REVENIRE 20270121a_izometrie_ndt_drept_ctc. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Scoate EXACT ce a pus migrarea: șterge fn_sud_drept_buletine, RPC-urile rubricii (fn_ctc_responsabil_adauga / _retrage) și tabelul ctc_responsabili
--   (cu indexul, politica, secvența), repune fn_sud_buletin_incarca cu corpul 20270114a, fn_sud_buletin_confirma cu corpul 20270120a,
--   fn_sud_citire_rezerva / fn_sud_citire_salveaza cu corpurile 20270115b (aceleași semnături, ACL păstrat de CREATE OR REPLACE) și cele două
--   politici de încărcare (sud_ndt_incarcare, sud_ndt_r_ins) pe fn_sud_drept 'scriere' (ALTER POLICY, aceeași formă ca 20270114a). Starea refăcută =
--   20270114a + 20270115b + 20270116a + 20270120a (12 tabele sud_ / 26 funcții fn_sud_; fn_sud_drept neatinsă).
-- Refuză (nimic schimbat) dacă: RUBRICA ARE RÂNDURI (L14: tabelul s-ar pierde cu istoricul lui; golirea rubricii e decizie umană — DELETE ca postgres
--   după „da”, apoi revenirea; numărul rândurilor se citește după LOCK TABLE … ACCESS EXCLUSIVE, ca o adăugare concurentă să nu scape), starea nu e
--   cea lăsată de migrare (funcțiile noi lipsă sau cu alt corp / alte atribute; tabelul cu altă formă — verificată sub LOCK, pe DEFINIȚII: coloane cu
--   valori implicite, constrângeri, indexuri, politică, RLS / drepturi, triggere, secvență, comentarii, orice dependență nouă —; corpurile noi schimbate SAU cu alt proprietar /
--   DEFINER / limbaj / volatilitate / EXECUTE — CREATE OR REPLACE le-ar păstra; politicile cu alte definiții; obiecte sud_ în plus sau lipsă), porțile
--   Izometrie nu sunt verzi. Postcondițiile verifică aceleași atribute pe corpurile refăcute și lipsa oricărui obiect ctc_responsabili / fn_ctc_responsabil_.
-- Datele: buletinele încărcate / confirmate și cererile de citire pornite de un responsabil CTC rămân — sunt rânduri valide și în modelul vechi (autorul
--   e un uuid; o ciornă a lui o confirmă în continuare MP-ul / owner-ul, o cerere de citire in_curs a lui expiră ca orice cerere) — se ANUNȚĂ numărul lor
--   (NOTICE), nu se refuză. Nicio politică de SELECT nu s-a schimbat, deci nimic de recitit.
DO $pre$
DECLARE v_plafon text; v_n bigint; v_c bigint; v_l bigint; v_rau text; v_tip oid; v_tip_arr oid;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270121a_izometrie_ndt_drept_ctc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270121a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270121a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270121a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_citiri') IS NULL
     OR to_regclass('public.ctc_responsabili') IS NULL OR to_regclass('public.ctc_responsabili_id_seq') IS NULL OR to_regclass('public.ctc_responsabili_activ_uq') IS NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 27
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sud_drept_buletine') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_responsabil\_%') <> 2
     -- funcțiile noi EXACT cum le-a pus migrarea (corp, limbaj, DEFINER, volatilitate, cale, proprietar, EXECUTE doar authenticated)
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's'),
          ('public.fn_ctc_responsabil_adauga(integer, date, text)', '404c499b3d3e0382ce23cde019f3d3af', 'plpgsql', 'v'),
          ('public.fn_ctc_responsabil_retrage(bigint, text)', 'fb04c221d35d4fbb693c4022a12b293f', 'plpgsql', 'v')) a(semnatura, amprenta, limbaj, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR NOT p.prosecdef OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE'))
     -- corpurile puse de migrare + straturile neatinse (fn_sud_drept 20270114a, exportul 20270116a, normalizatorul 20270120a), cu TOATE atributele
     -- (Jakarinos r1 P1: un proprietar / DEFINER / limbaj / volatilitate derivate după migrare ar fi păstrate de CREATE OR REPLACE): limbaj, DEFINER,
     -- volatilitate, cale, proprietar postgres, EXECUTE doar pentru authenticated
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)', '7bf3e77774e2bcea0b664f171fb40c68', 'plpgsql', true, 'v'),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', 'b1909f4f3b28c60578f1e65e3c32b35a', 'plpgsql', true, 'v'),
          ('public.fn_sud_citire_rezerva(bigint, text, text, uuid)', 'a8de7f10b5e9ae3fc8e6d4dade7d9f78', 'plpgsql', true, 'v'),
          ('public.fn_sud_citire_salveaza(uuid, jsonb, numeric, boolean, text)', '5e286d783881f9928893c3f27b69b274', 'plpgsql', true, 'v'),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's'),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', 'plpgsql', true, 'v'),
          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql', false, 'i')) a(semnatura, amprenta, limbaj, definer, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE'))
     -- politicile de încărcare = definițiile puse de migrare (deparsate, spațiile albe reduse, parantezele păstrate); 8 politici sud_ndt_
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\_ndt\_%') <> 8
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare'
           AND p.polcmd = 'a' AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole]::oid[] AND p.polqual IS NULL)
        IS DISTINCT FROM '((bucket_id = ''izo-ndt''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept_buletine((split_part(objects.name, ''/''::text, 1))::bigint) AS fn_sud_drept_buletine))'
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'
           AND p.polcmd = 'a' AND NOT p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole]::oid[] AND p.polqual IS NULL)
        IS DISTINCT FROM '((bucket_id IS DISTINCT FROM ''izo-ndt''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept_buletine((split_part(name, ''/''::text, 1))::bigint) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))' THEN
    RAISE EXCEPTION '20270121a revenire: starea nu e cea pusa de migrare (fn_sud_drept_buletine / RPC-urile rubricii / tabelul ctc_responsabili / corpurile noi / politicile de incarcare / 12 tabele sud_ si 27 functii fn_sud_, fn_sud_drept neatinsa); nimic schimbat';
  END IF;
  -- rubrica: LOCK ÎNAINTEA verificărilor (L14 + Jakarinos r3 P1: o schimbare concurentă — ALTER TABLE / POLICY, CREATE TRIGGER / VIEW / INDEX,
  -- GRANT, o adăugare prin RPC — așteaptă după revenire, nu se strecoară între verificare și DROP TABLE), apoi forma EXACTĂ pusă de migrare pe
  -- DEFINIȚII, nu pe nume: tot ce DROP TABLE ar lua cu el (coloane cu valori implicite / identity / drepturi pe coloană, constrângeri, indexuri,
  -- politica, RLS, drepturile tabelului / secvenței / tipului, triggere, reguli, comentarii, orice altă dependență: vederi, publicații,
  -- statistici) trebuie să fie exact ce a pus migrarea; altfel o configurație adăugată sau schimbată după migrare s-ar pierde în tăcere → refuz
  LOCK TABLE public.ctc_responsabili IN ACCESS EXCLUSIVE MODE;
  -- proprietarii tabelului / secvenței / indexurilor (după LOCK nu se mai schimbă: ALTER TABLE OWNER cere lock-ul rubricii, iar secvența și indexurile
  -- nu-și pot schimba singure proprietarul): altul decât postgres = refuz curat, înaintea lui OWNER TO de mai jos (care ar pica cu eroarea PostgreSQL)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.ctc_responsabili'::regclass, 'public.ctc_responsabili_id_seq'::regclass,
                                                     'public.ctc_responsabili_pkey'::regclass, 'public.ctc_responsabili_activ_uq'::regclass)
               AND pg_get_userbyid(c.relowner) IS DISTINCT FROM 'postgres') THEN
    RAISE EXCEPTION '20270121a revenire: tabelul ctc_responsabili nu are forma pusa de migrare sau are dependente noi (tabelul: proprietar / secventa / indexuri); nimic schimbat';
  END IF;
  -- INGHETARE_INCEPUT (Jakarinos r5 P1): și obiectele pe care DROP TABLE le șterge, dar pe care LOCK-ul tabelului nu le acoperă, se îngheață ÎNAINTEA
  -- verificărilor, până la COMMIT:
  -- * capătul celălalt al cheii străine: triggerele RI de pe employees (COMMENT / ALTER pe ele iau lock pe employees; DROP TABLE îl ia oricum);
  LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
  -- * secvența și indexurile (LOCK TABLE nu le acceptă): OWNER TO postgres = proprietarul pe care îl cere garda, deci nicio schimbare, dar ia ACCESS
  --   EXCLUSIVE (ALTER SEQUENCE / ALTER INDEX / COMMENT concurente așteaptă și pică pe lock_timeout); secvența cu alt proprietar = eroare (e legată de
  --   tabel) → refuz; indexul cu alt proprietar rămâne neschimbat și îl prinde garda (proprietarul e în amprenta indexurilor);
  ALTER SEQUENCE public.ctc_responsabili_id_seq OWNER TO postgres;
  ALTER INDEX public.ctc_responsabili_pkey OWNER TO postgres;
  ALTER INDEX public.ctc_responsabili_activ_uq OWNER TO postgres;
  -- * GRANT / REVOKE nu iau lock pe relație, doar pe rândul ei din pg_class: un GRANT către proprietar rescrie rândul fără să schimbe drepturile
  --   nimănui, deci un GRANT / REVOKE concurent pe tabel sau secvență așteaptă după revenire și pică, iar unul comis înainte apare în verificare.
  GRANT SELECT ON public.ctc_responsabili TO postgres;
  GRANT SELECT ON SEQUENCE public.ctc_responsabili_id_seq TO postgres;
  --   La fel pe tipul rândului (GRANT ON TYPE rescrie rândul din pg_type; array-ul nu poate primi drepturi).
  GRANT USAGE ON TYPE public.ctc_responsabili TO postgres;
  -- INGHETARE_SFARSIT. Comentariile / etichetele obiectelor pe care doar DROP TABLE le blochează (tipul rândului, triggerele RI de pe employees) NU se
  -- îngheață: le prinde numărătoarea ștergerilor din jurul lui DROP TABLE (blocurile $numar$ / $sterse$, Jakarinos r6)
  -- tipul rândului și tipul lui array (comentariile / etichetele / drepturile lor pleacă și ele cu DROP TABLE)
  SELECT t.oid, t.typarray INTO v_tip, v_tip_arr FROM pg_type t JOIN pg_class c ON c.reltype = t.oid WHERE c.oid = 'public.ctc_responsabili'::regclass;
  v_rau := CASE
    -- tabelul: proprietar, tip, persistență, RLS, opțiuni (și ale tabelei TOAST), replica identity, partiții / copii, metoda de acces, spațiul de
    -- tabele, tabel tipizat (OF …)
    WHEN (SELECT pg_get_userbyid(c.relowner) || ':' || c.relkind::text || ':' || c.relpersistence::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
                 || ':' || coalesce(c.reloptions::text, '-') || ':' || c.relreplident::text || ':' || c.relispartition::text || ':' || c.relhassubclass::text
                 || ':' || coalesce((SELECT a.amname::text FROM pg_am a WHERE a.oid = c.relam), '-') || ':' || c.reltablespace::text || ':' || c.reloftype::text
                 || ':' || coalesce((SELECT t.reloptions::text FROM pg_class t WHERE t.oid = c.reltoastrelid), '-')
            FROM pg_class c WHERE c.oid = 'public.ctc_responsabili'::regclass)
         IS DISTINCT FROM 'postgres:r:p:true:false:-:d:false:false:heap:0:0:-' THEN 'tabelul: proprietar / RLS / optiuni / metoda / spatiu / tip'
    -- moștenirea în AMBELE sensuri (Jakarinos r4 P1: rubrica pusă să moștenească alt tabel — legătura copil → părinte nu apare printre
    -- dependențele CĂTRE rubrică; și invers, un tabel care moștenește rubrica)
    WHEN EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhrelid = 'public.ctc_responsabili'::regclass OR i.inhparent = 'public.ctc_responsabili'::regclass) THEN 'mostenire'
    WHEN (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE c.oid = 'public.ctc_responsabili'::regclass AND e.grantee <> c.relowner) x)
         IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT' THEN 'drepturile tabelului'
    WHEN (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || a.attgenerated::text
                            || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-') || ':' || coalesce(co.collname::text, '-'), ',' ORDER BY a.attnum)
            FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum LEFT JOIN pg_collation co ON co.oid = a.attcollation
           WHERE a.attrelid = 'public.ctc_responsabili'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
         IS DISTINCT FROM 'id:bigint:true:a:-:-:-,employee_id:integer:true::-:-:-,activ:boolean:true::true:-:-,de_la:date:true::-:-:-,pana_la:date:false::-:-:-,'
                       || 'motiv:text:true::''''::text:-:default,creat_de:uuid:true::-:-:-,creat_la:timestamp with time zone:true::now():-:-,retras_de:uuid:false::-:-:-,'
                       || 'retras_la:timestamp with time zone:false::-:-:-,retras_motiv:text:false::-:-:default' THEN 'coloanele: tip / NOT NULL / identity / valoare implicita / drepturi pe coloana'
    -- atributele configurabile ale coloanelor (Jakarinos r4 P2): ținta de statistici, stocarea (≠ cea a tipului), compresia, opțiunile (n_distinct …),
    -- opțiunile FDW, moștenirea pe coloană. Opțiunea `pg_attver=` e un marcaj intern al PGlite (proba), absent pe PG17: singura excepție.
    WHEN EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
                  WHERE a.attrelid = 'public.ctc_responsabili'::regclass AND a.attnum > 0 AND NOT a.attisdropped
                    AND (coalesce(a.attstattarget::integer, -1) <> -1 OR a.attstorage <> t.typstorage OR a.attcompression::text <> ''
                         OR a.attfdwoptions IS NOT NULL OR NOT a.attislocal OR a.attinhcount <> 0
                         OR EXISTS (SELECT 1 FROM unnest(a.attoptions) o WHERE o NOT LIKE 'pg\_attver=%'))) THEN 'coloanele: statistici / stocare / compresie / optiuni'
    -- (fără constrângerile NOT NULL din catalogul PG18 — contype 'n' —, ca pe PG17 / producție; NOT NULL e verificat pe coloane)
    WHEN (SELECT string_agg(c.conname || '=' || pg_get_constraintdef(c.oid), '; ' ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass AND c.contype <> 'n')
         IS DISTINCT FROM 'ctc_responsabili_activ_ck=CHECK (((activ = (pana_la IS NULL)) AND (activ = (retras_la IS NULL)) AND (activ = (retras_de IS NULL)) AND (activ = (retras_motiv IS NULL)))); '
                       || 'ctc_responsabili_employee_id_fkey=FOREIGN KEY (employee_id) REFERENCES employees(id); '
                       || 'ctc_responsabili_motiv_ck=CHECK (((length(motiv) <= 500) AND ((retras_motiv IS NULL) OR ((retras_motiv ~ ''[^[:space:]]''::text) AND (length(retras_motiv) <= 500))))); '
                       || 'ctc_responsabili_perioada_ck=CHECK (((pana_la IS NULL) OR (pana_la >= de_la))); '
                       || 'ctc_responsabili_pkey=PRIMARY KEY (id)'
      OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.confrelid = 'public.ctc_responsabili'::regclass AND c.conrelid <> 'public.ctc_responsabili'::regclass) THEN 'constrangerile'
    -- indexurile: definiția deparsată (cu opțiunile WITH), valide, fără CLUSTER ON / REPLICA IDENTITY USING INDEX (Jakarinos r4 P2), spațiul implicit
    WHEN (SELECT string_agg(i.indexrelid::regclass::text || '=' || pg_get_indexdef(i.indexrelid) || ':' || (i.indisvalid AND i.indisready AND i.indislive)::text
                            || ':' || i.indisclustered::text || ':' || i.indisreplident::text || ':' || ic.reltablespace::text || ':' || pg_get_userbyid(ic.relowner), '; ' ORDER BY i.indexrelid::regclass::text)
            FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid WHERE i.indrelid = 'public.ctc_responsabili'::regclass)
         IS DISTINCT FROM 'ctc_responsabili_activ_uq=CREATE UNIQUE INDEX ctc_responsabili_activ_uq ON public.ctc_responsabili USING btree (employee_id) WHERE activ:true:false:false:0:postgres; '
                       || 'ctc_responsabili_pkey=CREATE UNIQUE INDEX ctc_responsabili_pkey ON public.ctc_responsabili USING btree (id):true:false:false:0:postgres' THEN 'indexurile'
    WHEN (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
                            || ':' || (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(p.polroles) r), '; ' ORDER BY p.polname)
            FROM pg_policy p WHERE p.polrelid = 'public.ctc_responsabili'::regclass)
         IS DISTINCT FROM 'ctc_responsabili_citire:r:true:(auth.uid() IS NOT NULL):-:authenticated' THEN 'politica de citire'
    -- triggerele: doar cele interne ale cheii străine (RI), active; niciun trigger al utilizatorului pe rubrică sau legat de ea
    WHEN EXISTS (SELECT 1 FROM pg_trigger t WHERE (t.tgrelid = 'public.ctc_responsabili'::regclass OR t.tgconstrrelid = 'public.ctc_responsabili'::regclass)
                   AND (NOT t.tgisinternal OR t.tgenabled <> 'O')) THEN 'triggere'
    WHEN EXISTS (SELECT 1 FROM pg_rewrite r WHERE r.ev_class = 'public.ctc_responsabili'::regclass) THEN 'reguli'
    -- secvența identity: a coloanei id, proprietar postgres, fără drepturi pentru clienți, parametrii impliciți
    WHEN pg_get_serial_sequence('public.ctc_responsabili', 'id') IS DISTINCT FROM 'public.ctc_responsabili_id_seq'
      OR (SELECT pg_get_userbyid(c.relowner) || ':' || c.relpersistence::text || ':' || c.reltablespace::text || ':' || s.seqtypid::regtype::text || ':' || s.seqstart || ':' || s.seqincrement
                 || ':' || s.seqmax || ':' || s.seqmin || ':' || s.seqcache || ':' || s.seqcycle::text
            FROM pg_class c JOIN pg_sequence s ON s.seqrelid = c.oid WHERE c.oid = 'public.ctc_responsabili_id_seq'::regclass)
         IS DISTINCT FROM 'postgres:p:0:bigint:1:1:9223372036854775807:1:1:false'
      OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('S', c.relowner))) e
                  WHERE c.oid = 'public.ctc_responsabili_id_seq'::regclass AND e.grantee <> c.relowner) THEN 'secventa'
    -- tipul rândului: drepturile altora decât proprietarul = cele implicite (USAGE pentru PUBLIC; GRANT-ul de mai sus către proprietar nu le schimbă);
    -- array-ul nu poate primi drepturi
    WHEN (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM pg_type t, aclexplode(coalesce(t.typacl, acldefault('T', t.typowner))) e WHERE t.oid = v_tip AND e.grantee <> t.typowner) x)
         IS DISTINCT FROM 'PUBLIC=USAGE'
      OR (SELECT t.typacl FROM pg_type t WHERE t.oid = v_tip_arr) IS NOT NULL THEN 'drepturile tipului'
    -- comentarii / etichete de securitate pe tabel (și coloane), secvență, indexuri, constrângeri, politică, triggere, tipul rândului și array-ul lui
    -- (Jakarinos r4 P2: COMMENT ON TYPE); migrarea nu pune niciunul
    WHEN EXISTS (SELECT 1 FROM pg_description d
                  WHERE (d.classoid = 'pg_class'::regclass AND d.objoid IN ('public.ctc_responsabili'::regclass, 'public.ctc_responsabili_id_seq'::regclass,
                                                                         'public.ctc_responsabili_activ_uq'::regclass, 'public.ctc_responsabili_pkey'::regclass))
                     OR (d.classoid = 'pg_type'::regclass AND d.objoid IN (v_tip, v_tip_arr))
                     OR (d.classoid = 'pg_constraint'::regclass AND d.objoid IN (SELECT c.oid FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass))
                     OR (d.classoid = 'pg_policy'::regclass AND d.objoid IN (SELECT p.oid FROM pg_policy p WHERE p.polrelid = 'public.ctc_responsabili'::regclass))
                     -- triggerele de pe AMBELE capete ale cheii străine (Jakarinos r5 P2: cele RI de pe employees au tgconstrrelid = rubrica)
                     OR (d.classoid = 'pg_trigger'::regclass AND d.objoid IN (SELECT t.oid FROM pg_trigger t WHERE t.tgrelid = 'public.ctc_responsabili'::regclass
                                                                                OR t.tgconstrrelid = 'public.ctc_responsabili'::regclass)))
      OR EXISTS (SELECT 1 FROM pg_seclabel l
                  WHERE (l.classoid = 'pg_class'::regclass AND l.objoid IN ('public.ctc_responsabili'::regclass, 'public.ctc_responsabili_id_seq'::regclass,
                                                                         'public.ctc_responsabili_activ_uq'::regclass, 'public.ctc_responsabili_pkey'::regclass))
                     OR (l.classoid = 'pg_type'::regclass AND l.objoid IN (v_tip, v_tip_arr))) THEN 'comentarii / etichete'
    -- abonament de replicare logică pe rubrică (s-ar pierde cu tabelul)
    WHEN EXISTS (SELECT 1 FROM pg_subscription_rel s WHERE s.srrelid = 'public.ctc_responsabili'::regclass) THEN 'replicare logica'
    -- ORICE altă dependență de tabel / secvență în afara celor puse de migrare (vederi = pg_rewrite, publicații, statistici extinse, valori implicite
    -- ale altor tabele pe secvență, politici ale altor tabele, triggere ale utilizatorului): DROP TABLE le-ar lua cu el sau ar pica
    WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass
                    AND d.refobjid IN ('public.ctc_responsabili'::regclass, 'public.ctc_responsabili_id_seq'::regclass)
                    AND NOT ((d.classid = 'pg_class'::regclass AND d.objid IN ('public.ctc_responsabili_activ_uq'::regclass, 'public.ctc_responsabili_pkey'::regclass, 'public.ctc_responsabili_id_seq'::regclass))
                          -- tabela TOAST a rubricii (internă, a coloanelor text)
                          OR (d.classid = 'pg_class'::regclass AND d.deptype = 'i' AND d.objid = (SELECT c.reltoastrelid FROM pg_class c WHERE c.oid = 'public.ctc_responsabili'::regclass))
                          OR (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT c.oid FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass))
                          OR (d.classid = 'pg_attrdef'::regclass AND d.objid IN (SELECT a.oid FROM pg_attrdef a WHERE a.adrelid = 'public.ctc_responsabili'::regclass))
                          OR (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT p.oid FROM pg_policy p WHERE p.polrelid = 'public.ctc_responsabili'::regclass))
                          OR (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT t.oid FROM pg_trigger t WHERE t.tgisinternal))
                          OR (d.classid = 'pg_type'::regclass AND d.objid = (SELECT c.reltype FROM pg_class c WHERE c.oid = 'public.ctc_responsabili'::regclass)))) THEN 'dependente noi (vederi / publicatii / statistici / alte obiecte)'
    -- ȘI în sens invers (Jakarinos r4 P1): de ce depind tabelul, secvența, indexurile și tabela TOAST. Permise doar schema, metoda de acces și
    -- legăturile interne puse de migrare (indexurile / secvența / TOAST → rubrica, indexul cheii primare → constrângerea lui). Moștenirea (copil →
    -- părinte), tabelul tipizat (OF …) sau orice altă legătură nouă = refuz.
    WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                    AND d.objid IN ('public.ctc_responsabili'::regclass, 'public.ctc_responsabili_id_seq'::regclass, 'public.ctc_responsabili_activ_uq'::regclass,
                                    'public.ctc_responsabili_pkey'::regclass, (SELECT c.reltoastrelid FROM pg_class c WHERE c.oid = 'public.ctc_responsabili'::regclass))
                    AND NOT (d.refclassid IN ('pg_namespace'::regclass, 'pg_am'::regclass)
                          OR (d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_responsabili'::regclass AND d.objid <> 'public.ctc_responsabili'::regclass)
                          OR (d.refclassid = 'pg_constraint'::regclass AND d.objid = 'public.ctc_responsabili_pkey'::regclass
                              AND d.refobjid = (SELECT c.oid FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass AND c.conname = 'ctc_responsabili_pkey')))) THEN 'dependente noi in sens invers (mostenire / tip / alte obiecte)'
  END;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270121a revenire: tabelul ctc_responsabili nu are forma pusa de migrare sau are dependente noi (%); nimic schimbat', v_rau;
  END IF;
  -- L14: numărul rândurilor după LOCK (o adăugare concurentă nu scapă); rânduri = refuz, golirea rubricii e decizie umană
  SELECT count(*), count(*) FILTER (WHERE activ) INTO v_n, v_c FROM public.ctc_responsabili;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270121a revenire: rubrica ctc_responsabili are % randuri (% active): tabelul s-ar pierde cu istoricul lui; golirea rubricii e decizie umana (DELETE ca postgres, dupa „da”), apoi revenirea; nimic schimbat', v_n, v_c;
  END IF;
  -- informativ (nu refuză): buletinele încărcate / confirmate de alt cont decât owner / MP-ul proiectului (= prin dreptul CTC) și cererile lor de citire
  SELECT count(*) FILTER (WHERE NOT x.mp_sau_owner_inc), count(*) FILTER (WHERE b.confirmat_de IS NOT NULL AND NOT x.mp_sau_owner_conf) INTO v_n, v_c
    FROM public.sud_buletine b
    LEFT JOIN public.executie_proiecte e ON e.id = b.proiect_id
    CROSS JOIN LATERAL (SELECT
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = b.incarcat_de AND (p.is_owner IS TRUE OR (p.employee_id IS NOT NULL AND p.employee_id::bigint = e.mp_employee_id::bigint))) AS mp_sau_owner_inc,
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = b.confirmat_de AND (p.is_owner IS TRUE OR (p.employee_id IS NOT NULL AND p.employee_id::bigint = e.mp_employee_id::bigint))) AS mp_sau_owner_conf) x;
  -- cererile de citire AI in_curs ale altor conturi decât owner / MP: după revenire autorul lor nu le mai poate închide (fn_sud_citire_salveaza cere
  -- dreptul de scriere) → rămân „în lucru” și expiră ca necunoscute (L05: cost necunoscut, nicio reluare automată; plafonul rezervat rămâne consumat)
  SELECT count(*) INTO v_l FROM public.sud_citiri c LEFT JOIN public.executie_proiecte e ON e.id = c.proiect_id
   WHERE c.stare = 'in_curs'
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = c.creat_de AND (p.is_owner IS TRUE OR (p.employee_id IS NOT NULL AND p.employee_id::bigint = e.mp_employee_id::bigint)));
  RAISE NOTICE '20270121a revenire: % buletine incarcate si % confirmate de alt cont decat owner / MP-ul de azi al proiectului (raman; ciornele lor le confirma MP-ul / owner-ul); % cereri de citire AI in lucru ale lor raman necunoscute (L05)', v_n, v_c, v_l;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270121a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- politicile de încărcare: înapoi pe fn_sud_drept 'scriere', forma 20270114a (VERBATIM din 20270114a, CREATE POLICY → ALTER POLICY)
ALTER POLICY sud_ndt_incarcare ON storage.objects
  WITH CHECK (bucket_id = 'izo-ndt' AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$' AND owner_id = (SELECT auth.uid())::text
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)
              AND (SELECT public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere')));
ALTER POLICY sud_ndt_r_ins ON storage.objects
  WITH CHECK (bucket_id IS DISTINCT FROM 'izo-ndt' OR (auth.uid() IS NOT NULL AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$'
              AND owner_id = auth.uid()::text AND public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere')
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)));

-- corpurile vechi, VERBATIM (proba PGlite verifică textul față de 20270114a / 20270120a / 20270115b)
-- CORP_20270114A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_buletin_incarca(p_tronson bigint, p_metoda text, p_numar text, p_data date, p_firma text,
  p_fisier_path text, p_fisier_nume text, p_sha256 text, p_citiri jsonb, p_forteaza_motiv text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_id bigint; v_cheie text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT proiect_id INTO v_proiect FROM public.executie_tronsoane WHERE id = p_tronson FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: tronson inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(v_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect' USING ERRCODE = '42501'; END IF;
  IF p_data IS NULL OR p_data > current_date + 1 OR p_data < date '2000-01-01' THEN RAISE EXCEPTION 'sud: data buletinului invalida' USING ERRCODE = '22023'; END IF;
  IF p_citiri IS NOT NULL AND (jsonb_typeof(p_citiri) <> 'object' OR octet_length(p_citiri::text) > 2000000) THEN
    RAISE EXCEPTION 'sud: citirile AI au alt format sau sunt prea mari' USING ERRCODE = '22023';
  END IF;
  -- fișierul: în bucket-ul izo-ndt, sub calea proiectului și a tronsonului, încărcat de același utilizator (owner_id = coloana pe care
  -- politicile de încărcare o impun = auth.uid(); aceeași în politica de ștergere a orfanului)
  IF p_fisier_path IS NULL OR p_fisier_path !~ ('^' || v_proiect || '/' || p_tronson || '/[^/]+$')
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'izo-ndt' AND o.name = p_fisier_path AND o.owner_id = auth.uid()::text
                      AND o.created_at > now() - interval '1 hour') THEN
    -- fereastra de timp (Jak r2 P1, cursa înregistrare ↔ ștergerea orfanului): un fișier se înregistrează doar în prima oră de la încărcare,
    -- iar ca orfan se poate șterge doar după 2 ore (politicile sud_ndt_sterge_orfan / sud_ndt_r_del) — cele două nu se pot suprapune
    RAISE EXCEPTION 'sud: fisierul nu e in arhiva tronsonului, nu e incarcat de tine sau e mai vechi de o ora (reincarca-l)' USING ERRCODE = '22023';
  END IF;
  -- valorile: refuz explicit (22023), nu CHECK-ul tabelului și nicio tăiere
  IF p_metoda IS NULL OR p_metoda NOT IN ('PM', 'PA-UT', 'UT', 'PT', 'RT', 'VT', 'ALTA') THEN RAISE EXCEPTION 'sud: metoda invalida' USING ERRCODE = '22023'; END IF;
  IF btrim(coalesce(p_numar, '')) = '' OR length(p_numar) > 60 OR length(p_firma) > 200 OR length(p_fisier_nume) > 300
     OR length(p_forteaza_motiv) > 500 OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'sud: numar / firma / nume fisier / motiv / amprenta invalide sau prea lungi' USING ERRCODE = '22023';
  END IF;
  v_cheie := upper(regexp_replace(btrim(coalesce(p_numar, '')), '\s+', '', 'g'));
  SELECT id INTO v_id FROM public.sud_buletine WHERE proiect_id = v_proiect AND fisier_sha256 = p_sha256 AND stare <> 'anulat' LIMIT 1;
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: fisier_deja_incarcat:%', v_id USING ERRCODE = '23505'; END IF;
  IF nullif(btrim(coalesce(p_forteaza_motiv, '')), '') IS NULL THEN
    -- aceeași regulă ca indexul sud_buletine_cheie_uq (§22): cheia o ocupă doar buletinele neanulate și NEFORȚATE
    SELECT id INTO v_id FROM public.sud_buletine WHERE tronson_id = p_tronson AND metoda = p_metoda AND numar_cheie = v_cheie
       AND data_buletin = p_data AND stare <> 'anulat' AND fortat_motiv IS NULL LIMIT 1;
    IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: buletin_deja_incarcat:%', v_id USING ERRCODE = '23505'; END IF;
  END IF;
  INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, firma_citita, fisier_path, fisier_nume,
                                   fisier_sha256, citiri, fortat_motiv, incarcat_de)
  VALUES (v_proiect, p_tronson, p_metoda, btrim(p_numar), v_cheie, p_data, nullif(btrim(p_firma), ''), p_fisier_path, p_fisier_nume,
          p_sha256, p_citiri, nullif(btrim(coalesce(p_forteaza_motiv, '')), ''), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $f$;
-- CORP_20270114A_SFARSIT
-- CORP_20270120A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE b public.sud_buletine%ROWTYPE; v_tnr integer; r jsonb; v_n jsonb; v_i integer := 0; v_rez text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sud: buletin inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect' USING ERRCODE = '42501'; END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  IF p_versiune IS DISTINCT FROM b.versiune THEN RAISE EXCEPTION 'sud: buletinul s-a schimbat intre timp; reincarca' USING ERRCODE = '40001'; END IF;
  IF p_randuri IS NULL OR jsonb_typeof(p_randuri) <> 'array' OR jsonb_array_length(p_randuri) = 0 OR jsonb_array_length(p_randuri) > 2000 THEN
    RAISE EXCEPTION 'sud: randurile lipsesc sau sunt peste 2000' USING ERRCODE = '22023';
  END IF;
  SELECT public.fn_sud_tronson_nr(t.cod) INTO v_tnr FROM public.executie_tronsoane t WHERE t.id = b.tronson_id;
  FOR r IN SELECT x FROM jsonb_array_elements(p_randuri) x LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(r) <> 'object' THEN RAISE EXCEPTION 'sud: randul % nu e obiect', v_i USING ERRCODE = '22023'; END IF;
    -- tipurile câmpurilor (conținut extern: nicio coerciție tăcută, nicio trunchiere; peste limită = refuz, L21)
    IF jsonb_typeof(r->'cod_raw') IS DISTINCT FROM 'string' OR length(r->>'cod_raw') > 80
       OR jsonb_typeof(r->'rezultat') IS DISTINCT FROM 'string'
       OR coalesce(jsonb_typeof(r->'data_inspectie'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_inspectie') = 'string' AND r->>'data_inspectie' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       OR coalesce(jsonb_typeof(r->'observatii'), 'null') NOT IN ('string', 'null') OR length(r->>'observatii') > 500
       OR EXISTS (SELECT 1 FROM unnest(ARRAY['start_mm', 'end_mm', 'lungime_mm', 'inaltime_mm', 'adancime_mm']) k
                   WHERE coalesce(jsonb_typeof(r->k), 'null') NOT IN ('number', 'null')) THEN
      RAISE EXCEPTION 'sud: randul % are campuri de alt tip sau prea lungi (cod_raw text <= 80, data AAAA-LL-ZZ, indicatii numere, observatii <= 500)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_rez := lower(btrim(r->>'rezultat'));
    v_rez := CASE WHEN v_rez IN ('acceptat', 'accepted', 'admis') THEN 'acceptat' WHEN v_rez IN ('respins', 'rejected') THEN 'respins' END;
    IF v_rez IS NULL THEN RAISE EXCEPTION 'sud: randul % are rezultat necunoscut', v_i USING ERRCODE = '22023'; END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'cod_raw', v_tnr);
    INSERT INTO public.sud_buletin_randuri (buletin_id, ordine, cod_raw, stare_cod, motiv_cod, tronson_nr, nr, sufix, refacuta, remediere, cheie, rezultat,
                                            data_inspectie, ind_start, ind_end, ind_lungime, ind_inaltime, ind_adancime, observatii)
    VALUES (b.id, v_i, r->>'cod_raw', v_n->>'stare', v_n->>'motiv',
            CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'tronson')::integer END, CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'nr')::integer END,
            coalesce(v_n->>'sufix', ''), coalesce((v_n->>'refacuta')::boolean, false), coalesce((v_n->>'remediere')::integer, 0), v_n->>'cheie', v_rez,
            (r->>'data_inspectie')::date, (r->>'start_mm')::numeric, (r->>'end_mm')::numeric, (r->>'lungime_mm')::numeric,
            (r->>'inaltime_mm')::numeric, (r->>'adancime_mm')::numeric, r->>'observatii');
  END LOOP;
  UPDATE public.sud_buletine SET stare = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), versiune = versiune + 1 WHERE id = b.id;
  RETURN v_i;
END $f$;
-- CORP_20270120A_SFARSIT
-- CORP_20270115B_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_citire_rezerva(p_buletin bigint, p_tip text, p_model text, p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE b public.sud_buletine%ROWTYPE; c public.sud_citiri%ROWTYPE; v_id bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = p_buletin FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sud: buletin inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL OR p_tip IS NULL OR p_tip NOT IN ('principal', 'alternativ') OR p_model IS NULL OR p_model !~ '^claude-[a-z0-9.-]{1,60}$' THEN
    RAISE EXCEPTION 'sud: cerere de citire invalida (cheie, tip, model)' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO c FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie;
  IF FOUND THEN
    -- aceeași cheie = aceeași intenție: alt buletin / tip / model / autor = altă cerere cu cheia refolosită (L04: refuz, nu răspunsul altuia)
    IF c.buletin_id <> p_buletin OR c.tip <> p_tip OR c.model <> p_model OR c.creat_de <> auth.uid() THEN
      RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('rezultat', CASE WHEN c.stare <> 'in_curs' THEN c.stare
                                               WHEN c.creat_la < now() - interval '5 minutes' THEN 'necunoscut' ELSE 'in_curs' END,
      'id', c.id, 'tip', c.tip, 'model', c.model, 'citire', c.citire, 'nr_randuri', c.nr_randuri, 'cost_usd', c.cost_usd,
      'cost_cunoscut', c.cost_cunoscut, 'eroare_cod', c.eroare_cod, 'creat_la', c.creat_la);
  END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  -- o singură cerere în lucru pe buletin (două taburi / două click-uri cu chei diferite nu plătesc de două ori)
  IF EXISTS (SELECT 1 FROM public.sud_citiri WHERE buletin_id = p_buletin AND stare = 'in_curs' AND creat_la >= now() - interval '5 minutes') THEN
    RAISE EXCEPTION 'sud: alta citire a buletinului e in curs' USING ERRCODE = '55006';
  END IF;
  -- plafonul pe buletin: cererile care costă sau al căror cost e necunoscut (cele închise înaintea apelului, cu 0 cunoscut, nu se numără)
  IF (SELECT count(*) FROM public.sud_citiri WHERE buletin_id = p_buletin
        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 5 THEN
    RAISE EXCEPTION 'sud: limita de citiri AI pe buletin (5) e atinsa' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.sud_citiri (buletin_id, proiect_id, cheie_idempotenta, tip, model, creat_de)
  VALUES (b.id, b.proiect_id, p_cheie, p_tip, p_model, auth.uid())
  ON CONFLICT (cheie_idempotenta) DO NOTHING RETURNING id INTO v_id;
  -- conflict = aceeași cheie scrisă concurent pe ALT buletin (pe același buletin lock-ul serializează): refuz, nimic scris
  IF v_id IS NULL THEN RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('rezultat', 'nou', 'id', v_id);
END $f$;
CREATE OR REPLACE FUNCTION public.fn_sud_citire_salveaza(p_cheie uuid, p_citire jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c public.sud_citiri%ROWTYPE; b public.sud_buletine%ROWTYPE; v_buletin bigint; v_rau text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT buletin_id INTO v_buletin FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie;
  IF v_buletin IS NULL THEN RAISE EXCEPTION 'sud: cerere de citire inexistenta' USING ERRCODE = '22023'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = v_buletin FOR UPDATE;
  SELECT * INTO c FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie FOR UPDATE;
  IF c.creat_de <> auth.uid() OR public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: doar cel care a pornit citirea o poate inchide' USING ERRCODE = '42501';
  END IF;
  IF p_cost_cunoscut IS NULL OR p_cost_usd IS NULL OR p_cost_usd < 0 OR p_cost_usd > 1000 THEN
    RAISE EXCEPTION 'sud: costul citirii lipseste sau e invalid' USING ERRCODE = '22023';
  END IF;
  IF (p_citire IS NULL) = (p_eroare IS NULL) THEN RAISE EXCEPTION 'sud: fie citirea, fie codul de eroare' USING ERRCODE = '22023'; END IF;
  IF p_eroare IS NOT NULL AND p_eroare !~ '^[a-z_]{1,60}$' THEN RAISE EXCEPTION 'sud: cod de eroare invalid' USING ERRCODE = '22023'; END IF;
  IF c.stare <> 'in_curs' THEN
    IF (c.stare = 'gata' AND p_citire IS NOT NULL AND c.citire = p_citire AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut)
       OR (c.stare = 'esuat' AND p_eroare IS NOT NULL AND c.eroare_cod = p_eroare AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut) THEN
      RETURN c.id;
    END IF;
    RAISE EXCEPTION 'sud: cererea de citire e deja incheiata (%)', c.stare USING ERRCODE = '55000';
  END IF;
  IF p_eroare IS NOT NULL THEN
    UPDATE public.sud_citiri SET stare = 'esuat', eroare_cod = p_eroare, cost_usd = p_cost_usd, cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
     WHERE id = c.id;
    RETURN c.id;
  END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  v_rau := public.fn_sud_citire_valida(p_citire);
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: citirea are alta forma (%)', v_rau USING ERRCODE = '22023'; END IF;
  UPDATE public.sud_citiri SET stare = 'gata', citire = p_citire, nr_randuri = jsonb_array_length(p_citire->'randuri'), cost_usd = p_cost_usd,
         cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
   WHERE id = c.id;
  RETURN c.id;
END $f$;
-- CORP_20270115B_SFARSIT

-- funcțiile noi (RPC-urile înaintea tabelului: fn_ctc_responsabil_retrage are ctc_responsabili%ROWTYPE în DECLARE), apoi tabelul (cu indexul, politica,
-- secvența identity și tipul lui)
DROP FUNCTION public.fn_sud_drept_buletine(bigint);
DROP FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text);
DROP FUNCTION public.fn_ctc_responsabil_retrage(bigint, text);
-- Jakarinos r5 / r6: comentariile și etichetele obiectelor pe care DROP TABLE le șterge iau doar lock-ul obiectului lor (tipul rândului, triggerele RI de
-- pe employees …), pe care îl ia abia DROP TABLE → nu se pot îngheța înaintea verificării fără să le schimbi. În loc de o reverificare (care lasă o
-- fereastră), se numără EXACT ce șterge DROP TABLE din pg_description / pg_seclabel în această tranzacție: migrarea nu pune niciun comentariu / nicio
-- etichetă pe obiectele rubricii, deci orice rând șters = configurație nouă (comisă oricând înainte de DROP, și după verificări) → refuz, iar
-- ROLLBACK-ul tranzacției o păstrează. Numărătoarea cere track_counts activ.
DO $numar$
BEGIN
  IF current_setting('track_counts') IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION '20270121a revenire: track_counts oprit, stergerile lui DROP TABLE nu se pot numara; nimic schimbat';
  END IF;
  PERFORM set_config('revenire_20270121a.sterse', pg_stat_get_xact_tuples_deleted('pg_description'::regclass) || ':' || pg_stat_get_xact_tuples_deleted('pg_seclabel'::regclass), true);
END $numar$;
DROP TABLE public.ctc_responsabili;
DO $sterse$
DECLARE v_dupa text := pg_stat_get_xact_tuples_deleted('pg_description'::regclass) || ':' || pg_stat_get_xact_tuples_deleted('pg_seclabel'::regclass);
BEGIN
  IF current_setting('revenire_20270121a.sterse', true) IS DISTINCT FROM v_dupa THEN
    RAISE EXCEPTION '20270121a revenire: DROP TABLE ar fi sters comentarii / etichete puse dupa migrare pe obiectele rubricii (sterse pg_description:pg_seclabel inainte %, dupa %); nimic schimbat',
      current_setting('revenire_20270121a.sterse', true), v_dupa;
  END IF;
END $sterse$;

DO $post$
BEGIN
  IF to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_sud_drept_buletine', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\_responsabili%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname IN ('ctc_responsabili', '_ctc_responsabili'))
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26
     -- corpurile vechi refăcute + straturile neatinse, cu TOATE atributele (ca în $pre$): limbaj, DEFINER, volatilitate, cale, proprietar, EXECUTE
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)', 'cc3783e692d3c827a185fbbc55e0d9a4', 'plpgsql', true, 'v'),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', 'a066787a2333d60ce4188d03bcc8956d', 'plpgsql', true, 'v'),
          ('public.fn_sud_citire_rezerva(bigint, text, text, uuid)', 'b02ca480e3272ec1f6b31cd3964e8ce1', 'plpgsql', true, 'v'),
          ('public.fn_sud_citire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c899369a9f972c9bd96b0558dc580092', 'plpgsql', true, 'v'),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's'),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', 'plpgsql', true, 'v'),
          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql', false, 'i')) a(semnatura, amprenta, limbaj, definer, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE'))
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\_ndt\_%') <> 8
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare' AND p.polqual IS NULL)
        IS DISTINCT FROM '((bucket_id = ''izo-ndt''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept((split_part(objects.name, ''/''::text, 1))::bigint, ''scriere''::text) AS fn_sud_drept))'
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins' AND p.polqual IS NULL)
        IS DISTINCT FROM '((bucket_id IS DISTINCT FROM ''izo-ndt''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept((split_part(name, ''/''::text, 1))::bigint, ''scriere''::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))'
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass
                 AND (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) LIKE '%fn_sud_drept_buletine%') THEN
    RAISE EXCEPTION '20270121a revenire post: starea 20270114a + 20270115b + 20270116a + 20270120a nu e refacuta exact';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270121a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270121a_izometrie_ndt_drept_ctc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270121a revenire: garda final invalida';
  END IF;
END $post$;
