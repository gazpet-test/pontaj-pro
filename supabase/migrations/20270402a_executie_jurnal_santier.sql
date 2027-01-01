-- Version 20270402100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270402a - Executie -> Rest de decontat: JURNALUL DE SANTIER (versiuni confirmate, cantitatile pe articol si pe zi) si OFERTA DOCLIB pe
--   devize (totalurile fiecarui deviz: cheltuieli directe, indirecte, profit, total general), plus citirea lor pentru comparatia pe data aleasa.
--   Contractul cu ecranul: src/restDecontat/jurnalEcranLogica.js (payload-urile), IncarcareJurnal.jsx, IncarcareOfertaDoclib.jsx, ComparatieJurnal.jsx.
-- Depinde de 20270105a (Rest de decontat: fn_rest_decontat_drept, fn_rest_decontat_confirma_baza, fn_rest_decontat_baza_proiect) si de lantul de
--   drept 20261209a; amprentele lor (inchiderea tranzitiva completa, inclusiv trigger-ele tabelelor scrise) sunt verificate inainte si dupa
--   (LANT_20270402a). Fara 20270105a aplicata, migrarea refuza (nimic schimbat).
-- Ce face (DOAR obiecte noi; nicio schimbare pe tabele / functii existente; niciun drept pe module; nicio data scrisa):
--   * executie_oferta_lot (un apel de confirmare a ofertei pe UN obiect: amprenta lotului = sha256 peste amprentele fisierelor .xls, sortate)
--     si executie_oferta_deviz (cate un rand pe deviz: fisierul, numarul articolelor, suma lor, totalurile din blocul de control, factorul
--     total general / cheltuieli directe din articole calculat de server). Liniile ofertei intra in baza PRIN RPC-UL EXISTENT
--     fn_rest_decontat_confirma_baza (aceleasi reguli: chei, UM, inlocuire, istoric); tabelele noi pastreaza doar ce nu are loc in
--     proiect_articole (indirecte + profit, alte cheltuieli directe, starea citirii, acceptul cu motiv al unei baze incomplete).
--   * executie_jurnal_versiune (o versiune confirmata a jurnalului: amprenta fisierului, cine / cand, prima / ultima zi cu cantitati calculate
--     de server, data raportului, acceptarile explicite), executie_jurnal_articol (randurile jurnalului), executie_jurnal_cantitate (cantitatile
--     nenule pe articol si pe zi). O singura versiune ACTIVA pe proiect; cea noua o inlocuieste, istoricul ramane (nimic sters).
--   * Drepturile: EXACT cele ale Rest de decontat (fn_rest_decontat_drept, o singura definitie, L19): citire = 'citire', scriere = 'confirmare'.
--     Nimic nou acordat. Tabelele: RLS + SELECT pentru authenticated pe dreptul de citire; nicio scriere directa (fara INSERT / UPDATE /
--     DELETE acordate; garda trigger-ului cere marcajul tranzactiei pus de RPC-uri; DELETE si TRUNCATE refuzate mereu).
--   * RPC-uri (SECURITY DEFINER, search_path fix, EXECUTE doar authenticated):
--       fn_executie_jurnal_stare(proiect)             - sonda ecranului + versiunea activa (citire);
--       fn_executie_jurnal_surse(proiect)             - intr-un singur instantaneu: oferta din baza, devizele ofertei, modificarile NR / NCS / AA
--                                                       separate pe surse, loturile ofertei, situatiile active, jurnalul activ cu cantitatile,
--                                                       lista versiunilor (citire);
--       fn_executie_jurnal_oferta_confirma(...)       - un obiect al ofertei Doclib: liniile prin fn_rest_decontat_confirma_baza + devizele,
--                                                       idempotent pe amprenta lotului (confirmare);
--       fn_executie_jurnal_confirma(...)              - o versiune a jurnalului, idempotenta pe cheia cererii, CAS pe versiunea activa,
--                                                       acceptari explicite verificate pe server (confirmare).
-- Ce NU face: nicio notificare, niciun mail, nicio automatizare; nu atinge situatiile, notele, actele sau alte module.
-- Identitate (L08): auth.uid() in fiecare RPC; NULL = refuz; confirmat_de = auth.uid() (niciodata din parametri).
-- Ordinea lock-urilor (L06), aceeasi pe toate caile de scriere ale modulului: advisory 'gazpet.rest_decontat:<proiect>' (acelasi ca in
--   fn_rest_decontat_confirma_baza / _confirma_situatie) -> proiectul FOR SHARE -> randurile proprii (la oferta, r4: intai articolele obiectului
--   FOR UPDATE, aceeasi blocare pe care o ia apoi stergerea lor in RPC-ul bazei). lock_timeout = 5s pe RPC-urile de scriere.
-- r4 (#1570): oferta unui obiect ale carui articole sunt legate de activitati din grafic (proiect_activitate_coduri, cheie in cascada spre
--   proiect_articole) = refuz 'activitati_legate' inaintea RPC-ului bazei (altfel cascada ar sterge legaturile in tacere).
-- Lock-uri la aplicare (inaintea verificarilor, tinute pana la COMMIT): executie_proiecte (SHARE ROW EXCLUSIVE, cheile straine).
-- Revenire: supabase/revenire/20270402a_executie_jurnal_santier_ROLLBACK.sql (refuza daca exista orice rand in tabelele noi).
-- Probe: supabase/tests/20270402a_executie_jurnal_santier.test.js (static), supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs
--   (PGlite: aplicarea peste 20270105a, drepturile, fluxurile, idempotenta, CAS, acceptarile, revenirea, mutanti) si
--   supabase/tests/20270402a_executie_jurnal_santier_clona.sql (drepturile pe clona, intr-o tranzactie anulata).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270402a_executie_jurnal_santier:' || txid_current() THEN
    RAISE EXCEPTION '20270402a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270402a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270402a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
SET LOCAL quote_all_identifiers = off;

-- L14 / L06: lock-urile INAINTEA verificarilor, tinute pana la COMMIT
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;

-- >>> LANT_20270402a (identic in migrare si in revenire; test: supabase/tests/20270402a_executie_jurnal_santier.test.js)
-- INCHIDEREA TRANZITIVA COMPLETA a functiilor folosite de RPC-urile si politicile modulului: chemate direct, chemate de acestea, si
-- functiile trigger-elor de pe tabelele pe care le scriu (proiect_articole, proiect_articole_istoric, prin fn_rest_decontat_confirma_baza),
-- inclusiv cele puse dinamic (trg_executie_acces_garda din inventarul 20261209a) si cele ale tabelelor atinse prin cheile straine in cascada
-- (r4: proiect_activitate_coduri, ON DELETE CASCADE spre proiect_articole; garda ei de acces 'copil' + predicatul parintelui).
-- Lista e calculata din textul migrarilor (ultima definitie) si verificata de testul static (dependenta noua nelistata = test picat).
-- Amprenta corpului (fara CR) + limbaj / volatilitate / DEFINER / proconfig / proprietar / EXECUTE; MULTIMEA EXACTA a declansatoarelor
-- ne-interne de pe tabelele scrise (r3: in plus / lipsa / oprit / alta functie / alte argumente = refuz) + MULTIMEA EXACTA a cheilor straine
-- cu actiune care scrie alt tabel (CASCADE / SET NULL / SET DEFAULT) spre tabelele scrise (r4: lista productiei, 02.01.2027).
-- O lista explicita si nu o amprenta globala a schemei: aceasta ar citi toate functiile si obiectele din public la fiecare aplicare (peste
-- plafonul de timp al migrarilor in productie), iar ce poate schimba comportamentul RPC-urilor e exact aceasta inchidere.
CREATE FUNCTION pg_temp.lant_20270402a(p_moment text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $lant$
DECLARE v_rau text;
BEGIN
  SELECT string_agg(a.semnatura, ', ' ORDER BY a.semnatura) INTO v_rau
    FROM (VALUES
      ('public.fn_rest_decontat_drept(bigint, text)', 'c1e493134dfd4882b1bc69b09b5b49ea', 'sql', 's', true, true),
      ('public.fn_rest_decontat_confirma_baza(bigint, text, bigint, bigint, text, text, text, jsonb, boolean)', '10329a0f91059d745c919f5ce4a4241d', 'plpgsql', 'v', true, true),
      ('public.fn_rest_decontat_baza_proiect(bigint)', 'af44417aa4f55946e8d913bd63f95620', 'sql', 's', true, false),
      ('public.fn_rest_decontat_obiect_confirmat(bigint, text)', '426b8b58a846df89740eb78a9323e882', 'sql', 's', true, true),
      ('public.fn_rest_decontat_cheie(text, text, text, text)', 'e53c34c70470e9722984a90b1ef2089a', 'sql', 'i', false, true),
      ('public.fn_rest_decontat_um(text)', '698a822e5c807439391c69c3bb85f202', 'sql', 'i', false, true),
      ('public.fn_rest_decontat_sursa_autorizata(text, bigint, bigint, timestamp with time zone)', 'f80653591b20e4fe4077b0d2cf2bd2a4', 'sql', 'i', false, true),
      ('public.fn_rest_decontat_chei_referite(bigint)', 'fb9cd78a6fdcd66be02ee04cf31e7df6', 'sql', 's', false, false),
      ('public.fn_rest_decontat_um_decontat_diferit(bigint, text, text)', 'eca5b9ecb9ba692547bbb872eed32163', 'sql', 's', true, true),
      ('public.fn_rest_decontat_cheie_document(bigint, text, text, text)', 'f5af3232aed00c9c4b234d8d3b742106', 'plpgsql', 'v', true, true),
      ('public.fn_rest_decontat_cheie_situatii(bigint, text)', 'af9593bcc88d3d7116c8cdf79115c45f', 'sql', 's', true, true),
      ('public.fn_rest_decontat_server()', '8de3a77b9c3984544a84b9ee3dfdd219', 'sql', 's', false, true),
      ('public.fn_rest_decontat_articole_garda()', '727178374ca47159157274d7aafc339b', 'plpgsql', 'v', false, false),
      ('public.fn_rest_decontat_istoric_garda()', 'a83b31a1864cf1c9939be89d255af3f8', 'plpgsql', 'v', false, false),
      ('public.fn_executie_acces_garda()', '35998e83e164102f8eb7dcfde6cc432b', 'plpgsql', 'v', false, false),
      ('public.fn_executie_acces_garda_copil()', '2b9d0d117b6692976d32ab2475f03ede', 'plpgsql', 'v', false, false),
      ('public.fn_executie_acces_parinte_permis(text, bigint, boolean)', '112454c743c8116ef76003b2f92e7e00', 'sql', 's', false, true),
      ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true),
      ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', 'sql', 's', true, true),
      ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', 'sql', 's', false, false),
      ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', 'sql', 's', true, false),
      ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', 'sql', 's', false, false)
    ) a(semnatura, amprenta, limbaj, volatil, definer, cu_auth)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
   WHERE p.oid IS NULL
      OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
      OR p.prolang IS DISTINCT FROM (SELECT oid FROM pg_language WHERE lanname = a.limbaj)
      OR p.provolatile IS DISTINCT FROM a.volatil
      OR p.prosecdef IS DISTINCT FROM a.definer
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR has_function_privilege('anon', p.oid, 'EXECUTE')
      OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270402a: functiile de care depinde (%) difera de amprenta revizuita sau lipsesc (20270105a neaplicata?): %', p_moment, v_rau;
  END IF;
  -- r3 (#1570): MULTIMEA EXACTA a declansatoarelor ne-interne de pe tabelele scrise prin RPC-ul bazei (proiect_articole,
  -- proiect_articole_istoric; fn_rest_decontat_confirma_baza e singura functie din inchidere care scrie tabele existente) si, r4, de pe
  -- tabelul scris prin cheia in cascada (proiect_activitate_coduri, la DELETE pe proiect_articole): numele, functia (cu amprenta corpului in
  -- lista de mai sus, impreuna cu dependentele ei), BEFORE INSERT / UPDATE / DELETE pe rand, activ, argumentele exacte, fara conditie si
  -- fara coloane. Un declansator in plus, lipsa, oprit sau schimbat = refuz (lista de pe productie, 02.01.2027).
  -- trg_executie_acces_garda e pus de 20261209a din inventar: clasa 'proiect' (argumentul = coloana proiectului) pe proiect_articole, clasa
  -- 'copil' (tipul parintelui + coloana spre el) pe proiect_activitate_coduri.
  SELECT string_agg(coalesce(a.rel, r.rel) || '.' || coalesce(a.nume, r.nume), ', ' ORDER BY coalesce(a.rel, r.rel), coalesce(a.nume, r.nume)) INTO v_rau
    FROM (VALUES ('public.proiect_activitate_coduri', 'trg_executie_acces_garda', 'public.fn_executie_acces_garda_copil()', 2, 'activitate\000activitate_id\000'),
                 ('public.proiect_articole', 'trg_executie_acces_garda', 'public.fn_executie_acces_garda()', 1, 'proiect_id\000'),
                 ('public.proiect_articole', 'trg_rest_decontat_articole_garda', 'public.fn_rest_decontat_articole_garda()', 0, ''),
                 ('public.proiect_articole_istoric', 'trg_rest_decontat_istoric_garda', 'public.fn_rest_decontat_istoric_garda()', 0, '')
         ) a(rel, nume, fn, nargs, argumente)
    FULL JOIN (SELECT 'public.' || c.relname AS rel, t.tgname::text AS nume, t.* FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE t.tgrelid IN (to_regclass('public.proiect_activitate_coduri'), to_regclass('public.proiect_articole'),
                                    to_regclass('public.proiect_articole_istoric')) AND NOT t.tgisinternal) r
      ON r.rel = a.rel AND r.nume = a.nume
   WHERE a.nume IS NULL OR r.nume IS NULL
      OR r.tgfoid IS DISTINCT FROM to_regprocedure(a.fn) OR r.tgtype IS DISTINCT FROM 31::int2 OR r.tgenabled IS DISTINCT FROM 'O'
      OR r.tgnargs IS DISTINCT FROM a.nargs::int2 OR encode(r.tgargs, 'escape') IS DISTINCT FROM a.argumente
      OR r.tgqual IS NOT NULL OR r.tgattr IS DISTINCT FROM ''::int2vector;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270402a: declansatoarele tabelelor scrise de RPC-ul bazei (%) nu sunt exact cele revizuite (in plus / lipsa / oprite / schimbate): %', p_moment, v_rau;
  END IF;
  -- r4 (#1570): MULTIMEA EXACTA a cheilor straine cu actiune care scrie ALT tabel (CASCADE / SET NULL / SET DEFAULT: declansatoarele lui
  -- ruleaza in aceeasi tranzactie) spre tabelele scrise, inclusiv spre cel atins prin cascada = lista de pe productie (02.01.2027): exact
  -- proiect_activitate_coduri.articol_id -> proiect_articole.id, ON DELETE CASCADE, ON UPDATE NO ACTION. Cheie in plus (cu actiune care
  -- scrie), lipsa, alt tabel / alta coloana / alta actiune = refuz. Cheile NO ACTION / RESTRICT in plus nu scriu nimic (refuza stergerea).
  -- fn_executie_jurnal_oferta_confirma refuza inlocuirea cand articolele obiectului au legaturi aici: cascada nu sterge nimic prin ecran.
  SELECT string_agg(coalesce(a.rel, r.rel) || '.' || coalesce(a.nume, r.nume), ', ' ORDER BY coalesce(a.rel, r.rel), coalesce(a.nume, r.nume)) INTO v_rau
    FROM (VALUES ('public.proiect_activitate_coduri', 'proiect_activitate_coduri_articol_id_fkey', 'public.proiect_articole', 'articol_id', 'id', 'c', 'a')
         ) a(rel, nume, tinta, coloana, coloana_tinta, la_stergere, la_modificare)
    FULL JOIN (SELECT format('%I.%I', n.nspname, c.relname) AS rel, k.conname::text AS nume, k.*,
                      (SELECT string_agg(x.attname::text, ',' ORDER BY u.i) FROM unnest(k.conkey) WITH ORDINALITY u(n, i)
                         JOIN pg_attribute x ON x.attrelid = k.conrelid AND x.attnum = u.n) AS coloane,
                      (SELECT string_agg(x.attname::text, ',' ORDER BY u.i) FROM unnest(k.confkey) WITH ORDINALITY u(n, i)
                         JOIN pg_attribute x ON x.attrelid = k.confrelid AND x.attnum = u.n) AS coloane_tinta
                 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE k.contype = 'f' AND k.confrelid IN (to_regclass('public.proiect_activitate_coduri'), to_regclass('public.proiect_articole'),
                                                          to_regclass('public.proiect_articole_istoric'))) r
      ON r.rel = a.rel AND r.nume = a.nume
   WHERE (a.nume IS NULL AND (r.confdeltype NOT IN ('a', 'r') OR r.confupdtype NOT IN ('a', 'r')))
      OR (r.nume IS NULL AND a.nume IS NOT NULL)
      OR (a.nume IS NOT NULL AND (r.confrelid IS DISTINCT FROM to_regclass(a.tinta) OR r.coloane IS DISTINCT FROM a.coloana
          OR r.coloane_tinta IS DISTINCT FROM a.coloana_tinta OR r.confdeltype IS DISTINCT FROM a.la_stergere OR r.confupdtype IS DISTINCT FROM a.la_modificare));
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270402a: cheile straine cu actiune in cascada spre tabelele scrise de RPC-ul bazei (%) nu sunt exact cele revizuite (in plus / lipsa / schimbate): %', p_moment, v_rau;
  END IF;
END $lant$;
-- <<< LANT_20270402a

-- >>> STRUCTURA_20270402a (identic in migrare si in revenire)
-- Structura si securitatea obiectelor noi, in forma canonica: coloanele, constrangerile (fara NOT NULL), indecsii, tabelele (proprietar,
-- RLS, drepturi), secventele, politicile, trigger-ele (si cele ale cheilor straine), regulile, mostenirea si functiile (proprietar, limbaj,
-- volatilitate, tip intors, DEFINER, proconfig, EXECUTE). Postconditia migrarii si revenirea compara md5-ul ei cu ACEEASI valoare.
CREATE FUNCTION pg_temp.structura_20270402a() RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp SET quote_all_identifiers = off AS $str$
  WITH t AS (SELECT c.oid, c.relname, c.relowner, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relpersistence, c.relreplident, c.reloptions
               FROM pg_class c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('executie_oferta_lot', 'executie_oferta_deviz', 'executie_jurnal_versiune', 'executie_jurnal_articol',
                                  'executie_jurnal_cantitate')),
  sq AS (SELECT c.oid, c.oid::regclass::text AS nume, c.relowner, c.relacl, c.relpersistence FROM pg_class c
          WHERE c.relkind = 'S'
            AND ((c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'executie\_jurnal\_%' OR c.relname LIKE 'executie\_oferta\_%'))
                 OR c.oid IN (SELECT dp.objid FROM pg_depend dp
                               WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.refobjid IN (SELECT t.oid FROM t)))),
  fn AS (SELECT p.* FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_executie\_jurnal%' OR p.proname LIKE 'trg\_executie\_jurnal%'))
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
-- <<< STRUCTURA_20270402a

DO $pre$
DECLARE r record; v_tip text;
BEGIN
  -- reaplicare = refuz
  IF to_regclass('public.executie_oferta_lot') IS NOT NULL OR to_regclass('public.executie_oferta_deviz') IS NOT NULL
     OR to_regclass('public.executie_jurnal_versiune') IS NOT NULL OR to_regclass('public.executie_jurnal_articol') IS NOT NULL
     OR to_regclass('public.executie_jurnal_cantitate') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_jurnal%' OR p.proname LIKE 'trg\_executie\_jurnal%'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname LIKE 'executie\_jurnal\_%' OR po.polname LIKE 'executie\_oferta\_%') THEN
    RAISE EXCEPTION '20270402a: obiectele jurnalului de santier exista deja (reaplicare); nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL
     OR (SELECT prorettype FROM pg_proc WHERE oid = to_regprocedure('auth.uid()')) IS DISTINCT FROM 'uuid'::regtype::oid
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270402a: lipsesc auth.uid() / rolurile aplicatiei; nimic schimbat';
  END IF;
  -- coloanele citite de functii (tipurile din 20270105a si din dump-urile de productie ale scheletelor)
  FOR r IN SELECT * FROM (VALUES
      ('executie_proiecte', 'id', '^bigint$'),
      ('profiles', 'id', '^uuid$'), ('profiles', 'name', '^(text|character varying)$'),
      ('proiect_articole', 'proiect_id', '^(integer|bigint)$'), ('proiect_articole', 'sursa', '^(text|character varying)$'),
      ('proiect_articole', 'obiect_cod', '^(text|character varying)$'), ('proiect_articole', 'obiect_nume', '^(text|character varying)$'),
      ('proiect_articole', 'deviz_cod', '^(text|character varying)$'), ('proiect_articole', 'deviz_nume', '^(text|character varying)$'),
      ('proiect_articole', 'nr', '^(text|character varying|integer)$'), ('proiect_articole', 'cod', '^(text|character varying)$'),
      ('proiect_articole', 'denumire', '^(text|character varying)$'), ('proiect_articole', 'um', '^(text|character varying)$'),
      ('proiect_articole', 'cantitate', '^(numeric|double precision|real)$'), ('proiect_articole', 'pret_unitar', '^(numeric|double precision|real)$'),
      ('proiect_articole', 'valoare', '^(numeric|double precision|real)$'),
      ('proiect_articole', 'cheie', '^text$'), ('proiect_articole', 'activ', '^boolean$'), ('proiect_articole', 'tip_rand', '^text$'),
      ('proiect_articole', 'fisier_amprenta', '^text$'), ('proiect_articole', 'confirmat_la', '^timestamp with time zone$'),
      ('executie_sl_detaliu', 'id', '^bigint$'), ('executie_sl_detaliu', 'proiect_id', '^bigint$'), ('executie_sl_detaliu', 'nr_situatie', '^text$'),
      ('executie_sl_detaliu', 'luna', '^integer$'), ('executie_sl_detaliu', 'an', '^integer$'), ('executie_sl_detaliu', 'activ', '^boolean$'),
      ('executie_sl_detaliu', 'confirmat_la', '^timestamp with time zone$'),
      ('executie_sl_detaliu_linii', 'detaliu_id', '^bigint$'), ('executie_sl_detaliu_linii', 'obiect_cod', '^text$'),
      ('executie_sl_detaliu_linii', 'deviz_cod', '^text$'), ('executie_sl_detaliu_linii', 'nr', '^text$'), ('executie_sl_detaliu_linii', 'cod', '^text$'),
      ('executie_sl_detaliu_linii', 'denumire', '^text$'), ('executie_sl_detaliu_linii', 'um', '^text$'),
      ('executie_sl_detaliu_linii', 'cantitate_perioada', '^numeric$'), ('executie_sl_detaliu_linii', 'cheie', '^text$'),
      ('executie_sl_detaliu_linii', 'tip_rand', '^text$'),
      -- r4: legaturile graficului cu articolele (citite de fn_executie_jurnal_oferta_confirma inaintea inlocuirii; tabelul nu e creat in migrari)
      ('proiect_articole', 'id', '^(integer|bigint)$'),
      ('proiect_activitate_coduri', 'articol_id', '^(integer|bigint)$'), ('proiect_activitate_coduri', 'activitate_id', '^(integer|bigint)$')
    ) v(t, c, tip) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR v_tip !~ r.tip THEN
      RAISE EXCEPTION '20270402a: coloana public.%.% lipseste sau are alt tip (%; asteptat %); nimic schimbat', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tip;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.executie_proiecte'::regclass AND k.contype = 'p'
                   AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.executie_proiecte'::regclass AND a.attname = 'id')]::int2[]) THEN
    RAISE EXCEPTION '20270402a: executie_proiecte nu are cheia primara pe id; nimic schimbat';
  END IF;
END $pre$;
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270402a('inainte'); END $lant_inainte$;

-- ── 1. Functiile de baza (fara EXECUTE pentru clienti) ──────────────────────────────────────────────────────────────────────────────────────
-- refuzul unei cereri: mesajul pentru om, codul stabil pentru ecran in HINT, detaliile in DETAIL ca JSON
CREATE FUNCTION public.fn_executie_jurnal_refuz(p_sqlstate text, p_cod text, p_mesaj text, p_detaliu jsonb DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_detaliu IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod;
  END IF;
  RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod, DETAIL = p_detaliu::text;
END $fn$;

-- o zi calendaristica 'AAAA-LL-ZZ' intre 2000-01-01 si 2100-12-31; altfel NULL (CASE imbricat: make_date doar dupa forma verificata)
CREATE FUNCTION public.fn_executie_jurnal_zi(p text) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN p ~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN
           CASE WHEN to_char(make_date(substr(p, 1, 4)::integer, substr(p, 6, 2)::integer, 1) + (substr(p, 9, 2)::integer - 1), 'YYYY-MM-DD') = p
                THEN make_date(substr(p, 1, 4)::integer, substr(p, 6, 2)::integer, substr(p, 9, 2)::integer) END END
$fn$;

-- un numar JSON cu cel mult 6 zecimale si |x| <= p_max; altfel NULL (null JSON / lipsa = NULL)
CREATE FUNCTION public.fn_executie_jurnal_numar(p jsonb, p_max numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(p) = 'number' THEN
           CASE WHEN abs((p #>> '{}')::numeric) <= p_max AND (p #>> '{}')::numeric = round((p #>> '{}')::numeric, 6) THEN (p #>> '{}')::numeric END END
$fn$;

-- codul articolului pentru potrivirea jurnal <-> oferta (oglinda codComparabil din jurnalOferta.js: majuscule, fara spatii si fara „%”)
CREATE FUNCTION public.fn_executie_jurnal_cod(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT upper(regexp_replace(coalesce(p, ''), '[[:space:]%]+', '', 'g'))
$fn$;

-- devizul e RECONCILIAT (serverul decide; oglinda: reconciliereDeviz din jurnalEcranLogica.js, paritatea testata pe PGlite pe acelasi tabel de
-- cazuri) DOAR daca: citirea e completa, fara probleme; suma articolelor (p_suma, calculata de server din linii) > 0; total directe, indirecte,
-- profit, total general sunt numere, total general > 0; alte cheltuieli directe sunt prezente exact cand devizul are randuri „alte” (altfel 0
-- sau lipsa); |total directe - (suma articolelor + alte directe)| <= min(1 leu, 1 ban x (articole + randuri alte + 1)) si
-- |total general - (total directe + indirecte + profit)| <= 3 bani. Altfel: motiv obligatoriu la confirmare si factor NULL.
CREATE FUNCTION public.fn_executie_jurnal_deviz_reconciliat(p jsonb, p_suma numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT coalesce((
    SELECT (p->>'complet')::boolean IS TRUE AND (p->>'probleme')::integer = 0
           AND p_suma > 0 AND x.td IS NOT NULL AND x.ind IS NOT NULL AND x.prof IS NOT NULL AND x.tg IS NOT NULL AND x.tg > 0
           AND (CASE WHEN x.na > 0 THEN x.alte IS NOT NULL ELSE coalesce(x.alte, 0) = 0 END)
           AND abs(x.td - (p_suma + coalesce(x.alte, 0))) <= least(1, round(0.01 * (x.art + x.na + 1), 2))
           AND abs(x.tg - (x.td + x.ind + x.prof)) <= 0.03
      FROM (SELECT public.fn_executie_jurnal_numar(p->'total_directe', 1000000000000) AS td,
                   public.fn_executie_jurnal_numar(p->'indirecte', 1000000000000) AS ind,
                   public.fn_executie_jurnal_numar(p->'profit', 1000000000000) AS prof,
                   public.fn_executie_jurnal_numar(p->'total_general', 1000000000000) AS tg,
                   public.fn_executie_jurnal_numar(p->'alte_directe', 1000000000000) AS alte,
                   coalesce((p->>'alte_randuri')::integer, 0) AS na, (p->>'articole')::integer AS art) x), false)
$fn$;

-- ── 2. Tabelele ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.executie_oferta_lot (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  obiect_k text NOT NULL,
  amprenta text NOT NULL,
  continut_md5 text NOT NULL,
  devize integer NOT NULL,
  linii integer NOT NULL,
  incomplet boolean NOT NULL,
  accept_motiv text,
  inlocuieste boolean NOT NULL,
  activ boolean NOT NULL DEFAULT true,
  retras_la timestamptz,
  confirmat_de uuid NOT NULL,
  confirmat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_oferta_lot_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{64}$' AND continut_md5 ~ '^[0-9a-f]{32}$'),
  CONSTRAINT executie_oferta_lot_numere_ck CHECK (devize BETWEEN 1 AND 500 AND linii BETWEEN 1 AND 5000),
  CONSTRAINT executie_oferta_lot_motiv_ck CHECK ((accept_motiv IS NULL OR (accept_motiv ~ '[^[:space:]]' AND length(accept_motiv) <= 2000))
                                                  AND (NOT incomplet OR accept_motiv IS NOT NULL)),
  CONSTRAINT executie_oferta_lot_retras_ck CHECK (activ = (retras_la IS NULL)),
  CONSTRAINT executie_oferta_lot_amprenta_uq UNIQUE (proiect_id, amprenta),
  CONSTRAINT executie_oferta_lot_proiect_uq UNIQUE (id, proiect_id)
);
CREATE UNIQUE INDEX executie_oferta_lot_activ_uq ON public.executie_oferta_lot (proiect_id, obiect_k) WHERE activ;
COMMENT ON TABLE public.executie_oferta_lot IS
  'Rest de decontat (20270402a): o confirmare a ofertei Doclib pe UN obiect (liniile in proiect_articole prin fn_rest_decontat_confirma_baza, cu fisier_amprenta = amprenta lotului). Scris doar prin fn_executie_jurnal_oferta_confirma.';

CREATE TABLE public.executie_oferta_deviz (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  lot_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  obiect_k text NOT NULL,
  deviz_k text NOT NULL,
  obiect_cod text NOT NULL,
  deviz_cod text NOT NULL,
  deviz_nume text,
  fisier_nume text NOT NULL,
  fisier_amprenta text NOT NULL,
  articole integer NOT NULL,
  suma_articole numeric NOT NULL,
  total_directe numeric,
  alte_directe numeric,
  alte_randuri integer NOT NULL,
  indirecte numeric,
  profit numeric,
  total_general numeric,
  factor numeric,
  complet boolean NOT NULL,
  probleme integer NOT NULL,
  reconciliat boolean NOT NULL,
  activ boolean NOT NULL DEFAULT true,
  CONSTRAINT executie_oferta_deviz_lot_fk FOREIGN KEY (lot_id, proiect_id) REFERENCES public.executie_oferta_lot (id, proiect_id),
  CONSTRAINT executie_oferta_deviz_amprenta_ck CHECK (fisier_amprenta ~ '^[0-9a-f]{64}$'),
  CONSTRAINT executie_oferta_deviz_fisier_ck CHECK (length(fisier_nume) BETWEEN 1 AND 300),
  CONSTRAINT executie_oferta_deviz_numere_ck CHECK (articole BETWEEN 1 AND 5000 AND alte_randuri BETWEEN 0 AND 9999 AND probleme >= 0
                                                    AND (factor IS NULL OR factor > 0) AND (factor IS NULL OR reconciliat)),
  CONSTRAINT executie_oferta_deviz_uq UNIQUE (lot_id, deviz_k)
);
CREATE UNIQUE INDEX executie_oferta_deviz_activ_uq ON public.executie_oferta_deviz (proiect_id, deviz_k) WHERE activ;
COMMENT ON TABLE public.executie_oferta_deviz IS
  'Rest de decontat (20270402a): totalurile unui deviz Doclib confirmat (cheltuieli directe din articole = suma_articole, alte directe, indirecte, profit, total general); reconciliat = egalitatile financiare verificate de server (fn_executie_jurnal_deviz_reconciliat); factor = total_general / suma_articole (calculat de server, NULL cand devizul nu e reconciliat). Valorile din comparatie sunt cheltuieli directe; factorul le duce la pretul ofertei.';

CREATE TABLE public.executie_jurnal_versiune (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  cheie_cerere uuid NOT NULL,
  continut_md5 text NOT NULL,
  amprenta text NOT NULL,
  fisier_nume text NOT NULL,
  versiune_cititor text NOT NULL,
  prima_zi date,
  ultima_zi date,
  data_raport date,
  articole integer NOT NULL,
  celule integer NOT NULL,
  complet boolean NOT NULL,
  probleme integer NOT NULL,
  potrivire numeric,
  acceptari jsonb NOT NULL,
  inlocuieste_id bigint REFERENCES public.executie_jurnal_versiune(id),
  activ boolean NOT NULL DEFAULT true,
  retrasa_la timestamptz,
  confirmat_de uuid NOT NULL,
  confirmat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_jurnal_versiune_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{64}$' AND continut_md5 ~ '^[0-9a-f]{32}$'),
  CONSTRAINT executie_jurnal_versiune_texte_ck CHECK (length(fisier_nume) BETWEEN 1 AND 300 AND length(versiune_cititor) BETWEEN 1 AND 40),
  CONSTRAINT executie_jurnal_versiune_numere_ck CHECK (articole BETWEEN 1 AND 5000 AND celule BETWEEN 0 AND 20000 AND probleme >= 0
                                                        AND (potrivire IS NULL OR potrivire BETWEEN 0 AND 1)),
  CONSTRAINT executie_jurnal_versiune_zile_ck CHECK ((prima_zi IS NULL) = (ultima_zi IS NULL) AND (prima_zi IS NULL OR prima_zi <= ultima_zi)
                                                      AND ((celule = 0) = (prima_zi IS NULL))),
  CONSTRAINT executie_jurnal_versiune_acceptari_ck CHECK (jsonb_typeof(acceptari) = 'object'),
  CONSTRAINT executie_jurnal_versiune_retrasa_ck CHECK (activ = (retrasa_la IS NULL)),
  CONSTRAINT executie_jurnal_versiune_cheie_uq UNIQUE (cheie_cerere),
  CONSTRAINT executie_jurnal_versiune_amprenta_uq UNIQUE (proiect_id, amprenta),
  CONSTRAINT executie_jurnal_versiune_proiect_uq UNIQUE (id, proiect_id)
);
CREATE UNIQUE INDEX executie_jurnal_versiune_activ_uq ON public.executie_jurnal_versiune (proiect_id) WHERE activ;
CREATE INDEX executie_jurnal_versiune_inlocuieste_ix ON public.executie_jurnal_versiune (inlocuieste_id) WHERE inlocuieste_id IS NOT NULL;
COMMENT ON TABLE public.executie_jurnal_versiune IS
  'Rest de decontat (20270402a): o versiune confirmata a jurnalului de santier (.xlsx). O singura versiune activa pe proiect; cea noua o retrage pe cea veche (istoricul ramane). prima_zi / ultima_zi = zilele cu cantitati, calculate de server. Scris doar prin fn_executie_jurnal_confirma.';

CREATE TABLE public.executie_jurnal_articol (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  versiune_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  cheie_jurnal text NOT NULL,
  rand integer NOT NULL,
  grup integer,
  obiect_text text,
  obiect_nr integer,
  stadiu_text text,
  deviz_cod text,
  capitol text,
  pozitie integer,
  cod text,
  faza integer,
  denumire text,
  um text,
  cantitate_oferta numeric,
  nr_renuntare numeric,
  ncs numeric,
  revizuit numeric,
  realizat_excel numeric,
  context_incert boolean NOT NULL DEFAULT false,
  incert jsonb,
  necitite jsonb,
  CONSTRAINT executie_jurnal_articol_versiune_fk FOREIGN KEY (versiune_id, proiect_id) REFERENCES public.executie_jurnal_versiune (id, proiect_id),
  CONSTRAINT executie_jurnal_articol_cheie_ck CHECK (length(cheie_jurnal) BETWEEN 1 AND 400 AND rand BETWEEN 1 AND 1000000),
  CONSTRAINT executie_jurnal_articol_json_ck CHECK ((incert IS NULL OR jsonb_typeof(incert) = 'array') AND (necitite IS NULL OR jsonb_typeof(necitite) = 'object')),
  CONSTRAINT executie_jurnal_articol_rand_uq UNIQUE (versiune_id, rand),
  CONSTRAINT executie_jurnal_articol_cheie_uq UNIQUE (versiune_id, cheie_jurnal),
  CONSTRAINT executie_jurnal_articol_versiune_uq UNIQUE (id, versiune_id)
);
COMMENT ON TABLE public.executie_jurnal_articol IS
  'Rest de decontat (20270402a): randurile unei versiuni a jurnalului (cum au fost citite de jurnalSantier.js); cheie_jurnal = identitatea randului intre versiuni (obiect | deviz sau capitol | cod | aparitia), calculata de ecran.';

CREATE TABLE public.executie_jurnal_cantitate (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  versiune_id bigint NOT NULL,
  articol_id bigint NOT NULL,
  zi date NOT NULL,
  cantitate numeric NOT NULL,
  sursa text,
  CONSTRAINT executie_jurnal_cantitate_articol_fk FOREIGN KEY (articol_id, versiune_id) REFERENCES public.executie_jurnal_articol (id, versiune_id),
  CONSTRAINT executie_jurnal_cantitate_zi_ck CHECK (zi BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'),
  CONSTRAINT executie_jurnal_cantitate_valoare_ck CHECK (cantitate <> 0 AND abs(cantitate) <= 1000000000),
  CONSTRAINT executie_jurnal_cantitate_sursa_ck CHECK (sursa IS NULL OR length(sursa) BETWEEN 1 AND 40),
  CONSTRAINT executie_jurnal_cantitate_uq UNIQUE (articol_id, zi)
);
CREATE INDEX executie_jurnal_cantitate_versiune_ix ON public.executie_jurnal_cantitate (versiune_id);
COMMENT ON TABLE public.executie_jurnal_cantitate IS
  'Rest de decontat (20270402a): cantitatile NENULE ale jurnalului, pe articol si pe zi, in UM-ul jurnalului. Scrise doar prin fn_executie_jurnal_confirma.';

-- ── 3. Garda pe tabele: scrierea doar din RPC-urile modulului (marcajul tranzactiei), doar adaugare + retragere ─────────────────────────────
-- INSERT: doar cu marcajul pus de RPC in tranzactia curenta. UPDATE: doar cu marcajul, doar activ true -> false (+ momentul retragerii), restul
-- coloanelor neschimbate. DELETE / TRUNCATE: refuzate mereu (istoricul nu se sterge; revenirea refuza daca exista randuri).
-- Marcajul = numele RPC-ului care scrie, pus STATIC in corpul lui cu SET LOCAL (modelul 20270105b: o valoare fixa, nu una construita din
-- parametri) si golit imediat dupa scrieri; SET LOCAL tine doar pana la finalul tranzactiei. Un client nu poate pune marcajul: nu are nicio
-- functie expusa care sa-l seteze, iar scrierea directa pe tabele nu ii e acordata (RLS fara politici de scriere, fara INSERT / UPDATE).
CREATE FUNCTION public.trg_executie_jurnal_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_marcaj boolean := coalesce(current_setting('gazpet.executie_jurnal_scriere', true), '')
                              IN ('fn_executie_jurnal_confirma', 'fn_executie_jurnal_oferta_confirma');
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'executie_jurnal: randurile jurnalului / ofertei nu se sterg (istoric)' USING ERRCODE = '42501', HINT = 'fara_stergere';
  END IF;
  IF NOT v_marcaj THEN
    RAISE EXCEPTION 'executie_jurnal: scrierea se face doar prin confirmarea din ecran' USING ERRCODE = '42501', HINT = 'doar_rpc';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NOT (to_jsonb(OLD) ? 'activ') OR (to_jsonb(OLD)->>'activ')::boolean IS NOT TRUE OR (to_jsonb(NEW)->>'activ')::boolean IS NOT FALSE
       OR (to_jsonb(NEW) - 'activ' - 'retras_la' - 'retrasa_la') IS DISTINCT FROM (to_jsonb(OLD) - 'activ' - 'retras_la' - 'retrasa_la') THEN
      RAISE EXCEPTION 'executie_jurnal: un rand se poate doar retrage (activ -> inactiv)' USING ERRCODE = '42501', HINT = 'doar_retragere';
    END IF;
  END IF;
  RETURN NEW;
END $fn$;

CREATE TRIGGER executie_oferta_lot_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_oferta_lot FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_oferta_lot_fara_truncate BEFORE TRUNCATE ON public.executie_oferta_lot FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_oferta_deviz_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_oferta_deviz FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_oferta_deviz_fara_truncate BEFORE TRUNCATE ON public.executie_oferta_deviz FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_versiune_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_jurnal_versiune FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_versiune_fara_truncate BEFORE TRUNCATE ON public.executie_jurnal_versiune FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_articol_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_jurnal_articol FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_articol_fara_truncate BEFORE TRUNCATE ON public.executie_jurnal_articol FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_cantitate_garda BEFORE INSERT OR UPDATE OR DELETE ON public.executie_jurnal_cantitate FOR EACH ROW EXECUTE FUNCTION public.trg_executie_jurnal_garda();
CREATE TRIGGER executie_jurnal_cantitate_fara_truncate BEFORE TRUNCATE ON public.executie_jurnal_cantitate FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_jurnal_garda();

-- ── 4. Drepturi pe tabele: citire pe dreptul Rest de decontat, nicio scriere directa ──────────────────────────────────────────────────────
ALTER TABLE public.executie_oferta_lot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_oferta_deviz ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_jurnal_versiune ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_jurnal_articol ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_jurnal_cantitate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.executie_oferta_lot, public.executie_oferta_deviz, public.executie_jurnal_versiune, public.executie_jurnal_articol,
  public.executie_jurnal_cantitate FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.executie_oferta_lot, public.executie_oferta_deviz, public.executie_jurnal_versiune, public.executie_jurnal_articol,
  public.executie_jurnal_cantitate TO authenticated;
REVOKE ALL ON SEQUENCE public.executie_oferta_lot_id_seq, public.executie_oferta_deviz_id_seq, public.executie_jurnal_versiune_id_seq,
  public.executie_jurnal_articol_id_seq, public.executie_jurnal_cantitate_id_seq FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY executie_oferta_lot_citire ON public.executie_oferta_lot FOR SELECT TO authenticated
  USING (fn_rest_decontat_drept(proiect_id, 'citire'::text));
CREATE POLICY executie_oferta_deviz_citire ON public.executie_oferta_deviz FOR SELECT TO authenticated
  USING (fn_rest_decontat_drept(proiect_id, 'citire'::text));
CREATE POLICY executie_jurnal_versiune_citire ON public.executie_jurnal_versiune FOR SELECT TO authenticated
  USING (fn_rest_decontat_drept(proiect_id, 'citire'::text));
CREATE POLICY executie_jurnal_articol_citire ON public.executie_jurnal_articol FOR SELECT TO authenticated
  USING (fn_rest_decontat_drept(proiect_id, 'citire'::text));
-- cantitatile nu au proiect_id: proiectul vine prin versiune (cheia straina compusa versiune -> proiect)
CREATE POLICY executie_jurnal_cantitate_citire ON public.executie_jurnal_cantitate FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.executie_jurnal_versiune v WHERE v.id = versiune_id AND fn_rest_decontat_drept(v.proiect_id, 'citire'::text)));

-- ── 5. Sonda ecranului + starea (citire) ───────────────────────────────────────────────────────────────────────────────────────────────────
-- {schema:'jurnal2', poate_confirma, jurnal_activ:{id, fisier_nume, prima_zi, ultima_zi, data_raport, confirmat_la, articole, celule} | null,
--  versiuni, oferta_loturi}. Fara drept de citire = 42501 (nu „nu exista”).
CREATE FUNCTION public.fn_executie_jurnal_stare(p_proiect bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'nu ai drept de citire pe Rest de decontat pentru acest proiect');
  END IF;
  RETURN jsonb_build_object(
    'schema', 'jurnal2',
    'poate_confirma', public.fn_rest_decontat_drept(p_proiect, 'confirmare'),
    'jurnal_activ', (SELECT jsonb_build_object('id', v.id, 'fisier_nume', v.fisier_nume, 'prima_zi', v.prima_zi, 'ultima_zi', v.ultima_zi,
                                               'data_raport', v.data_raport, 'confirmat_la', v.confirmat_la, 'articole', v.articole, 'celule', v.celule,
                                               'amprenta', v.amprenta)
                       FROM public.executie_jurnal_versiune v WHERE v.proiect_id = p_proiect AND v.activ),
    'versiuni', (SELECT count(*) FROM public.executie_jurnal_versiune v WHERE v.proiect_id = p_proiect),
    'oferta_loturi', (SELECT count(*) FROM public.executie_oferta_lot l WHERE l.proiect_id = p_proiect AND l.activ));
END $fn$;

-- ── 5b. Modificarile (NR / NCS / AA) pe cheie, citite SEPARAT din sursele lor (interna, fara EXECUTE pentru clienti) ─────────────────────────
-- Randurile care intra in baza sunt EXACT cele ale lui fn_rest_decontat_baza_proiect (aceeasi selectie r0 / r1 / r2, copiata: sursa autorizata,
-- obiectul confirmat, notele aprobate si active, iesite din baza cand AA-ul lor activ are deviz, AA-urile active, AA „lista completa”), in UM-ul
-- normalizat (fn_rest_decontat_um). Pe fiecare cheie: cantitatea din notele de renuntare (NR), din comenzile suplimentare (NCS), din actele
-- aditionale (AA), cu semnul din BD. SEPARAT = ecranul poate reface EXACT baza: oferta aratata ecranului (aceleasi randuri ca 'oferta' din
-- fn_executie_jurnal_surse, normalizate) + NR + NCS + AA = cantitatea din fn_rest_decontat_baza_proiect (toleranta 0,000001). Altfel revizuitul
-- cheii e NECUNOSCUT, cu motivul: lista_completa (un AA „lista completa” pe obiect inlocuieste randurile anterioare: nu sunt delte),
-- um_incert (baza are UM-uri diferite pe cheie), cantitate_lipsa (un rand fara cantitate / cu UM neconvertibil), lipsa_din_baza (cheia e in
-- oferta ecranului, dar nu in baza), sume_diferite. nou = cheia e in baza fara rand de oferta (articol adus de NCS / AA), cu datele lui.
-- r3 (#1570): PRETUL articolului nou e in ACELASI UM cu cantitatile (UM-ul normalizat al bazei): pretul randului ales de
-- fn_rest_decontat_baza_proiect (ultimul act care l-a dat, aceeasi ordine) impartit la factorul UM-ului ACELUI rand, astfel incat
-- cantitate x pret = valoarea din act (2 x „100 MC” la 5.000 = 200 MC x 50 = 10.000 lei). fn_rest_decontat_baza_proiect intoarce pretul
-- in UM-ul brut al actului, langa cantitatea normalizata: nu se foloseste direct. UM incert pe cheie sau alt rand decat cel al bazei = pret
-- necunoscut (NULL), nu ghicit.
-- Se intorc doar cheile cu modificari sau neseparate; nimic nu se deduce din diferenta neta baza - oferta.
CREATE FUNCTION public.fn_executie_jurnal_modificari(p_proiect bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH r0 AS (
    SELECT a.id::bigint AS id, a.proiect_id::bigint AS proiect_id, a.cheie, a.obiect_cod::text AS obiect_cod, a.um::text AS um,
           a.cantitate::numeric AS cantitate, a.pret_unitar::numeric AS pret_unitar, a.sursa::text AS sursa, a.nota_id, a.act_aditional_id, a.mod_import,
           public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) AS obiect_k,
           coalesce(a.confirmat_la, a.created_at::timestamptz, '-infinity'::timestamptz) AS moment
      FROM public.proiect_articole a
     WHERE a.proiect_id::bigint = p_proiect AND a.activ AND a.sursa IN ('contract_initial', 'act_aditional', 'nota_renuntare', 'nota_comanda_suplimentara')
       AND public.fn_rest_decontat_sursa_autorizata(a.sursa::text, a.nota_id, a.act_aditional_id, a.confirmat_la)
       AND (a.sursa <> 'contract_initial' OR a.confirmat_la IS NOT NULL OR NOT public.fn_rest_decontat_obiect_confirmat(p_proiect, a.obiect_cod::text))),
  aa AS (SELECT x.id::bigint AS id, coalesce(x.activ, true) AS activ, x.data_semnare::date AS data_doc,
                EXISTS (SELECT 1 FROM r0 WHERE r0.act_aditional_id = x.id::bigint) AS are_deviz
           FROM public.executie_acte_aditionale x),
  nt AS (SELECT n.id, n.activ, n.data_aprobare, n.act_aditional_id FROM public.executie_note_modificare n),
  r1 AS (
    SELECT r0.*, coalesce(aa.data_doc, nt.data_aprobare, DATE '-infinity') AS data_doc FROM r0
      LEFT JOIN aa ON aa.id = r0.act_aditional_id
      LEFT JOIN nt ON nt.id = r0.nota_id
      LEFT JOIN aa aan ON aan.id = nt.act_aditional_id
     WHERE (r0.sursa = 'contract_initial')
        OR (r0.sursa = 'act_aditional' AND coalesce(aa.activ, false))
        OR (r0.sursa IN ('nota_renuntare', 'nota_comanda_suplimentara') AND coalesce(nt.activ, false) AND nt.data_aprobare IS NOT NULL
            AND NOT (coalesce(aan.activ, false) AND coalesce(aan.are_deviz, false)))),
  lc AS (SELECT r1.proiect_id, r1.obiect_k, r1.act_aditional_id AS aa_id, min(r1.data_doc) AS data_doc, min(r1.moment) AS moment, min(r1.id) AS id
           FROM r1 WHERE r1.sursa = 'act_aditional' AND r1.mod_import = 'lista_completa' AND r1.act_aditional_id IS NOT NULL
          GROUP BY 1, 2, 3),
  r2 AS (
    SELECT r1.* FROM r1
     WHERE NOT EXISTS (SELECT 1 FROM lc WHERE lc.proiect_id = r1.proiect_id AND lc.obiect_k = r1.obiect_k
                         AND lc.aa_id IS DISTINCT FROM r1.act_aditional_id AND (r1.data_doc, r1.moment, r1.id) < (lc.data_doc, lc.moment, lc.id))),
  -- pretul: randul ales EXACT ca in fn_rest_decontat_baza_proiect (ultimul act cu pret: data documentului, momentul, id descrescator);
  -- pret_brut = pretul lui in UM-ul actului (paritate cu baza), pret_n = acelasi pret in UM-ul normalizat (pret / factorul UM-ului randului)
  s AS (SELECT r2.cheie, min(r2.obiect_k) AS obiect_k,
               sum(r2.cantitate * f.factor) FILTER (WHERE r2.sursa = 'nota_renuntare') AS nr,
               sum(r2.cantitate * f.factor) FILTER (WHERE r2.sursa = 'nota_comanda_suplimentara') AS ncs,
               sum(r2.cantitate * f.factor) FILTER (WHERE r2.sursa = 'act_aditional') AS aa,
               count(*) FILTER (WHERE r2.cantitate IS NULL OR f.factor IS NULL) AS fara_q,
               (array_agg(r2.pret_unitar ORDER BY r2.data_doc DESC, r2.moment DESC, r2.id DESC) FILTER (WHERE r2.pret_unitar IS NOT NULL))[1] AS pret_brut,
               (array_agg(r2.pret_unitar / f.factor ORDER BY r2.data_doc DESC, r2.moment DESC, r2.id DESC) FILTER (WHERE r2.pret_unitar IS NOT NULL))[1] AS pret_n
          FROM r2 LEFT JOIN LATERAL (SELECT x.factor FROM public.fn_rest_decontat_um(r2.um) x) f ON true
         GROUP BY r2.cheie),
  -- oferta EXACT cum o primeste ecranul ('oferta' din fn_executie_jurnal_surse), normalizata
  o AS (SELECT a.cheie, min(public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL)) AS obiect_k, sum(a.cantitate::numeric * f.factor) AS q,
               count(*) FILTER (WHERE a.cantitate IS NULL OR f.factor IS NULL) AS fara_q
          FROM public.proiect_articole a LEFT JOIN LATERAL (SELECT x.factor FROM public.fn_rest_decontat_um(a.um::text) x) f ON true
         WHERE a.proiect_id::bigint = p_proiect AND a.activ AND a.sursa = 'contract_initial'
           AND (a.confirmat_la IS NOT NULL OR NOT public.fn_rest_decontat_obiect_confirmat(p_proiect, a.obiect_cod::text))
         GROUP BY a.cheie),
  b AS (SELECT * FROM public.fn_rest_decontat_baza_proiect(p_proiect)),
  k AS (SELECT coalesce(b.cheie, s.cheie, o.cheie) AS cheie, b, s, o,
               coalesce(s.obiect_k, o.obiect_k, public.fn_rest_decontat_cheie(b.obiect_cod, NULL, NULL, NULL)) AS obiect_k
          FROM b FULL JOIN s ON s.cheie = b.cheie FULL JOIN o ON o.cheie = coalesce(b.cheie, s.cheie)),
  m AS (SELECT k.*, CASE
               WHEN EXISTS (SELECT 1 FROM lc WHERE lc.obiect_k = k.obiect_k) THEN 'lista_completa'
               WHEN (k.b).cheie IS NULL THEN 'lipsa_din_baza'
               WHEN (k.b).um_incert THEN 'um_incert'
               WHEN coalesce((k.s).fara_q, 0) > 0 OR coalesce((k.o).fara_q, 0) > 0 THEN 'cantitate_lipsa'
               WHEN abs(coalesce((k.o).q, 0) + coalesce((k.s).nr, 0) + coalesce((k.s).ncs, 0) + coalesce((k.s).aa, 0) - (k.b).cantitate) > 0.000001
                 THEN 'sume_diferite' END AS motiv
          FROM k)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'cheie', m.cheie, 'um', (m.b).um, 'nr', coalesce((m.s).nr, 0), 'ncs', coalesce((m.s).ncs, 0), 'aa', coalesce((m.s).aa, 0),
           'separat', m.motiv IS NULL, 'motiv', m.motiv, 'nou', (m.o).cheie IS NULL AND (m.b).cheie IS NOT NULL,
           'articol', CASE WHEN (m.o).cheie IS NULL AND (m.b).cheie IS NOT NULL THEN jsonb_build_object(
                        'obiect_cod', (m.b).obiect_cod, 'obiect_nume', (m.b).obiect_nume, 'deviz_cod', (m.b).deviz_cod, 'deviz_nume', (m.b).deviz_nume,
                        'nr', (m.b).nr, 'cod', (m.b).cod, 'denumire', (m.b).denumire, 'um', (m.b).um,
                        'pret_unitar', CASE WHEN (m.b).um_incert IS FALSE AND (m.s).pret_brut IS NOT DISTINCT FROM (m.b).pret_unitar THEN (m.s).pret_n END,
                        'tip_rand', (m.b).tip_rand) END)
           ORDER BY m.cheie), '[]'::jsonb)
    FROM m
   WHERE m.motiv IS NOT NULL OR (m.s).nr IS NOT NULL OR (m.s).ncs IS NOT NULL OR (m.s).aa IS NOT NULL
$fn$;

-- ── 6. Sursele comparatiei, intr-un singur instantaneu (o instructiune) ───────────────────────────────────────────────────────────────────
-- oferta   = randurile contract_initial care intra in baza (aceeasi conditie ca fn_rest_decontat_baza_proiect: confirmate, sau vechi pe obiect
--            neconfirmat), in UM-ul lor brut;
-- devize   = devizele Doclib ale loturilor ACTIVE ale caror randuri sunt inca in proiect_articole (aceeasi amprenta): un obiect reconfirmat pe
--            alta cale nu mai poarta totalurile vechi;
-- modificari = NR / NCS / AA pe cheie, citite SEPARAT din sursele lor si verificate fata de baza (fn_executie_jurnal_modificari; neseparat =
--            necunoscut, cu motivul; articolele noi cu datele lor) — nimic dedus din diferenta neta;
-- loturi   = toate loturile ofertei Doclib ale proiectului (amprenta, obiectul, activ / retras): reconcilierea ecranului dupa un rezultat
--            necunoscut sau o reincarcare a paginii (ce obiecte au intrat deja);
-- situatii = situatiile detaliate active cu liniile lor (cheia articolului din baza, cand exista);
-- jurnal   = versiunea activa cu articolele si cantitatile [zi, cantitate]; versiuni = toate versiunile (cine / cand / ultima zi / activa).
CREATE FUNCTION public.fn_executie_jurnal_surse(p_proiect bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_rest_decontat_drept(p_proiect, 'citire') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'nu ai drept de citire pe Rest de decontat pentru acest proiect');
  END IF;
  WITH jv AS (SELECT * FROM public.executie_jurnal_versiune x WHERE x.proiect_id = p_proiect AND x.activ)
  SELECT jsonb_build_object(
    'schema', 'jurnal2',
    'oferta', coalesce((SELECT jsonb_agg(jsonb_build_object('obiect_cod', a.obiect_cod::text, 'obiect_nume', a.obiect_nume::text, 'deviz_cod', a.deviz_cod::text,
                                                          'deviz_nume', a.deviz_nume::text, 'nr', a.nr::text, 'cod', a.cod::text, 'denumire', a.denumire::text,
                                                          'um', a.um::text, 'cantitate', a.cantitate::numeric, 'pret_unitar', a.pret_unitar::numeric,
                                                          'valoare', a.valoare::numeric, 'tip_rand', a.tip_rand, 'cheie', a.cheie,
                                                          'confirmat', a.confirmat_la IS NOT NULL, 'fisier_amprenta', a.fisier_amprenta)
                                       ORDER BY a.obiect_cod, a.deviz_cod, a.nr, a.id)
                          FROM public.proiect_articole a
                         WHERE a.proiect_id::bigint = p_proiect AND a.activ AND a.sursa = 'contract_initial'
                           AND (a.confirmat_la IS NOT NULL OR NOT public.fn_rest_decontat_obiect_confirmat(p_proiect, a.obiect_cod::text))), '[]'::jsonb),
    'devize', coalesce((SELECT jsonb_agg(jsonb_build_object('lot_id', d.lot_id, 'obiect_cod', d.obiect_cod, 'deviz_cod', d.deviz_cod, 'deviz_nume', d.deviz_nume,
                                                          'fisier_nume', d.fisier_nume, 'articole', d.articole, 'suma_articole', d.suma_articole,
                                                          'total_directe', d.total_directe, 'alte_directe', d.alte_directe, 'alte_randuri', d.alte_randuri,
                                                          'indirecte', d.indirecte, 'profit', d.profit, 'total_general', d.total_general, 'factor', d.factor,
                                                          'complet', d.complet, 'probleme', d.probleme, 'reconciliat', d.reconciliat,
                                                          'incomplet_acceptat', l.incomplet, 'accept_motiv', l.accept_motiv, 'confirmat_la', l.confirmat_la)
                                       ORDER BY d.obiect_cod, d.deviz_cod)
                          FROM public.executie_oferta_deviz d JOIN public.executie_oferta_lot l ON l.id = d.lot_id AND l.proiect_id = d.proiect_id
                         WHERE d.proiect_id = p_proiect AND d.activ AND l.activ
                           AND EXISTS (SELECT 1 FROM public.proiect_articole a WHERE a.proiect_id::bigint = p_proiect AND a.activ
                                         AND a.sursa = 'contract_initial' AND a.fisier_amprenta = l.amprenta)), '[]'::jsonb),
    'modificari', public.fn_executie_jurnal_modificari(p_proiect),
    'loturi', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'obiect_k', l.obiect_k, 'amprenta', l.amprenta, 'activ', l.activ,
                                                          'incomplet', l.incomplet, 'confirmat_la', l.confirmat_la, 'retras_la', l.retras_la)
                                         ORDER BY l.id)
                          FROM public.executie_oferta_lot l WHERE l.proiect_id = p_proiect), '[]'::jsonb),
    'situatii', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'nr_situatie', s.nr_situatie, 'luna', s.luna, 'an', s.an,
                                                            'confirmat_la', s.confirmat_la,
                                                            'linii', coalesce((SELECT jsonb_agg(jsonb_build_object('obiect_cod', l.obiect_cod, 'deviz_cod', l.deviz_cod,
                                                                                    'nr', l.nr, 'cod', l.cod, 'denumire', l.denumire, 'um', l.um,
                                                                                    'cantitate', l.cantitate_perioada, 'cheie', l.cheie, 'tip_rand', l.tip_rand)
                                                                                  ORDER BY l.id)
                                                                 FROM public.executie_sl_detaliu_linii l WHERE l.detaliu_id = s.id), '[]'::jsonb))
                                         ORDER BY s.an NULLS FIRST, s.luna NULLS FIRST, s.id)
                            FROM public.executie_sl_detaliu s WHERE s.proiect_id = p_proiect AND s.activ), '[]'::jsonb),
    'jurnal', (SELECT jsonb_build_object('id', jv.id, 'fisier_nume', jv.fisier_nume, 'amprenta', jv.amprenta, 'prima_zi', jv.prima_zi,
                                         'ultima_zi', jv.ultima_zi, 'data_raport', jv.data_raport, 'complet', jv.complet, 'probleme', jv.probleme,
                                         'potrivire', jv.potrivire, 'acceptari', jv.acceptari, 'confirmat_la', jv.confirmat_la,
                                         'articole', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                             'cheie_jurnal', a.cheie_jurnal, 'rand', a.rand, 'grup', a.grup, 'obiect_text', a.obiect_text,
                                             'obiect_nr', a.obiect_nr, 'stadiu_text', a.stadiu_text, 'deviz_cod', a.deviz_cod, 'capitol', a.capitol,
                                             'pozitie', a.pozitie, 'cod', a.cod, 'faza', a.faza, 'denumire', a.denumire, 'um', a.um,
                                             'cantitate_oferta', a.cantitate_oferta, 'nr_renuntare', a.nr_renuntare, 'ncs', a.ncs, 'revizuit', a.revizuit,
                                             'realizat_excel', a.realizat_excel, 'context_incert', a.context_incert, 'incert', a.incert, 'necitite', a.necitite,
                                             'zile', coalesce((SELECT jsonb_agg(jsonb_build_array(to_char(c.zi, 'YYYY-MM-DD'), c.cantitate) ORDER BY c.zi)
                                                                 FROM public.executie_jurnal_cantitate c WHERE c.articol_id = a.id AND c.versiune_id = jv.id), '[]'::jsonb))
                                             ORDER BY a.rand)
                                           FROM public.executie_jurnal_articol a WHERE a.versiune_id = jv.id), '[]'::jsonb))
                 FROM jv),
    'versiuni', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'fisier_nume', x.fisier_nume, 'prima_zi', x.prima_zi, 'ultima_zi', x.ultima_zi,
                                                            'data_raport', x.data_raport, 'activ', x.activ, 'confirmat_la', x.confirmat_la,
                                                            'confirmat_de', (SELECT p.name::text FROM public.profiles p WHERE p.id = x.confirmat_de),
                                                            'articole', x.articole, 'celule', x.celule, 'acceptari', x.acceptari)
                                         ORDER BY x.confirmat_la DESC, x.id DESC)
                            FROM public.executie_jurnal_versiune x WHERE x.proiect_id = p_proiect), '[]'::jsonb))
    INTO v;
  RETURN v;
END $fn$;

-- ── 7. Confirmarea ofertei Doclib, pe UN obiect ───────────────────────────────────────────────────────────────────────────────────────────
-- p_amprenta = sha256(amprentele fisierelor .xls ale obiectului, sortate, unite cu "\n") — reverificata aici; p_linii = liniile pentru
-- fn_rest_decontat_confirma_baza (articolOfertaPentruRpcBaza); p_devize = [{obiect_cod, deviz_cod, deviz_nume, fisier_nume, fisier_amprenta,
-- articole, valoare_articole, total_directe, alte_directe, alte_randuri, indirecte, profit, total_general, complet, probleme}] (numere JSON);
-- p_inlocuieste = ca la fn_rest_decontat_confirma_baza; p_motiv = obligatoriu cand un deviz e nereconciliat (fn_executie_jurnal_deviz_reconciliat:
-- citire incompleta SAU egalitatile financiare care nu se leaga; accept explicit). Factorul se scrie DOAR pentru devizele reconciliate.
-- Idempotenta (L04): acelasi lot cu acelasi continut = {deja:true}; alt continut pe aceeasi amprenta = 23505.
-- Ordinea: validari -> advisory + proiect FOR SHARE + dreptul reverificat -> articolele obiectului FOR UPDATE + legaturile graficului (r4:
-- articole legate de activitati = refuz 'activitati_legate', nimic sters) -> liniile prin RPC-ul bazei (aceleasi reguli) -> retragerea
-- lotului vechi al obiectului -> lotul + devizele. Orice refuz anuleaza tot (o tranzactie).
CREATE FUNCTION public.fn_executie_jurnal_oferta_confirma(p_proiect bigint, p_amprenta text, p_linii jsonb, p_devize jsonb, p_inlocuieste boolean,
                                                          p_motiv text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_md5 text; v_lot record; v_ob text[]; v_calc text; v_n integer; v_rau text; v_incomplet boolean;
  v_baza jsonb; v_lot_id bigint; v_motiv text := nullif(btrim(coalesce(p_motiv, '')), ''); v_sume jsonb;
  v_leg bigint; v_leg_act bigint; v_leg_art bigint;
BEGIN
  IF v_uid IS NULL THEN PERFORM public.fn_executie_jurnal_refuz('42501', 'autentificare', 'autentificare necesara'); END IF;
  IF p_proiect IS NULL OR p_amprenta IS NULL OR p_amprenta !~ '^[0-9a-f]{64}$' OR p_inlocuieste IS NULL
     OR jsonb_typeof(p_linii) IS DISTINCT FROM 'array' OR jsonb_array_length(p_linii) NOT BETWEEN 1 AND 5000
     OR jsonb_typeof(p_devize) IS DISTINCT FROM 'array' OR jsonb_array_length(p_devize) NOT BETWEEN 1 AND 500
     OR length(coalesce(p_motiv, '')) > 2000 THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'parametri', 'parametri invalizi (proiect, amprenta sha256, linii 1..5000, devize 1..500, inlocuieste, motiv <= 2000)');
  END IF;
  IF NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');
  END IF;
  -- lock-uri (L06): acelasi advisory ca RPC-urile bazei -> proiectul FOR SHARE; dreptul REVERIFICAT dupa lock (L01)
  PERFORM pg_advisory_xact_lock(hashtextextended('gazpet.rest_decontat:' || p_proiect::text, 0));
  PERFORM 1 FROM public.executie_proiecte x WHERE x.id = p_proiect FOR SHARE;
  IF NOT FOUND OR NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi oferta');
  END IF;
  -- idempotenta: amprenta lotului deja confirmata pe proiect
  v_md5 := md5(jsonb_build_array(p_amprenta, p_linii, p_devize, p_inlocuieste, v_motiv)::text);
  SELECT l.* INTO v_lot FROM public.executie_oferta_lot l WHERE l.proiect_id = p_proiect AND l.amprenta = p_amprenta;
  IF FOUND THEN
    IF v_lot.continut_md5 = v_md5 THEN
      RETURN jsonb_build_object('deja', true, 'lot_id', v_lot.id, 'obiect_k', v_lot.obiect_k, 'activ', v_lot.activ, 'devize', v_lot.devize, 'linii', v_lot.linii);
    END IF;
    PERFORM public.fn_executie_jurnal_refuz('23505', 'lot_alt_continut', 'aceleasi fisiere au fost deja confirmate pe acest proiect cu alt continut',
      jsonb_build_object('lot_id', v_lot.id));
  END IF;
  -- forma devizelor: exact cheile cunoscute, numere JSON, amprente distincte
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_devize) d
              WHERE jsonb_typeof(d) IS DISTINCT FROM 'object'
                 OR EXISTS (SELECT 1 FROM jsonb_object_keys(d) k WHERE k NOT IN ('obiect_cod', 'deviz_cod', 'deviz_nume', 'fisier_nume', 'fisier_amprenta',
                              'articole', 'valoare_articole', 'total_directe', 'alte_directe', 'alte_randuri', 'indirecte', 'profit', 'total_general',
                              'complet', 'probleme'))
                 OR jsonb_typeof(d->'alte_randuri') IS DISTINCT FROM 'number' OR (d->>'alte_randuri') !~ '^[0-9]{1,4}$'
                 OR jsonb_typeof(d->'obiect_cod') IS DISTINCT FROM 'string' OR jsonb_typeof(d->'deviz_cod') IS DISTINCT FROM 'string'
                 OR (d->>'deviz_cod') !~ '[^[:space:]]' OR length(d->>'deviz_cod') > 200 OR length(d->>'obiect_cod') > 200
                 OR coalesce(jsonb_typeof(d->'deviz_nume'), 'null') NOT IN ('string', 'null') OR length(coalesce(d->>'deviz_nume', '')) > 1000
                 OR jsonb_typeof(d->'fisier_nume') IS DISTINCT FROM 'string' OR length(d->>'fisier_nume') NOT BETWEEN 1 AND 300
                 OR coalesce(d->>'fisier_amprenta', '') !~ '^[0-9a-f]{64}$'
                 OR jsonb_typeof(d->'articole') IS DISTINCT FROM 'number' OR (d->>'articole') !~ '^[1-9][0-9]{0,3}$'
                 OR public.fn_executie_jurnal_numar(d->'valoare_articole', 1000000000000) IS NULL
                 OR (jsonb_typeof(d->'total_directe') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_numar(d->'total_directe', 1000000000000) IS NULL)
                 OR (jsonb_typeof(d->'alte_directe') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_numar(d->'alte_directe', 1000000000000) IS NULL)
                 OR (jsonb_typeof(d->'indirecte') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_numar(d->'indirecte', 1000000000000) IS NULL)
                 OR (jsonb_typeof(d->'profit') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_numar(d->'profit', 1000000000000) IS NULL)
                 OR (jsonb_typeof(d->'total_general') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_numar(d->'total_general', 1000000000000) IS NULL)
                 OR jsonb_typeof(d->'complet') IS DISTINCT FROM 'boolean'
                 OR jsonb_typeof(d->'probleme') IS DISTINCT FROM 'number' OR (d->>'probleme') !~ '^[0-9]{1,6}$') THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'devize_forma', 'un deviz are alte campuri decat cele cunoscute sau valori invalide');
  END IF;
  -- amprenta lotului = sha256 al amprentelor fisierelor, sortate, unite cu "\n" (reverificata: lotul e exact fisierele declarate)
  SELECT encode(sha256(convert_to(string_agg(x.a, chr(10) ORDER BY x.a COLLATE "C"), 'UTF8')), 'hex')
    INTO v_calc FROM (SELECT d->>'fisier_amprenta' AS a FROM jsonb_array_elements(p_devize) d) x;
  IF (SELECT count(DISTINCT d->>'fisier_amprenta') FROM jsonb_array_elements(p_devize) d) <> jsonb_array_length(p_devize) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'fisier_dublu', 'acelasi fisier apare de doua ori in lot');
  END IF;
  IF v_calc IS DISTINCT FROM p_amprenta THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'amprenta_lot', 'amprenta lotului nu corespunde fisierelor declarate');
  END IF;
  -- UN obiect pe apel (liniile si devizele), devize distincte
  SELECT array_agg(DISTINCT k) INTO v_ob FROM (
    SELECT public.fn_rest_decontat_cheie(x->>'obiect_cod', NULL, NULL, NULL) AS k FROM jsonb_array_elements(p_linii) x
    UNION ALL SELECT public.fn_rest_decontat_cheie(d->>'obiect_cod', NULL, NULL, NULL) FROM jsonb_array_elements(p_devize) d) z;
  IF cardinality(v_ob) <> 1 OR v_ob[1] = '' THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'un_obiect', 'un apel confirma exact un obiect (liniile si devizele au acelasi obiect, nevid)',
      jsonb_build_object('obiecte', to_jsonb(v_ob)));
  END IF;
  IF (SELECT count(DISTINCT public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL)) FROM jsonb_array_elements(p_devize) d)
     <> jsonb_array_length(p_devize) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'deviz_dublu', 'acelasi deviz apare in doua fisiere ale lotului');
  END IF;
  -- fiecare deviz: numarul liniilor si suma valorilor lor = cele declarate (toleranta 1 ban); fiecare linie apartine unui deviz declarat.
  -- Cheia (obiect, deviz) a liniilor se calculeaza O DATA (grupare), nu pe fiecare pereche deviz x linie.
  SELECT coalesce(jsonb_object_agg(z.k, jsonb_build_object('n', z.n, 's', z.s, 'nn', z.nn)), '{}'::jsonb) INTO v_sume FROM (
    SELECT public.fn_rest_decontat_cheie(x->>'obiect_cod', x->>'deviz_cod', NULL, NULL) AS k, count(*) AS n,
           sum(CASE WHEN jsonb_typeof(x->'valoare') = 'number' THEN (x->>'valoare')::numeric END) AS s,
           count(*) FILTER (WHERE jsonb_typeof(x->'valoare') IS DISTINCT FROM 'number') AS nn
      FROM jsonb_array_elements(p_linii) x GROUP BY 1) z;
  SELECT string_agg(dv.d->>'deviz_cod', ', ' ORDER BY dv.d->>'deviz_cod') INTO v_rau
    FROM (SELECT d, public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL) AS k FROM jsonb_array_elements(p_devize) d) dv
   WHERE (v_sume->dv.k->>'n')::integer IS DISTINCT FROM (dv.d->>'articole')::integer OR (v_sume->dv.k->>'nn')::integer <> 0
      OR (v_sume->dv.k->>'s') IS NULL
      OR abs((v_sume->dv.k->>'s')::numeric - public.fn_executie_jurnal_numar(dv.d->'valoare_articole', 1000000000000)) > 0.01;
  IF v_rau IS NOT NULL THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'deviz_linii', 'numarul / suma liniilor nu corespund devizelor declarate: ' || v_rau);
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_sume) k
              WHERE k NOT IN (SELECT public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL) FROM jsonb_array_elements(p_devize) d)) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'linii_fara_deviz', 'exista linii care nu apartin niciunui deviz declarat');
  END IF;
  -- baza incompleta (un deviz NERECONCILIAT: citire cu probleme SAU egalitatile financiare nu se leaga, verificate AICI pe suma calculata din
  -- linii, nu pe ce declara ecranul): doar cu accept explicit, cu motiv
  v_incomplet := EXISTS (SELECT 1 FROM jsonb_array_elements(p_devize) d
                          WHERE NOT public.fn_executie_jurnal_deviz_reconciliat(d,
                                  (v_sume->public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL)->>'s')::numeric));
  IF v_incomplet AND v_motiv IS NULL THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'incomplet_fara_motiv', 'un deviz nu e citit complet sau totalurile lui nu se leaga (nereconciliat): confirmarea cere acceptul explicit cu motiv',
      jsonb_build_object('devize', (SELECT jsonb_agg(d->>'deviz_cod' ORDER BY d->>'deviz_cod') FROM jsonb_array_elements(p_devize) d
                                      WHERE NOT public.fn_executie_jurnal_deviz_reconciliat(d,
                                              (v_sume->public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL)->>'s')::numeric))));
  END IF;
  -- r4 (#1570): LEGATURILE GRAFICULUI. RPC-ul bazei muta in istoric (DELETE) randurile contract_initial ale obiectului; cheia straina
  -- proiect_activitate_coduri.articol_id (ON DELETE CASCADE) ar sterge, in tacere, legaturile activitatilor din grafic cu aceste articole.
  -- Refuz INAINTEA RPC-ului bazei, sub acelasi lacat ca scrierea: advisory-ul proiectului (luat mai sus) + randurile articolelor care s-ar
  -- inlocui, blocate FOR UPDATE (aceeasi blocare pe care o ia stergerea lor). O legatura noua cere FOR KEY SHARE pe articol (cheia straina),
  -- deci asteapta pana la finalul acestei tranzactii; numaratoarea de dupa blocare vede orice legatura deja scrisa. Nimic nu se sterge.
  PERFORM 1 FROM public.proiect_articole a
   WHERE a.proiect_id::bigint = p_proiect AND a.sursa = 'contract_initial'
     AND public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) = v_ob[1]
   ORDER BY a.id FOR UPDATE;
  SELECT count(DISTINCT c.activitate_id), count(*), count(DISTINCT c.articol_id) INTO v_leg_act, v_leg, v_leg_art
    FROM public.proiect_activitate_coduri c JOIN public.proiect_articole a ON a.id = c.articol_id
   WHERE a.proiect_id::bigint = p_proiect AND a.sursa = 'contract_initial'
     AND public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) = v_ob[1];
  IF v_leg > 0 THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'activitati_legate',
      v_leg_act || ' activitati din grafic sunt legate de articolele acestui tronson (' || v_leg || ' legaturi pe ' || v_leg_art
        || ' articole); oferta tronsonului nu se poate reconfirma cat timp exista legaturile (s-ar pierde): ele se scot intai. Nimic nu s-a scris.',
      jsonb_build_object('activitati', v_leg_act, 'legaturi', v_leg, 'articole', v_leg_art));
  END IF;
  -- liniile: prin RPC-ul bazei (aceleasi reguli, acelasi istoric; dreptul lui e acelasi, 'confirmare')
  v_baza := public.fn_rest_decontat_confirma_baza(p_proiect, 'contract_initial', NULL, NULL, 'lista_completa', NULL, p_amprenta, p_linii, p_inlocuieste);
  -- lotul vechi al obiectului (si devizele lui) iese din starea activa; apoi lotul nou + devizele
  SET LOCAL gazpet.executie_jurnal_scriere = 'fn_executie_jurnal_oferta_confirma';
  UPDATE public.executie_oferta_deviz d SET activ = false
   WHERE d.proiect_id = p_proiect AND d.activ AND d.lot_id IN (SELECT l.id FROM public.executie_oferta_lot l WHERE l.proiect_id = p_proiect AND l.activ AND l.obiect_k = v_ob[1]);
  UPDATE public.executie_oferta_lot l SET activ = false, retras_la = now() WHERE l.proiect_id = p_proiect AND l.activ AND l.obiect_k = v_ob[1];
  -- un deviz activ al ALTUI lot pe aceeasi cheie (imposibil: cheia devizului contine obiectul) ar face indexul unic sa refuze
  INSERT INTO public.executie_oferta_lot (proiect_id, obiect_k, amprenta, continut_md5, devize, linii, incomplet, accept_motiv, inlocuieste, confirmat_de)
  VALUES (p_proiect, v_ob[1], p_amprenta, v_md5, jsonb_array_length(p_devize), jsonb_array_length(p_linii), v_incomplet,
          CASE WHEN v_incomplet THEN v_motiv END, p_inlocuieste, v_uid)
  RETURNING id INTO v_lot_id;
  INSERT INTO public.executie_oferta_deviz (lot_id, proiect_id, obiect_k, deviz_k, obiect_cod, deviz_cod, deviz_nume, fisier_nume, fisier_amprenta, articole,
                                            suma_articole, total_directe, alte_directe, alte_randuri, indirecte, profit, total_general, factor, complet,
                                            probleme, reconciliat)
  SELECT v_lot_id, p_proiect, v_ob[1], public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL), d->>'obiect_cod', d->>'deviz_cod',
         d->>'deviz_nume', d->>'fisier_nume', d->>'fisier_amprenta', (d->>'articole')::integer, q.s,
         public.fn_executie_jurnal_numar(d->'total_directe', 1000000000000), public.fn_executie_jurnal_numar(d->'alte_directe', 1000000000000),
         (d->>'alte_randuri')::integer,
         public.fn_executie_jurnal_numar(d->'indirecte', 1000000000000), public.fn_executie_jurnal_numar(d->'profit', 1000000000000),
         public.fn_executie_jurnal_numar(d->'total_general', 1000000000000),
         -- factorul (indirecte + profit peste cheltuielile directe din articole): DOAR pentru un deviz reconciliat (egalitatile verificate aici)
         CASE WHEN q.rec THEN round(public.fn_executie_jurnal_numar(d->'total_general', 1000000000000) / q.s, 6) END,
         (d->>'complet')::boolean, (d->>'probleme')::integer, q.rec
    FROM jsonb_array_elements(p_devize) d
    CROSS JOIN LATERAL (SELECT (v_sume->public.fn_rest_decontat_cheie(d->>'obiect_cod', d->>'deviz_cod', NULL, NULL)->>'s')::numeric AS s) q0
    CROSS JOIN LATERAL (SELECT q0.s, public.fn_executie_jurnal_deviz_reconciliat(d, q0.s) AS rec) q;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  SET LOCAL gazpet.executie_jurnal_scriere = '';
  IF v_n <> jsonb_array_length(p_devize) THEN
    PERFORM public.fn_executie_jurnal_refuz('P0001', 'scriere', 'devizele scrise nu corespund celor trimise');
  END IF;
  RETURN jsonb_build_object('deja', false, 'lot_id', v_lot_id, 'obiect_k', v_ob[1], 'activ', true, 'devize', v_n, 'linii', jsonb_array_length(p_linii),
                            'incomplet', v_incomplet, 'baza', v_baza);
END $fn$;

-- ── 8. Confirmarea unei versiuni a jurnalului ─────────────────────────────────────────────────────────────────────────────────────────────
-- p_cheie = cheia cererii (uuid generat de ecran o data pe intentie, L04/L05); p_activa_anterioara = id-ul versiunii active vazute de ecran
-- (NULL = niciuna) — CAS: alta versiune activa intre timp = PT409 (HTTP 409 prin PostgREST, refuz cert; 40001 ar ajunge 500 = „necunoscut”); p_date = {fisier_nume, amprenta, versiune_cititor, data_raport, prima_zi,
-- ultima_zi, complet, probleme, acceptari:{mai_veche, diferente, probleme, potrivire_motiv}, articole:[{cheie_jurnal, rand, grup, obiect_text,
-- obiect_nr, stadiu_text, deviz_cod, capitol, pozitie, cod, faza, denumire, um, cantitate_oferta, nr_renuntare, ncs, revizuit, realizat_excel,
-- context_incert, incert, necitite, zile:[[zi, cantitate, sursa]]}]}.
-- Reguli verificate AICI (nu doar in ecran): prima / ultima zi calculate din cantitati = cele declarate; o versiune MAI VECHE decat cea activa
-- (ultima zi sau data raportului mai mica) cere acceptari.mai_veche = true; cantitatile din trecut (zilele <= ultima zi a versiunii active)
-- schimbate fata de versiunea activa cer acceptari.diferente = EXACT numarul lor; potrivirea slaba cu oferta proiectului (sub 60% din codurile
-- jurnalului se gasesc in oferta, sau oferta lipseste) cere acceptari.potrivire_motiv; jurnalul citit incomplet cere acceptari.probleme = true.
CREATE FUNCTION public.fn_executie_jurnal_confirma(p_proiect bigint, p_cheie uuid, p_activa_anterioara bigint, p_date jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_md5 text; v_ex record; v_act record; v_art jsonb; v_acc jsonb; v_rau text; v_prima date; v_ultima date;
  v_celule integer; v_raport date; v_dif integer := 0; v_pot numeric; v_id bigint; v_n integer; v_mai_veche boolean := false;
BEGIN
  IF v_uid IS NULL THEN PERFORM public.fn_executie_jurnal_refuz('42501', 'autentificare', 'autentificare necesara'); END IF;
  IF p_proiect IS NULL OR p_cheie IS NULL OR jsonb_typeof(p_date) IS DISTINCT FROM 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_date) k WHERE k NOT IN ('fisier_nume', 'amprenta', 'versiune_cititor', 'data_raport', 'prima_zi',
                  'ultima_zi', 'complet', 'probleme', 'acceptari', 'articole'))
     OR jsonb_typeof(p_date->'fisier_nume') IS DISTINCT FROM 'string' OR length(p_date->>'fisier_nume') NOT BETWEEN 1 AND 300
     OR coalesce(p_date->>'amprenta', '') !~ '^[0-9a-f]{64}$'
     OR jsonb_typeof(p_date->'versiune_cititor') IS DISTINCT FROM 'string' OR length(p_date->>'versiune_cititor') NOT BETWEEN 1 AND 40
     OR jsonb_typeof(p_date->'complet') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_date->'probleme') IS DISTINCT FROM 'number' OR (p_date->>'probleme') !~ '^[0-9]{1,6}$'
     OR jsonb_typeof(p_date->'acceptari') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_date->'articole') IS DISTINCT FROM 'array' OR jsonb_array_length(p_date->'articole') NOT BETWEEN 1 AND 5000
     OR length(p_date::text) > 8000000 THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'parametri', 'cerere invalida (campurile versiunii, 1..5000 articole)');
  END IF;
  v_art := p_date->'articole'; v_acc := p_date->'acceptari';
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_acc) k WHERE k NOT IN ('mai_veche', 'diferente', 'probleme', 'potrivire_motiv'))
     OR coalesce(jsonb_typeof(v_acc->'mai_veche'), 'null') NOT IN ('boolean', 'null') OR coalesce(jsonb_typeof(v_acc->'probleme'), 'null') NOT IN ('boolean', 'null')
     OR coalesce(jsonb_typeof(v_acc->'diferente'), 'null') NOT IN ('number', 'null')
     OR (jsonb_typeof(v_acc->'diferente') = 'number' AND (v_acc->>'diferente') !~ '^[0-9]{1,6}$')
     OR coalesce(jsonb_typeof(v_acc->'potrivire_motiv'), 'null') NOT IN ('string', 'null') OR length(coalesce(v_acc->>'potrivire_motiv', '')) > 2000 THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'acceptari_forma', 'acceptarile au alte campuri decat cele cunoscute sau valori invalide');
  END IF;
  -- data raportului si zilele declarate: 'AAAA-LL-ZZ' sau null
  IF (jsonb_typeof(p_date->'data_raport') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_zi(p_date->>'data_raport') IS NULL)
     OR (jsonb_typeof(p_date->'prima_zi') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_zi(p_date->>'prima_zi') IS NULL)
     OR (jsonb_typeof(p_date->'ultima_zi') IS DISTINCT FROM 'null' AND public.fn_executie_jurnal_zi(p_date->>'ultima_zi') IS NULL) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'zi_forma', 'data raportului / prima / ultima zi nu sunt zile AAAA-LL-ZZ valide');
  END IF;
  v_raport := public.fn_executie_jurnal_zi(p_date->>'data_raport');
  IF NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi jurnalul');
  END IF;
  -- lock-uri (L06): acelasi advisory ca RPC-urile bazei -> proiectul FOR SHARE -> versiunea activa FOR UPDATE; dreptul REVERIFICAT (L01)
  PERFORM pg_advisory_xact_lock(hashtextextended('gazpet.rest_decontat:' || p_proiect::text, 0));
  PERFORM 1 FROM public.executie_proiecte x WHERE x.id = p_proiect FOR SHARE;
  IF NOT FOUND OR NOT public.fn_rest_decontat_drept(p_proiect, 'confirmare') THEN
    PERFORM public.fn_executie_jurnal_refuz('42501', 'drept', 'proiectul nu exista sau nu ai drept sa confirmi jurnalul');
  END IF;
  -- idempotenta (L04): cheia cererii deja folosita
  v_md5 := md5(p_date::text);
  SELECT x.* INTO v_ex FROM public.executie_jurnal_versiune x WHERE x.cheie_cerere = p_cheie;
  IF FOUND THEN
    IF v_ex.proiect_id = p_proiect AND v_ex.continut_md5 = v_md5 THEN
      RETURN jsonb_build_object('deja', true, 'id', v_ex.id, 'activ', v_ex.activ, 'prima_zi', v_ex.prima_zi, 'ultima_zi', v_ex.ultima_zi,
                                'articole', v_ex.articole, 'celule', v_ex.celule);
    END IF;
    PERFORM public.fn_executie_jurnal_refuz('23505', 'cheie_alt_continut', 'cheia cererii a fost folosita pentru alt continut');
  END IF;
  -- acelasi fisier deja confirmat pe proiect (in orice versiune, activa sau nu)
  SELECT x.* INTO v_ex FROM public.executie_jurnal_versiune x WHERE x.proiect_id = p_proiect AND x.amprenta = p_date->>'amprenta';
  IF FOUND THEN
    PERFORM public.fn_executie_jurnal_refuz('23505', 'fisier_deja', 'acest fisier de jurnal a fost deja confirmat pe proiect',
      jsonb_build_object('versiune_id', v_ex.id, 'activ', v_ex.activ));
  END IF;
  -- CAS pe versiunea activa
  SELECT x.* INTO v_act FROM public.executie_jurnal_versiune x WHERE x.proiect_id = p_proiect AND x.activ FOR UPDATE;
  IF (CASE WHEN FOUND THEN v_act.id END) IS DISTINCT FROM p_activa_anterioara THEN
    PERFORM public.fn_executie_jurnal_refuz('PT409', 'conflict', 'intre timp a fost confirmata alta versiune a jurnalului; reincarca si compara din nou',
      jsonb_build_object('activa', CASE WHEN FOUND THEN v_act.id END));
  END IF;
  -- forma articolelor (set-based): campurile cunoscute, tipurile, limitele
  SELECT string_agg(coalesce(x->>'rand', '?'), ', ') INTO v_rau FROM (
    SELECT x FROM jsonb_array_elements(v_art) x
     WHERE jsonb_typeof(x) IS DISTINCT FROM 'object'
        OR EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('cheie_jurnal', 'rand', 'grup', 'obiect_text', 'obiect_nr', 'stadiu_text', 'deviz_cod',
                     'capitol', 'pozitie', 'cod', 'faza', 'denumire', 'um', 'cantitate_oferta', 'nr_renuntare', 'ncs', 'revizuit', 'realizat_excel',
                     'context_incert', 'incert', 'necitite', 'zile'))
        OR jsonb_typeof(x->'cheie_jurnal') IS DISTINCT FROM 'string' OR length(x->>'cheie_jurnal') NOT BETWEEN 1 AND 400
        OR jsonb_typeof(x->'rand') IS DISTINCT FROM 'number' OR (x->>'rand') !~ '^[1-9][0-9]{0,6}$' OR (x->>'rand')::integer > 1000000
        OR EXISTS (SELECT 1 FROM unnest(ARRAY['grup', 'obiect_nr', 'pozitie', 'faza']) c
                    WHERE coalesce(jsonb_typeof(x->c), 'null') NOT IN ('number', 'null')
                       OR (jsonb_typeof(x->c) = 'number' AND (x->>c) !~ '^-?[0-9]{1,9}$'))
        OR EXISTS (SELECT 1 FROM unnest(ARRAY['obiect_text', 'stadiu_text', 'deviz_cod', 'capitol', 'cod', 'denumire', 'um']) c
                    WHERE coalesce(jsonb_typeof(x->c), 'null') NOT IN ('string', 'null') OR length(coalesce(x->>c, '')) > 2000)
        OR EXISTS (SELECT 1 FROM unnest(ARRAY['cantitate_oferta', 'nr_renuntare', 'ncs', 'revizuit', 'realizat_excel']) c
                    WHERE coalesce(jsonb_typeof(x->c), 'null') NOT IN ('number', 'null')
                       OR (jsonb_typeof(x->c) = 'number' AND public.fn_executie_jurnal_numar(x->c, 1000000000000) IS NULL))
        OR coalesce(jsonb_typeof(x->'context_incert'), 'null') NOT IN ('boolean', 'null')
        OR coalesce(jsonb_typeof(x->'incert'), 'null') NOT IN ('array', 'null') OR coalesce(jsonb_typeof(x->'necitite'), 'null') NOT IN ('object', 'null')
        OR length(coalesce(x->>'incert', '')) > 50000 OR length(coalesce(x->>'necitite', '')) > 20000
        OR jsonb_typeof(x->'zile') IS DISTINCT FROM 'array'
     LIMIT 20) z;
  IF v_rau IS NOT NULL THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'articol_forma', 'articole cu campuri necunoscute sau valori invalide (randurile ' || v_rau || ')');
  END IF;
  IF (SELECT count(DISTINCT x->>'cheie_jurnal') FROM jsonb_array_elements(v_art) x) <> jsonb_array_length(v_art)
     OR (SELECT count(DISTINCT x->>'rand') FROM jsonb_array_elements(v_art) x) <> jsonb_array_length(v_art) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'articol_dublu', 'doua articole au aceeasi cheie sau acelasi rand');
  END IF;
  -- celulele de zi: [zi, cantitate nenula, sursa?], o zi o data pe articol
  -- tabel temporar al sesiunii, calificat pg_temp (un tabel cu acelasi nume in public nu poate fi folosit in locul lui), sters la COMMIT
  CREATE TEMP TABLE IF NOT EXISTS jurnal_celule_tmp (cheie_jurnal text, zi date, cantitate numeric, sursa text, bun boolean) ON COMMIT DROP;
  TRUNCATE pg_temp.jurnal_celule_tmp;
  INSERT INTO pg_temp.jurnal_celule_tmp
  SELECT x->>'cheie_jurnal', public.fn_executie_jurnal_zi(c->>0), public.fn_executie_jurnal_numar(c->1, 1000000000),
         CASE WHEN jsonb_array_length(c) = 3 THEN c->>2 END,
         jsonb_typeof(c) = 'array' AND jsonb_array_length(c) BETWEEN 2 AND 3 AND jsonb_typeof(c->0) = 'string'
           AND (jsonb_array_length(c) = 2 OR coalesce(jsonb_typeof(c->2), 'null') IN ('string', 'null'))
    FROM jsonb_array_elements(v_art) x CROSS JOIN LATERAL jsonb_array_elements(x->'zile') c;
  GET DIAGNOSTICS v_celule = ROW_COUNT;
  IF v_celule > 20000 THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'prea_multe_celule', 'prea multe celule de zi intr-un fisier (peste 20000)');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp.jurnal_celule_tmp t WHERE NOT t.bun OR t.zi IS NULL OR t.cantitate IS NULL OR t.cantitate = 0
                OR (t.sursa IS NOT NULL AND length(t.sursa) NOT BETWEEN 1 AND 40)) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'celula_forma', 'o celula de zi are zi invalida, cantitate nula / invalida sau sursa prea lunga');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp.jurnal_celule_tmp t GROUP BY t.cheie_jurnal, t.zi HAVING count(*) > 1) THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'celula_dubla', 'aceeasi zi apare de doua ori pe acelasi articol');
  END IF;
  -- prima / ultima zi calculate aici = cele declarate (ecranul a aratat omului exact aceste zile)
  SELECT min(t.zi), max(t.zi) INTO v_prima, v_ultima FROM pg_temp.jurnal_celule_tmp t;
  IF v_prima IS DISTINCT FROM public.fn_executie_jurnal_zi(p_date->>'prima_zi') OR v_ultima IS DISTINCT FROM public.fn_executie_jurnal_zi(p_date->>'ultima_zi') THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'zile_declarate', 'prima / ultima zi declarate nu corespund cantitatilor trimise',
      jsonb_build_object('prima_zi', v_prima, 'ultima_zi', v_ultima));
  END IF;
  -- mai veche decat versiunea activa: doar cu accept explicit
  IF v_act.id IS NOT NULL THEN
    v_mai_veche := (v_ultima IS NULL AND v_act.ultima_zi IS NOT NULL) OR v_ultima < v_act.ultima_zi OR v_raport < v_act.data_raport;
    IF coalesce(v_mai_veche, false) AND (v_acc->>'mai_veche')::boolean IS NOT TRUE THEN
      PERFORM public.fn_executie_jurnal_refuz('22023', 'mai_veche', 'fisierul e mai vechi decat versiunea activa; confirmarea cere acceptul explicit',
        jsonb_build_object('activa', v_act.id, 'ultima_zi_activa', v_act.ultima_zi, 'data_raport_activa', v_act.data_raport));
    END IF;
    -- cantitatile din trecut (zilele <= ultima zi a versiunii active) schimbate: (cheie_jurnal, zi), lipsa = 0, diferenta peste 0,0005
    SELECT count(*) INTO v_dif FROM (
      SELECT coalesce(n.cheie_jurnal, o.cheie_jurnal) AS k, coalesce(n.zi, o.zi) AS zi FROM pg_temp.jurnal_celule_tmp n
        FULL JOIN (SELECT a.cheie_jurnal, c.zi, c.cantitate FROM public.executie_jurnal_cantitate c
                     JOIN public.executie_jurnal_articol a ON a.id = c.articol_id AND a.versiune_id = c.versiune_id
                    WHERE c.versiune_id = v_act.id) o ON o.cheie_jurnal = n.cheie_jurnal AND o.zi = n.zi
       WHERE coalesce(n.zi, o.zi) <= v_act.ultima_zi AND abs(coalesce(n.cantitate, 0) - coalesce(o.cantitate, 0)) > 0.0005) z;
    IF v_dif > 0 AND (v_acc->>'diferente') IS DISTINCT FROM v_dif::text THEN
      PERFORM public.fn_executie_jurnal_refuz('22023', 'diferente', 'cantitatile din trecut difera de versiunea activa; confirmarea cere acceptul explicit al diferentelor',
        jsonb_build_object('diferente', v_dif, 'activa', v_act.id));
    END IF;
  END IF;
  -- potrivirea cu oferta proiectului (codurile jurnalului gasite printre codurile ofertei din baza); slaba sau fara oferta = motiv obligatoriu
  -- (codurile ofertei calculate o data, apoi o potrivire pe egalitate; oglinda: potrivireCod din jurnalEcranLogica.js)
  WITH oc AS (SELECT DISTINCT public.fn_executie_jurnal_cod(a.cod::text) AS c FROM public.proiect_articole a
               WHERE a.proiect_id::bigint = p_proiect AND a.activ AND a.sursa = 'contract_initial'),
       j AS (SELECT public.fn_executie_jurnal_cod(x->>'cod') AS c FROM jsonb_array_elements(v_art) x)
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM oc WHERE oc.c <> '') OR NOT EXISTS (SELECT 1 FROM j WHERE j.c <> '') THEN NULL
              ELSE round((SELECT count(*) FROM j WHERE j.c <> '' AND j.c IN (SELECT oc.c FROM oc))::numeric
                         / (SELECT count(*) FROM j WHERE j.c <> ''), 4) END
    INTO v_pot;
  IF (v_pot IS NULL OR v_pot < 0.6) AND nullif(btrim(coalesce(v_acc->>'potrivire_motiv', '')), '') IS NULL THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'potrivire', 'jurnalul se potriveste slab cu oferta proiectului (poate fi de la alta lucrare); confirmarea cere un motiv',
      jsonb_build_object('potrivire', v_pot));
  END IF;
  IF ((p_date->>'complet')::boolean IS NOT TRUE OR (p_date->>'probleme')::integer > 0) AND (v_acc->>'probleme')::boolean IS NOT TRUE THEN
    PERFORM public.fn_executie_jurnal_refuz('22023', 'probleme', 'jurnalul nu e citit complet; confirmarea cere acceptul explicit');
  END IF;
  -- scrierea: versiunea veche iese din starea activa, apoi versiunea, articolele, cantitatile
  SET LOCAL gazpet.executie_jurnal_scriere = 'fn_executie_jurnal_confirma';
  IF v_act.id IS NOT NULL THEN
    UPDATE public.executie_jurnal_versiune x SET activ = false, retrasa_la = now() WHERE x.id = v_act.id AND x.activ;
  END IF;
  INSERT INTO public.executie_jurnal_versiune (proiect_id, cheie_cerere, continut_md5, amprenta, fisier_nume, versiune_cititor, prima_zi, ultima_zi, data_raport,
                                               articole, celule, complet, probleme, potrivire, acceptari, inlocuieste_id, confirmat_de)
  VALUES (p_proiect, p_cheie, v_md5, p_date->>'amprenta', p_date->>'fisier_nume', p_date->>'versiune_cititor', v_prima, v_ultima, v_raport,
          jsonb_array_length(v_art), v_celule, (p_date->>'complet')::boolean, (p_date->>'probleme')::integer, v_pot,
          jsonb_build_object('mai_veche', coalesce(v_mai_veche, false), 'diferente', v_dif,
                             'probleme', (p_date->>'complet')::boolean IS NOT TRUE OR (p_date->>'probleme')::integer > 0,
                             'potrivire_motiv', CASE WHEN v_pot IS NULL OR v_pot < 0.6 THEN btrim(v_acc->>'potrivire_motiv') END),
          v_act.id, v_uid)
  RETURNING id INTO v_id;
  INSERT INTO public.executie_jurnal_articol (versiune_id, proiect_id, cheie_jurnal, rand, grup, obiect_text, obiect_nr, stadiu_text, deviz_cod, capitol, pozitie,
                                              cod, faza, denumire, um, cantitate_oferta, nr_renuntare, ncs, revizuit, realizat_excel, context_incert, incert, necitite)
  SELECT v_id, p_proiect, x->>'cheie_jurnal', (x->>'rand')::integer, (x->>'grup')::integer, x->>'obiect_text', (x->>'obiect_nr')::integer, x->>'stadiu_text',
         x->>'deviz_cod', x->>'capitol', (x->>'pozitie')::integer, x->>'cod', (x->>'faza')::integer, x->>'denumire', x->>'um',
         public.fn_executie_jurnal_numar(x->'cantitate_oferta', 1000000000000), public.fn_executie_jurnal_numar(x->'nr_renuntare', 1000000000000),
         public.fn_executie_jurnal_numar(x->'ncs', 1000000000000), public.fn_executie_jurnal_numar(x->'revizuit', 1000000000000),
         public.fn_executie_jurnal_numar(x->'realizat_excel', 1000000000000), coalesce((x->>'context_incert')::boolean, false),
         CASE WHEN jsonb_typeof(x->'incert') = 'array' THEN x->'incert' END, CASE WHEN jsonb_typeof(x->'necitite') = 'object' THEN x->'necitite' END
    FROM jsonb_array_elements(v_art) x;
  INSERT INTO public.executie_jurnal_cantitate (versiune_id, articol_id, zi, cantitate, sursa)
  SELECT v_id, a.id, t.zi, t.cantitate, t.sursa
    FROM pg_temp.jurnal_celule_tmp t JOIN public.executie_jurnal_articol a ON a.versiune_id = v_id AND a.cheie_jurnal = t.cheie_jurnal;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  SET LOCAL gazpet.executie_jurnal_scriere = '';
  IF v_n <> v_celule THEN
    PERFORM public.fn_executie_jurnal_refuz('P0001', 'scriere', 'cantitatile scrise nu corespund celor trimise');
  END IF;
  TRUNCATE pg_temp.jurnal_celule_tmp;
  RETURN jsonb_build_object('deja', false, 'id', v_id, 'activ', true, 'inlocuieste_id', v_act.id, 'prima_zi', v_prima, 'ultima_zi', v_ultima,
                            'articole', jsonb_array_length(v_art), 'celule', v_celule, 'diferente', v_dif, 'potrivire', v_pot, 'mai_veche', coalesce(v_mai_veche, false));
END $fn$;

-- ── 9. Drepturile pe functii ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.fn_executie_jurnal_refuz(text, text, text, jsonb), public.fn_executie_jurnal_zi(text),
  public.fn_executie_jurnal_numar(jsonb, numeric), public.fn_executie_jurnal_cod(text), public.trg_executie_jurnal_garda(),
  public.fn_executie_jurnal_deviz_reconciliat(jsonb, numeric), public.fn_executie_jurnal_modificari(bigint),
  public.fn_executie_jurnal_stare(bigint), public.fn_executie_jurnal_surse(bigint),
  public.fn_executie_jurnal_oferta_confirma(bigint, text, jsonb, jsonb, boolean, text),
  public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_jurnal_stare(bigint), public.fn_executie_jurnal_surse(bigint),
  public.fn_executie_jurnal_oferta_confirma(bigint, text, jsonb, jsonb, boolean, text),
  public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb) TO authenticated;

-- ── 10. Postconditii ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE s text; v_acl text[]; r record;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270402a_executie_jurnal_santier:' || txid_current() THEN
    RAISE EXCEPTION '20270402a post: garda final invalida';
  END IF;
  s := pg_temp.structura_20270402a();
  IF md5(s) IS DISTINCT FROM '0ad0b79d2c7fe6e54b6e73f178c02a66' THEN
    RAISE EXCEPTION '20270402a post: structura jurnalului difera de cea revizuita (md5 %): %', md5(s), s;
  END IF;
  -- tabelele: proprietar postgres, RLS activ (fara FORCE), SELECT doar pentru authenticated, fara drepturi pe coloane
  FOR s IN SELECT unnest(ARRAY['executie_oferta_lot', 'executie_oferta_deviz', 'executie_jurnal_versiune', 'executie_jurnal_articol', 'executie_jurnal_cantitate']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE c.oid = ('public.' || s)::regclass AND a.grantee <> c.relowner) q;
    IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS DISTINCT FROM 'postgres'
       OR (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS NOT TRUE
       OR v_acl IS DISTINCT FROM ARRAY['authenticated|SELECT|false']::text[]
       OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('public.' || s)::regclass AND a.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270402a post: tabelul % nu are proprietarul / RLS-ul / drepturile declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
              WHERE c.relkind = 'S' AND c.relnamespace = 'public'::regnamespace
                AND (c.relname LIKE 'executie\_jurnal\_%' OR c.relname LIKE 'executie\_oferta\_%') AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION '20270402a post: o secventa are drepturi pentru alt rol decat proprietarul';
  END IF;
  -- politicile, exact
  s := (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                          || array_to_string(ARRAY(SELECT pg_get_userbyid(x) FROM unnest(po.polroles) x ORDER BY 1), '+') || ':'
                          || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
                          ',' ORDER BY po.polrelid::regclass::text, po.polname)
          FROM pg_policy po WHERE po.polrelid IN ('public.executie_oferta_lot'::regclass, 'public.executie_oferta_deviz'::regclass,
            'public.executie_jurnal_versiune'::regclass, 'public.executie_jurnal_articol'::regclass, 'public.executie_jurnal_cantitate'::regclass));
  IF s IS DISTINCT FROM 'executie_jurnal_articol.executie_jurnal_articol_citire:r:true:authenticated:fn_rest_decontat_drept(proiect_id, ''citire''::text):-,'
                     || 'executie_jurnal_cantitate.executie_jurnal_cantitate_citire:r:true:authenticated:(EXISTS ( SELECT 1
   FROM executie_jurnal_versiune v
  WHERE ((v.id = executie_jurnal_cantitate.versiune_id) AND fn_rest_decontat_drept(v.proiect_id, ''citire''::text)))):-,'
                     || 'executie_jurnal_versiune.executie_jurnal_versiune_citire:r:true:authenticated:fn_rest_decontat_drept(proiect_id, ''citire''::text):-,'
                     || 'executie_oferta_deviz.executie_oferta_deviz_citire:r:true:authenticated:fn_rest_decontat_drept(proiect_id, ''citire''::text):-,'
                     || 'executie_oferta_lot.executie_oferta_lot_citire:r:true:authenticated:fn_rest_decontat_drept(proiect_id, ''citire''::text):-' THEN
    RAISE EXCEPTION '20270402a post: politicile tabelelor nu sunt cele declarate (%)', s;
  END IF;
  -- trigger-ele: exact cele 10, active, pe garda
  s := (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype::text || ':' || t.tgenabled::text || ':'
                          || t.tgfoid::regprocedure::text || ':' || t.tgnargs::text || ':' || (t.tgqual IS NULL)::text, ','
                          ORDER BY t.tgrelid::regclass::text, t.tgname)
          FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN ('public.executie_oferta_lot'::regclass, 'public.executie_oferta_deviz'::regclass,
            'public.executie_jurnal_versiune'::regclass, 'public.executie_jurnal_articol'::regclass, 'public.executie_jurnal_cantitate'::regclass));
  IF s IS DISTINCT FROM 'executie_jurnal_articol.executie_jurnal_articol_fara_truncate:34:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_jurnal_articol.executie_jurnal_articol_garda:31:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_jurnal_cantitate.executie_jurnal_cantitate_fara_truncate:34:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_jurnal_cantitate.executie_jurnal_cantitate_garda:31:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_jurnal_versiune.executie_jurnal_versiune_fara_truncate:34:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_jurnal_versiune.executie_jurnal_versiune_garda:31:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_oferta_deviz.executie_oferta_deviz_fara_truncate:34:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_oferta_deviz.executie_oferta_deviz_garda:31:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_oferta_lot.executie_oferta_lot_fara_truncate:34:O:trg_executie_jurnal_garda():0:true,'
                     || 'executie_oferta_lot.executie_oferta_lot_garda:31:O:trg_executie_jurnal_garda():0:true' THEN
    RAISE EXCEPTION '20270402a post: trigger-ele tabelelor nu sunt cele declarate (%)', s;
  END IF;
  -- functiile: proprietar postgres, limbajul, volatilitatea, tipul intors, DEFINER doar cele declarate, proconfig EXACT, EXECUTE exact
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_executie_jurnal_refuz(text, text, text, jsonb)', 'plpgsql', 'v', 'void', false, false, false),
      ('public.fn_executie_jurnal_zi(text)', 'sql', 'i', 'date', false, false, false),
      ('public.fn_executie_jurnal_numar(jsonb, numeric)', 'sql', 'i', 'numeric', false, false, false),
      ('public.fn_executie_jurnal_cod(text)', 'sql', 'i', 'text', false, false, false),
      ('public.fn_executie_jurnal_deviz_reconciliat(jsonb, numeric)', 'sql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_jurnal_modificari(bigint)', 'sql', 's', 'jsonb', false, false, false),
      ('public.trg_executie_jurnal_garda()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.fn_executie_jurnal_stare(bigint)', 'plpgsql', 's', 'jsonb', true, true, false),
      ('public.fn_executie_jurnal_surse(bigint)', 'plpgsql', 's', 'jsonb', true, true, false),
      ('public.fn_executie_jurnal_oferta_confirma(bigint, text, jsonb, jsonb, boolean, text)', 'plpgsql', 'v', 'jsonb', true, true, true),
      ('public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb)', 'plpgsql', 'v', 'jsonb', true, true, true)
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
                         AND p.proconfig IS NOT DISTINCT FROM (CASE WHEN r.cu_lock THEN ARRAY['search_path=public, pg_temp', 'lock_timeout=5s']
                                                                  ELSE ARRAY['search_path=public, pg_temp'] END))
       OR v_acl IS DISTINCT FROM (CASE WHEN r.client THEN ARRAY['authenticated|EXECUTE|false', 'postgres|EXECUTE|false'] ELSE ARRAY['postgres|EXECUTE|false'] END)::text[] THEN
      RAISE EXCEPTION '20270402a post: functia % nu are proprietarul / limbajul / volatilitatea / securitatea / setarile / drepturile declarate (%)',
        r.semnatura, v_acl;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_jurnal%' OR p.proname LIKE 'trg\_executie\_jurnal%')) <> 11 THEN
    RAISE EXCEPTION '20270402a post: numarul functiilor jurnalului difera de cel declarat (11)';
  END IF;
  -- poarta 0e (scripts/control_0e.sql): nicio functie expusa a modulului nu scrie GUC-uri prin set_config, nu citeste request.jwt si nu
  -- interpreteaza SQL (corpul cu si fara comentarii); marcajul scrierii e un SET LOCAL static
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_executie\_jurnal%'
                AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
                AND lower(p.prosrc) ~ '(set_config|request[[:space:]]*\.[[:space:]]*jwt|\mexecute\M|\mu&|session.authorization)') THEN
    RAISE EXCEPTION '20270402a post: o functie expusa a jurnalului contine constructii refuzate de poarta 0e';
  END IF;
  -- tabelele sunt goale (nicio data scrisa de migrare)
  IF EXISTS (SELECT 1 FROM public.executie_oferta_lot) OR EXISTS (SELECT 1 FROM public.executie_oferta_deviz)
     OR EXISTS (SELECT 1 FROM public.executie_jurnal_versiune) OR EXISTS (SELECT 1 FROM public.executie_jurnal_articol)
     OR EXISTS (SELECT 1 FROM public.executie_jurnal_cantitate) THEN
    RAISE EXCEPTION '20270402a post: tabelele noi trebuie sa fie goale';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270402a('dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270402a(text);
DROP FUNCTION pg_temp.structura_20270402a();

NOTIFY pgrst, 'reload schema';
