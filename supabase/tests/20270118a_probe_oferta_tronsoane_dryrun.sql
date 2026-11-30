-- DRY 20270118a_probe_oferta_tronsoane: se ruleaza DUPA 20270118a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_probe_oferta_tronsoane_local.mjs). Nimic nu ramane scris
-- (secventele de id avanseaza, ca la orice ROLLBACK).
-- Conturi: u_of = un cont REAL cu modulul ofertare din user_module_access (non-owner; de preferat fara probe_teren, calea Ofertare pura),
--   u_ow = un owner real (profiles.is_owner), u_nimic = un uuid sintetic fara profil si fara module (nu se scrie niciun profil).
--   Diametrul si configuratiile = primele randuri reale (aer; apa daca exista). Fiecare pas ruleaza ca rolul authenticated cu JWT-ul
--   contului (ambele surse: request.jwt.claim.sub si request.jwt.claims), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
--   t_nou      oferta noua cu 2 tronsoane (calcule noi): calc_id = primul tronson, created_by = apelantul, calculele noi fara proiect, planificate;
--   t_cas      (r2) editarea cu versiunea citita (ordinea inversata) trece si creste versiunea; a doua „fereastra” cu versiunea veche = 40001;
--              editarea fara versiune = 22023; nimic schimbat la refuz; UPDATE direct (ecranul vechi) creste versiunea, cea trimisa e ignorata;
--   t_garda    (r2) INSERT / UPDATE / DELETE direct pe tronsoane ca utilizator Ofertare = 42501, nimic scris;
--   t_scos     (r2) calculul PROPRIU scos din oferta = sters; calculul ales (nepropriu) scos = pastrat; (r4) calculul propriu referit doar de
--              probe_log_executie (ON DELETE CASCADE) scos = pastrat, jurnalul neatins;
--   t_refuz    0 tronsoane / cheie necunoscuta in antet / acelasi calcul de doua ori / presiune peste maxim / alt fluid = 22023, nimic scris;
--   t_drepturi un cont fara Ofertare = 42501, nimic scris;
--   t_citire   un calcul de tronson 2 pornit in teren ramane vizibil contului Ofertare prin legatura; tabelul tronsoanelor se citeste;
--   t_contact  cu coloanele de contact (20261215b): se scriu doar daca sunt trimise; fara ele: 42703, nimic scris;
--   t_vechi    oferta scrisa ca ecranul vechi (INSERT direct cu calc_id, fara rand de tronson) se editeaza cu lista [calc_id];
--   t_owner    owner-ul salveaza o oferta noua (created_by = owner);
--   t_cascada  stergerea ofertei sterge tronsoanele ei.
-- FIXTURI: nu se creeaza profile / module; daca probe_oferte / probe_calcule au pe clona alte coloane NOT NULL fara implicit, pasul pica
--   (la fel ar pica RPC-ul din ecran) si se raporteaza.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE v_of uuid; v_ow uuid; v_dn bigint; v_cfg bigint; v_pmax numeric; v_apa bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270118a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270118a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_probe_oferta_salveaza(bigint, bigint, jsonb, jsonb)') IS NULL OR to_regclass('public.probe_oferta_tronsoane') IS NULL THEN
    RAISE EXCEPTION 't_nou FAIL: migrarea 20270118a nu e aplicata (RPC-ul / tabelul lipsesc)';
  END IF;
  SELECT u.profile_id INTO v_of FROM public.user_module_access u JOIN public.profiles p ON p.id = u.profile_id
   WHERE u.module = 'ofertare' AND p.is_owner IS NOT TRUE
   ORDER BY EXISTS (SELECT 1 FROM public.user_module_access t WHERE t.profile_id = u.profile_id AND t.module = 'probe_teren'), u.profile_id LIMIT 1;
  SELECT p.id INTO v_ow FROM public.profiles p WHERE p.is_owner ORDER BY p.id LIMIT 1;
  SELECT d.id INTO v_dn FROM public.probe_diametre d ORDER BY d.id LIMIT 1;
  SELECT g.id, g.presiune_max_bar INTO v_cfg, v_pmax FROM public.probe_configuratii g
   WHERE g.tip_fluid = 'aer' AND (g.presiune_max_bar IS NULL OR g.presiune_max_bar >= 1) ORDER BY g.id LIMIT 1;
  SELECT g.id INTO v_apa FROM public.probe_configuratii g WHERE g.tip_fluid = 'apa' ORDER BY g.id LIMIT 1;
  IF v_of IS NULL OR v_ow IS NULL OR v_dn IS NULL OR v_cfg IS NULL THEN
    RAISE EXCEPTION 't_nou FAIL: fixturi lipsa (cont ofertare %, owner %, diametru %, configuratie aer %)', v_of, v_ow, v_dn, v_cfg;
  END IF;
  PERFORM set_config('dry.of', v_of::text, true);
  PERFORM set_config('dry.ow', v_ow::text, true);
  PERFORM set_config('dry.dn', v_dn::text, true);
  PERFORM set_config('dry.cfg', v_cfg::text, true);
  PERFORM set_config('dry.pmax', coalesce(v_pmax::text, ''), true);
  PERFORM set_config('dry.apa', coalesce(v_apa::text, ''), true);
END $fix$;
CREATE FUNCTION pg_temp.rd_u(k text) RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT CASE k WHEN 'of' THEN current_setting('dry.of') WHEN 'ow' THEN current_setting('dry.ow')
                ELSE 'f0000000-0000-4000-8000-0000000118a9' END::uuid $f$;
-- devine contul k (rolul authenticated, ambele surse JWT), verificat; înapoi la postgres cu rd_postgres()
CREATE FUNCTION pg_temp.rd_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.rd_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.rd_u(k)
     OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'rd_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
  IF public.fn_are_acces_ofertare() IS DISTINCT FROM (k IN ('of', 'ow')) THEN
    RAISE EXCEPTION 'rd_ca: dreptul Ofertare al contului % nu e cel asteptat', k;
  END IF;
END $f$;
CREATE FUNCTION pg_temp.rd_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'rd_postgres: rol %', current_user; END IF;
END $f$;
-- antetul complet (lista albă a RPC-ului) și un calcul nou valid
CREATE FUNCTION pg_temp.rd_antet(nr text) RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_object('nr_oferta', nr, 'data_oferta', '2026-11-28', 'client', 'DRY CLIENT', 'localitate', 'DRY', 'distanta_km', 10,
    'transport_lei', 100, 'pistonare_lei', 0, 'uscare_lei', 0, 'calibrare_lei', 0, 'proba_lei', 900, 'stat_dispozitie_lei', 0, 'extra_lei', 0,
    'discount_pct', 0, 'inc_pistonare', false, 'inc_uscare', false, 'inc_calibrare', false, 'status', 'draft', 'observatii', 'DRY 20270118a') $f$;
CREATE FUNCTION pg_temp.rd_calc(lungime numeric, cfg bigint DEFAULT NULL, presiune numeric DEFAULT NULL, fluid text DEFAULT 'aer') RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_object('tip_fluid', fluid, 'dn_id', current_setting('dry.dn')::bigint, 'lungime_m', lungime,
    'presiune_bar', coalesce(presiune, least(6, coalesce(nullif(current_setting('dry.pmax'), '')::numeric, 6))),
    'config_id', coalesce(cfg, current_setting('dry.cfg')::bigint), 'v_conducta_mc', 1, 'durata_total_h', 1) $f$;
CREATE FUNCTION pg_temp.rd_salv(k text, p_id bigint, p_antet jsonb, p_tr jsonb, p_ver bigint) RETURNS bigint LANGUAGE plpgsql AS $f$
DECLARE v bigint;
BEGIN
  PERFORM pg_temp.rd_ca(k);
  v := public.fn_probe_oferta_salveaza(p_id, p_ver, p_antet, p_tr);
  PERFORM pg_temp.rd_postgres();
  RETURN v;
END $f$;
CREATE FUNCTION pg_temp.rd_tr(p_id bigint) RETURNS bigint[] LANGUAGE sql STABLE AS $f$
  SELECT array_agg(t.calc_id ORDER BY t.ordine) FROM public.probe_oferta_tronsoane t WHERE t.oferta_id = p_id $f$;
CREATE FUNCTION pg_temp.rd_ver(p_id bigint) RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT o.versiune FROM public.probe_oferte o WHERE o.id = p_id $f$;
CREATE FUNCTION pg_temp.rd_numar() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT (SELECT count(*) FROM public.probe_calcule)::text || '/' || (SELECT count(*) FROM public.probe_oferte)::text || '/'
         || (SELECT count(*) FROM public.probe_oferta_tronsoane)::text || '/' || (SELECT coalesce(sum(versiune), 0) FROM public.probe_oferte)::text $f$;
GRANT EXECUTE ON FUNCTION pg_temp.rd_u(text), pg_temp.rd_ca(text), pg_temp.rd_postgres(), pg_temp.rd_antet(text),
  pg_temp.rd_calc(numeric, bigint, numeric, text), pg_temp.rd_salv(text, bigint, jsonb, jsonb, bigint) TO authenticated;

-- ── t_nou ──
DO $t$
DECLARE v bigint; v_c bigint[]; v_rau text;
BEGIN
  v := pg_temp.rd_salv('of', NULL, pg_temp.rd_antet('DRY-20270118a-1'),
         jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(1000), 'eticheta', 'DRY T1'), jsonb_build_object('calc_nou', pg_temp.rd_calc(800))), NULL);
  v_c := pg_temp.rd_tr(v);
  IF cardinality(v_c) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 't_nou FAIL: tronsoane %', v_c; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.probe_oferte o WHERE o.id = v AND o.calc_id = v_c[1] AND o.created_by = pg_temp.rd_u('of') AND o.nr_oferta = 'DRY-20270118a-1') THEN
    RAISE EXCEPTION 't_nou FAIL: antetul (calc_id = primul tronson, created_by = apelantul)';
  END IF;
  SELECT string_agg(t.ordine::text || ':' || coalesce(t.eticheta, '-') || ':' || c.lungime_m::text || ':' || coalesce(c.proiect_id::text, '-') || ':' || c.status
                    || ':' || coalesce(c.created_by::text, '-'), ', ' ORDER BY t.ordine) INTO v_rau
    FROM public.probe_oferta_tronsoane t JOIN public.probe_calcule c ON c.id = t.calc_id WHERE t.oferta_id = v;
  IF v_rau IS DISTINCT FROM '1:DRY T1:1000:-:planificata:' || pg_temp.rd_u('of') || ', 2:-:800:-:planificata:' || pg_temp.rd_u('of') THEN
    RAISE EXCEPTION 't_nou FAIL: %', v_rau;
  END IF;
  PERFORM set_config('dry.o1', v::text, true);
  RAISE NOTICE 'DRY 20270118a t_nou OK';
END $t$;

-- ── t_cas ── (r2: CAS pe versiunea ofertei; două „ferestre” succesive cu aceeași versiune citită)
DO $t$
DECLARE v bigint := current_setting('dry.o1')::bigint; v_c bigint[]; v_n text; v_ver bigint; v_u bigint;
BEGIN
  v_c := pg_temp.rd_tr(v);
  v_ver := pg_temp.rd_ver(v);
  IF v_ver IS DISTINCT FROM 1 THEN RAISE EXCEPTION 't_cas FAIL: oferta noua are versiunea %', v_ver; END IF;
  -- fereastra B salvează cu versiunea citită (ordinea inversată) → versiunea 2
  PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-1'),
            jsonb_build_array(jsonb_build_object('calc_id', v_c[2]), jsonb_build_object('calc_id', v_c[1])), v_ver);
  IF pg_temp.rd_tr(v) IS DISTINCT FROM ARRAY[v_c[2], v_c[1]] OR pg_temp.rd_ver(v) IS DISTINCT FROM 2
     OR NOT EXISTS (SELECT 1 FROM public.probe_oferte o WHERE o.id = v AND o.calc_id = v_c[2] AND o.created_by = pg_temp.rd_u('of')) THEN
    RAISE EXCEPTION 't_cas FAIL: editarea cu versiunea citita (%, versiunea %)', pg_temp.rd_tr(v), pg_temp.rd_ver(v);
  END IF;
  v_n := pg_temp.rd_numar();
  -- fereastra A, deschisă odată cu B (versiunea 1), salvează altceva = 40001, nimic scris
  BEGIN
    PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-1') || jsonb_build_object('status', 'trimisa'),
              jsonb_build_array(jsonb_build_object('calc_id', v_c[2], 'eticheta', 'DRY A'), jsonb_build_object('calc_id', v_c[1])), v_ver);
    RAISE EXCEPTION 't_cas FAIL: versiunea veche acceptata';
  EXCEPTION WHEN serialization_failure THEN PERFORM pg_temp.rd_postgres();
  END;
  BEGIN
    PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-1'), jsonb_build_array(jsonb_build_object('calc_id', v_c[1])), NULL);
    RAISE EXCEPTION 't_cas FAIL: editare fara versiune acceptata';
  EXCEPTION WHEN invalid_parameter_value THEN PERFORM pg_temp.rd_postgres();
  END;
  IF pg_temp.rd_numar() IS DISTINCT FROM v_n OR pg_temp.rd_tr(v) IS DISTINCT FROM ARRAY[v_c[2], v_c[1]] OR pg_temp.rd_ver(v) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 't_cas FAIL: refuzul a scris';
  END IF;
  -- UPDATE direct (ecranul vechi / lista), cu o versiune trimisă: ignorată, versiunea crește cu 1
  PERFORM pg_temp.rd_ca('of');
  UPDATE public.probe_oferte SET observatii = 'DRY vechi', versiune = 1 WHERE id = v RETURNING versiune INTO v_u;
  PERFORM pg_temp.rd_postgres();
  IF v_u IS DISTINCT FROM 3 THEN RAISE EXCEPTION 't_cas FAIL: UPDATE direct a dat versiunea % (asteptat 3)', v_u; END IF;
  RAISE NOTICE 'DRY 20270118a t_cas OK';
END $t$;

-- ── t_garda ── (r2: scrierea directă pe tronsoane, fără să scrii oferta în aceeași tranzacție = 42501). Dry-run-ul e O tranzacție, iar ofertele
--   create aici AU fost scrise în ea (garda le permite, ca RPC-ului) → proba folosește o ofertă CONFIRMATĂ înainte (cea mai mică, cu tronsoane);
--   orice scriere ar fi oricum anulată de ROLLBACK-ul final, iar garda o refuză înainte.
DO $t$
DECLARE v bigint; v_c bigint[]; v_n text := pg_temp.rd_numar(); r record;
BEGIN
  SELECT min(t.oferta_id) INTO v FROM public.probe_oferta_tronsoane t JOIN public.probe_oferte o ON o.id = t.oferta_id
   WHERE o.nr_oferta NOT LIKE 'DRY-20270118a-%';
  IF v IS NULL THEN RAISE EXCEPTION 't_garda FAIL: nicio oferta preexistenta cu tronsoane (backfill-ul ar fi trebuit sa le creeze)'; END IF;
  v_c := pg_temp.rd_tr(v);
  FOR r IN SELECT * FROM (VALUES
      ('INSERT', format('INSERT INTO public.probe_oferta_tronsoane (oferta_id, calc_id, ordine) VALUES (%s, %s, 9)', v, v_c[1])),
      ('UPDATE eticheta', format('UPDATE public.probe_oferta_tronsoane SET eticheta = %L WHERE oferta_id = %s', 'DRY X', v)),
      ('UPDATE calc_propriu', format('UPDATE public.probe_oferta_tronsoane SET calc_propriu = NOT calc_propriu WHERE oferta_id = %s', v)),
      ('DELETE', format('DELETE FROM public.probe_oferta_tronsoane WHERE oferta_id = %s', v))
    ) x(ce, q) LOOP
    BEGIN
      PERFORM pg_temp.rd_ca('of');
      EXECUTE r.q;
      RAISE EXCEPTION 't_garda FAIL: % direct acceptat', r.ce;
    EXCEPTION WHEN insufficient_privilege THEN
      PERFORM pg_temp.rd_postgres();
      IF SQLERRM NOT LIKE '%tronsoanele se scriu doar prin salvarea ofertei%' THEN
        RAISE EXCEPTION 't_garda FAIL: % refuzat din alt motiv: %', r.ce, SQLERRM;
      END IF;
    END;
  END LOOP;
  IF pg_temp.rd_numar() IS DISTINCT FROM v_n THEN RAISE EXCEPTION 't_garda FAIL: o scriere directa a ramas'; END IF;
  RAISE NOTICE 'DRY 20270118a t_garda OK';
END $t$;

-- ── t_scos ── (r2: calculul PROPRIU scos = șters; calculul ales, nepropriu, scos = păstrat)
DO $t$
DECLARE v bigint; v_c bigint[]; k bigint;
BEGIN
  -- un calcul ales (nu propriu acestei oferte): calculul tronsonului 1 al ofertei dry.o1
  k := (pg_temp.rd_tr(current_setting('dry.o1')::bigint))[1];
  v := pg_temp.rd_salv('of', NULL, pg_temp.rd_antet('DRY-20270118a-S'),
         jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(70)), jsonb_build_object('calc_nou', pg_temp.rd_calc(80)),
                           jsonb_build_object('calc_id', k)), NULL);
  v_c := pg_temp.rd_tr(v);
  IF (SELECT string_agg(t.calc_propriu::text, ',' ORDER BY t.ordine) FROM public.probe_oferta_tronsoane t WHERE t.oferta_id = v) IS DISTINCT FROM 'true,true,false' THEN
    RAISE EXCEPTION 't_scos FAIL: calc_propriu la creare';
  END IF;
  -- scoate al doilea calcul nou (propriu) și calculul ales
  PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-S'), jsonb_build_array(jsonb_build_object('calc_id', v_c[1])), pg_temp.rd_ver(v));
  IF pg_temp.rd_tr(v) IS DISTINCT FROM ARRAY[v_c[1]] OR EXISTS (SELECT 1 FROM public.probe_calcule WHERE id = v_c[2])
     OR NOT EXISTS (SELECT 1 FROM public.probe_calcule WHERE id = k) THEN
    RAISE EXCEPTION 't_scos FAIL: propriul scos % (asteptat sters), alesul % (asteptat pastrat)', v_c[2], k;
  END IF;
  -- (r4) un calcul propriu referit DOAR de jurnalul de execuție (cheia lui e ON DELETE CASCADE): scos din ofertă = PĂSTRAT, jurnalul neatins.
  --   Rândul de jurnal se scrie ca postgres (= proprietarul lui probe_teren_scrie, ca garda jurnalului), cu coloanele INSERT-ului din probe_teren_scrie.
  v := pg_temp.rd_salv('of', NULL, pg_temp.rd_antet('DRY-20270118a-S2'),
         jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(90)), jsonb_build_object('calc_nou', pg_temp.rd_calc(95))), NULL);
  v_c := pg_temp.rd_tr(v);
  INSERT INTO public.probe_log_executie (calc_id, ora_citire, presiune_citita_bar, intarziata, cheie, creat_de, operator_id, observatii)
    VALUES (v_c[2], now(), 1, false, 'DRY-20270118a-' || v_c[2], pg_temp.rd_u('of'), pg_temp.rd_u('of'), 'DRY 20270118a') RETURNING id INTO k;
  PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-S2'), jsonb_build_array(jsonb_build_object('calc_id', v_c[1])), pg_temp.rd_ver(v));
  IF pg_temp.rd_tr(v) IS DISTINCT FROM ARRAY[v_c[1]] OR NOT EXISTS (SELECT 1 FROM public.probe_calcule WHERE id = v_c[2])
     OR NOT EXISTS (SELECT 1 FROM public.probe_log_executie WHERE id = k AND calc_id = v_c[2]) THEN
    RAISE EXCEPTION 't_scos FAIL: calculul % referit doar de jurnal (asteptat pastrat, jurnalul % neatins)', v_c[2], k;
  END IF;
  RAISE NOTICE 'DRY 20270118a t_scos OK';
END $t$;
-- ── t_refuz ──
DO $t$
DECLARE r record; v_n text := pg_temp.rd_numar(); v_pmax numeric := nullif(current_setting('dry.pmax'), '')::numeric;
  v_apa bigint := nullif(current_setting('dry.apa'), '')::bigint; v_c bigint[] := pg_temp.rd_tr(current_setting('dry.o1')::bigint);
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('0 tronsoane', pg_temp.rd_antet('DRY-R'), '[]'::jsonb),
      ('cheie necunoscuta in antet', pg_temp.rd_antet('DRY-R') || jsonb_build_object('created_by', pg_temp.rd_u('ow')), jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10)))),
      ('acelasi calcul de doua ori', pg_temp.rd_antet('DRY-R'), jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10)), jsonb_build_object('calc_id', v_c[1]), jsonb_build_object('calc_id', v_c[1]))),
      ('presiune peste maxim', pg_temp.rd_antet('DRY-R'), CASE WHEN v_pmax IS NULL THEN NULL ELSE jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10)), jsonb_build_object('calc_nou', pg_temp.rd_calc(10, NULL, v_pmax + 1))) END),
      ('configuratie de alt fluid', pg_temp.rd_antet('DRY-R'), CASE WHEN v_apa IS NULL THEN NULL ELSE jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10)), jsonb_build_object('calc_nou', pg_temp.rd_calc(10, v_apa))) END)
    ) v(ce, antet, tr) WHERE v.tr IS NOT NULL LOOP
    BEGIN
      PERFORM pg_temp.rd_salv('of', NULL, r.antet, r.tr, NULL);
      RAISE EXCEPTION 't_refuz FAIL: % acceptat', r.ce;
    EXCEPTION WHEN invalid_parameter_value THEN PERFORM pg_temp.rd_postgres();
    END;
  END LOOP;
  IF pg_temp.rd_numar() IS DISTINCT FROM v_n THEN RAISE EXCEPTION 't_refuz FAIL: un refuz a scris (% -> %)', v_n, pg_temp.rd_numar(); END IF;
  RAISE NOTICE 'DRY 20270118a t_refuz OK';
END $t$;

-- ── t_drepturi ──
DO $t$
DECLARE v_n text := pg_temp.rd_numar();
BEGIN
  BEGIN
    PERFORM pg_temp.rd_salv('nimic', NULL, pg_temp.rd_antet('DRY-D'), jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10))), NULL);
    RAISE EXCEPTION 't_drepturi FAIL: cont fara Ofertare a salvat';
  EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
  END;
  IF pg_temp.rd_numar() IS DISTINCT FROM v_n THEN RAISE EXCEPTION 't_drepturi FAIL: refuzul a scris'; END IF;
  RAISE NOTICE 'DRY 20270118a t_drepturi OK';
END $t$;

-- ── t_citire ──
DO $t$
DECLARE v bigint := current_setting('dry.o1')::bigint; v_c bigint[] := pg_temp.rd_tr(v); v_n integer; v_t integer;
BEGIN
  -- tronsonul 2 (nu e probe_oferte.calc_id) pornit în teren: ca postgres, doar starea
  UPDATE public.probe_calcule SET status = 'in_executie' WHERE id = v_c[2];
  IF NOT FOUND THEN RAISE EXCEPTION 't_citire FAIL: calculul tronsonului 2 nu s-a putut porni'; END IF;
  PERFORM pg_temp.rd_ca('of');
  SELECT count(*) INTO v_n FROM public.probe_calcule c WHERE c.id = ANY (v_c);
  SELECT count(*) INTO v_t FROM public.probe_oferta_tronsoane t WHERE t.oferta_id = v;
  PERFORM pg_temp.rd_postgres();
  IF v_n <> 2 OR v_t <> 2 THEN RAISE EXCEPTION 't_citire FAIL: contul Ofertare vede % calcule / % tronsoane (asteptat 2 / 2)', v_n, v_t; END IF;
  RAISE NOTICE 'DRY 20270118a t_citire OK';
END $t$;

-- ── t_contact ──
DO $t$
DECLARE v bigint; v_n text; v_are boolean;
BEGIN
  v_are := (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.probe_oferte'::regclass AND NOT attisdropped
             AND attname IN ('client_contact_nume', 'client_contact_telefon', 'client_contact_email')) = 3;
  IF v_are THEN
    v := pg_temp.rd_salv('of', NULL, pg_temp.rd_antet('DRY-20270118a-C') || jsonb_build_object('client_contact_nume', 'DRY NUME', 'client_contact_telefon', '0000',
           'client_contact_email', 'dry@example.invalid'), jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10))), NULL);
    PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-C'), jsonb_build_array(jsonb_build_object('calc_id', (pg_temp.rd_tr(v))[1])), pg_temp.rd_ver(v));
    EXECUTE 'SELECT count(*) = 1 FROM public.probe_oferte WHERE id = $1 AND client_contact_nume = ''DRY NUME'' AND client_contact_telefon = ''0000'' AND client_contact_email = ''dry@example.invalid'''
      INTO v_are USING v;
    IF NOT v_are THEN RAISE EXCEPTION 't_contact FAIL: contactul nu s-a scris sau a fost sters de o editare fara contact'; END IF;
    RAISE NOTICE 'DRY 20270118a t_contact OK (coloane prezente)';
  ELSE
    v_n := pg_temp.rd_numar();
    BEGIN
      PERFORM pg_temp.rd_salv('of', NULL, pg_temp.rd_antet('DRY-20270118a-C') || jsonb_build_object('client_contact_nume', 'DRY NUME'),
                jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(10))), NULL);
      RAISE EXCEPTION 't_contact FAIL: contact acceptat fara coloane';
    EXCEPTION WHEN undefined_column THEN PERFORM pg_temp.rd_postgres();
    END;
    IF pg_temp.rd_numar() IS DISTINCT FROM v_n THEN RAISE EXCEPTION 't_contact FAIL: refuzul a scris'; END IF;
    RAISE NOTICE 'DRY 20270118a t_contact OK (coloane lipsa)';
  END IF;
END $t$;

-- ── t_vechi ──
DO $t$
DECLARE k bigint; v bigint;
BEGIN
  PERFORM pg_temp.rd_ca('of');
  INSERT INTO public.probe_calcule (tip_fluid, dn_id, lungime_m, presiune_bar, config_id, v_conducta_mc, durata_total_h, status, created_by)
    VALUES ('aer', current_setting('dry.dn')::bigint, 50, (pg_temp.rd_calc(50) ->> 'presiune_bar')::numeric, current_setting('dry.cfg')::bigint, 1, 1, 'planificata', auth.uid())
    RETURNING id INTO k;
  INSERT INTO public.probe_oferte (calc_id, nr_oferta, data_oferta, client, status, created_by) VALUES (k, 'DRY-20270118a-V', DATE '2026-11-28', 'DRY VECHI', 'draft', auth.uid())
    RETURNING id INTO v;
  PERFORM pg_temp.rd_postgres();
  IF pg_temp.rd_tr(v) IS NOT NULL THEN RAISE EXCEPTION 't_vechi FAIL: oferta scrisa direct are deja tronsoane'; END IF;
  PERFORM pg_temp.rd_salv('of', v, pg_temp.rd_antet('DRY-20270118a-V'),
            jsonb_build_array(jsonb_build_object('calc_id', k), jsonb_build_object('calc_nou', pg_temp.rd_calc(20))), pg_temp.rd_ver(v));
  IF cardinality(pg_temp.rd_tr(v)) IS DISTINCT FROM 2 OR (pg_temp.rd_tr(v))[1] IS DISTINCT FROM k THEN RAISE EXCEPTION 't_vechi FAIL: %', pg_temp.rd_tr(v); END IF;
  RAISE NOTICE 'DRY 20270118a t_vechi OK';
END $t$;

-- ── t_owner ──
DO $t$
DECLARE v bigint;
BEGIN
  v := pg_temp.rd_salv('ow', NULL, pg_temp.rd_antet('DRY-20270118a-O'), jsonb_build_array(jsonb_build_object('calc_nou', pg_temp.rd_calc(30))), NULL);
  IF NOT EXISTS (SELECT 1 FROM public.probe_oferte o WHERE o.id = v AND o.created_by = pg_temp.rd_u('ow') AND o.calc_id = (pg_temp.rd_tr(v))[1]) THEN
    RAISE EXCEPTION 't_owner FAIL';
  END IF;
  RAISE NOTICE 'DRY 20270118a t_owner OK';
END $t$;

-- ── t_cascada ──
DO $t$
DECLARE v bigint := current_setting('dry.o1')::bigint;
BEGIN
  DELETE FROM public.probe_oferte WHERE id = v;
  IF pg_temp.rd_tr(v) IS NOT NULL THEN RAISE EXCEPTION 't_cascada FAIL: tronsoanele au ramas'; END IF;
  RAISE NOTICE 'DRY 20270118a t_cascada OK';
END $t$;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270118a TOTUL OK'; END $t$;
ROLLBACK;
