-- Version 20270118120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270118a_probe_oferta_tronsoane.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270118a_probe_oferta_tronsoane.l15.obiecte.tsv. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270118a_probe_oferta_tronsoane_dryrun.sql.
-- 20270118a_probe_oferta_tronsoane — Ofertare › Oferte probe de presiune: o ofertă pe MAI MULTE TRONSOANE (TKT-2026-0349, varianta A a owner-ului,
--   28.11.2026): fiecare tronson are diametrul, lungimea, presiunea și calculul lui (calcProbe), salvat ca rând propriu în probe_calcule. Regula de
--   preț (în ecran, src/probeOfertaTronsoane.js): transportul, stat la dispoziție și pistonarea / uscarea / calibrarea O DATĂ pe ofertă, proba pe
--   fiecare tronson, pragul minim pe totalul probelor, discountul ca azi. Prețurile rămân pe probe_oferte (aceleași coloane, aceeași listă).
-- Ce face:
--   1. Tabelul nou public.probe_oferta_tronsoane (oferta_id → probe_oferte ON DELETE CASCADE, calc_id → probe_calcule, ordine 1..20 unică pe ofertă,
--      eticheta opțională ≤ 120 caractere). Fără UNIQUE pe (oferta_id, calc_id): o cheie compusă cu ambele chei străine ar face din tabel o
--      „tabelă de legătură” pentru PostgREST, iar embed-ul de azi probe_oferte → probe_calcule (lista ofertelor, ecranul vechi) ar deveni ambiguu
--      (PGRST201, ca la TKT-2026-0330). Dublura unui calcul în aceeași ofertă o refuză RPC-ul (pct. 5).
--      RLS + politicile EXACT ca pe probe_oferte (20261004b: citire și scriere doar cu modulul Ofertare, fn_are_acces_ofertare()); drepturi:
--      SELECT / INSERT / UPDATE / DELETE pentru authenticated și service_role, nimic pentru anon / PUBLIC; secvența identity fără drepturi.
--   2. Garda calculului legat (L09: FK-ul dovedește doar existența): trigger-ul probe_oferta_tronsoane_calc_guard, BEFORE INSERT OR UPDATE OF
--      calc_id, cu funcția EXISTENTĂ public.probe_teren_oferta_guard() din 20261114a (SECURITY INVOKER: calculul trebuie să fie VIZIBIL apelantului
--      sub RLS — aceeași regulă ca la probe_oferte.calc_id; L19, o singură definiție). Funcția nu se schimbă (amprenta verificată înainte și după).
--   3. Backfill: câte un rând (ordine 1) pentru fiecare ofertă existentă cu calc_id (ofertele de azi = o ofertă cu un tronson). probe_oferte.calc_id
--      rămâne și = primul tronson (lista ofertelor și ecranul vechi merg neschimbate).
--   4. Citirea calculelor din Ofertare (20261114a, probe_calc_teren_citire + filtrul RESTRICTIVE probe_calc_teren_filtru): azi un cont doar cu
--      Ofertare vede calculul unei oferte prin probe_oferte.calc_id; aceeași regulă se extinde la calculele legate prin probe_oferta_tronsoane
--      (altfel tronsoanele 2..N ar dispărea din ofertă când calculul e pornit în teren). Nu lărgește nimic: legătura cere deja ca apelantul să
--      vadă calculul (pct. 2). Restul expresiilor (probe_teren_drept, beneficiar / planificata) identic.
--   5. RPC-ul public.fn_probe_oferta_salveaza(p_oferta_id bigint, p_versiune bigint, p_oferta jsonb, p_tronsoane jsonb) RETURNS bigint —
--      salvarea ATOMICĂ a ofertei (L02): calculele noi (INSERT în probe_calcule, ca azi din ecran) + antetul ofertei (INSERT / UPDATE probe_oferte, cu
--      calc_id = primul tronson) + ștergerea calculelor PROPRII scoase (pct. 8) + lista tronsoanelor (DELETE + INSERT), într-o singură tranzacție.
--      SECURITY INVOKER (ca să păstreze EXACT RLS-ul, triggerele și politicile de azi ale apelantului pe probe_oferte / probe_calcule — nu dă niciun drept
--      nou), search_path fix, EXECUTE doar authenticated. Identitatea = auth.uid() (L08; created_by pus de server la INSERT, neatins la UPDATE). Lista
--      câmpurilor antetului = payload-ul de azi (lista ALBĂ; cheie necunoscută / lipsă = 22023), tipurile ca PostgREST (jsonb_populate_record pe rândul
--      tabelului); contactul (20261215b) doar dacă e trimis — cu coloanele lipsă = 42703 (ca azi PGRST204 / 42703, ecranul îl recunoaște).
--      Concurența (L01, r2): rândul ofertei FOR UPDATE ÎNAINTEA verificărilor; p_versiune = probe_oferte.versiune citită de ecran la deschidere (CAS pe
--      ÎNTREAGA ofertă: antet, prețuri, status, etichete, tronsoane): altă versiune sub lock = 40001, nimic scris.
--   6. (r2) Versiunea ofertei: coloana probe_oferte.versiune (bigint NOT NULL DEFAULT 1, CHECK >= 1) + trigger-ul BEFORE INSERT OR UPDATE
--      probe_oferte_versiune (funcția nouă public.probe_oferte_versiune(), INVOKER): INSERT = 1, ORICE UPDATE = vechea + 1, pe TOATE căile (RPC,
--      ecranul vechi, lista, PATCH direct PostgREST); valoarea trimisă de client e ignorată (L08).
--   7. (r2) Garda de scriere a tronsoanelor: trigger-ul BEFORE INSERT OR UPDATE OR DELETE probe_oferta_tronsoane_scriere_guard (funcția nouă
--      public.probe_oferta_tronsoane_scriere_guard(), INVOKER): un rând de tronson se scrie / șterge DOAR în tranzacția care a scris și rândul
--      ofertei lui (xmin-ul rândului vizibil al ofertei = o tranzacție a apelantului, încă în curs) → orice schimbare a listei crește versiunea (pct. 6),
--      iar INSERT / UPDATE / DELETE direct prin PostgREST = 42501 (L07). Excepție: DELETE în cascadă (oferta ștearsă în aceeași tranzacție).
--      Coloana nouă probe_oferta_tronsoane.calc_propriu (boolean NOT NULL DEFAULT false) = „calculul a fost CREAT de RPC pentru această ofertă”
--      (calc_nou); o pune doar serverul (L08: garda de mai sus închide scrierea directă), se moștenește la re-salvare; backfill = false (proveniență
--      necunoscută → niciodată ștearsă).
--   8. (r2) Calculele proprii scoase din ofertă: funcția nouă public.probe_oferta_calc_scos(p_oferta_id bigint, p_calc_id bigint) RETURNS text
--      (SECURITY DEFINER: contul Ofertare nu are DELETE pe probe_calcule — politica restrictivă probe_calc_teren_delete): pe rândul de tronson
--      (oferta, calcul, calc_propriu) existent — dovada provenienței — îl scoate (prin garda pct. 7: doar în tranzacția care a scris oferta = RPC-ul) și
--      șterge calculul NUMAI dacă: nu mai e legat de nicio ofertă / tronson, e încă al Ofertării (fără proiect, fără tronson de Execuție, fără
--      beneficiar, „planificata”) și (r4) niciun rând din executie_probe_etape / probe_log_executie / probe_exec_utilaje / probe_teren_operatii /
--      probe_teren_poze nu-l referă — verificare EXPLICITĂ sub lock, nu pe tipul cheii străine: schema reală are probe_log_executie ON DELETE
--      CASCADE (ștergerea ar pierde jurnalul), executie_probe_etape și probe_oferte ON DELETE SET NULL (ar goli legătura). Calculul se blochează
--      ULTIMUL, FOR UPDATE NOWAIT (ocupat = 55P03, nimic scris); de acolo nicio tranzacție nu mai poate adăuga o referință (FOR KEY SHARE așteaptă).
--      Plasa: cheile străine spre probe_calcule trebuie să fie EXACT cele verificate la livrare (o cheie nouă / schimbată = calculul păstrat) și
--      tranzacția READ COMMITTED (verificările văd tot ce e confirmat); o referință NO ACTION scăpată = 23503 prins → păstrat.
--      Preflight (r4): cheile străine spre probe_calcule = EXACT schema reală (6 chei, cu coloanele, regula de ștergere și nedeferabile; altă cheie /
--      altă regulă = refuz), iar tabelele care le țin sunt citibile integral de proprietarul funcției (postgres: RLS neforțat sau BYPASSRLS).
-- Ce NU face: nu schimbă formula de calcul, tarifele, coloanele de preț sau totalul ofertei; nu migrează prețuri; nu atinge Execuția (teren);
--   ștergerea unei oferte întregi (CASCADE pe tronsoane) lasă calculele ei ca azi.
-- Lock-uri (L06): în migrare, ACCESS EXCLUSIVE NOWAIT pe probe_calcule (ALTER POLICY îl cere) și pe probe_oferte (ADD COLUMN versiune), ÎNAINTEA
--   verificărilor de stare (L14), bugetul 1 s de la prima încercare; ocupat = 55P03, nimic schimbat. În RPC: probe_oferte (rândul, FOR UPDATE) →
--   probe_calcule (INSERT; KEY SHARE pe diametru / configurație prin FK) → [probe_oferta_calc_scos: probe_oferta_tronsoane (rândul, FOR UPDATE) →
--   probe_calcule (rândul, FOR UPDATE NOWAIT, ultimul; apoi doar CITIRI simple, fără lock de rând, în probe_log_executie / executie_probe_etape /
--   probe_exec_utilaje / probe_teren_operatii / probe_teren_poze)] → probe_oferta_tronsoane (DELETE + INSERT; KEY SHARE pe ofertă — deja ținută — și pe calcule).
--   RPC-urile de teren blochează probe_calcule și nu ating probe_oferte / probe_oferta_tronsoane; singurul lock pe probe_calcule ținut în timp ce
--   așteptăm altceva nu există (NOWAIT): fără ciclu.
-- Idempotența: reaplicarea = refuz în $pre$ (obiectele există deja), nimic schimbat — tiparul casei (runnerul aplică o dată; backfill-ul nu se repetă).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), bugetul de lock 1 s, lock_timeout 100 ms
--   (lock-urile implicite), garda finală a runnerului (PLAFON_TIMP + LOCK_TINUT).
-- Ordinea livrării: ecranul nou merge și ÎNAINTE de migrare (RPC lipsă = PGRST202 → salvarea de azi, doar pentru UN tronson; „＋ Tronson” apare
--   dezactivat până la migrare). După migrare, ecranul VECHI rămâne corect pe ofertele cu un tronson; pe o ofertă cu mai multe ar arăta doar primul
--   tronson → Ctrl+Shift+R după deploy (ofertele multi-tronson apar doar din ecranul nou).
-- Verificare după aplicare (coordonatorul): lista ofertelor (embed probe_oferte → probe_calcule) se încarcă fără PGRST201.
-- Revenire: supabase/revenire/20270118a_probe_oferta_tronsoane_ROLLBACK.sql (refuză dacă vreo ofertă are > 1 tronson sau o etichetă).
-- Probe: scripts/pglite/test_probe_oferta_tronsoane_local.mjs (schema falsă + obiectele reale din 20261114a / 20261004b; pașii L15 v2 reali;
--   comportament ca authenticated, refuzuri, revenire, mutanți).
DO $pre$
DECLARE v_plafon text; r record; v_tip text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270118a_probe_oferta_tronsoane:' || txid_current() THEN
    RAISE EXCEPTION '20270118a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270118a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270118a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270118a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270118a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20261225a / 20270109a / 20270111a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270118a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.probe_oferte') IS NULL OR to_regclass('public.probe_calcule') IS NULL OR to_regclass('public.probe_configuratii') IS NULL THEN
    RAISE EXCEPTION '20270118a: lipseste probe_oferte / probe_calcule / probe_configuratii';
  END IF;
  -- reaplicare = refuz (tabelul, oricare funcție nouă, coloana versiune, trigger-ul versiunii)
  IF to_regclass('public.probe_oferta_tronsoane') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
                  AND p.proname IN ('fn_probe_oferta_salveaza', 'probe_oferte_versiune', 'probe_oferta_tronsoane_scriere_guard', 'probe_oferta_calc_scos'))
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND attname = 'versiune' AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.probe_oferte'::regclass AND tgname = 'probe_oferte_versiune') THEN
    RAISE EXCEPTION '20270118a: obiectele exista deja (reaplicare)';
  END IF;
  -- coloanele citite / scrise (tabelele probe_* sunt create direct în producție: se verifică aici, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('probe_oferte', 'id', 'bigint|integer'), ('probe_oferte', 'calc_id', 'bigint|integer'), ('probe_oferte', 'nr_oferta', 'text|character varying'),
      ('probe_oferte', 'data_oferta', 'date'), ('probe_oferte', 'client', 'text|character varying'), ('probe_oferte', 'localitate', 'text|character varying'),
      ('probe_oferte', 'distanta_km', 'numeric|integer|double precision|real'), ('probe_oferte', 'transport_lei', 'numeric'),
      ('probe_oferte', 'pistonare_lei', 'numeric'), ('probe_oferte', 'uscare_lei', 'numeric'), ('probe_oferte', 'calibrare_lei', 'numeric'),
      ('probe_oferte', 'proba_lei', 'numeric'), ('probe_oferte', 'stat_dispozitie_lei', 'numeric'), ('probe_oferte', 'extra_lei', 'numeric'),
      ('probe_oferte', 'discount_pct', 'numeric'), ('probe_oferte', 'inc_pistonare', 'boolean'), ('probe_oferte', 'inc_uscare', 'boolean'),
      ('probe_oferte', 'inc_calibrare', 'boolean'), ('probe_oferte', 'status', 'text|character varying'), ('probe_oferte', 'observatii', 'text|character varying'),
      ('probe_oferte', 'created_by', 'uuid'),
      ('probe_calcule', 'id', 'bigint'), ('probe_calcule', 'proiect_id', 'bigint|integer'), ('probe_calcule', 'tronson_id', 'bigint|integer'),
      ('probe_calcule', 'tip_fluid', 'text|character varying'), ('probe_calcule', 'dn_id', 'bigint|integer'), ('probe_calcule', 'lungime_m', 'numeric'),
      ('probe_calcule', 'presiune_bar', 'numeric'), ('probe_calcule', 'config_id', 'bigint|integer'), ('probe_calcule', 'v_conducta_mc', 'numeric'),
      ('probe_calcule', 'v_la_presiune_mc', 'numeric'), ('probe_calcule', 'durata_proba_h', 'numeric'), ('probe_calcule', 'durata_pistonare_h', 'numeric'),
      ('probe_calcule', 'durata_total_h', 'numeric'), ('probe_calcule', 'consum_motorina_l', 'numeric'), ('probe_calcule', 'timp_umplere_h', 'numeric'),
      ('probe_calcule', 'timp_presurizare_h', 'numeric'), ('probe_calcule', 'valoare_lei', 'numeric'), ('probe_calcule', 'status', 'text|character varying'),
      ('probe_calcule', 'created_by', 'uuid'), ('probe_calcule', 'beneficiar_tip', 'text'),
      ('probe_configuratii', 'id', 'bigint|integer'), ('probe_configuratii', 'tip_fluid', 'text|character varying'),
      ('probe_configuratii', 'presiune_max_bar', 'numeric|integer|double precision|real')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270118a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- dependența 1: fn_are_acces_ofertare() din 20260912, neschimbată (aceleași condiții ca în 20270113a / 20270115a)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_are_acces_ofertare()')
                   AND md5(replace(p.prosrc, chr(13), '')) = '429d28e2a61fb24c8009d67050c16c85' AND l.lanname = 'sql' AND p.prokind = 'f'
                   AND p.prosecdef AND p.provolatile = 's' AND NOT p.proretset AND pg_get_function_result(p.oid) = 'boolean'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE')
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_are_acces_ofertare') <> 1 THEN
    RAISE EXCEPTION '20270118a: fn_are_acces_ofertare() nu e cea din 20260912 (corp md5 429d28e2a61fb24c8009d67050c16c85, sql STABLE DEFINER, cale, proprietar, drepturi exacte sau supraincarcari)';
  END IF;
  -- dependența 2: garda calculului din 20261114a (refolosită pe tabelul nou), neschimbată: corp fără CR, plpgsql, INVOKER, VOLATILE, întoarce
  --   trigger, cale fixă, proprietar postgres, fără supraîncărcări
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.probe_teren_oferta_guard()')
                   AND md5(replace(p.prosrc, chr(13), '')) = '808d9051039b29a66f493afd6f166dac' AND l.lanname = 'plpgsql' AND p.prokind = 'f'
                   AND NOT p.prosecdef AND p.provolatile = 'v' AND pg_get_function_result(p.oid) = 'trigger'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres')
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'probe_teren_oferta_guard') <> 1 THEN
    RAISE EXCEPTION '20270118a: probe_teren_oferta_guard() nu e cea din 20261114a (corp md5 808d9051039b29a66f493afd6f166dac, plpgsql INVOKER, cale, proprietar sau supraincarcari)';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14): NOWAIT, bugetul 1 s de la PRIMA încercare (șablonul 20270109a / 20270111a); momentul în
--     gazpet.lock_puternic_la pentru LOCK_TINUT. Ocupat peste buget = 55P03, nimic schimbat. O încercare eșuată eliberează și lock-ul luat înaintea
--     ei (subtranzacția se anulează). Lock-urile IMPLICITE de după (FK spre probe_oferte / probe_calcule, deja ținute mai tare; probe_diametre /
--     probe_configuratii nu sunt atinse) = lock_timeout. ──
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270118a: BUGET_LOCK: probe_calcule / probe_oferte ocupate; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.probe_calcule IN ACCESS EXCLUSIVE MODE NOWAIT;
      LOCK TABLE public.probe_oferte IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270118a: BUGET_LOCK: lock-urile pe probe_calcule / probe_oferte obtinute abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270118a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea EXACTĂ de azi (sub lock): politicile pe probe_oferte (20261004b) și pe probe_calcule (20261114a), triggerul ofertei, datele ─────────
DO $stare$
DECLARE v_rau text; v_n integer; v_cu_calc integer; v_orfane integer;
BEGIN
  -- politicile pe probe_oferte și pe probe_calcule: nume, tip, comandă, roluri, expresii (lista completă; altceva = refuz)
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume)) INTO v_rau
    FROM (VALUES
      -- >>> POLITICI 20261114a
      ('probe_calcule.probe_calc_teren_citire', 'r|permisiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))))))|-'),
      ('probe_calcule.probe_calc_teren_delete', 'd|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|-'),
      ('probe_calcule.probe_calc_teren_filtru', 'r|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (((beneficiar_tip IS NULL) AND (status = ''planificata''::text)) OR (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_insert', 'a|restrictiva|{authenticated}|-|((auth.uid() IS NOT NULL) AND (probe_teren_drept(true) OR ((beneficiar_tip IS NULL) AND (status = ''planificata''::text) AND fn_are_acces_ofertare())))'),
      ('probe_calcule.probe_calc_teren_update', 'w|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))'),
      ('probe_oferte.probe_oferte_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)')
      -- <<< POLITICI 20261114a
    ) a(nume, def)
    FULL JOIN (SELECT c.relname || '.' || p.polname AS nume,
                      p.polcmd::text || '|' || CASE WHEN p.polpermissive THEN 'permisiva' ELSE 'restrictiva' END || '|'
                      || (SELECT array_agg(pg_get_userbyid(x) ORDER BY pg_get_userbyid(x))::text FROM unnest(p.polroles) x) || '|'
                      || regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]]+', ' ', 'g') AS def
                 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                WHERE p.polrelid IN ('public.probe_oferte'::regclass, 'public.probe_calcule'::regclass)
                  -- politicile mai vechi pe probe_calcule (permisive) nu sunt atinse și nu intră în listă: le închide filtrul RESTRICTIVE
                  AND (c.relname = 'probe_oferte' OR p.polname LIKE 'probe\_calc\_teren\_%')) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a: politicile probe_oferte / probe_calcule difera de 20261004b / 20261114a: %', v_rau; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.probe_oferte'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.probe_calcule'::regclass) THEN
    RAISE EXCEPTION '20270118a: RLS oprit pe probe_oferte / probe_calcule';
  END IF;
  -- triggerul ofertei (20261114a): garda calculului, exactă (BEFORE INSERT OR UPDATE OF calc_id, activ, fără WHEN / argumente)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferte'::regclass AND tg.tgname = 'probe_oferte_teren_guard'
                   AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.probe_teren_oferta_guard()') AND tg.tgtype = 23
                   AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(tg.tgattr::int2[]) k(n)
                          JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'calc_id') THEN
    RAISE EXCEPTION '20270118a: triggerul probe_oferte_teren_guard nu e cel din 20261114a';
  END IF;
  -- datele: ofertele cu calc_id (backfill-ul) și niciun calc_id care să nu existe (FK-ul nou ar pica la backfill)
  SELECT count(*), count(*) FILTER (WHERE o.calc_id IS NOT NULL),
         count(*) FILTER (WHERE o.calc_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.probe_calcule c WHERE c.id = o.calc_id))
    INTO v_n, v_cu_calc, v_orfane FROM public.probe_oferte o;
  IF v_orfane > 0 THEN
    RAISE EXCEPTION '20270118a: % oferte au un calc_id inexistent in probe_calcule; se lamuresc inainte; nimic schimbat', v_orfane;
  END IF;
  -- (r4) cheile străine spre probe_calcule = EXACT schema reală (citită pe clonă și pe producție, 28.11.2026): tabel.cheie = coloane>coloane referite
  --   : regula de ștergere (a NO ACTION, c CASCADE, n SET NULL) : coloanele golite de SET NULL (col) : deferabilă. Cheie lipsă / în plus / schimbată =
  --   refuz cu numele ei. probe_oferta_calc_scos NU se bazează pe aceste reguli: verifică explicit că niciun rând nu referă calculul.
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume) COLLATE "C") INTO v_rau
    FROM (VALUES
      -- >>> CHEI 20270118a
      ('public.executie_probe_etape.executie_probe_etape_calc_fk', 'probe_calc_id,proiect_id>id,proiect_id:n:probe_calc_id:nedeferabila'),
      ('public.probe_exec_utilaje.probe_exec_utilaje_calc_id_fkey', 'calc_id>id:a:-:nedeferabila'),
      ('public.probe_log_executie.probe_log_executie_calc_id_fkey', 'calc_id>id:c:-:nedeferabila'),
      ('public.probe_oferte.probe_oferte_calc_id_fkey', 'calc_id>id:n:-:nedeferabila'),
      ('public.probe_teren_operatii.probe_teren_operatii_calc_id_fkey', 'calc_id>id:a:-:nedeferabila'),
      ('public.probe_teren_poze.probe_teren_poze_calc_id_fkey', 'calc_id>id:a:-:nedeferabila')
      -- <<< CHEI 20270118a
    ) a(nume, def)
    FULL JOIN (SELECT ns.nspname || '.' || rr.relname || '.' || kk.conname AS nume,
                      (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(kk.conkey) WITH ORDINALITY xx(nr, i)
                         JOIN pg_attribute aa ON aa.attrelid = kk.conrelid AND aa.attnum = xx.nr) || '>'
                      || (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(kk.confkey) WITH ORDINALITY xx(nr, i)
                            JOIN pg_attribute aa ON aa.attrelid = kk.confrelid AND aa.attnum = xx.nr) || ':' || kk.confdeltype::text || ':'
                      || coalesce((SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(kk.confdelsetcols) WITH ORDINALITY xx(nr, i)
                                     JOIN pg_attribute aa ON aa.attrelid = kk.conrelid AND aa.attnum = xx.nr), '-') || ':'
                      || CASE WHEN kk.condeferrable THEN 'deferabila' ELSE 'nedeferabila' END AS def
                 FROM pg_constraint kk JOIN pg_class rr ON rr.oid = kk.conrelid JOIN pg_namespace ns ON ns.oid = rr.relnamespace
                WHERE kk.contype = 'f' AND kk.confrelid = 'public.probe_calcule'::regclass) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270118a: cheile straine spre probe_calcule difera de schema verificata (lipsa / +in plus / alta regula): %; nimic schimbat', v_rau;
  END IF;
  -- (r4) verificarea explicită din probe_oferta_calc_scos (DEFINER, proprietar postgres) vede TOATE rândurile tabelelor care referă calculul:
  --   drept de citire + RLS oprit, sau tabel al lui postgres fără FORCE, sau postgres cu BYPASSRLS
  SELECT string_agg(t, ', ' ORDER BY t) INTO v_rau
    FROM unnest(ARRAY['executie_probe_etape', 'probe_exec_utilaje', 'probe_log_executie', 'probe_teren_operatii', 'probe_teren_poze']) t
   WHERE NOT EXISTS (SELECT 1 FROM pg_class rr WHERE rr.oid = to_regclass('public.' || t) AND has_table_privilege('postgres', rr.oid, 'SELECT')
                       AND (NOT rr.relrowsecurity OR (pg_get_userbyid(rr.relowner) = 'postgres' AND NOT rr.relforcerowsecurity)
                            OR (SELECT g.rolbypassrls FROM pg_roles g WHERE g.rolname = 'postgres')));
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270118a: tabelele care refera probe_calcule nu sunt citibile integral de postgres (drept / RLS fortat): %; nimic schimbat', v_rau;
  END IF;
  RAISE NOTICE '20270118a: oferte existente %, cu calcul % (primesc cate un tronson), fara calcul %', v_n, v_cu_calc, v_n - v_cu_calc;
END $stare$;

-- ─── 2. Tabelul tronsoanelor (L16: ordinea unică pe ofertă; CHECK-uri cu nume explicite, diferite de cele automate) ──────────────────────────────
CREATE TABLE public.probe_oferta_tronsoane (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  oferta_id bigint NOT NULL REFERENCES public.probe_oferte (id) ON DELETE CASCADE,
  calc_id bigint NOT NULL REFERENCES public.probe_calcule (id),
  ordine smallint NOT NULL,
  eticheta text,
  calc_propriu boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT probe_oferta_tronsoane_ordine_ck CHECK (ordine BETWEEN 1 AND 20),
  CONSTRAINT probe_oferta_tronsoane_eticheta_ck CHECK (eticheta IS NULL OR (length(eticheta) <= 120 AND btrim(eticheta) <> '')),
  CONSTRAINT probe_oferta_tronsoane_ordine_uq UNIQUE (oferta_id, ordine)
);
CREATE INDEX probe_oferta_tronsoane_calc_idx ON public.probe_oferta_tronsoane (calc_id);
COMMENT ON TABLE public.probe_oferta_tronsoane IS 'Ofertare › Oferte probe de presiune: tronsoanele unei oferte (câte un calcul probe_calcule fiecare, în ordine 1..20). probe_oferte.calc_id = tronsonul 1. Scriere atomică prin fn_probe_oferta_salveaza. TKT-2026-0349, 20270118a.';
ALTER TABLE public.probe_oferta_tronsoane ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.probe_oferta_tronsoane FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.probe_oferta_tronsoane TO authenticated, service_role;
REVOKE ALL ON SEQUENCE public.probe_oferta_tronsoane_id_seq FROM PUBLIC, anon, authenticated, service_role;
-- politicile: EXACT forma celor de pe probe_oferte (20261004b)
CREATE POLICY probe_oferta_tronsoane_rls_sel ON public.probe_oferta_tronsoane AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY probe_oferta_tronsoane_rls_ins ON public.probe_oferta_tronsoane AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY probe_oferta_tronsoane_rls_upd ON public.probe_oferta_tronsoane AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.fn_are_acces_ofertare())) WITH CHECK ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY probe_oferta_tronsoane_rls_del ON public.probe_oferta_tronsoane AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
-- garda calculului legat (L09), funcția existentă din 20261114a
CREATE TRIGGER probe_oferta_tronsoane_calc_guard BEFORE INSERT OR UPDATE OF calc_id ON public.probe_oferta_tronsoane
  FOR EACH ROW EXECUTE FUNCTION public.probe_teren_oferta_guard();

-- ─── 3. Backfill: ofertele de azi = câte un tronson (ordine 1, calculul ofertei) ──────────────────────────────────────────────────────────────
INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine)
SELECT o.id, o.calc_id, 1 FROM public.probe_oferte o WHERE o.calc_id IS NOT NULL ORDER BY o.id;

-- ─── 3b. (r2) Versiunea ofertei (CAS pe întreaga ofertă): coloana + trigger-ul pe TOATE căile de scriere ──────────────────────────────────────────
ALTER TABLE public.probe_oferte ADD COLUMN versiune bigint NOT NULL DEFAULT 1;
ALTER TABLE public.probe_oferte ADD CONSTRAINT probe_oferte_versiune_ck CHECK (versiune >= 1);
CREATE FUNCTION public.probe_oferte_versiune() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $v$
-- INSERT = 1; ORICE UPDATE (RPC, ecranul vechi, lista, PATCH direct) = vechea + 1; valoarea trimisă de client e ignorată
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.versiune := 1;
  ELSE
    NEW.versiune := OLD.versiune + 1;
  END IF;
  RETURN NEW;
END $v$;
REVOKE ALL ON FUNCTION public.probe_oferte_versiune() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER probe_oferte_versiune BEFORE INSERT OR UPDATE ON public.probe_oferte FOR EACH ROW EXECUTE FUNCTION public.probe_oferte_versiune();

-- ─── 3c. (r2) Garda de scriere a tronsoanelor: doar în tranzacția care a scris și oferta (după backfill: backfill-ul nu scrie ofertele) ──────────
CREATE FUNCTION public.probe_oferta_tronsoane_scriere_guard() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $g$
-- Un rând de tronson se scrie / șterge DOAR dacă rândul VIZIBIL al ofertei lui a fost scris (INSERT / UPDATE → versiunea crește) de o tranzacție
--   (sau sub-tranzacție) a apelantului, încă în curs: un rând scris de altă tranzacție neconfirmată nu e vizibil, deci „vizibil + în curs” = al nostru.
--   xmin (32 de biți) se completează cu epoca lui pg_current_xact_id(): xid-urile noastre sunt în [top, top + 2^31). DELETE cu oferta invizibilă =
--   cascada ștergerii ofertei în aceeași tranzacție (permis). Orice altceva = 42501, nimic scris.
DECLARE v_id bigint; v_xmin xid; v_ref bigint; v_full bigint;
BEGIN
  FOREACH v_id IN ARRAY CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.oferta_id] WHEN 'DELETE' THEN ARRAY[OLD.oferta_id]
                                   ELSE ARRAY[OLD.oferta_id, NEW.oferta_id] END LOOP
    SELECT o.xmin INTO v_xmin FROM public.probe_oferte o WHERE o.id = v_id;
    IF NOT FOUND THEN
      IF TG_OP = 'DELETE' THEN CONTINUE; END IF;
      RAISE EXCEPTION 'probe: tronsoanele se scriu doar prin salvarea ofertei (fn_probe_oferta_salveaza)' USING ERRCODE = '42501';
    END IF;
    v_ref := pg_current_xact_id()::text::bigint;
    v_full := (v_ref >> 32 << 32) + v_xmin::text::bigint;
    IF v_full < v_ref THEN v_full := v_full + 4294967296; END IF;
    IF v_full >= v_ref + 2147483648 OR pg_xact_status(v_full::text::xid8) IS DISTINCT FROM 'in progress' THEN
      RAISE EXCEPTION 'probe: tronsoanele se scriu doar prin salvarea ofertei (fn_probe_oferta_salveaza)' USING ERRCODE = '42501';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.probe_oferta_tronsoane_scriere_guard() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER probe_oferta_tronsoane_scriere_guard BEFORE INSERT OR UPDATE OR DELETE ON public.probe_oferta_tronsoane
  FOR EACH ROW EXECUTE FUNCTION public.probe_oferta_tronsoane_scriere_guard();

-- ─── 4. Citirea calculelor din Ofertare: și prin tronsoane (restul expresiilor identic cu 20261114a) ─────────────────────────────────────────
ALTER POLICY probe_calc_teren_citire ON public.probe_calcule USING (auth.uid() IS NOT NULL AND (public.probe_teren_drept(false) OR (public.fn_are_acces_ofertare() AND (EXISTS(SELECT 1 FROM public.probe_oferte o WHERE o.calc_id=probe_calcule.id) OR EXISTS(SELECT 1 FROM public.probe_oferta_tronsoane t WHERE t.calc_id=probe_calcule.id)))));
ALTER POLICY probe_calc_teren_filtru ON public.probe_calcule USING (auth.uid() IS NOT NULL AND (public.probe_teren_drept(false) OR (public.fn_are_acces_ofertare() AND ((beneficiar_tip IS NULL AND status='planificata') OR EXISTS(SELECT 1 FROM public.probe_oferte o WHERE o.calc_id=probe_calcule.id) OR EXISTS(SELECT 1 FROM public.probe_oferta_tronsoane t WHERE t.calc_id=probe_calcule.id)))));

-- ─── 5a. (r2) Calculul PROPRIU scos din ofertă: tronsonul iese, calculul se șterge doar dacă nu mai e folosit nicăieri și e încă al Ofertării ──────
CREATE FUNCTION public.probe_oferta_calc_scos(p_oferta_id bigint, p_calc_id bigint)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $s$
-- Ordinea lock-urilor (L06): probe_oferte (rândul, deja FOR UPDATE în fn_probe_oferta_salveaza) → probe_oferta_tronsoane (rândul tronsonului,
--   FOR UPDATE) → probe_calcule (rândul, FOR UPDATE NOWAIT, ULTIMUL: e și al Execuției; ocupat = 55P03, nimic scris).
-- DEFINER: contul Ofertare nu are DELETE pe probe_calcule (probe_calc_teren_delete). Ce dovedește dreptul de a șterge, fără parametri de încredere:
--   (1) apelantul are Ofertare (auth.uid(), fn_are_acces_ofertare); (2) rândul de tronson (oferta, calcul) e marcat calc_propriu — pus DOAR de RPC
--   când a CREAT calculul pentru această ofertă; (3) scoaterea lui trece prin garda de scriere (doar în tranzacția care a scris oferta = RPC-ul de
--   salvare; un apel direct = 42501, nimic scris); (4) sub lock: calculul nu mai e legat de nicio ofertă / tronson, n-a fost preluat în Execuție
--   (fără proiect / tronson de Execuție / beneficiar, „planificata”); (r4) niciun rând din tabelele Execuției / terenului nu-l referă (verificat
--   EXPLICIT: probe_log_executie e ON DELETE CASCADE, executie_probe_etape / probe_oferte SET NULL); cheile străine spre probe_calcule = exact cele
--   verificate la livrare, tranzacția READ COMMITTED; o referință NO ACTION scăpată = 23503 prins → păstrat.
-- După FOR UPDATE pe calcul nicio altă tranzacție nu mai poate scrie o referință spre el (cheia străină cere FOR KEY SHARE, care așteaptă), iar
--   una în curs, cu FOR KEY SHARE deja luat, face NOWAIT-ul să pice (55P03): verificările de după lock văd tot ce poate referi calculul.
-- Întoarce: 'sters' | 'pastrat_folosit' | 'pastrat_executie' | 'pastrat_referit' | 'pastrat_schema' | 'pastrat_izolare' | 'lipsa'.
DECLARE v_t bigint; c record;
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_are_acces_ofertare() THEN
    RAISE EXCEPTION 'probe: scoaterea calculului cere acces la modulul Ofertare' USING ERRCODE = '42501';
  END IF;
  SELECT t.id INTO v_t FROM public.probe_oferta_tronsoane t
   WHERE t.oferta_id = p_oferta_id AND t.calc_id = p_calc_id AND t.calc_propriu FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'probe: calculul % nu e un calcul propriu al ofertei %', p_calc_id, p_oferta_id USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.probe_oferta_tronsoane t WHERE t.id = v_t;
  SELECT x.proiect_id, x.tronson_id, x.beneficiar_tip, x.status INTO c FROM public.probe_calcule x WHERE x.id = p_calc_id FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN 'lipsa'; END IF;
  -- (r4) izolarea: sub REPEATABLE READ / SERIALIZABLE instantaneul e vechi (o referință confirmată după el nu s-ar vedea) → păstrat
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RETURN 'pastrat_izolare';
  END IF;
  -- (r4) cheile străine spre probe_calcule = EXACT cele verificate la livrare (preflight + tabelul nou); o cheie nouă / schimbată = păstrat
  IF (SELECT string_agg(kk.d, ', ' ORDER BY kk.d COLLATE "C") FROM (
        SELECT ns.nspname || '.' || rr.relname || '.' || ck.conname || '='
               || (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.conkey) WITH ORDINALITY xx(nr, i)
                     JOIN pg_attribute aa ON aa.attrelid = ck.conrelid AND aa.attnum = xx.nr) || '>'
               || (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.confkey) WITH ORDINALITY xx(nr, i)
                     JOIN pg_attribute aa ON aa.attrelid = ck.confrelid AND aa.attnum = xx.nr) || ':' || ck.confdeltype::text || ':'
               || coalesce((SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.confdelsetcols) WITH ORDINALITY xx(nr, i)
                              JOIN pg_attribute aa ON aa.attrelid = ck.conrelid AND aa.attnum = xx.nr), '-') || ':'
               || CASE WHEN ck.condeferrable THEN 'deferabila' ELSE 'nedeferabila' END AS d
          FROM pg_constraint ck JOIN pg_class rr ON rr.oid = ck.conrelid JOIN pg_namespace ns ON ns.oid = rr.relnamespace
         WHERE ck.contype = 'f' AND ck.confrelid = 'public.probe_calcule'::regclass) kk)
     IS DISTINCT FROM 'public.executie_probe_etape.executie_probe_etape_calc_fk=probe_calc_id,proiect_id>id,proiect_id:n:probe_calc_id:nedeferabila, public.probe_exec_utilaje.probe_exec_utilaje_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_log_executie.probe_log_executie_calc_id_fkey=calc_id>id:c:-:nedeferabila, public.probe_oferta_tronsoane.probe_oferta_tronsoane_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_oferte.probe_oferte_calc_id_fkey=calc_id>id:n:-:nedeferabila, public.probe_teren_operatii.probe_teren_operatii_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_teren_poze.probe_teren_poze_calc_id_fkey=calc_id>id:a:-:nedeferabila' THEN
    RETURN 'pastrat_schema';
  END IF;
  IF EXISTS (SELECT 1 FROM public.probe_oferte o WHERE o.calc_id = p_calc_id)
     OR EXISTS (SELECT 1 FROM public.probe_oferta_tronsoane t WHERE t.calc_id = p_calc_id) THEN
    RETURN 'pastrat_folosit';
  END IF;
  IF c.proiect_id IS NOT NULL OR c.tronson_id IS NOT NULL OR c.beneficiar_tip IS NOT NULL OR c.status IS DISTINCT FROM 'planificata' THEN
    RETURN 'pastrat_executie';
  END IF;
  -- (r4) referințele din Execuție / teren, EXPLICIT (nu pe tipul cheii: jurnalul ar dispărea în cascadă, etapa ar rămâne cu legătura golită)
  IF EXISTS (SELECT 1 FROM public.probe_log_executie r WHERE r.calc_id = p_calc_id) THEN
    RETURN 'pastrat_referit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_probe_etape r WHERE r.probe_calc_id = p_calc_id) THEN
    RETURN 'pastrat_referit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.probe_exec_utilaje r WHERE r.calc_id = p_calc_id) THEN
    RETURN 'pastrat_referit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.probe_teren_operatii r WHERE r.calc_id = p_calc_id) THEN
    RETURN 'pastrat_referit';
  END IF;
  IF EXISTS (SELECT 1 FROM public.probe_teren_poze r WHERE r.calc_id = p_calc_id) THEN
    RETURN 'pastrat_referit';
  END IF;
  BEGIN
    DELETE FROM public.probe_calcule x WHERE x.id = p_calc_id;
  EXCEPTION WHEN foreign_key_violation THEN
    RETURN 'pastrat_referit';
  END;
  RETURN 'sters';
END $s$;
REVOKE ALL ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) TO authenticated;
COMMENT ON FUNCTION public.probe_oferta_calc_scos(bigint, bigint) IS 'Ofertare › Oferte probe: scoate din ofertă un tronson cu calcul PROPRIU (creat de salvarea ofertei) și șterge calculul dacă nu mai e folosit și n-a fost preluat în Execuție. Doar din fn_probe_oferta_salveaza (garda de scriere a tronsoanelor). TKT-2026-0349 r2, 20270118a.';

-- ─── 5. Salvarea atomică a ofertei (L02), ca apelantul (INVOKER: RLS-ul, politicile și triggerele de azi se aplică neschimbate) ─────────────────
CREATE FUNCTION public.fn_probe_oferta_salveaza(p_oferta_id bigint, p_versiune bigint, p_oferta jsonb, p_tronsoane jsonb)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
-- Ordinea lock-urilor (L06): probe_oferte (rândul, FOR UPDATE) → probe_calcule (INSERT) → [probe_oferta_calc_scos: tronsonul FOR UPDATE → calculul
--   FOR UPDATE NOWAIT] → probe_oferta_tronsoane (DELETE + INSERT).
DECLARE
  v_uid uuid := auth.uid();
  v_antet constant text[] := ARRAY['nr_oferta', 'data_oferta', 'client', 'localitate', 'distanta_km', 'transport_lei', 'pistonare_lei', 'uscare_lei',
    'calibrare_lei', 'proba_lei', 'stat_dispozitie_lei', 'extra_lei', 'discount_pct', 'inc_pistonare', 'inc_uscare', 'inc_calibrare', 'status', 'observatii'];
  v_contact constant text[] := ARRAY['client_contact_nume', 'client_contact_telefon', 'client_contact_email'];
  v_calc_chei constant text[] := ARRAY['tip_fluid', 'dn_id', 'lungime_m', 'presiune_bar', 'config_id', 'v_conducta_mc', 'v_la_presiune_mc', 'durata_proba_h',
    'durata_pistonare_h', 'durata_total_h', 'consum_motorina_l', 'timp_umplere_h', 'timp_presurizare_h', 'valoare_lei'];
  v_calc_obligatorii constant text[] := ARRAY['tip_fluid', 'dn_id', 'lungime_m', 'presiune_bar', 'config_id', 'v_conducta_mc', 'durata_total_h'];
  o public.probe_oferte%ROWTYPE;
  c public.probe_calcule%ROWTYPE;
  v_el jsonb; v_i integer; v_n integer; v_cid bigint; v_et text; v_pmax numeric; v_fluid text; v_ver bigint;
  v_calc bigint[] := '{}'; v_etichete text[] := '{}'; v_proprii boolean[] := '{}'; v_proprii_vechi bigint[] := '{}'; v_id bigint; v_k text;
BEGIN
  IF v_uid IS NULL OR NOT public.fn_are_acces_ofertare() THEN
    RAISE EXCEPTION 'probe: salvarea ofertei cere acces la modulul Ofertare' USING ERRCODE = '42501';
  END IF;
  -- forma intrărilor (L13: refuz explicit, nimic ignorat tăcut)
  IF p_oferta IS NULL OR jsonb_typeof(p_oferta) <> 'object' OR p_tronsoane IS NULL OR jsonb_typeof(p_tronsoane) <> 'array' THEN
    RAISE EXCEPTION 'probe: antetul (obiect) si tronsoanele (lista) sunt obligatorii' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(k, ', ') INTO v_k FROM jsonb_object_keys(p_oferta) k WHERE NOT (k = ANY (v_antet) OR k = ANY (v_contact));
  IF v_k IS NOT NULL THEN RAISE EXCEPTION 'probe: camp necunoscut in antet: %', v_k USING ERRCODE = '22023'; END IF;
  SELECT string_agg(k, ', ') INTO v_k FROM unnest(v_antet) k WHERE NOT p_oferta ? k;
  IF v_k IS NOT NULL THEN RAISE EXCEPTION 'probe: lipsesc campuri din antet: %', v_k USING ERRCODE = '22023'; END IF;
  v_n := jsonb_array_length(p_tronsoane);
  IF v_n < 1 OR v_n > 20 THEN RAISE EXCEPTION 'probe: o oferta are intre 1 si 20 de tronsoane (primit %)', v_n USING ERRCODE = '22023'; END IF;
  IF (p_oferta_id IS NULL) <> (p_versiune IS NULL) THEN
    RAISE EXCEPTION 'probe: versiunea citita e obligatorie la editare si lipsa la oferta noua' USING ERRCODE = '22023';
  END IF;
  -- contactul (20261215b): doar dacă e trimis; coloanele lipsă = aceeași eroare ca la scrierea directă de azi
  IF p_oferta ?| v_contact AND (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND NOT attisdropped
                                  AND attname = ANY (v_contact)) <> 3 THEN
    RAISE EXCEPTION 'column "client_contact_nume" of relation "probe_oferte" does not exist' USING ERRCODE = '42703';
  END IF;

  -- 1. lock-ul ofertei ÎNAINTEA verificărilor (L01) + CAS pe versiunea ÎNTREGII oferte (r2): orice scriere de după deschiderea ferestrei = 40001;
  --    calculele PROPRII de azi ale ofertei (candidații la ștergere dacă ies din listă)
  IF p_oferta_id IS NOT NULL THEN
    SELECT x.versiune INTO v_ver FROM public.probe_oferte x WHERE x.id = p_oferta_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'probe: oferta nu exista sau nu va este accesibila' USING ERRCODE = '42501'; END IF;
    IF v_ver IS DISTINCT FROM p_versiune THEN
      RAISE EXCEPTION 'probe: oferta a fost modificata intre timp (versiunea % in loc de %); redeschideti oferta', v_ver, p_versiune USING ERRCODE = '40001';
    END IF;
    SELECT coalesce(array_agg(t.calc_id ORDER BY t.calc_id), '{}') INTO v_proprii_vechi FROM public.probe_oferta_tronsoane t
     WHERE t.oferta_id = p_oferta_id AND t.calc_propriu;
  END IF;

  -- 2. tronsoanele: calcul existent (calc_id) SAU calcul nou (ca INSERT-ul de azi din ecran: fără proiect, planificată, autorul = apelantul);
  --    calc_propriu = calcul nou din acest apel SAU calcul deja propriu al ACESTEI oferte (moștenit; un calcul ales din altă ofertă nu e propriu aici)
  FOR v_el, v_i IN SELECT x.e, x.i FROM jsonb_array_elements(p_tronsoane) WITH ORDINALITY x(e, i) LOOP
    IF jsonb_typeof(v_el) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_el) k WHERE k <> ALL (ARRAY['calc_id', 'calc_nou', 'eticheta']))
       OR ((v_el ? 'calc_id') = (v_el ? 'calc_nou')) THEN
      RAISE EXCEPTION 'probe: tronsonul % trebuie sa aiba exact unul dintre calc_id / calc_nou (si optional eticheta)', v_i USING ERRCODE = '22023';
    END IF;
    v_et := NULL;
    IF v_el ? 'eticheta' AND jsonb_typeof(v_el -> 'eticheta') <> 'null' THEN
      IF jsonb_typeof(v_el -> 'eticheta') <> 'string' THEN RAISE EXCEPTION 'probe: eticheta tronsonului % nu e text', v_i USING ERRCODE = '22023'; END IF;
      v_et := nullif(btrim(v_el ->> 'eticheta'), '');
      IF length(v_et) > 120 THEN RAISE EXCEPTION 'probe: eticheta tronsonului % are peste 120 de caractere', v_i USING ERRCODE = '22023'; END IF;
    END IF;
    IF v_el ? 'calc_id' THEN
      IF jsonb_typeof(v_el -> 'calc_id') <> 'number' THEN RAISE EXCEPTION 'probe: calc_id-ul tronsonului % nu e numar', v_i USING ERRCODE = '22023'; END IF;
      v_cid := (v_el ->> 'calc_id')::bigint;
      v_proprii := v_proprii || (v_cid = ANY (v_proprii_vechi));
    ELSE
      IF jsonb_typeof(v_el -> 'calc_nou') <> 'object'
         OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_el -> 'calc_nou') k WHERE k <> ALL (v_calc_chei))
         OR EXISTS (SELECT 1 FROM unnest(v_calc_obligatorii) k WHERE NOT (v_el -> 'calc_nou') ? k OR jsonb_typeof(v_el -> 'calc_nou' -> k) = 'null') THEN
        RAISE EXCEPTION 'probe: calculul nou al tronsonului % are campuri lipsa sau necunoscute', v_i USING ERRCODE = '22023';
      END IF;
      c := jsonb_populate_record(NULL::public.probe_calcule, v_el -> 'calc_nou');
      IF (c.tip_fluid IN ('aer', 'apa')) IS NOT TRUE OR (c.lungime_m > 0 AND c.lungime_m <= 100000) IS NOT TRUE OR (c.presiune_bar > 0) IS NOT TRUE THEN
        RAISE EXCEPTION 'probe: tronsonul % are fluid / lungime / presiune invalide', v_i USING ERRCODE = '22023';
      END IF;
      SELECT g.tip_fluid, g.presiune_max_bar INTO v_fluid, v_pmax FROM public.probe_configuratii g WHERE g.id = c.config_id;
      IF NOT FOUND OR v_fluid IS DISTINCT FROM c.tip_fluid OR (v_pmax IS NOT NULL AND c.presiune_bar > v_pmax) THEN
        RAISE EXCEPTION 'probe: configuratia tronsonului % nu exista sau nu suporta fluidul / presiunea', v_i USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.probe_calcule (proiect_id, tronson_id, tip_fluid, dn_id, lungime_m, presiune_bar, config_id, v_conducta_mc, v_la_presiune_mc,
          durata_proba_h, durata_pistonare_h, durata_total_h, consum_motorina_l, timp_umplere_h, timp_presurizare_h, valoare_lei, status, created_by)
        VALUES (NULL, NULL, c.tip_fluid, c.dn_id, c.lungime_m, c.presiune_bar, c.config_id, c.v_conducta_mc, c.v_la_presiune_mc,
          c.durata_proba_h, c.durata_pistonare_h, c.durata_total_h, c.consum_motorina_l, c.timp_umplere_h, c.timp_presurizare_h, c.valoare_lei, 'planificata', v_uid)
        RETURNING id INTO v_cid;
      v_proprii := v_proprii || true;
    END IF;
    IF v_cid IS NULL OR v_cid <= 0 OR v_cid = ANY (v_calc) THEN
      RAISE EXCEPTION 'probe: tronsonul % are un calcul invalid sau folosit de doua ori in aceeasi oferta', v_i USING ERRCODE = '22023';
    END IF;
    v_calc := v_calc || v_cid;
    v_etichete := v_etichete || v_et;
  END LOOP;

  -- 3. antetul ofertei (tipurile ca PostgREST: jsonb_populate_record pe rândul tabelului); calc_id = primul tronson; versiunea o crește trigger-ul
  o := jsonb_populate_record(NULL::public.probe_oferte, p_oferta);
  IF p_oferta_id IS NULL THEN
    INSERT INTO public.probe_oferte (calc_id, nr_oferta, data_oferta, client, localitate, distanta_km, transport_lei, pistonare_lei, uscare_lei, calibrare_lei,
        proba_lei, stat_dispozitie_lei, extra_lei, discount_pct, inc_pistonare, inc_uscare, inc_calibrare, status, observatii, created_by)
      VALUES (v_calc[1], o.nr_oferta, o.data_oferta, o.client, o.localitate, o.distanta_km, o.transport_lei, o.pistonare_lei, o.uscare_lei, o.calibrare_lei,
        o.proba_lei, o.stat_dispozitie_lei, o.extra_lei, o.discount_pct, o.inc_pistonare, o.inc_uscare, o.inc_calibrare, o.status, o.observatii, v_uid)
      RETURNING id INTO v_id;
  ELSE
    UPDATE public.probe_oferte x SET calc_id = v_calc[1], nr_oferta = o.nr_oferta, data_oferta = o.data_oferta, client = o.client, localitate = o.localitate,
        distanta_km = o.distanta_km, transport_lei = o.transport_lei, pistonare_lei = o.pistonare_lei, uscare_lei = o.uscare_lei, calibrare_lei = o.calibrare_lei,
        proba_lei = o.proba_lei, stat_dispozitie_lei = o.stat_dispozitie_lei, extra_lei = o.extra_lei, discount_pct = o.discount_pct,
        inc_pistonare = o.inc_pistonare, inc_uscare = o.inc_uscare, inc_calibrare = o.inc_calibrare, status = o.status, observatii = o.observatii
      WHERE x.id = p_oferta_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'probe: oferta nu se poate modifica (drept)' USING ERRCODE = '42501'; END IF;
    v_id := p_oferta_id;
  END IF;
  IF p_oferta ?| v_contact THEN
    UPDATE public.probe_oferte x SET client_contact_nume = o.client_contact_nume, client_contact_telefon = o.client_contact_telefon,
        client_contact_email = o.client_contact_email
      WHERE x.id = v_id;
  END IF;

  -- 4. (r2) calculele PROPRII care ies din listă: tronsonul lor iese, calculul se șterge dacă nu mai e folosit (în ordinea id-urilor, L06)
  FOR v_cid IN SELECT k FROM unnest(v_proprii_vechi) k WHERE k <> ALL (v_calc) ORDER BY k LOOP
    PERFORM public.probe_oferta_calc_scos(v_id, v_cid);
  END LOOP;

  -- 5. lista tronsoanelor, înlocuită întreagă (aceeași tranzacție)
  DELETE FROM public.probe_oferta_tronsoane t WHERE t.oferta_id = v_id;
  INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine, eticheta, calc_propriu)
    SELECT v_id, v_calc[k], k, v_etichete[k], v_proprii[k] FROM generate_subscripts(v_calc, 1) k ORDER BY k;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> jsonb_array_length(p_tronsoane) THEN
    RAISE EXCEPTION 'probe: tronsoanele nu s-au scris complet (% din %)', v_n, jsonb_array_length(p_tronsoane);
  END IF;
  RETURN v_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb) IS 'Ofertare › Oferte probe: salvarea atomică a ofertei cu tronsoanele ei (calcule noi, antet, calculele proprii scoase, lista tronsoanelor), ca apelantul (INVOKER, RLS de azi). p_oferta_id NULL = ofertă nouă (p_versiune NULL); la editare p_versiune = probe_oferte.versiune citită (CAS, 40001). TKT-2026-0349, 20270118a.';

-- ─── 6. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE v_rau text; v_alt text; v_n integer; v_cu_calc integer;
BEGIN
  -- tabelul: coloanele EXACTE (nume, tip, NOT NULL, implicit / identity), constrângerile (deparsate) și indecșii
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                        || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ', ' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.probe_oferta_tronsoane'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:bigint:true:a:-, oferta_id:bigint:true::-, calc_id:bigint:true::-, ordine:smallint:true::-, eticheta:text:false::-, calc_propriu:boolean:true::false, created_at:timestamp with time zone:true::now()' THEN
    RAISE EXCEPTION '20270118a: postconditie: coloanele probe_oferta_tronsoane';
  END IF;
  -- (r2) versiunea ofertei: coloana exactă (bigint NOT NULL DEFAULT 1, fără drepturi pe coloană), CHECK-ul ei, toate ofertele existente = 1
  IF (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || (a.attacl IS NULL)::text
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.probe_oferte'::regclass AND a.attname = 'versiune' AND NOT a.attisdropped) IS DISTINCT FROM 'bigint:true:1:true'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.probe_oferte'::regclass AND k.conname = 'probe_oferte_versiune_ck' AND k.convalidated)
        IS DISTINCT FROM 'CHECK ((versiune >= 1))'
     OR EXISTS (SELECT 1 FROM public.probe_oferte WHERE versiune <> 1) THEN
    RAISE EXCEPTION '20270118a: postconditie: coloana probe_oferte.versiune (tip / NOT NULL / implicit / drepturi / CHECK / valori)';
  END IF;
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume)) INTO v_rau
    FROM (VALUES
      -- >>> CONSTRANGERI 20270118a
      ('probe_oferta_tronsoane_calc_id_fkey', 'FOREIGN KEY (calc_id) REFERENCES probe_calcule(id)'),
      ('probe_oferta_tronsoane_eticheta_ck', 'CHECK (((eticheta IS NULL) OR ((length(eticheta) <= 120) AND (btrim(eticheta) <> ''''::text))))'),
      ('probe_oferta_tronsoane_oferta_id_fkey', 'FOREIGN KEY (oferta_id) REFERENCES probe_oferte(id) ON DELETE CASCADE'),
      ('probe_oferta_tronsoane_ordine_ck', 'CHECK (((ordine >= 1) AND (ordine <= 20)))'),
      ('probe_oferta_tronsoane_ordine_uq', 'UNIQUE (oferta_id, ordine)'),
      ('probe_oferta_tronsoane_pkey', 'PRIMARY KEY (id)')
      -- <<< CONSTRANGERI 20270118a
    ) a(nume, def)
    FULL JOIN (SELECT conname::text AS nume, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.probe_oferta_tronsoane'::regclass AND contype IN ('c', 'f', 'p', 'u') AND convalidated) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a: postconditie: constrangerile probe_oferta_tronsoane: %', v_rau; END IF;
  -- (r4) cheile străine spre probe_calcule după aplicare = cele 6 din preflight + cheia tabelului nou = EXACT lista din probe_oferta_calc_scos
  IF (SELECT string_agg(kk.d, ', ' ORDER BY kk.d COLLATE "C") FROM (
        SELECT ns.nspname || '.' || rr.relname || '.' || ck.conname || '='
               || (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.conkey) WITH ORDINALITY xx(nr, i)
                     JOIN pg_attribute aa ON aa.attrelid = ck.conrelid AND aa.attnum = xx.nr) || '>'
               || (SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.confkey) WITH ORDINALITY xx(nr, i)
                     JOIN pg_attribute aa ON aa.attrelid = ck.confrelid AND aa.attnum = xx.nr) || ':' || ck.confdeltype::text || ':'
               || coalesce((SELECT string_agg(aa.attname::text, ',' ORDER BY xx.i) FROM unnest(ck.confdelsetcols) WITH ORDINALITY xx(nr, i)
                              JOIN pg_attribute aa ON aa.attrelid = ck.conrelid AND aa.attnum = xx.nr), '-') || ':'
               || CASE WHEN ck.condeferrable THEN 'deferabila' ELSE 'nedeferabila' END AS d
          FROM pg_constraint ck JOIN pg_class rr ON rr.oid = ck.conrelid JOIN pg_namespace ns ON ns.oid = rr.relnamespace
         WHERE ck.contype = 'f' AND ck.confrelid = 'public.probe_calcule'::regclass) kk)
     IS DISTINCT FROM 'public.executie_probe_etape.executie_probe_etape_calc_fk=probe_calc_id,proiect_id>id,proiect_id:n:probe_calc_id:nedeferabila, public.probe_exec_utilaje.probe_exec_utilaje_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_log_executie.probe_log_executie_calc_id_fkey=calc_id>id:c:-:nedeferabila, public.probe_oferta_tronsoane.probe_oferta_tronsoane_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_oferte.probe_oferte_calc_id_fkey=calc_id>id:n:-:nedeferabila, public.probe_teren_operatii.probe_teren_operatii_calc_id_fkey=calc_id>id:a:-:nedeferabila, public.probe_teren_poze.probe_teren_poze_calc_id_fkey=calc_id>id:a:-:nedeferabila' THEN
    RAISE EXCEPTION '20270118a: postconditie: cheile straine spre probe_calcule (altele decat cele 6 verificate + cheia tronsoanelor)';
  END IF;
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), '; ' ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index i WHERE i.indrelid = 'public.probe_oferta_tronsoane'::regclass)
     IS DISTINCT FROM 'CREATE INDEX probe_oferta_tronsoane_calc_idx ON public.probe_oferta_tronsoane USING btree (calc_id); CREATE UNIQUE INDEX probe_oferta_tronsoane_ordine_uq ON public.probe_oferta_tronsoane USING btree (oferta_id, ordine); CREATE UNIQUE INDEX probe_oferta_tronsoane_pkey ON public.probe_oferta_tronsoane USING btree (id)' THEN
    RAISE EXCEPTION '20270118a: postconditie: indecsii probe_oferta_tronsoane';
  END IF;
  -- RLS pornit (fără FORCE: proprietarul / backfill-ul trec, ca pe probe_oferte), proprietar postgres
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.probe_oferta_tronsoane'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity
                   AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270118a: postconditie: RLS / proprietarul probe_oferta_tronsoane';
  END IF;
  -- drepturile EXACTE pe tabel (rol:drept), pe coloane (niciunul) și pe secvență (doar proprietarul)
  IF (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
          FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e
         WHERE c.oid = 'public.probe_oferta_tronsoane'::regclass AND e.grantee <> c.relowner) x)
     IS DISTINCT FROM 'authenticated:DELETE, authenticated:INSERT, authenticated:SELECT, authenticated:UPDATE, service_role:DELETE, service_role:INSERT, service_role:SELECT, service_role:UPDATE'
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.probe_oferta_tronsoane'::regclass AND a.attacl IS NOT NULL)
     OR (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type, ', ' ORDER BY pg_get_userbyid(e.grantee), e.privilege_type)
           FROM pg_class s, aclexplode(coalesce(s.relacl, acldefault('s', s.relowner))) e WHERE s.oid = 'public.probe_oferta_tronsoane_id_seq'::regclass)
        IS DISTINCT FROM 'postgres:SELECT, postgres:UPDATE, postgres:USAGE' THEN
    RAISE EXCEPTION '20270118a: postconditie: drepturile pe probe_oferta_tronsoane / secventa';
  END IF;
  -- politicile: pe tabelul nou EXACT cele de pe probe_oferte; pe probe_calcule cele două citiri extinse, restul neschimbat
  SELECT string_agg(coalesce(a.nume, '+' || c.nume), ', ' ORDER BY coalesce(a.nume, c.nume)) INTO v_rau
    FROM (VALUES
      -- >>> POLITICI 20270118a
      ('probe_calcule.probe_calc_teren_citire', 'r|permisiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND ((EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))) OR (EXISTS ( SELECT 1 FROM probe_oferta_tronsoane t WHERE (t.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_delete', 'd|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|-'),
      ('probe_calcule.probe_calc_teren_filtru', 'r|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND (probe_teren_drept(false) OR (fn_are_acces_ofertare() AND (((beneficiar_tip IS NULL) AND (status = ''planificata''::text)) OR (EXISTS ( SELECT 1 FROM probe_oferte o WHERE (o.calc_id = probe_calcule.id))) OR (EXISTS ( SELECT 1 FROM probe_oferta_tronsoane t WHERE (t.calc_id = probe_calcule.id)))))))|-'),
      ('probe_calcule.probe_calc_teren_insert', 'a|restrictiva|{authenticated}|-|((auth.uid() IS NOT NULL) AND (probe_teren_drept(true) OR ((beneficiar_tip IS NULL) AND (status = ''planificata''::text) AND fn_are_acces_ofertare())))'),
      ('probe_calcule.probe_calc_teren_update', 'w|restrictiva|{authenticated}|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))|((auth.uid() IS NOT NULL) AND probe_teren_drept(true))'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferta_tronsoane.probe_oferta_tronsoane_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_del', 'd|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_ins', 'a|permisiva|{authenticated}|-|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)'),
      ('probe_oferte.probe_oferte_rls_sel', 'r|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|-'),
      ('probe_oferte.probe_oferte_rls_upd', 'w|permisiva|{authenticated}|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)|( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)')
      -- <<< POLITICI 20270118a
    ) a(nume, def)
    FULL JOIN (SELECT c.relname || '.' || p.polname AS nume,
                      p.polcmd::text || '|' || CASE WHEN p.polpermissive THEN 'permisiva' ELSE 'restrictiva' END || '|'
                      || (SELECT array_agg(pg_get_userbyid(x) ORDER BY pg_get_userbyid(x))::text FROM unnest(p.polroles) x) || '|'
                      || regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]]+', ' ', 'g') AS def
                 FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                WHERE p.polrelid IN ('public.probe_oferte'::regclass, 'public.probe_calcule'::regclass, 'public.probe_oferta_tronsoane'::regclass)
                  AND (c.relname <> 'probe_calcule' OR p.polname LIKE 'probe\_calc\_teren\_%')) c ON c.nume = a.nume
   WHERE a.nume IS NULL OR c.nume IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270118a: postconditie: politicile: %', v_rau; END IF;
  -- triggerele EXACTE: pe tabelul nou garda calculului + (r2) garda de scriere (singurele ne-interne); pe probe_oferte garda de teren neschimbată
  --   + (r2) versiunea (BEFORE INSERT OR UPDATE pe toate coloanele)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferta_tronsoane'::regclass AND tg.tgname = 'probe_oferta_tronsoane_calc_guard'
                   AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.probe_teren_oferta_guard()') AND tg.tgtype = 23
                   AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(tg.tgattr::int2[]) k(n)
                          JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'calc_id')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferta_tronsoane'::regclass AND tg.tgname = 'probe_oferta_tronsoane_scriere_guard'
                      AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.probe_oferta_tronsoane_scriere_guard()') AND tg.tgtype = 31
                      AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0 AND cardinality(tg.tgattr::int2[]) = 0)
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.probe_oferta_tronsoane'::regclass AND NOT tgisinternal) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferte'::regclass AND tg.tgname = 'probe_oferte_teren_guard'
                      AND tg.tgfoid = to_regprocedure('public.probe_teren_oferta_guard()') AND tg.tgtype = 23 AND tg.tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.probe_oferte'::regclass AND tg.tgname = 'probe_oferte_versiune'
                      AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.probe_oferte_versiune()') AND tg.tgtype = 23
                      AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0 AND cardinality(tg.tgattr::int2[]) = 0) THEN
    RAISE EXCEPTION '20270118a: postconditie: triggerele (garda calculului / garda de scriere / versiunea: functie / moment / evenimente / coloane / stare / lista)';
  END IF;
  -- garda și predicatul Ofertare, încă neschimbate
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.probe_teren_oferta_guard()')
                   AND md5(replace(p.prosrc, chr(13), '')) = '808d9051039b29a66f493afd6f166dac' AND NOT p.prosecdef)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_are_acces_ofertare()')
                      AND md5(replace(p.prosrc, chr(13), '')) = '429d28e2a61fb24c8009d67050c16c85') THEN
    RAISE EXCEPTION '20270118a: postconditie: garda / predicatul Ofertare schimbate';
  END IF;
  -- funcțiile noi: limbaj / DEFINER-INVOKER / volatil / strict / leakproof / search_path / proprietar / rezultat / drepturi EXACTE / fără
  --   supraîncărcări; ce cheamă (în afara pg_catalog) = DOAR lista lor; nimic dinamic
  SELECT string_agg(v.sig || ' (' || v.problema || ')', '; ' ORDER BY v.sig) INTO v_rau FROM (
    SELECT f.sig, CASE
        WHEN p.oid IS NULL THEN 'lipseste'
        WHEN (SELECT count(*) FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = p.proname) <> 1 THEN 'supraincarcari'
        WHEN NOT (l.lanname = 'plpgsql' AND p.prosecdef = f.definer AND p.provolatile = 'v' AND p.prokind = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                  AND pg_get_function_result(p.oid) = f.rezultat AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp']
                  AND pg_get_userbyid(p.proowner) = 'postgres') THEN 'atribute'
        WHEN (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                  FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) IS DISTINCT FROM f.acl THEN 'drepturi'
        WHEN regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' THEN 'cod dinamic'
        ELSE (SELECT 'cheama ' || string_agg(DISTINCT p2.oid::regprocedure::text, ', ')
                FROM regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
                JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
               WHERE p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
                 AND NOT (p2.oid::regprocedure::text = ANY (f.cheama)))
      END AS problema
      FROM (VALUES
        ('public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb)', false, 'bigint', 'authenticated:EXECUTE, postgres:EXECUTE',
          ARRAY['auth.uid()', 'fn_are_acces_ofertare()', 'probe_oferta_calc_scos(bigint,bigint)']),
        ('public.probe_oferta_calc_scos(bigint, bigint)', true, 'text', 'authenticated:EXECUTE, postgres:EXECUTE', ARRAY['auth.uid()', 'fn_are_acces_ofertare()']),
        ('public.probe_oferte_versiune()', false, 'trigger', 'postgres:EXECUTE', ARRAY[]::text[]),
        ('public.probe_oferta_tronsoane_scriere_guard()', false, 'trigger', 'postgres:EXECUTE', ARRAY[]::text[])
      ) f(sig, definer, rezultat, acl, cheama)
      LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f.sig) LEFT JOIN pg_language l ON l.oid = p.prolang) v
   WHERE v.problema IS NOT NULL;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270118a: postconditie: functiile noi: %', v_rau;
  END IF;
  -- backfill-ul: fiecare ofertă cu calcul are EXACT un tronson (ordine 1, același calcul, fără etichetă, nepropriu); nicio altă legătură
  SELECT count(*) FILTER (WHERE o.calc_id IS NOT NULL) INTO v_cu_calc FROM public.probe_oferte o;
  SELECT count(*) INTO v_n FROM public.probe_oferta_tronsoane t JOIN public.probe_oferte o ON o.id = t.oferta_id
   WHERE t.ordine = 1 AND t.calc_id = o.calc_id AND t.eticheta IS NULL AND NOT t.calc_propriu;
  IF v_n <> v_cu_calc OR (SELECT count(*) FROM public.probe_oferta_tronsoane) <> v_cu_calc THEN
    RAISE EXCEPTION '20270118a: postconditie: backfill (% oferte cu calcul, % tronsoane corecte, % tronsoane in total)', v_cu_calc, v_n,
      (SELECT count(*) FROM public.probe_oferta_tronsoane);
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270118a_probe_oferta_tronsoane:' || txid_current() THEN
    RAISE EXCEPTION '20270118a: garda final invalida';
  END IF;
  RAISE NOTICE '20270118a: backfill % tronsoane; sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', v_n,
    round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
