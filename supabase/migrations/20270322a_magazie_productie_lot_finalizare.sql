-- Version 20270322100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270322a — Magazie / Producție: finalizarea lotului într-o singură tranzacție (auditul de noapte 26.12.2026, constatarea N1):
--   Azi ecranul (src/MagazieProductie.jsx, LotModal.finalizeaza) scrie în 2 + 2·N + 1 cereri separate: întâi lotul devine „finalizat”
--   (CAS), apoi câte o bucată în magazia mare + o serie pentru fiecare bucată, apoi mișcarea de stoc. O eroare / o rețea picată după
--   primul pas lasă lotul definitiv finalizat FĂRĂ bucăți / serii / mișcare (sau cu o parte din ele), iar o reîncercare simplă ar dubla
--   bucățile deja create. Ce livrează migrarea:
--   (1) RPC public.fn_productie_lot_finalizeaza(p_cheie uuid, p_lot_id bigint, p_cantitate integer, p_cost_total numeric) → jsonb:
--       TOT (bucățile din magazia mare, seriile, mișcarea de stoc, starea lotului) într-o singură tranzacție, sub lock pe rândul lotului;
--       cantitatea și costul pe care omul le-a confirmat pe ecran se compară cu cele SALVATE (cantitatea lotului, suma componentelor),
--       orice diferență = refuz, nimic scris. Seria se numerotează pe server (GZP-<cod>-<an>-NNNN, anul în Europe/Bucharest), sub un
--       lacăt consultativ pe prefix (două loturi ale aceluiași produs finalizate în paralel nu iau același număr).
--       SECURITY INVOKER: rulează cu RLS-ul omului, exact ca scrierile directe de azi (politicile productie_* / magbuc_* permisive pe
--       auth.uid() IS NOT NULL; restrictivele Izometrie rămân în vigoare — bucățile sunt gazpet, tip_cod NULL, în afara registrului).
--       Identitatea = auth.uid() (NULL = refuz), niciodată din parametri (L02).
--   (2) Reîncercarea sigură (L05): cheia intenției (uuid, aleasă de ecran înainte de prima trimitere și păstrată în browser) se scrie pe
--       lot (coloana nouă productie_loturi.finalizare_cheie, unică). Aceeași cheie pe un lot deja finalizat = răspunsul deja scris
--       ({ok, deja:true, serii}), nimic în plus; altă cheie pe un lot finalizat = refuz PT409 LOT_FINALIZAT. Ecranul nu mai scrie direct.
--   (3) Seriile unice în bază: index unic pe productie_serii(serie) — azi unicitatea stă doar în numerotarea din ecran. Dacă există deja
--       dubluri, migrarea REFUZĂ (le numește) și nu schimbă nimic: dublurile se lămuresc întâi cu omul (nu se șterg aici).
--   (4) Citirea loturilor rămase incomplete: public.v_productie_loturi_incomplete (security_invoker) — loturile „finalizat” cu alt număr
--       de serii decât cantitatea, cu serii fără bucată în magazie sau fără mișcare „intrare_productie” pe cantitate; coloana lipsuri
--       spune ce lipsește. Ecranul le arată într-o casetă; reconcilierea lor rămâne pas uman (date reale, pct. 3), nu o face migrarea.
-- Ce NU face: nu atinge rândurile existente (nicio scriere de date), nu schimbă politicile / triggerele / constrângerile de pe magazie_bucati
--   (amprenta porților Izometrie rămâne identică — ștampilele recalculate ies la fel), nu schimbă v_productie_stoc.
-- Perimetrul Izometrie: funcția nouă NUMEȘTE magazie_bucati, deci intră în închiderea citirilor din fn_izo_porti_lipsa (20261102a, r12):
--   e SECURITY INVOKER, fără SQL dinamic și fără schimbarea căii de căutare în corp (altfel poarta ar deveni roșie) — verificat în POST.
--   Ritualul porților (docs/izometrie/PORTI_REGULA.md): PRE verde → schimbarea → ștampilele calculate → POST verde; la fel în revenire.
-- Preflight: obiectele și coloanele citite / scrise au forma așteptată (nume + tip), tipul de material 16 („Produs finit producție”, cel din
--   ecran) există, RLS activ pe tabelele atinse, obiectele noi lipsesc, fără dubluri de serie; lock-urile în ordinea
--   productie_loturi (ACCESS EXCLUSIVE — ADD COLUMN) → productie_serii (SHARE — indexul), ÎNAINTEA verificărilor pe date (L06; la fel în revenire).
-- Lock-urile din RPC (L06): rândul lotului FOR UPDATE → produsul FOR SHARE → lacătul consultativ pe prefix → scrieri. Niciun alt modul.
-- Revenire: supabase/revenire/20270322a_magazie_productie_lot_finalizare_ROLLBACK.sql (scoate view-ul, funcția, indexurile puse aici și
--   coloana finalizare_cheie — cheile de intenție se pierd, dar fără funcție nu mai au consumator; bucățile / seriile / mișcările scrise prin
--   RPC rămân, sunt date operaționale corecte).
-- Ecranul: src/MagazieProductie.jsx (finalizarea prin RPC, registrul intenției în browser, mesaj clar când migrarea lipsește — nicio cale
--   veche tăcută), src/productieLot.js (textele și clasificarea erorilor).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270322a_magazie_productie_lot_finalizare:' || txid_current() THEN
    RAISE EXCEPTION '20270322a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270322a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270322a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.productie_loturi') IS NULL OR to_regclass('public.productie_lot_componente') IS NULL
     OR to_regclass('public.productie_produse') IS NULL OR to_regclass('public.productie_serii') IS NULL
     OR to_regclass('public.productie_stoc_miscari') IS NULL OR to_regclass('public.magazie_bucati') IS NULL
     OR to_regclass('public.magazie_tipuri_material') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270322a: lipsesc obiectele de baza (productie_* / magazie_bucati / auth.uid / portile Izometrie)';
  END IF;
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.productie_loturi'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.productie_serii'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270322a: proprietarul tabelelor productie_loturi / productie_serii nu e postgres — nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

-- coordonare DDL (L06): lock-urile ÎNAINTEA verificărilor pe date, în ordinea loturi → serii (la fel în revenire)
LOCK TABLE public.productie_loturi IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.productie_serii IN SHARE MODE;

-- ─── 1. Preflight: formele coloanelor, tipul de material, RLS, obiectele noi lipsesc, fără dubluri de serie, PRE porți ──────────────
DO $pre$
DECLARE v_dubluri text; v_nr int; v_col text; v_nume text;
BEGIN
  -- coloanele citite / scrise de RPC și de view (nume:tip) — o schimbare de formă = refuz, nu o scriere într-o coloană greșită
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.productie_loturi'::regclass AND NOT a.attisdropped
     AND a.attname IN ('id', 'produs_id', 'cod_lot', 'cantitate', 'status', 'data_finalizare');
  IF v_col IS DISTINCT FROM 'cantitate:numeric,cod_lot:text,data_finalizare:date,id:bigint,produs_id:bigint,status:text' THEN
    RAISE EXCEPTION '20270322a: productie_loturi nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.productie_lot_componente'::regclass AND NOT a.attisdropped AND a.attname IN ('lot_id', 'valoare_lei');
  IF v_col IS DISTINCT FROM 'lot_id:bigint,valoare_lei:numeric' THEN
    RAISE EXCEPTION '20270322a: productie_lot_componente nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.productie_produse'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'cod_serie', 'denumire', 'dimensiune', 'clasa');
  IF v_col IS DISTINCT FROM 'clasa:text,cod_serie:text,denumire:text,dimensiune:text,id:bigint' THEN
    RAISE EXCEPTION '20270322a: productie_produse nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.productie_serii'::regclass AND NOT a.attisdropped
     AND a.attname IN ('id', 'produs_id', 'lot_id', 'serie', 'status', 'magazie_bucata_id', 'valoare_inventar');
  IF v_col IS DISTINCT FROM 'id:bigint,lot_id:bigint,magazie_bucata_id:bigint,produs_id:bigint,serie:text,status:text,valoare_inventar:numeric' THEN
    RAISE EXCEPTION '20270322a: productie_serii nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.productie_stoc_miscari'::regclass AND NOT a.attisdropped
     AND a.attname IN ('produs_id', 'lot_id', 'tip', 'cantitate', 'data', 'note', 'created_by');
  IF v_col IS DISTINCT FROM 'cantitate:numeric,created_by:uuid,data:date,lot_id:bigint,note:text,produs_id:bigint,tip:text' THEN
    RAISE EXCEPTION '20270322a: productie_stoc_miscari nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) INTO v_col FROM pg_attribute a
   WHERE a.attrelid = 'public.magazie_bucati'::regclass AND NOT a.attisdropped
     AND a.attname IN ('id', 'tip_material_id', 'serie', 'dimensiune', 'cantitate', 'um', 'provenienta', 'furnizor', 'producator', 'stare',
                       'locatie_tip', 'data_receptie', 'observatii', 'atribute', 'created_by', 'tip_cod');
  IF v_col IS DISTINCT FROM 'atribute:jsonb,cantitate:numeric,created_by:uuid,data_receptie:date,dimensiune:text,furnizor:text,id:bigint,locatie_tip:text,'
                             'observatii:text,producator:text,provenienta:text,serie:text,stare:text,tip_cod:text,tip_material_id:integer,um:text' THEN
    RAISE EXCEPTION '20270322a: magazie_bucati nu are forma asteptata (%)', coalesce(v_col, '-');
  END IF;
  -- tipul de material al produselor finite (constanta MAGAZIE_TIP_PRODUS_PRODUCTIE = 16 din ecran)
  SELECT t.nume INTO v_nume FROM public.magazie_tipuri_material t WHERE t.id = 16;
  IF v_nume IS NULL THEN
    RAISE EXCEPTION '20270322a: magazie_tipuri_material nu are randul 16 (produs finit productie) — nimic schimbat';
  END IF;
  RAISE NOTICE '20270322a: tipul de material 16 = "%"', v_nume;
  -- RLS activ pe tot ce scrie RPC-ul ca omul (altfel INVOKER ar scrie fara filtrul politicilor)
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.productie_loturi'::regclass, 'public.productie_lot_componente'::regclass,
        'public.productie_produse'::regclass, 'public.productie_serii'::regclass, 'public.productie_stoc_miscari'::regclass, 'public.magazie_bucati'::regclass)
        AND c.relrowsecurity) <> 6 THEN
    RAISE EXCEPTION '20270322a: RLS-ul nu e activ pe toate tabelele atinse — nimic schimbat';
  END IF;
  -- obiectele noi lipsesc (altfel: aplicata deja / coliziune de nume)
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_productie_lot_finalizeaza')
     OR to_regclass('public.v_productie_loturi_incomplete') IS NOT NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NOT NULL
     OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL THEN
    RAISE EXCEPTION '20270322a: obiectele exista deja (aplicata?)';
  END IF;
  -- seriile: fara dubluri (indexul unic ar pica; dublurile se lamuresc cu omul, nu se sterg aici)
  SELECT count(*), string_agg(d.serie || ' x' || d.n, ', ' ORDER BY d.serie) INTO v_nr, v_dubluri
    FROM (SELECT s.serie, count(*) AS n FROM public.productie_serii s GROUP BY s.serie HAVING count(*) > 1) d;
  IF v_nr > 0 THEN
    RAISE EXCEPTION '20270322a: % serii dublate in productie_serii (%): nimic schimbat — se lamuresc intai cu omul', v_nr, v_dubluri;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique
              AND i.indnatts = 1 AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_serii'::regclass AND a.attname = 'serie')) THEN
    RAISE EXCEPTION '20270322a: productie_serii(serie) are deja un index unic (alt nume) — se revizuieste inainte';
  END IF;
  -- bilantul de azi (informativ): loturile finalizate care ar aparea in v_productie_loturi_incomplete
  SELECT count(*) INTO v_nr FROM public.productie_loturi l
   WHERE l.status = 'finalizat'
     AND ((SELECT count(*) FROM public.productie_serii s WHERE s.lot_id = l.id) <> l.cantitate
          OR EXISTS (SELECT 1 FROM public.productie_serii s WHERE s.lot_id = l.id AND s.magazie_bucata_id IS NULL)
          OR coalesce((SELECT sum(m.cantitate) FROM public.productie_stoc_miscari m WHERE m.lot_id = l.id AND m.tip = 'intrare_productie'), 0) <> l.cantitate);
  RAISE NOTICE '20270322a: % loturi finalizate azi cu serii / bucati / miscare incomplete (le va arata view-ul; reconcilierea = pas uman)', v_nr;
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─── 2. Cheia intenției pe lot + seriile unice ────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.productie_loturi ADD COLUMN finalizare_cheie uuid;
COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS
  '20270322a: cheia intentiei cu care lotul a fost finalizat prin fn_productie_lot_finalizeaza (reincercarea cu aceeasi cheie = raspunsul deja scris). NULL = finalizat pe calea veche / in lucru.';
CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi (finalizare_cheie) WHERE finalizare_cheie IS NOT NULL;
CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);
COMMENT ON INDEX public.productie_serii_serie_unic IS '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)';

-- ─── 3. RPC-ul: finalizarea într-o singură tranzacție ─────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER (RLS-ul omului, ca scrierile directe de azi). Corpul nu are SQL dinamic și nu schimbă calea de căutare: intră în
-- închiderea citirilor magazie_bucati (fn_izo_porti_lipsa) ca funcție INVOKER curată — verificat în POST.
-- Refuzuri (nimic scris): 42501 NEAUTENTIFICAT · 22023 PARAMETRI · PT404 LOT_INEXISTENT / PRODUS_INEXISTENT · PT409 LOT_FINALIZAT (alta
-- cheie) / LOT_STARE (anulat) / CANTITATE_INVALIDA / CANTITATE_SCHIMBATA / COST_SCHIMBAT / COD_SERIE_LIPSA / CHEIE_FOLOSITA.
-- PostgREST transforma SQLSTATE PTxxx in statusul HTTP xxx: ecranul vede 4xx = esec sigur (L05), mesajul = codul de mai sus.
CREATE FUNCTION public.fn_productie_lot_finalizeaza(p_cheie uuid, p_lot_id bigint, p_cantitate integer, p_cost_total numeric)
  RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_lot record; v_prod record;
  v_cost numeric; v_inv_total numeric; v_inv_buc numeric;
  v_azi date; v_an integer; v_cod text; v_prefix text; v_nr integer; v_serie text; v_bucata bigint;
  v_cod_lot text; v_serii text[] := '{}'::text[]; v_i integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NEAUTENTIFICAT' USING ERRCODE = '42501', DETAIL = 'Finalizarea cere un utilizator autentificat.';
  END IF;
  IF p_cheie IS NULL OR p_lot_id IS NULL OR p_cantitate IS NULL OR p_cost_total IS NULL THEN
    RAISE EXCEPTION 'PARAMETRI' USING ERRCODE = '22023', DETAIL = 'cheie, lot, cantitate si cost sunt obligatorii.';
  END IF;
  -- 1. lotul, blocat (RLS-ul apelantului: un lot nevazut = inexistent)
  SELECT l.id, l.produs_id, l.cod_lot, l.cantitate, l.status, l.finalizare_cheie INTO v_lot
    FROM public.productie_loturi l WHERE l.id = p_lot_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LOT_INEXISTENT' USING ERRCODE = 'PT404', DETAIL = format('Lotul %s nu exista sau nu il poti vedea.', p_lot_id);
  END IF;
  IF v_lot.status = 'finalizat' THEN
    IF v_lot.finalizare_cheie IS NOT DISTINCT FROM p_cheie THEN
      -- aceeasi intentie, deja scrisa: raspunsul de atunci, nimic in plus
      SELECT coalesce(array_agg(s.serie ORDER BY s.serie), '{}'::text[]) INTO v_serii FROM public.productie_serii s WHERE s.lot_id = p_lot_id;
      RETURN jsonb_build_object('ok', true, 'deja', true, 'lot_id', p_lot_id, 'cantitate', v_lot.cantitate, 'serii', to_jsonb(v_serii));
    END IF;
    RAISE EXCEPTION 'LOT_FINALIZAT' USING ERRCODE = 'PT409',
      DETAIL = 'Lotul e deja finalizat (din alt ecran sau dintr-o alta incercare). Reincarca lista; nu se finalizeaza a doua oara.';
  END IF;
  IF v_lot.status IS DISTINCT FROM 'in_lucru' THEN
    RAISE EXCEPTION 'LOT_STARE' USING ERRCODE = 'PT409', DETAIL = format('Lotul e in starea "%s", nu "in_lucru".', v_lot.status);
  END IF;
  IF v_lot.cantitate IS NULL OR v_lot.cantitate <= 0 OR v_lot.cantitate <> trunc(v_lot.cantitate) OR v_lot.cantitate > 100000 THEN
    RAISE EXCEPTION 'CANTITATE_INVALIDA' USING ERRCODE = 'PT409',
      DETAIL = format('Cantitatea salvata a lotului (%s) nu e un numar intreg de bucati intre 1 si 100000.', v_lot.cantitate);
  END IF;
  IF p_cantitate::numeric <> v_lot.cantitate THEN
    RAISE EXCEPTION 'CANTITATE_SCHIMBATA' USING ERRCODE = 'PT409',
      DETAIL = format('Cantitatea confirmata (%s) difera de cea salvata (%s). Reincarca si confirma din nou.', p_cantitate, v_lot.cantitate);
  END IF;
  IF EXISTS (SELECT 1 FROM public.productie_loturi x WHERE x.finalizare_cheie = p_cheie AND x.id <> p_lot_id) THEN
    RAISE EXCEPTION 'CHEIE_FOLOSITA' USING ERRCODE = 'PT409', DETAIL = 'Cheia intentiei e deja folosita de alt lot.';
  END IF;
  -- 2. costul SALVAT (suma componentelor) = cel confirmat pe ecran
  SELECT coalesce(sum(c.valoare_lei), 0) INTO v_cost FROM public.productie_lot_componente c WHERE c.lot_id = p_lot_id;
  IF abs(v_cost - p_cost_total) > 0.005 THEN
    RAISE EXCEPTION 'COST_SCHIMBAT' USING ERRCODE = 'PT409',
      DETAIL = format('Costul confirmat (%s lei) difera de suma componentelor salvate (%s lei). Reincarca si confirma din nou.', p_cost_total, v_cost);
  END IF;
  -- 3. produsul (FOR SHARE: codul de serie nu se schimba sub noi)
  SELECT p.cod_serie, p.denumire, p.dimensiune, p.clasa INTO v_prod FROM public.productie_produse p WHERE p.id = v_lot.produs_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUS_INEXISTENT' USING ERRCODE = 'PT404', DETAIL = format('Produsul %s al lotului nu exista sau nu il poti vedea.', v_lot.produs_id);
  END IF;
  v_azi := (now() AT TIME ZONE 'Europe/Bucharest')::date;
  v_an := extract(year FROM v_azi)::integer;
  -- codul seriei: cod_serie de pe produs; altfel primele 3 litere/cifre ale denumirii + cifrele dimensiunii (aceeasi regula ca ecranul)
  v_cod := btrim(coalesce(nullif(btrim(v_prod.cod_serie), ''),
                          upper(left(regexp_replace(coalesce(nullif(v_prod.denumire, ''), 'PR'), '[^A-Za-z0-9]', '', 'g'), 3))
                            || regexp_replace(coalesce(v_prod.dimensiune, ''), '[^0-9]', '', 'g')));
  IF v_cod = '' THEN
    RAISE EXCEPTION 'COD_SERIE_LIPSA' USING ERRCODE = 'PT409', DETAIL = 'Produsul nu are cod de serie si nici denumire din care sa iasa unul.';
  END IF;
  v_prefix := 'GZP-' || v_cod || '-' || v_an::text || '-';
  -- 4. numerotarea: lacat consultativ pe prefix (doua loturi ale aceluiasi produs, in paralel, nu iau acelasi numar); indexul unic ramane plasa
  PERFORM pg_advisory_xact_lock(hashtextextended('productie_serii:' || v_prefix, 0));
  SELECT coalesce(max(substr(s.serie, length(v_prefix) + 1)::integer), 0) INTO v_nr
    FROM public.productie_serii s
   WHERE left(s.serie, length(v_prefix)) = v_prefix AND substr(s.serie, length(v_prefix) + 1) ~ '^[0-9]{1,9}$';
  v_inv_total := v_cost * 1.03;
  v_inv_buc := v_inv_total / v_lot.cantitate;
  v_cod_lot := coalesce(nullif(v_lot.cod_lot, ''), 'lot #' || p_lot_id::text);
  -- 5. bucatile in magazia mare + seriile (gazpet, in afara registrului Izometrie: tip_cod NULL)
  FOR v_i IN 1..p_cantitate LOOP
    v_nr := v_nr + 1;
    v_serie := v_prefix || lpad(v_nr::text, 4, '0');
    INSERT INTO public.magazie_bucati (tip_material_id, serie, dimensiune, cantitate, um, provenienta, furnizor, producator, stare, locatie_tip,
                                       data_receptie, observatii, atribute, created_by)
    VALUES (16, v_serie, nullif(concat_ws(' ', nullif(v_prod.dimensiune, ''), nullif(v_prod.clasa, '')), ''), 1, 'buc', 'gazpet',
            'Gazpet Instal (producție proprie)', 'Gazpet Instal + Adrom Evolution', 'sosit', 'sediu', v_azi,
            coalesce(v_prod.denumire, '') || ' — ' || v_cod_lot || ' · valoare inventar ' || replace(round(v_inv_buc, 2)::text, '.', ',')
              || ' lei/buc (cost + 3% pierderi tehnologice)',
            jsonb_build_object('produs_id', v_lot.produs_id, 'lot_id', p_lot_id, 'valoare_inventar', v_inv_buc), v_uid)
    RETURNING id INTO v_bucata;
    INSERT INTO public.productie_serii (produs_id, lot_id, serie, magazie_bucata_id, valoare_inventar)
    VALUES (v_lot.produs_id, p_lot_id, v_serie, v_bucata, v_inv_buc);
    v_serii := v_serii || v_serie;
  END LOOP;
  -- 6. miscarea de stoc (o singura intrare pe lot)
  INSERT INTO public.productie_stoc_miscari (produs_id, lot_id, tip, cantitate, data, note, created_by)
  VALUES (v_lot.produs_id, p_lot_id, 'intrare_productie', p_cantitate, v_azi,
          'Finalizare ' || v_cod_lot || ' · cost ' || replace(round(v_cost, 2)::text, '.', ',') || ' lei · inventar '
            || replace(round(v_inv_total, 2)::text, '.', ',') || ' lei (+3%) · serii ' || v_serii[1]
            || CASE WHEN p_cantitate > 1 THEN '…' || v_serii[p_cantitate] ELSE '' END, v_uid);
  -- 7. lotul: finalizat, cu cheia intentiei (CAS pe starea si cantitatea citite sub lock — plasa, nu calea normala)
  UPDATE public.productie_loturi l SET status = 'finalizat', data_finalizare = v_azi, finalizare_cheie = p_cheie
   WHERE l.id = p_lot_id AND l.status = 'in_lucru' AND l.cantitate = v_lot.cantitate AND l.finalizare_cheie IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LOT_SCHIMBAT' USING ERRCODE = 'PT409', DETAIL = 'Lotul s-a schimbat in timpul finalizarii; nimic scris.';
  END IF;
  RETURN jsonb_build_object('ok', true, 'deja', false, 'lot_id', p_lot_id, 'cantitate', p_cantitate, 'serii', to_jsonb(v_serii),
                            'cost_total', v_cost, 'inventar_total', v_inv_total, 'inventar_buc', v_inv_buc, 'data_finalizare', v_azi);
END $fn$;
REVOKE ALL ON FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) TO authenticated, service_role;
COMMENT ON FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) IS
  '20270322a: finalizarea lotului de productie intr-o singura tranzactie (bucati in magazia mare + serii + miscare de stoc + starea lotului), cu cheie de intentie pentru reincercare sigura. SECURITY INVOKER.';

-- ─── 4. Loturile rămase incomplete (citire; reconcilierea = pas uman) ────────────────────────────────────────────────────────────
CREATE VIEW public.v_productie_loturi_incomplete WITH (security_invoker = on) AS
  SELECT l.id AS lot_id, l.produs_id, l.cod_lot, l.cantitate, l.status, l.data_finalizare,
         (l.finalizare_cheie IS NOT NULL) AS prin_rpc,
         s.nr_serii, s.nr_serii_fara_bucata, m.nr_miscari, m.cantitate_miscari,
         array_remove(ARRAY[
           CASE WHEN s.nr_serii <> l.cantitate THEN 'serii: ' || s.nr_serii::text || ' din ' || l.cantitate::text END,
           CASE WHEN s.nr_serii_fara_bucata > 0 THEN 'serii fara bucata in magazie: ' || s.nr_serii_fara_bucata::text END,
           CASE WHEN m.nr_miscari = 0 THEN 'fara miscare de stoc'
                WHEN m.cantitate_miscari <> l.cantitate THEN 'miscare de stoc: ' || m.cantitate_miscari::text || ' din ' || l.cantitate::text END
         ], NULL) AS lipsuri
    FROM public.productie_loturi l
    CROSS JOIN LATERAL (SELECT count(*) AS nr_serii, count(*) FILTER (WHERE s0.magazie_bucata_id IS NULL) AS nr_serii_fara_bucata
                          FROM public.productie_serii s0 WHERE s0.lot_id = l.id) s
    CROSS JOIN LATERAL (SELECT count(*) AS nr_miscari, coalesce(sum(m0.cantitate), 0) AS cantitate_miscari
                          FROM public.productie_stoc_miscari m0 WHERE m0.lot_id = l.id AND m0.tip = 'intrare_productie') m
   WHERE l.status = 'finalizat'
     AND (s.nr_serii <> l.cantitate OR s.nr_serii_fara_bucata > 0 OR m.nr_miscari = 0 OR m.cantitate_miscari <> l.cantitate);
REVOKE ALL ON public.v_productie_loturi_incomplete FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_productie_loturi_incomplete TO authenticated, service_role;
COMMENT ON VIEW public.v_productie_loturi_incomplete IS
  '20270322a: loturile finalizate cu serii / bucati / miscare de stoc incomplete (constatarea N1); coloana lipsuri spune ce lipseste. Citire; reconcilierea e pas uman.';

-- ─── 5. Postcondiții + ștampilele porților + POST ────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE v_p record; v_acl text;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270322a_magazie_productie_lot_finalizare:' || txid_current() THEN
    RAISE EXCEPTION '20270322a post: marcajul runnerului lipseste';
  END IF;
  SELECT p.prosecdef, p.provolatile, p.proconfig, p.prosrc, pg_get_userbyid(p.proowner) AS owner, p.prorettype::regtype::text AS ret,
         pg_get_function_identity_arguments(p.oid) AS args INTO v_p
    FROM pg_proc p WHERE p.oid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure;
  IF v_p.prosecdef OR v_p.provolatile <> 'v' OR v_p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR v_p.owner <> 'postgres'
     OR v_p.ret <> 'jsonb' OR v_p.args <> 'p_cheie uuid, p_lot_id bigint, p_cantitate integer, p_cost_total numeric' THEN
    RAISE EXCEPTION '20270322a post: atributele RPC-ului (INVOKER / volatile / proconfig / owner / tip)';
  END IF;
  -- inchiderea citirilor Izometrie (fn_izo_porti_lipsa r12 / r15): corpul fara SQL dinamic si fara schimbarea caii de cautare
  IF v_p.prosrc ~* '\mexecute\M' OR v_p.prosrc ~* '(set_config|search_path)' OR v_p.prosrc ~* 'fn_izo_' THEN
    RAISE EXCEPTION '20270322a post: corpul RPC-ului ar face poarta Izometrie rosie (SQL dinamic / cale / functii izo)';
  END IF;
  IF has_function_privilege('anon', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure AND a.grantee = 0) THEN
    RAISE EXCEPTION '20270322a post: drepturile RPC-ului (anon / PUBLIC nu, authenticated / service_role da)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_productie_loturi_incomplete'::regclass AND c.relkind = 'v'
                  AND c.reloptions @> ARRAY['security_invoker=on'] AND pg_get_userbyid(c.relowner) = 'postgres')
     OR has_table_privilege('anon', 'public.v_productie_loturi_incomplete', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_productie_loturi_incomplete', 'SELECT') THEN
    RAISE EXCEPTION '20270322a post: view-ul (security_invoker / proprietar / drepturi)';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
       WHERE a.attrelid = 'public.v_productie_loturi_incomplete'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'lot_id:bigint,produs_id:bigint,cod_lot:text,cantitate:numeric,status:text,data_finalizare:date,prin_rpc:boolean,'
                      'nr_serii:bigint,nr_serii_fara_bucata:bigint,nr_miscari:bigint,cantitate_miscari:numeric,lipsuri:text[]' THEN
    RAISE EXCEPTION '20270322a post: coloanele view-ului';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = 'public.productie_serii_serie_unic'::regclass AND i.indisunique AND i.indisvalid)
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = 'public.productie_loturi_finalizare_cheie_unic'::regclass AND i.indisunique AND i.indisvalid)
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie') IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION '20270322a post: indexurile / coloana finalizare_cheie';
  END IF;
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  RAISE NOTICE '20270322a: RPC fn_productie_lot_finalizeaza + v_productie_loturi_incomplete + finalizare_cheie + serii unice — gata';
END $post$;
