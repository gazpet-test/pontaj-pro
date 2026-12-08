-- Version 20270210130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270210b_logistica_rezervor_santier.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al
--   runnerului în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270210b_logistica_rezervor_santier.l15.obiecte.tsv.
-- 20270210b_logistica_rezervor_santier — Logistică / QR: alimentarea din rezervorul propriu („Oscar”) legată de ȘANTIER (decizia owner-ului
--   07.12.2026, varianta A). Azi funcția QR alege „rezervorul cu stocul cel mai mare”; de acum alege rezervorul activ al șantierului ales.
-- Ce face:
--   * logistica_rezervoare.site_id (integer, NULL = rezervor nelegat; FK spre sites, ON DELETE SET NULL). Rândurile existente rămân NULL:
--     completarea e DML separat, cu „da”-ul owner-ului (scripts/logistica/20270210b_propunere_rezervor_santier.sql = previzualizare + șablon).
--   * logistica_alimentari.qr_cerere_id (uuid, UNIQUE, NULL pentru tot ce există): cheia de idempotență a unei trimiteri QR din rezervor (L04),
--     generată de pagina QR o dată pe intenție și refolosită la retrimitere.
--   * fn_qr_rezervoare_santier(p_site_id integer) — O SINGURĂ definiție (L19) a „rezervorului QR al unui șantier”: activ, tip = rezervor_propriu,
--     legat de șantier. O folosesc RPC-ul de mai jos și funcția edge qr-utilaj-info (butonul „Rezervor șantier” din pagina QR).
--   * fn_qr_alimentare_oscar(...) — RPC-ul alimentării QR din rezervor (L01 / L02 / L04): cheia cererii, lock pe rezervorul șantierului,
--     stocul verificat SUB lock, INSERT-ul; refuzurile de business întorc {ok:false, cod} fără nicio scriere. Apelat DOAR de funcția edge
--     qr-alimentare-submit (service_role, după PIN și verificarea utilajului).
--   Ambele funcții: EXECUTE doar pentru service_role (REVOKE de la PUBLIC / anon / authenticated, privilegiile implicite le-ar da).
-- Ce NU face: nu atinge rândurile existente, nu schimbă trigger-ele / politicile / drepturile de pe tabele, nu atinge bonul comun, PIN-ul sau
--   jurnalul de trimiteri (logistica_qr_submit_log). Stocul îl scade, ca până acum, trigger-ul trg_alimentari_stoc (update_stoc_rezervor).
-- ORDINEA LOCK-URILOR în fn_qr_alimentare_oscar (L06, r2 / r3 după Jakarinos): 0 cheia cererii (pg_advisory_xact_lock) → 1a UTILAJUL FOR KEY SHARE
--   (ștergerea lui, cu CASCADE pe alimentări și trigger-ul de stoc, așteaptă alimentarea) → 1b rândul ȘANTIERULUI
--   FOR SHARE (starea citită sub lock; închiderea / ștergerea șantierului așteaptă alimentarea, nu invers) → 2 rândurile din logistica_rezervoare
--   ale șantierului FOR UPDATE, ORDER BY id → implicite la INSERT: FK (KEY SHARE pe logistica_active / employees, pe șantier și rezervor = deja
--   ținute), trigger-ele AFTER în ordinea numelui: trg_alimentari_stoc (UPDATE pe rezervorul de la 2) → trg_alimentari_sync_active_km_ore
--   (UPDATE pe logistica_active). Celelalte căi: INSERT-ul din ecran / import ia tot șantier (FK, KEY SHARE) → rezervor (trigger) → activ;
--   ștergerea șantierului = șantier → rezervor (FK ON DELETE SET NULL) — aceeași ordine șantier → rezervor; legarea / dezlegarea unui rezervor
--   (UPDATE pe rezervor) ia rezervor → KEY SHARE pe șantierul nou, compatibil cu FOR SHARE, deci nu așteaptă alimentarea: o legare comisă
--   DUPĂ recitirea din RPC e echivalentă cu ordinea „alimentarea, apoi legarea” (alimentarea nu citește nimic scris de ea).
-- Lock la aplicare (punct unic, NOWAIT, bugetul 1 s de la prima încercare): sites SHARE ROW EXCLUSIVE (FK nou), logistica_rezervoare ACCESS
--   EXCLUSIVE, logistica_alimentari ACCESS EXCLUSIVE (coloană + index unic), într-un sub-bloc (ocupat = lock-urile luate se eliberează, reîncercare la 50 ms).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout = 100 ms.
-- Porțile: funcțiile noi nu sunt expuse lui anon / authenticated (GATE 0e nu le vede); niciun SQL dinamic; niciun obiect izo_* / profiles atins.
-- ORDINEA LIVRĂRII: (1) această migrare, (2) funcțiile edge qr-alimentare-submit + qr-utilaj-info (PR edge), (3) pagina QR + importul fișei (PR ecran).
--   Între (1) și (2) funcția edge veche merge ca azi (nu citește coloanele noi). Datele (site_id pe rezervoare) după „da”, înainte de (2).
-- Revenire: supabase/revenire/20270210b_logistica_rezervor_santier_ROLLBACK.sql (ÎNTÂI edge-ul și ecranul înapoi, apoi revenirea).
-- Probe: scripts/pglite/test_logistica_rezervor_santier_local.mjs (aplicare ca runnerul, RPC-ul pe toate ramurile, drepturi, revenire, mutanți).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_astept text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210b_logistica_rezervor_santier:' || txid_current() THEN
    RAISE EXCEPTION '20270210b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270210b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270210b: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270210b: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270210b: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270110a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270210b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  FOR r IN SELECT * FROM (VALUES ('sites'), ('logistica_rezervoare'), ('logistica_alimentari'), ('logistica_active'), ('employees')) v(t) LOOP
    IF to_regclass('public.' || r.t) IS NULL THEN RAISE EXCEPTION '20270210b: lipseste public.%', r.t; END IF;
  END LOOP;
  -- reaplicare = refuz (orice urmă a obiectelor migrării)
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'site_id' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'qr_cerere_id' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace
                  AND k.conname IN ('logistica_rezervoare_site_id_fkey', 'logistica_alimentari_qr_cerere_id_key'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'logistica_alimentari_qr_cerere_id_key')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_qr_rezervoare_santier', 'fn_qr_alimentare_oscar')) THEN
    RAISE EXCEPTION '20270210b: QR_REZERVOR_DEJA_APLICATA: obiectele migrarii exista deja (reaplicare); nimic schimbat';
  END IF;
  -- coloanele citite / scrise de funcțiile noi, cu tipul EXACT (pg_attribute + format_type), citite din catalog, nu ghicite
  FOR r IN SELECT * FROM (VALUES
      ('sites', 'id', 'integer', true), ('sites', 'active', 'boolean', false),
      ('logistica_rezervoare', 'id', 'integer', true), ('logistica_rezervoare', 'nume', 'text', true), ('logistica_rezervoare', 'activ', 'boolean', false),
      ('logistica_rezervoare', 'tip', 'text', true), ('logistica_rezervoare', 'stoc_curent_litri', 'numeric(10,2)', false),
      ('logistica_active', 'id', 'integer', true), ('employees', 'id', 'integer', true),
      ('logistica_alimentari', 'id', 'integer', true), ('logistica_alimentari', 'active_id', 'integer', true),
      ('logistica_alimentari', 'data_alimentare', 'date', true), ('logistica_alimentari', 'cantitate_litri', 'numeric(10,2)', true),
      ('logistica_alimentari', 'ore_la_alimentare', 'integer', false), ('logistica_alimentari', 'km_la_alimentare', 'integer', false),
      ('logistica_alimentari', 'statie_combustibil', 'text', false), ('logistica_alimentari', 'pret_total', 'numeric(10,2)', false),
      ('logistica_alimentari', 'pret_per_litru', 'numeric(10,4)', false), ('logistica_alimentari', 'observatii', 'text', false),
      ('logistica_alimentari', 'created_at', 'timestamp with time zone', false), ('logistica_alimentari', 'rezervor_id', 'integer', false),
      ('logistica_alimentari', 'site_id', 'integer', false), ('logistica_alimentari', 'sursa_alocare_santier', 'text', false),
      ('logistica_alimentari', 'qr_sofer_id', 'integer', false), ('logistica_alimentari', 'qr_sursa', 'text', false),
      ('logistica_alimentari', 'qr_submit_la', 'timestamp with time zone', false), ('logistica_alimentari', 'qr_status', 'text', false),
      ('logistica_alimentari', 'qr_geolocation_lat', 'numeric(10,7)', false), ('logistica_alimentari', 'qr_geolocation_lng', 'numeric(10,7)', false),
      ('logistica_alimentari', 'qr_foto_path', 'text', false), ('logistica_alimentari', 'qr_user_agent', 'text', false),
      ('logistica_alimentari', 'qr_foto_pompa_path', 'text', false), ('logistica_alimentari', 'bon_comun_id', 'bigint', false)
    ) v(t, c, tip, nn) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END INTO v_tip
      FROM pg_attribute a WHERE a.attrelid = ('public.' || r.t)::regclass AND a.attname = r.c AND a.attnum > 0 AND NOT a.attisdropped;
    -- (forma așteptată calculată separat: un CASE în condiția unui IF se rupe la primul THEN în plpgsql)
    v_astept := r.tip || CASE WHEN r.nn THEN ' NOT NULL' ELSE '' END;
    IF v_tip IS DISTINCT FROM v_astept THEN
      RAISE EXCEPTION '20270210b: coloana %.% are alta forma (% ; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), v_astept;
    END IF;
  END LOOP;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14): punct unic, NOWAIT, bugetul 1 s de la PRIMA încercare (docs/LIVRARE_L15_V2.md,
--     „Bugetul de lock”); într-un sub-bloc: un tabel ocupat eliberează lock-urile luate deja în încercarea curentă (rollback la savepoint) și
--     se reia la 50 ms. Ocupat peste buget = 55P03, nimic schimbat. ─────────────────────────────────────────────────────────────────────────
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270210b: BUGET_LOCK: sites / logistica_rezervoare / logistica_alimentari ocupate; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.sites IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      LOCK TABLE public.logistica_rezervoare IN ACCESS EXCLUSIVE MODE NOWAIT;
      LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270210b: BUGET_LOCK: lock-urile obtinute abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270210b: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea EXACTĂ de dinainte (sub lock): trigger-ele lui logistica_alimentari (RPC-ul se bazează pe ele pentru stoc și ordinea lock-urilor),
--     corpurile funcțiilor lor (amprentă md5, fără CR), CHECK-urile qr_sursa / qr_status. Altceva = refuz, nimic schimbat. ──────────────────────
DO $stare$
DECLARE v_x text;
BEGIN
  SELECT string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C") INTO v_x
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal;
  IF md5(coalesce(v_x, '')) IS DISTINCT FROM '721702e2aa572618c3c173faf4bdcbe4' THEN
    RAISE NOTICE '20270210b: TRIGGERE_ALIMENTARI %', v_x;
    RAISE EXCEPTION '20270210b: trigger-ele lui logistica_alimentari nu sunt cele revizuite (amprenta %); nimic schimbat', md5(coalesce(v_x, ''));
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_rezervoare'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION '20270210b: logistica_rezervoare are trigger-e nerevizuite; nimic schimbat';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_qr_sursa_check')
       IS DISTINCT FROM 'CHECK (((qr_sursa IS NULL) OR (qr_sursa = ANY (ARRAY[''oscar''::text, ''rompetrol''::text, ''benzinarie''::text]))))'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_qr_status_check')
       IS DISTINCT FROM 'CHECK (((qr_status IS NULL) OR (qr_status = ANY (ARRAY[''pending_match''::text, ''matched''::text, ''review_birou''::text, ''matched_oscar''::text, ''rejected''::text, ''real_fara_qr''::text]))))' THEN
    RAISE EXCEPTION '20270210b: CHECK-urile qr_sursa / qr_status nu sunt cele revizuite; nimic schimbat';
  END IF;
END $stare$;

-- ─── 2. Coloanele noi ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.logistica_rezervoare ADD COLUMN site_id integer;
ALTER TABLE public.logistica_rezervoare ADD CONSTRAINT logistica_rezervoare_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.logistica_rezervoare.site_id IS 'Șantierul rezervorului (QR „Rezervor șantier”): NULL = nelegat. Un singur rezervor activ propriu pe șantier, altfel QR refuză.';
ALTER TABLE public.logistica_alimentari ADD COLUMN qr_cerere_id uuid;
ALTER TABLE public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_qr_cerere_id_key UNIQUE (qr_cerere_id);
COMMENT ON COLUMN public.logistica_alimentari.qr_cerere_id IS 'Cheia trimiterii QR din rezervor (idempotență): aceeași cheie retrimisă = același rând, nu o alimentare nouă.';

-- ─── 3. Rezervorul QR al unui șantier — O SINGURĂ definiție (L19). p_site_id NULL = toate șantierele (lista pentru pagina QR). ─────────────
CREATE FUNCTION public.fn_qr_rezervoare_santier(p_site_id integer)
RETURNS TABLE (rezervor_id integer, site_id integer, nume text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $f$
  SELECT r.id, r.site_id, r.nume
    FROM public.logistica_rezervoare r
   WHERE r.activ IS TRUE AND r.tip = 'rezervor_propriu' AND r.site_id IS NOT NULL
     AND (p_site_id IS NULL OR r.site_id = p_site_id)
$f$;
REVOKE ALL ON FUNCTION public.fn_qr_rezervoare_santier(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_qr_rezervoare_santier(integer) TO service_role;
COMMENT ON FUNCTION public.fn_qr_rezervoare_santier(integer) IS 'QR: rezervoarele proprii active legate de șantier (o singură definiție, L19). Doar service_role.';

-- ─── 4. Alimentarea QR din rezervorul șantierului. Apelant: funcția edge qr-alimentare-submit (service_role), DUPĂ PIN și utilaj. ──────────
-- ORDINEA LOCK-URILOR (L06): 0 cheia cererii (pg_advisory_xact_lock) → 1a utilajul FOR KEY SHARE → 1b șantierul FOR SHARE → 2 rândurile
--   rezervoarelor șantierului FOR UPDATE ORDER BY id → implicite la INSERT: FK (KEY SHARE pe angajat; utilajul, șantierul și rezervorul deja
--   ținute), trg_alimentari_stoc (UPDATE pe rezervorul de la 2), apoi trg_alimentari_sync_active_km_ore (FOR NO KEY UPDATE pe utilaj: compatibil
--   cu KEY SHARE-ul altora) — utilaj / șantier → rezervor, ca la orice INSERT din ecran / import (FK-urile RI înaintea trigger-ului de stoc) și ca
--   la ștergerea utilajului (CASCADE pe alimentări → stocul rezervorului) sau a șantierului (FK ON DELETE SET NULL pe rezervor).
-- Refuzurile de business întorc {ok:false, cod[, ...]} și NU scriu nimic; retrimiterea cu aceeași cheie și aceleași date întoarce rândul existent
-- ({ok:true, deja:true}); aceeași cheie cu alte date = CERERE_ALTA (L04).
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

-- ─── 5. Postcondiții: obiectele EXACT ca revizuite (blocul AMPRENTA, identic în revenire), datele neatinse, trigger-ele neschimbate. ─────────
DO $post$
DECLARE v_amp text; v_x text;
BEGIN
  -- AMPRENTA_20270210b_INCEPUT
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
  -- AMPRENTA_20270210b_SFARSIT
  IF md5(coalesce(v_amp, '')) IS DISTINCT FROM '7755acfbd8ccc331928af7e5e9d7ec5e' THEN
    RAISE NOTICE 'AMPRENTA_20270210b_TEXT %', v_amp;
    RAISE EXCEPTION '20270210b post: AMPRENTA obiectelor % (asteptat 7755acfbd8ccc331928af7e5e9d7ec5e)', md5(coalesce(v_amp, ''));
  END IF;
  -- datele: nimic completat de migrare
  IF EXISTS (SELECT 1 FROM public.logistica_rezervoare WHERE site_id IS NOT NULL) OR EXISTS (SELECT 1 FROM public.logistica_alimentari WHERE qr_cerere_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270210b post: date scrise de migrare';
  END IF;
  -- trigger-ele lui logistica_alimentari: neschimbate
  SELECT string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C") INTO v_x
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal;
  IF md5(coalesce(v_x, '')) IS DISTINCT FROM '721702e2aa572618c3c173faf4bdcbe4' THEN
    RAISE EXCEPTION '20270210b post: trigger-ele lui logistica_alimentari s-au schimbat';
  END IF;
  -- drepturile: niciun rol al aplicației în afară de service_role nu poate chema funcțiile noi
  IF has_function_privilege('anon', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_qr_rezervoare_santier(integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_qr_rezervoare_santier(integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_qr_rezervoare_santier(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270210b post: drepturile pe funcțiile noi nu sunt cele cerute (doar service_role)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210b_logistica_rezervor_santier:' || txid_current() THEN
    RAISE EXCEPTION '20270210b: garda final invalida';
  END IF;
  RAISE NOTICE '20270210b: sfarsit la % ms de la BEGIN; lock-urile tinute de % ms (pana la COMMIT se adauga pasul dupa al runnerului si garda: LOCK_TINUT)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
