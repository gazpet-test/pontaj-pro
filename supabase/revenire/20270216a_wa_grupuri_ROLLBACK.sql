-- Revenire 20270216a_wa_grupuri. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Readuce EXACT starea livrată de 20270209a: scoate rolul wa_cititor, funcțiile wa.srv_lista_colectare / wa.cit_mesaje_noi / wa.cit_context, garda
--   wa_grupuri_garda cu cele două trigger-e, coloanele wa_contacte.tip / grup_jid (cu constrângerile lor) și wa_mesaje.autor_nume / autor_numar; readuce
--   corpurile wa_contacte_garda / wa.srv_mesaje_scrie / wa.srv_lista_alba identice octet cu octet cu cele din 20270209a (CREATE OR REPLACE: proprietarul,
--   drepturile rămân; verificate în postcondiții) și NOT NULL pe wa_contacte.employee_id / numar.
-- Refuz (nimic schimbat): starea nu e EXACT cea livrată de 20270216a (amprentele celor 7 funcții, structura wa_contacte / wa_mesaje, rolul wa_cititor cu
--   atributele, setările și apartenențele lui — comparate sub lock, ÎNAINTEA lui DROP ROLE); ORICE grup în wa_contacte sau ORICE autor salvat în wa_mesaje
--   (date noi: se decide separat, nu se șterge nimic; un autor golit de retenție nu mai e „salvat”).
-- IZO_PORTI: neatins — revenirea atinge doar rolul wa_cititor, schema wa, wa_contacte / wa_mesaje / wa_trimiteri și funcțiile wa_* / wa.*; nimic izo_* / executie_* / storage.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270216a_wa_grupuri_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270216120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe wa_contacte, SHARE ROW EXCLUSIVE NOWAIT pe wa_trimiteri, ACCESS EXCLUSIVE NOWAIT pe wa_mesaje (ordinea din funcții),
--   ÎNAINTEA verificărilor de stare; ocupat = 55P03 imediat, nimic schimbat (se reîncearcă).
-- Probe: scripts/pglite/test_wa_grupuri_local.mjs (aplicare → revenire → starea 20270209a EXACT → reaplicare; refuzurile).
DO $pre$
DECLARE v_plafon text; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270216a_wa_grupuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270216a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270216a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270216a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270216a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270216a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.wa_contacte') IS NULL OR to_regclass('public.wa_mesaje') IS NULL OR to_regclass('public.wa_trimiteri') IS NULL OR to_regrole('wa_cititor') IS NULL THEN
    RAISE EXCEPTION '20270216a revenire: 20270216a nu e aplicata (tabelele wa_* / rolul wa_cititor lipsesc); nimic schimbat';
  END IF;
  -- cele 7 funcții = EXACT cele livrate de 20270216a (altfel: nu e aplicată, sau o migrare ulterioară le-a schimbat)
  FOR r IN SELECT * FROM (VALUES
      -- >>> AMPRENTE 20270216a (md5 al corpurilor din migrare; scripts/pglite/test_wa_grupuri_local.mjs)
      ('public.wa_contacte_garda()', 'plpgsql', '6c83524d286c23237bb88f537ad7063e', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_grupuri_garda()', 'plpgsql', 'e4bba2900764488099de27f416fef5e0', false, 'v', 'postgres:EXECUTE'),
      ('wa.srv_mesaje_scrie(bigint,text,jsonb)', 'plpgsql', '5ede1ad40fcc4e4dd185a176734bdc7e', true, 'v', 'postgres:EXECUTE,wa_colector:EXECUTE'),
      ('wa.srv_lista_alba()', 'plpgsql', '83b74a39124163a3ac8aed3e413b6d90', true, 's', 'postgres:EXECUTE,wa_colector:EXECUTE'),
      ('wa.srv_lista_colectare()', 'plpgsql', 'fc946af6a45d5d0b9c43f99202c2ce7f', true, 's', 'postgres:EXECUTE,wa_colector:EXECUTE'),
      ('wa.cit_mesaje_noi(timestamptz,bigint,integer)', 'plpgsql', '3e3b8bb299ed9bfca10b048b71222a31', true, 's', 'postgres:EXECUTE,wa_cititor:EXECUTE'),
      ('wa.cit_context(bigint,text,integer)', 'plpgsql', 'bca43cc811e58f3fb04a08cdea6183d1', true, 's', 'postgres:EXECUTE,wa_cititor:EXECUTE')
      -- <<< AMPRENTE 20270216a
    ) v(f, limbaj, corp_md5, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.f) AND l.lanname = r.limbaj AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5 AND p.prosecdef = r.definer
                      AND p.provolatile::text = r.volatil AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                             ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                             FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN
      RAISE EXCEPTION '20270216a revenire: functia % nu e cea livrata de 20270216a (corp / limbaj / DEFINER / volatilitate / cale / proprietar / drepturi); nimic schimbat', r.f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') <> 19
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace) <> 19 THEN
    RAISE EXCEPTION '20270216a revenire: inventarul functiilor wa nu e cel livrat de 20270216a (public 19 / wa 19); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.wa_trimiteri IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.wa_mesaje IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  IF (
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_mesaje')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_mesaje') AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(i.indexname || ':' || i.indexdef, E'\n' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i
                         WHERE i.schemaname = 'public' AND i.tablename IN ('wa_contacte', 'wa_mesaje')), ''))
    ) IS DISTINCT FROM '6ba1c8d72a889ae2fa07dc79633005e3' THEN
    RAISE EXCEPTION '20270216a revenire: structura wa_contacte / wa_mesaje nu e cea livrata de 20270216a; nimic schimbat';
  END IF;
  -- date noi = refuz (nimic nu se șterge: grupurile și autorii salvați se decid separat)
  IF EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.tip IS DISTINCT FROM 'persoana' OR c.grup_jid IS NOT NULL) THEN
    RAISE EXCEPTION '20270216a revenire: exista grupuri in wa_contacte (date noi: se decide separat); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.wa_mesaje m WHERE m.autor_nume IS NOT NULL OR m.autor_numar IS NOT NULL) THEN
    RAISE EXCEPTION '20270216a revenire: exista mesaje cu autor (date noi: se decide separat); nimic schimbat';
  END IF;
  -- rolul wa_cititor = EXACT cel creat de 20270216a (L14, Jakarinos #1357 r1 P2): atributele, cele 2 setări globale (nicio setare în plus, nici pe o bază anume),
  -- nicio apartenență a lui, membrii = doar ADMIN-ul implicit al creatorului NOSUPERUSER. Parola o pune coordonatorul după aplicare (nu se compară). Orice
  -- diferență (ex. un ALTER ROLE … SET adăugat ulterior) = refuz, nu ștergere: DROP ROLE ar pierde-o în tăcere.
  IF NOT EXISTS (SELECT 1 FROM pg_roles ro WHERE ro.rolname = 'wa_cititor' AND ro.rolcanlogin AND NOT ro.rolinherit AND NOT ro.rolbypassrls AND NOT ro.rolsuper AND NOT ro.rolcreaterole
                   AND NOT ro.rolcreatedb AND NOT ro.rolreplication AND ro.rolconnlimit = 2 AND ro.rolvaliduntil IS NULL
                   AND coalesce((SELECT string_agg(CASE WHEN s.setdatabase = 0 THEN '*' ELSE coalesce((SELECT d.datname::text FROM pg_database d WHERE d.oid = s.setdatabase), '?' || s.setdatabase) END
                                                   || '=' || (SELECT string_agg(c, ';' ORDER BY c) FROM unnest(s.setconfig) c), '|' ORDER BY s.setdatabase)
                                   FROM pg_db_role_setting s WHERE s.setrole = ro.oid), '-') = '*=idle_in_transaction_session_timeout=30s;statement_timeout=20s')
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = 'wa_cititor'::regrole)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'wa_cititor'::regrole
                 AND NOT (m.member = to_regrole(current_user)::oid AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option
                          AND EXISTS (SELECT 1 FROM pg_roles g WHERE g.oid = m.grantor AND g.rolsuper)))
     OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid = 'wa_cititor'::regrole) > 1
     OR ((SELECT count(*) FROM pg_auth_members m WHERE m.roleid = 'wa_cititor'::regrole) = 1) <> ((SELECT NOT rolsuper FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION '20270216a revenire: rolul wa_cititor nu e cel creat de 20270216a (atribute / setari / apartenente); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.wa_grupuri_vecini', (
    -- >>> VECINI 20270216a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_fire', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_fire', 'wa_trimiteri', 'wa_colectari') AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace
                           AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')
                           AND tg.tgname NOT IN ('trg_wa_mesaje_grup', 'trg_wa_trimiteri_grup')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
                    AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'v_wa_fire_rezumat', 'employees', 'profiles'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE ((p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') OR p.pronamespace = 'wa'::regnamespace)
                           AND p.oid::regprocedure::text NOT IN ('wa_contacte_garda()', 'wa.srv_mesaje_scrie(bigint,text,jsonb)', 'wa.srv_lista_alba()', 'wa_grupuri_garda()',
                                                                  'wa.srv_lista_colectare()', 'wa.cit_mesaje_noi(timestamp with time zone,bigint,integer)',
                                                                  'wa.cit_context(bigint,text,integer)')), '')
      || '#' || coalesce((SELECT string_agg(i.indexname || ':' || i.indexdef, E'\n' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i
                         WHERE i.schemaname = 'public' AND i.tablename LIKE 'wa\_%' AND i.indexname <> 'wa_contacte_grup_jid_uq'), '')
      || '#' || md5(pg_get_viewdef('public.v_wa_fire_rezumat'::regclass))
      || '#' || (SELECT ro.rolcanlogin::text || ro.rolinherit::text || ro.rolbypassrls::text || ro.rolsuper::text || ro.rolcreaterole::text || ro.rolconnlimit::text
                        || ':' || coalesce((SELECT string_agg(c, ';' ORDER BY c) FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE s.setrole = ro.oid), '-')
                        || ':' || (SELECT count(*) FROM pg_auth_members m WHERE m.member = ro.oid OR m.roleid = ro.oid)::text
                   FROM pg_roles ro WHERE ro.rolname = 'wa_colector')
      || '#' || (SELECT count(*) FROM public.wa_contacte)::text || ':' || (SELECT count(*) FROM public.wa_fire)::text || ':' || (SELECT count(*) FROM public.wa_mesaje)::text
             || ':' || (SELECT count(*) FROM public.wa_trimiteri)::text || ':' || (SELECT count(*) FROM public.wa_colectari)::text
             || ':' || (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text)
    -- <<< VECINI 20270216a
    ), true);
END $stare$;

-- funcțiile urmăririi, rolul, funcția listei noi
DROP FUNCTION wa.cit_context(bigint, text, integer);
DROP FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer);
DROP FUNCTION wa.srv_lista_colectare();
REVOKE USAGE ON SCHEMA wa FROM wa_cititor;
DROP ROLE wa_cititor;
-- garda grupurilor
DROP TRIGGER trg_wa_mesaje_grup ON public.wa_mesaje;
DROP TRIGGER trg_wa_trimiteri_grup ON public.wa_trimiteri;
DROP FUNCTION public.wa_grupuri_garda();
-- corpurile din 20270209a, octet cu octet
CREATE OR REPLACE FUNCTION public.wa_contacte_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_num text := public.wa_norm_numar(NEW.numar);
BEGIN
  IF v_num IS NULL THEN RAISE EXCEPTION 'wa: numarul nu are forma asteptata (cifre, cu prefixul de tara)' USING ERRCODE = '22023'; END IF;
  NEW.numar := v_num;
  NEW.eticheta_wa := nullif(btrim(regexp_replace(coalesce(NEW.eticheta_wa, ''), '[[:space:]]+', ' ', 'g')), '');
  IF NEW.eticheta_wa IS NULL THEN RAISE EXCEPTION 'wa: eticheta conversatiei e obligatorie' USING ERRCODE = '22023'; END IF;
  NEW.nota := nullif(btrim(coalesce(NEW.nota, '')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    RETURN NEW;
  END IF;
  IF NEW.employee_id <> OLD.employee_id OR NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'wa: persoana si provenienta contactului sunt imuabile (contact nou pentru alta persoana)' USING ERRCODE = '23514';
  END IF;
  NEW.versiune := OLD.versiune + 1; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
CREATE OR REPLACE FUNCTION wa.srv_mesaje_scrie(p_contact_id bigint, p_cont text, p_mesaje jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE e jsonb; v_n integer := 0; v_exist integer := 0; v_dif text[] := '{}'; v_id bigint; v_text text; v_tip text; v_dir text; v_ora timestamptz; v_cheie text; v_at text; m record; i integer := 0;
BEGIN
  IF p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'contul trebuie sa fie owner sau asistent'); END IF;
  IF p_mesaje IS NULL OR jsonb_typeof(p_mesaje) <> 'array' OR jsonb_array_length(p_mesaje) = 0 OR jsonb_array_length(p_mesaje) > 500 THEN
    RETURN wa.refuz_json('LOT_INVALID', 'lotul e o lista de 1..500 mesaje');
  END IF;
  -- contactul ținut FOR NO KEY UPDATE cât scriem: loturile pe aceeași conversație se SERIALIZEAZĂ (două colectoare / două ferestre pe același contact nu se mai
  -- pot aștepta reciproc pe cheile unice necomise, Jakarinos r2 P2-4), dar lock-ul e compatibil cu KEY SHARE-ul FK al unui mesaj inserat de confirmarea `sent`
  -- (FOR UPDATE ar fi blocat verificarea FK → ciclu colectare ↔ confirmare, Jakarinos r3 P1-1); dezactivarea concurentă (UPDATE) așteaptă și ea
  IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = p_contact_id AND c.activ FOR NO KEY UPDATE) THEN
    RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ');
  END IF;
  -- validarea formei pe TOT lotul, înaintea oricărei scrieri
  FOR e IN SELECT x FROM jsonb_array_elements(p_mesaje) x LOOP
    i := i + 1;
    -- forma e INVALIDĂ dacă vreo verificare e adevărată SAU necunoscută (IS NOT FALSE: un NULL din lipsa unei chei nu trece, L18)
    IF (jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'cheie_sursa') IS DISTINCT FROM 'string' OR jsonb_typeof(e -> 'directie') IS DISTINCT FROM 'string'
       OR jsonb_typeof(e -> 'ora_mesaj') IS DISTINCT FROM 'string'
       OR (e ? 'tip' AND jsonb_typeof(e -> 'tip') IS DISTINCT FROM 'string') OR (e ? 'text' AND jsonb_typeof(e -> 'text') NOT IN ('string', 'null'))
       OR (e ? 'atasament_ref' AND jsonb_typeof(e -> 'atasament_ref') NOT IN ('string', 'null'))
       OR (e ->> 'cheie_sursa') !~ '^[A-Za-z0-9_@.:=+/-]{6,200}$' OR (e ->> 'cheie_sursa') LIKE 'trimitere:%' OR (e ->> 'directie') NOT IN ('trimis', 'primit')
       OR coalesce(e ->> 'tip', 'text') NOT IN ('text', 'poza', 'document', 'vocal', 'video', 'sticker', 'altul')
       OR length(coalesce(e ->> 'text', '')) > 20000 OR length(coalesce(e ->> 'atasament_ref', '')) > 300 OR coalesce(e ->> 'atasament_ref', '') ~ '[[:cntrl:]]') IS NOT FALSE THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'elementul ' || i || ' nu are forma ceruta', 'pozitie', i);
    END IF;
    BEGIN
      v_ora := (e ->> 'ora_mesaj')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'elementul ' || i || ' are ora_mesaj invalida', 'pozitie', i);
    END;
    IF (SELECT count(*) FROM jsonb_array_elements(p_mesaje) y WHERE y ->> 'cheie_sursa' = e ->> 'cheie_sursa') > 1 THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'cheie_sursa dublata in lot', 'pozitie', i);
    END IF;
    -- identitatea cheii: un mesaj deja scris pe aceeași cheie trebuie să fie al aceluiași contact și cu aceeași direcție (altfel: conflict, nimic scris)
    IF EXISTS (SELECT 1 FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = e ->> 'cheie_sursa' AND (x.contact_id <> p_contact_id OR x.directie <> (e ->> 'directie'))) THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'CONFLICT_CHEIE', 'mesaj', 'cheia sursei e deja folosita de un mesaj al altui contact sau cu alta directie', 'pozitie', i, 'cheie_sursa', e ->> 'cheie_sursa');
    END IF;
  END LOOP;
  PERFORM set_config('wa.op', 'colectare', true);
  -- inserarea într-o ordine comună deterministă a cheilor (COLLATE "C"), nu în ordinea lotului: două loturi cu aceleași chei în ordini diferite nu se pot aștepta încrucișat
  FOR e IN SELECT x FROM jsonb_array_elements(p_mesaje) x ORDER BY (x ->> 'cheie_sursa') COLLATE "C" LOOP
    v_cheie := e ->> 'cheie_sursa'; v_dir := e ->> 'directie'; v_tip := coalesce(e ->> 'tip', 'text'); v_text := nullif(e ->> 'text', ''); v_at := nullif(e ->> 'atasament_ref', '');
    v_ora := (e ->> 'ora_mesaj')::timestamptz;
    INSERT INTO public.wa_mesaje (contact_id, cont, directie, tip, ora_mesaj, text, atasament_ref, cheie_sursa, colectat_de)
    VALUES (p_contact_id, p_cont, v_dir, v_tip, v_ora, v_text, v_at, v_cheie, 'colector')
    ON CONFLICT (cont, cheie_sursa) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      v_exist := v_exist + 1;
      SELECT x.contact_id, x.directie, x.tip, x.ora_mesaj, x.text, x.atasament_ref, x.sters_la INTO m FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = v_cheie;
      IF m.contact_id <> p_contact_id OR m.directie <> v_dir THEN
        -- cursă: cheia a apărut între verificarea de dinainte și inserare, pe alt contact / altă direcție → tot lotul anulat
        RAISE EXCEPTION 'wa: cheia sursei % e deja folosita de un mesaj al altui contact sau cu alta directie', v_cheie USING ERRCODE = 'WA409';
      END IF;
      IF m.sters_la IS NULL AND (m.text IS DISTINCT FROM v_text OR m.atasament_ref IS DISTINCT FROM v_at OR m.tip <> v_tip OR m.ora_mesaj <> v_ora) THEN
        v_dif := array_append(v_dif, v_cheie);
      END IF;
    ELSE
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'inserate', v_n, 'existente', v_exist, 'diferite', to_jsonb(v_dif));
END $f$;
CREATE OR REPLACE FUNCTION wa.srv_lista_alba() RETURNS TABLE (contact_id bigint, cont text, employee_id integer, eticheta_wa text, numar text, fire_deschise bigint,
                                                    reper_cheie text, reper_ora timestamptz, ultima_reusita_la timestamptz, gol_semnalat_la timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN QUERY
  SELECT c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, count(*)::bigint, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ
    LEFT JOIN public.wa_colectari k ON k.contact_id = c.id AND k.cont = f.cont
   WHERE f.stare <> 'inchis'
   GROUP BY c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
   ORDER BY f.cont, c.id;
END $f$;
-- coloanele
ALTER TABLE public.wa_mesaje DROP COLUMN autor_numar;
ALTER TABLE public.wa_mesaje DROP COLUMN autor_nume;
ALTER TABLE public.wa_contacte DROP CONSTRAINT wa_contacte_grup_jid_uq;
ALTER TABLE public.wa_contacte DROP CONSTRAINT wa_contacte_tip_forma_ck;
ALTER TABLE public.wa_contacte DROP COLUMN grup_jid;
ALTER TABLE public.wa_contacte DROP COLUMN tip;
ALTER TABLE public.wa_contacte ALTER COLUMN employee_id SET NOT NULL;
ALTER TABLE public.wa_contacte ALTER COLUMN numar SET NOT NULL;

DO $post$
DECLARE r record;
BEGIN
  IF to_regrole('wa_cititor') IS NOT NULL THEN RAISE EXCEPTION '20270216a revenire: postconditie: rolul wa_cititor a ramas'; END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> DEPENDENTE 20270216a (starea 20270209a; scripts/pglite/test_wa_grupuri_local.mjs le verifică pe text și pe catalog)
      ('public.wa_contacte_garda()', 'public', 'wa_contacte_garda', '657c812f009b530317b2a69649aeccea', false, 'v', 'postgres:EXECUTE'),
      ('wa.srv_mesaje_scrie(bigint,text,jsonb)', 'wa', 'srv_mesaje_scrie', 'cf185f801222ee6a7495d53248b68b64', true, 'v', 'postgres:EXECUTE,wa_colector:EXECUTE'),
      ('wa.srv_lista_alba()', 'wa', 'srv_lista_alba', '04a01a8fa6658279e79d21831a8c0ec3', true, 's', 'postgres:EXECUTE,wa_colector:EXECUTE')
      -- <<< DEPENDENTE 20270216a
    ) v(f, schema, nume, corp_md5, definer, volatil, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5
                        AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl)
       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = to_regnamespace(r.schema) AND p.proname = r.nume) <> 1 THEN
      RAISE EXCEPTION '20270216a revenire: postconditie functie % (corpul din 20270209a / DEFINER / volatilitate / cale / proprietar / drepturi)', r.f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') <> 18
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace) <> 16
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname IN ('trg_wa_mesaje_grup', 'trg_wa_trimiteri_grup'))
     OR NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa'
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) e) a) = 'postgres:CREATE, postgres:USAGE, wa_colector:USAGE') THEN
    RAISE EXCEPTION '20270216a revenire: postconditie: inventarul 20270209a (functii / trigger-e / schema wa)';
  END IF;
  IF (
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_mesaje')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_mesaje') AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(i.indexname || ':' || i.indexdef, E'\n' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i
                         WHERE i.schemaname = 'public' AND i.tablename IN ('wa_contacte', 'wa_mesaje')), ''))
    ) IS DISTINCT FROM '514be9c5b8f8cb075fd59cc778d671ba' THEN
    RAISE EXCEPTION '20270216a revenire: postconditie: structura wa_contacte / wa_mesaje nu e cea din 20270209a';
  END IF;
  IF (
    -- >>> VECINI 20270216a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_fire', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_fire', 'wa_trimiteri', 'wa_colectari') AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace
                           AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'employees', 'profiles')
                           AND tg.tgname NOT IN ('trg_wa_mesaje_grup', 'trg_wa_trimiteri_grup')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
                    AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari', 'v_wa_fire_rezumat', 'employees', 'profiles'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE ((p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') OR p.pronamespace = 'wa'::regnamespace)
                           AND p.oid::regprocedure::text NOT IN ('wa_contacte_garda()', 'wa.srv_mesaje_scrie(bigint,text,jsonb)', 'wa.srv_lista_alba()', 'wa_grupuri_garda()',
                                                                  'wa.srv_lista_colectare()', 'wa.cit_mesaje_noi(timestamp with time zone,bigint,integer)',
                                                                  'wa.cit_context(bigint,text,integer)')), '')
      || '#' || coalesce((SELECT string_agg(i.indexname || ':' || i.indexdef, E'\n' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i
                         WHERE i.schemaname = 'public' AND i.tablename LIKE 'wa\_%' AND i.indexname <> 'wa_contacte_grup_jid_uq'), '')
      || '#' || md5(pg_get_viewdef('public.v_wa_fire_rezumat'::regclass))
      || '#' || (SELECT ro.rolcanlogin::text || ro.rolinherit::text || ro.rolbypassrls::text || ro.rolsuper::text || ro.rolcreaterole::text || ro.rolconnlimit::text
                        || ':' || coalesce((SELECT string_agg(c, ';' ORDER BY c) FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE s.setrole = ro.oid), '-')
                        || ':' || (SELECT count(*) FROM pg_auth_members m WHERE m.member = ro.oid OR m.roleid = ro.oid)::text
                   FROM pg_roles ro WHERE ro.rolname = 'wa_colector')
      || '#' || (SELECT count(*) FROM public.wa_contacte)::text || ':' || (SELECT count(*) FROM public.wa_fire)::text || ':' || (SELECT count(*) FROM public.wa_mesaje)::text
             || ':' || (SELECT count(*) FROM public.wa_trimiteri)::text || ':' || (SELECT count(*) FROM public.wa_colectari)::text
             || ':' || (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text)
    -- <<< VECINI 20270216a
    ) IS DISTINCT FROM current_setting('gazpet.wa_grupuri_vecini') THEN
    RAISE EXCEPTION '20270216a revenire: postconditie: vecinii s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270216a_wa_grupuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270216a revenire: garda final invalida';
  END IF;
END $post$;
