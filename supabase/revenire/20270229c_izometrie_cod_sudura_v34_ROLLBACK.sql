-- REVENIRE 20270229c_izometrie_cod_sudura_v34. Versiunea 20270229140001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/revenire/20270229c_izometrie_cod_sudura_v34_ROLLBACK.l15.tsv (manifestul generat pe clonă, după aplicarea migrării). Plafonul EXTINS, ca la
--   20270229a: o trecere completă prin sud_buletin_randuri + amprenta globală înainte / după nu încap în 5000 ms.
-- Repune fn_sud_cod_normalizeaza cu corpul v3.3 (20270229a, VERBATIM; aceeași semnătură, ACL păstrat de CREATE OR REPLACE) și re-normalizează cu el
--   rândurile 'nepotrivit' din sud_buletin_randuri pe care v3.4 le citea altfel (alt_tronson cu sufixul '#SCP'): după revenire TOATE rândurile = v3.3.
-- Refuză (nimic schimbat) cât timp există CHEI v3.4 (seria „#SCP”), pe care v3.3 nu le poate reprezenta: rânduri 'ok' în sud_buletin_randuri,
--   marcaje în sud_suduri_eliminate (cheia sau înlocuitoarele), coordonate în sud_coordonate, suduri în izo_suduri (inclusiv cele anulate — istoricul).
--   Golirea / rescrierea lor e o decizie separată a proprietarului.
-- Refuză și dacă normalizatorul nu e EXACT cel pus de 20270229c (md5, atribute, drepturi). Celelalte obiecte sud_ / fn_sud_ nu sunt atinse (amprentă
--   înainte = după).
-- Lock-uri (L06, toate NOWAIT): sud_buletin_randuri ACCESS EXCLUSIVE → sud_buletine, executie_tronsoane EXCLUSIVE → sud_suduri_eliminate, sud_coordonate,
--   izo_suduri SHARE; abia apoi verificările (L14).
CREATE FUNCTION pg_temp.v34_tmp_amprenta() RETURNS text LANGUAGE sql STABLE AS $a$
  SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
    SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
           || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
           || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%' AND p.proname <> 'fn_sud_cod_normalizeaza'
    UNION ALL
    SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
           || '|' || coalesce(c.relacl::text, '-')
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'a|' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
           || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%' AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'c|' || t.relname || '|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid)
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'p|' || t.relname || '|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
           || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
      FROM pg_policy p JOIN pg_class t ON t.oid = p.polrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'g|' || c.relname || '|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_%' AND NOT t.tgisinternal) s
$a$;

DO $pre$
DECLARE v_plafon text; v_n bigint; v_e bigint; v_c bigint; v_i bigint := 0;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229c_izometrie_cod_sudura_v34_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229c revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270229c revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270229c revenire: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270229c revenire: PLAFON_TRANZACTIE lipsa (cerut 15000/session: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270229c revenire: AMPRENTA_GLOBALA_LIPSA: revenirea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  IF to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL
     -- normalizatorul = EXACT corpul v3.4 al migrării, cu atributele lui (INVOKER, IMMUTABLE, plpgsql, cale, proprietar, EXECUTE doar authenticated)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '13699c3893285b9ce2e1c868e3392e37'
                       AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                       AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                       AND p.proacl::text = '{postgres=X/postgres,authenticated=X/postgres}')  -- r2: ACL-ul EXACT (nicio altă acordare)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_tronson_nr(text)')) IS DISTINCT FROM '98b53b0b9a5285bf189e7f4dec9c0d5e' THEN
    RAISE EXCEPTION '20270229c revenire: starea nu e cea pusa de migrare (normalizatorul v3.4 lipseste / s-a schimbat / alte atribute sau drepturi, fn_sud_tronson_nr schimbata); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v34_amprenta', pg_temp.v34_tmp_amprenta(), true);
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- r6 (Jakarinos r5): sursele tronsonului folosit de verificarea completă (sud_buletine.tronson_id, executie_tronsoane.cod) se fixează până la COMMIT:
  -- r7 (Jakarinos r6): EXCLUSIVE, nu SHARE — EXCLUSIVE oprește și SELECT … FOR UPDATE, primul pas al TUTUROR funcțiilor care normalizează și scriu
  -- (fn_sud_buletin_confirma: buletinul FOR UPDATE; fn_sud_coord_incarca / fn_sud_coord_confirma / fn_sud_sudura_elimina: tronsonul FOR UPDATE).
  -- Cu SHARE, confirmarea trecea de FOR UPDATE, normaliza cu corpul vechi și abia apoi aștepta la INSERT (rând vechi scris după COMMIT); cu EXCLUSIVE
  -- așteaptă ÎNAINTE de normalizare și, după COMMIT, citește normalizatorul nou. Citirile simple (SELECT) merg mai departe.
  -- NOWAIT (ocupat = 55P03, nimic schimbat; un apel deja în curs care ține FOR UPDATE = refuz, nu deadlock); ordinea: randuri → buletine → tronsoane
  LOCK TABLE public.sud_buletine IN EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.executie_tronsoane IN EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.sud_suduri_eliminate, public.sud_coordonate IN SHARE MODE NOWAIT;
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    LOCK TABLE public.izo_suduri IN SHARE MODE NOWAIT;
  END IF;
  -- cheile v3.4: seria „#SCP” — singura formă pe care v3.3 nu o produce
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'ok' AND sufix ~ '^#SCP';
  SELECT count(*) INTO v_e FROM public.sud_suduri_eliminate e
   WHERE e.cheie ~ '^T[0-9]+S[0-9]+#SCP' OR EXISTS (SELECT 1 FROM unnest(e.inlocuita_de) k WHERE k ~ '^T[0-9]+S[0-9]+#SCP');
  SELECT count(*) INTO v_c FROM public.sud_coordonate c WHERE c.cheie ~ '^T[0-9]+S[0-9]+#SCP';
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    SELECT count(*) INTO v_i FROM public.izo_suduri s WHERE s.sufix ~ '^#SCP';  -- r2: și cele anulate (istoricul)
  END IF;
  IF v_n + v_e + v_c + v_i > 0 THEN
    RAISE EXCEPTION '20270229c revenire: exista chei v3.4 (#SCP): % randuri de buletin ok, % marcaje de eliminare, % coordonate, % suduri Izometrie; normalizatorul v3.3 nu le poate reprezenta (decizie separata); nimic schimbat',
      v_n, v_e, v_c, v_i;
  END IF;
  -- r5 (Jakarinos r4): TOATE rândurile = normalizatorul v3.4 de acum (o trecere completă, sub lock): o derivă preexistentă (cheie stocată diferită,
  -- tronson redenumit) = refuz, nimic schimbat; POST-ul verifică apoi rândurile 'nepotrivit' + cele scrise de revenire cu v3.3 (restul neatinse)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270229c revenire: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.4; decizie umana inainte; nimic schimbat', v_n;
  END IF;
  -- porțile Izometrie nu se rulează (regula: „nu atinge perimetrul”; 2,6 s pe apel pe producție)
END $pre$;

-- corpul 20270229a (v3.3), VERBATIM (= normalizatorul de pe producție înainte de 20270229c, md5 79fc65aa…)
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser text := 'S'; v_inl text; v_loc text;
  v_k integer; v_mot text; v_g boolean;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  -- v3.3 (20270229a, cartea Lot 1, 16.12.2026): sudurile NOI scrise pe buletinele T10 (ROMINSTA) ca „T10S82/ANOU” și „T10SX1NOU”, plus citirea înapoi a
  -- cheii canonice „T10S1#SXNOU”. Încercate PRIMELE, dar DISJUNCTE de tot ce citea v3.2: fiecare text care se potrivește aici era refuzat de toate
  -- ramurile v1…v3.2 (sufixul „/<literă>NOU” nu încape în „(?:/)?[A-Z]{1,2}[0-9]?” și nici în „BIS|NOU”; seria „SX” nu e în [AWR]; „#SX” nu e în
  -- „#S[AWR]”; „/” e urmat de literă, nu de cifră) → pe orice alt text ieșirea rămâne EXACT v3.2. Doar cu tronsonul scris (formele complete),
  -- doar NOU (nu BIS, nu remediere, nu „SX” fără NOU), litera de după „/” fără R (R = remediere). Textul e cel curățat mai sus, cu spațiul simplu.
  --   A) T<t>S<nr>/<L>NOU → serie S, sufix '/<L>NOU', înlocuiește T<t>S<nr>/<L>
  --   B) T<t>SX<nr>NOU    → serie SX, sufix '#SXNOU', înlocuiește T<t>S<nr>#SX;   C) T<t>S<nr>#SXNOU (cheia citită înapoi) = B
  v_m := regexp_match(v_s, '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?S ?-? ?([0-9]{1,5}) ?/ ?([A-QS-Z]) ?NOU$');
  IF v_m IS NOT NULL THEN
    v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_ser := 'S'; v_suf := '/' || v_m[3] || 'NOU'; v_inl := 'T' || v_t || 'S' || v_nr || '/' || v_m[3];
  ELSE
    v_m := regexp_match(v_s, '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SX ?-? ?([0-9]{1,5}) ?NOU|S ?-? ?([0-9]{1,5})#SXNOU)$');
    IF v_m IS NOT NULL THEN
      v_t := v_m[1]::integer; v_nr := coalesce(v_m[2], v_m[3])::integer; v_ser := 'SX'; v_suf := '#SXNOU'; v_inl := 'T' || v_t || 'S' || v_nr || '#SX';
    END IF;
  END IF;
  IF v_m IS NOT NULL THEN
    IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
    IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
    IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
      RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', false, 'remediere', 0,
                                'serie', v_ser, 'inlocuieste', v_inl);
    END IF;
    RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', false, 'remediere', 0,
                              'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
  END IF;
  v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
  IF v_m IS NOT NULL THEN v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_suf := coalesce(v_m[3], '');
  ELSE
    v_m := regexp_match(v_s, '^(?:S\s*-?\s*)?([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
    IF v_m IS NOT NULL THEN
      IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
      v_t := p_tronson; v_nr := v_m[1]::integer; v_suf := coalesce(v_m[2], '');
    ELSE
      -- v3: seria înaintea numărului (T10SA1, T10 SA 6, T7SSR20 = „S” + SR + 20) | cheia canonică citită înapoi (T10S1#SA) | seria S cu BIS / NOU (T3S191BIS);
      -- grupurile: 1 tronson, 2 litera seriei înainte, 3 / 4 numărul, 5 litera seriei după „#”, 6 restul sufixului
      v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5})(?:#S([AWR]))?)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
      IF v_m IS NOT NULL THEN
        v_t := v_m[1]::integer; v_m := v_m[2:6];
      ELSE
        -- formele scurte (tronsonul din context): SA1, SSR20, 191BIS, S1#SA; grupurile: 1 litera seriei înainte, 2 / 3 numărul, 4 litera după „#”, 5 restul
        v_m := regexp_match(v_s, '^(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|(?:S\s*-?\s*)?([0-9]{1,5})(?:#S([AWR]))?)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
        IF v_m IS NULL THEN
          -- v3.1: traversarea de drum „TD<n>” (răspunsul CTC, 01.12.2026), încercată DOAR aici (unde v3 refuza). Două forme, aduse la același tablou
          -- [1 tronson (NULL = din context), 2 litera seriei înainte, 3 / 4 numărul, 5 litera după „#”, 6 restul, 7 numărul traversării]:
          -- A) localizarea înaintea sudurii: TR10 TD14 SW1, TR10 TD14 S5, TD14 SSR20 (scurt); grupurile: 1 tronson, 2 TD, 3 seria, 4 / 5 numărul, 6 restul
          v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*)?TD\s*-?\s*([0-9]+)\s*-?\s*(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5}))\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
          IF v_m IS NOT NULL THEN
            v_m := ARRAY[v_m[1], v_m[3], v_m[4], v_m[5], NULL, v_m[6], v_m[2]];
          ELSE
            -- B) cheia canonică citită înapoi: T10S1#SW@TD14, T10S5@TD14A, S1#SW@TD14 (scurt); grupurile: 1 tronson, 2 numărul, 3 seria, 4 TD, 5 restul
            v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*|(?:S\s*-?\s*)?)([0-9]{1,5})(?:#S([AWR]))?@TD([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
            IF v_m IS NOT NULL THEN v_m := ARRAY[v_m[1], NULL, NULL, v_m[2], v_m[3], v_m[5], v_m[4]]; END IF;
          END IF;
          IF v_m IS NULL THEN
            -- v3.2: sudura suplimentară „/k” (decizia proprietarului 03.12.2026), încercată DOAR aici (unde v3.1 refuza: „/” urmat de cifră nu e citit de
            -- nicio formă v1…v3.1). Același tablou + 8 = k. A) forma scrisă: T10SW65/2, SW 65 / 2, TR10 TD14 SW65/2, T10S65/2; grupurile: 1 tronson,
            -- 2 TD, 3 seria, 4 / 5 numărul, 6 k, 7 restul (BIS / NOU sau litere: remedierea se scoate mai jos, orice altă literă = refuz explicit)
            -- r3 (granițele, L11 / L13): formele „/k” se încearcă DOAR pe un text scris pe UN rând, cu spații simple — textul BRUT (p_raw, înaintea
            -- curățării) are numai caractere ASCII tipăribile și spațiul simplu (intervalul U+0020 „ ” … U+007E „~”). Clasa e scrisă explicit (nu \s,
            -- care depinde de locale și diferă între replici): orice tab, sfârșit de rând, NBSP, U+2009 sau alt caracter non-ASCII = ramura „/k” nu se
            -- încearcă (refuz mai jos)
            v_g := coalesce(p_raw, '') ~ '^[ -~]*$';
            IF v_g THEN
              v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*)?(?:TD\s*-?\s*([0-9]+)\s*-?\s*)?(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5}))\s*/\s*([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|[A-Z]{1,3}[0-9]?)?$');
              IF v_m IS NOT NULL THEN
                v_m := ARRAY[v_m[1], v_m[3], v_m[4], v_m[5], NULL, v_m[7], v_m[2], v_m[6]];
              ELSE
                -- B) cheia canonică citită înapoi: T10S65#SW/2, T10S65#SW@TD14/2, T10S5@TD14/2, S65#SW/2 (scurt); grupurile: 1 tronson, 2 numărul, 3 seria,
                -- 4 TD, 5 k, 6 restul
                v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*|S\s*-?\s*)([0-9]{1,5})(?:#S([AWR]))?(?:@TD([0-9]+))?\s*/\s*([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|[A-Z]{1,3}[0-9]?)?$');
                IF v_m IS NOT NULL THEN v_m := ARRAY[v_m[1], NULL, NULL, v_m[2], v_m[3], v_m[6], v_m[4], v_m[5]]; END IF;
              END IF;
            END IF;
            IF v_m IS NULL THEN
              -- r3: textul care NU trece garda și are „/” urmat de o cifră (cu orice în afară de litere / cifre între ele: „SW65\n/2”, „SW65/\t2”,
              -- „SW65 /<NBSP>2”) = 'suplimentara_format', calculat tot pe textul BRUT (aceeași decizie în SQL / Python / JS, oricum ar curăța fiecare spațiile)
              IF NOT v_g AND coalesce(p_raw, '') ~ '/[^A-Za-z0-9]*[0-9]' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_format'); END IF;
              -- motivul explicit: un cod cu „TD” pe care nu-l citim (fără număr / număr ciudat / altă formă), „@” sau „#” în afara formei canonice, altfel
              -- formatul; v3.2: pe 'format' / 'td_format', un cod cu „/” primește motivul „/k” (fără număr → număr → literă → altă formă) — r3: DOAR pe
              -- textul care trece garda (altfel rămâne motivul v3.1)
              v_mot := CASE
                WHEN strpos(v_s, 'TD') > 0 THEN CASE WHEN v_s ~ 'TD\s*-?\s*(?:[0-9]{4}|[0-9]+[.,][0-9])' THEN 'td_numar' WHEN v_s ~ 'TD\s*-?\s*[0-9]' THEN 'td_format' ELSE 'td_fara_numar' END
                WHEN strpos(v_s, '@') > 0 THEN 'localizare_ambigua' WHEN strpos(v_s, '#') > 0 THEN 'serie_ambigua' ELSE 'format' END;
              IF v_g AND v_mot IN ('format', 'td_format') AND strpos(v_s, '/') > 0 THEN
                v_mot := CASE WHEN v_s ~ '/\s*$' THEN 'suplimentara_fara_numar'
                              WHEN v_s ~ '/\s*(?:0|[0-9]{3}|[0-9]+[.,][0-9])' THEN 'suplimentara_numar'
                              WHEN v_s ~ 'S[AWR]?\s*-?\s*[0-9]+\s*[A-Z]+\s*/\s*[0-9]|/\s*[0-9]+\s*[A-Z]' THEN 'suplimentara_litera'
                              WHEN v_s ~ '/\s*[0-9]' THEN 'suplimentara_format'
                              ELSE v_mot END;
              END IF;
              RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', v_mot);
            END IF;
            -- k: 1…99, scris fără zero în față (/0, /07, /100 = refuz, nu se ghicește)
            IF v_m[8] !~ '^[1-9][0-9]?$' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_numar'); END IF;
            v_k := v_m[8]::integer;
          END IF;
          -- numărul traversării: cel mult 3 cifre scrise, nenul (zerourile din față nu contează: TD014 = TD14); altfel refuz (v3.2: traversarea e opțională)
          IF length(v_m[7]) > 3 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'td_numar'); END IF;
          IF v_m[7]::integer = 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'td_numar'); END IF;
          v_loc := 'TD' || v_m[7]::integer;
          IF v_m[1] IS NOT NULL THEN v_t := v_m[1]::integer;
          ELSIF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson');
          ELSE v_t := p_tronson;
          END IF;
          v_m := v_m[2:6];
        ELSE
          IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
          v_t := p_tronson;
        END IF;
      END IF;
      v_ser := 'S' || coalesce(v_m[1], v_m[4], ''); v_nr := coalesce(v_m[2], v_m[3])::integer; v_suf := coalesce(v_m[5], '');
    END IF;
  END IF;
  IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
  IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
  -- v3.2: „a/b” cu b mai mare decât numărul sudurii se citește și ca „suduri a și b” (SW65/66) → nu se ghicește
  IF v_k > v_nr THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_ambigua'); END IF;
  v_suf := regexp_replace(v_suf, '\s', '', 'g');
  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');
  IF v_m IS NOT NULL THEN
    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz
    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');
  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');
  END IF;
  -- v3: după scoaterea remedierii, sufixul NU poate rămâne terminat în „R” (RR, RR2, /RR): cheia s-ar reciti ca altă remediere → instabilă, refuz
  IF right(v_suf, 1) = 'R' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
  -- v3.2: după „/k” rămân doar BIS / NOU (literă + „/k” = refuz explicit: SW65/2A nu se ghicește)
  IF v_k IS NOT NULL AND v_suf NOT IN ('', 'BIS', 'NOU') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_litera'); END IF;
  -- BIS / NOU = sudură NOUĂ care o înlocuiește pe cea tăiată (același tronson, aceeași serie, aceeași traversare, același număr, aceeași „/k”); seria ≠ S
  -- intră în sufix ca „#S?”, traversarea ca „@TD<n>”, sudura suplimentară ca „/k” (în ordinea asta, înaintea restului)
  IF v_suf IN ('BIS', 'NOU') THEN v_inl := 'T' || v_t || 'S' || v_nr || CASE WHEN v_ser <> 'S' THEN '#' || v_ser ELSE '' END || coalesce('@' || v_loc, '') || coalesce('/' || v_k, ''); END IF;
  IF v_k IS NOT NULL THEN v_suf := '/' || v_k || v_suf; END IF;
  IF v_loc IS NOT NULL THEN v_suf := '@' || v_loc || v_suf; END IF;
  IF v_ser <> 'S' THEN v_suf := '#' || v_ser || v_suf; END IF;
  -- 'localizare' apare DOAR pe codurile cu traversare: pe tot ce citea v3, ieșirea rămâne EXACT cea a lui v3 (v3.2 nu adaugă niciun câmp)
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                              'serie', v_ser, 'inlocuieste', v_inl) || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf)
         || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
END $f$;

-- rândurile 'nepotrivit' citite altfel de v3.4 (alt_tronson cu sufixul v3.4) revin la ieșirea v3.3 (aceeași atribuire ca fn_sud_buletin_confirma)
DO $renorm$
DECLARE v_n bigint;
BEGIN
  UPDATE public.sud_buletin_randuri r
     SET stare_cod = x.n->>'stare', motiv_cod = x.n->>'motiv',
         tronson_nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END, nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END,
         sufix = coalesce(x.n->>'sufix', ''), refacuta = coalesce((x.n->>'refacuta')::boolean, false), remediere = coalesce((x.n->>'remediere')::integer, 0),
         cheie = x.n->>'cheie'
    FROM (SELECT r2.id, public.fn_sud_cod_normalizeaza(r2.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n
            FROM public.sud_buletin_randuri r2
            JOIN public.sud_buletine b ON b.id = r2.buletin_id
            JOIN public.executie_tronsoane t ON t.id = b.tronson_id
           WHERE r2.stare_cod = 'nepotrivit') x
   WHERE x.id = r.id
     AND (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE '20270229c revenire: % randuri nepotrivite readuse la iesirea v3.3', v_n;
END $renorm$;

DO $post$
DECLARE v_n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '79fc65aa6a9d77925a57f27d4b489fa9'
                    AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                    AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    AND p.proacl::text = '{postgres=X/postgres,authenticated=X/postgres}') THEN
    RAISE EXCEPTION '20270229c revenire post: normalizatorul v3.3 nu e refacut exact (corp / atribute / drepturi)';
  END IF;
  IF pg_temp.v34_tmp_amprenta() IS DISTINCT FROM current_setting('gazpet.v34_amprenta', true)
     OR coalesce(current_setting('gazpet.v34_amprenta', true), '') !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270229c revenire post: obiectele sud_ / fn_sud_ (in afara normalizatorului) s-au schimbat';
  END IF;
  -- datele (r4): rândurile 'nepotrivit' și cele scrise de revenire = v3.3; rândurile 'ok' nu se ating (revenirea refuză cât există chei v3.4 în ele)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod = 'nepotrivit' OR r.xmin::text = (txid_current() % 4294967296)::text) AND (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270229c revenire post: % randuri nu corespund normalizatorului v3.3', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = 'public.sud_buletin_randuri'::regclass AND l.pid = pg_backend_pid()
                   AND l.mode = 'AccessExclusiveLock' AND l.granted) THEN
    RAISE EXCEPTION '20270229c revenire post: lock-ul ACCESS EXCLUSIVE pe sud_buletin_randuri nu mai e tinut';
  END IF;
  IF (SELECT count(*) FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.granted AND l.mode = 'ExclusiveLock'
        AND l.relation IN ('public.sud_buletine'::regclass, 'public.executie_tronsoane'::regclass)) <> 2 THEN
    RAISE EXCEPTION '20270229c revenire post: lock-urile EXCLUSIVE pe sud_buletine / executie_tronsoane (sursele tronsonului) nu mai sunt tinute';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229c_izometrie_cod_sudura_v34_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229c revenire: garda final invalida';
  END IF;
  DROP FUNCTION pg_temp.v34_tmp_amprenta();
END $post$;
