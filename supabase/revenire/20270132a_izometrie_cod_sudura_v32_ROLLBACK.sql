-- REVENIRE 20270132a_izometrie_cod_sudura_v32. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Repune fn_sud_cod_normalizeaza cu corpul v3.1 (20270125a, VERBATIM; aceeași semnătură, ACL păstrat de CREATE OR REPLACE) și re-normalizează cu el
--   rândurile 'nepotrivit' din sud_buletin_randuri pe care v3.2 le citea altfel (motivele noi 'suplimentara_*', alt_tronson cu „/k”, fără tronson):
--   după revenire TOATE rândurile = v3.1 (postcondiție), ca înainte de migrare.
-- Refuză (nimic schimbat) cât timp există CHEI cu sudură suplimentară („/k” în sufix, după seria opțională „#S?” și traversarea opțională „@TD<n>”),
--   pe care v3.1 nu le poate reprezenta: rânduri 'ok' în sud_buletin_randuri, marcaje în sud_suduri_eliminate (cheia sau înlocuitoarele, active sau
--   retrase), coordonate în sud_coordonate, suduri neanulate în izo_suduri (scrise de importul din dosar, 20270117a). Golirea / rescrierea lor e o decizie
--   separată a proprietarului. („/” urmat de LITERĂ, ex. „/A1”, e sufixul v1 și nu e numărat.)
-- Refuză și dacă starea nu e cea lăsată de migrare (corpul v3.2 schimbat, atribute, obiecte sud_ în plus / lipsă față de 13 tabele / 30 de funcții, cu
--   20270128a) sau porțile Izometrie nu sunt verzi. Obiectele 20270128a (sud_impartiri + fn_sud_impartire_*) nu sunt atinse (amprentă înainte = după).
-- Lock-uri (L06, toate NOWAIT, ocupat = 55P03, nimic schimbat), în ordinea: sud_buletin_randuri ACCESS EXCLUSIVE (se rescrie) → sud_suduri_eliminate,
--   sud_coordonate, izo_suduri în SHARE (nimic nou scris cu chei „/k” între verificare și COMMIT); abia apoi verificările „fără chei /k” (L14).
DO $pre$
DECLARE v_plafon text; v_f bigint; v_n bigint; v_e bigint; v_c bigint; v_i bigint := 0;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270132a_izometrie_cod_sudura_v32_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270132a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270132a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270132a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  SELECT count(*) INTO v_f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%';
  IF to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL
     -- EXACT 13 tabele sud_ (12 + sud_impartiri din 20270128a, aplicată pe producție înaintea acestei migrări)
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13
     OR to_regclass('public.sud_impartiri') IS NULL
     -- EXACT 30 de funcții fn_sud_: cele 26 ale stării 20270120a + fn_sud_drept_buletine (20270121a) + fn_sud_impartire_valida / _rezerva / _salveaza
     -- (20270128a); obiectele CTC sunt ctc_*, nenumărate
     OR v_f <> 30 OR to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%') <> 3
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6
     -- normalizatorul = EXACT corpul v3.2 al migrării, cu atributele lui (INVOKER, IMMUTABLE, plpgsql, cale, proprietar, EXECUTE doar authenticated)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = 'c342c680b9ebe5f6e1e7617ff7423292'
                       AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                       AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE'))
     -- fn_sud_tronson_nr (20270114a), cu care se re-normalizează
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_tronson_nr(text)')) IS DISTINCT FROM '98b53b0b9a5285bf189e7f4dec9c0d5e' THEN
    RAISE EXCEPTION '20270132a revenire: starea nu e cea pusa de migrare (normalizatorul v3.2 lipseste / s-a schimbat / alte atribute, fn_sud_tronson_nr schimbata, obiecte sud_ in plus sau lipsa fata de 13 tabele / 30 functii = 26 + fn_sud_drept_buletine + 3 fn_sud_impartire_*, CHECK-uri <> 6); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v32_nr_fn_sud', v_f::text, true);
  -- obiectele 20270128a (sud_impartiri + fn_sud_impartire_*) nu sunt atinse nici de revenire: amprenta lor completă, recitită în postcondiție
  PERFORM set_config('gazpet.v32_imp', (
    SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
      SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
             || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
             || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%'
      UNION ALL
      SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
             || '|' || coalesce(c.relacl::text, '-')
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_impartiri%'
      UNION ALL
      SELECT 'a|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
             || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.sud_impartiri'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT 'c|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'p|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
             || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
        FROM pg_policy p WHERE p.polrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'g|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
        FROM pg_trigger t WHERE t.tgrelid = 'public.sud_impartiri'::regclass) s), true);
  -- L14 / L06: lock-urile ÎNAINTEA verificării „fără chei /k”, în ordinea din antet; ocupat = refuz (NOWAIT)
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.sud_suduri_eliminate, public.sud_coordonate IN SHARE MODE NOWAIT;
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    LOCK TABLE public.izo_suduri IN SHARE MODE NOWAIT;
  END IF;
  -- cheile v3.2: sudura suplimentară în sufix („/k”, după seria opțională „#S?” și traversarea opțională „@TD<n>”) — singura formă pe care v3.1 nu o produce
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'ok' AND sufix ~ '^(#S[AWR])?(@TD[0-9]+)?/[0-9]';
  SELECT count(*) INTO v_e FROM public.sud_suduri_eliminate e
   WHERE e.cheie ~ '^T[0-9]+S[0-9]+(#S[AWR])?(@TD[0-9]+)?/[0-9]' OR EXISTS (SELECT 1 FROM unnest(e.inlocuita_de) k WHERE k ~ '^T[0-9]+S[0-9]+(#S[AWR])?(@TD[0-9]+)?/[0-9]');
  SELECT count(*) INTO v_c FROM public.sud_coordonate c WHERE c.cheie ~ '^T[0-9]+S[0-9]+(#S[AWR])?(@TD[0-9]+)?/[0-9]';
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    SELECT count(*) INTO v_i FROM public.izo_suduri s WHERE s.stare <> 'anulata' AND s.sufix ~ '^(#S[AWR])?(@TD[0-9]+)?/[0-9]';
  END IF;
  IF v_n + v_e + v_c + v_i > 0 THEN
    RAISE EXCEPTION '20270132a revenire: exista chei v3.2 (sudura suplimentara /k): % randuri de buletin ok, % marcaje de eliminare, % coordonate, % suduri Izometrie; normalizatorul v3.1 nu le poate reprezenta (decizie separata); nimic schimbat',
      v_n, v_e, v_c, v_i;
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270132a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- corpul 20270125a (v3.1), VERBATIM (proba PGlite verifică textul față de supabase/migrations/20270125a_izometrie_cod_sudura_v31.sql)
-- CORP_20270125A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser text := 'S'; v_inl text; v_loc text;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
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
            -- motivul explicit: un cod cu „TD” pe care nu-l citim (fără număr / număr ciudat / altă formă), „@” sau „#” în afara formei canonice, altfel formatul
            RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', CASE
              WHEN strpos(v_s, 'TD') > 0 THEN CASE WHEN v_s ~ 'TD\s*-?\s*(?:[0-9]{4}|[0-9]+[.,][0-9])' THEN 'td_numar' WHEN v_s ~ 'TD\s*-?\s*[0-9]' THEN 'td_format' ELSE 'td_fara_numar' END
              WHEN strpos(v_s, '@') > 0 THEN 'localizare_ambigua' WHEN strpos(v_s, '#') > 0 THEN 'serie_ambigua' ELSE 'format' END);
          END IF;
          -- numărul traversării: cel mult 3 cifre scrise, nenul (zerourile din față nu contează: TD014 = TD14); altfel refuz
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
  -- BIS / NOU = sudură NOUĂ care o înlocuiește pe cea tăiată (același tronson, aceeași serie, aceeași traversare, același număr); seria ≠ S intră în
  -- sufix ca „#S?”, traversarea ca „@TD<n>” (după serie, înaintea restului)
  IF v_suf IN ('BIS', 'NOU') THEN v_inl := 'T' || v_t || 'S' || v_nr || CASE WHEN v_ser <> 'S' THEN '#' || v_ser ELSE '' END || coalesce('@' || v_loc, ''); END IF;
  IF v_loc IS NOT NULL THEN v_suf := '@' || v_loc || v_suf; END IF;
  IF v_ser <> 'S' THEN v_suf := '#' || v_ser || v_suf; END IF;
  -- 'localizare' apare DOAR pe codurile cu traversare: pe tot ce citea v3, ieșirea rămâne EXACT cea a lui v3
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                              'serie', v_ser, 'inlocuieste', v_inl) || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf)
         || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
END $f$;
-- CORP_20270125A_SFARSIT

-- rândurile 'nepotrivit' citite altfel de v3.2 (motivele noi, alt_tronson cu „/k”) revin la ieșirea v3.1 (aceeași atribuire ca fn_sud_buletin_confirma)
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
  RAISE NOTICE '20270132a revenire: % randuri nepotrivite readuse la iesirea v3.1', v_n;
END $renorm$;

DO $post$
DECLARE v_n bigint;
BEGIN
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%')::text IS DISTINCT FROM current_setting('gazpet.v32_nr_fn_sud', true)
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = 'ee4d7801465449621adc859a79071fd5'
                       AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                       AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270132a revenire post: starea 20270125a nu e refacuta exact (normalizatorul v3.1 cu atributele lui, 13 tabele, functiile fn_sud_, 6 CHECK-uri)';
  END IF;
  -- obiectele 20270128a NEATINSE: aceeași amprentă completă ca în preflight (aceeași expresie, text identic)
  IF (SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
      SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
             || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
             || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%'
      UNION ALL
      SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
             || '|' || coalesce(c.relacl::text, '-')
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_impartiri%'
      UNION ALL
      SELECT 'a|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
             || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.sud_impartiri'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT 'c|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'p|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
             || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
        FROM pg_policy p WHERE p.polrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'g|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
        FROM pg_trigger t WHERE t.tgrelid = 'public.sud_impartiri'::regclass) s) IS DISTINCT FROM current_setting('gazpet.v32_imp', true)
     OR coalesce(current_setting('gazpet.v32_imp', true), '') !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270132a revenire post: obiectele 20270128a (sud_impartiri / fn_sud_impartire_*) s-au schimbat';
  END IF;
  -- datele: TOATE rândurile = v3.1 (ca înainte de migrare)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270132a revenire post: % randuri nu corespund normalizatorului v3.1', v_n; END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270132a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270132a_izometrie_cod_sudura_v32_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270132a revenire: garda final invalida';
  END IF;
END $post$;
