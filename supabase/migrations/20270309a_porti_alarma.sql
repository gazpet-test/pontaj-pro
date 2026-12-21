-- Version 20270309120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (fara plafon; garda portilor din runda 21 activa la livrare).
-- 20270309a — Porti: ALARMA (refacerea PR #1378 pe runnerul actual). Ce adauga:
--   * porti_stare: o linie pe poarta (verde / rosu / eroare / absenta, lipsurile, verificat_la, rosu_din) si porti_jurnal: tranzitiile
--     (schimbare de stare sau de lipsuri), doar adaugare. RLS activ, FARA niciun drept pentru anon / authenticated / service_role;
--   * fn_porti_evalueaza(): evaluarea portilor, cu corpul IDENTIC (octet cu octet) cu cel al garzii din runner
--     (scripts/livrare_porti.sh, PORTI_EVAL_CORP; testul de paritate src/portiGarda.test.js): porțile = functiile public.fn_<modul>_porti
--     [_x]_lipsa[_y]() descoperite in catalog (aceeasi regula ca la livrare, L19). INVOKER, fara EXECUTE pentru clienti;
--   * fn_porti_verifica(): evalueaza si scrie starea + jurnalul. INVOKER, doar postgres (pentru verificarea periodica);
--   * fn_porti_alerte() + v_porti_alerte: ce vede owner-ul in Administrator -> Alerte (sursa „Porti de siguranta”): portile care nu sunt
--     verzi si „verificarea nu ruleaza” cand ultima verificare are peste 2 ore sau n-a existat niciuna. DEFINER, doar owner (fn_sms_e_owner).
--   NU programeaza nimic (pg_cron neatins): pornirea verificarii periodice e un pas separat, cu acordul owner-ului
--   (docs/automatizari/PORTI_ALARMA.md). Pana atunci alerta arata „verificarea nu ruleaza” (necunoscut != verde, L18).
-- Ordinea lock-urilor (L06), in fn_porti_verifica: lock consultativ 'gazpet.porti_verifica' -> randurile porti_stare FOR UPDATE ORDER BY
--   functie -> INSERT / UPDATE porti_stare -> INSERT porti_jurnal. Singurul scriitor e postgres.
-- Revenire: supabase/revenire/20270309a_porti_alarma_ROLLBACK.sql (refuza daca exista stare / jurnal sau o programare pg_cron).
DO $start$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309a_porti_alarma:' || txid_current() THEN
    RAISE EXCEPTION '20270309a: garda start invalida (se livreaza doar prin scripts/livrare_migrare.sh, ca postgres)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309a: izolarea trebuie sa fie READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  IF to_regclass('public.porti_stare') IS NOT NULL OR to_regclass('public.porti_jurnal') IS NOT NULL OR to_regclass('public.v_porti_alerte') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                   AND p.proname IN ('fn_porti_evalueaza', 'fn_porti_verifica', 'fn_porti_alerte')) THEN
    RAISE EXCEPTION '20270309a: obiectele alarmei portilor exista deja';
  END IF;
  -- verificarea de owner folosita de fn_porti_alerte: exact cea din 20261130a (md5 fara CR, ca in 20261130d)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sms_e_owner()') AND p.prosecdef
                   AND md5(replace(p.prosrc, chr(13), '')) = '4ea29d605a2a8b491594f9d43da7385c'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']::text[] AND pg_get_userbyid(p.proowner) = 'postgres') THEN
    RAISE EXCEPTION '20270309a: public.fn_sms_e_owner() difera de 20261130a';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270309a: rolurile anon / authenticated / service_role lipsesc';
  END IF;
END $start$;

CREATE TABLE public.porti_stare (
  functie text PRIMARY KEY,
  stare text NOT NULL,
  lipsuri text[] NOT NULL,
  verificat_la timestamptz NOT NULL,
  rosu_din timestamptz,
  CONSTRAINT porti_stare_functie_ck CHECK (functie ~ '^fn_[a-z0-9]+_porti(_[a-z0-9]+)?_lipsa(_[a-z0-9]+)?$'),
  CONSTRAINT porti_stare_stare_ck CHECK (stare IN ('verde', 'rosu', 'eroare', 'absenta')),
  CONSTRAINT porti_stare_rosu_din_ck CHECK ((stare = 'verde') = (rosu_din IS NULL)),
  CONSTRAINT porti_stare_lipsuri_ck CHECK ((stare = 'verde') = (cardinality(lipsuri) = 0) AND array_position(lipsuri, NULL) IS NULL)
);
COMMENT ON TABLE public.porti_stare IS 'Porti: ultima stare a fiecarei porti (fn_<modul>_porti[_x]_lipsa[_y]()), scrisa DOAR de fn_porti_verifica (postgres). rosu_din = prima verificare care a gasit poarta ne-verde (nu momentul exact al defectului). Citita de owner prin fn_porti_alerte / v_porti_alerte. 20270309a.';
CREATE TABLE public.porti_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  functie text NOT NULL,
  stare_veche text,
  stare_noua text NOT NULL,
  lipsuri text[] NOT NULL,
  la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT porti_jurnal_stari_ck CHECK (stare_noua IN ('verde', 'rosu', 'eroare', 'absenta')
                                        AND (stare_veche IS NULL OR stare_veche IN ('verde', 'rosu', 'eroare', 'absenta')))
);
COMMENT ON TABLE public.porti_jurnal IS 'Porti: tranzitiile (schimbare de stare sau de lipsuri; prima verificare verde a unei porti noi nu se noteaza), scrise DOAR de fn_porti_verifica. 20270309a.';
ALTER TABLE public.porti_stare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.porti_jurnal ENABLE ROW LEVEL SECURITY;
-- privilegiile implicite Supabase dau drepturi pe obiecte noi: se scot explicit (fara politici: clientii nu vad nimic direct)
REVOKE ALL ON TABLE public.porti_stare, public.porti_jurnal FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_porti_evalueaza() RETURNS TABLE (functie text, element text)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE r record; v text[];
BEGIN
  FOR r IN SELECT p.proname::text AS n, count(*) AS k,
                  bool_and(p.pronargs = 0 AND p.prokind = 'f' AND NOT p.proretset AND p.prorettype = 'text[]'::regtype
                           AND p.provolatile IN ('s', 'i')) AS forma
             FROM pg_catalog.pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_[a-z0-9]+_porti(_[a-z0-9]+)?_lipsa(_[a-z0-9]+)?$'
            GROUP BY p.proname ORDER BY p.proname COLLATE "C"
  LOOP
    functie := r.n;
    element := 'PORTI_GARDA:prezenta'; RETURN NEXT;
    IF r.k <> 1 OR NOT r.forma THEN
      element := 'PORTI_GARDA:forma neasteptata (' || r.k || ' functii cu acest nume; ceruta: una, fara argumente, STABLE, intoarce text[])';
      RETURN NEXT; CONTINUE;
    END IF;
    BEGIN
      EXECUTE format('SELECT public.%I()', r.n) INTO v;
    EXCEPTION WHEN OTHERS THEN
      element := 'PORTI_GARDA:eroare ' || SQLSTATE; RETURN NEXT; CONTINUE;
    END;
    IF v IS NULL THEN element := 'PORTI_GARDA:rezultat NULL'; RETURN NEXT; CONTINUE; END IF;
    FOR element IN SELECT DISTINCT coalesce(x.e, 'PORTI_GARDA:element NULL') FROM unnest(v) AS x(e) LOOP
      RETURN NEXT;
    END LOOP;
  END LOOP;
END
$fn$;
COMMENT ON FUNCTION public.fn_porti_evalueaza() IS 'Porti: evaluarea tuturor portilor (functie, element): PORTI_GARDA:prezenta + lipsurile, sau marcajele forma / eroare / NULL. Corpul = PORTI_EVAL_CORP din scripts/livrare_porti.sh (garda runnerului). Doar citire. 20270309a.';

CREATE FUNCTION public.fn_porti_verifica() RETURNS TABLE (functie text, stare text, schimbat boolean)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
#variable_conflict use_column
DECLARE r record; v_acum timestamptz := pg_catalog.clock_timestamp(); v_veche text; v_lips text[]; v_din timestamptz; v_jur boolean;
BEGIN
  -- ordinea lock-urilor: consultativ -> porti_stare (FOR UPDATE, ORDER BY functie) -> scrieri porti_stare -> porti_jurnal
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('gazpet.porti_verifica'));
  PERFORM 1 FROM public.porti_stare s ORDER BY s.functie FOR UPDATE;
  FOR r IN
    WITH e AS (SELECT f.functie AS fu, f.element AS el FROM public.fn_porti_evalueaza() f),
    g AS (SELECT e.fu,
                 bool_or(starts_with(e.el, 'PORTI_GARDA:eroare ') OR starts_with(e.el, 'PORTI_GARDA:forma neasteptata')) AS err,
                 coalesce(array_agg(e.el ORDER BY e.el COLLATE "C") FILTER (WHERE e.el <> 'PORTI_GARDA:prezenta'), '{}'::text[]) AS li
            FROM e GROUP BY e.fu)
    SELECT g.fu AS f, CASE WHEN g.err THEN 'eroare' WHEN cardinality(g.li) > 0 THEN 'rosu' ELSE 'verde' END AS st, g.li AS l FROM g
    UNION ALL
    SELECT s.functie, 'absenta', ARRAY['PORTI_GARDA:functia portii a disparut']::text[] FROM public.porti_stare s
     WHERE NOT EXISTS (SELECT 1 FROM g WHERE g.fu = s.functie)
    ORDER BY 1
  LOOP
    v_veche := NULL; v_lips := NULL; v_din := NULL;
    SELECT s.stare, s.lipsuri, s.rosu_din INTO v_veche, v_lips, v_din FROM public.porti_stare s WHERE s.functie = r.f;
    IF r.st = 'verde' THEN v_din := NULL; ELSIF v_veche IS NULL OR v_veche = 'verde' THEN v_din := v_acum; END IF;
    INSERT INTO public.porti_stare AS s (functie, stare, lipsuri, verificat_la, rosu_din) VALUES (r.f, r.st, r.l, v_acum, v_din)
      ON CONFLICT ON CONSTRAINT porti_stare_pkey
      DO UPDATE SET stare = EXCLUDED.stare, lipsuri = EXCLUDED.lipsuri, verificat_la = EXCLUDED.verificat_la, rosu_din = EXCLUDED.rosu_din;
    v_jur := (v_veche IS DISTINCT FROM r.st OR v_lips IS DISTINCT FROM r.l) AND NOT (v_veche IS NULL AND r.st = 'verde');
    IF v_jur THEN
      INSERT INTO public.porti_jurnal (functie, stare_veche, stare_noua, lipsuri) VALUES (r.f, v_veche, r.st, r.l);
    END IF;
    functie := r.f; stare := r.st; schimbat := v_jur; RETURN NEXT;
  END LOOP;
END
$fn$;
COMMENT ON FUNCTION public.fn_porti_verifica() IS 'Porti: evalueaza portile (fn_porti_evalueaza) si scrie porti_stare + porti_jurnal (tranzitiile). INVOKER, doar postgres: pentru verificarea periodica (NEPROGRAMATA in 20270309a; pornirea e un pas separat cu acordul owner-ului). Nu trimite nimic. 20270309a.';

CREATE FUNCTION public.fn_porti_alerte() RETURNS TABLE (functie text, stare text, lipsuri text[], rosu_din timestamptz, verificat_la timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
#variable_conflict use_column
BEGIN
  IF NOT public.fn_sms_e_owner() THEN
    RAISE EXCEPTION 'porti: doar owner-ul vede alarma portilor' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.functie, s.stare, s.lipsuri, s.rosu_din, s.verificat_la FROM public.porti_stare s WHERE s.stare <> 'verde'
    UNION ALL
    SELECT 'verificarea_portilor'::text, 'neverificat'::text, '{}'::text[], NULL::timestamptz, max(s.verificat_la) FROM public.porti_stare s
    HAVING max(s.verificat_la) IS NULL OR max(s.verificat_la) < pg_catalog.now() - interval '2 hours';
END
$fn$;
COMMENT ON FUNCTION public.fn_porti_alerte() IS 'Porti (owner): portile care nu sunt verzi + un rand „neverificat” cand ultima verificare are peste 2 ore sau nu exista. VOLATILE ca vederea v_porti_alerte sa o evalueze mereu (42501 pentru non-owner). Administrator -> Alerte. 20270309a.';

-- privilegiile implicite Supabase dau EXECUTE pe functii noi: se scot explicit, apoi exact cine trebuie
REVOKE ALL ON FUNCTION public.fn_porti_evalueaza(), public.fn_porti_verifica(), public.fn_porti_alerte() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_porti_alerte() TO authenticated;

CREATE VIEW public.v_porti_alerte WITH (security_invoker = on) AS
SELECT a.functie AS id, a.functie, a.stare, a.lipsuri, a.rosu_din, a.verificat_la FROM public.fn_porti_alerte() a;
COMMENT ON VIEW public.v_porti_alerte IS 'Porti: alarma portilor pentru Administrator -> Alerte (doar owner; fn_porti_alerte VOLATILE, 42501 altfel). security_invoker. 20270309a.';
REVOKE ALL ON public.v_porti_alerte FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_porti_alerte TO authenticated;

DO $post$
DECLARE v_o regprocedure; t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['public.porti_stare', 'public.porti_jurnal'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = t::regclass)
       OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) a(r),
                                unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(d)
                   WHERE has_table_privilege(a.r, t, p.d))
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = t::regclass) THEN
      RAISE EXCEPTION '20270309a: % nu e exact cum trebuie (RLS activ, fara politici, fara drepturi pentru clienti)', t;
    END IF;
  END LOOP;
  IF (SELECT reloptions FROM pg_class WHERE oid = 'public.v_porti_alerte'::regclass) IS DISTINCT FROM ARRAY['security_invoker=on']::text[]
     OR has_table_privilege('anon', 'public.v_porti_alerte', 'SELECT') OR has_table_privilege('service_role', 'public.v_porti_alerte', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_porti_alerte', 'SELECT')
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(d)
                 WHERE has_table_privilege('authenticated', 'public.v_porti_alerte', p.d)) THEN
    RAISE EXCEPTION '20270309a: vederea v_porti_alerte nu e exact cea asteptata (security_invoker, doar SELECT pentru authenticated)';
  END IF;
  -- drepturile de executie se verifica pe rand (has_function_privilege cu mai multe drepturi = oricare)
  FOREACH v_o IN ARRAY ARRAY['public.fn_porti_evalueaza()', 'public.fn_porti_verifica()', 'public.fn_porti_alerte()']::regprocedure[] LOOP
    IF has_function_privilege('anon', v_o, 'EXECUTE') OR has_function_privilege('service_role', v_o, 'EXECUTE')
       OR has_function_privilege('authenticated', v_o, 'EXECUTE') IS DISTINCT FROM (v_o = 'public.fn_porti_alerte()'::regprocedure)
       OR pg_get_userbyid((SELECT p.proowner FROM pg_proc p WHERE p.oid = v_o)) IS DISTINCT FROM 'postgres'
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_o) IS DISTINCT FROM (v_o = 'public.fn_porti_alerte()'::regprocedure) THEN
      RAISE EXCEPTION '20270309a: % nu are exact drepturile / proprietarul / modul asteptat', v_o;
    END IF;
  END LOOP;
  -- corpurile exacte (md5 fara CR; aceleasi valori in revenire si in src/portiGarda.test.js)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_evalueaza()'::regprocedure) IS DISTINCT FROM '9dffa2b396cfd06a0a131e16c795b22a'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_verifica()'::regprocedure) IS DISTINCT FROM '16d44e934e113a9fdea57ce60e08e8da'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_alerte()'::regprocedure) IS DISTINCT FROM '659651d9a45861e72be52e6adec07463' THEN
    RAISE EXCEPTION '20270309a: corpurile functiilor nu sunt cele revizuite';
  END IF;
  IF EXISTS (SELECT 1 FROM public.porti_stare) OR EXISTS (SELECT 1 FROM public.porti_jurnal) THEN
    RAISE EXCEPTION '20270309a: tabelele noi trebuie sa fie goale la livrare';
  END IF;
END $post$;
