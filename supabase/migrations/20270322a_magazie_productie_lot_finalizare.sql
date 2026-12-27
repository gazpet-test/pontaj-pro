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
--   (2) Reîncercarea sigură (L05 / L04): cheia intenției (uuid, aleasă de ecran înainte de prima trimitere și păstrată în browser împreună
--       cu cantitatea și costul confirmate) se scrie pe lot (coloana nouă productie_loturi.finalizare_cheie, unică) împreună cu costul
--       confirmat (finalizare_cost). Aceeași cheie + ACELAȘI conținut (cantitate, cost) pe un lot deja finalizat = răspunsul deja scris
--       ({ok, deja:true, serii}), nimic în plus; aceeași cheie cu alt conținut = refuz PT409 CHEIE_ALT_CONTINUT (cheia e legată de ce s-a
--       confirmat, nu doar de lot); altă cheie pe un lot finalizat = refuz PT409 LOT_FINALIZAT. Ecranul nu mai scrie direct.
--   (5) Costul rămâne cel verificat până la commit (r2, Jakarinos P1): trigger BEFORE INSERT / UPDATE / DELETE pe productie_lot_componente
--       (fn_productie_lot_componente_garda, SECURITY INVOKER) care ia rândul lotului FOR SHARE și refuză PT409 LOT_INCHIS dacă lotul e
--       finalizat. Protocolul comun al tuturor căilor (ecran, PostgREST direct, RPC): orice schimbare a componentelor în curs ține FOR SHARE
--       pe lot → RPC-ul (FOR UPDATE) așteaptă commit-ul ei și citește suma de după; orice schimbare pornită după ce RPC-ul a luat lotul
--       așteaptă commit-ul RPC-ului și e refuzată (lotul e finalizat). Reparentarea unei componente verifică ambele loturi. Ștergerea unui lot
--       (cascadă pe componente) rămâne liberă: părintele nu mai există în tranzacție → nimic de păzit.
--   (6) Seria: numărul de ordine se completează cu zerouri DOAR până la 4 cifre (lpad pe greatest(4, length)); peste 9999 seria se lungește
--       (…-10000), nu se taie (r2, Jakarinos P1: lpad(…, 4) ar fi dat 1000 pentru 10000).
--   (7) Conținutul normalizat la intrare (r3, Jakarinos P2): p_cost_total trebuie să fie ≥ 0, cu cel mult 2 zecimale (lei și bani), altfel
--       refuz 22023 COST_PRECIZIE; „aceeași cheie, același conținut” se compară EXACT (cantitate și cost normalizat), fără toleranță.
--       Între costul confirmat și suma componentelor salvate (r6, auditul de noapte P1-1): refuz COST_SCHIMBAT DOAR la o diferență de cel
--       puțin un ban (abs(...) >= 0.01). Ecranul trimite suma rotunjită la bani PE CIFRELE ZECIMALE (src/productieLot.js, rotunjesteLei:
--       aceeași regulă ca afișarea), deci diferența față de suma exactă e ≤ 0,005 și trece; o schimbare reală a componentelor (≥ 1 ban) nu.
--       Vechea toleranță (> 0.005) refuza loturi corecte: 1,3 × 10,45 = 13,585 ca numeric, iar ecranul trimitea 13,59 — diferență 0,005000…01.
--   (8) Ordinea lock-urilor în gardă (r3, Jakarinos P2): loturile atinse de o reparentare se blochează în ordinea CRESCĂTOARE a id-ului.
--       Regula pentru orice tranzacție compusă care atinge mai multe loturi (nu există azi una în ERP: ecranul scrie o instrucțiune pe
--       cerere, RPC-ul atinge un singur lot): rândurile de loturi se iau în ordinea crescătoare a id-ului; o tranzacție străină care le ia
--       invers ajunge la detectorul de deadlock al Postgres (40P01 pe una din ele, nimic scris), nu la o stare greșită — proba C4 din
--       scriptul de concurență arată exact asta.
--   (9) TRUNCATE ocolește triggerele de rând și RLS-ul: preflight-ul REFUZĂ dacă anon sau authenticated au TRUNCATE pe
--       productie_lot_componente (retras pe toată schema de 20260930i; se verifică efectiv pe baza țintă, nu se presupune).
--   (3) Seriile unice în bază: index unic pe productie_serii(serie). Dacă există deja dubluri, migrarea REFUZĂ (le numește) și nu schimbă
--       nimic: dublurile se lămuresc întâi cu omul (nu se șterg aici).
--  (10) Indexul unic EXISTENT pe serie (r5, auditul clonei + producției 26.12.2026: constrângerea productie_serii_serie_key UNIQUE (serie) e deja
--       acolo): dacă baza are deja un index unic EXACT pe (serie) — o singură coloană, fără expresie, nepartial, valid și gata, btree cu clasa
--       de operatori implicită (text_ops) și colaționarea coloanei, nedeferabil — migrarea îl PĂSTREAZĂ: nu îl redenumește, nu îl dublează
--       cu al ei, nu îl comentează; creează productie_serii_serie_unic DOAR dacă nu există niciunul. Un index unic pe serie de ALT fel
--       (parțial, invalid, altă clasă de operatori, deferabil) sau mai multe = refuz, se revizuiește întâi. Decizia se scrie la aplicare în
--       comentariul coloanei finalizare_cheie („| serie_unic=creat:productie_serii_serie_unic” sau „| serie_unic=pastrat:<nume>”), iar
--       revenirea o citește de acolo: scoate indexul migrării doar dacă ea l-a creat, și verifică la final că indexul păstrat e tot acolo,
--       neschimbat. Pe producție și pe clonă calea e „pastrat:productie_serii_serie_key”.
--   (4) Citirea loturilor rămase incomplete: public.v_productie_loturi_incomplete (security_invoker) — loturile „finalizat” cu alt număr
--       de serii decât cantitatea, cu serii fără bucată în magazie sau fără mișcare „intrare_productie” pe cantitate; coloana lipsuri
--       spune ce lipsește. Ecranul le arată într-o casetă; reconcilierea lor rămâne pas uman (date reale, pct. 3), nu o face migrarea.
-- Ce NU face: nu atinge rândurile existente (nicio scriere de date), nu schimbă politicile / triggerele / constrângerile de pe magazie_bucati
--   (amprenta porților Izometrie rămâne identică — ștampilele recalculate ies la fel), nu schimbă v_productie_stoc.
-- Perimetrul Izometrie: funcția nouă NUMEȘTE magazie_bucati, deci intră în închiderea citirilor din fn_izo_porti_lipsa (20261102a, r12):
--   e SECURITY INVOKER, fără SQL dinamic și fără schimbarea căii de căutare în corp (altfel poarta ar deveni roșie) — verificat în POST.
--   Ritualul porților (docs/izometrie/PORTI_REGULA.md): PRE verde → schimbarea → ștampilele calculate → POST verde; la fel în revenire.
-- Preflight: obiectele și coloanele citite / scrise au forma așteptată (nume + tip), tipul de material 16 („Produs finit producție”, cel din
--   ecran) există, RLS activ pe tabelele atinse, obiectele noi lipsesc (inclusiv: niciun trigger pe productie_lot_componente), fără dubluri de
--   serie, indexul unic existent pe serie clasificat (pct. 10); lock-urile în ordinea productie_loturi (ACCESS EXCLUSIVE — ADD COLUMN) →
--   productie_serii (SHARE — indexul) → productie_lot_componente (SHARE ROW EXCLUSIVE — triggerul), ÎNAINTEA verificărilor pe date (L06; la fel
--   în revenire). Decizia pe index trece din preflight în pasul 2 și în POST printr-un parametru local tranzacției
--   (gazpet.m20270322a_serie_pastrat = md5-ul definiției + numele indexului păstrat, sau gol).
-- Lock-urile din RPC (L06): rândul lotului FOR UPDATE → produsul FOR SHARE → lacătul consultativ pe prefix → scrieri. Triggerul componentelor:
--   rândul componentei (implicit) → lotul FOR SHARE; RPC-ul nu blochează rânduri de componente → fără ciclu. Niciun alt modul.
-- Revenire: supabase/revenire/20270322a_magazie_productie_lot_finalizare_ROLLBACK.sql (scoate view-ul, funcția, triggerul + funcția lui,
--   indexurile puse aici — pe serie DOAR dacă migrarea l-a creat, după marcaj; indexul păstrat NU se șterge — și coloanele finalizare_cheie /
--   finalizare_cost — cheile de intenție și costurile confirmate se pierd din tabel, dar
--   revenirea le scrie pe fiecare într-un NOTICE (dovada rămâne în jurnalul runnerului, pentru reconcilierea încercărilor încă ambigue); bucățile /
--   seriile / mișcările scrise prin RPC rămân, sunt date operaționale corecte).
-- Proba cu două sesiuni (ce nu se poate în PGlite): supabase/tests/20270322a_magazie_productie_lot_concurenta.sh, pe clonă.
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

-- coordonare DDL (L06): lock-urile ÎNAINTEA verificărilor pe date, în ordinea loturi → serii → componente (la fel în revenire)
LOCK TABLE public.productie_loturi IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.productie_serii IN SHARE MODE;
LOCK TABLE public.productie_lot_componente IN SHARE ROW EXCLUSIVE MODE;

-- ─── 1. Preflight: formele coloanelor, tipul de material, RLS, obiectele noi lipsesc, fără dubluri de serie, PRE porți ──────────────
DO $pre$
DECLARE v_dubluri text; v_nr int; v_col text; v_nume text; v_idx record; v_alte text;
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
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname IN ('finalizare_cheie', 'finalizare_cost') AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_productie_lot_finalizeaza', 'fn_productie_lot_componente_garda'))
     OR to_regclass('public.v_productie_loturi_incomplete') IS NOT NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NOT NULL
     OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL THEN
    RAISE EXCEPTION '20270322a: obiectele exista deja (aplicata?)';
  END IF;
  -- componentele n-au azi niciun trigger (auditul 26.12.2026); unul strain ar schimba protocolul de lock → se revizuieste inainte
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION '20270322a: productie_lot_componente are deja triggere (%) — se revizuieste inainte',
      (SELECT string_agg(t.tgname, ', ' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal);
  END IF;
  -- TRUNCATE ocoleste triggerele de rand (garda) si RLS-ul: rolurile de client nu trebuie sa il aiba (20260930i l-a retras; verificam efectiv)
  IF has_table_privilege('anon', 'public.productie_lot_componente', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.productie_lot_componente', 'TRUNCATE') THEN
    RAISE EXCEPTION '20270322a: anon / authenticated au TRUNCATE pe productie_lot_componente (ar ocoli garda componentelor) — se retrage intai; nimic schimbat';
  END IF;
  -- seriile: fara dubluri (indexul unic ar pica; dublurile se lamuresc cu omul, nu se sterg aici)
  SELECT count(*), string_agg(d.serie || ' x' || d.n, ', ' ORDER BY d.serie) INTO v_nr, v_dubluri
    FROM (SELECT s.serie, count(*) AS n FROM public.productie_serii s GROUP BY s.serie HAVING count(*) > 1) d;
  IF v_nr > 0 THEN
    RAISE EXCEPTION '20270322a: % serii dublate in productie_serii (%): nimic schimbat — se lamuresc intai cu omul', v_nr, v_dubluri;
  END IF;
  -- indexul unic existent pe serie (pct. 10): EXACT pe (serie) — o coloana, fara expresie, nepartial, valid si gata, btree cu clasa implicita
  -- (text_ops) si colationarea coloanei, nedeferabil → se PASTREAZA (nu se creeaza al nostru); de alt fel / mai multe → refuz, se revizuieste
  SELECT count(*) AS nr, min(c.relname) AS nume, min(md5(pg_get_indexdef(i.indexrelid))) AS m INTO v_idx
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indimmediate
     AND i.indnatts = 1 AND i.indnkeyatts = 1
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped)
     AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive
     AND am.amname = 'btree'
     AND i.indclass[0] = (SELECT oc.oid FROM pg_opclass oc WHERE oc.opcname = 'text_ops' AND oc.opcmethod = am.oid)
     AND i.indcollation[0] = (SELECT a.attcollation FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped);
  SELECT string_agg(c.relname || ' [' || pg_get_indexdef(i.indexrelid) || ']', ', ' ORDER BY c.relname) INTO v_alte
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indnatts = 1
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped)
     AND (v_idx.nr <> 1 OR c.relname <> v_idx.nume);
  IF v_alte IS NOT NULL OR v_idx.nr > 1 THEN
    RAISE EXCEPTION '20270322a: productie_serii(serie) are indexuri unice de alt fel sau mai multe (%) — se revizuieste inainte; nimic schimbat',
      coalesce(v_alte, v_idx.nr::text || ' exact pe serie');
  END IF;
  PERFORM set_config('gazpet.m20270322a_serie_pastrat', CASE WHEN v_idx.nr = 1 THEN v_idx.m || ' ' || v_idx.nume ELSE '' END, true);
  IF v_idx.nr = 1 THEN
    RAISE NOTICE '20270322a: productie_serii(serie) are deja indexul unic "%" exact pe (serie), nepartial si valid: se PASTREAZA, productie_serii_serie_unic nu se creeaza', v_idx.nume;
  ELSE
    RAISE NOTICE '20270322a: productie_serii(serie) nu are index unic: se creeaza productie_serii_serie_unic';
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
ALTER TABLE public.productie_loturi ADD COLUMN finalizare_cost numeric;
COMMENT ON COLUMN public.productie_loturi.finalizare_cost IS
  '20270322a: costul total confirmat de om la finalizarea prin RPC (continutul legat de finalizare_cheie, L04): aceeasi cheie cu alt cost / alta cantitate = refuz CHEIE_ALT_CONTINUT.';
CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi (finalizare_cheie) WHERE finalizare_cheie IS NOT NULL;
-- seriile unice (pct. 10): indexul migrarii DOAR daca preflight-ul n-a gasit unul exact pe (serie); decizia ramane in comentariul coloanei
-- finalizare_cheie (marcajul „| serie_unic=creat:… / pastrat:…”), de unde o citeste revenirea. Indexul pastrat nu se atinge (nici comentariu).
DO $serie$
DECLARE v_pastrat text := nullif(current_setting('gazpet.m20270322a_serie_pastrat', true), '');
        v_text text := '20270322a: cheia intentiei cu care lotul a fost finalizat prin fn_productie_lot_finalizeaza (reincercarea cu aceeasi cheie = raspunsul deja scris). NULL = finalizat pe calea veche / in lucru.';
BEGIN
  IF v_pastrat IS NULL THEN
    CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);
    COMMENT ON INDEX public.productie_serii_serie_unic IS '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)';
    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=creat:productie_serii_serie_unic');
  ELSE
    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));
  END IF;
END $serie$;

-- ─── 3. RPC-ul: finalizarea într-o singură tranzacție ─────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER (RLS-ul omului, ca scrierile directe de azi). Corpul nu are SQL dinamic și nu schimbă calea de căutare: intră în
-- închiderea citirilor magazie_bucati (fn_izo_porti_lipsa) ca funcție INVOKER curată — verificat în POST.
-- Refuzuri (nimic scris): 42501 NEAUTENTIFICAT · 22023 PARAMETRI · PT404 LOT_INEXISTENT / PRODUS_INEXISTENT · PT409 LOT_FINALIZAT (alta
-- cheie) / CHEIE_ALT_CONTINUT (aceeasi cheie, alt continut) / LOT_STARE (anulat) / CANTITATE_INVALIDA / CANTITATE_SCHIMBATA / COST_SCHIMBAT /
-- COD_SERIE_LIPSA / CHEIE_FOLOSITA / LOT_SCHIMBAT.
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
  -- continutul normalizat la intrare (L04, r3): costul in lei si bani (cel mult 2 zecimale), nenegativ; asa „acelasi continut” se compara exact
  IF p_cost_total < 0 OR p_cost_total > 1000000000 OR p_cost_total <> round(p_cost_total, 2) THEN
    RAISE EXCEPTION 'COST_PRECIZIE' USING ERRCODE = '22023',
      DETAIL = format('Costul confirmat (%s) trebuie sa fie intre 0 si 1.000.000.000 lei, cu cel mult 2 zecimale.', p_cost_total);
  END IF;
  -- 1. lotul, blocat (RLS-ul apelantului: un lot nevazut = inexistent)
  SELECT l.id, l.produs_id, l.cod_lot, l.cantitate, l.status, l.finalizare_cheie, l.finalizare_cost INTO v_lot
    FROM public.productie_loturi l WHERE l.id = p_lot_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LOT_INEXISTENT' USING ERRCODE = 'PT404', DETAIL = format('Lotul %s nu exista sau nu il poti vedea.', p_lot_id);
  END IF;
  IF v_lot.status = 'finalizat' THEN
    IF v_lot.finalizare_cheie IS NOT DISTINCT FROM p_cheie THEN
      -- aceeasi intentie: raspunsul deja scris DOAR daca si continutul e acelasi (L04: cheia e legata de ce s-a confirmat), comparat EXACT
      -- (costul e normalizat la 2 zecimale la intrare; 10 si 10.00 sunt egale ca numeric, 10 si 10.01 nu)
      IF p_cantitate::numeric <> v_lot.cantitate OR v_lot.finalizare_cost IS DISTINCT FROM p_cost_total THEN
        RAISE EXCEPTION 'CHEIE_ALT_CONTINUT' USING ERRCODE = 'PT409',
          DETAIL = format('Aceeasi cheie de intentie, dar alt continut: finalizat cu %s buc / %s lei, acum %s buc / %s lei. Nimic scris.',
                          v_lot.cantitate, v_lot.finalizare_cost, p_cantitate, p_cost_total);
      END IF;
      SELECT coalesce(array_agg(s.serie ORDER BY s.serie), '{}'::text[]) INTO v_serii FROM public.productie_serii s WHERE s.lot_id = p_lot_id;
      RETURN jsonb_build_object('ok', true, 'deja', true, 'lot_id', p_lot_id, 'cantitate', v_lot.cantitate, 'cost_total', v_lot.finalizare_cost, 'serii', to_jsonb(v_serii));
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
  -- 2. costul SALVAT (suma componentelor) = cel confirmat pe ecran. Suma e stabila pana la commit: orice scriere in componente trece prin
  --    fn_productie_lot_componente_garda, care tine lotul FOR SHARE (cele in curs au fost asteptate de FOR UPDATE de mai sus; cele de dupa
  --    asteapta commit-ul nostru si gasesc lotul finalizat → LOT_INCHIS)
  SELECT coalesce(sum(c.valoare_lei), 0) INTO v_cost FROM public.productie_lot_componente c WHERE c.lot_id = p_lot_id;
  -- r6: costul confirmat e suma rotunjita la bani de ecran (pe zecimale): sub un ban = aceeasi suma; de la un ban in sus = schimbata
  IF abs(v_cost - p_cost_total) >= 0.01 THEN
    RAISE EXCEPTION 'COST_SCHIMBAT' USING ERRCODE = 'PT409',
      DETAIL = format('Costul confirmat (%s lei) difera cu cel putin un ban de suma componentelor salvate (%s lei). Reincarca si confirma din nou.', p_cost_total, v_cost);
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
    v_serie := v_prefix || lpad(v_nr::text, greatest(4, length(v_nr::text)), '0');   -- 0001..9999, apoi 10000 (nu se taie)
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
  UPDATE public.productie_loturi l SET status = 'finalizat', data_finalizare = v_azi, finalizare_cheie = p_cheie, finalizare_cost = p_cost_total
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

-- ─── 3b. Componentele de cost: protocolul comun de lock + lotul finalizat e închis (r2) ──────────────────────────────────────────
-- BEFORE pe fiecare rând (INSERT / UPDATE / DELETE), SECURITY INVOKER (rulează ca apelantul, sub RLS-ul lui; un trigger DEFINER ar vedea
-- loturi pe care omul nu le vede). Ia rândul lotului FOR SHARE: conflictă cu FOR UPDATE din RPC → o schimbare în curs e așteptată de RPC,
-- iar una pornită după RPC așteaptă commit-ul lui și e refuzată (lotul e finalizat). Fără alte lock-uri (L06: componenta → lot; RPC-ul nu
-- blochează componente → fără ciclu). La reparentare, cele două loturi se iau în ordinea crescătoare a id-ului (regula comună pentru orice
-- tranzacție care atinge mai multe loturi; antetul, pct. 8). Nu numește magazie_bucati (în afara perimetrului Izometrie).
CREATE FUNCTION public.fn_productie_lot_componente_garda() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $tg$
DECLARE v_ids bigint[] := '{}'::bigint[]; v_lot_id bigint; v_status text;
BEGIN
  -- loturile atinse: cel al randului nou si, la reparentare / stergere, cel vechi; blocate in ordinea crescatoare a id-ului (L06)
  IF TG_OP <> 'DELETE' THEN v_ids := array_append(v_ids, NEW.lot_id); END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.lot_id IS DISTINCT FROM NEW.lot_id) THEN v_ids := array_append(v_ids, OLD.lot_id); END IF;
  SELECT coalesce(array_agg(x ORDER BY x), '{}'::bigint[]) INTO v_ids FROM unnest(v_ids) x WHERE x IS NOT NULL;
  FOREACH v_lot_id IN ARRAY v_ids LOOP
    SELECT l.status INTO v_status FROM public.productie_loturi l WHERE l.id = v_lot_id FOR SHARE;
    IF NOT FOUND THEN
      -- la DELETE parintele e deja sters in aceasta tranzactie (cascada FK): nimic de pazit; la INSERT / UPDATE FK-ul ar refuza oricum
      CONTINUE WHEN TG_OP = 'DELETE';
      RAISE EXCEPTION 'LOT_INEXISTENT' USING ERRCODE = 'PT404', DETAIL = format('Lotul %s nu exista sau nu il poti vedea.', v_lot_id);
    END IF;
    IF v_status = 'finalizat' THEN
      RAISE EXCEPTION 'LOT_INCHIS' USING ERRCODE = 'PT409',
        DETAIL = format('Lotul %s e finalizat: componentele lui de cost nu se mai schimba (costul a intrat in valoarea de inventar).', v_lot_id);
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $tg$;
REVOKE ALL ON FUNCTION public.fn_productie_lot_componente_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_productie_lot_componente_garda() IS
  '20270322a: garda componentelor de cost — lotul FOR SHARE (protocolul comun cu fn_productie_lot_finalizeaza) si refuz LOT_INCHIS pe lot finalizat. SECURITY INVOKER, doar trigger.';
CREATE TRIGGER trg_productie_lot_componente_garda BEFORE INSERT OR UPDATE OR DELETE ON public.productie_lot_componente
  FOR EACH ROW EXECUTE FUNCTION public.fn_productie_lot_componente_garda();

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
DECLARE v_p record; v_t record; v_idx record; v_pastrat text; v_marcaj text;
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
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = 'public.productie_loturi_finalizare_cheie_unic'::regclass AND i.indisunique AND i.indisvalid)
     OR pg_get_indexdef('public.productie_loturi_finalizare_cheie_unic'::regclass) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi USING btree (finalizare_cheie) WHERE (finalizare_cheie IS NOT NULL)'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie') IS DISTINCT FROM 'uuid'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cost') IS DISTINCT FROM 'numeric' THEN
    RAISE EXCEPTION '20270322a post: indexul / coloanele finalizare_cheie, finalizare_cost';
  END IF;
  -- seriile unice (pct. 10): EXACT un index unic, valid, nepartial, exact pe (serie); al migrarii doar daca preflight-ul n-a gasit unul, altfel cel
  -- gasit, neschimbat (acelasi nume, aceeasi definitie ca la preflight) si al nostru lipsa; marcajul de pe coloana spune acelasi lucru
  SELECT count(*) AS nr, min(c.relname) AS nume, min(md5(pg_get_indexdef(i.indexrelid))) AS m INTO v_idx
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indimmediate
     AND i.indnatts = 1 AND i.indnkeyatts = 1
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped)
     AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive
     AND am.amname = 'btree'
     AND i.indclass[0] = (SELECT oc.oid FROM pg_opclass oc WHERE oc.opcname = 'text_ops' AND oc.opcmethod = am.oid)
     AND i.indcollation[0] = (SELECT a.attcollation FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped);
  v_pastrat := nullif(current_setting('gazpet.m20270322a_serie_pastrat', true), '');
  v_marcaj := split_part(coalesce(col_description('public.productie_loturi'::regclass,
                (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie')), ''), ' | serie_unic=', 2);
  IF v_idx.nr <> 1 THEN
    RAISE EXCEPTION '20270322a post: % indexuri unice exact pe productie_serii(serie) (asteptat exact 1)', v_idx.nr;
  END IF;
  IF v_pastrat IS NULL THEN
    IF v_idx.nume <> 'productie_serii_serie_unic'
       OR pg_get_indexdef('public.productie_serii_serie_unic'::regclass) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)'
       OR obj_description('public.productie_serii_serie_unic'::regclass, 'pg_class') IS DISTINCT FROM '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'
       OR v_marcaj IS DISTINCT FROM 'creat:productie_serii_serie_unic' THEN
      RAISE EXCEPTION '20270322a post: indexul productie_serii_serie_unic (definitie / comentariu) sau marcajul coloanei (%)', v_marcaj;
    END IF;
  ELSE
    IF to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_idx.nume IS DISTINCT FROM substr(v_pastrat, 34) OR v_idx.m IS DISTINCT FROM left(v_pastrat, 32)
       OR v_marcaj IS DISTINCT FROM 'pastrat:' || v_idx.nume THEN
      RAISE EXCEPTION '20270322a post: indexul unic pastrat pe serie nu e cel de la preflight, neschimbat (% / %), sau marcajul coloanei (%)', v_idx.nume, substr(v_pastrat, 34), v_marcaj;
    END IF;
  END IF;
  -- triggerul componentelor: exact unul, BEFORE ROW INSERT / UPDATE / DELETE (tgtype 31), fara WHEN / argumente, activ, pe functia INVOKER
  SELECT t.tgtype, t.tgenabled, t.tgnargs, (t.tgqual IS NULL) AS fara_when, p.prosecdef, p.proconfig, p.prosrc,
         pg_get_userbyid(p.proowner) AS owner, p.prorettype::regtype::text AS ret INTO v_t
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal AND t.tgname = 'trg_productie_lot_componente_garda'
     AND p.oid = 'public.fn_productie_lot_componente_garda()'::regprocedure;
  IF NOT FOUND OR v_t.tgtype <> 31 OR v_t.tgenabled <> 'O' OR v_t.tgnargs <> 0 OR NOT v_t.fara_when OR v_t.prosecdef
     OR v_t.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR v_t.owner <> 'postgres' OR v_t.ret <> 'trigger'
     OR v_t.prosrc !~ 'FOR SHARE' OR v_t.prosrc !~ 'array_agg\(x ORDER BY x\)' OR v_t.prosrc ~* 'magazie_bucati'
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal) <> 1
     OR has_function_privilege('authenticated', 'public.fn_productie_lot_componente_garda()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270322a post: triggerul componentelor (forma / functia / drepturile)';
  END IF;
  -- amprenta definitiei view-ului, scrisa in comentariul lui la aplicare (revenirea o compara cu definitia curenta pe acelasi server)
  EXECUTE format('COMMENT ON VIEW public.v_productie_loturi_incomplete IS %L',
    obj_description('public.v_productie_loturi_incomplete'::regclass, 'pg_class') || ' | def=' || md5(pg_get_viewdef('public.v_productie_loturi_incomplete'::regclass)));
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  RAISE NOTICE '20270322a: RPC fn_productie_lot_finalizeaza + garda componentelor + v_productie_loturi_incomplete + finalizare_cheie / finalizare_cost + serii unice (%) — gata',
    CASE WHEN v_pastrat IS NULL THEN 'index creat: productie_serii_serie_unic' ELSE 'index existent pastrat: ' || v_idx.nume END;
END $post$;
