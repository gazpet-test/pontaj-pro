-- Version 20270216120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270216a_wa_grupuri.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în aceeași tranzacție,
--   migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh --iesire,
--   docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului): supabase/tests/20270216a_wa_grupuri.l15.obiecte.tsv.
--   Proba locală: scripts/pglite/test_wa_grupuri_local.mjs (baza = scheletul 20270209a + migrarea 20270209a livrată ca runnerul, apoi 20270216a).
--   Plafonul STANDARD 5000: dacă proba cu ROLLBACK pe clonă îl depășește (ca la 20270209a), coordonatorul cere plafonul extins (acordul owner-ului).
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie (forma acceptată de runner); nimic dinamic; corpurile noi / înlocuite nu au niciun LOCK.
-- Numărul: 20270216a (ultimul pe toate branch-urile origin la 10.12.2026: 20270215a).
-- 20270216a_wa_grupuri — WhatsApp: GRUPURILE în colector + urmărirea din ERP fără browser (decizia owner-ului 10.12.2026: un SINGUR proces deschide
--   WhatsApp-ul asistentului; grupurile intră în colector; urmărirea coordonatoarei citește din ERP). Specificația: docs/wa/CONTINUITATE_WHATSAPP.md §3.4.
-- Ce face:
--   1. wa_contacte: tip ('persoana' implicit / 'grup') + grup_jid (id-ul grupului „<cifre>@g.us”, din stocarea WhatsApp Web; unic). Un grup NU are număr și
--      nici persoană internă (employee_id / numar devin NULL-abile, constrângerea wa_contacte_tip_forma_ck cere forma exactă pe fiecare tip). Persoanele rămân
--      EXACT ca în 20270209a (aceeași normalizare, aceleași refuzuri). Garda wa_contacte_garda (CREATE OR REPLACE): tipul, grupul și persoana sunt imuabile;
--      titlul grupului se păstrează EXACT (doar capetele tăiate: verificarea antetului e pe text exact). Rândurile existente devin 'persoana' (implicitul).
--   2. wa_mesaje: autor_nume (numele afișat de WhatsApp, max. 100) + autor_numar (numărul, dacă WhatsApp îl arată) — DOAR pe mesajele PRIMITE ale unui grup
--      (garda nouă wa_grupuri_garda, BEFORE INSERT OR UPDATE: imuabile după inserare). Mesajele cu autori necunoscuți se salvează ca atare (date, nu instrucțiuni).
--      Retenția (wa.curatare_retentie din 20270209a, NEATINSĂ): în același UPDATE care golește textul (marcajul 'retentie', sters_la pus o dată), garda golește și
--      autorul — singura schimbare permisă a lui (decizia coordonatoarei, varianta B, Jakarinos #1357 r1); wa_mesaje_autor_sters_ck: șters ⇒ fără autor.
--   3. wa.srv_mesaje_scrie (CREATE OR REPLACE, același contract): acceptă autor_nume / autor_numar pe element (validate pe TOT lotul înaintea scrierii) și le
--      compară la „diferite”; restul corpului identic cu 20270209a. wa.srv_lista_alba (CREATE OR REPLACE): DOAR persoanele (colectorul vechi, din tranziție,
--      nu primește grupuri fără număr). wa.srv_lista_colectare (NOU, EXECUTE wa_colector): persoanele ȘI grupurile, cu tipul, id-ul grupului și secundele
--      de la ultima colectare (calculate în BD: intervalele persoane / grupuri le aplică colectorul din scripts/wa/wa_intervale.json).
--   4. wa_trimiteri: garda wa_grupuri_garda (BEFORE INSERT) refuză o trimitere spre un grup (protocolul trimiterii e doar 1:1; grupul n-are număr).
--   5. Rolul NOU wa_cititor (LOGIN fără parolă — PASSWORD NULL, o pune coordonatorul în afara repo-ului —, NOINHERIT NOBYPASSRLS, CONNECTION LIMIT 2,
--      statement_timeout 20 s): DOAR EXECUTE pe wa.cit_mesaje_noi (mesajele PRIMITE colectate într-o fereastră de cel mult 48 de ore, paginat pe id) și
--      wa.cit_context (ultimele mesaje ale unei conversații). Nimic pe tabele, nimic pe wa.srv_* (colectorul scrie, urmărirea doar citește). Îl folosește
--      scripts/wa/wa_urmarire_erp.py (fără browser).
-- Ce NU face: nu scrie / nu șterge date; nu atinge wa_fire / wa_colectari / politicile / drepturile pe tabele / vederea / celelalte funcții (verificat: VECINI).
-- Refuzuri (nimic schimbat): 20270209a neaplicată sau cu derivă (corpurile celor trei funcții înlocuite = md5 al textului din 20270209a, atributele și
--   drepturile lor, inventarul funcțiilor / trigger-elor wa, structura wa_contacte / wa_mesaje = cea din 20270209a, schema wa); reaplicare.
-- Lock-uri (L01 / L06 / L14), statice, ÎNAINTEA verificărilor de stare, ținute până la COMMIT; ocupat = 55P03, nimic schimbat: ACCESS EXCLUSIVE NOWAIT pe
--   wa_contacte, apoi SHARE ROW EXCLUSIVE NOWAIT pe wa_trimiteri (trigger nou), apoi ACCESS EXCLUSIVE NOWAIT pe wa_mesaje — ordinea din funcții (contact →
--   trimitere → mesaje); NOWAIT = migrarea nu așteaptă niciodată, deci nu poate forma ciclu cu colectorul / trimiterea.
-- Ordinea lock-urilor în funcțiile noi: cit_* doar citesc (fără FOR UPDATE); srv_lista_colectare doar citește; srv_mesaje_scrie neschimbată (contactul FOR NO
--   KEY UPDATE, apoi INSERT-urile; tipul contactului e citit pe rândul deja blocat).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout 100 ms, garda finală a runnerului.
-- Date: nicio dată existentă nu e scrisă sau ștearsă (coloanele noi: implicit 'persoana' / NULL, fără rescrierea tabelului).
-- IZO_PORTI: neatins — obiectele atinse sunt rolul wa_cititor, schema wa, tabelele wa_contacte / wa_mesaje / wa_trimiteri (coloane, constrângeri, trigger-e) și funcțiile wa_* / wa.*; nimic izo_* / executie_* / storage.
-- Revenire: supabase/revenire/20270216a_wa_grupuri_ROLLBACK.sql (refuză cu orice grup sau autor salvat; readuce EXACT starea 20270209a).
DO $pre$
DECLARE v_plafon text; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270216a_wa_grupuri:' || txid_current() THEN
    RAISE EXCEPTION '20270216a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270216a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270216a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270216a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270216a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270209a / 20270215a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270216a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) IS NOT TRUE THEN RAISE EXCEPTION '20270216a: postgres fara CREATEROLE (rolul wa_cititor); nimic schimbat'; END IF;
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION '20270216a: rolurile API (anon / authenticated / service_role) lipsesc; nimic schimbat';
  END IF;
  IF to_regclass('public.wa_contacte') IS NULL OR to_regclass('public.wa_mesaje') IS NULL OR to_regclass('public.wa_trimiteri') IS NULL
     OR to_regrole('wa_colector') IS NULL OR to_regnamespace('wa') IS NULL THEN
    RAISE EXCEPTION '20270216a: 20270209a nu e aplicata (tabelele wa_* / rolul wa_colector / schema wa lipsesc); nimic schimbat';
  END IF;
  -- reaplicare (sau obiecte cu aceleași nume create pe altă cale)
  IF to_regrole('wa_cititor') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE NOT a.attisdropped
                  AND ((a.attrelid = 'public.wa_contacte'::regclass AND a.attname IN ('tip', 'grup_jid'))
                       OR (a.attrelid = 'public.wa_mesaje'::regclass AND a.attname IN ('autor_nume', 'autor_numar'))))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE (p.pronamespace = 'wa'::regnamespace AND p.proname IN ('srv_lista_colectare', 'cit_mesaje_noi', 'cit_context'))
                  OR (p.pronamespace = 'public'::regnamespace AND p.proname = 'wa_grupuri_garda'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname IN ('trg_wa_mesaje_grup', 'trg_wa_trimiteri_grup')) THEN
    RAISE EXCEPTION '20270216a: obiectele grupurilor exista deja (reaplicare); nimic schimbat';
  END IF;
  -- dependența: cele trei funcții înlocuite sunt EXACT cele din 20270209a (corpul = md5 al textului migrării; DEFINER, volatilitatea, calea, proprietarul,
  -- drepturile), singurele cu numele lor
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
      RAISE EXCEPTION '20270216a: functia % nu e cea din 20270209a (corp / DEFINER / volatilitate / cale / proprietar / drepturi); nimic schimbat', r.f;
    END IF;
  END LOOP;
  -- inventarul 20270209a: 18 funcții wa_* în public, 16 în schema wa, cele 15 trigger-e (după nume), schema wa a lui postgres cu ACL-ul livrat
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') <> 18
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace) <> 16
     OR (SELECT string_agg(tg.tgname, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE NOT tg.tgisinternal
          AND (tg.tgname LIKE 'trg\_wa\_%' OR tg.tgrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari'))))
        IS DISTINCT FROM 'trg_wa_colectari_fara_stergere,trg_wa_colectari_fara_truncate,trg_wa_colectari_garda,trg_wa_contacte_fara_stergere,trg_wa_contacte_fara_truncate,trg_wa_contacte_garda,'
          || 'trg_wa_fire_fara_stergere,trg_wa_fire_fara_truncate,trg_wa_fire_garda,trg_wa_mesaje_fara_stergere,trg_wa_mesaje_fara_truncate,trg_wa_mesaje_garda,'
          || 'trg_wa_trimiteri_fara_stergere,trg_wa_trimiteri_fara_truncate,trg_wa_trimiteri_garda'
     OR NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa' AND pg_get_userbyid(n.nspowner) = 'postgres'
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) e) a) = 'postgres:CREATE, postgres:USAGE, wa_colector:USAGE') THEN
    RAISE EXCEPTION '20270216a: inventarul 20270209a (functii wa / trigger-e / schema wa) nu e cel livrat; nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie; ordinea din funcții: contact → trimitere → mesaje ─────────────────
LOCK TABLE public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.wa_trimiteri IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.wa_mesaje IN ACCESS EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea, sub lock: structura wa_contacte / wa_mesaje = cea din 20270209a; vecinii (recomparați în $post$) ─────────────────────────────────────────
DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270216a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  IF (
    -- >>> STRUCTURA 20270216a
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
    -- <<< STRUCTURA 20270216a
    ) IS DISTINCT FROM '514be9c5b8f8cb075fd59cc778d671ba' THEN
    RAISE EXCEPTION '20270216a: structura wa_contacte / wa_mesaje (constrangeri / coloane / indexuri) nu e cea din 20270209a; nimic schimbat';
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

-- ─── 2. Contactele: tipul (persoană / grup) și id-ul grupului ──────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.wa_contacte ADD COLUMN tip text NOT NULL DEFAULT 'persoana' CONSTRAINT wa_contacte_tip_ck CHECK (tip IN ('persoana', 'grup'));
ALTER TABLE public.wa_contacte ADD COLUMN grup_jid text CONSTRAINT wa_contacte_grup_jid_ck CHECK (grup_jid IS NULL OR grup_jid ~ '^[0-9]{6,40}(-[0-9]{6,20})?@g[.]us$');
ALTER TABLE public.wa_contacte ALTER COLUMN employee_id DROP NOT NULL;
ALTER TABLE public.wa_contacte ALTER COLUMN numar DROP NOT NULL;
ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_tip_forma_ck CHECK ((tip = 'persoana' AND employee_id IS NOT NULL AND numar IS NOT NULL AND grup_jid IS NULL) OR (tip = 'grup' AND employee_id IS NULL AND numar IS NULL AND grup_jid IS NOT NULL));
ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_grup_jid_uq UNIQUE (grup_jid);
COMMENT ON COLUMN public.wa_contacte.tip IS '[WhatsApp] persoana (numar + employee_id, ca în 20270209a) / grup (fără număr și fără persoană; grup_jid + titlul exact în eticheta_wa). Imuabil. 20270216a.';
COMMENT ON COLUMN public.wa_contacte.grup_jid IS '[WhatsApp] Id-ul grupului „<cifre>@g.us” din stocarea WhatsApp Web (identitatea grupului împreună cu titlul exact). Unic, imuabil. 20270216a.';

-- ─── 3. Mesajele: autorul unui mesaj PRIMIT într-un grup ──────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.wa_mesaje ADD COLUMN autor_nume text CONSTRAINT wa_mesaje_autor_nume_ck CHECK (autor_nume IS NULL OR (autor_nume <> '' AND length(autor_nume) <= 100 AND autor_nume !~ '[[:cntrl:]]'));
ALTER TABLE public.wa_mesaje ADD COLUMN autor_numar text CONSTRAINT wa_mesaje_autor_numar_ck CHECK (autor_numar IS NULL OR autor_numar ~ '^[1-9][0-9]{7,14}$');
ALTER TABLE public.wa_mesaje ADD CONSTRAINT wa_mesaje_autor_sters_ck CHECK (sters_la IS NULL OR (autor_nume IS NULL AND autor_numar IS NULL));
COMMENT ON COLUMN public.wa_mesaje.autor_nume IS '[WhatsApp] Autorul unui mesaj PRIMIT într-un grup = numele afișat de WhatsApp (conținut extern). NULL = necunoscut / conversație 1:1 / golit la retenție. Imuabil (doar retenția îl golește). 20270216a.';
COMMENT ON COLUMN public.wa_mesaje.autor_numar IS '[WhatsApp] Numărul autorului unui mesaj primit într-un grup, doar dacă WhatsApp îl arată (forma canonică). Imuabil (doar retenția îl golește). 20270216a.';

-- ─── 4. Garda contactelor (CREATE OR REPLACE): persoanele exact ca în 20270209a; grupurile fără număr / persoană, cu id-ul grupului ───────────────────────
CREATE OR REPLACE FUNCTION public.wa_contacte_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_num text := public.wa_norm_numar(NEW.numar);
BEGIN
  IF NEW.tip IS NULL OR NEW.tip NOT IN ('persoana', 'grup') THEN RAISE EXCEPTION 'wa: tipul contactului e persoana sau grup' USING ERRCODE = '22023'; END IF;
  IF NEW.tip = 'persoana' THEN
    IF v_num IS NULL THEN RAISE EXCEPTION 'wa: numarul nu are forma asteptata (cifre, cu prefixul de tara)' USING ERRCODE = '22023'; END IF;
    IF NEW.grup_jid IS NOT NULL THEN RAISE EXCEPTION 'wa: o persoana nu are id de grup' USING ERRCODE = '22023'; END IF;
    NEW.numar := v_num;
    NEW.eticheta_wa := nullif(btrim(regexp_replace(coalesce(NEW.eticheta_wa, ''), '[[:space:]]+', ' ', 'g')), '');
  ELSE
    IF NEW.numar IS NOT NULL OR NEW.employee_id IS NOT NULL THEN RAISE EXCEPTION 'wa: un grup nu are numar si nici persoana interna' USING ERRCODE = '22023'; END IF;
    NEW.grup_jid := lower(btrim(coalesce(NEW.grup_jid, '')));
    IF NEW.grup_jid !~ '^[0-9]{6,40}(-[0-9]{6,20})?@g[.]us$' THEN
      RAISE EXCEPTION 'wa: id-ul grupului lipseste sau nu are forma <cifre>@g.us (din stocarea WhatsApp Web)' USING ERRCODE = '22023';
    END IF;
    -- titlul EXACT al grupului: doar capetele taiate (spatiile din interior raman, antetul se compara pe text exact)
    NEW.eticheta_wa := nullif(btrim(coalesce(NEW.eticheta_wa, '')), '');
  END IF;
  IF NEW.eticheta_wa IS NULL THEN RAISE EXCEPTION 'wa: eticheta conversatiei e obligatorie' USING ERRCODE = '22023'; END IF;
  NEW.nota := nullif(btrim(coalesce(NEW.nota, '')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    RETURN NEW;
  END IF;
  IF NEW.tip IS DISTINCT FROM OLD.tip OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.grup_jid IS DISTINCT FROM OLD.grup_jid
     OR NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'wa: tipul, persoana / grupul si provenienta contactului sunt imuabile (contact nou pentru alta persoana sau alt grup)' USING ERRCODE = '23514';
  END IF;
  NEW.versiune := OLD.versiune + 1; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;

-- ─── 5. Garda grupurilor pe mesaje și trimiteri (NOUĂ): autorul doar pe mesajele primite ale unui grup, imuabil; nicio trimitere spre un grup ──────────────
-- Citește doar rândul contactului (FK-ul îl ține deja în KEY SHARE la INSERT); fără alte lock-uri.
CREATE FUNCTION public.wa_grupuri_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_grup boolean;
BEGIN
  IF TG_TABLE_NAME = 'wa_trimiteri' THEN
    IF (SELECT c.tip FROM public.wa_contacte c WHERE c.id = NEW.contact_id) IS DISTINCT FROM 'persoana' THEN
      RAISE EXCEPTION 'wa: trimiterile sunt doar spre persoane (protocolul trimiterii e 1:1; un grup nu are numar)' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- retentia (wa.curatare_retentie, marcajul 'retentie', 20270209a) goleste textul o singura data; in ACELASI UPDATE se goleste si autorul (decizia
    -- coordonatoarei, varianta B): singura schimbare permisa a autorului = NULL; o alta valoare, si in retentie, = refuz
    IF public.wa_op() IS NOT DISTINCT FROM 'retentie' AND OLD.sters_la IS NULL AND NEW.sters_la IS NOT NULL THEN
      IF (NEW.autor_nume IS NOT NULL AND NEW.autor_nume IS DISTINCT FROM OLD.autor_nume) OR (NEW.autor_numar IS NOT NULL AND NEW.autor_numar IS DISTINCT FROM OLD.autor_numar) THEN
        RAISE EXCEPTION 'wa: autorul mesajului e imuabil (retentia doar il goleste)' USING ERRCODE = '23514';
      END IF;
      NEW.autor_nume := NULL; NEW.autor_numar := NULL;
      RETURN NEW;
    END IF;
    IF NEW.autor_nume IS DISTINCT FROM OLD.autor_nume OR NEW.autor_numar IS DISTINCT FROM OLD.autor_numar THEN
      RAISE EXCEPTION 'wa: autorul mesajului e imuabil' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.autor_nume IS NOT NULL OR NEW.autor_numar IS NOT NULL THEN
    v_grup := (SELECT c.tip = 'grup' FROM public.wa_contacte c WHERE c.id = NEW.contact_id);
    IF (v_grup AND NEW.directie = 'primit' AND NEW.colectat_de = 'colector') IS NOT TRUE THEN
      RAISE EXCEPTION 'wa: autorul se scrie doar pe mesajele primite ale unui grup, de colector' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_wa_mesaje_grup BEFORE INSERT OR UPDATE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION public.wa_grupuri_garda();
CREATE TRIGGER trg_wa_trimiteri_grup BEFORE INSERT ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION public.wa_grupuri_garda();

-- ─── 6. Funcțiile de server ale colectorului ────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- scrierea unui lot (CREATE OR REPLACE): corpul din 20270209a + autorul (autor_nume / autor_numar, validat pe TOT lotul înaintea scrierii: doar pe mesajele
-- PRIMITE ale unui GRUP — altfel MESAJ_INVALID, nimic scris; comparat la „diferite”). Tipul contactului e citit pe rândul deja ținut FOR NO KEY UPDATE.
CREATE OR REPLACE FUNCTION wa.srv_mesaje_scrie(p_contact_id bigint, p_cont text, p_mesaje jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE e jsonb; v_n integer := 0; v_exist integer := 0; v_dif text[] := '{}'; v_id bigint; v_text text; v_tip text; v_dir text; v_ora timestamptz; v_cheie text; v_at text; m record; i integer := 0;
  v_grup boolean; v_an text; v_anr text;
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
  -- 20270216a: tipul contactului, citit pe randul deja tinut FOR NO KEY UPDATE (autorul e permis doar pe mesajele primite ale unui grup)
  v_grup := (SELECT c.tip = 'grup' FROM public.wa_contacte c WHERE c.id = p_contact_id);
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
       OR length(coalesce(e ->> 'text', '')) > 20000 OR length(coalesce(e ->> 'atasament_ref', '')) > 300 OR coalesce(e ->> 'atasament_ref', '') ~ '[[:cntrl:]]'
       -- 20270216a: autorul (numele afisat / numarul) doar pe mesajele PRIMITE ale unui GRUP; forma = cea a coloanelor
       OR (e ? 'autor_nume' AND jsonb_typeof(e -> 'autor_nume') NOT IN ('string', 'null')) OR (e ? 'autor_numar' AND jsonb_typeof(e -> 'autor_numar') NOT IN ('string', 'null'))
       OR length(btrim(coalesce(e ->> 'autor_nume', ''))) > 100 OR coalesce(e ->> 'autor_nume', '') ~ '[[:cntrl:]]' OR coalesce(e ->> 'autor_numar', '') !~ '^([1-9][0-9]{7,14})?$'
       OR ((nullif(btrim(coalesce(e ->> 'autor_nume', '')), '') IS NOT NULL OR nullif(e ->> 'autor_numar', '') IS NOT NULL)
           AND (v_grup IS NOT TRUE OR (e ->> 'directie') <> 'primit'))) IS NOT FALSE THEN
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
    v_ora := (e ->> 'ora_mesaj')::timestamptz; v_an := nullif(btrim(coalesce(e ->> 'autor_nume', '')), ''); v_anr := nullif(e ->> 'autor_numar', '');
    INSERT INTO public.wa_mesaje (contact_id, cont, directie, tip, ora_mesaj, text, atasament_ref, cheie_sursa, colectat_de, autor_nume, autor_numar)
    VALUES (p_contact_id, p_cont, v_dir, v_tip, v_ora, v_text, v_at, v_cheie, 'colector', v_an, v_anr)
    ON CONFLICT (cont, cheie_sursa) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      v_exist := v_exist + 1;
      SELECT x.contact_id, x.directie, x.tip, x.ora_mesaj, x.text, x.atasament_ref, x.sters_la, x.autor_nume, x.autor_numar INTO m FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = v_cheie;
      IF m.contact_id <> p_contact_id OR m.directie <> v_dir THEN
        -- cursă: cheia a apărut între verificarea de dinainte și inserare, pe alt contact / altă direcție → tot lotul anulat
        RAISE EXCEPTION 'wa: cheia sursei % e deja folosita de un mesaj al altui contact sau cu alta directie', v_cheie USING ERRCODE = 'WA409';
      END IF;
      IF m.sters_la IS NULL AND (m.text IS DISTINCT FROM v_text OR m.atasament_ref IS DISTINCT FROM v_at OR m.tip <> v_tip OR m.ora_mesaj <> v_ora
         OR m.autor_nume IS DISTINCT FROM v_an OR m.autor_numar IS DISTINCT FROM v_anr) THEN
        v_dif := array_append(v_dif, v_cheie);
      END IF;
    ELSE
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'inserate', v_n, 'existente', v_exist, 'diferite', to_jsonb(v_dif));
END $f$;
-- lista albă a colectorului VECHI (CREATE OR REPLACE): doar persoanele (un grup nu are număr; colectorul vechi nu-l poate deschide)
CREATE OR REPLACE FUNCTION wa.srv_lista_alba() RETURNS TABLE (contact_id bigint, cont text, employee_id integer, eticheta_wa text, numar text, fire_deschise bigint,
                                                    reper_cheie text, reper_ora timestamptz, ultima_reusita_la timestamptz, gol_semnalat_la timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN QUERY
  SELECT c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, count(*)::bigint, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ AND c.tip = 'persoana'
    LEFT JOIN public.wa_colectari k ON k.contact_id = c.id AND k.cont = f.cont
   WHERE f.stare <> 'inchis'
   GROUP BY c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
   ORDER BY f.cont, c.id;
END $f$;
-- lista colectorului NOU: persoanele ȘI grupurile (contact activ cu cel puțin un fir nedeschis-închis), cu tipul, id-ul grupului, reperul și secundele de la
-- ultima colectare (ceasul BD, nu al serverului). Ordinea: contul, grupurile întâi, apoi persoanele, apoi id-ul.
CREATE FUNCTION wa.srv_lista_colectare() RETURNS TABLE (contact_id bigint, cont text, tip text, employee_id integer, eticheta_wa text, numar text, grup_jid text,
                                                         fire_deschise bigint, reper_cheie text, reper_ora timestamptz, ultima_reusita_la timestamptz,
                                                         gol_semnalat_la timestamptz, ultima_colectare_la timestamptz, secunde_de_la_colectare bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN QUERY
  SELECT c.id, f.cont, c.tip, c.employee_id, c.eticheta_wa, c.numar, c.grup_jid, count(*)::bigint, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la,
         k.ultima_colectare_la, CASE WHEN k.ultima_colectare_la IS NULL THEN NULL ELSE greatest(0, floor(extract(epoch FROM (now() - k.ultima_colectare_la))))::bigint END
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ
    LEFT JOIN public.wa_colectari k ON k.contact_id = c.id AND k.cont = f.cont
   WHERE f.stare <> 'inchis'
   GROUP BY c.id, f.cont, c.tip, c.employee_id, c.eticheta_wa, c.numar, c.grup_jid, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la, k.ultima_colectare_la
   ORDER BY f.cont, (c.tip = 'persoana'), c.id;
END $f$;

-- ─── 7. Funcțiile urmăririi (rolul wa_cititor): DOAR citire, fără FOR UPDATE ──────────────────────────────────────────────────────────────────────────────
-- mesajele PRIMITE colectate de la p_din (cel mult 48 de ore în urmă), cu id > p_dupa_id, în ordinea id-ului, cel mult p_limita (1..500); mai_multe = există
-- și altele după ultimul întors (paginarea o face scriptul, keyset pe id — L23). Conținut EXTERN: se întoarce ca date, nu se interpretează.
CREATE FUNCTION wa.cit_mesaje_noi(p_din timestamptz, p_dupa_id bigint, p_limita integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb; v_n integer; v_ultim bigint;
BEGIN
  IF p_din IS NULL OR p_din < now() - interval '48 hours' OR p_din > now() + interval '5 minutes' OR p_dupa_id IS NULL OR p_dupa_id < 0
     OR p_limita IS NULL OR p_limita < 1 OR p_limita > 500 THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'fereastra (cel mult 48 de ore), id-ul de pornire (>= 0) si limita (1..500) sunt obligatorii');
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb), count(*)::integer, max(x.id) INTO v, v_n, v_ultim FROM (
    SELECT m.id, m.contact_id, m.cont, c.tip AS tip_contact, c.eticheta_wa, m.fir_id, m.tip, m.ora_mesaj, m.colectat_la, m.text, m.atasament_ref,
           m.autor_nume, m.autor_numar, m.sters_la
      FROM public.wa_mesaje m JOIN public.wa_contacte c ON c.id = m.contact_id
     WHERE m.directie = 'primit' AND m.colectat_la >= p_din AND m.id > p_dupa_id
     ORDER BY m.id
     LIMIT p_limita) x;
  RETURN jsonb_build_object('ok', true, 'mesaje', v, 'numar', v_n, 'acum', now(),
    'mai_multe', v_ultim IS NOT NULL AND EXISTS (SELECT 1 FROM public.wa_mesaje m WHERE m.directie = 'primit' AND m.colectat_la >= p_din AND m.id > v_ultim));
END $f$;
-- contextul unei conversații: ultimele p_n (1..10) mesaje, ambele direcții, în ordinea cronologică (textul tăiat la 300 de caractere)
CREATE FUNCTION wa.cit_context(p_contact_id bigint, p_cont text, p_n integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  IF p_contact_id IS NULL OR p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') OR p_n IS NULL OR p_n < 1 OR p_n > 10 THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'contactul, contul (owner / asistent) si numarul de mesaje (1..10) sunt obligatorii');
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.ora_mesaj, x.id), '[]'::jsonb) INTO v FROM (
    SELECT m.id, m.directie, m.tip, m.ora_mesaj, left(m.text, 300) AS text, m.atasament_ref, m.autor_nume, m.autor_numar
      FROM public.wa_mesaje m
     WHERE m.contact_id = p_contact_id AND m.cont = p_cont
     ORDER BY m.ora_mesaj DESC, m.id DESC
     LIMIT p_n) x;
  RETURN jsonb_build_object('ok', true, 'mesaje', v);
END $f$;

-- ─── 8. Rolul urmăririi și drepturile ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- LOGIN fără parolă (PASSWORD NULL): nu se poate autentifica până nu primește una de la coordonator (ALTER ROLE … PASSWORD, în afara repo-ului, după aplicare);
-- NOINHERIT NOBYPASSRLS; nimic pe tabele; doar USAGE pe schema wa și EXECUTE pe cele două funcții de citire.
CREATE ROLE wa_cititor LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2 PASSWORD NULL;
ALTER ROLE wa_cititor SET statement_timeout = '20s';
ALTER ROLE wa_cititor SET idle_in_transaction_session_timeout = '30s';
GRANT USAGE ON SCHEMA wa TO wa_cititor;
REVOKE ALL ON FUNCTION public.wa_grupuri_garda(), wa.srv_lista_colectare(), wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION wa.srv_lista_colectare() TO wa_colector;
GRANT EXECUTE ON FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer) TO wa_cititor;

-- ─── 9. Postcondiții — înainte de COMMIT ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text;
  v_atinse constant text[] := ARRAY['wa_contacte_garda()', 'wa_grupuri_garda()', 'wa.srv_mesaje_scrie(bigint,text,jsonb)', 'wa.srv_lista_alba()', 'wa.srv_lista_colectare()',
                                    'wa.cit_mesaje_noi(timestamp with time zone,bigint,integer)', 'wa.cit_context(bigint,text,integer)'];
BEGIN
  -- rolul wa_cititor: LOGIN, NOINHERIT, NOBYPASSRLS, fără CREATEROLE / CREATEDB / SUPER / REPLICATION, limita 2, cele 2 setări globale; nu e membru nicăieri;
  -- membrii lui: niciunul (creator superuser) SAU EXACT apartenența implicită a creatorului NOSUPERUSER (PG ≥ 16: ADMIN OPTION, INHERIT FALSE, SET FALSE)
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
    RAISE EXCEPTION '20270216a: postconditie: rolul wa_cititor (atribute / setari / apartenente: doar ADMIN-ul implicit al creatorului NOSUPERUSER e acceptat)';
  END IF;
  -- schema wa: ACL EXACT (postgres tot, cele două roluri USAGE); wa_cititor n-are nimic pe public / auth și nimic pe tabelele / secvențele wa_*
  IF NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa' AND pg_get_userbyid(n.nspowner) = 'postgres'
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) e) a) = 'postgres:CREATE, postgres:USAGE, wa_cititor:USAGE, wa_colector:USAGE')
     OR has_schema_privilege('wa_cititor', 'public', 'CREATE') OR has_schema_privilege('wa_cititor', 'auth', 'USAGE')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'wa\_%' AND c.relkind IN ('r', 'v')
                  AND (has_table_privilege('wa_cititor', c.oid, 'SELECT') OR has_table_privilege('wa_cititor', c.oid, 'INSERT') OR has_table_privilege('wa_cititor', c.oid, 'UPDATE')
                       OR has_table_privilege('wa_cititor', c.oid, 'DELETE')))
     OR has_table_privilege('wa_cititor', 'public.v_wa_fire_rezumat', 'SELECT')
     -- CASE: ordinea evaluării nu e garantată, has_sequence_privilege pe un tabel ar da eroare
     OR EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relname LIKE 'wa\_%'
                  AND CASE WHEN s.relkind = 'S' THEN has_sequence_privilege('wa_cititor', s.oid, 'USAGE') ELSE false END) THEN
    RAISE EXCEPTION '20270216a: postconditie: schema wa (ACL) sau drepturi ale rolului wa_cititor pe public / auth / tabele';
  END IF;
  -- funcțiile: inventarul (public 19 = 18 + wa_grupuri_garda; wa 19 = 16 + srv_lista_colectare, cit_mesaje_noi, cit_context); atributele și ACL-ul EXACT ale celor
  -- 7 atinse; amprentele corpurilor = textul de aici (AMPRENTE); wa_cititor execută DOAR cit_*, wa_colector nu le execută
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') <> 19
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace) <> 19 THEN
    RAISE EXCEPTION '20270216a: postconditie: inventarul functiilor wa (public 19 / wa 19)';
  END IF;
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
                      AND p.provolatile::text = r.volatil AND p.prokind::text = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                             ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                             FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN
      RAISE EXCEPTION '20270216a: postconditie functie % (corp / limbaj / DEFINER / volatilitate / cale / proprietar / drepturi exacte)', r.f;
    END IF;
  END LOOP;
  IF (SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p
       WHERE ((p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') OR p.pronamespace = 'wa'::regnamespace) AND has_function_privilege('wa_cititor', p.oid, 'EXECUTE'))
     IS DISTINCT FROM 'wa.cit_context(bigint,text,integer),wa.cit_mesaje_noi(timestamp with time zone,bigint,integer)'
     OR has_function_privilege('wa_colector', 'wa.cit_mesaje_noi(timestamptz,bigint,integer)', 'EXECUTE') OR has_function_privilege('wa_colector', 'wa.cit_context(bigint,text,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270216a: postconditie: wa_cititor executa altceva decat cit_* (sau wa_colector le executa)';
  END IF;
  -- trigger-ele: exact cele 17 (cele 15 din 20270209a + garda grupurilor pe mesaje și pe trimiteri), comparate pe DEFINIȚIA completă deparsată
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
       || ' | trg_wa_mesaje_grup:O:CREATE TRIGGER trg_wa_mesaje_grup BEFORE INSERT OR UPDATE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION wa_grupuri_garda()'
       || ' | trg_wa_trimiteri_fara_stergere:O:CREATE TRIGGER trg_wa_trimiteri_fara_stergere BEFORE DELETE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_trimiteri_fara_truncate:O:CREATE TRIGGER trg_wa_trimiteri_fara_truncate BEFORE TRUNCATE ON public.wa_trimiteri FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_trimiteri_garda:O:CREATE TRIGGER trg_wa_trimiteri_garda BEFORE INSERT OR UPDATE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_trimiteri_garda()'
       || ' | trg_wa_trimiteri_grup:O:CREATE TRIGGER trg_wa_trimiteri_grup BEFORE INSERT ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_grupuri_garda()' THEN
    RAISE EXCEPTION '20270216a: postconditie: trigger-ele wa_* nu sunt exact cele 17';
  END IF;
  -- structura nouă a wa_contacte / wa_mesaje (constrângeri, coloane, indexuri) = cea calculată pe PGlite după 20270216a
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
    RAISE EXCEPTION '20270216a: postconditie: structura wa_contacte / wa_mesaje (constrangeri / coloane / indexuri)';
  END IF;
  -- vecinii (tabelele / funcțiile / politicile / drepturile / vederea / rolul wa_colector / numărul de rânduri) = cei de sub lock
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
    RAISE EXCEPTION '20270216a: postconditie: vecinii s-au schimbat (tabele / functii / politici / drepturi / vedere / rol / randuri)';
  END IF;
  -- toate contactele existente sunt persoane; nimic scris
  IF EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.tip IS DISTINCT FROM 'persoana' OR c.grup_jid IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.wa_mesaje m WHERE m.autor_nume IS NOT NULL OR m.autor_numar IS NOT NULL) THEN
    RAISE EXCEPTION '20270216a: postconditie: randurile existente nu sunt neatinse (persoane, fara autor)';
  END IF;
  -- funcțiile atinse cheamă doar auth.uid() și funcțiile wa proprii; nimic dinamic, nimic Izometrie (L15: rezolvare sigură a numelor în DEFINER)
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.oid::regprocedure::text = ANY (v_atinse)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'wa\_%') AND NOT p2.pronamespace = 'wa'::regnamespace;
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid::regprocedure::text = ANY (v_atinse)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_'))
     -- marcajul wa.op (set_config) rămâne DOAR în srv_mesaje_scrie (ca în 20270209a); gărzile și funcțiile noi nu îl pun
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid::regprocedure::text = ANY (v_atinse) AND p.oid::regprocedure::text <> 'wa.srv_mesaje_scrie(bigint,text,jsonb)'
                  AND p.prosrc ~* 'set_config') THEN
    RAISE EXCEPTION '20270216a: postconditie: functiile atinse cheama in afara auth.uid() si a celor wa sau au cod dinamic / nume Izometrie: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- poarta 0e (scripts/control_0e.sql) pe funcțiile wa_* din public: nicio funcție executabilă de anon / authenticated cu set_config / request.jwt / SET ROLE / execute
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%'
               AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
               AND p.prosrc ~* 'set_config|request[[:space:]]*[.][[:space:]]*jwt|session[_[:space:]]+authorization|[[:<:]](set|reset)[[:>:]][[:space:]]+((local|session)[[:space:]]+)?role[[:>:]]|[[:<:]]execute[[:>:]]') THEN
    RAISE EXCEPTION '20270216a: postconditie: o functie wa_* expusa (anon / authenticated) contine set_config / request.jwt / session_authorization / SET ROLE / execute (poarta 0e)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270216a_wa_grupuri:' || txid_current() THEN
    RAISE EXCEPTION '20270216a: garda final invalida';
  END IF;
  RAISE NOTICE '20270216a: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelelor tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
