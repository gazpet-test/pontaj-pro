-- Version 20270213120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270213a_logistica_qr_tronson.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în
--   aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270213a_logistica_qr_tronson.l15.obiecte.tsv.
-- 20270213a_logistica_qr_tronson — Logistică / QR: TRONSONUL la alimentare (decizia owner-ului 08.12.2026): consumul de motorină se vede și pe
--   tronson, nu doar pe șantier. Câmpul apare DOAR la șantierele al căror proiect are cel puțin DOUĂ tronsoane în ERP; acolo „nu știu” e permis
--   (nu blochează), dar rămâne vizibil în raport ca necompletat (L18: necunoscut ≠ 0).
-- DEPINDE DE 20270210a_logistica_rezervor_santier (aplicată ÎNAINTE): înlocuiește RPC-ul ei fn_qr_alimentare_oscar (corpul verificat aici, md5).
-- Ce face:
--   * logistica_alimentari.tronson_id (bigint, NULL = fără tronson) — FĂRĂ cheie străină: un FK spre executie_tronsoane ar pune trigger-e interne
--     pe un obiect al porților Izometrie (docs/izometrie/PORTI_REGULA.md). Integritatea o ține trigger-ul de mai jos, pe TOATE căile (L07).
--   * logistica_alimentari.tronson_nu_stiu (boolean NOT NULL DEFAULT false) — „nu știu” ales explicit; CHECK: nu împreună cu un tronson.
--   * fn_tronsoane_santier(p_site_id) — O SINGURĂ definiție (L19) a „tronsoanelor unui șantier” pentru alimentări: tronsoanele proiectului
--     șantierului (sites.proiect_id = executie_tronsoane.proiect_id), DOAR dacă proiectul are cel puțin 2. SECURITY INVOKER (citirea respectă
--     politicile tabelelor), pentru authenticated (ecranul Logistica: listă, filtru, import) și service_role (QR).
--   * fn_qr_tronsoane(p_active_id) — lista de mai sus + „ultimul tronson folosit” de utilaj pe fiecare șantier (propunerea din pagina QR). Doar
--     service_role (funcția edge qr-utilaj-info; pagina QR e publică, cu PIN).
--   * fn_alimentari_tronson_valid(p_site_id, p_tronson_id) — O SINGURĂ regulă de apartenență (L19): tronsonul e al proiectului șantierului ȘI
--     e în lista fn_tronsoane_santier a șantierului (proiect cu >= 2 tronsoane: exact ce oferă pagina QR / ecranul); cu lock-urile (șantierul
--     FOR SHARE → toate tronsoanele proiectului FOR KEY SHARE). O cheamă trigger-ul și RPC-ul. Neexpusă (doar proprietarul).
--   * trg_alimentari_tronson_garda (BEFORE INSERT OR UPDATE OF tronson_id, site_id) — refuză (23514, TRONSON_INVALID) un tronson care nu trece
--     regula de mai sus, pe orice cale (ecran, import, funcția edge, PATCH direct).
--   * fn_qr_alimentare_oscar — aceeași funcție ca în 20270210a + doi parametri NOI cu valoare implicită (p_tronson_id, p_tronson_nu_stiu):
--     funcția edge veche (12 parametri numiți) merge în continuare; tronsonul intră în comparația cheii (aceeași cheie + alt tronson = CERERE_ALTA,
--     L04); tronsonul străin = {ok:false, cod:'TRONSON_INVALID'} fără scriere. Vechea semnătură (12 parametri) se scoate: două variante ar face
--     apelul PostgREST ambiguu.
--   * v_logistica_litri_tronson_luna (security_invoker) — raportul „litri pe tronson pe lună”: luna, șantierul, tronsonul, starea
--     ('tronson' | 'nu_stiu' | 'necompletat'), litrii și numărul de alimentări. Fără anon.
-- Ce NU face: nu completează nimic pe rândurile existente (toate rămân fără tronson, „nu știu” = false); nu atinge executie_tronsoane / sites /
--   politicile / drepturile tabelelor; nu atinge celelalte trigger-e.
-- ORDINEA LOCK-URILOR (L06): RPC-ul: 0 cheia cererii (advisory) → 1a utilajul FOR KEY SHARE → 1b șantierul FOR SHARE → 1c TOATE tronsoanele
--   proiectului FOR KEY SHARE ORDER BY id (fn_alimentari_tronson_valid; r2: pragul „>= 2” e dovedit de toate) → 2 rezervoarele șantierului FOR
--   UPDATE ORDER BY id → INSERT (trigger-ul BEFORE reia 1b / 1c, deja ținute; apoi FK-urile și trigger-ele AFTER ca în 20270210a). Calea directă
--   (ecran / import / edge Rompetrol): BEFORE INSERT = șantierul FOR SHARE → tronsoanele proiectului FOR KEY SHARE ORDER BY id, apoi AFTER = FK
--   (KEY SHARE pe șantier, compatibil) → stocul rezervorului → utilajul: aceeași ordine șantier → tronsoane → rezervor.
--   Ștergerea unui PROIECT (CASCADE pe tronsoane, apoi SET NULL pe sites.proiect_id) ia ordinea inversă (tronsoane → șantier): un blocaj circular
--   cu o alimentare simultană pe ACEL proiect e prins de PostgreSQL (40P01, una din tranzacții anulată, nimic scris pe jumătate); cheia de cerere
--   face retrimiterea sigură. Mutarea / ștergerea ORICĂRUI tronson al proiectului așteaptă alimentarea (KEY SHARE), mutarea șantierului în alt
--   proiect la fel (FOR SHARE). Un tronson NOU adăugat proiectului nu e blocat (doar crește numărul; nu poate face pragul fals).
-- Lock la aplicare (punct unic, NOWAIT, bugetul 1 s de la prima încercare): logistica_alimentari ACCESS EXCLUSIVE (coloane, CHECK, trigger).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout = 100 ms.
-- Porțile: funcțiile DEFINER noi nu sunt expuse lui anon / authenticated (GATE 0e = 0); cele expuse lui authenticated sunt SECURITY INVOKER;
--   niciun SQL dinamic; niciun obiect izo_* / profiles / executie_* modificat (executie_tronsoane doar citit; fără FK, fără trigger pe el).
-- ORDINEA LIVRĂRII: (1) 20270210a, (2) această migrare, (3) funcțiile edge (PR edge tronson), (4) pagina QR + ecranul Logistica (PR ecran tronson).
--   Între (2) și (3) funcția edge veche merge ca azi (parametrii noi au valori implicite).
-- Revenire: supabase/revenire/20270213a_logistica_qr_tronson_ROLLBACK.sql (ÎNTÂI ecranul și edge-ul înapoi, apoi revenirea; ea pune la loc
--   fn_qr_alimentare_oscar din 20270210a, verbatim).
-- Probe: scripts/pglite/test_logistica_qr_tronson_local.mjs (aplicare ca runnerul, ca postgres NOSUPERUSER; garda pe toate căile, RPC-ul,
--   definițiile, raportul, drepturile, GATE 0e, revenire, mutanți); concurența pe clonă: supabase/tests/20270213a_logistica_qr_tronson_concurenta.sh.
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_astept text; v_x text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270213a_logistica_qr_tronson:' || txid_current() THEN
    RAISE EXCEPTION '20270213a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270213a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270213a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270213a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270213a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270110a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270213a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  FOR r IN SELECT * FROM (VALUES ('sites'), ('logistica_alimentari'), ('logistica_active'), ('executie_tronsoane'), ('executie_proiecte')) v(t) LOOP
    IF to_regclass('public.' || r.t) IS NULL THEN RAISE EXCEPTION '20270213a: lipseste public.%', r.t; END IF;
  END LOOP;
  -- reaplicare = refuz (orice urmă a obiectelor migrării)
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname IN ('tronson_id', 'tronson_nu_stiu') AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace AND k.conname = 'logistica_alimentari_tronson_nu_stiu_ck')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_tronson_garda')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'v_logistica_litri_tronson_luna')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_tronsoane_santier', 'fn_qr_tronsoane', 'fn_alimentari_tronson_valid', 'fn_alimentari_tronson_garda')) THEN
    RAISE EXCEPTION '20270213a: QR_TRONSON_DEJA_APLICATA: obiectele migrarii exista deja (reaplicare); nimic schimbat';
  END IF;
  -- 20270210a aplicată, cu RPC-ul EXACT cel revizuit acolo (corpul îl înlocuim aici): o singură variantă, cele 12 argumente, corpul (md5 fără CR)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_qr_alimentare_oscar') IS DISTINCT FROM 1::bigint
     OR to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)') IS NULL
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
           FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)'))
        IS DISTINCT FROM '3498d75735033a739237b6d945ec57bb:true:postgres:search_path=public, pg_temp'
     OR to_regprocedure('public.fn_qr_rezervoare_santier(integer)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'qr_cerere_id' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270213a: 20270210a_logistica_rezervor_santier nu e aplicata sau RPC-ul ei nu e cel revizuit; nimic schimbat';
  END IF;
  -- coloanele citite / scrise de obiectele noi, cu tipul EXACT (pg_attribute + format_type), citite din catalog, nu ghicite
  FOR r IN SELECT * FROM (VALUES
      ('sites', 'id', 'integer', true), ('sites', 'active', 'boolean', false), ('sites', 'proiect_id', 'bigint', false),
      ('executie_tronsoane', 'id', 'bigint', true), ('executie_tronsoane', 'proiect_id', 'bigint', true), ('executie_tronsoane', 'cod', 'text', true),
      ('executie_tronsoane', 'denumire', 'text', false), ('executie_tronsoane', 'ordine', 'integer', false),
      ('logistica_alimentari', 'id', 'integer', true), ('logistica_alimentari', 'active_id', 'integer', true),
      ('logistica_alimentari', 'site_id', 'integer', false), ('logistica_alimentari', 'data_alimentare', 'date', true),
      ('logistica_alimentari', 'cantitate_litri', 'numeric(10,2)', true), ('logistica_alimentari', 'qr_cerere_id', 'uuid', false)
    ) v(t, c, tip, nn) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END INTO v_tip
      FROM pg_attribute a WHERE a.attrelid = ('public.' || r.t)::regclass AND a.attname = r.c AND a.attnum > 0 AND NOT a.attisdropped;
    v_astept := r.tip || CASE WHEN r.nn THEN ' NOT NULL' ELSE '' END;
    IF v_tip IS DISTINCT FROM v_astept THEN
      RAISE EXCEPTION '20270213a: coloana %.% are alta forma (% ; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), v_astept;
    END IF;
  END LOOP;
  -- unicitatea id-ului tronsonului (cheia pe care o folosim fără FK) = cheia primară
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.executie_tronsoane'::regclass AND k.contype = 'p'
                   AND pg_get_constraintdef(k.oid) = 'PRIMARY KEY (id)') THEN
    RAISE EXCEPTION '20270213a: executie_tronsoane nu are cheia primara (id); nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14): punct unic, NOWAIT, bugetul 1 s de la PRIMA încercare (docs/LIVRARE_L15_V2.md,
--     „Bugetul de lock”); ocupat = reîncercare la 50 ms; ocupat peste buget = 55P03, nimic schimbat. ─────────────────────────────────────────
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270213a: BUGET_LOCK: logistica_alimentari ocupat; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270213a: BUGET_LOCK: lock-ul obtinut abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270213a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea EXACTĂ de dinainte (sub lock): trigger-ele lui logistica_alimentari (aceeași amprentă ca în 20270210a, neschimbată de ea). ───
DO $stare$
DECLARE v_x text;
BEGIN
  SELECT string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C") INTO v_x
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal;
  IF md5(coalesce(v_x, '')) IS DISTINCT FROM '721702e2aa572618c3c173faf4bdcbe4' THEN
    RAISE NOTICE '20270213a: TRIGGERE_ALIMENTARI %', v_x;
    RAISE EXCEPTION '20270213a: trigger-ele lui logistica_alimentari nu sunt cele revizuite (amprenta %); nimic schimbat', md5(coalesce(v_x, ''));
  END IF;
END $stare$;

-- ─── 2. Coloanele noi (rândurile existente: fără tronson, „nu știu” = false) ─────────────────────────────────────────────────────────────────
ALTER TABLE public.logistica_alimentari ADD COLUMN tronson_id bigint;
ALTER TABLE public.logistica_alimentari ADD COLUMN tronson_nu_stiu boolean NOT NULL DEFAULT false;
ALTER TABLE public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_tronson_nu_stiu_ck CHECK (NOT (tronson_nu_stiu AND tronson_id IS NOT NULL));
COMMENT ON COLUMN public.logistica_alimentari.tronson_id IS 'Tronsonul (executie_tronsoane.id) pe care s-a consumat alimentarea; NULL = fără tronson. Fără FK (porțile Izometrie): trigger-ul trg_alimentari_tronson_garda cere ca tronsonul să fie al proiectului șantierului. 20270213a.';
COMMENT ON COLUMN public.logistica_alimentari.tronson_nu_stiu IS '„Nu știu” ales explicit la tronson (QR / import): în raport = necompletat, nu zero. Nu împreună cu tronson_id. 20270213a.';

-- ─── 3. Tronsoanele unui șantier pentru alimentări — O SINGURĂ definiție (L19). p_site_id NULL = toate șantierele. ─────────────────────────
CREATE FUNCTION public.fn_tronsoane_santier(p_site_id integer)
RETURNS TABLE (site_id integer, tronson_id bigint, cod text, denumire text, ordine integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $f$
  SELECT s.id, t.id, t.cod, t.denumire, t.ordine
    FROM public.sites s
    JOIN public.executie_tronsoane t ON t.proiect_id = s.proiect_id
   WHERE (p_site_id IS NULL OR s.id = p_site_id)
     AND (SELECT count(*) FROM public.executie_tronsoane t2 WHERE t2.proiect_id = s.proiect_id) >= 2
   ORDER BY s.id, t.ordine NULLS LAST, t.cod, t.id
$f$;
REVOKE ALL ON FUNCTION public.fn_tronsoane_santier(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_tronsoane_santier(integer) TO authenticated, service_role;
COMMENT ON FUNCTION public.fn_tronsoane_santier(integer) IS 'Alimentări: tronsoanele proiectului șantierului, doar dacă proiectul are cel puțin 2 (o singură definiție, L19). SECURITY INVOKER. 20270213a.';

-- ─── 4. Lista pentru pagina QR: tronsoanele + ultimul tronson folosit de utilaj pe fiecare șantier. Apelant: funcția edge qr-utilaj-info. ────
CREATE FUNCTION public.fn_qr_tronsoane(p_active_id integer)
RETURNS TABLE (site_id integer, tronson_id bigint, cod text, denumire text, ordine integer, ultim boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $f$
  WITH t AS (SELECT * FROM public.fn_tronsoane_santier(NULL)),
  u AS (SELECT DISTINCT ON (a.site_id) a.site_id, a.tronson_id
          FROM public.logistica_alimentari a
         WHERE a.active_id = p_active_id AND a.site_id IS NOT NULL AND a.tronson_id IS NOT NULL
         ORDER BY a.site_id, a.data_alimentare DESC, a.id DESC)
  SELECT t.site_id, t.tronson_id, t.cod, t.denumire, t.ordine, (u.site_id IS NOT NULL)
    FROM t LEFT JOIN u ON u.site_id = t.site_id AND u.tronson_id = t.tronson_id
   ORDER BY t.site_id, t.ordine NULLS LAST, t.cod, t.tronson_id
$f$;
REVOKE ALL ON FUNCTION public.fn_qr_tronsoane(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_qr_tronsoane(integer) TO service_role;
COMMENT ON FUNCTION public.fn_qr_tronsoane(integer) IS 'QR: tronsoanele șantierelor (fn_tronsoane_santier) + ultimul tronson folosit de utilaj pe fiecare șantier. Doar service_role. 20270213a.';

-- ─── 5. Regula de apartenență (L19), cu lock-urile: șantierul FOR SHARE → tronsoanele proiectului FOR KEY SHARE. Neexpusă. ─────────────────
CREATE FUNCTION public.fn_alimentari_tronson_valid(p_site_id integer, p_tronson_id bigint)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE
  v_proiect bigint;
  v_blocate bigint[];
BEGIN
  IF p_tronson_id IS NULL THEN RETURN true; END IF;
  IF p_site_id IS NULL THEN RETURN false; END IF;
  -- șantierul FOR SHARE: mutarea lui în alt proiect așteaptă alimentarea
  SELECT s.proiect_id INTO v_proiect FROM public.sites s WHERE s.id = p_site_id FOR SHARE;
  IF v_proiect IS NULL THEN RETURN false; END IF;
  -- TOATE tronsoanele proiectului FOR KEY SHARE, în ordinea id-ului (r2, Jakarinos r1 P1): pragul „cel puțin 2” din listă e dovedit de toate
  -- rândurile proiectului, nu doar de cel ales — ștergerea / mutarea ORICĂRUIA (proiect_id e în cheia unică (proiect_id, cod)) așteaptă alimentarea
  -- r3 (Jakarinos r2 P1): DOVADA = doar rândurile obținute efectiv cu lock (v_blocate): un tronson apărut după scanare, neblocat, nu poate
  -- susține pragul (ar putea dispărea până la INSERT). Tronsonul ales trebuie să fie printre ele, iar ele cel puțin 2.
  SELECT coalesce(array_agg(b.id ORDER BY b.id), '{}'::bigint[]) INTO v_blocate FROM (
    SELECT t.id FROM public.executie_tronsoane t WHERE t.proiect_id = v_proiect ORDER BY t.id FOR KEY SHARE) b;
  IF NOT (p_tronson_id = ANY (v_blocate)) OR cardinality(v_blocate) < 2 THEN RETURN false; END IF;
  -- și în lista oferită la alimentare (aceeași definiție ca pagina QR / ecranul, L19): dacă definiția se schimbă (alt prag, alt filtru), regula o
  -- urmează; pragul de mai sus e doar partea „stabilă sub lock” a ei (testul de paritate: cardinalitatea blocată >= 2 ⇔ proiectul e în listă)
  RETURN EXISTS (SELECT 1 FROM public.fn_tronsoane_santier(p_site_id) q WHERE q.tronson_id = p_tronson_id);
END
$f$;
REVOKE ALL ON FUNCTION public.fn_alimentari_tronson_valid(integer, bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_alimentari_tronson_valid(integer, bigint) IS 'Alimentări: tronsonul e al proiectului șantierului și în fn_tronsoane_santier (lock: șantier FOR SHARE → tronsoanele proiectului FOR KEY SHARE). Neexpusă; o cheamă trigger-ul și RPC-ul QR. 20270213a.';

-- ─── 6. Garda pe toate căile (L07): BEFORE INSERT / UPDATE OF tronson_id, site_id. ───────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_alimentari_tronson_garda()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
BEGIN
  IF NEW.tronson_id IS NULL THEN RETURN NEW; END IF;
  -- rândul vechi, neschimbat pe tronson / șantier (ex. o corectură de preț): nu se reverifică
  IF TG_OP = 'UPDATE' AND NEW.tronson_id IS NOT DISTINCT FROM OLD.tronson_id AND NEW.site_id IS NOT DISTINCT FROM OLD.site_id THEN RETURN NEW; END IF;
  IF public.fn_alimentari_tronson_valid(NEW.site_id, NEW.tronson_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'TRONSON_INVALID: tronsonul % nu este al proiectului santierului %', NEW.tronson_id, coalesce(NEW.site_id::text, '(fara santier)')
      USING ERRCODE = '23514', HINT = 'Alege un tronson al proiectului santierului sau „nu stiu”.';
  END IF;
  RETURN NEW;
END
$f$;
REVOKE ALL ON FUNCTION public.fn_alimentari_tronson_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_alimentari_tronson_garda() IS 'Trigger: tronsonul alimentării trece regula fn_alimentari_tronson_valid (proiectul șantierului, listă cu >= 2), altfel 23514 TRONSON_INVALID. 20270213a.';
CREATE TRIGGER trg_alimentari_tronson_garda BEFORE INSERT OR UPDATE OF tronson_id, site_id ON public.logistica_alimentari
  FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_tronson_garda();

-- ─── 7. RPC-ul QR din rezervor: corpul din 20270210a + tronsonul. Vechea semnătură (12) se scoate (altfel apelul PostgREST e ambiguu). ──────
-- ORDINEA LOCK-URILOR (L06): 0 cheia cererii (pg_advisory_xact_lock) → 1a utilajul FOR KEY SHARE → 1b șantierul FOR SHARE → 1c tronsoanele
--   proiectului FOR KEY SHARE ORDER BY id (fn_alimentari_tronson_valid) → 2 rândurile rezervoarelor șantierului FOR UPDATE ORDER BY id → implicite la INSERT: trigger-ul BEFORE
--   trg_alimentari_tronson_garda (1b / 1c deja ținute), FK (KEY SHARE pe angajat; utilajul, șantierul și rezervorul deja ținute), trg_alimentari_stoc
--   (UPDATE pe rezervorul de la 2), apoi trg_alimentari_sync_active_km_ore (FOR NO KEY UPDATE pe utilaj) — ca în 20270210a, cu tronsonul între
--   șantier și rezervor, ca pe calea directă (trigger-ul BEFORE înaintea FK-urilor și a trigger-elor AFTER).
-- Refuzurile de business întorc {ok:false, cod[, ...]} și NU scriu nimic; retrimiterea cu aceeași cheie și aceleași date (tronsonul inclus) întoarce
-- rândul existent ({ok:true, deja:true}); aceeași cheie cu alte date = CERERE_ALTA (L04).
DROP FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text);
CREATE FUNCTION public.fn_qr_alimentare_oscar(p_cerere uuid, p_active_id integer, p_site_id integer, p_cantitate numeric, p_sofer_id integer,
  p_ore integer, p_km integer, p_geo_lat numeric, p_geo_lng numeric, p_foto_pompa text, p_user_agent text, p_observatii text,
  p_tronson_id bigint DEFAULT NULL, p_tronson_nu_stiu boolean DEFAULT false)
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
  v_nu_stiu boolean := coalesce(p_tronson_nu_stiu, false);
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
  -- tronsonul (20270213a): un tronson SAU „nu știu”, nu amândouă; id pozitiv
  IF (v_nu_stiu AND p_tronson_id IS NOT NULL) OR p_tronson_id <= 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'TRONSON_INVALID'); END IF;

  -- 0. cheia cererii: retrimiterile aceleiași intenții se serializează aici
  PERFORM pg_advisory_xact_lock(hashtextextended('qr_alimentare_oscar:' || p_cerere::text, 0));
  SELECT * INTO v_ex FROM public.logistica_alimentari a WHERE a.qr_cerere_id = p_cerere;
  IF FOUND THEN
    IF v_ex.active_id IS NOT DISTINCT FROM p_active_id AND v_ex.site_id IS NOT DISTINCT FROM p_site_id
       AND v_ex.cantitate_litri IS NOT DISTINCT FROM p_cantitate AND v_ex.qr_sofer_id IS NOT DISTINCT FROM p_sofer_id
       AND v_ex.ore_la_alimentare IS NOT DISTINCT FROM p_ore AND v_ex.km_la_alimentare IS NOT DISTINCT FROM p_km
       AND v_ex.qr_foto_pompa_path IS NOT DISTINCT FROM p_foto_pompa AND v_ex.qr_sursa IS NOT DISTINCT FROM 'oscar'
       AND v_ex.tronson_id IS NOT DISTINCT FROM p_tronson_id AND v_ex.tronson_nu_stiu IS NOT DISTINCT FROM v_nu_stiu THEN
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
  -- 1c. tronsonul (20270213a): al proiectului șantierului și în listă; tronsoanele proiectului blocate FOR KEY SHARE — aceeași regulă ca
  --     trigger-ul (L19), deci trigger-ul de la INSERT nu poate da alt rezultat; refuzul fără scriere
  IF public.fn_alimentari_tronson_valid(p_site_id, p_tronson_id) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'TRONSON_INVALID');
  END IF;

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
      ore_la_alimentare, km_la_alimentare, observatii, rezervor_id, statie_combustibil, pret_per_litru, pret_total, qr_status, qr_cerere_id,
      tronson_id, tronson_nu_stiu)
    VALUES (p_active_id, v_azi, p_cantitate, p_sofer_id, 'oscar', now(),
      p_geo_lat, p_geo_lng, NULL, p_foto_pompa, p_user_agent, NULL, p_site_id, 'qr',
      p_ore, p_km, p_observatii, v_rez.id, v_rez.nume || ' (vrac propriu)', v_pret, round(v_pret * p_cantitate, 2), 'matched_oscar', p_cerere,
      p_tronson_id, v_nu_stiu)
    RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'deja', false, 'alimentare_id', v_id, 'rezervor_id', v_rez.id,
    'statie', v_rez.nume || ' (vrac propriu)', 'data_alimentare', v_azi);
END
$f$;
REVOKE ALL ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)
  TO service_role;
COMMENT ON FUNCTION public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)
  IS 'QR: alimentare din rezervorul șantierului (cheie de cerere, lock pe rezervor, stoc sub lock) + tronsonul (20270213a). Doar service_role (funcția edge qr-alimentare-submit).';

-- ─── 8. Raportul „litri pe tronson pe lună” (security_invoker; luna calculată fără fus orar, din dată) ───────────────────────────────────────
CREATE VIEW public.v_logistica_litri_tronson_luna WITH (security_invoker = on) AS
  SELECT make_date(extract(year FROM a.data_alimentare)::integer, extract(month FROM a.data_alimentare)::integer, 1) AS luna,
         a.site_id,
         a.tronson_id,
         CASE WHEN a.tronson_id IS NOT NULL THEN 'tronson' WHEN a.tronson_nu_stiu THEN 'nu_stiu' ELSE 'necompletat' END AS stare,
         sum(a.cantitate_litri) AS litri,
         count(*)::integer AS nr_alimentari
    FROM public.logistica_alimentari a
   WHERE a.tronson_id IS NOT NULL OR a.tronson_nu_stiu
      OR a.site_id IN (SELECT q.site_id FROM public.fn_tronsoane_santier(NULL) q)
   GROUP BY 1, 2, 3, 4;
REVOKE ALL ON public.v_logistica_litri_tronson_luna FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_logistica_litri_tronson_luna TO authenticated, service_role;
COMMENT ON VIEW public.v_logistica_litri_tronson_luna IS 'Logistica: litri pe tronson pe lună (stare tronson / nu_stiu / necompletat; necunoscutul nu e zero). security_invoker. 20270213a.';

-- ─── 9. Postcondiții: obiectele EXACT ca revizuite (blocul AMPRENTA, identic în revenire), datele neatinse, trigger-ele = cele de dinainte + garda.
DO $post$
DECLARE v_amp text; v_x text;
BEGIN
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
  IF md5(coalesce(v_amp, '')) IS DISTINCT FROM '3c57b277df0fd6c3f2b67fb0b8f5c4b2' THEN
    RAISE NOTICE 'AMPRENTA_20270213a_TEXT %', v_amp;
    RAISE EXCEPTION '20270213a post: AMPRENTA obiectelor % (asteptat 3c57b277df0fd6c3f2b67fb0b8f5c4b2)', md5(coalesce(v_amp, ''));
  END IF;
  -- datele: nimic completat de migrare
  IF EXISTS (SELECT 1 FROM public.logistica_alimentari WHERE tronson_id IS NOT NULL OR tronson_nu_stiu) THEN
    RAISE EXCEPTION '20270213a post: date scrise de migrare';
  END IF;
  -- trigger-ele lui logistica_alimentari: cele de dinainte + garda (amprenta întregii liste, cu corpurile)
  SELECT string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C") INTO v_x
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal;
  IF md5(coalesce(v_x, '')) IS DISTINCT FROM '8c14cc66be11eb78c2470300a334e126' THEN
    RAISE NOTICE '20270213a: TRIGGERE_ALIMENTARI_DUPA %', v_x;
    RAISE EXCEPTION '20270213a post: trigger-ele lui logistica_alimentari nu sunt cele revizuite (amprenta %)', md5(coalesce(v_x, ''));
  END IF;
  -- drepturile: RPC-ul și lista QR doar pentru service_role; definiția și raportul pentru authenticated + service_role (fără anon); regula și garda neexpuse
  IF has_function_privilege('anon', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text, bigint, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_qr_tronsoane(integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_qr_tronsoane(integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_qr_tronsoane(integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_tronsoane_santier(integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_tronsoane_santier(integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_tronsoane_santier(integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_alimentari_tronson_valid(integer, bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_alimentari_tronson_valid(integer, bigint)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.fn_alimentari_tronson_valid(integer, bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_alimentari_tronson_garda()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_alimentari_tronson_garda()', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.fn_alimentari_tronson_garda()', 'EXECUTE')
     OR has_table_privilege('anon', 'public.v_logistica_litri_tronson_luna', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_logistica_litri_tronson_luna', 'SELECT')
     OR has_table_privilege('authenticated', 'public.v_logistica_litri_tronson_luna', 'INSERT')
     OR has_table_privilege('authenticated', 'public.v_logistica_litri_tronson_luna', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.v_logistica_litri_tronson_luna', 'DELETE') THEN
    RAISE EXCEPTION '20270213a post: drepturile pe obiectele noi nu sunt cele cerute';
  END IF;
  IF to_regprocedure('public.fn_qr_alimentare_oscar(uuid, integer, integer, numeric, integer, integer, integer, numeric, numeric, text, text, text)') IS NOT NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_qr_alimentare_oscar') IS DISTINCT FROM 1::bigint THEN
    RAISE EXCEPTION '20270213a post: fn_qr_alimentare_oscar nu are o singura varianta (cea cu tronsonul)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270213a_logistica_qr_tronson:' || txid_current() THEN
    RAISE EXCEPTION '20270213a: garda final invalida';
  END IF;
  RAISE NOTICE '20270213a: sfarsit la % ms de la BEGIN; lock-urile tinute de % ms (pana la COMMIT se adauga pasul dupa al runnerului si garda: LOCK_TINUT)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
