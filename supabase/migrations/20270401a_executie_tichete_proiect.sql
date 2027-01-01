-- Version 20270401100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270401a - Executie -> proiect: TICHETE DE SANTIER (urgentele lucrarii: drum blocat / inundat, defrisare urgenta, lipsa material /
--   transport, utilaj defect, altul). Se vad in fila „Dashboard” a lucrarii, se urmaresc, se comenteaza, primesc poze si se inchid cu
--   dovada (poza) sau cu explicatie obligatorie. Contractul cu ecranul: docs/executie/TICHETE_PROIECT.md.
-- De ce TABELE SEPARATE (nu coloane noi pe `tichete`): tabelul `tichete` are fluxul lui (departamente, numar TKT, notificari la schimbarea
--   starii catre echipa si creator, raportul zilnic, rutinele care preiau tichetele eroare_erp / cerere_functie) si drepturile lui pe
--   departament; o coloana / o stare noua acolo ar intra in toate acestea. Aici: obiecte NOI, niciun trigger si nicio schimbare pe `tichete`,
--   `tichete_*` sau pe bucket-ul tichete-atasamente.
-- Ce face (DOAR obiecte noi; nicio data in afara randului bucket-ului; niciun drept pe module; nicio schimbare pe tabele / functii existente):
--   * executie_tichete: proiect, tronson (optional; fara cheie straina spre executie_tronsoane, ca sa nu adauge trigger-e pe un tabel din
--     amprenta portilor Izometrie: apartenenta la ACELASI proiect o verifica trigger-ul la scriere), tip, titlu, descriere, urgenta (normala /
--     urgenta), termen, responsabil (angajat), stare (deschis / in_lucru / inchis), cine si cand a deschis / a inchis (puse de server),
--     explicatia sau numarul dovezilor la inchidere, motivul ultimei redeschideri + numarul redeschiderilor, versiunea (CAS), cheia cererii
--     (idempotenta la deschidere, L04).
--   * executie_tichete_comentarii, executie_tichete_atasamente (poze / PDF in bucket-ul privat executie-tichete, rol poza / dovada),
--     executie_tichete_istoric (fiecare schimbare: camp -> [vechi, nou], scris de trigger-e pe orice cale). Toate trei: doar adaugare.
--   * Drepturile, verificate pe SERVER (o singura definitie fiecare, L19):
--       vede / comenteaza / ataseaza = fn_executie_nod_drept(proiect, false) (dreptul de citire pe proiect, neschimbat, 20261209a);
--       deschide = fn_executie_tichet_poate_deschide: owner SAU contul legat (profiles.employee_id) de MP / RTE / RTS / seful de santier al
--         lucrarii (executie_proiecte.mp / rte / rts / sef_santier_employee_id), TOTI si cu dreptul de citire pe proiect;
--       modifica / inchide / redeschide = fn_executie_tichet_poate_gestiona: cine a deschis tichetul, responsabilul, MP-ul lucrarii, owner-ul
--         (si ei cu dreptul de citire pe proiect).
--     Niciun drept nou acordat cuiva: functiile doar CITESC user_module_access / executie_acces_proiect / profiles / executie_proiecte.
--   * Scrierea DOAR prin RPC-uri SECURITY DEFINER (EXECUTE doar authenticated): fn_executie_tichet_deschide / _modifica / _inchide /
--     _redeschide / _comenteaza / _ataseaza; citirea ecranului prin fn_executie_tichete_lista / fn_executie_tichet_detalii (cu numele
--     oamenilor); televizorul citeste DIRECT executie_tichete (RLS, doar id / titlu / urgenta / stare, fara nume).
--   * Storage: bucket-ul NOU executie-tichete (privat, 10 MiB, image/jpeg + application/pdf), cale "<proiect>/<tichet>/<uuid>.jpg|pdf";
--     citire si incarcare = cine vede tichetul (fn_executie_tichet_obiect_permis); fara modificare / stergere din client; straturi RESTRICTIVE
--     (o politica permisiva larga a altui modul nu deschide bucket-ul).
-- Ce NU face: nicio notificare, niciun mail / SMS, nicio automatizare, niciun cron; nicio scriere pe tichete / notifications / alte module.
-- Identitate (L08): auth.uid() in fiecare RPC; NULL = refuz. deschis_de / inchis_de / modificat_de / autor / incarcat_de + datele lor le pun
--   trigger-ele BEFORE (imuabile).
-- Ordinea lock-urilor (L06), aceeasi pe toate caile: deschide = INSERT executie_tichete (FOR KEY SHARE implicit pe executie_proiecte /
--   employees) -> INSERT istoric (KEY SHARE pe randul propriu); modifica / inchide / redeschide = randul tichetului FOR NO KEY UPDATE ->
--   UPDATE (KEY SHARE pe employees la schimbarea responsabilului) -> INSERT istoric; comenteaza / ataseaza = INSERT comentariu / atasament
--   (KEY SHARE pe randul tichetului, compatibil cu NO KEY UPDATE) -> INSERT istoric. Niciun lacat consultativ, niciun al doilea rand blocat:
--   fara ciclu. Asteptarile plafonate: lock_timeout = 2s pe RPC-urile de scriere.
-- Lock-uri la aplicare (inaintea verificarilor, tinute pana la COMMIT): executie_proiecte -> employees (SHARE ROW EXCLUSIVE, cheile straine)
--   -> storage.objects (ACCESS EXCLUSIVE, politicile) -> storage.buckets (doar randul nou; cheia primara prinde o creare concurenta).
-- Revenire: supabase/revenire/20270401a_executie_tichete_proiect_ROLLBACK.sql (refuza daca exista orice tichet / comentariu / atasament /
--   rand de istoric sau orice fisier in bucket).
-- Probe: supabase/tests/20270401a_executie_tichete_proiect.test.js (static) si supabase/tests/pglite/20270401a_executie_tichete_proiect_local.mjs
--   (PGlite: aplicarea, drepturile pe 9 conturi, fluxul complet, Storage, istoricul, revenirea, re-aplicarea, mutanti);
--   supabase/tests/20270401a_executie_tichete_proiect_clona.sql (aceleasi drepturi pe clona, intr-o tranzactie anulata).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270401a_executie_tichete_proiect:' || txid_current() THEN
    RAISE EXCEPTION '20270401a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270401a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270401a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma
SET LOCAL quote_all_identifiers = off;

-- L14 / L06: lock-urile INAINTEA verificarilor, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;

-- >>> LANT_DREPT_20270401a (identic in migrare si in revenire; test: supabase/tests/20270401a_executie_tichete_proiect.test.js)
-- Lantul functiei de drept chemate de politici si RPC-uri (fn_executie_nod_drept) si al celor chemate de ea: amprenta corpului (fara CR) +
-- proprietatile, aceleasi valori ca 20270328a / 20261225a (corpurile din 20261209a, neschimbate de atunci).
CREATE FUNCTION pg_temp.lant_20270401a(p_moment text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $lant$
DECLARE v_rau text;
BEGIN
  SELECT string_agg(a.semnatura, ', ' ORDER BY a.semnatura) INTO v_rau
    FROM (VALUES
      ('public.fn_executie_nod_drept(bigint, boolean)', '1f0faa030d0459412aafb6e1a024beff', true, true),
      ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', true, true),
      ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true),
      ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', false, false),
      ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', true, false),
      ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', false, false)
    ) a(semnatura, amprenta, definer, cu_auth)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
   WHERE p.oid IS NULL
      OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
      OR p.prolang IS DISTINCT FROM (SELECT oid FROM pg_language WHERE lanname = 'sql')
      OR p.prosecdef IS DISTINCT FROM a.definer
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
      OR p.prorettype IS DISTINCT FROM (CASE WHEN a.semnatura LIKE '%lista%' THEN 'bigint[]'::regtype ELSE 'boolean'::regtype END)::oid
      OR p.provolatile IS DISTINCT FROM 's'
      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR has_function_privilege('anon', p.oid, 'EXECUTE')
      OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270401a: lantul de drept (%) difera de amprenta revizuita: %', p_moment, v_rau;
  END IF;
END $lant$;
-- <<< LANT_DREPT_20270401a

-- >>> STRUCTURA_20270401a (identic in migrare si in revenire)
-- Structura si securitatea obiectelor tichetelor, in forma canonica: coloanele (tip, NOT NULL, identitate, valoarea implicita), constrangerile
-- (fara cele NOT NULL, care pe PG 18 apar si in pg_constraint), indecsii, apoi pe fiecare tabel proprietarul, RLS / FORCE RLS si drepturile
-- (rol|drept|grant option), drepturile pe coloane, secventele (proprietar + drepturi), politicile (pe tabele SI cele executie_tichete_* pe
-- storage.objects), trigger-ele, regulile, mostenirea, randul bucket-ului si toate functiile (proprietar, limbaj, volatilitate, tip intors,
-- DEFINER, strict / leakproof / parallel, proconfig, EXECUTE cu grant option). Postconditia migrarii si revenirea compara md5-ul ei cu ACEEASI
-- valoare: o deriva oriunde aici = aplicarea pica / revenirea refuza (corpurile functiilor au amprentele lor separate).
CREATE FUNCTION pg_temp.structura_20270401a() RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp SET quote_all_identifiers = off AS $str$
  WITH t AS (SELECT c.oid, c.relname, c.relowner, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relpersistence, c.relreplident, c.reloptions
               FROM pg_class c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric')),
  sq AS (SELECT c.oid, c.oid::regclass::text AS nume, c.relowner, c.relacl, c.relpersistence FROM pg_class c
          WHERE c.relkind = 'S'
            AND ((c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_tichete%')
                 OR c.oid IN (SELECT dp.objid FROM pg_depend dp
                               WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.refobjid IN (SELECT t.oid FROM t)))),
  fn AS (SELECT p.* FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%'))
  SELECT string_agg(q.x, chr(10) ORDER BY q.x COLLATE "C") FROM (
    SELECT 'col ' || t.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' nn=' || a.attnotnull::text
           || ' id=' || a.attidentity::text || ' gen=' || a.attgenerated::text || ' def=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
           || ' colatie=' || coalesce((SELECT format('%I.%I', cn.nspname, co.collname) FROM pg_collation co JOIN pg_namespace cn ON cn.oid = co.collnamespace
                                        WHERE co.oid = a.attcollation), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(a.attacl) e) g), '-') AS x
      FROM t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = a.attnum
    UNION ALL
    SELECT 'con ' || t.relname || '.' || k.conname || ' ' || pg_get_constraintdef(k.oid)
      FROM t JOIN pg_constraint k ON k.conrelid = t.oid WHERE k.contype <> 'n'
    UNION ALL
    SELECT 'idx ' || pg_get_indexdef(i.indexrelid) || ' valid=' || i.indisvalid::text FROM t JOIN pg_index i ON i.indrelid = t.oid
    UNION ALL
    SELECT 'tab ' || t.relname || ' owner=' || pg_get_userbyid(t.relowner)::text || ' rls=' || t.relrowsecurity::text
           || ' force=' || t.relforcerowsecurity::text || ' persist=' || t.relpersistence::text || ' replident=' || t.relreplident::text
           || ' optiuni=' || coalesce(array_to_string(t.reloptions, ','), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(t.relacl, acldefault('r', t.relowner))) e) g), '-')
      FROM t
    UNION ALL
    SELECT 'seq ' || sq.nume || ' owner=' || pg_get_userbyid(sq.relowner)::text || ' persist=' || sq.relpersistence::text
           || ' param=' || coalesce((SELECT format_type(s.seqtypid, NULL) || '/' || s.seqstart::text || '/' || s.seqincrement::text || '/' || s.seqmin::text
                                            || '/' || s.seqmax::text || '/' || s.seqcache::text || '/' || s.seqcycle::text
                                       FROM pg_sequence s WHERE s.seqrelid = sq.oid), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(sq.relacl, acldefault('s', sq.relowner))) e) g), '-')
      FROM sq
    UNION ALL
    SELECT 'dep ' || dp.objid::regclass::text || ' > ' || dp.refobjid::regclass::text || '.'
           || coalesce((SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = dp.refobjid AND a.attnum = dp.refobjsubid), '-') || ' tip=' || dp.deptype::text
      FROM pg_depend dp
     WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.objid IN (SELECT sq.oid FROM sq)
    UNION ALL
    SELECT 'pol ' || t.relname || '.' || po.polname || ' cmd=' || po.polcmd::text || ' perm=' || po.polpermissive::text
           || ' roluri=' || array_to_string(ARRAY(SELECT z.r FROM (SELECT CASE WHEN x = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END AS r
                                                                     FROM unnest(po.polroles) x) z ORDER BY z.r COLLATE "C"), '+')
           || ' using=' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ' check=' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-')
      FROM t JOIN pg_policy po ON po.polrelid = t.oid
    UNION ALL
    -- politicile bucket-ului pe storage.objects (doar cele cu prefixul tichetelor)
    SELECT 'polobj ' || po.polname || ' cmd=' || po.polcmd::text || ' perm=' || po.polpermissive::text
           || ' roluri=' || array_to_string(ARRAY(SELECT z.r FROM (SELECT CASE WHEN x = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END AS r
                                                                     FROM unnest(po.polroles) x) z ORDER BY z.r COLLATE "C"), '+')
           || ' using=' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ' check=' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-')
      FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND po.polname LIKE 'executie\_tichete%'
    UNION ALL
    SELECT 'bucket ' || b.id || ' nume=' || b.name || ' public=' || coalesce(b.public::text, '-') || ' limita=' || coalesce(b.file_size_limit::text, '-')
           || ' tipuri=' || coalesce(array_to_string(b.allowed_mime_types, ','), '-')
      FROM storage.buckets b WHERE b.id = 'executie-tichete'
    UNION ALL
    SELECT 'trg ' || t.relname || '.' || tg.tgname || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' nargs=' || tg.tgnargs::text || ' cond=' || (tg.tgqual IS NOT NULL)::text || ' intern=' || tg.tgisinternal::text
           || ' coloane=' || coalesce(tg.tgattr::text, '-')
      FROM t JOIN pg_trigger tg ON tg.tgrelid = t.oid AND NOT tg.tgisinternal
    UNION ALL
    SELECT 'fk ' || t.relname || '.' || k.conname || ' rel=' || tg.tgrelid::regclass::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' coloane=' || coalesce(tg.tgattr::text, '-')
           || ' amanabil=' || tg.tgdeferrable::text || '/' || tg.tginitdeferred::text
      FROM t JOIN pg_constraint k ON k.conrelid = t.oid AND k.contype = 'f' JOIN pg_trigger tg ON tg.tgconstraint = k.oid
    UNION ALL
    SELECT 'regula ' || t.relname || '.' || rw.rulename || ' ' || pg_get_ruledef(rw.oid) || ' activ=' || rw.ev_enabled::text
      FROM t JOIN pg_rewrite rw ON rw.ev_class = t.oid
    UNION ALL
    SELECT 'mostenire ' || i.inhparent::regclass::text || ' > ' || i.inhrelid::regclass::text
      FROM pg_inherits i WHERE i.inhparent IN (SELECT t.oid FROM t) OR i.inhrelid IN (SELECT t.oid FROM t)
    UNION ALL
    SELECT 'fn ' || fn.oid::regprocedure::text || ' owner=' || pg_get_userbyid(fn.proowner)::text
           || ' lang=' || (SELECT l.lanname::text FROM pg_language l WHERE l.oid = fn.prolang) || ' vol=' || fn.provolatile::text
           || ' ret=' || format_type(fn.prorettype, NULL) || ' setof=' || fn.proretset::text || ' definer=' || fn.prosecdef::text
           || ' kind=' || fn.prokind::text || ' strict=' || fn.proisstrict::text || ' leakproof=' || fn.proleakproof::text
           || ' parallel=' || fn.proparallel::text || ' cfg=' || coalesce(array_to_string(fn.proconfig, ';'), '-')
           || ' args=' || pg_get_function_arguments(fn.oid) || ' implicite=' || fn.pronargdefaults::text
           || ' cost=' || fn.procost::text || ' randuri=' || fn.prorows::text || ' suport=' || fn.prosupport::regproc::text
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) e) g), '-')
      FROM fn
  ) q
$str$;
-- <<< STRUCTURA_20270401a

DO $pre$
DECLARE r record; v_tip text;
BEGIN
  -- reaplicare = refuz
  IF to_regclass('public.executie_tichete') IS NOT NULL OR to_regclass('public.executie_tichete_comentarii') IS NOT NULL
     OR to_regclass('public.executie_tichete_atasamente') IS NOT NULL OR to_regclass('public.executie_tichete_istoric') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname LIKE 'executie\_tichete%') THEN
    RAISE EXCEPTION '20270401a: obiectele tichetelor de santier exista deja (reaplicare); nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL
     OR (SELECT prorettype FROM pg_proc WHERE oid = to_regprocedure('auth.uid()')) IS DISTINCT FROM 'uuid'::regtype::oid
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270401a: lipsesc auth.uid() / rolurile aplicatiei; nimic schimbat';
  END IF;
  -- Storage: tabelele, coloanele citite / scrise, RLS activ pe obiecte, bucket-ul si fisierele lui inexistente
  IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION '20270401a: lipseste Storage (storage.objects / storage.buckets); nimic schimbat';
  END IF;
  IF (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'storage.objects'::regclass) IS NOT TRUE THEN
    RAISE EXCEPTION '20270401a: RLS-ul nu e activ pe storage.objects; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'executie-tichete' OR b.name = 'executie-tichete')
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'executie-tichete') THEN
    RAISE EXCEPTION '20270401a: bucket-ul executie-tichete (sau fisiere in el) exista deja; nimic schimbat';
  END IF;
  -- coloanele citite de functii si cele referite de cheile straine (tipurile din dump-urile de productie ale scheletelor)
  FOR r IN SELECT * FROM (VALUES
      ('public', 'executie_proiecte', 'id', '^bigint$'), ('public', 'executie_proiecte', 'mp_employee_id', '^(integer|bigint)$'),
      ('public', 'executie_proiecte', 'rte_employee_id', '^(integer|bigint)$'), ('public', 'executie_proiecte', 'rts_employee_id', '^(integer|bigint)$'),
      ('public', 'executie_proiecte', 'sef_santier_employee_id', '^(integer|bigint)$'),
      ('public', 'executie_tronsoane', 'id', '^bigint$'), ('public', 'executie_tronsoane', 'proiect_id', '^bigint$'),
      ('public', 'executie_tronsoane', 'cod', '^(text|character varying)$'),
      ('public', 'employees', 'id', '^integer$'), ('public', 'employees', 'name', '^(text|character varying)$'),
      ('public', 'employees', 'active', '^boolean$'),
      ('public', 'profiles', 'id', '^uuid$'), ('public', 'profiles', 'name', '^(text|character varying)$'),
      ('public', 'profiles', 'is_owner', '^boolean$'), ('public', 'profiles', 'employee_id', '^(integer|bigint)$'),
      ('storage', 'objects', 'bucket_id', '^text$'), ('storage', 'objects', 'name', '^text$'), ('storage', 'objects', 'owner_id', '^text$'),
      ('storage', 'objects', 'metadata', '^jsonb$'),
      ('storage', 'buckets', 'id', '^text$'), ('storage', 'buckets', 'name', '^text$'), ('storage', 'buckets', 'public', '^boolean$'),
      ('storage', 'buckets', 'file_size_limit', '^bigint$'), ('storage', 'buckets', 'allowed_mime_types', '^ARRAY$')
    ) v(s, t, c, tip) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = r.s AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR v_tip !~ r.tip THEN
      RAISE EXCEPTION '20270401a: coloana %.%.% lipseste sau are alt tip (%; asteptat %); nimic schimbat', r.s, r.t, r.c, coalesce(v_tip, 'lipsa'), r.tip;
    END IF;
  END LOOP;
  -- cheile referite: unice pe o singura coloana
  FOR r IN SELECT * FROM (VALUES ('public.executie_proiecte'), ('public.employees')) v(t) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = r.t::regclass AND k.contype = 'p'
                     AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = r.t::regclass AND a.attname = 'id')]::int2[]) THEN
      RAISE EXCEPTION '20270401a: % nu are cheia primara pe id; nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- postgres: scrie randul bucket-ului si citeste obiectele (functiile DEFINER citesc metadatele fisierului)
  IF NOT has_table_privilege('storage.buckets', 'INSERT') OR NOT has_table_privilege('storage.buckets', 'SELECT')
     OR NOT has_table_privilege('storage.objects', 'SELECT') THEN
    RAISE EXCEPTION '20270401a: postgres nu poate scrie storage.buckets / citi storage.objects; nimic schimbat';
  END IF;
  -- fusul orar al Romaniei („azi” in lista)
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Europe/Bucharest') THEN
    RAISE EXCEPTION '20270401a: fusul Europe/Bucharest lipseste; nimic schimbat';
  END IF;
END $pre$;
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270401a('inainte'); END $lant_inainte$;

-- ── 1. Functiile de baza (fara EXECUTE pentru clienti; cele de forma sunt folosite si de constrangeri) ────────────────────────────────────
-- refuzul unei cereri: mesajul e pentru om (romana), codul stabil pentru ecran in HINT, detaliile in DETAIL ca JSON
CREATE FUNCTION public.fn_executie_tichet_refuz(p_sqlstate text, p_cod text, p_mesaj text, p_detaliu jsonb DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_detaliu IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod;
  END IF;
  RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod, DETAIL = p_detaliu::text;
END $fn$;

-- un text de un rand in forma ecranului (fara spatii la capete, cate un singur spatiu intre cuvinte, fara caractere de control), 1..p_max
CREATE FUNCTION public.fn_executie_tichet_text_ok(p text, p_max integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p IS NOT NULL AND char_length(p) BETWEEN 1 AND p_max AND p ~ '^[^[:space:][:cntrl:]]+( [^[:space:][:cntrl:]]+)*$'
$fn$;

-- un text pe mai multe randuri (descriere, comentariu, explicatie, motiv): 1..p_max caractere, fara spatiu alb la capete, cel putin un
-- caracter vizibil; dintre caracterele de control doar tab, rand nou si CR
CREATE FUNCTION public.fn_executie_tichet_text_lung_ok(p text, p_max integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p IS NOT NULL AND char_length(p) BETWEEN 1 AND p_max AND p ~ '^[^[:space:]]' AND p ~ '[^[:space:]]$'
     AND translate(p, chr(9) || chr(10) || chr(13), '') !~ '[[:cntrl:]]'
$fn$;

-- forma caii unui fisier in bucket: "<proiect>/<tichet>/<uuid>.jpg|pdf" (o singura definitie: CHECK, politici, RPC)
CREATE FUNCTION public.fn_executie_tichet_cale_ok(p text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p IS NOT NULL
     AND p ~ '^[1-9][0-9]{0,17}/[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|pdf)$'
$fn$;

-- un id intreg pozitiv din JSON (number, fara zecimale, cel mult 18 cifre); altfel NULL (CASE: castul doar dupa forma verificata)
CREATE FUNCTION public.fn_executie_tichet_id(p jsonb) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(p) = 'number' AND (p #>> '{}') ~ '^[1-9][0-9]{0,17}$' THEN (p #>> '{}')::bigint END
$fn$;

-- o data calendaristica „AAAA-LL-ZZ” din JSON; orice alta forma (sau o zi inexistenta, ex. 2027-02-30) = NULL
CREATE FUNCTION public.fn_executie_tichet_data(p jsonb) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
DECLARE v text; d date;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'string' THEN RETURN NULL; END IF;
  v := p #>> '{}';
  IF v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN NULL; END IF;
  d := v::date;
  RETURN CASE WHEN to_char(d, 'YYYY-MM-DD') = v THEN d END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
  RETURN NULL;
END $fn$;

-- ── 2. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.executie_tichete (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  -- optional; fara cheie straina (vezi antetul): trigger-ul cere un tronson existent al ACELUIASI proiect la fiecare scriere care il schimba
  tronson_id bigint CONSTRAINT executie_tichete_tronson_ck CHECK (tronson_id > 0),
  tip text NOT NULL CONSTRAINT executie_tichete_tip_ck CHECK (tip IN ('drum_blocat', 'defrisare', 'lipsa_material', 'utilaj_defect', 'altul')),
  titlu text NOT NULL CONSTRAINT executie_tichete_titlu_ck CHECK (public.fn_executie_tichet_text_ok(titlu, 120)),
  descriere text CONSTRAINT executie_tichete_descriere_ck CHECK (descriere IS NULL OR public.fn_executie_tichet_text_lung_ok(descriere, 4000)),
  urgenta text NOT NULL CONSTRAINT executie_tichete_urgenta_ck CHECK (urgenta IN ('normala', 'urgenta')),
  termen date,
  responsabil_employee_id integer REFERENCES public.employees(id),
  stare text NOT NULL DEFAULT 'deschis' CONSTRAINT executie_tichete_stare_ck CHECK (stare IN ('deschis', 'in_lucru', 'inchis')),
  deschis_de uuid NOT NULL,
  deschis_la timestamptz NOT NULL DEFAULT now(),
  inchis_de uuid,
  inchis_la timestamptz,
  inchidere_explicatie text CONSTRAINT executie_tichete_explicatie_ck CHECK (inchidere_explicatie IS NULL OR public.fn_executie_tichet_text_lung_ok(inchidere_explicatie, 2000)),
  inchidere_dovezi integer CONSTRAINT executie_tichete_dovezi_ck CHECK (inchidere_dovezi >= 0),
  redeschidere_motiv text CONSTRAINT executie_tichete_motiv_ck CHECK (redeschidere_motiv IS NULL OR public.fn_executie_tichet_text_lung_ok(redeschidere_motiv, 1000)),
  nr_redeschideri integer NOT NULL DEFAULT 0 CONSTRAINT executie_tichete_redeschideri_ck CHECK (nr_redeschideri >= 0),
  versiune bigint NOT NULL DEFAULT 1 CONSTRAINT executie_tichete_versiune_ck CHECK (versiune >= 1),
  -- cheia cererii de deschidere (UUID generat de ecran, refolosit la reluare) + amprenta cererii: aceeasi cheie cu alta cerere = refuz (L04)
  cheie uuid NOT NULL CONSTRAINT executie_tichete_cheie_uq UNIQUE,
  amprenta text NOT NULL CONSTRAINT executie_tichete_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  -- inchis <=> cine + cand; un tichet inchis are explicatia sau cel putin o dovada; unul deschis nu are nimic din inchidere
  CONSTRAINT executie_tichete_inchis_ck CHECK ((stare = 'inchis') = (inchis_de IS NOT NULL) AND (stare = 'inchis') = (inchis_la IS NOT NULL)
    AND (stare = 'inchis') = (inchidere_dovezi IS NOT NULL)),
  CONSTRAINT executie_tichete_dovada_ck CHECK (stare <> 'inchis' OR inchidere_explicatie IS NOT NULL OR inchidere_dovezi > 0),
  CONSTRAINT executie_tichete_fara_inchidere_ck CHECK (stare = 'inchis' OR inchidere_explicatie IS NULL),
  CONSTRAINT executie_tichete_proiect_uq UNIQUE (id, proiect_id)
);
CREATE INDEX executie_tichete_proiect_idx ON public.executie_tichete (proiect_id, stare, id);
CREATE INDEX executie_tichete_responsabil_idx ON public.executie_tichete (responsabil_employee_id) WHERE responsabil_employee_id IS NOT NULL;
COMMENT ON TABLE public.executie_tichete IS
  'Executie / lucrare: tichetele de santier (urgente pe proiect). Scriere DOAR prin fn_executie_tichet_* (RPC). 20270401a.';

CREATE TABLE public.executie_tichete_comentarii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tichet_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  text text NOT NULL CONSTRAINT executie_tichete_comentarii_text_ck CHECK (public.fn_executie_tichet_text_lung_ok(text, 2000)),
  autor uuid NOT NULL,
  cheie uuid NOT NULL CONSTRAINT executie_tichete_comentarii_cheie_uq UNIQUE,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_tichete_comentarii_tichet_fk FOREIGN KEY (tichet_id, proiect_id) REFERENCES public.executie_tichete (id, proiect_id)
);
CREATE INDEX executie_tichete_comentarii_tichet_idx ON public.executie_tichete_comentarii (tichet_id, id);
COMMENT ON TABLE public.executie_tichete_comentarii IS 'Executie / tichete de santier: comentariile (doar adaugare). 20270401a.';

CREATE TABLE public.executie_tichete_atasamente (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tichet_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  cale text NOT NULL CONSTRAINT executie_tichete_atasamente_cale_uq UNIQUE,
  nume_fisier text NOT NULL CONSTRAINT executie_tichete_atasamente_nume_ck CHECK (public.fn_executie_tichet_text_ok(nume_fisier, 200)),
  tip_mime text NOT NULL CONSTRAINT executie_tichete_atasamente_mime_ck CHECK (tip_mime IN ('image/jpeg', 'application/pdf')),
  marime bigint NOT NULL CONSTRAINT executie_tichete_atasamente_marime_ck CHECK (marime BETWEEN 1 AND 10485760),
  rol text NOT NULL CONSTRAINT executie_tichete_atasamente_rol_ck CHECK (rol IN ('poza', 'dovada')),
  incarcat_de uuid NOT NULL,
  incarcat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_tichete_atasamente_tichet_fk FOREIGN KEY (tichet_id, proiect_id) REFERENCES public.executie_tichete (id, proiect_id),
  -- calea e in dosarul ACESTUI tichet al ACESTUI proiect, cu extensia tipului (CASE: castul doar dupa forma verificata)
  CONSTRAINT executie_tichete_atasamente_cale_ck CHECK (CASE WHEN public.fn_executie_tichet_cale_ok(cale)
    THEN split_part(cale, '/', 1)::bigint = proiect_id AND split_part(cale, '/', 2)::bigint = tichet_id
         AND (CASE WHEN tip_mime = 'image/jpeg' THEN cale LIKE '%.jpg' ELSE cale LIKE '%.pdf' END)
    ELSE false END)
);
CREATE INDEX executie_tichete_atasamente_tichet_idx ON public.executie_tichete_atasamente (tichet_id, id);
COMMENT ON TABLE public.executie_tichete_atasamente IS
  'Executie / tichete de santier: pozele / dovezile (fisierul in bucket-ul executie-tichete; doar adaugare). 20270401a.';

CREATE TABLE public.executie_tichete_istoric (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tichet_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  actiune text NOT NULL CONSTRAINT executie_tichete_istoric_actiune_ck
    CHECK (actiune IN ('deschis', 'modificat', 'stare', 'inchis', 'redeschis', 'atasament')),
  -- la deschidere: campurile de pornire; la schimbare: {camp: [vechi, nou]}; la atasament: {atasament_id, nume_fisier, rol}
  detalii jsonb NOT NULL CONSTRAINT executie_tichete_istoric_detalii_ck CHECK (jsonb_typeof(detalii) = 'object'),
  autor uuid NOT NULL,
  la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_tichete_istoric_tichet_fk FOREIGN KEY (tichet_id, proiect_id) REFERENCES public.executie_tichete (id, proiect_id)
);
CREATE INDEX executie_tichete_istoric_tichet_idx ON public.executie_tichete_istoric (tichet_id, id);
COMMENT ON TABLE public.executie_tichete_istoric IS 'Executie / tichete de santier: istoricul schimbarilor (scris de trigger-e, doar adaugare). 20270401a.';

-- ── 3. Trigger-ele (gărzile pe ORICE cale, L07 / L08) ─────────────────────────────────────────────────────────────────────────────────────
-- tichetul: provenienta pusa de server, identitatea imuabila, tranzitiile de stare, versiunea creste la orice scriere, tronsonul al
-- aceluiasi proiect. Tranzitii: deschis <-> in_lucru; deschis / in_lucru -> inchis (explicatie sau dovezi); inchis -> deschis (motiv);
-- un tichet inchis nu se mai modifica (se redeschide intai).
CREATE FUNCTION public.trg_executie_tichet_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Tichetele de șantier se scriu doar dintr-un cont autentificat.');
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.stare IS DISTINCT FROM 'deschis' OR NEW.inchis_de IS NOT NULL OR NEW.inchis_la IS NOT NULL OR NEW.inchidere_explicatie IS NOT NULL
       OR NEW.inchidere_dovezi IS NOT NULL OR NEW.redeschidere_motiv IS NOT NULL OR NEW.nr_redeschideri IS DISTINCT FROM 0 THEN
      PERFORM public.fn_executie_tichet_refuz('23514', 'TICHET_STARE_INVALIDA', 'Un tichet nou pornește deschis.');
    END IF;
    NEW.deschis_de := v_uid;
    NEW.deschis_la := now();
    NEW.versiune := 1;
  ELSE
    IF (NEW.id, NEW.proiect_id, NEW.deschis_de, NEW.deschis_la, NEW.cheie, NEW.amprenta)
       IS DISTINCT FROM (OLD.id, OLD.proiect_id, OLD.deschis_de, OLD.deschis_la, OLD.cheie, OLD.amprenta) THEN
      PERFORM public.fn_executie_tichet_refuz('23514', 'TICHET_IDENTITATE', 'Lucrarea, autorul și data deschiderii unui tichet nu se schimbă.');
    END IF;
    IF OLD.stare = 'inchis' AND NEW.stare = 'inchis' THEN
      PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_INCHIS', 'Tichetul e închis. Redeschide-l ca să-l modifici.');
    ELSIF NEW.stare = 'inchis' THEN
      -- inchiderea: cine + cand le pune serverul; explicatia sau dovezile sunt obligatorii
      NEW.inchis_de := v_uid;
      NEW.inchis_la := now();
      IF NEW.inchidere_explicatie IS NULL AND coalesce(NEW.inchidere_dovezi, 0) = 0 THEN
        PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_INCHIDERE_FARA_DOVADA',
          'Pentru închidere scrie o explicație sau atașează o poză de dovadă.');
      END IF;
      NEW.redeschidere_motiv := OLD.redeschidere_motiv;
      NEW.nr_redeschideri := OLD.nr_redeschideri;
    ELSIF OLD.stare = 'inchis' THEN
      -- redeschiderea: doar inapoi in „deschis”, cu motiv; ce tinea de inchidere se sterge (ramane in istoric)
      IF NEW.stare IS DISTINCT FROM 'deschis' OR NEW.redeschidere_motiv IS NULL THEN
        PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_REDESCHIDERE_FARA_MOTIV', 'Pentru redeschidere scrie motivul.');
      END IF;
      NEW.nr_redeschideri := OLD.nr_redeschideri + 1;
      NEW.inchis_de := NULL;
      NEW.inchis_la := NULL;
      NEW.inchidere_explicatie := NULL;
      NEW.inchidere_dovezi := NULL;
    ELSE
      -- deschis / in_lucru -> deschis / in_lucru: nimic din inchidere / redeschidere nu se schimba pe aici
      NEW.inchis_de := NULL;
      NEW.inchis_la := NULL;
      NEW.inchidere_explicatie := NULL;
      NEW.inchidere_dovezi := NULL;
      NEW.redeschidere_motiv := OLD.redeschidere_motiv;
      NEW.nr_redeschideri := OLD.nr_redeschideri;
    END IF;
    NEW.versiune := OLD.versiune + 1;
  END IF;
  NEW.modificat_de := v_uid;
  NEW.modificat_la := now();
  IF NEW.tronson_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id)
     AND NOT EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = NEW.tronson_id AND t.proiect_id = NEW.proiect_id) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_TRONSON', 'Tronsonul ales nu e al acestei lucrări.');
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER executie_tichete_garda BEFORE INSERT OR UPDATE ON public.executie_tichete
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_garda();

-- istoricul: fiecare INSERT / UPDATE al tichetului (pe orice cale) = un rand; o scriere fara nicio diferenta nu lasa rand
CREATE FUNCTION public.trg_executie_tichet_istoric() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_dif jsonb; v_act text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_act := 'deschis';
    v_dif := jsonb_build_object('tip', NEW.tip, 'titlu', NEW.titlu, 'urgenta', NEW.urgenta, 'termen', NEW.termen,
                                'responsabil_employee_id', NEW.responsabil_employee_id, 'tronson_id', NEW.tronson_id,
                                'descriere', NEW.descriere);
  ELSE
    SELECT coalesce(jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value) ORDER BY n.key), '{}'::jsonb) INTO v_dif
      FROM jsonb_each(to_jsonb(NEW) - ARRAY['versiune', 'modificat_de', 'modificat_la', 'inchis_de', 'inchis_la']) n
      JOIN jsonb_each(to_jsonb(OLD)) o ON o.key = n.key
     WHERE o.value IS DISTINCT FROM n.value;
    IF v_dif = '{}'::jsonb THEN
      RETURN NULL;
    END IF;
    v_act := CASE WHEN OLD.stare <> 'inchis' AND NEW.stare = 'inchis' THEN 'inchis'
                  WHEN OLD.stare = 'inchis' AND NEW.stare <> 'inchis' THEN 'redeschis'
                  WHEN OLD.stare IS DISTINCT FROM NEW.stare THEN 'stare'
                  ELSE 'modificat' END;
  END IF;
  INSERT INTO public.executie_tichete_istoric (tichet_id, proiect_id, actiune, detalii, autor)
  VALUES (NEW.id, NEW.proiect_id, v_act, v_dif, NEW.modificat_de);
  RETURN NULL;
END $fn$;
CREATE TRIGGER executie_tichete_istoric AFTER INSERT OR UPDATE ON public.executie_tichete
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_istoric();

-- comentariile si atasamentele: autorul si momentul le pune serverul (L08)
CREATE FUNCTION public.trg_executie_tichet_autor() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Tichetele de șantier se scriu doar dintr-un cont autentificat.');
  END IF;
  IF TG_TABLE_NAME = 'executie_tichete_comentarii' THEN
    NEW.autor := v_uid;
    NEW.creat_la := now();
  ELSIF TG_TABLE_NAME = 'executie_tichete_atasamente' THEN
    NEW.incarcat_de := v_uid;
    NEW.incarcat_la := now();
  ELSE
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_TABEL', 'Trigger pe un tabel nedeclarat.');
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER executie_tichete_comentarii_autor BEFORE INSERT ON public.executie_tichete_comentarii
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_autor();
CREATE TRIGGER executie_tichete_atasamente_autor BEFORE INSERT ON public.executie_tichete_atasamente
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_autor();

-- un atasament nou = un rand de istoric (cine a pus poza / dovada)
CREATE FUNCTION public.trg_executie_tichet_atasament_istoric() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  INSERT INTO public.executie_tichete_istoric (tichet_id, proiect_id, actiune, detalii, autor)
  VALUES (NEW.tichet_id, NEW.proiect_id, 'atasament',
          jsonb_build_object('atasament_id', NEW.id, 'nume_fisier', NEW.nume_fisier, 'rol', NEW.rol), NEW.incarcat_de);
  RETURN NULL;
END $fn$;
CREATE TRIGGER executie_tichete_atasamente_istoric AFTER INSERT ON public.executie_tichete_atasamente
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_atasament_istoric();

-- tichetele nu se sterg (se inchid); comentariile, atasamentele si istoricul sunt doar adaugare - pentru ORICE rol (L07)
CREATE FUNCTION public.trg_executie_tichet_doar_adaugare() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  RAISE EXCEPTION 'Tichetele de șantier, comentariile, pozele și istoricul lor nu se modifică și nu se șterg.'
    USING ERRCODE = '42501', HINT = 'TICHET_IMUABIL';
END $fn$;
CREATE TRIGGER executie_tichete_fara_stergere BEFORE DELETE ON public.executie_tichete
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_fara_truncate BEFORE TRUNCATE ON public.executie_tichete
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_comentarii_imuabil BEFORE UPDATE OR DELETE ON public.executie_tichete_comentarii
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_comentarii_fara_truncate BEFORE TRUNCATE ON public.executie_tichete_comentarii
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_atasamente_imuabil BEFORE UPDATE OR DELETE ON public.executie_tichete_atasamente
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_atasamente_fara_truncate BEFORE TRUNCATE ON public.executie_tichete_atasamente
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_istoric_imuabil BEFORE UPDATE OR DELETE ON public.executie_tichete_istoric
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();
CREATE TRIGGER executie_tichete_istoric_fara_truncate BEFORE TRUNCATE ON public.executie_tichete_istoric
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_tichet_doar_adaugare();

-- ── 4. Drepturile pe tabele: RLS peste tot; fara DML pentru clienti; citirea dupa dreptul de citire pe proiect ───────────────────────────
ALTER TABLE public.executie_tichete ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_tichete_comentarii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_tichete_atasamente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_tichete_istoric ENABLE ROW LEVEL SECURITY;
-- Supabase da implicit ALL la anon / authenticated / service_role pe tabelele si secventele noi: se retrag explicit
REVOKE ALL ON TABLE public.executie_tichete, public.executie_tichete_comentarii, public.executie_tichete_atasamente, public.executie_tichete_istoric
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.executie_tichete_id_seq, public.executie_tichete_comentarii_id_seq, public.executie_tichete_atasamente_id_seq,
  public.executie_tichete_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.executie_tichete, public.executie_tichete_comentarii, public.executie_tichete_atasamente, public.executie_tichete_istoric
  TO authenticated;
CREATE POLICY executie_tichete_citire ON public.executie_tichete FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_tichete_comentarii_citire ON public.executie_tichete_comentarii FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_tichete_atasamente_citire ON public.executie_tichete_atasamente FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_tichete_istoric_citire ON public.executie_tichete_istoric FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));

-- ── 5. Regulile de drept (o singura definitie fiecare, L19) ──────────────────────────────────────────────────────────────────────────────
-- deschide: owner SAU MP / RTE / RTS / seful de santier al lucrarii (contul legat de angajat prin profiles.employee_id), TOTI si cu dreptul
-- de citire pe proiect (fn_executie_nod_drept: modulul executie + restrictia pe proiect). Proiect inexistent = fals.
CREATE FUNCTION public.fn_executie_tichet_poate_deschide(p_proiect bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND p_proiect IS NOT NULL
    AND coalesce(public.fn_executie_nod_drept(p_proiect, false), false)
    AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)
         OR EXISTS (SELECT 1 FROM public.executie_proiecte e JOIN public.profiles p ON p.id = auth.uid() AND p.employee_id IS NOT NULL
                     WHERE e.id = p_proiect
                       AND p.employee_id::bigint IN (e.mp_employee_id::bigint, e.rte_employee_id::bigint, e.rts_employee_id::bigint,
                                                     e.sef_santier_employee_id::bigint)))
$fn$;

-- modifica / inchide / redeschide: cine a deschis tichetul, responsabilul lui, MP-ul lucrarii sau owner-ul, TOTI si cu dreptul de citire pe
-- proiect. Tichet inexistent = fals.
CREATE FUNCTION public.fn_executie_tichet_poate_gestiona(p_tichet bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND p_tichet IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.executie_tichete t JOIN public.executie_proiecte e ON e.id = t.proiect_id
       WHERE t.id = p_tichet
         AND coalesce(public.fn_executie_nod_drept(t.proiect_id, false), false)
         AND (t.deschis_de = auth.uid()
              OR EXISTS (SELECT 1 FROM public.profiles p
                          WHERE p.id = auth.uid()
                            AND (p.is_owner IS TRUE
                                 OR (p.employee_id IS NOT NULL
                                     AND (p.employee_id::bigint = t.responsabil_employee_id::bigint
                                          OR p.employee_id::bigint = e.mp_employee_id::bigint))))))
$fn$;

-- un fisier din bucket-ul executie-tichete: calea in forma exacta, tichetul exista in ACEL proiect si apelantul vede proiectul
-- (citire si incarcare = aceeasi regula ca citirea tichetului). Folosita de politicile Storage (EXECUTE authenticated).
CREATE FUNCTION public.fn_executie_tichet_obiect_permis(p_nume text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_tichet bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_executie_tichet_cale_ok(p_nume) THEN
    RETURN false;
  END IF;
  v_proiect := split_part(p_nume, '/', 1)::bigint;
  v_tichet := split_part(p_nume, '/', 2)::bigint;
  IF NOT EXISTS (SELECT 1 FROM public.executie_tichete t WHERE t.id = v_tichet AND t.proiect_id = v_proiect) THEN
    RETURN false;
  END IF;
  RETURN coalesce(public.fn_executie_nod_drept(v_proiect, false), false);
END $fn$;

-- ── 6. Validarea cererilor (campurile ecranului) ─────────────────────────────────────────────────────────────────────────────────────────
-- p_creare: cheile permise la deschidere (proiect_id, tip, titlu, urgenta obligatorii) sau la modificare (cel putin o cheie; stare doar
-- deschis / in_lucru). Fiecare camp prezent are forma lui; altfel refuz PT400 cu codul campului.
CREATE FUNCTION public.fn_executie_tichet_valideaza(p_date jsonb, p_creare boolean) RETURNS void
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE v_permise text[]; k text;
BEGIN
  IF p_date IS NULL OR jsonb_typeof(p_date) IS DISTINCT FROM 'object' OR p_creare IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea nu are forma așteptată.');
  END IF;
  v_permise := CASE WHEN p_creare
    THEN ARRAY['proiect_id', 'tronson_id', 'tip', 'titlu', 'descriere', 'urgenta', 'termen', 'responsabil_employee_id']
    ELSE ARRAY['tronson_id', 'tip', 'titlu', 'descriere', 'urgenta', 'termen', 'responsabil_employee_id', 'stare'] END;
  FOR k IN SELECT jsonb_object_keys(p_date) LOOP
    IF NOT (k = ANY (v_permise)) THEN
      PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea are un câmp necunoscut.', jsonb_build_object('camp', k));
    END IF;
  END LOOP;
  IF p_creare AND NOT (p_date ? 'proiect_id' AND p_date ? 'tip' AND p_date ? 'titlu' AND p_date ? 'urgenta') THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Lipsește lucrarea, tipul, titlul sau urgența.');
  END IF;
  IF NOT p_creare AND p_date = '{}'::jsonb THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Nicio schimbare trimisă.');
  END IF;
  IF p_date ? 'proiect_id' AND public.fn_executie_tichet_id(p_date -> 'proiect_id') IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Lucrarea nu e validă.', '{"camp": "proiect_id"}'::jsonb);
  END IF;
  IF p_date ? 'tronson_id' AND jsonb_typeof(p_date -> 'tronson_id') <> 'null' AND public.fn_executie_tichet_id(p_date -> 'tronson_id') IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Tronsonul nu e valid.', '{"camp": "tronson_id"}'::jsonb);
  END IF;
  IF p_date ? 'tip' AND (jsonb_typeof(p_date -> 'tip') IS DISTINCT FROM 'string'
                         OR (p_date ->> 'tip') NOT IN ('drum_blocat', 'defrisare', 'lipsa_material', 'utilaj_defect', 'altul')) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Alege tipul tichetului.', '{"camp": "tip"}'::jsonb);
  END IF;
  IF p_date ? 'titlu' AND (jsonb_typeof(p_date -> 'titlu') IS DISTINCT FROM 'string'
                           OR NOT public.fn_executie_tichet_text_ok(p_date ->> 'titlu', 120)) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Titlul are între 1 și 120 de caractere, pe un singur rând.',
      '{"camp": "titlu"}'::jsonb);
  END IF;
  IF p_date ? 'descriere' AND jsonb_typeof(p_date -> 'descriere') <> 'null'
     AND (jsonb_typeof(p_date -> 'descriere') IS DISTINCT FROM 'string' OR NOT public.fn_executie_tichet_text_lung_ok(p_date ->> 'descriere', 4000)) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Descrierea are cel mult 4.000 de caractere.', '{"camp": "descriere"}'::jsonb);
  END IF;
  IF p_date ? 'urgenta' AND (jsonb_typeof(p_date -> 'urgenta') IS DISTINCT FROM 'string' OR (p_date ->> 'urgenta') NOT IN ('normala', 'urgenta')) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Alege urgența.', '{"camp": "urgenta"}'::jsonb);
  END IF;
  IF p_date ? 'termen' AND jsonb_typeof(p_date -> 'termen') <> 'null' AND public.fn_executie_tichet_data(p_date -> 'termen') IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Termenul nu e o dată validă.', '{"camp": "termen"}'::jsonb);
  END IF;
  IF p_date ? 'responsabil_employee_id' AND jsonb_typeof(p_date -> 'responsabil_employee_id') <> 'null'
     AND (public.fn_executie_tichet_id(p_date -> 'responsabil_employee_id') IS NULL
          OR public.fn_executie_tichet_id(p_date -> 'responsabil_employee_id') > 2147483647) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Responsabilul nu e valid.', '{"camp": "responsabil_employee_id"}'::jsonb);
  END IF;
  IF p_date ? 'stare' AND (jsonb_typeof(p_date -> 'stare') IS DISTINCT FROM 'string' OR (p_date ->> 'stare') NOT IN ('deschis', 'in_lucru')) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID',
      'Starea se schimbă aici doar între „deschis” și „în lucru”; închiderea și redeschiderea au butoanele lor.', '{"camp": "stare"}'::jsonb);
  END IF;
END $fn$;

-- un text scris de om pe mai multe randuri, curatat de spatiul alb de la capete; gol = NULL
CREATE FUNCTION public.fn_executie_tichet_curata(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT nullif(regexp_replace(p, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')
$fn$;

-- refuzul comun „tichetul nu exista / nu ai acces” (acelasi raspuns pentru ambele: nu se afla ce exista)
CREATE FUNCTION public.fn_executie_tichet_negasit() RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_NEGASIT', 'Tichetul nu există sau nu ai acces la el.');
END $fn$;

-- blocarea randului pentru modificare / inchidere / redeschidere (L01: randul INAINTE de drept, stare si versiune), aceeasi ordine peste tot
CREATE FUNCTION public.fn_executie_tichet_blocheaza(p_tichet bigint, p_versiune bigint) RETURNS public.executie_tichete
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_t public.executie_tichete%ROWTYPE; v_gasit boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_tichet IS NULL OR p_versiune IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea nu are forma așteptată.');
  END IF;
  SELECT t.* INTO v_t FROM public.executie_tichete t WHERE t.id = p_tichet FOR NO KEY UPDATE;
  v_gasit := FOUND;
  IF NOT v_gasit OR coalesce(public.fn_executie_nod_drept(v_t.proiect_id, false), false) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_negasit();
  END IF;
  IF public.fn_executie_tichet_poate_gestiona(p_tichet) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_DREPT',
      'Doar cine a deschis tichetul, responsabilul, managerul proiectului sau owner-ul îl pot schimba.');
  END IF;
  IF v_t.versiune IS DISTINCT FROM p_versiune THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_VERSIUNE', 'Tichetul a fost schimbat între timp. Se reîncarcă.',
      jsonb_build_object('versiune', v_t.versiune));
  END IF;
  RETURN v_t;
END $fn$;

-- ── 7. RPC-urile publice (SECURITY DEFINER, EXECUTE doar authenticated) ─────────────────────────────────────────────────────────────────
-- Deschiderea. p_cheie = UUID generat de ecran, REFOLOSIT la reluare (L04 / L05): aceeasi cheie + aceeasi cerere = acelasi tichet
-- (duplicat: true), aceeasi cheie + alta cerere (sau alt cont) = refuz PT409.
CREATE FUNCTION public.fn_executie_tichet_deschide(p_cheie uuid, p_date jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_proiect bigint; v_resp bigint; v_amp text; v_id bigint; v_t public.executie_tichete%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_cheie IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea nu are forma așteptată.');
  END IF;
  PERFORM public.fn_executie_tichet_valideaza(p_date, true);
  v_proiect := public.fn_executie_tichet_id(p_date -> 'proiect_id');
  IF public.fn_executie_tichet_poate_deschide(v_proiect) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_DREPT',
      'Tichete pe lucrare deschid doar owner-ul, managerul proiectului, RTE, RTS și șeful de șantier al lucrării.');
  END IF;
  v_resp := public.fn_executie_tichet_id(p_date -> 'responsabil_employee_id');
  IF v_resp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = v_resp AND e.active IS TRUE) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_RESPONSABIL', 'Responsabilul ales nu e un angajat activ.');
  END IF;
  v_amp := md5(p_date::text);
  INSERT INTO public.executie_tichete (proiect_id, tronson_id, tip, titlu, descriere, urgenta, termen, responsabil_employee_id, stare,
                                       deschis_de, cheie, amprenta, modificat_de)
  VALUES (v_proiect, public.fn_executie_tichet_id(p_date -> 'tronson_id'), p_date ->> 'tip', p_date ->> 'titlu', p_date ->> 'descriere',
          p_date ->> 'urgenta', public.fn_executie_tichet_data(p_date -> 'termen'), v_resp::integer, 'deschis',
          v_uid, p_cheie, v_amp, v_uid)
  ON CONFLICT (cheie) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'versiune', 1, 'duplicat', false);
  END IF;
  SELECT t.* INTO v_t FROM public.executie_tichete t WHERE t.cheie = p_cheie;
  IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid OR v_t.amprenta IS DISTINCT FROM v_amp THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_CHEIE_FOLOSITA', 'Cererea a fost deja folosită pentru alt tichet. Reîncarcă pagina.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_t.id, 'versiune', v_t.versiune, 'duplicat', true);
END $fn$;

-- Modificarea campurilor (si starea deschis <-> in lucru). CAS pe versiune; o cerere care nu schimba nimic nu scrie (neschimbat: true).
CREATE FUNCTION public.fn_executie_tichet_modifica(p_tichet bigint, p_versiune bigint, p_date jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_t public.executie_tichete%ROWTYPE; v_n public.executie_tichete%ROWTYPE; v_ver bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  PERFORM public.fn_executie_tichet_valideaza(p_date, false);
  v_t := public.fn_executie_tichet_blocheaza(p_tichet, p_versiune);
  IF v_t.stare = 'inchis' THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_INCHIS', 'Tichetul e închis. Redeschide-l ca să-l modifici.');
  END IF;
  v_n := v_t;
  IF p_date ? 'tronson_id' THEN v_n.tronson_id := public.fn_executie_tichet_id(p_date -> 'tronson_id'); END IF;
  IF p_date ? 'tip' THEN v_n.tip := p_date ->> 'tip'; END IF;
  IF p_date ? 'titlu' THEN v_n.titlu := p_date ->> 'titlu'; END IF;
  IF p_date ? 'descriere' THEN v_n.descriere := p_date ->> 'descriere'; END IF;
  IF p_date ? 'urgenta' THEN v_n.urgenta := p_date ->> 'urgenta'; END IF;
  IF p_date ? 'termen' THEN v_n.termen := public.fn_executie_tichet_data(p_date -> 'termen'); END IF;
  IF p_date ? 'responsabil_employee_id' THEN v_n.responsabil_employee_id := public.fn_executie_tichet_id(p_date -> 'responsabil_employee_id')::integer; END IF;
  IF p_date ? 'stare' THEN v_n.stare := p_date ->> 'stare'; END IF;
  IF v_n.responsabil_employee_id IS NOT NULL AND v_n.responsabil_employee_id IS DISTINCT FROM v_t.responsabil_employee_id
     AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = v_n.responsabil_employee_id AND e.active IS TRUE) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_RESPONSABIL', 'Responsabilul ales nu e un angajat activ.');
  END IF;
  IF (v_n.tronson_id, v_n.tip, v_n.titlu, v_n.descriere, v_n.urgenta, v_n.termen, v_n.responsabil_employee_id, v_n.stare)
     IS NOT DISTINCT FROM (v_t.tronson_id, v_t.tip, v_t.titlu, v_t.descriere, v_t.urgenta, v_t.termen, v_t.responsabil_employee_id, v_t.stare) THEN
    RETURN jsonb_build_object('ok', true, 'id', v_t.id, 'versiune', v_t.versiune, 'neschimbat', true);
  END IF;
  UPDATE public.executie_tichete t
     SET tronson_id = v_n.tronson_id, tip = v_n.tip, titlu = v_n.titlu, descriere = v_n.descriere, urgenta = v_n.urgenta, termen = v_n.termen,
         responsabil_employee_id = v_n.responsabil_employee_id, stare = v_n.stare
   WHERE t.id = p_tichet AND t.versiune = p_versiune
  RETURNING t.versiune INTO v_ver;
  IF v_ver IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_VERSIUNE', 'Tichetul a fost schimbat între timp. Se reîncarcă.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_t.id, 'versiune', v_ver, 'neschimbat', false);
END $fn$;

-- Inchiderea: explicatia (text) SAU cel putin o poza de dovada deja atasata (rol „dovada”) — obligatoriu una din ele. CAS pe versiune.
CREATE FUNCTION public.fn_executie_tichet_inchide(p_tichet bigint, p_versiune bigint, p_explicatie text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_t public.executie_tichete%ROWTYPE; v_expl text; v_dovezi integer; v_ver bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  v_expl := public.fn_executie_tichet_curata(p_explicatie);
  IF v_expl IS NOT NULL AND NOT public.fn_executie_tichet_text_lung_ok(v_expl, 2000) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Explicația are cel mult 2.000 de caractere.',
      '{"camp": "explicatie"}'::jsonb);
  END IF;
  v_t := public.fn_executie_tichet_blocheaza(p_tichet, p_versiune);
  IF v_t.stare = 'inchis' THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_INCHIS', 'Tichetul e deja închis.');
  END IF;
  SELECT count(*) INTO v_dovezi FROM public.executie_tichete_atasamente a WHERE a.tichet_id = p_tichet AND a.rol = 'dovada';
  IF v_expl IS NULL AND v_dovezi = 0 THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_INCHIDERE_FARA_DOVADA', 'Pentru închidere scrie o explicație sau atașează o poză de dovadă.');
  END IF;
  UPDATE public.executie_tichete t SET stare = 'inchis', inchidere_explicatie = v_expl, inchidere_dovezi = v_dovezi
   WHERE t.id = p_tichet AND t.versiune = p_versiune
  RETURNING t.versiune INTO v_ver;
  IF v_ver IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_VERSIUNE', 'Tichetul a fost schimbat între timp. Se reîncarcă.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_t.id, 'versiune', v_ver);
END $fn$;

-- Redeschiderea: motivul obligatoriu; tichetul revine „deschis”, inchiderea veche ramane in istoric. CAS pe versiune.
CREATE FUNCTION public.fn_executie_tichet_redeschide(p_tichet bigint, p_versiune bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_t public.executie_tichete%ROWTYPE; v_motiv text; v_ver bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  v_motiv := public.fn_executie_tichet_curata(p_motiv);
  IF v_motiv IS NULL OR NOT public.fn_executie_tichet_text_lung_ok(v_motiv, 1000) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_REDESCHIDERE_FARA_MOTIV', 'Pentru redeschidere scrie motivul (cel mult 1.000 de caractere).');
  END IF;
  v_t := public.fn_executie_tichet_blocheaza(p_tichet, p_versiune);
  IF v_t.stare IS DISTINCT FROM 'inchis' THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_NU_E_INCHIS', 'Tichetul nu e închis.');
  END IF;
  UPDATE public.executie_tichete t SET stare = 'deschis', redeschidere_motiv = v_motiv
   WHERE t.id = p_tichet AND t.versiune = p_versiune
  RETURNING t.versiune INTO v_ver;
  IF v_ver IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_VERSIUNE', 'Tichetul a fost schimbat între timp. Se reîncarcă.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_t.id, 'versiune', v_ver);
END $fn$;

-- Comentariul: oricine vede tichetul (si pe cele inchise). p_cheie = UUID per comentariu, refolosit la reluare (L04).
CREATE FUNCTION public.fn_executie_tichet_comenteaza(p_tichet bigint, p_cheie uuid, p_text text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_proiect bigint; v_text text; v_id bigint; v_c public.executie_tichete_comentarii%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_tichet IS NULL OR p_cheie IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea nu are forma așteptată.');
  END IF;
  v_text := public.fn_executie_tichet_curata(p_text);
  IF v_text IS NULL OR NOT public.fn_executie_tichet_text_lung_ok(v_text, 2000) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CAMP_INVALID', 'Comentariul are între 1 și 2.000 de caractere.', '{"camp": "text"}'::jsonb);
  END IF;
  SELECT t.proiect_id INTO v_proiect FROM public.executie_tichete t WHERE t.id = p_tichet;
  IF v_proiect IS NULL OR coalesce(public.fn_executie_nod_drept(v_proiect, false), false) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_negasit();
  END IF;
  INSERT INTO public.executie_tichete_comentarii (tichet_id, proiect_id, text, autor, cheie)
  VALUES (p_tichet, v_proiect, v_text, v_uid, p_cheie)
  ON CONFLICT (cheie) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'duplicat', false);
  END IF;
  SELECT c.* INTO v_c FROM public.executie_tichete_comentarii c WHERE c.cheie = p_cheie;
  IF NOT FOUND OR v_c.autor IS DISTINCT FROM v_uid OR v_c.tichet_id IS DISTINCT FROM p_tichet OR v_c.text IS DISTINCT FROM v_text THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_CHEIE_FOLOSITA', 'Cererea a fost deja folosită pentru alt comentariu. Reîncarcă pagina.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_c.id, 'duplicat', true);
END $fn$;

-- Atasamentul: fisierul e DEJA incarcat de apelant in bucket (politica Storage: cine vede tichetul), pe calea exacta a tichetului; tipul si
-- marimea se iau din metadatele Storage (nu din client). Aceeasi cale de doua ori = acelasi atasament (reluare, L04); alta cerere = refuz.
CREATE FUNCTION public.fn_executie_tichet_ataseaza(p_tichet bigint, p_cale text, p_nume_fisier text, p_rol text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_proiect bigint; v_owner text; v_meta jsonb; v_gasit boolean; v_mime text; v_marime bigint; v_nume text;
        v_id bigint; v_a public.executie_tichete_atasamente%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_tichet IS NULL OR p_rol IS NULL OR p_rol NOT IN ('poza', 'dovada') THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CERERE_INVALIDA', 'Cererea nu are forma așteptată.');
  END IF;
  SELECT t.proiect_id INTO v_proiect FROM public.executie_tichete t WHERE t.id = p_tichet;
  IF v_proiect IS NULL OR coalesce(public.fn_executie_nod_drept(v_proiect, false), false) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_negasit();
  END IF;
  -- forma intai, apoi castul (IF-uri separate: ordinea evaluarii e garantata)
  IF NOT public.fn_executie_tichet_cale_ok(p_cale) THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CALE', 'Fișierul nu e în dosarul acestui tichet.');
  END IF;
  IF split_part(p_cale, '/', 1)::bigint IS DISTINCT FROM v_proiect OR split_part(p_cale, '/', 2)::bigint IS DISTINCT FROM p_tichet THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_CALE', 'Fișierul nu e în dosarul acestui tichet.');
  END IF;
  -- numele afisat: fara caractere de control, spatiul alb strans, cel mult 200 de caractere; gol = „fisier”
  v_nume := left(btrim(regexp_replace(regexp_replace(coalesce(p_nume_fisier, ''), '[[:cntrl:]]', '', 'g'), '[[:space:]]+', ' ', 'g')), 200);
  v_nume := coalesce(nullif(btrim(v_nume), ''), 'fisier');
  SELECT o.owner_id, o.metadata INTO v_owner, v_meta FROM storage.objects o WHERE o.bucket_id = 'executie-tichete' AND o.name = p_cale;
  v_gasit := FOUND;
  IF NOT v_gasit THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_FISIER_LIPSA', 'Fișierul nu a ajuns încă. Încearcă din nou.');
  END IF;
  IF v_owner IS DISTINCT FROM v_uid::text THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FISIER_ALTCUIVA', 'Fișierul nu a fost încărcat de tine.');
  END IF;
  v_mime := v_meta ->> 'mimetype';
  v_marime := CASE WHEN (v_meta ->> 'size') ~ '^[0-9]{1,12}$' THEN (v_meta ->> 'size')::bigint END;
  IF v_mime IS NULL OR v_mime NOT IN ('image/jpeg', 'application/pdf')
     OR (v_mime = 'image/jpeg') IS DISTINCT FROM (p_cale LIKE '%.jpg') THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_FISIER_TIP', 'Se pot atașa doar poze (JPEG) sau PDF.');
  END IF;
  IF v_marime IS NULL OR v_marime < 1 OR v_marime > 10485760 THEN
    PERFORM public.fn_executie_tichet_refuz('PT400', 'TICHET_FISIER_MARIME', 'Fișierul e gol sau depășește 10 MB.');
  END IF;
  INSERT INTO public.executie_tichete_atasamente (tichet_id, proiect_id, cale, nume_fisier, tip_mime, marime, rol, incarcat_de)
  VALUES (p_tichet, v_proiect, p_cale, v_nume, v_mime, v_marime, p_rol, v_uid)
  ON CONFLICT (cale) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'duplicat', false);
  END IF;
  SELECT a.* INTO v_a FROM public.executie_tichete_atasamente a WHERE a.cale = p_cale;
  IF NOT FOUND OR v_a.incarcat_de IS DISTINCT FROM v_uid OR v_a.tichet_id IS DISTINCT FROM p_tichet OR v_a.rol IS DISTINCT FROM p_rol THEN
    PERFORM public.fn_executie_tichet_refuz('PT409', 'TICHET_CHEIE_FOLOSITA', 'Fișierul e deja atașat altfel. Reîncarcă pagina.');
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_a.id, 'duplicat', true);
END $fn$;

-- Lista ecranului (fila Dashboard): TOATE tichetele deschise / in lucru (peste 1.000 = refuz vizibil, nu o lista taiata, L23) + ultimele 100
-- inchise (cu totalul inchiselor), cu numele oamenilor, dreptul de gestiune pe fiecare si dreptul de deschidere pe lucrare. Un singur rand
-- jsonb (fara plafonul max-rows).
CREATE FUNCTION public.fn_executie_tichete_lista(p_proiect bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_deschise bigint; v_inchise bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_proiect IS NULL OR coalesce(public.fn_executie_nod_drept(p_proiect, false), false) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_DREPT', 'Nu ai acces la tichetele acestei lucrări.');
  END IF;
  SELECT count(*) FILTER (WHERE t.stare <> 'inchis'), count(*) FILTER (WHERE t.stare = 'inchis') INTO v_deschise, v_inchise
    FROM public.executie_tichete t WHERE t.proiect_id = p_proiect;
  IF v_deschise > 1000 THEN
    PERFORM public.fn_executie_tichet_refuz('PT413', 'TICHET_PREA_MULTE', 'Lucrarea are peste 1.000 de tichete deschise; lista nu se poate afișa întreagă.');
  END IF;
  RETURN jsonb_build_object(
    'ok', true, 'proiect_id', p_proiect, 'azi', (now() AT TIME ZONE 'Europe/Bucharest')::date,
    'poate_deschide', coalesce(public.fn_executie_tichet_poate_deschide(p_proiect), false),
    'deschise', v_deschise, 'inchise_total', v_inchise, 'inchise_afisate', least(v_inchise, 100),
    'tichete', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', t.id, 'tronson_id', t.tronson_id, 'tronson_cod', tr.cod, 'tip', t.tip, 'titlu', t.titlu, 'urgenta', t.urgenta,
               'termen', t.termen, 'responsabil_employee_id', t.responsabil_employee_id, 'responsabil_nume', em.name, 'stare', t.stare,
               'deschis_de_nume', pd.name, 'deschis_la', t.deschis_la, 'inchis_de_nume', pi.name, 'inchis_la', t.inchis_la,
               'nr_redeschideri', t.nr_redeschideri, 'versiune', t.versiune, 'modificat_la', t.modificat_la,
               'nr_comentarii', (SELECT count(*) FROM public.executie_tichete_comentarii c WHERE c.tichet_id = t.id),
               'nr_atasamente', (SELECT count(*) FROM public.executie_tichete_atasamente a WHERE a.tichet_id = t.id),
               'poate_gestiona', coalesce(public.fn_executie_tichet_poate_gestiona(t.id), false))
             ORDER BY (t.stare = 'inchis'), (t.urgenta = 'urgenta') DESC, t.termen NULLS LAST, t.inchis_la DESC NULLS LAST, t.id DESC)
        FROM (SELECT x.* FROM public.executie_tichete x WHERE x.proiect_id = p_proiect AND x.stare <> 'inchis'
              UNION ALL
              (SELECT y.* FROM public.executie_tichete y WHERE y.proiect_id = p_proiect AND y.stare = 'inchis' ORDER BY y.inchis_la DESC, y.id DESC LIMIT 100)) t
        LEFT JOIN public.executie_tronsoane tr ON tr.id = t.tronson_id AND tr.proiect_id = t.proiect_id
        LEFT JOIN public.employees em ON em.id = t.responsabil_employee_id
        LEFT JOIN public.profiles pd ON pd.id = t.deschis_de
        LEFT JOIN public.profiles pi ON pi.id = t.inchis_de), '[]'::jsonb));
END $fn$;

-- Detaliile unui tichet: campurile, comentariile, atasamentele (cu calea, pentru linkul semnat) si istoricul, cu numele oamenilor.
-- Cel mult 1.000 din fiecare lista (cele mai noi), cu totalul: ecranul spune cand nu le arata pe toate.
CREATE FUNCTION public.fn_executie_tichet_detalii(p_tichet bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_t public.executie_tichete%ROWTYPE; v_gasit boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  SELECT t.* INTO v_t FROM public.executie_tichete t WHERE t.id = p_tichet;
  v_gasit := FOUND;
  IF NOT v_gasit OR coalesce(public.fn_executie_nod_drept(v_t.proiect_id, false), false) IS NOT TRUE THEN
    PERFORM public.fn_executie_tichet_negasit();
  END IF;
  RETURN jsonb_build_object(
    'ok', true,
    'tichet', jsonb_build_object(
      'id', v_t.id, 'proiect_id', v_t.proiect_id, 'tronson_id', v_t.tronson_id,
      'tronson_cod', (SELECT tr.cod FROM public.executie_tronsoane tr WHERE tr.id = v_t.tronson_id AND tr.proiect_id = v_t.proiect_id),
      'tip', v_t.tip, 'titlu', v_t.titlu, 'descriere', v_t.descriere, 'urgenta', v_t.urgenta, 'termen', v_t.termen,
      'responsabil_employee_id', v_t.responsabil_employee_id,
      'responsabil_nume', (SELECT e.name FROM public.employees e WHERE e.id = v_t.responsabil_employee_id),
      'stare', v_t.stare,
      'deschis_de_nume', (SELECT p.name FROM public.profiles p WHERE p.id = v_t.deschis_de), 'deschis_la', v_t.deschis_la,
      'inchis_de_nume', (SELECT p.name FROM public.profiles p WHERE p.id = v_t.inchis_de), 'inchis_la', v_t.inchis_la,
      'inchidere_explicatie', v_t.inchidere_explicatie, 'inchidere_dovezi', v_t.inchidere_dovezi,
      'redeschidere_motiv', v_t.redeschidere_motiv, 'nr_redeschideri', v_t.nr_redeschideri,
      'versiune', v_t.versiune, 'modificat_la', v_t.modificat_la,
      'poate_gestiona', coalesce(public.fn_executie_tichet_poate_gestiona(v_t.id), false)),
    'comentarii_total', (SELECT count(*) FROM public.executie_tichete_comentarii c WHERE c.tichet_id = v_t.id),
    'comentarii', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'text', c.text, 'autor_nume', p.name, 'creat_la', c.creat_la) ORDER BY c.id)
        FROM (SELECT * FROM public.executie_tichete_comentarii c0 WHERE c0.tichet_id = v_t.id ORDER BY c0.id DESC LIMIT 1000) c
        LEFT JOIN public.profiles p ON p.id = c.autor), '[]'::jsonb),
    'atasamente_total', (SELECT count(*) FROM public.executie_tichete_atasamente a WHERE a.tichet_id = v_t.id),
    'atasamente', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'cale', a.cale, 'nume_fisier', a.nume_fisier, 'tip_mime', a.tip_mime,
                                                                'marime', a.marime, 'rol', a.rol, 'incarcat_de_nume', p.name, 'incarcat_la', a.incarcat_la)
                                             ORDER BY a.id)
        FROM (SELECT * FROM public.executie_tichete_atasamente a0 WHERE a0.tichet_id = v_t.id ORDER BY a0.id DESC LIMIT 1000) a
        LEFT JOIN public.profiles p ON p.id = a.incarcat_de), '[]'::jsonb),
    'istoric_total', (SELECT count(*) FROM public.executie_tichete_istoric h WHERE h.tichet_id = v_t.id),
    'istoric', coalesce((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'actiune', h.actiune, 'detalii', h.detalii, 'autor_nume', p.name, 'la', h.la)
                                          ORDER BY h.id)
        FROM (SELECT * FROM public.executie_tichete_istoric h0 WHERE h0.tichet_id = v_t.id ORDER BY h0.id DESC LIMIT 1000) h
        LEFT JOIN public.profiles p ON p.id = h.autor), '[]'::jsonb));
END $fn$;

-- ── 8. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ─────────────────────
REVOKE ALL ON FUNCTION public.fn_executie_tichet_refuz(text, text, text, jsonb), public.fn_executie_tichet_text_ok(text, integer),
  public.fn_executie_tichet_text_lung_ok(text, integer), public.fn_executie_tichet_cale_ok(text), public.fn_executie_tichet_id(jsonb),
  public.fn_executie_tichet_data(jsonb), public.trg_executie_tichet_garda(), public.trg_executie_tichet_istoric(),
  public.trg_executie_tichet_autor(), public.trg_executie_tichet_atasament_istoric(), public.trg_executie_tichet_doar_adaugare(),
  public.fn_executie_tichet_poate_deschide(bigint), public.fn_executie_tichet_poate_gestiona(bigint),
  public.fn_executie_tichet_obiect_permis(text), public.fn_executie_tichet_valideaza(jsonb, boolean), public.fn_executie_tichet_curata(text),
  public.fn_executie_tichet_negasit(), public.fn_executie_tichet_blocheaza(bigint, bigint),
  public.fn_executie_tichet_deschide(uuid, jsonb), public.fn_executie_tichet_modifica(bigint, bigint, jsonb),
  public.fn_executie_tichet_inchide(bigint, bigint, text), public.fn_executie_tichet_redeschide(bigint, bigint, text),
  public.fn_executie_tichet_comenteaza(bigint, uuid, text), public.fn_executie_tichet_ataseaza(bigint, text, text, text),
  public.fn_executie_tichete_lista(bigint), public.fn_executie_tichet_detalii(bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_tichet_deschide(uuid, jsonb), public.fn_executie_tichet_modifica(bigint, bigint, jsonb),
  public.fn_executie_tichet_inchide(bigint, bigint, text), public.fn_executie_tichet_redeschide(bigint, bigint, text),
  public.fn_executie_tichet_comenteaza(bigint, uuid, text), public.fn_executie_tichet_ataseaza(bigint, text, text, text),
  public.fn_executie_tichete_lista(bigint), public.fn_executie_tichet_detalii(bigint), public.fn_executie_tichet_obiect_permis(text)
  TO authenticated;

-- ── 9. Storage: bucket-ul privat executie-tichete + politicile lui ──────────────────────────────────────────────────────────────────────
-- citire / incarcare = cine vede tichetul (aceeasi regula ca randul tichetului); incarcarea doar ca proprietar al obiectului; fara
-- modificare / stergere din client (o dovada nu dispare de sub tichet). RESTRICTIVE: peste ORICE politica permisiva, bucket-ul ramane aici.
CREATE POLICY executie_tichete_obiect_citire ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'executie-tichete'::text) AND public.fn_executie_tichet_obiect_permis(name));
CREATE POLICY executie_tichete_obiect_incarcare ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'executie-tichete'::text) AND (owner_id = (auth.uid())::text) AND public.fn_executie_tichet_obiect_permis(name));
-- straturile care cheama functia: DOAR authenticated (anon nu are EXECUTE pe ea; dreptul se verifica la pornirea interogarii, pe orice
-- bucket); anon e oprit pe bucket de _r_anon, fara functie
CREATE POLICY executie_tichete_obiect_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((bucket_id IS DISTINCT FROM 'executie-tichete'::text) OR public.fn_executie_tichet_obiect_permis(name));
CREATE POLICY executie_tichete_obiect_r_incarcare ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((bucket_id IS DISTINCT FROM 'executie-tichete'::text) OR ((owner_id = (auth.uid())::text) AND public.fn_executie_tichet_obiect_permis(name)));
CREATE POLICY executie_tichete_obiect_r_modificare ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'executie-tichete'::text) WITH CHECK (bucket_id IS DISTINCT FROM 'executie-tichete'::text);
CREATE POLICY executie_tichete_obiect_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'executie-tichete'::text);
CREATE POLICY executie_tichete_obiect_r_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id IS DISTINCT FROM 'executie-tichete'::text) WITH CHECK (bucket_id IS DISTINCT FROM 'executie-tichete'::text);
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('executie-tichete', 'executie-tichete', false, 10485760, ARRAY['image/jpeg', 'application/pdf']);

-- ── 10. Postconditii ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE s text; v_acl text[]; r record;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270401a_executie_tichete_proiect:' || txid_current() THEN
    RAISE EXCEPTION '20270401a post: garda final invalida';
  END IF;
  -- structura (tabele, politici, trigger-e, bucket, functii): exact cea revizuita (aceeasi amprenta o cere revenirea)
  s := pg_temp.structura_20270401a();
  IF md5(s) IS DISTINCT FROM 'cd3a2e84917bfac55e5fa080343c01c6' THEN
    RAISE EXCEPTION '20270401a post: structura tichetelor difera de cea revizuita (md5 %): %', md5(s), s;
  END IF;
  -- tabelele: proprietar postgres, RLS activ (fara FORCE), SELECT doar pentru authenticated, fara drepturi pe coloane
  FOR s IN SELECT unnest(ARRAY['executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE c.oid = ('public.' || s)::regclass AND a.grantee <> c.relowner) q;
    IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS DISTINCT FROM 'postgres'
       OR (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS NOT TRUE
       OR v_acl IS DISTINCT FROM ARRAY['authenticated|SELECT|false']::text[]
       OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('public.' || s)::regclass AND a.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270401a post: tabelul % nu are proprietarul / RLS-ul / drepturile declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  -- secventele: fara drepturi pentru clienti
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
              WHERE c.relkind = 'S' AND c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_tichete%' AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION '20270401a post: o secventa a tichetelor are drepturi pentru alt rol decat proprietarul';
  END IF;
  -- politicile pe tabele, exact (SELECT, permisiva, authenticated, USING pe dreptul de citire, fara WITH CHECK)
  s := (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                          || array_to_string(ARRAY(SELECT pg_get_userbyid(x) FROM unnest(po.polroles) x ORDER BY 1), '+') || ':'
                          || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
                          ',' ORDER BY po.polrelid::regclass::text, po.polname)
          FROM pg_policy po WHERE po.polrelid IN ('public.executie_tichete'::regclass, 'public.executie_tichete_comentarii'::regclass,
            'public.executie_tichete_atasamente'::regclass, 'public.executie_tichete_istoric'::regclass));
  IF s IS DISTINCT FROM 'executie_tichete.executie_tichete_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_tichete_atasamente.executie_tichete_atasamente_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_tichete_comentarii.executie_tichete_comentarii_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_tichete_istoric.executie_tichete_istoric_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-' THEN
    RAISE EXCEPTION '20270401a post: politicile tabelelor tichetelor nu sunt cele declarate (%)', s;
  END IF;
  -- politicile bucket-ului pe storage.objects: exact cele 7 (comanda, felul, rolurile, expresiile)
  s := (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                          || array_to_string(ARRAY(SELECT pg_get_userbyid(x) FROM unnest(po.polroles) x ORDER BY 1), '+') || ':'
                          || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
                          ',' ORDER BY po.polname)
          FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND po.polname LIKE 'executie\_tichete%');
  IF s IS DISTINCT FROM 'executie_tichete_obiect_citire:r:true:authenticated:((bucket_id = ''executie-tichete''::text) AND fn_executie_tichet_obiect_permis(name)):-,'
                     || 'executie_tichete_obiect_incarcare:a:true:authenticated:-:((bucket_id = ''executie-tichete''::text) AND (owner_id = (auth.uid())::text) AND fn_executie_tichet_obiect_permis(name)),'
                     || 'executie_tichete_obiect_r_anon:*:false:anon:(bucket_id IS DISTINCT FROM ''executie-tichete''::text):(bucket_id IS DISTINCT FROM ''executie-tichete''::text),'
                     || 'executie_tichete_obiect_r_citire:r:false:authenticated:((bucket_id IS DISTINCT FROM ''executie-tichete''::text) OR fn_executie_tichet_obiect_permis(name)):-,'
                     || 'executie_tichete_obiect_r_incarcare:a:false:authenticated:-:((bucket_id IS DISTINCT FROM ''executie-tichete''::text) OR ((owner_id = (auth.uid())::text) AND fn_executie_tichet_obiect_permis(name))),'
                     || 'executie_tichete_obiect_r_modificare:w:false:anon+authenticated:(bucket_id IS DISTINCT FROM ''executie-tichete''::text):(bucket_id IS DISTINCT FROM ''executie-tichete''::text),'
                     || 'executie_tichete_obiect_r_stergere:d:false:anon+authenticated:(bucket_id IS DISTINCT FROM ''executie-tichete''::text):-' THEN
    RAISE EXCEPTION '20270401a post: politicile bucket-ului executie-tichete nu sunt cele declarate (%)', s;
  END IF;
  -- bucket-ul: privat, 10 MiB, exact cele 2 tipuri
  IF NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'executie-tichete' AND b.name = 'executie-tichete' AND b.public IS FALSE
                   AND b.file_size_limit = 10485760 AND b.allowed_mime_types = ARRAY['image/jpeg', 'application/pdf']) THEN
    RAISE EXCEPTION '20270401a post: bucket-ul executie-tichete nu are forma declarata';
  END IF;
  -- trigger-ele: exact cele 13, active, pe functiile lor
  s := (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype::text || ':' || t.tgenabled::text || ':'
                          || t.tgfoid::regprocedure::text || ':' || t.tgnargs::text || ':' || (t.tgqual IS NULL)::text, ','
                          ORDER BY t.tgrelid::regclass::text, t.tgname)
          FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN ('public.executie_tichete'::regclass, 'public.executie_tichete_comentarii'::regclass,
            'public.executie_tichete_atasamente'::regclass, 'public.executie_tichete_istoric'::regclass));
  IF s IS DISTINCT FROM 'executie_tichete.executie_tichete_fara_stergere:11:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete.executie_tichete_fara_truncate:34:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete.executie_tichete_garda:23:O:trg_executie_tichet_garda():0:true,'
                     || 'executie_tichete.executie_tichete_istoric:21:O:trg_executie_tichet_istoric():0:true,'
                     || 'executie_tichete_atasamente.executie_tichete_atasamente_autor:7:O:trg_executie_tichet_autor():0:true,'
                     || 'executie_tichete_atasamente.executie_tichete_atasamente_fara_truncate:34:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete_atasamente.executie_tichete_atasamente_imuabil:27:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete_atasamente.executie_tichete_atasamente_istoric:5:O:trg_executie_tichet_atasament_istoric():0:true,'
                     || 'executie_tichete_comentarii.executie_tichete_comentarii_autor:7:O:trg_executie_tichet_autor():0:true,'
                     || 'executie_tichete_comentarii.executie_tichete_comentarii_fara_truncate:34:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete_comentarii.executie_tichete_comentarii_imuabil:27:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete_istoric.executie_tichete_istoric_fara_truncate:34:O:trg_executie_tichet_doar_adaugare():0:true,'
                     || 'executie_tichete_istoric.executie_tichete_istoric_imuabil:27:O:trg_executie_tichet_doar_adaugare():0:true' THEN
    RAISE EXCEPTION '20270401a post: trigger-ele tabelelor tichetelor nu sunt cele declarate (%)', s;
  END IF;
  -- functiile: proprietar postgres, limbajul, volatilitatea, tipul intors, DEFINER doar cele declarate, proconfig EXACT, EXECUTE exact
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_executie_tichet_refuz(text, text, text, jsonb)', 'plpgsql', 'v', 'void', false, false, false),
      ('public.fn_executie_tichet_text_ok(text, integer)', 'sql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_tichet_text_lung_ok(text, integer)', 'sql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_tichet_cale_ok(text)', 'sql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_tichet_id(jsonb)', 'sql', 'i', 'bigint', false, false, false),
      ('public.fn_executie_tichet_data(jsonb)', 'plpgsql', 'i', 'date', false, false, false),
      ('public.trg_executie_tichet_garda()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.trg_executie_tichet_istoric()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.trg_executie_tichet_autor()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.trg_executie_tichet_atasament_istoric()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.trg_executie_tichet_doar_adaugare()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.fn_executie_tichet_poate_deschide(bigint)', 'sql', 's', 'boolean', true, false, false),
      ('public.fn_executie_tichet_poate_gestiona(bigint)', 'sql', 's', 'boolean', true, false, false),
      ('public.fn_executie_tichet_obiect_permis(text)', 'plpgsql', 's', 'boolean', true, true, false),
      ('public.fn_executie_tichet_valideaza(jsonb, boolean)', 'plpgsql', 's', 'void', false, false, false),
      ('public.fn_executie_tichet_curata(text)', 'sql', 'i', 'text', false, false, false),
      ('public.fn_executie_tichet_negasit()', 'plpgsql', 'v', 'void', false, false, false),
      ('public.fn_executie_tichet_blocheaza(bigint, bigint)', 'plpgsql', 'v', 'executie_tichete', false, false, false),
      ('public.fn_executie_tichet_deschide(uuid, jsonb)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichet_modifica(bigint, bigint, jsonb)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichet_inchide(bigint, bigint, text)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichet_redeschide(bigint, bigint, text)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichet_comenteaza(bigint, uuid, text)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichet_ataseaza(bigint, text, text, text)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_tichete_lista(bigint)', 'plpgsql', 's', 'jsonb', true, true, false),
      ('public.fn_executie_tichet_detalii(bigint)', 'plpgsql', 's', 'jsonb', true, true, false)
    ) v(semnatura, limbaj, volatil, intoarce, definer, client, cu_lock) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(r.semnatura)) q;
    IF to_regprocedure(r.semnatura) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)
                         AND pg_get_userbyid(p.proowner) = 'postgres'
                         AND p.prolang = (SELECT l.oid FROM pg_language l WHERE l.lanname = r.limbaj)
                         AND p.provolatile = r.volatil AND format_type(p.prorettype, NULL) = r.intoarce AND NOT p.proretset
                         AND p.prosecdef = r.definer AND p.prokind = 'f'
                         AND p.proconfig IS NOT DISTINCT FROM (CASE WHEN r.cu_lock THEN ARRAY['search_path=public, pg_temp', 'lock_timeout=2s']
                                                                  ELSE ARRAY['search_path=public, pg_temp'] END))
       OR v_acl IS DISTINCT FROM (CASE WHEN r.client THEN ARRAY['authenticated|EXECUTE|false', 'postgres|EXECUTE|false'] ELSE ARRAY['postgres|EXECUTE|false'] END)::text[] THEN
      RAISE EXCEPTION '20270401a post: functia % nu are proprietarul / limbajul / volatilitatea / securitatea / setarile / drepturile declarate (%)',
        r.semnatura, v_acl;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%')) <> 26 THEN
    RAISE EXCEPTION '20270401a post: numarul functiilor tichetelor difera de cel declarat (26)';
  END IF;
  -- tabelele si bucket-ul sunt goale (nicio data scrisa de migrare in afara randului bucket-ului)
  IF EXISTS (SELECT 1 FROM public.executie_tichete) OR EXISTS (SELECT 1 FROM public.executie_tichete_istoric)
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'executie-tichete') THEN
    RAISE EXCEPTION '20270401a post: tabelele / bucket-ul tichetelor trebuie sa fie goale';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270401a('dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270401a(text);
DROP FUNCTION pg_temp.structura_20270401a();

NOTIFY pgrst, 'reload schema';
