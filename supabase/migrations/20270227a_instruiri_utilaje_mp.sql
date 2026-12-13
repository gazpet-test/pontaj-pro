-- Version 20270227120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale 20270227a_instruiri_utilaje_mp.l15.tsv
--   (manifestul .l15.tsv îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5).
-- 20270227a_instruiri_utilaje_mp — Instruiri zilnice: MP-ul alocă / mută / eliberează singur utilajele proiectului lui din fila „🦺 Instruiri zilnice” (decizia Răzvan 13.12.2026, varianta A).
-- Ce face (o tranzacție):
--   1. public.logistica_alocari_jurnal: jurnal al acțiunilor pe alocări (cine, când, ce, ce alocări vechi s-au închis). Scriere DOAR prin RPC-urile de mai jos; citire pentru orice cont logat.
--      NU modifică structura public.logistica_alocari (marcajul „pusă / mutată / eliberată de MP, cine, când” se scrie în coloanele de text existente observatii_aprobare / observatii_finalizare
--      ȘI în jurnal).
--   2. fn_instruiri_utilaj_aloca(proiect, utilaj, data_start, data_end, alocare_văzută): alocare APROBATĂ imediat pe site-ul proiectului (executie_proiecte.site_id); dacă utilajul are o alocare
--      acoperind data pe ALT site, aceea se închide la data mutării (data_finalizare = data mutării, data_end = ziua dinainte), chiar dacă MP-ul nu are drept pe acel proiect (utilajul e fizic la el).
--      Drept: scriere pe proiectul DESTINAȚIE (fn_executie_acces_*), fără drepturi noi în user_module_access. Doar utilaje cu stare = 'Functional', nevândute. Lock pe utilaj; „alocarea văzută” (id-ul
--      alocării curente pe care a văzut-o MP-ul, sau NULL) trebuie să coincidă cu starea curentă — altfel refuz (două mutări simultane: a doua vede starea nouă și refuză, nu suprascrie orbește).
--   3. fn_instruiri_utilaj_elibereaza(proiect, utilaj, data, alocare_văzută): închide alocarea utilajului pe proiectul lui MP (drept de scriere pe proiect), la data dată.
--   Fișa de securitate a–e (CLAUDE.md pct. 7) — RPC-uri, nu automatizări: (a) nu citesc conținut extern; (b) scriu logistica_alocari + jurnal, nu trimit mesaje, nu ating bani / salarii / drepturi;
--   (c) SECURITY DEFINER cu search_path fix, identitatea = auth.uid(), dreptul verificat în cod; (d) pot fi chemate doar de authenticated (nu anon / PUBLIC / service_role) cu drept pe proiect;
--   (e) fiecare acțiune e un gest explicit al MP-ului în ecran, cu jurnal.
-- Revenire: supabase/revenire/20270227a_instruiri_utilaje_mp_ROLLBACK.sql (refuză dacă jurnalul are rânduri).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270227a_instruiri_utilaje_mp:' || txid_current() THEN
    RAISE EXCEPTION '20270227a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270227a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270227a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270227a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270227a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (tabela nouă referă profiles prin FK)
LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.logistica_alocari') IS NULL OR to_regclass('public.logistica_active') IS NULL OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270227a: lipsesc tabelele / functiile de baza (logistica_alocari, logistica_active, executie_proiecte, fn_executie_acces_*)';
  END IF;
  IF to_regclass('public.logistica_alocari_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_instruiri_utilaj_aloca', 'fn_instruiri_utilaj_elibereaza', 'fn_alocari_nume_cont', 'fn_alocari_ziua_ro')) THEN
    RAISE EXCEPTION '20270227a: obiectele exista deja (aplicata?)';
  END IF;
END $stare$;

-- 1. jurnalul acțiunilor pe alocări
CREATE TABLE public.logistica_alocari_jurnal (
  id bigserial PRIMARY KEY,
  la timestamptz NOT NULL DEFAULT now(),
  de uuid NOT NULL REFERENCES public.profiles (id),
  de_nume text,
  sursa text NOT NULL,
  actiune text NOT NULL,
  alocare_id integer,
  active_id integer NOT NULL,
  site_id integer,
  proiect_id bigint,
  data_efect date,
  data_end_noua date,
  alocari_inchise integer[] NOT NULL DEFAULT ARRAY[]::integer[],
  observatii text,
  CONSTRAINT logistica_alocari_jurnal_sursa_ck CHECK (sursa IN ('mp', 'logistica')),
  CONSTRAINT logistica_alocari_jurnal_actiune_ck CHECK (actiune IN ('aloca', 'muta', 'elibereaza', 'prelungeste', 'inchide', 'anuleaza'))
);
CREATE INDEX logistica_alocari_jurnal_active_ix ON public.logistica_alocari_jurnal (active_id, la DESC);
CREATE INDEX logistica_alocari_jurnal_alocare_ix ON public.logistica_alocari_jurnal (alocare_id) WHERE alocare_id IS NOT NULL;
ALTER TABLE public.logistica_alocari_jurnal ENABLE ROW LEVEL SECURITY;
CREATE POLICY logistica_alocari_jurnal_select ON public.logistica_alocari_jurnal FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE ALL ON public.logistica_alocari_jurnal FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.logistica_alocari_jurnal TO authenticated;
GRANT SELECT, INSERT ON public.logistica_alocari_jurnal TO service_role;
REVOKE ALL ON SEQUENCE public.logistica_alocari_jurnal_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.logistica_alocari_jurnal_id_seq TO service_role;

-- 2. interne: numele contului (jurnal / marcaj) și ziua României
CREATE FUNCTION public.fn_alocari_nume_cont() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce((SELECT e.name FROM public.profiles pr JOIN public.employees e ON e.id = pr.employee_id WHERE pr.id = auth.uid()),
                  (SELECT pr.email FROM public.profiles pr WHERE pr.id = auth.uid()), 'cont necunoscut')
$fn$;
CREATE FUNCTION public.fn_alocari_ziua_ro() RETURNS date
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$ SELECT (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date $fn$;

-- 3. alocare / mutare (MP, drept de scriere pe proiectul destinație)
CREATE FUNCTION public.fn_instruiri_utilaj_aloca(p_proiect bigint, p_active integer, p_data_start date, p_data_end date, p_alocare_vazuta integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_site integer; v_azi date := public.fn_alocari_ziua_ro(); v_nume text; v_stare text; v_vandut boolean;
  v_acoperitoare integer[]; v_altele integer[]; v_id integer; v_inchise integer[] := ARRAY[]::integer[]; v_act text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_proiect IS NULL OR p_active IS NULL OR p_data_start IS NULL OR p_data_end IS NULL THEN RAISE EXCEPTION 'proiect, utilaj si datele sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF NOT (public.fn_executie_acces_nerestrans() OR p_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'fara drept de scriere pe proiectul destinatie' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_data_end < p_data_start OR p_data_end > p_data_start + 366 OR p_data_start < v_azi - 7 OR p_data_start > v_azi + 30 THEN
    RAISE EXCEPTION 'datele alocarii in afara limitelor (start intre azi-7 si azi+30, sfarsit dupa start, cel mult 366 de zile)' USING ERRCODE = 'check_violation';
  END IF;
  SELECT p.site_id INTO v_site FROM public.executie_proiecte p WHERE p.id = p_proiect;
  IF v_site IS NULL THEN RAISE EXCEPTION 'proiect inexistent sau fara site' USING ERRCODE = 'check_violation'; END IF;
  SELECT a.stare, coalesce(a.vandut, false) INTO v_stare, v_vandut FROM public.logistica_active a WHERE a.id = p_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'utilaj inexistent' USING ERRCODE = 'check_violation'; END IF;
  IF v_stare IS DISTINCT FROM 'Functional' THEN RAISE EXCEPTION 'doar utilajele cu stare Functional pot fi alocate' USING ERRCODE = 'check_violation'; END IF;
  IF v_vandut THEN RAISE EXCEPTION 'utilajul e marcat vandut' USING ERRCODE = 'check_violation'; END IF;
  -- starea curentă (după lock): alocările aprobate care acoperă data de start, și cele care se suprapun mai târziu în perioada cerută
  SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_acoperitoare FROM public.logistica_alocari x
   WHERE x.active_id = p_active AND x.status = 'aprobata' AND x.data_start <= p_data_start AND (x.data_end IS NULL OR x.data_end >= p_data_start)
     AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > p_data_start);
  IF cardinality(v_acoperitoare) > 1 THEN
    RAISE EXCEPTION 'utilajul are mai multe alocari suprapuse la acea data (%): se rezolva din Logistica', v_acoperitoare USING ERRCODE = 'check_violation';
  END IF;
  IF p_alocare_vazuta IS DISTINCT FROM v_acoperitoare[1] THEN
    RAISE EXCEPTION 'starea utilajului s-a schimbat intre timp (alt cont l-a alocat / mutat): reincarca lista' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = ANY (v_acoperitoare) AND x.site_id = v_site) THEN
    RAISE EXCEPTION 'utilajul e deja alocat pe acest proiect la acea data' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_altele FROM public.logistica_alocari x
   WHERE x.active_id = p_active AND x.status = 'aprobata' AND x.data_start > p_data_start AND x.data_start <= p_data_end
     AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > x.data_start);
  IF cardinality(v_altele) > 0 THEN
    RAISE EXCEPTION 'utilajul are alocari ulterioare in aceasta perioada (%): se rezolva din Logistica', v_altele USING ERRCODE = 'check_violation';
  END IF;
  v_nume := public.fn_alocari_nume_cont();
  IF cardinality(v_acoperitoare) > 0 THEN
    UPDATE public.logistica_alocari x
       SET data_finalizare = (p_data_start::timestamp + interval '12 hours') AT TIME ZONE 'Europe/Bucharest',   -- la AMIAZA zilei mutarii (ora României): serializat în UTC cade tot în aceeași zi, deci cititorii care compară primele 10 caractere văd data corectă
           data_end = p_data_start - 1,
           observatii_finalizare = left('Inchisa prin mutare de ' || v_nume || ' (MP, Instruiri zilnice), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ', la data ' || to_char(p_data_start, 'DD.MM.YYYY'), 500)
     WHERE x.id = ANY (v_acoperitoare);
    v_inchise := v_acoperitoare;
  END IF;
  INSERT INTO public.logistica_alocari (active_id, site_id, status, solicitata_de, data_cerere, data_start, data_end, urgenta, justificare, aprobata_de, data_decizie, observatii_aprobare)
  VALUES (p_active, v_site, 'aprobata', v_uid, now(), p_data_start, p_data_end, 'normal', 'Alocat de MP din Instruiri zilnice', v_uid, now(),
          left('Pusa de MP: ' || v_nume || ', ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ' (Instruiri zilnice)', 500))
  RETURNING id INTO v_id;
  v_act := CASE WHEN cardinality(v_inchise) > 0 THEN 'muta' ELSE 'aloca' END;
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, proiect_id, data_efect, data_end_noua, alocari_inchise, observatii)
  VALUES (v_uid, v_nume, 'mp', v_act, v_id, p_active, v_site, p_proiect, p_data_start, p_data_end, v_inchise, CASE WHEN v_act = 'muta' THEN 'alocarile vechi s-au inchis la data mutarii' END);
  RETURN jsonb_build_object('alocare_id', v_id, 'actiune', v_act, 'inchise', to_jsonb(v_inchise));
END $fn$;

-- 4. eliberare (MP, drept de scriere pe proiectul pe care e alocat utilajul)
CREATE FUNCTION public.fn_instruiri_utilaj_elibereaza(p_proiect bigint, p_active integer, p_data date, p_alocare_vazuta integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_site integer; v_azi date := public.fn_alocari_ziua_ro(); v_nume text; v_acoperitoare integer[]; v_start date;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_proiect IS NULL OR p_active IS NULL OR p_data IS NULL OR p_alocare_vazuta IS NULL THEN RAISE EXCEPTION 'proiect, utilaj, data si alocarea vazuta sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF NOT (public.fn_executie_acces_nerestrans() OR p_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'fara drept de scriere pe proiect' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_data < v_azi - 7 OR p_data > v_azi + 30 THEN RAISE EXCEPTION 'data in afara limitelor (intre azi-7 si azi+30)' USING ERRCODE = 'check_violation'; END IF;
  SELECT p.site_id INTO v_site FROM public.executie_proiecte p WHERE p.id = p_proiect;
  IF v_site IS NULL THEN RAISE EXCEPTION 'proiect inexistent sau fara site' USING ERRCODE = 'check_violation'; END IF;
  PERFORM 1 FROM public.logistica_active a WHERE a.id = p_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'utilaj inexistent' USING ERRCODE = 'check_violation'; END IF;
  SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_acoperitoare FROM public.logistica_alocari x
   WHERE x.active_id = p_active AND x.status = 'aprobata' AND x.data_start <= p_data AND (x.data_end IS NULL OR x.data_end >= p_data)
     AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > p_data);
  -- TOATE alocarile acoperitoare ale utilajului (pe orice site): mai mult de una = stare ambigua, se rezolva din Logistica; unica trebuie sa fie cea vazuta ȘI sa apartina site-ului proiectului
  IF cardinality(v_acoperitoare) > 1 THEN
    RAISE EXCEPTION 'utilajul are mai multe alocari suprapuse la acea data (%): se rezolva din Logistica', v_acoperitoare USING ERRCODE = 'check_violation';
  END IF;
  IF cardinality(v_acoperitoare) = 0 OR v_acoperitoare[1] IS DISTINCT FROM p_alocare_vazuta OR NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = v_acoperitoare[1] AND x.site_id = v_site) THEN
    RAISE EXCEPTION 'alocarea nu mai exista sau s-a schimbat intre timp: reincarca lista' USING ERRCODE = 'check_violation';
  END IF;
  v_nume := public.fn_alocari_nume_cont();
  UPDATE public.logistica_alocari x
     SET data_finalizare = (p_data::timestamp + interval '12 hours') AT TIME ZONE 'Europe/Bucharest',   -- la amiaza zilei (vezi aloca)
         data_end = p_data - 1,
         observatii_finalizare = left('Eliberata de ' || v_nume || ' (MP, Instruiri zilnice), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ', la data ' || to_char(p_data, 'DD.MM.YYYY'), 500)
   WHERE x.id = ANY (v_acoperitoare);
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, proiect_id, data_efect, alocari_inchise)
  VALUES (v_uid, v_nume, 'mp', 'elibereaza', p_alocare_vazuta, p_active, v_site, p_proiect, p_data, v_acoperitoare);
  RETURN jsonb_build_object('alocare_id', p_alocare_vazuta, 'actiune', 'elibereaza', 'inchise', to_jsonb(v_acoperitoare));
END $fn$;

REVOKE ALL ON FUNCTION public.fn_alocari_nume_cont(), public.fn_alocari_ziua_ro() FROM PUBLIC, anon, authenticated, service_role;   -- interne: doar RPC-urile DEFINER de mai jos le chemă
REVOKE ALL ON FUNCTION public.fn_instruiri_utilaj_aloca(bigint, integer, date, date, integer), public.fn_instruiri_utilaj_elibereaza(bigint, integer, date, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_utilaj_aloca(bigint, integer, date, date, integer), public.fn_instruiri_utilaj_elibereaza(bigint, integer, date, integer) TO authenticated;

DO $post$
DECLARE
  v_int regprocedure[] := ARRAY['public.fn_alocari_nume_cont()'::regprocedure, 'public.fn_alocari_ziua_ro()'::regprocedure];
  v_usr regprocedure[] := ARRAY['public.fn_instruiri_utilaj_aloca(bigint,integer,date,date,integer)'::regprocedure, 'public.fn_instruiri_utilaj_elibereaza(bigint,integer,date,integer)'::regprocedure];
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY v_int || v_usr LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270227a: postconditie functie % (owner / cale / anon / service_role / PUBLIC)', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_int LOOP
    IF has_function_privilege('authenticated', v_p, 'EXECUTE') THEN RAISE EXCEPTION '20270227a: functia interna % nu trebuie sa fie chemabila de clienti', v_p; END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_usr LOOP
    IF NOT has_function_privilege('authenticated', v_p, 'EXECUTE') OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_p) THEN
      RAISE EXCEPTION '20270227a: RPC-ul % trebuie sa fie DEFINER si chemabil de authenticated', v_p;
    END IF;
  END LOOP;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.logistica_alocari_jurnal'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'logistica_alocari_jurnal') <> 1
     OR has_table_privilege('anon', 'public.logistica_alocari_jurnal', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('authenticated', 'public.logistica_alocari_jurnal', 'INSERT, UPDATE, DELETE, TRUNCATE') OR NOT has_table_privilege('authenticated', 'public.logistica_alocari_jurnal', 'SELECT') THEN
    RAISE EXCEPTION '20270227a: postconditie logistica_alocari_jurnal (RLS, o singura politica SELECT, fara scriere directa)';
  END IF;
END $post$;
