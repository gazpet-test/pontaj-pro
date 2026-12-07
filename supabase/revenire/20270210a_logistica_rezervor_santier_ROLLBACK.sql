-- Revenire 20270210a_logistica_rezervor_santier. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate legătura rezervor ↔ șantier și alimentarea QR prin RPC: funcțiile fn_qr_alimentare_oscar și fn_qr_rezervoare_santier, coloana
--   logistica_rezervoare.site_id (cu FK-ul) și coloana logistica_alimentari.qr_cerere_id (cu cheia unică). Trigger-ele, politicile și drepturile
--   tabelelor nu au fost atinse de migrare (verificat în postcondițiile ei), deci nu se restaurează nimic acolo.
-- ORDINEA: ÎNTÂI pagina QR și funcțiile edge qr-alimentare-submit / qr-utilaj-info înapoi (versiunile de dinainte, care nu citesc coloanele noi),
--   apoi revenirea. Altfel funcția edge nouă cheamă un RPC care nu mai există (alimentarea din rezervor ar fi refuzată curat, „indisponibil”).
-- REFUZĂ (nimic schimbat) dacă:
--   * există rezervoare legate de un șantier (site_id completat = configurare nouă) sau alimentări cu cheie de cerere QR (istoric scris de calea
--     nouă): L14, revenirea nu pierde în tăcere ce s-a scris după migrare; numerele apar în mesaj; ce se face cu ele decide owner-ul, separat
--     (ex. UPDATE … SET site_id = NULL / qr_cerere_id = NULL, cu previzualizare și „da”);
--   * amprenta COMPLETĂ a obiectelor migrării (blocul AMPRENTA, identic cu cel din postcondițiile migrării) diferă de constanta revizuită.
--   Lock-urile se iau ÎNAINTEA verificărilor (L14), NOWAIT.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270210a_logistica_rezervor_santier_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270210120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Probe: scripts/pglite/test_logistica_rezervor_santier_local.mjs (aplicare → revenire → reaplicare, refuzurile, starea de dinainte).
DO $pre$
DECLARE v_plafon text; v_amp text; v_rez bigint; v_alim bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_rezervor_santier_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270210a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270210a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270210a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'site_id' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'qr_cerere_id' AND NOT a.attisdropped)
     OR to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)') IS NULL
     OR to_regprocedure('public.fn_qr_rezervoare_santier(integer)') IS NULL THEN
    RAISE EXCEPTION '20270210a revenire: starea nu e cea din 20270210a (obiectele migrarii lipsesc)';
  END IF;
  -- lock-urile ÎNAINTEA verificărilor (L14), NOWAIT, aceeași ordine ca migrarea (sites → rezervoare → alimentări)
  LOCK TABLE public.sites IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.logistica_rezervoare IN ACCESS EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- configurarea / istoricul scrise după migrare = refuz (după lock: numărători stabile)
  SELECT count(*) INTO v_rez FROM public.logistica_rezervoare WHERE site_id IS NOT NULL;
  SELECT count(*) INTO v_alim FROM public.logistica_alimentari WHERE qr_cerere_id IS NOT NULL;
  IF v_rez > 0 OR v_alim > 0 THEN
    RAISE EXCEPTION '20270210a revenire: ISTORIC_NOU: % rezervoare legate de santier, % alimentari cu cheie de cerere QR; revenirea le-ar pierde; nimic schimbat', v_rez, v_alim;
  END IF;
  -- AMPRENTA_20270210a_INCEPUT
  SELECT string_agg(x.l, chr(10) ORDER BY x.l COLLATE "C") INTO v_amp FROM (
    SELECT 'col ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' nn=' || a.attnotnull
           || ' def=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ' id=' || a.attidentity::text || ' gen=' || a.attgenerated::text
           || ' acl=' || coalesce(a.attacl::text, '-') AS l
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relnamespace = 'public'::regnamespace
       AND ((c.relname = 'logistica_rezervoare' AND a.attname = 'site_id') OR (c.relname = 'logistica_alimentari' AND a.attname = 'qr_cerere_id'))
    UNION ALL
    SELECT 'con ' || c.relname || '.' || k.conname || ' ' || k.contype::text || ' val=' || k.convalidated || ' defer=' || k.condeferrable
           || ' ' || pg_get_constraintdef(k.oid)
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
     WHERE k.contype <> 'n' AND c.relnamespace = 'public'::regnamespace
       AND k.conname IN ('logistica_rezervoare_site_id_fkey', 'logistica_alimentari_qr_cerere_id_key')
    UNION ALL
    SELECT 'idx ' || pg_get_indexdef(i.indexrelid) || ' valid=' || i.indisvalid
      FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'logistica_alimentari_qr_cerere_id_key'
    UNION ALL
    SELECT 'fn ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') -> ' || pg_get_function_result(p.oid) || ' ' || l.lanname
           || ' kind=' || p.prokind::text || ' def=' || p.prosecdef || ' vol=' || p.provolatile::text || ' strict=' || p.proisstrict || ' leak=' || p.proleakproof
           || ' par=' || p.proparallel::text || ' cfg=' || coalesce(array_to_string(p.proconfig, ';'), '-') || ' own=' || pg_get_userbyid(p.proowner)
           || ' acl=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
           || ' src=' || md5(replace(p.prosrc, chr(13), ''))
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_qr_rezervoare_santier', 'fn_qr_alimentare_oscar')
  ) x;
  -- AMPRENTA_20270210a_SFARSIT
  IF md5(coalesce(v_amp, '')) IS DISTINCT FROM '7755acfbd8ccc331928af7e5e9d7ec5e' THEN
    RAISE NOTICE 'AMPRENTA_20270210a_TEXT %', v_amp;
    RAISE EXCEPTION '20270210a revenire: AMPRENTA obiectelor migrarii % (asteptat 7755acfbd8ccc331928af7e5e9d7ec5e): starea nu e cea din 20270210a; nimic schimbat',
      md5(coalesce(v_amp, ''));
  END IF;
END $pre$;

DROP FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text);
DROP FUNCTION public.fn_qr_rezervoare_santier(integer);
ALTER TABLE public.logistica_alimentari DROP CONSTRAINT logistica_alimentari_qr_cerere_id_key;
ALTER TABLE public.logistica_alimentari DROP COLUMN qr_cerere_id;
ALTER TABLE public.logistica_rezervoare DROP CONSTRAINT logistica_rezervoare_site_id_fkey;
ALTER TABLE public.logistica_rezervoare DROP COLUMN site_id;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'site_id' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'qr_cerere_id' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace
                  AND k.conname IN ('logistica_rezervoare_site_id_fkey', 'logistica_alimentari_qr_cerere_id_key'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'logistica_alimentari_qr_cerere_id_key')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_qr_rezervoare_santier', 'fn_qr_alimentare_oscar')) THEN
    RAISE EXCEPTION '20270210a revenire: postconditie: obiectele migrarii au ramas';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_rezervor_santier_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: garda final invalida';
  END IF;
END $post$;
