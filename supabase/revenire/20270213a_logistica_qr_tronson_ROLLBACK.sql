-- Revenire 20270213a_logistica_qr_tronson. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate tronsonul de la alimentări: view-ul v_logistica_litri_tronson_luna, trigger-ul trg_alimentari_tronson_garda, funcțiile fn_tronsoane_santier,
--   fn_qr_tronsoane, fn_alimentari_tronson_valid, fn_alimentari_tronson_garda, CHECK-ul și coloanele tronson_id / tronson_nu_stiu, și pune la loc
--   RPC-ul fn_qr_alimentare_oscar din 20270210a (12 parametri), VERBATIM (corpul, drepturile, comentariul) — verificat în postcondiții cu md5.
-- ORDINEA: ÎNTÂI pagina QR / ecranul Logistica și funcțiile edge înapoi (versiunile de dinainte de tronson, care nu trimit / nu citesc tronsonul),
--   apoi revenirea. Revenirea lui 20270210a, dacă se dorește, vine DUPĂ aceasta (ea cere RPC-ul cu 12 parametri).
-- REFUZĂ (nimic schimbat) dacă:
--   * există alimentări cu tronson sau cu „nu știu” (istoric scris de calea nouă): L14, revenirea nu pierde în tăcere ce s-a scris; numerele
--     apar în mesaj; ce se face cu ele decide owner-ul, separat (previzualizare + „da”);
--   * amprenta COMPLETĂ a obiectelor migrării (blocul AMPRENTA, identic cu cel din postcondițiile migrării) diferă de constanta revizuită.
--   Lock-ul se ia ÎNAINTEA verificărilor (L14), NOWAIT.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270213a_logistica_qr_tronson_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270213120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Probe: scripts/pglite/test_logistica_qr_tronson_local.mjs (aplicare → revenire → reaplicare, refuzurile, starea de dinainte EXACTĂ).
DO $pre$
DECLARE v_plafon text; v_amp text; v_n bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270213a_logistica_qr_tronson_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270213a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270213a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270213a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270213a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270213a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'tronson_id' AND NOT a.attisdropped)
     OR to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)') IS NULL
     OR to_regprocedure('public.fn_tronsoane_santier(integer)') IS NULL THEN
    RAISE EXCEPTION '20270213a revenire: starea nu e cea din 20270213a (obiectele migrarii lipsesc)';
  END IF;
  -- lock-ul ÎNAINTEA verificărilor (L14), NOWAIT, ca la migrare
  LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- istoricul scris după migrare = refuz (după lock: numărătoare stabilă)
  SELECT count(*) INTO v_n FROM public.logistica_alimentari WHERE tronson_id IS NOT NULL OR tronson_nu_stiu;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270213a revenire: ISTORIC_NOU: % alimentari cu tronson sau „nu stiu”; revenirea le-ar pierde; nimic schimbat', v_n;
  END IF;
  -- AMPRENTA_20270213a_INCEPUT
  SELECT string_agg(x.l, chr(10) ORDER BY x.l COLLATE "C") INTO v_amp FROM (
    SELECT 'col ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' nn=' || a.attnotnull
           || ' def=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ' id=' || a.attidentity::text || ' gen=' || a.attgenerated::text
           || ' acl=' || coalesce(a.attacl::text, '-') AS l
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relnamespace = 'public'::regnamespace
       AND ((c.relname = 'logistica_alimentari' AND a.attname IN ('tronson_id', 'tronson_nu_stiu')) OR c.relname = 'v_logistica_litri_tronson_luna')
    UNION ALL
    SELECT 'con ' || c.relname || '.' || k.conname || ' ' || k.contype::text || ' val=' || k.convalidated || ' defer=' || k.condeferrable
           || ' ' || pg_get_constraintdef(k.oid)
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
     WHERE k.contype <> 'n' AND c.relnamespace = 'public'::regnamespace AND k.conname = 'logistica_alimentari_tronson_nu_stiu_ck'
    UNION ALL
    SELECT 'trg ' || t.tgname || ' ' || pg_get_triggerdef(t.oid) || ' en=' || t.tgenabled::text
      FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_tronson_garda'
    UNION ALL
    SELECT 'view ' || c.relname || ' opt=' || coalesce(array_to_string(c.reloptions, ';'), '-') || ' own=' || pg_get_userbyid(c.relowner)
           || ' acl=' || coalesce(c.relacl::text, '-') || ' def=' || md5(pg_get_viewdef(c.oid))
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'v_logistica_litri_tronson_luna'
    UNION ALL
    SELECT 'fn ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') -> ' || pg_get_function_result(p.oid) || ' ' || l.lanname
           || ' kind=' || p.prokind::text || ' def=' || p.prosecdef || ' vol=' || p.provolatile::text || ' strict=' || p.proisstrict || ' leak=' || p.proleakproof
           || ' par=' || p.proparallel::text || ' cfg=' || coalesce(array_to_string(p.proconfig, ';'), '-') || ' own=' || pg_get_userbyid(p.proowner)
           || ' args=' || coalesce(pg_get_function_arguments(p.oid), '-')
           || ' acl=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
           || ' src=' || md5(replace(p.prosrc, chr(13), ''))
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('fn_tronsoane_santier', 'fn_qr_tronsoane', 'fn_alimentari_tronson_valid', 'fn_alimentari_tronson_garda', 'fn_qr_alimentare_oscar')
  ) x;
  -- AMPRENTA_20270213a_SFARSIT
  IF md5(coalesce(v_amp, '')) IS DISTINCT FROM '213b39fee6e798788c18538d2ddaa87c' THEN
    RAISE NOTICE 'AMPRENTA_20270213a_TEXT %', v_amp;
    RAISE EXCEPTION '20270213a revenire: AMPRENTA obiectelor migrarii % (asteptat 213b39fee6e798788c18538d2ddaa87c): starea nu e cea din 20270213a; nimic schimbat',
      md5(coalesce(v_amp, ''));
  END IF;
END $pre$;

DROP VIEW public.v_logistica_litri_tronson_luna;
DROP TRIGGER trg_alimentari_tronson_garda ON public.logistica_alimentari;
DROP FUNCTION public.fn_alimentari_tronson_garda();
DROP FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean);
DROP FUNCTION public.fn_alimentari_tronson_valid(integer, bigint);
DROP FUNCTION public.fn_qr_tronsoane(integer);
DROP FUNCTION public.fn_tronsoane_santier(integer);
ALTER TABLE public.logistica_alimentari DROP CONSTRAINT logistica_alimentari_tronson_nu_stiu_ck;
ALTER TABLE public.logistica_alimentari DROP COLUMN tronson_nu_stiu;
ALTER TABLE public.logistica_alimentari DROP COLUMN tronson_id;

-- RPC-ul din 20270210a, VERBATIM (antetul, corpul, drepturile, comentariul)
-- >>> 20270210a_RPC
CREATE FUNCTION public.fn_qr_alimentare_oscar(p_cerere uuid, p_active_id integer, p_site_id integer, p_cantitate numeric, p_sofer_id integer,
  p_ore integer, p_km integer, p_geo_lat numeric, p_geo_lng numeric, p_foto_pompa text, p_user_agent text, p_observatii text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE
  v_ex public.logistica_alimentari%ROWTYPE;
  v_blocate integer[];
  v_acum integer[];
  v_rez public.logistica_rezervoare%ROWTYPE;
  v_activ boolean;
  v_pret numeric;
  v_azi date;
  v_id integer;
BEGIN
  -- validări de formă (nimic citit / scris încă)
  IF p_cerere IS NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'CERERE_LIPSA'); END IF;
  IF p_active_id IS NULL OR p_site_id IS NULL OR p_sofer_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'DATE_LIPSA'); END IF;
  -- cantitatea: (0, 2000] L și cel mult 2 zecimale (coloana e numeric(10,2): altfel s-ar rotunji în tăcere)
  IF p_cantitate IS NULL OR p_cantitate <= 0 OR p_cantitate > 2000 OR p_cantitate <> round(p_cantitate, 2) THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'CANTITATE_INVALIDA');
  END IF;
  -- citirea de la bord: obligatorie (ore SAU km), în plafoanele CHECK-ului check_ore_km_sanity
  IF p_ore IS NULL AND p_km IS NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'CITIRE_BORD_LIPSA'); END IF;
  IF (p_ore IS NOT NULL AND (p_ore <= 0 OR p_ore >= 100000)) OR (p_km IS NOT NULL AND (p_km <= 0 OR p_km >= 2000000)) THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'CITIRE_BORD_INVALIDA');
  END IF;
  -- poza pompei (opțională): calea conține cheia ȘI sha256 al conținutului (r2): aceeași cheie cu altă poză = altă cale = CERERE_ALTA
  IF p_foto_pompa IS NOT NULL
     AND p_foto_pompa !~ ('^' || p_active_id::text || '/oscar_' || lower(p_cerere::text) || '_[0-9a-f]{64}[.](jpg|png)$') THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'FOTO_INVALIDA');
  END IF;

  -- 0. cheia cererii: retrimiterile aceleiași intenții se serializează aici
  PERFORM pg_advisory_xact_lock(hashtextextended('qr_alimentare_oscar:' || p_cerere::text, 0));
  SELECT * INTO v_ex FROM public.logistica_alimentari a WHERE a.qr_cerere_id = p_cerere;
  IF FOUND THEN
    IF v_ex.active_id IS NOT DISTINCT FROM p_active_id AND v_ex.site_id IS NOT DISTINCT FROM p_site_id
       AND v_ex.cantitate_litri IS NOT DISTINCT FROM p_cantitate AND v_ex.qr_sofer_id IS NOT DISTINCT FROM p_sofer_id
       AND v_ex.ore_la_alimentare IS NOT DISTINCT FROM p_ore AND v_ex.km_la_alimentare IS NOT DISTINCT FROM p_km
       AND v_ex.qr_foto_pompa_path IS NOT DISTINCT FROM p_foto_pompa AND v_ex.qr_sursa IS NOT DISTINCT FROM 'oscar' THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'alimentare_id', v_ex.id, 'rezervor_id', v_ex.rezervor_id,
        'statie', v_ex.statie_combustibil, 'data_alimentare', v_ex.data_alimentare);
    END IF;
    RETURN jsonb_build_object('ok', false, 'cod', 'CERERE_ALTA', 'alimentare_id', v_ex.id);
  END IF;

  -- 1a. utilajul, FOR KEY SHARE (r3, Jakarinos r2): ștergerea lui (CASCADE pe alimentări → trigger-ul de stoc pe rezervor) așteaptă de acum
  --     alimentarea, nu invers; KEY SHARE nu blochează actualizarea orelor / km (trigger-ul de sincronizare, FOR NO KEY UPDATE)
  PERFORM 1 FROM public.logistica_active la WHERE la.id = p_active_id FOR KEY SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'cod', 'UTILAJ_INVALID'); END IF;
  -- 1b. șantierul, FOR SHARE: starea e cea de după orice închidere / ștergere concurentă (care așteaptă de acum această alimentare)
  SELECT s.active INTO v_activ FROM public.sites s WHERE s.id = p_site_id FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'cod', 'SANTIER_INVALID'); END IF;
  IF v_activ IS FALSE THEN RETURN jsonb_build_object('ok', false, 'cod', 'SANTIER_INACTIV'); END IF;

  -- 2. rezervoarele șantierului, blocate în ordinea id-ului; apoi recitite DUPĂ lock (o schimbare concurentă se vede aici)
  SELECT array_agg(r.id ORDER BY r.id) INTO v_blocate FROM (
    SELECT r.id FROM public.logistica_rezervoare r
     WHERE r.id IN (SELECT q.rezervor_id FROM public.fn_qr_rezervoare_santier(p_site_id) q)
     ORDER BY r.id FOR UPDATE) r;
  SELECT array_agg(q.rezervor_id ORDER BY q.rezervor_id) INTO v_acum FROM public.fn_qr_rezervoare_santier(p_site_id) q;
  IF coalesce(cardinality(v_acum), 0) = 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'FARA_REZERVOR'); END IF;
  IF cardinality(v_acum) > 1 THEN RETURN jsonb_build_object('ok', false, 'cod', 'MAI_MULTE_REZERVOARE', 'numar', cardinality(v_acum)); END IF;
  IF v_blocate IS NULL OR NOT (v_acum[1] = ANY (v_blocate)) THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'REZERVOR_SCHIMBAT');
  END IF;
  SELECT * INTO v_rez FROM public.logistica_rezervoare r WHERE r.id = v_acum[1];
  -- stocul, SUB lock (L01): același prag ca până acum (stoc > 0 și >= cantitatea)
  IF coalesce(v_rez.stoc_curent_litri, 0) <= 0 OR v_rez.stoc_curent_litri < p_cantitate THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'STOC_INSUFICIENT', 'rezervor', v_rez.nume, 'stoc', coalesce(v_rez.stoc_curent_litri, 0));
  END IF;
  -- prețul: ultimul preț cunoscut pe rezervor, ca în funcția edge de până acum (0 / lipsă → 10 lei/L)
  SELECT a.pret_per_litru INTO v_pret FROM public.logistica_alimentari a
   WHERE a.rezervor_id = v_rez.id AND a.pret_per_litru IS NOT NULL
   ORDER BY a.data_alimentare DESC, a.created_at DESC NULLS LAST, a.id DESC LIMIT 1;
  v_pret := coalesce(nullif(v_pret, 0), 10.0);
  -- ziua alimentării = ziua calendaristică din România (L17), nu ziua UTC
  v_azi := (now() AT TIME ZONE 'Europe/Bucharest')::date;

  INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, qr_sofer_id, qr_sursa, qr_submit_la,
      qr_geolocation_lat, qr_geolocation_lng, qr_foto_path, qr_foto_pompa_path, qr_user_agent, bon_comun_id, site_id, sursa_alocare_santier,
      ore_la_alimentare, km_la_alimentare, observatii, rezervor_id, statie_combustibil, pret_per_litru, pret_total, qr_status, qr_cerere_id)
    VALUES (p_active_id, v_azi, p_cantitate, p_sofer_id, 'oscar', now(),
      p_geo_lat, p_geo_lng, NULL, p_foto_pompa, p_user_agent, NULL, p_site_id, 'qr',
      p_ore, p_km, p_observatii, v_rez.id, v_rez.nume || ' (vrac propriu)', v_pret, round(v_pret * p_cantitate, 2), 'matched_oscar', p_cerere)
    RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'deja', false, 'alimentare_id', v_id, 'rezervor_id', v_rez.id,
    'statie', v_rez.nume || ' (vrac propriu)', 'data_alimentare', v_azi);
END
$f$;
REVOKE ALL ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)
  TO service_role;
COMMENT ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)
  IS 'QR: alimentare din rezervorul șantierului (cheie de cerere, lock pe rezervor, stoc sub lock). Doar service_role (funcția edge qr-alimentare-submit).';
-- <<< 20270210a_RPC

DO $post$
DECLARE v_x text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname IN ('tronson_id', 'tronson_nu_stiu') AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace AND k.conname = 'logistica_alimentari_tronson_nu_stiu_ck')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_tronson_garda')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'v_logistica_litri_tronson_luna')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_tronsoane_santier', 'fn_qr_tronsoane', 'fn_alimentari_tronson_valid', 'fn_alimentari_tronson_garda')) THEN
    RAISE EXCEPTION '20270213a revenire: postconditie: obiectele migrarii au ramas';
  END IF;
  -- RPC-ul din 20270210a: o singură variantă, cea cu 12 parametri, cu corpul / proprietarul / setările EXACTE (ca în $pre$ al migrării)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_qr_alimentare_oscar') IS DISTINCT FROM 1::bigint
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
           FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)'))
        IS DISTINCT FROM '3498d75735033a739237b6d945ec57bb:true:postgres:search_path=public, pg_temp'
     OR has_function_privilege('anon', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270213a revenire: postconditie: fn_qr_alimentare_oscar nu e cea din 20270210a';
  END IF;
  -- trigger-ele lui logistica_alimentari: cele de dinainte de migrare (amprenta din 20270210a)
  SELECT string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C") INTO v_x
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal;
  IF md5(coalesce(v_x, '')) IS DISTINCT FROM '721702e2aa572618c3c173faf4bdcbe4' THEN
    RAISE EXCEPTION '20270213a revenire: postconditie: trigger-ele lui logistica_alimentari nu sunt cele de dinainte';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270213a_logistica_qr_tronson_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270213a revenire: garda final invalida';
  END IF;
END $post$;
