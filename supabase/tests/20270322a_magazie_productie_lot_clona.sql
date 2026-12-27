-- Proba pe CLONA pentru 20270322a (Magazie / Productie: finalizarea lotului intr-o singura tranzactie, RPC + cheie de intentie + view-ul
-- loturilor incomplete). O ruleaza sesiunea coordonatoare, DOAR pe clona, INAINTE de aplicarea prin runner (apoi runner-ul: apply -> revenire
-- -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270322a_magazie_productie_lot_clona.sql        (din radacina repo-ului; fisierele
--   migrarii si revenirii sunt LF prin .gitattributes; acest fisier e doar ASCII)
-- Tot ce face e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. Ce dovedeste, pe DATELE clonei:
--   1. preconditii: 20270322a neaplicata, tabelele exista, un profil cu care sa se faca proba RPC (id-ul nu se afiseaza); tipul de material 16
--      (produs finit productie): daca LIPSESTE pe clona, proba il pune singura, DOAR in aceasta tranzactie (anulata la final) - pe productie
--      migrarea REFUZA daca lipseste, asta nu se schimba;
--   2. fotografia "inainte" (catalog + date) + bilantul: loturi / finalizate / serii / dubluri de serie / loturi finalizate INCOMPLETE azi (N1,
--      doar id-urile) / indexul unic existent pe serie (pe clona si pe productie: productie_serii_serie_key) - de comparat cu lista auditului;
--   3. migrarea (cu marcajul runner-ului legat de txid): preflight + postconditii; dupa: view-ul arata EXACT loturile din bilant; indexul unic
--      pe serie: cel existent PASTRAT neschimbat si al migrarii absent (sau, fara unul inainte, productie_serii_serie_unic creat), marcajul de
--      pe coloana finalizare_cheie spune acelasi lucru; RPC-ul,
--      exercitat ca utilizator authenticated pe DATE DE PROBA create aici (produs + lot + componenta, sub SAVEPOINT, anulate dupa): finalizare
--      -> 2 bucati in magazia mare (tipul 16, gazpet, in afara registrului Izometrie) + 2 serii + 1 miscare + lotul finalizat cu cheia si costul;
--      aceeasi cheie = "deja", aceeasi cheie cu alt cost = PT409 CHEIE_ALT_CONTINUT, alta cheie = PT409 LOT_FINALIZAT, o componenta a lotului
--      finalizat nu se mai schimba (PT409 LOT_INCHIS); al doilea lot de proba (r6) cu componenta 13.584999999999999 (1,3 x 10,45 in float,
--      cum o salveaza ecranul): costul confirmat 13.58 (rotunjirea ecranului) = ok, 13.57 / 13.60 = PT409 COST_SCHIMBAT (un ban si peste);
--      portile Izometrie verzi dupa; apoi ROLLBACK TO SAVEPOINT (datele de proba dispar);
--   4. revenirea (cu marcajul ei): catalogul si datele = fotografia "inainte", octet cu octet;
--   5. re-aplicarea: acelasi catalog ca la 3 (determinism).
-- Iesirea: randuri "OK ..." si, la final, "PROBA_20270322a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
-- LIMITA: fotografiile sunt instructiuni separate la READ COMMITTED; o scriere concurenta in tabelele de Productie / magazie_bucati intre ele ar
--   da un refuz FALS al probei. De rulat pe o clona FARA alte sesiuni care scriu (scriptul avertizeaza daca vede altele active). Proba NU face
--   concurenta pe doua sesiuni: pentru asta, DUPA aplicarea migrarii pe clona, se ruleaza supabase/tests/20270322a_magazie_productie_lot_concurenta.sh
--   (doua sesiuni psql: garda componentelor FOR SHARE vs RPC FOR UPDATE, lacatul pe prefixul seriei; nimic comis).
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_temp;

-- 1. preconditii
DO $pre$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'PROBA: ruleaza ca postgres (ca runner-ul)'; END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_activity s WHERE s.datname = current_database() AND s.pid <> pg_backend_pid()
              AND s.backend_type = 'client backend' AND s.state IS DISTINCT FROM 'idle') THEN
    RAISE NOTICE 'ATENTIE: % alte sesiuni active pe baza - o scriere concurenta poate da un refuz FALS al probei; reia pe clona linistita',
      (SELECT count(*) FROM pg_stat_activity s WHERE s.datname = current_database() AND s.pid <> pg_backend_pid()
         AND s.backend_type = 'client backend' AND s.state IS DISTINCT FROM 'idle');
  END IF;
  IF to_regprocedure('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)') IS NOT NULL
     OR to_regclass('public.v_productie_loturi_incomplete') IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA: 20270322a e deja aplicata pe clona';
  END IF;
  IF to_regclass('public.productie_loturi') IS NULL OR to_regclass('public.productie_serii') IS NULL OR to_regclass('public.magazie_bucati') IS NULL THEN
    RAISE EXCEPTION 'PROBA: tabelele de Productie / magazie_bucati lipsesc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE is_owner) THEN RAISE EXCEPTION 'PROBA: niciun profil owner pentru proba RPC'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.magazie_tipuri_material WHERE id = 16) THEN
    -- clona poate sa nu aiba randul 16; il punem DOAR aici (tranzactia se anuleaza). Pe productie migrarea refuza daca lipseste.
    INSERT INTO public.magazie_tipuri_material (id, nume, categorie) VALUES (16, 'Produs finit productie (PROBA 322)', 'altele');
    RAISE NOTICE 'OK preconditii: 20270322a neaplicata, tabelele exista; tipul 16 LIPSEA pe clona: pus doar in aceasta tranzactie (anulata la final; pe productie migrarea refuza daca lipseste)';
  ELSE
    RAISE NOTICE 'OK preconditii: 20270322a neaplicata, tabelele si tipul 16 exista';
  END IF;
END $pre$;

-- 2. fotografiile (catalog / date) si bilantul de azi
CREATE FUNCTION pg_temp.poza_catalog() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(concat_ws('#',
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY c.relname, a.attnum)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v')
        AND (c.relname LIKE 'productie\_%' OR c.relname LIKE 'v\_productie\_%' OR c.relname = 'magazie_bucati') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-') || '/' || c.relrowsecurity, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'i')
        AND (c.relname LIKE 'productie\_%' OR c.relname LIKE 'v\_productie\_%' OR c.relname = 'magazie_bucati')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef || ':' || coalesce(p.proconfig::text, '-') || ':' || p.provolatile::text, ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_productie\_%' OR p.proname LIKE 'fn\_izo\_porti\_%')),
    (SELECT string_agg(pg_get_indexdef(i.indexrelid) || ':' || coalesce(obj_description(i.indexrelid, 'pg_class'), '-'), ',' ORDER BY i.indexrelid::regclass::text)
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'productie\_%' OR c.relname = 'magazie_bucati')),
    (SELECT string_agg(p.polname || ':' || p.polrelid::regclass::text || ':' || p.polpermissive || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polrelid::regclass::text, p.polname)
       FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'productie\_%' OR c.relname = 'magazie_bucati')),
    (SELECT string_agg(coalesce(col_description(a.attrelid, a.attnum), '-'), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(t.tgname || ':' || t.tgrelid::regclass::text || ':' || t.tgtype::text || ':' || t.tgenabled::text || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname)
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'productie\_%'),
    (SELECT string_agg(coalesce(obj_description(to_regprocedure('public.' || f || '()'), 'pg_proc'), '-'), ',' ORDER BY f)
       FROM unnest(ARRAY['fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii']) f)))
$f$;
-- (loturile fara coloanele finalizare_cheie / finalizare_cost, adaugate de migrare: datele existente trebuie sa ramana identice, coloanele noi NULL)
CREATE FUNCTION pg_temp.poza_date() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(concat_ws('#',
    (SELECT count(*) || ':' || coalesce(md5(string_agg((to_jsonb(l) - 'finalizare_cheie' - 'finalizare_cost')::text, ';' ORDER BY l.id)), '-') FROM public.productie_loturi l),
    (SELECT count(*) || ':' || coalesce(md5(string_agg(to_jsonb(s)::text, ';' ORDER BY s.id)), '-') FROM public.productie_serii s),
    (SELECT count(*) || ':' || coalesce(md5(string_agg(to_jsonb(m)::text, ';' ORDER BY m.id)), '-') FROM public.productie_stoc_miscari m),
    (SELECT count(*) || ':' || coalesce(md5(string_agg(to_jsonb(c)::text, ';' ORDER BY c.id)), '-') FROM public.productie_lot_componente c),
    (SELECT count(*) || ':' || coalesce(md5(string_agg(to_jsonb(b)::text, ';' ORDER BY b.id)), '-') FROM public.magazie_bucati b)))
$f$;
-- indexurile unice EXACT pe productie_serii(serie) (o coloana, nepartiale, fara expresie): nume + definitii, ca sa se vada dupa migrare ca au ramas
CREATE FUNCTION pg_temp.idx_serie() RETURNS text LANGUAGE sql AS $f$
  SELECT coalesce(string_agg(c.relname || '=' || pg_get_indexdef(i.indexrelid), ',' ORDER BY c.relname), 'niciunul')
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indnatts = 1 AND i.indpred IS NULL AND i.indexprs IS NULL
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped)
$f$;
CREATE TEMP TABLE proba_poza_0 ON COMMIT DROP AS SELECT pg_temp.poza_catalog() AS c, pg_temp.poza_date() AS d, pg_temp.idx_serie() AS idx;
-- loturile finalizate INCOMPLETE azi (aceeasi regula ca view-ul migrarii), doar id-urile
CREATE TEMP TABLE proba_incomplete_0 ON COMMIT DROP AS
  SELECT l.id FROM public.productie_loturi l
   WHERE l.status = 'finalizat'
     AND ((SELECT count(*) FROM public.productie_serii s WHERE s.lot_id = l.id) <> l.cantitate
          OR EXISTS (SELECT 1 FROM public.productie_serii s WHERE s.lot_id = l.id AND s.magazie_bucata_id IS NULL)
          OR coalesce((SELECT sum(m.cantitate) FROM public.productie_stoc_miscari m WHERE m.lot_id = l.id AND m.tip = 'intrare_productie'), 0) <> l.cantitate);
DO $bilant$
DECLARE v_lot int; v_fin int; v_ser int; v_dub int; v_inc int; v_ids text; v_tr text; v_idx text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE status = 'finalizat') INTO v_lot, v_fin FROM public.productie_loturi;
  SELECT count(*) INTO v_ser FROM public.productie_serii;
  SELECT count(*) INTO v_dub FROM (SELECT serie FROM public.productie_serii GROUP BY serie HAVING count(*) > 1) d;
  SELECT count(*), coalesce(string_agg(id::text, ',' ORDER BY id), '-') INTO v_inc, v_ids FROM proba_incomplete_0;
  -- TRUNCATE la rolurile de client pe componente (migrarea refuza daca exista): se vede INAINTE, ca sa se retraga intai
  SELECT coalesce(string_agg(r, ',' ORDER BY r), 'niciunul') INTO v_tr FROM unnest(ARRAY['anon', 'authenticated']) r WHERE has_table_privilege(r, 'public.productie_lot_componente', 'TRUNCATE');
  -- indexul unic existent pe serie (doar numele; pe clona si pe productie: productie_serii_serie_key) - migrarea il pastreaza
  SELECT coalesce(string_agg(split_part(x, '=', 1), ',' ORDER BY x), 'niciunul') INTO v_idx FROM unnest(string_to_array(nullif((SELECT idx FROM proba_poza_0), 'niciunul'), ',')) x;
  RAISE NOTICE 'OK inainte: % loturi (% finalizate); % serii; % dubluri de serie; % loturi finalizate incomplete (id: %); TRUNCATE client pe componente: %; index unic pe serie: %', v_lot, v_fin, v_ser, v_dub, v_inc, v_ids, v_tr, v_idx;
  IF v_dub > 0 THEN RAISE NOTICE 'ATENTIE: migrarea va REFUZA (serii dublate) - se lamuresc intai cu omul'; END IF;
END $bilant$;

-- 3. migrarea, ca runner-ul (marcajul legat de txid)
SELECT set_config('gazpet.livrare_migrare', '20270322a_magazie_productie_lot_finalizare:' || txid_current(), true);
\ir ../migrations/20270322a_magazie_productie_lot_finalizare.sql
SELECT set_config('gazpet.livrare_migrare', '', true);
CREATE TEMP TABLE proba_poza_1 ON COMMIT DROP AS SELECT pg_temp.poza_catalog() AS c;
DO $dupa$
DECLARE v_n int; v_m int; v_idx0 text; v_idx1 text; v_marcaj text; v_text text;
BEGIN
  IF pg_temp.poza_date() IS DISTINCT FROM (SELECT d FROM proba_poza_0) THEN RAISE EXCEPTION 'PROBA: migrarea a schimbat DATE (nu avea voie)'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'PROBA: portile Izometrie rosii dupa migrare: %', public.fn_izo_porti_lipsa(); END IF;
  SELECT count(*) INTO v_n FROM public.v_productie_loturi_incomplete v WHERE v.lot_id IN (SELECT id FROM proba_incomplete_0);
  SELECT count(*) INTO v_m FROM public.v_productie_loturi_incomplete;
  IF v_n <> (SELECT count(*) FROM proba_incomplete_0) OR v_m <> v_n THEN
    RAISE EXCEPTION 'PROBA: view-ul arata % loturi (% din bilant), bilantul avea %', v_m, v_n, (SELECT count(*) FROM proba_incomplete_0);
  END IF;
  -- indexul unic pe serie: cel existent PASTRAT neschimbat (nume + definitie) si al migrarii absent; fara unul inainte: al migrarii creat
  SELECT idx INTO v_idx0 FROM proba_poza_0;
  v_idx1 := pg_temp.idx_serie();
  v_marcaj := split_part(coalesce(col_description('public.productie_loturi'::regclass,
                (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie')), ''), ' | serie_unic=', 2);
  IF v_idx0 = 'niciunul' THEN
    IF v_idx1 <> 'productie_serii_serie_unic=CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)' OR v_marcaj <> 'creat:productie_serii_serie_unic' THEN
      RAISE EXCEPTION 'PROBA: fara index unic pe serie inainte, migrarea trebuia sa creeze productie_serii_serie_unic (acum: %; marcaj: %)', v_idx1, v_marcaj;
    END IF;
    v_text := 'creat productie_serii_serie_unic';
  ELSE
    IF v_idx1 <> v_idx0 OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_marcaj <> 'pastrat:' || split_part(v_idx0, '=', 1) THEN
      RAISE EXCEPTION 'PROBA: indexul unic existent pe serie trebuia pastrat neschimbat, fara al migrarii (inainte: %; acum: %; marcaj: %)', v_idx0, v_idx1, v_marcaj;
    END IF;
    v_text := 'pastrat ' || split_part(v_idx0, '=', 1) || ' (neschimbat, al migrarii absent)';
  END IF;
  RAISE NOTICE 'OK dupa migrare: view-ul = exact cele % loturi incomplete din bilant; portile verzi; nicio data schimbata; indexul pe serie: %', v_m, v_text;
END $dupa$;

-- 3b. RPC-ul pe DATE DE PROBA (produs + lot + componenta create aici), ca utilizator authenticated, sub SAVEPOINT
SAVEPOINT proba_rpc;
DO $rpc$
DECLARE v_uid uuid; v_prod bigint; v_lot bigint; v_lot_b bigint; r jsonb; r2 jsonb; v_n int; v_an text := extract(year FROM (now() AT TIME ZONE 'Europe/Bucharest'))::text;
        v_k1 uuid := '0000000a-0000-4000-8000-000000000322'; v_k2 uuid := '0000000a-0000-4000-8000-000000000323'; v_k3 uuid := '0000000a-0000-4000-8000-000000000324';
        v_cod text; v_serii text[];
BEGIN
  SELECT id INTO v_uid FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1;
  INSERT INTO public.productie_produse (tip, denumire, dimensiune, clasa, cod_serie) VALUES ('altul', 'PROBA 20270322a', 'p', NULL, 'PRB322') RETURNING id INTO v_prod;
  INSERT INTO public.productie_loturi (produs_id, cod_lot, cantitate, created_by) VALUES (v_prod, 'PROBA-322', 2, v_uid) RETURNING id INTO v_lot;
  INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (v_lot, 'prelucrare', 'proba', 100);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r := public.fn_productie_lot_finalizeaza(v_k1, v_lot, 2, 100);
  IF (r->>'ok') IS DISTINCT FROM 'true' OR (r->>'deja') IS DISTINCT FROM 'false' OR jsonb_array_length(r->'serii') <> 2
     OR r->'serii'->>0 <> 'GZP-PRB322-' || v_an || '-0001' OR r->'serii'->>1 <> 'GZP-PRB322-' || v_an || '-0002' THEN
    RAISE EXCEPTION 'PROBA RPC: raspunsul finalizarii: %', r;
  END IF;
  r2 := public.fn_productie_lot_finalizeaza(v_k1, v_lot, 2, 100);
  IF (r2->>'ok') IS DISTINCT FROM 'true' OR (r2->>'deja') IS DISTINCT FROM 'true' OR r2->'serii' <> r->'serii' THEN
    RAISE EXCEPTION 'PROBA RPC: reincercarea cu aceeasi cheie nu a intors "deja": %', r2;
  END IF;
  BEGIN
    r2 := public.fn_productie_lot_finalizeaza(v_k2, v_lot, 2, 100);
    RAISE EXCEPTION 'PROBA RPC: alta cheie pe lot finalizat a TRECUT: %', r2;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'LOT_FINALIZAT' THEN RAISE EXCEPTION 'PROBA RPC: alta cheie = PT409 dar mesajul e %', SQLERRM; END IF;
  END;
  BEGIN
    r2 := public.fn_productie_lot_finalizeaza(v_k1, v_lot, 2, 101);
    RAISE EXCEPTION 'PROBA RPC: aceeasi cheie cu alt cost a TRECUT: %', r2;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'CHEIE_ALT_CONTINUT' THEN RAISE EXCEPTION 'PROBA RPC: aceeasi cheie cu alt cost = PT409 dar mesajul e %', SQLERRM; END IF;
  END;
  BEGIN
    r2 := public.fn_productie_lot_finalizeaza(v_k1, v_lot, 2, 100.001);
    RAISE EXCEPTION 'PROBA RPC: costul cu 3 zecimale a TRECUT: %', r2;
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'COST_PRECIZIE' THEN RAISE EXCEPTION 'PROBA RPC: cost cu 3 zecimale = 22023 dar mesajul e %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.productie_lot_componente SET valoare_lei = 101 WHERE lot_id = v_lot;
    RAISE EXCEPTION 'PROBA RPC: componenta unui lot finalizat s-a schimbat (garda lipseste)';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'LOT_INCHIS' THEN RAISE EXCEPTION 'PROBA RPC: garda componentelor = PT409 dar mesajul e %', SQLERRM; END IF;
  END;
  -- r6 (P1-1): al doilea lot de proba (1 buc) cu componenta 1,3 x 10,45 asa cum o salveaza ecranul (float: 13.584999999999999); ecranul
  -- trimite suma rotunjita pe zecimale = 13.58 -> ok (diferenta sub un ban); 13.57 / 13.60 (un ban si mai mult) = PT409 COST_SCHIMBAT
  EXECUTE 'RESET ROLE';
  INSERT INTO public.productie_loturi (produs_id, cod_lot, cantitate, created_by) VALUES (v_prod, 'PROBA-322B', 1, v_uid) RETURNING id INTO v_lot_b;
  INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, cantitate, um, valoare_lei) VALUES (v_lot_b, 'materie_prima', 'proba 1,3 x 10,45', 1.3, 'kg', 13.584999999999999);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    r2 := public.fn_productie_lot_finalizeaza(v_k3, v_lot_b, 1, 13.57);
    RAISE EXCEPTION 'PROBA RPC: costul cu un ban mai mic decat suma a TRECUT: %', r2;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'COST_SCHIMBAT' THEN RAISE EXCEPTION 'PROBA RPC: cost cu un ban mai mic = PT409 dar mesajul e %', SQLERRM; END IF;
  END;
  BEGIN
    r2 := public.fn_productie_lot_finalizeaza(v_k3, v_lot_b, 1, 13.60);
    RAISE EXCEPTION 'PROBA RPC: costul cu peste un ban mai mare decat suma a TRECUT: %', r2;
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'COST_SCHIMBAT' THEN RAISE EXCEPTION 'PROBA RPC: cost cu peste un ban mai mare = PT409 dar mesajul e %', SQLERRM; END IF;
  END;
  r2 := public.fn_productie_lot_finalizeaza(v_k3, v_lot_b, 1, 13.58);
  IF (r2->>'ok') IS DISTINCT FROM 'true' OR (r2->>'deja') IS DISTINCT FROM 'false' OR jsonb_array_length(r2->'serii') <> 1
     OR r2->'serii'->>0 <> 'GZP-PRB322-' || v_an || '-0003' THEN
    RAISE EXCEPTION 'PROBA RPC: finalizarea cu suma rotunjita (13.58 pentru 13.584999999999999) a fost refuzata: %', r2;
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SELECT count(*) INTO v_n FROM public.magazie_bucati b WHERE b.serie LIKE 'GZP-PRB322-%' AND b.tip_material_id = 16 AND b.provenienta = 'gazpet'
    AND b.tip_cod IS NULL AND b.stare = 'sosit' AND b.locatie_tip = 'sediu' AND b.created_by = v_uid AND (b.atribute->>'lot_id')::bigint IN (v_lot, v_lot_b);
  IF v_n <> 3 THEN RAISE EXCEPTION 'PROBA RPC: % bucati de proba in magazia mare (asteptat 3)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.productie_serii s JOIN public.magazie_bucati b ON b.id = s.magazie_bucata_id WHERE s.lot_id IN (v_lot, v_lot_b) AND b.serie = s.serie;
  IF v_n <> 3 THEN RAISE EXCEPTION 'PROBA RPC: % serii legate de bucata (asteptat 3)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.productie_stoc_miscari m WHERE m.lot_id = v_lot AND m.tip = 'intrare_productie' AND m.cantitate = 2 AND m.created_by = v_uid;
  IF v_n <> 1 THEN RAISE EXCEPTION 'PROBA RPC: % miscari de stoc (asteptat 1)', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.productie_loturi l WHERE l.id = v_lot AND l.status = 'finalizat' AND l.finalizare_cheie = v_k1 AND l.finalizare_cost = 100
                  AND l.data_finalizare = (now() AT TIME ZONE 'Europe/Bucharest')::date) THEN
    RAISE EXCEPTION 'PROBA RPC: lotul de proba nu e finalizat cu cheia si costul confirmat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.productie_loturi l WHERE l.id = v_lot_b AND l.status = 'finalizat' AND l.finalizare_cheie = v_k3 AND l.finalizare_cost = 13.58) THEN
    RAISE EXCEPTION 'PROBA RPC: lotul B nu e finalizat cu cheia si costul confirmat 13.58';
  END IF;
  IF (SELECT sum(valoare_lei) FROM public.productie_lot_componente WHERE lot_id = v_lot) <> 100 THEN RAISE EXCEPTION 'PROBA RPC: componenta s-a schimbat dupa finalizare'; END IF;
  IF EXISTS (SELECT 1 FROM public.v_productie_loturi_incomplete v WHERE v.lot_id IN (v_lot, v_lot_b)) THEN RAISE EXCEPTION 'PROBA RPC: un lot finalizat prin RPC apare ca incomplet'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'PROBA RPC: portile Izometrie rosii dupa scrierile RPC: %', public.fn_izo_porti_lipsa(); END IF;
  RAISE NOTICE 'OK RPC (date de proba, anulate imediat): 2 bucati + 2 serii + 1 miscare + lot finalizat cu cheie + cost; aceeasi cheie = deja; alt continut = PT409 CHEIE_ALT_CONTINUT; alta cheie = PT409 LOT_FINALIZAT; cost cu 3 zecimale = 22023 COST_PRECIZIE; componenta pe lot finalizat = PT409 LOT_INCHIS; lot B (componenta 13.584999999999999): 13.58 = ok, 13.57 / 13.60 = PT409 COST_SCHIMBAT';
END $rpc$;
ROLLBACK TO SAVEPOINT proba_rpc;
DO $curat$ BEGIN
  IF pg_temp.poza_date() IS DISTINCT FROM (SELECT d FROM proba_poza_0) THEN RAISE EXCEPTION 'PROBA: datele de proba nu s-au anulat'; END IF;
  IF pg_temp.poza_catalog() IS DISTINCT FROM (SELECT c FROM proba_poza_1) THEN RAISE EXCEPTION 'PROBA: catalogul s-a schimbat dupa proba RPC'; END IF;
END $curat$;

-- 4. revenirea, ca runner-ul
SELECT set_config('gazpet.livrare_migrare', '20270322a_magazie_productie_lot_finalizare_ROLLBACK:' || txid_current(), true);
\ir ../revenire/20270322a_magazie_productie_lot_finalizare_ROLLBACK.sql
SELECT set_config('gazpet.livrare_migrare', '', true);
DO $rev$ BEGIN
  IF pg_temp.poza_catalog() IS DISTINCT FROM (SELECT c FROM proba_poza_0) THEN RAISE EXCEPTION 'PROBA: dupa revenire catalogul difera de cel de dinainte'; END IF;
  IF pg_temp.poza_date() IS DISTINCT FROM (SELECT d FROM proba_poza_0) THEN RAISE EXCEPTION 'PROBA: dupa revenire datele difera de cele de dinainte'; END IF;
  RAISE NOTICE 'OK revenire: catalog + date = fotografia de dinainte';
END $rev$;

-- 5. re-aplicarea: acelasi catalog ca la prima aplicare
SELECT set_config('gazpet.livrare_migrare', '20270322a_magazie_productie_lot_finalizare:' || txid_current(), true);
\ir ../migrations/20270322a_magazie_productie_lot_finalizare.sql
SELECT set_config('gazpet.livrare_migrare', '', true);
DO $fin$ BEGIN
  IF pg_temp.poza_catalog() IS DISTINCT FROM (SELECT c FROM proba_poza_1) THEN RAISE EXCEPTION 'PROBA: re-aplicarea da alt catalog decat prima aplicare'; END IF;
  IF pg_temp.poza_date() IS DISTINCT FROM (SELECT d FROM proba_poza_0) THEN RAISE EXCEPTION 'PROBA: re-aplicarea a schimbat date'; END IF;
  RAISE NOTICE 'OK re-aplicare: determinist';
  RAISE NOTICE 'PROBA_20270322a_GATA (totul se anuleaza acum: ROLLBACK)';
END $fin$;
ROLLBACK;
