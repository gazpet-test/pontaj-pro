-- Version 20270302300000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270302d — FleetLink: fn_fleetlink_rulare_inchide fără „set_config” și fără cuvântul „cast” (poarta Izometrie roșie din 19.12.2026).
--   Poarta „o funcție DEFINER din afara registrului poate citi registrul — tranzitiv (citire nerevizuită)” (fn_izo_porti_lipsa, 20270229b) a
--   devenit roșie pe producție după 20270302a: un corp cu set_config / search_path = „mutator de cale” (calea fixată nu mai contează), deci
--   numele funcțiilor de platformă se caută NECALIFICAT în corp; comentariul funcției conținea „cast”, iar realtime."cast" e în închiderea
--   citirilor → funcția DEFINER părea că citește registrul. Corecția (fără schimbare de comportament):
--     * PERFORM set_config('lock_timeout', '5s', true) → SET LOCAL lock_timeout = '5s' (aceeași limită, aceeași durată: până la finalul
--       tranzacției; calea funcției, fixată prin SET search_path, neatinsă);
--     * comentariul „un cast poate rula” → „o conversie de tip poate rula”.
--   Restul corpului IDENTIC cu 20270302a (md5 corp vechi aa209635…, nou de6b6cb3…); proprietarul, SECURITY DEFINER, calea și drepturile
--   neschimbate (verificate). Postcondiție: poarta Izometrie verde (fn_izo_porti_lipsa() = {{}}). Simulat read-only pe producție (corpul nou
--   înlocuit în memorie în corpul porții): {{}}.
-- Revenire: supabase/revenire/20270302d_logistica_fleetlink_poarta_izo_ROLLBACK.sql (corpul 20270302a; poarta redevine roșie).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302d_logistica_fleetlink_poarta_izo:' || txid_current() THEN
    RAISE EXCEPTION '20270302d: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270302d: armare persistenta refuzata';
  END IF;
END $garda$;

-- r1 (Jakarinos): starea se verifică ÎNAINTEA lock-ului (un ALTER OWNER pus întâi ar ascunde un proprietar schimbat), apoi lock-ul pe
-- obiect (ALTER … OWNER TO proprietarul actual = postgres, deja verificat → nu schimbă nimic) și reverificarea: același rând din pg_proc
-- (xmin neschimbat — nicio scriere concurentă între verificare și lock, iar ALTER-ul nostru n-a modificat nimic) și aceleași atribute.
-- r2 (Jakarinos): și amprenta TUTUROR atributelor pe care CREATE OR REPLACE le poate rescrie (limbaj, volatilitate, STRICT, PARALLEL, cost,
-- rânduri, leakproof, tip, retset, rezultat, argumente / nume / moduri / implicite, support) = 439327cd… (citită pe producție), înainte și după.
DO $pre$ DECLARE v_xmin xid; v_xmin2 xid;
BEGIN
  SELECT p.xmin INTO v_xmin FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_fleetlink_rulare_inchide(bigint,jsonb)')
     AND md5(p.prosrc) = 'aa20963502cb6b8cc590d435d7d35d63' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres,service_role=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '439327cd855c8e1817580d53d5415721';
  IF v_xmin IS NULL THEN
    RAISE EXCEPTION '20270302d: fn_fleetlink_rulare_inchide nu e cea asteptata (md5 % / proprietar % ) — nimic schimbat',
      (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_fleetlink_rulare_inchide(bigint,jsonb)')),
      (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = to_regprocedure('public.fn_fleetlink_rulare_inchide(bigint,jsonb)'));
  END IF;
  ALTER FUNCTION public.fn_fleetlink_rulare_inchide(bigint, jsonb) OWNER TO postgres;
  SELECT p.xmin INTO v_xmin2 FROM pg_proc p WHERE p.oid = 'public.fn_fleetlink_rulare_inchide(bigint,jsonb)'::regprocedure
     AND md5(p.prosrc) = 'aa20963502cb6b8cc590d435d7d35d63' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres,service_role=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '439327cd855c8e1817580d53d5415721';
  IF v_xmin2 IS DISTINCT FROM v_xmin THEN
    RAISE EXCEPTION '20270302d: fn_fleetlink_rulare_inchide s-a schimbat intre verificare si lock (xmin % -> %) — nimic schimbat', v_xmin, v_xmin2;
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.fn_fleetlink_rulare_inchide(p_rulare bigint, p_rezultat jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_r public.logistica_fleetlink_rulari%ROWTYPE;
  v_err text; v_sqlstate text; v_k text; v_v jsonb; v_n integer;
  v_http integer; v_pagini integer; v_citite integer; v_fara_ore integer; v_invalide integer;
  v_campuri text[]; v_eroare_edge text; v_blocate integer[]; v_acum integer[];
  c record; v_ex_ore numeric; v_ref_ore numeric; v_ref_la timestamptz;
  v_motiv text; v_stare text; v_zi date; v_cid bigint;
  n_leg integer := 0; n_nel integer := 0; n_amb integer := 0; n_noi integer := 0; n_susp integer := 0; n_rep integer := 0; n_conf integer := 0;
  v_int_chei constant text[] := ARRAY['http_status', 'pagini', 'utilaje_citite', 'fara_ore', 'invalide'];
BEGIN
  IF p_rulare IS NULL THEN RAISE EXCEPTION 'RULARE_LIPSA' USING ERRCODE = 'PT400'; END IF;
  SET LOCAL lock_timeout = '5s';   -- 20270302d: aceeași limită, scrisă ca SET LOCAL (vezi antetul migrării)
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_fleetlink', 0));
  SELECT * INTO v_r FROM public.logistica_fleetlink_rulari r WHERE r.id = p_rulare FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RULARE_INEXISTENTA' USING ERRCODE = 'PT404'; END IF;
  IF v_r.stare <> 'in_curs' THEN RETURN jsonb_build_object('ok', false, 'deja', true, 'rulare', v_r.id, 'stare', v_r.stare); END IF;

  -- ── forma rezultatului (orice abatere = 'rezultat_invalid', nimic din citiri înregistrat) ──
  -- r2 (Jakarinos r1 P2-3): TOATĂ validarea e într-o subtranzacție: o conversie care aruncă (ex. citit_la '2026-02-30T00:00:00Z' trece
  -- regex-ul dar nu e o dată; ordinea de evaluare a unui OR din SQL nu e garantată, deci o conversie de tip poate rula înaintea verificării tipului) =
  -- 'rezultat_invalid' și rularea se ÎNCHIDE, nu rămâne „în curs” cu o excepție aruncată spre apelant.
  BEGIN
  IF p_rezultat IS NULL OR jsonb_typeof(p_rezultat) <> 'object' THEN v_err := 'rezultat_invalid'; END IF;
  IF v_err IS NULL AND EXISTS (SELECT 1 FROM jsonb_object_keys(p_rezultat) k
                                WHERE k NOT IN ('eroare', 'http_status', 'pagini', 'utilaje_citite', 'fara_ore', 'invalide', 'campuri', 'citiri')) THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL THEN
    FOREACH v_k IN ARRAY v_int_chei LOOP
      v_v := p_rezultat -> v_k;
      CONTINUE WHEN v_v IS NULL OR jsonb_typeof(v_v) = 'null';
      IF jsonb_typeof(v_v) <> 'number' OR (v_v #>> '{}')::numeric <> trunc((v_v #>> '{}')::numeric)
         OR (v_v #>> '{}')::numeric < 0 OR (v_v #>> '{}')::numeric > 1000000 THEN
        v_err := 'rezultat_invalid'; EXIT;
      END IF;
    END LOOP;
  END IF;
  IF v_err IS NULL THEN
    v_http := (p_rezultat ->> 'http_status')::integer; v_pagini := (p_rezultat ->> 'pagini')::integer;
    v_citite := (p_rezultat ->> 'utilaje_citite')::integer; v_fara_ore := (p_rezultat ->> 'fara_ore')::integer; v_invalide := (p_rezultat ->> 'invalide')::integer;
    IF v_http IS NOT NULL AND (v_http < 100 OR v_http > 599) THEN v_err := 'rezultat_invalid'; END IF;
  END IF;
  -- eroarea raportată de funcția edge: un cod din lista albă (cele de BD — rezultat_invalid, scriere_bd — le pune doar BD-ul)
  IF v_err IS NULL AND jsonb_typeof(p_rezultat -> 'eroare') IS DISTINCT FROM 'null' AND p_rezultat ? 'eroare' THEN
    IF jsonb_typeof(p_rezultat -> 'eroare') <> 'string'
       OR (p_rezultat ->> 'eroare') NOT IN ('configurare_lipsa', 'configurare_invalida', 'token_refuzat', 'token_indisponibil', 'token_invalid',
                                            'flota_refuzata', 'flota_indisponibila', 'raspuns_invalid', 'paginare_invalida', 'paginare_prea_lunga',
                                            'prea_multe_utilaje', 'timp_depasit', 'eroare_interna')
       OR (p_rezultat ? 'citiri' AND p_rezultat -> 'citiri' <> '[]'::jsonb) THEN
      v_err := 'rezultat_invalid';
    ELSE
      v_eroare_edge := p_rezultat ->> 'eroare';
    END IF;
  END IF;
  -- fără eroare: toate contoarele + campuri + citiri obligatorii
  IF v_err IS NULL AND v_eroare_edge IS NULL AND (v_pagini IS NULL OR v_citite IS NULL OR v_fara_ore IS NULL OR v_invalide IS NULL
                        OR jsonb_typeof(p_rezultat -> 'campuri') IS DISTINCT FROM 'array' OR jsonb_typeof(p_rezultat -> 'citiri') IS DISTINCT FROM 'array') THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    IF jsonb_array_length(p_rezultat -> 'campuri') > 200
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'campuri') e
                   WHERE jsonb_typeof(e) <> 'string' OR NOT ((e #>> '{}') ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'))
       OR (SELECT count(*) <> count(DISTINCT e #>> '{}') FROM jsonb_array_elements(p_rezultat -> 'campuri') e) THEN
      v_err := 'rezultat_invalid';
    END IF;
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    IF jsonb_array_length(p_rezultat -> 'citiri') > 2000
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'citiri') e
                   WHERE jsonb_typeof(e) <> 'object'
                      OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(e) k) IS DISTINCT FROM ARRAY['citit_la', 'ore', 'serie']
                      OR jsonb_typeof(e -> 'serie') <> 'string' OR public.fn_fleetlink_serie_canonica(e ->> 'serie') IS DISTINCT FROM (e ->> 'serie')
                      OR jsonb_typeof(e -> 'citit_la') <> 'string'
                      OR NOT ((e ->> 'citit_la') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$')
                      OR jsonb_typeof(e -> 'ore') <> 'number'
                      OR (e ->> 'ore')::numeric < 0 OR (e ->> 'ore')::numeric >= 1000000 OR (e ->> 'ore')::numeric <> round((e ->> 'ore')::numeric, 2)) THEN
      v_err := 'rezultat_invalid';
    END IF;
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'citiri') e
                                WHERE (e ->> 'citit_la')::timestamptz < TIMESTAMPTZ '2000-01-01 00:00:00+00') THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    SELECT coalesce(array_agg(e #>> '{}' ORDER BY e #>> '{}'), ARRAY[]::text[]) INTO v_campuri FROM jsonb_array_elements(p_rezultat -> 'campuri') e;
  END IF;
  EXCEPTION WHEN OTHERS THEN
    v_err := 'rezultat_invalid'; v_eroare_edge := NULL;
    v_http := NULL; v_pagini := NULL; v_citite := NULL; v_fara_ore := NULL; v_invalide := NULL; v_campuri := NULL;
  END;
  -- eroarea raportată de funcția edge (validă): rularea se închide cu ea, fără citiri
  IF v_err IS NULL AND v_eroare_edge IS NOT NULL THEN
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'eroare', terminat_la = now(), eroare = v_eroare_edge, http_status = v_http,
           pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore, invalide = v_invalide
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'rularea nu s-a putut inchide'; END IF;
    RETURN jsonb_build_object('ok', false, 'rulare', p_rulare, 'stare', 'eroare', 'eroare', v_eroare_edge);
  END IF;

  -- ── citirile (subtranzacție: orice eroare de scriere anulează DOAR citirile, rularea se închide cu 'scriere_bd') ──
  IF v_err IS NULL THEN
    BEGIN
      -- r2 (Jakarinos r1 P2-1 / P2-2): activele CANDIDATE (seria canonică printre seriile primite, vândute sau nu) se blochează O dată,
      -- în ordinea id-ului, FOR NO KEY UPDATE (blocarea pe care o iau și editarea activului și trigger-ul de ore), ÎNAINTEA oricărei scrieri:
      --  * deadlock: toate căile care ating mai multe active le iau crescător (aici; importul EvoGPS își sortează rândurile după activ și zi;
      --    RPC-urile de alocare: ordinea id-ului), iar rândurile de telemetrie 'fleetlink' nu le ia nimeni altcineva;
      --  * asociere depășită: o editare concurentă a seriei / a stării „vândut” pe un candidat e așteptată și apoi văzută (rândul se reevaluează
      --    după lock); un activ care a primit ÎNTRE TIMP una din serii (necandidat la blocare) = asociere schimbată → toată rularea 'scriere_bd'
      --    (40001), nimic scris; rularea următoare o reia. Legarea de mai jos citește DOAR activele blocate.
      SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_blocate FROM (
        SELECT la.id FROM public.logistica_active la
         WHERE public.fn_fleetlink_serie_canonica(la.serie_sasiu) IN (SELECT DISTINCT e ->> 'serie' FROM jsonb_array_elements(p_rezultat -> 'citiri') e)
         ORDER BY la.id FOR NO KEY UPDATE) x;
      SELECT coalesce(array_agg(la.id ORDER BY la.id), ARRAY[]::integer[]) INTO v_acum FROM public.logistica_active la
       WHERE public.fn_fleetlink_serie_canonica(la.serie_sasiu) IN (SELECT DISTINCT e ->> 'serie' FROM jsonb_array_elements(p_rezultat -> 'citiri') e);
      IF v_acum IS DISTINCT FROM v_blocate THEN
        RAISE EXCEPTION 'asocierea serie - activ s-a schimbat in timpul sincronizarii' USING ERRCODE = '40001';
      END IF;
      -- legarea: forma canonică a seriei se calculează O dată pe activ (nu pe fiecare citire), doar pe activele blocate
      FOR c IN
        WITH x AS (SELECT DISTINCT e ->> 'serie' AS serie, (e ->> 'citit_la')::timestamptz AS citit_la, (e ->> 'ore')::numeric AS ore
                     FROM jsonb_array_elements(p_rezultat -> 'citiri') e),
             a AS (SELECT public.fn_fleetlink_serie_canonica(la.serie_sasiu) AS serie, la.id FROM public.logistica_active la
                    WHERE la.id = ANY (v_blocate) AND la.vandut IS NOT TRUE),
             g AS (SELECT a.serie, count(*) AS n, min(a.id) AS id FROM a WHERE a.serie IN (SELECT x.serie FROM x) GROUP BY a.serie)
        SELECT x.serie, x.citit_la, x.ore, coalesce(g.n, 0) AS n_cand, CASE WHEN g.n = 1 THEN g.id END AS activ_id
          FROM x LEFT JOIN g ON g.serie = x.serie
         ORDER BY CASE WHEN g.n = 1 THEN g.id END NULLS LAST, x.serie, x.citit_la, x.ore
      LOOP
        -- deja înregistrată (aceeași serie + același moment): aceleași ore = repetată, altele = conflict; nu se suprascrie nimic
        SELECT f.ore INTO v_ex_ore FROM public.logistica_fleetlink_citiri f WHERE f.serie = c.serie AND f.citit_la = c.citit_la;
        IF FOUND THEN
          IF v_ex_ore = c.ore THEN n_rep := n_rep + 1; ELSE n_conf := n_conf + 1; END IF;
          CONTINUE;
        END IF;
        v_motiv := NULL; v_zi := NULL; v_ref_ore := NULL; v_ref_la := NULL;
        IF c.n_cand = 0 THEN
          v_stare := 'nelegata'; n_nel := n_nel + 1;
        ELSIF c.n_cand > 1 THEN
          v_stare := 'ambigua'; n_amb := n_amb + 1;
        ELSE
          n_leg := n_leg + 1;
          SELECT f.ore, f.citit_la INTO v_ref_ore, v_ref_la FROM public.logistica_fleetlink_citiri f
           WHERE f.activ_id = c.activ_id AND f.stare = 'valida' ORDER BY f.citit_la DESC, f.id DESC LIMIT 1;
          v_motiv := CASE
            WHEN c.citit_la > now() + interval '10 minutes' THEN 'viitor'
            WHEN c.ore > 50000 THEN 'plafon'
            WHEN v_ref_la IS NOT NULL AND c.citit_la <= v_ref_la THEN 'veche'
            WHEN v_ref_la IS NOT NULL AND c.ore < v_ref_ore THEN 'scade'
            WHEN v_ref_la IS NOT NULL AND c.ore - v_ref_ore >
                 (((c.citit_la AT TIME ZONE 'Europe/Bucharest')::date - (v_ref_la AT TIME ZONE 'Europe/Bucharest')::date) + 1) * 24 THEN 'ritm'
          END;
          IF v_motiv IS NULL THEN
            v_stare := 'valida'; v_zi := (c.citit_la AT TIME ZONE 'Europe/Bucharest')::date; n_noi := n_noi + 1;
          ELSE
            v_stare := 'suspecta'; n_susp := n_susp + 1;
          END IF;
        END IF;
        INSERT INTO public.logistica_fleetlink_citiri (rulare_id, serie, citit_la, ore, activ_id, stare, motiv, ref_ore, ref_citit_la, telemetrie_zi)
          VALUES (p_rulare, c.serie, c.citit_la, c.ore, CASE WHEN v_stare IN ('valida', 'suspecta') THEN c.activ_id END, v_stare, v_motiv,
                  v_ref_ore, v_ref_la, v_zi)
          RETURNING id INTO v_cid;
        IF v_stare = 'valida' THEN
          -- același mecanism ca EvoGPS: rândul zilei (asset_id, data, sursa); o citire validă e ≥ orice citire validă anterioară, deci ≥ rândul
          -- zilei scris de noi; WHERE-ul e plasa (un rând mai mare scris pe altă cale = eroare, nu se coboară)
          INSERT INTO public.logistica_telemetrie_zilnica AS t (asset_id, data, ore_motor_secunde, sursa, raw_data)
            VALUES (c.activ_id, v_zi, round(c.ore * 3600)::integer, 'fleetlink',
                    jsonb_build_object('fleetlink_citire', v_cid, 'serie', c.serie, 'citit_la', c.citit_la, 'ore', c.ore))
            ON CONFLICT (asset_id, data, sursa) DO UPDATE SET ore_motor_secunde = EXCLUDED.ore_motor_secunde, raw_data = EXCLUDED.raw_data
            WHERE t.ore_motor_secunde IS NULL OR t.ore_motor_secunde <= EXCLUDED.ore_motor_secunde;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n <> 1 THEN RAISE EXCEPTION 'telemetria zilei are ore mai mari scrise pe alta cale' USING ERRCODE = 'P0001'; END IF;
        END IF;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      v_err := 'scriere_bd'; v_sqlstate := SQLSTATE;
      n_leg := 0; n_nel := 0; n_amb := 0; n_noi := 0; n_susp := 0; n_rep := 0; n_conf := 0;
    END;
  END IF;

  IF v_err IS NULL THEN
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'ok', terminat_la = now(), pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore,
           invalide = v_invalide, legate = n_leg, nelegate = n_nel, ambigue = n_amb, noi_valide = n_noi, suspecte = n_susp, repetate = n_rep,
           conflicte = n_conf, campuri = v_campuri
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
  ELSE
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'eroare', terminat_la = now(), eroare = v_err, eroare_sqlstate = v_sqlstate,
           pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore, invalide = v_invalide
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'rularea nu s-a putut inchide'; END IF;
  RETURN jsonb_build_object('ok', v_err IS NULL, 'rulare', p_rulare, 'stare', CASE WHEN v_err IS NULL THEN 'ok' ELSE 'eroare' END, 'eroare', v_err,
    'legate', n_leg, 'nelegate', n_nel, 'ambigue', n_amb, 'noi_valide', n_noi, 'suspecte', n_susp, 'repetate', n_rep, 'conflicte', n_conf);
END $fn$;

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_fleetlink_rulare_inchide(bigint,jsonb)'::regprocedure
                   AND md5(p.prosrc) = 'de6b6cb3b15fc28ea8ddc60b2a69ce59' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres,service_role=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '439327cd855c8e1817580d53d5415721') THEN
    RAISE EXCEPTION '20270302d post: fn_fleetlink_rulare_inchide (corp / proprietar / cale / drepturi)';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270302d post: poarta Izometrie tot rosie: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302d_logistica_fleetlink_poarta_izo:' || txid_current() THEN
    RAISE EXCEPTION '20270302d: garda finala invalida';
  END IF;
END $post$;
