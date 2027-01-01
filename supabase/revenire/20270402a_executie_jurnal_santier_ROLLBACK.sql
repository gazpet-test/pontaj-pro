-- Version 20270402100000. NEAPLICAT. REVENIREA lui 20270402a_executie_jurnal_santier (runner: scripts/livrare_migrare.sh, marcajul
--   gazpet.livrare_migrare = '20270402a_executie_jurnal_santier_ROLLBACK:<txid>').
-- Scoate DOAR obiectele puse de 20270402a (5 tabele, 11 functii, politicile si trigger-ele lor). REFUZA (nimic schimbat) daca:
--   * exista ORICE rand in tabelele noi (o versiune de jurnal sau un lot de oferta confirmat nu se sterge printr-o revenire: datele oamenilor
--     raman; scoaterea lor e o decizie separata, cu copie);
--   * structura sau corpurile functiilor difera de cele puse de migrare (o deriva = decizie umana, nu DROP orb);
--   * functiile de care depinde (LANT_20270402a) difera de amprenta revizuita.
-- Randurile ofertei scrise prin fn_rest_decontat_confirma_baza (proiect_articole / istoricul) NU sunt ale acestei migrari si nu se ating.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270402a_executie_jurnal_santier_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270402a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270402a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270402a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
SET LOCAL quote_all_identifiers = off;

-- lock-urile INAINTEA verificarilor (aceeasi ordine ca migrarea, apoi tabelele proprii, copii -> parinte), tinute pana la COMMIT
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.executie_jurnal_cantitate, public.executie_jurnal_articol, public.executie_jurnal_versiune,
  public.executie_oferta_deviz, public.executie_oferta_lot IN ACCESS EXCLUSIVE MODE;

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
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270402a('revenire inainte'); END $lant_inainte$;

DO $pre$
DECLARE r record; s text;
BEGIN
  s := pg_temp.structura_20270402a();
  IF md5(s) IS DISTINCT FROM '0ad0b79d2c7fe6e54b6e73f178c02a66' THEN
    RAISE EXCEPTION '20270402a revenire: structura nu e cea pusa de 20270402a (md5 %); nimic schimbat: %', md5(s), s;
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_oferta_lot) OR EXISTS (SELECT 1 FROM public.executie_oferta_deviz)
     OR EXISTS (SELECT 1 FROM public.executie_jurnal_versiune) OR EXISTS (SELECT 1 FROM public.executie_jurnal_articol)
     OR EXISTS (SELECT 1 FROM public.executie_jurnal_cantitate) THEN
    RAISE EXCEPTION '20270402a revenire: exista date confirmate (% versiuni de jurnal, % loturi de oferta); revenirea nu sterge date - nimic schimbat',
      (SELECT count(*) FROM public.executie_jurnal_versiune), (SELECT count(*) FROM public.executie_oferta_lot);
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_executie_jurnal_cod(text)', '0bc423166848e73664f0006ea9f97613'),
      ('public.fn_executie_jurnal_confirma(bigint,uuid,bigint,jsonb)', '371432731856d99def1092c0856b1e7f'),
      ('public.fn_executie_jurnal_deviz_reconciliat(jsonb,numeric)', 'ae71c88446e34b06cf2c95d45533e562'),
      ('public.fn_executie_jurnal_modificari(bigint)', '3727e5bb5751421b1ce670cde1b2df11'),
      ('public.fn_executie_jurnal_numar(jsonb,numeric)', '3f379d271c6b71ea40a29ca054f78a4c'),
      ('public.fn_executie_jurnal_oferta_confirma(bigint,text,jsonb,jsonb,boolean,text)', '3e35dc35bb3673ceed1b6a6810d80312'),
      ('public.fn_executie_jurnal_refuz(text,text,text,jsonb)', '821af67ff6290ae0246bb1b401a9186a'),
      ('public.fn_executie_jurnal_stare(bigint)', '3219d5c4ccd048b2af3fb426ca595116'),
      ('public.fn_executie_jurnal_surse(bigint)', '542cf9e4ac92d6f9d6b60aca020ebfe9'),
      ('public.fn_executie_jurnal_zi(text)', '6f2bce8c660b9db2810c0b74130b9f9b'),
      ('public.trg_executie_jurnal_garda()', '8ddf1d8eec5fbf96a3468f6b157e3e23')
    ) v(semnatura, amprenta) LOOP
    IF to_regprocedure(r.semnatura) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)) IS DISTINCT FROM r.amprenta THEN
      RAISE EXCEPTION '20270402a revenire: functia % nu e cea pusa de 20270402a (corpul difera sau lipseste); nimic schimbat', r.semnatura;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_jurnal%' OR p.proname LIKE 'trg\_executie\_jurnal%')) <> 11 THEN
    RAISE EXCEPTION '20270402a revenire: numarul functiilor jurnalului nu e 11 (o functie straina cu acelasi prefix?); nimic schimbat';
  END IF;
END $pre$;

-- schimbarea inversa: intai RPC-urile (nimeni nu mai scrie / citeste), apoi tabelele (copii -> parinte), apoi functiile interne
DROP FUNCTION public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb);
DROP FUNCTION public.fn_executie_jurnal_oferta_confirma(bigint, text, jsonb, jsonb, boolean, text);
DROP FUNCTION public.fn_executie_jurnal_surse(bigint);
DROP FUNCTION public.fn_executie_jurnal_stare(bigint);
DROP FUNCTION public.fn_executie_jurnal_modificari(bigint);
DROP FUNCTION public.fn_executie_jurnal_deviz_reconciliat(jsonb, numeric);
DROP TABLE public.executie_jurnal_cantitate;
DROP TABLE public.executie_jurnal_articol;
DROP TABLE public.executie_jurnal_versiune;
DROP TABLE public.executie_oferta_deviz;
DROP TABLE public.executie_oferta_lot;
DROP FUNCTION public.trg_executie_jurnal_garda();
DROP FUNCTION public.fn_executie_jurnal_cod(text);
DROP FUNCTION public.fn_executie_jurnal_numar(jsonb, numeric);
DROP FUNCTION public.fn_executie_jurnal_zi(text);
DROP FUNCTION public.fn_executie_jurnal_refuz(text, text, text, jsonb);

DO $post$
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270402a_executie_jurnal_santier_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270402a revenire post: garda final invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
               AND (c.relname LIKE 'executie\_jurnal\_%' OR c.relname LIKE 'executie\_oferta\_%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_jurnal%' OR p.proname LIKE 'trg\_executie\_jurnal%'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname LIKE 'executie\_jurnal\_%' OR po.polname LIKE 'executie\_oferta\_%')
     OR pg_temp.structura_20270402a() IS NOT NULL THEN
    RAISE EXCEPTION '20270402a revenire post: au ramas obiecte ale jurnalului de santier';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270402a('revenire dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270402a(text);
DROP FUNCTION pg_temp.structura_20270402a();

NOTIFY pgrst, 'reload schema';
