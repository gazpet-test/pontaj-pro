-- Version 20270227130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale 20270227b_logistica_alocari_rpc.l15.tsv
--   (manifestul .l15.tsv îl generează pregătitorul pe clonă CU 20270227a aplicată, docs/LIVRARE_L15_V2.md §5).
-- 20270227b_logistica_alocari_rpc — Logistică: panoul „Alocări utilaje” (Mitrache & colegii): prelungire în masă, alocare, închidere, anulare — prin RPC-uri SECURITY DEFINER cu drept de Logistică + jurnal.
--   Nu există niciun alt cod care scrie în logistica_alocari; RLS-ul ei e deschis oricărui cont logat (risc separat, NU se schimbă aici — de restrâns doar cu „da” Răzvan, după ce există aceste RPC-uri).
--   Drept: owner SAU user_module_access.module IN ('logistica', 'logistica.active') cu access_level 'admin' / 'editor' (decizia Răzvan 13.12.2026; nu se acordă nimic nou).
-- Ce face (o tranzacție): 5 funcții noi (nicio tabelă / coloană nouă; jurnalul și funcțiile interne vin din 20270227a):
--   fn_logistica_alocari_poate_scrie() (internă), fn_logistica_alocari_prelungeste(ids, data_end_nouă), fn_logistica_alocari_aloca(utilaj, site, start, end, alocare_văzută),
--   fn_logistica_alocari_inchide(alocare, data), fn_logistica_alocari_anuleaza(alocare, motiv).
--   Reguli: lock pe utilaj înaintea alocărilor (ordine fixă, ca la RPC-urile MP: fără deadlock); prelungirea refuză alocări închise / fără sfârșit / care s-ar suprapune cu alta a aceluiași utilaj;
--   alocarea (mutarea) închide alocările acoperitoare de pe alte site-uri la data mutării (data_finalizare la AMIAZA zilei, ora României; data_end = ziua dinainte), cu „alocarea văzută”;
--   închiderea nu rescrie trecutul; anularea (status 'respinsa' + motiv) doar pentru alocări care NU au început (data_start ≥ azi). Fiecare acțiune intră în logistica_alocari_jurnal (sursa 'logistica').
--   Fișa de securitate a–e (RPC-uri, nu automatizări): (a) nu citesc conținut extern; (b) scriu logistica_alocari + jurnal, nu trimit mesaje, nu ating bani / salarii / drepturi; (c) DEFINER cu search_path fix,
--   identitatea = auth.uid(), dreptul de Logistică verificat în cod; (d) doar authenticated, nu anon / PUBLIC / service_role; (e) fiecare acțiune e un gest explicit al unui om în ecran, cu confirmare și jurnal.
-- Revenire: supabase/revenire/20270227b_logistica_alocari_rpc_ROLLBACK.sql (doar DROP FUNCTION; nu atinge date).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270227b_logistica_alocari_rpc:' || txid_current() THEN
    RAISE EXCEPTION '20270227b: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270227b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270227b: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270227b: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270227b: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

DO $stare$
BEGIN
  IF to_regclass('public.logistica_alocari') IS NULL OR to_regclass('public.logistica_active') IS NULL OR to_regclass('public.sites') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regclass('public.logistica_alocari_jurnal') IS NULL OR to_regprocedure('public.fn_alocari_nume_cont()') IS NULL OR to_regprocedure('public.fn_alocari_ziua_ro()') IS NULL THEN
    RAISE EXCEPTION '20270227b: lipsesc obiectele de baza / 20270227a (jurnalul + functiile interne)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_logistica\_alocari\_%') THEN
    RAISE EXCEPTION '20270227b: obiectele exista deja (aplicata?)';
  END IF;
END $stare$;

-- intern: dreptul de Logistică (owner SAU modulul logistica / logistica.active cu nivel admin / editor, intrare EXPLICITĂ)
CREATE FUNCTION public.fn_logistica_alocari_poate_scrie() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = auth.uid() AND pr.is_owner)
    OR EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = auth.uid() AND u.module IN ('logistica', 'logistica.active') AND u.access_level IN ('admin', 'editor')))
$fn$;

-- prelungire în masă: aceeași dată de sfârșit nouă pentru mai multe alocări aprobate, deschise (nefinalizate), cu sfârșit; refuz total dacă oricare nu respectă regulile
CREATE FUNCTION public.fn_logistica_alocari_prelungeste(p_alocari integer[], p_data_end date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_azi date := public.fn_alocari_ziua_ro(); v_nume text; v_ids integer[]; r record; v_conf integer[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT public.fn_logistica_alocari_poate_scrie() THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_alocari IS NULL OR p_data_end IS NULL OR cardinality(p_alocari) = 0 THEN RAISE EXCEPTION 'alocarile si data de sfarsit sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::integer[]) INTO v_ids FROM unnest(p_alocari) x WHERE x IS NOT NULL;
  IF cardinality(v_ids) = 0 OR cardinality(v_ids) > 200 THEN RAISE EXCEPTION 'intre 1 si 200 de alocari pe apel' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF p_data_end < v_azi OR p_data_end > v_azi + 730 THEN RAISE EXCEPTION 'data de sfarsit in afara limitelor (intre azi si azi+730)' USING ERRCODE = 'check_violation'; END IF;
  -- ordine fixă de lock-uri: ÎNTÂI utilajele (în ordinea id), apoi alocările (în ordinea id) — aceeași ordine ca la RPC-urile MP (utilaj, apoi alocări)
  PERFORM 1 FROM public.logistica_active a WHERE a.id IN (SELECT x.active_id FROM public.logistica_alocari x WHERE x.id = ANY (v_ids)) ORDER BY a.id FOR UPDATE;
  FOR r IN SELECT x.id, x.active_id, x.status, x.data_start, x.data_end, x.data_finalizare FROM public.logistica_alocari x WHERE x.id = ANY (v_ids) ORDER BY x.id FOR UPDATE LOOP
    IF r.status <> 'aprobata' THEN RAISE EXCEPTION 'alocarea % nu e aprobata', r.id USING ERRCODE = 'check_violation'; END IF;
    IF r.data_finalizare IS NOT NULL THEN RAISE EXCEPTION 'alocarea % e deja inchisa', r.id USING ERRCODE = 'check_violation'; END IF;
    IF r.data_end IS NULL OR p_data_end <= r.data_end THEN RAISE EXCEPTION 'alocarea %: data noua trebuie sa fie dupa sfarsitul actual (%)', r.id, r.data_end USING ERRCODE = 'check_violation'; END IF;
    IF p_data_end > r.data_start + 730 THEN RAISE EXCEPTION 'alocarea %: durata totala peste 730 de zile', r.id USING ERRCODE = 'check_violation'; END IF;
    -- suprapunere cu ALTĂ alocare aprobată a aceluiași utilaj în perioada prelungită (r.data_end+1 .. p_data_end)
    SELECT coalesce(array_agg(y.id ORDER BY y.id), ARRAY[]::integer[]) INTO v_conf FROM public.logistica_alocari y
     WHERE y.active_id = r.active_id AND y.id <> r.id AND y.status = 'aprobata' AND y.data_start <= p_data_end AND (y.data_end IS NULL OR y.data_end > r.data_end)
       AND (y.data_finalizare IS NULL OR (y.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > greatest(y.data_start, r.data_end + 1));
    IF cardinality(v_conf) > 0 THEN RAISE EXCEPTION 'alocarea %: prelungirea se suprapune cu alocarile % ale aceluiasi utilaj', r.id, v_conf USING ERRCODE = 'check_violation'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.logistica_alocari x WHERE x.id = ANY (v_ids)) <> cardinality(v_ids) THEN RAISE EXCEPTION 'cel putin o alocare nu exista' USING ERRCODE = 'check_violation'; END IF;
  v_nume := public.fn_alocari_nume_cont();
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, data_efect, data_end_noua, observatii)
  SELECT v_uid, v_nume, 'logistica', 'prelungeste', x.id, x.active_id, x.site_id, v_azi, p_data_end, 'sfarsit vechi ' || coalesce(x.data_end::text, 'fara') FROM public.logistica_alocari x WHERE x.id = ANY (v_ids);
  UPDATE public.logistica_alocari x SET data_end = p_data_end,
         observatii_aprobare = left(coalesce(x.observatii_aprobare || ' | ', '') || 'Prelungita de ' || v_nume || ' (Logistica), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ', pana la ' || to_char(p_data_end, 'DD.MM.YYYY'), 1000)
   WHERE x.id = ANY (v_ids);
  RETURN jsonb_build_object('prelungite', cardinality(v_ids), 'alocari', to_jsonb(v_ids), 'data_end', p_data_end);
END $fn$;

-- alocare / mutare din Logistică (site dat direct; același model ca la MP: lock pe utilaj, „alocarea văzută”, închiderea alocărilor de pe alte site-uri la data mutării)
CREATE FUNCTION public.fn_logistica_alocari_aloca(p_active integer, p_site integer, p_data_start date, p_data_end date, p_alocare_vazuta integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_azi date := public.fn_alocari_ziua_ro(); v_nume text; v_stare text; v_vandut boolean;
  v_acoperitoare integer[]; v_altele integer[]; v_id integer; v_inchise integer[] := ARRAY[]::integer[]; v_act text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT public.fn_logistica_alocari_poate_scrie() THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_active IS NULL OR p_site IS NULL OR p_data_start IS NULL OR p_data_end IS NULL THEN RAISE EXCEPTION 'utilaj, site si datele sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF p_data_end < p_data_start OR p_data_end > p_data_start + 730 OR p_data_start < v_azi - 30 OR p_data_start > v_azi + 366 THEN
    RAISE EXCEPTION 'datele alocarii in afara limitelor (start intre azi-30 si azi+366, sfarsit dupa start, cel mult 730 de zile)' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sites s WHERE s.id = p_site) THEN RAISE EXCEPTION 'site inexistent' USING ERRCODE = 'check_violation'; END IF;
  SELECT a.stare, coalesce(a.vandut, false) INTO v_stare, v_vandut FROM public.logistica_active a WHERE a.id = p_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'utilaj inexistent' USING ERRCODE = 'check_violation'; END IF;
  IF v_stare IS DISTINCT FROM 'Functional' THEN RAISE EXCEPTION 'doar utilajele cu stare Functional pot fi alocate' USING ERRCODE = 'check_violation'; END IF;
  IF v_vandut THEN RAISE EXCEPTION 'utilajul e marcat vandut' USING ERRCODE = 'check_violation'; END IF;
  SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_acoperitoare FROM public.logistica_alocari x
   WHERE x.active_id = p_active AND x.status = 'aprobata' AND x.data_start <= p_data_start AND (x.data_end IS NULL OR x.data_end >= p_data_start)
     AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > p_data_start);
  IF cardinality(v_acoperitoare) > 1 THEN RAISE EXCEPTION 'utilajul are mai multe alocari suprapuse la acea data (%): se rezolva intai (inchide / anuleaza)', v_acoperitoare USING ERRCODE = 'check_violation'; END IF;
  -- mutarea INCHIDE alocarea de pe alt site: nu rescrie trecutul (data mutarii >= azi) si nu produce perioade inversate (alocarea veche trebuie sa fi inceput inainte de data mutarii)
  IF cardinality(v_acoperitoare) > 0 AND p_data_start < v_azi THEN RAISE EXCEPTION 'mutarea inchide alocarea existenta: data trebuie sa fie azi sau mai tarziu (trecutul nu se rescrie)' USING ERRCODE = 'check_violation'; END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = ANY (v_acoperitoare) AND x.data_start >= p_data_start) THEN RAISE EXCEPTION 'alocarea existenta incepe chiar la data mutarii: se foloseste „Anuleaza” (daca nu a inceput) sau se alege o data ulterioara' USING ERRCODE = 'check_violation'; END IF;
  IF p_alocare_vazuta IS DISTINCT FROM v_acoperitoare[1] THEN RAISE EXCEPTION 'starea utilajului s-a schimbat intre timp (alt cont l-a alocat / mutat): reincarca lista' USING ERRCODE = 'check_violation'; END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = ANY (v_acoperitoare) AND x.site_id = p_site) THEN RAISE EXCEPTION 'utilajul e deja alocat pe acest site la acea data' USING ERRCODE = 'check_violation'; END IF;
  SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_altele FROM public.logistica_alocari x
   WHERE x.active_id = p_active AND x.status = 'aprobata' AND x.data_start > p_data_start AND x.data_start <= p_data_end
     AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > x.data_start);
  IF cardinality(v_altele) > 0 THEN RAISE EXCEPTION 'utilajul are alocari ulterioare in aceasta perioada (%): se rezolva intai (inchide / anuleaza / scurteaza)', v_altele USING ERRCODE = 'check_violation'; END IF;
  v_nume := public.fn_alocari_nume_cont();
  IF cardinality(v_acoperitoare) > 0 THEN
    UPDATE public.logistica_alocari x
       SET data_finalizare = (p_data_start::timestamp + interval '12 hours') AT TIME ZONE 'Europe/Bucharest', data_end = p_data_start - 1,
           observatii_finalizare = left('Inchisa prin mutare de ' || v_nume || ' (Logistica), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ', la data ' || to_char(p_data_start, 'DD.MM.YYYY'), 500)
     WHERE x.id = ANY (v_acoperitoare);
    v_inchise := v_acoperitoare;
  END IF;
  INSERT INTO public.logistica_alocari (active_id, site_id, status, solicitata_de, data_cerere, data_start, data_end, urgenta, justificare, aprobata_de, data_decizie, observatii_aprobare)
  VALUES (p_active, p_site, 'aprobata', v_uid, now(), p_data_start, p_data_end, 'normal', 'Alocat din Logistica (panoul Alocari utilaje)', v_uid, now(),
          left('Pusa din Logistica: ' || v_nume || ', ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI'), 500))
  RETURNING id INTO v_id;
  v_act := CASE WHEN cardinality(v_inchise) > 0 THEN 'muta' ELSE 'aloca' END;
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, data_efect, data_end_noua, alocari_inchise)
  VALUES (v_uid, v_nume, 'logistica', v_act, v_id, p_active, p_site, p_data_start, p_data_end, v_inchise);
  RETURN jsonb_build_object('alocare_id', v_id, 'actiune', v_act, 'inchise', to_jsonb(v_inchise));
END $fn$;

-- închidere de la o dată (utilajul pleacă de pe site): nu rescrie trecutul (data între azi și azi+366, data > data_start)
CREATE FUNCTION public.fn_logistica_alocari_inchide(p_alocare integer, p_data date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_azi date := public.fn_alocari_ziua_ro(); v_nume text; r record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT public.fn_logistica_alocari_poate_scrie() THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_alocare IS NULL OR p_data IS NULL THEN RAISE EXCEPTION 'alocarea si data sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  IF p_data < v_azi OR p_data > v_azi + 366 THEN RAISE EXCEPTION 'data in afara limitelor (intre azi si azi+366: trecutul nu se rescrie)' USING ERRCODE = 'check_violation'; END IF;
  PERFORM 1 FROM public.logistica_active a WHERE a.id = (SELECT x.active_id FROM public.logistica_alocari x WHERE x.id = p_alocare) FOR UPDATE;
  SELECT x.id, x.active_id, x.site_id, x.status, x.data_start, x.data_end, x.data_finalizare INTO r FROM public.logistica_alocari x WHERE x.id = p_alocare FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'alocare inexistenta' USING ERRCODE = 'check_violation'; END IF;
  IF r.status <> 'aprobata' OR r.data_finalizare IS NOT NULL THEN RAISE EXCEPTION 'alocarea nu e aprobata sau e deja inchisa' USING ERRCODE = 'check_violation'; END IF;
  IF p_data <= r.data_start THEN RAISE EXCEPTION 'alocarea incepe la %: pentru o alocare care nu a inceput se foloseste „Anuleaza”', r.data_start USING ERRCODE = 'check_violation'; END IF;
  IF r.data_end IS NOT NULL AND p_data > r.data_end + 1 THEN RAISE EXCEPTION 'alocarea se termina oricum la %', r.data_end USING ERRCODE = 'check_violation'; END IF;
  v_nume := public.fn_alocari_nume_cont();
  UPDATE public.logistica_alocari x SET data_finalizare = (p_data::timestamp + interval '12 hours') AT TIME ZONE 'Europe/Bucharest', data_end = p_data - 1,
         observatii_finalizare = left('Inchisa de ' || v_nume || ' (Logistica), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ', la data ' || to_char(p_data, 'DD.MM.YYYY'), 500)
   WHERE x.id = p_alocare;
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, data_efect, alocari_inchise)
  VALUES (v_uid, v_nume, 'logistica', 'inchide', p_alocare, r.active_id, r.site_id, p_data, ARRAY[p_alocare]);
  RETURN jsonb_build_object('alocare_id', p_alocare, 'actiune', 'inchide');
END $fn$;

-- anulare (status 'respinsa' + motiv): doar alocări care NU au început (data_start >= azi); nu șterge nimic, nu rescrie trecutul
CREATE FUNCTION public.fn_logistica_alocari_anuleaza(p_alocare integer, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_azi date := public.fn_alocari_ziua_ro(); v_nume text; r record; v_motiv text := btrim(coalesce(p_motiv, ''), ' ' || chr(9) || chr(13) || chr(10));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF NOT public.fn_logistica_alocari_poate_scrie() THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_alocare IS NULL OR length(v_motiv) < 3 OR length(v_motiv) > 300 OR v_motiv ~ '^[[:space:]]*$' THEN RAISE EXCEPTION 'alocarea si un motiv de 3-300 de caractere sunt obligatorii' USING ERRCODE = 'invalid_parameter_value'; END IF;
  PERFORM 1 FROM public.logistica_active a WHERE a.id = (SELECT x.active_id FROM public.logistica_alocari x WHERE x.id = p_alocare) FOR UPDATE;
  SELECT x.id, x.active_id, x.site_id, x.status, x.data_start, x.data_finalizare INTO r FROM public.logistica_alocari x WHERE x.id = p_alocare FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'alocare inexistenta' USING ERRCODE = 'check_violation'; END IF;
  IF r.status <> 'aprobata' OR r.data_finalizare IS NOT NULL THEN RAISE EXCEPTION 'alocarea nu e aprobata sau e deja inchisa' USING ERRCODE = 'check_violation'; END IF;
  IF r.data_start < v_azi THEN RAISE EXCEPTION 'alocarea a inceput deja (%): se foloseste „Inchide” (trecutul nu se rescrie)', r.data_start USING ERRCODE = 'check_violation'; END IF;
  v_nume := public.fn_alocari_nume_cont();
  UPDATE public.logistica_alocari x SET status = 'respinsa', motiv_respingere = left('Anulata de ' || v_nume || ' (Logistica), ' || to_char(clock_timestamp() AT TIME ZONE 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || ': ' || v_motiv, 500) WHERE x.id = p_alocare;
  INSERT INTO public.logistica_alocari_jurnal (de, de_nume, sursa, actiune, alocare_id, active_id, site_id, data_efect, observatii)
  VALUES (v_uid, v_nume, 'logistica', 'anuleaza', p_alocare, r.active_id, r.site_id, v_azi, v_motiv);
  RETURN jsonb_build_object('alocare_id', p_alocare, 'actiune', 'anuleaza');
END $fn$;

REVOKE ALL ON FUNCTION public.fn_logistica_alocari_poate_scrie() FROM PUBLIC, anon, authenticated, service_role;   -- internă: doar RPC-urile DEFINER de mai jos o cheamă
REVOKE ALL ON FUNCTION public.fn_logistica_alocari_prelungeste(integer[], date), public.fn_logistica_alocari_aloca(integer, integer, date, date, integer),
  public.fn_logistica_alocari_inchide(integer, date), public.fn_logistica_alocari_anuleaza(integer, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_logistica_alocari_prelungeste(integer[], date), public.fn_logistica_alocari_aloca(integer, integer, date, date, integer),
  public.fn_logistica_alocari_inchide(integer, date), public.fn_logistica_alocari_anuleaza(integer, text) TO authenticated;

DO $post$
DECLARE
  v_int regprocedure := 'public.fn_logistica_alocari_poate_scrie()'::regprocedure;
  v_usr regprocedure[] := ARRAY['public.fn_logistica_alocari_prelungeste(integer[],date)'::regprocedure, 'public.fn_logistica_alocari_aloca(integer,integer,date,date,integer)'::regprocedure,
    'public.fn_logistica_alocari_inchide(integer,date)'::regprocedure, 'public.fn_logistica_alocari_anuleaza(integer,text)'::regprocedure];
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY ARRAY[v_int] || v_usr LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270227b: postconditie functie % (DEFINER / owner / cale / anon / service_role / PUBLIC)', v_p;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', v_int, 'EXECUTE') THEN RAISE EXCEPTION '20270227b: functia interna nu trebuie sa fie chemabila de clienti'; END IF;
  FOREACH v_p IN ARRAY v_usr LOOP
    IF NOT has_function_privilege('authenticated', v_p, 'EXECUTE') THEN RAISE EXCEPTION '20270227b: RPC-ul % trebuie sa fie chemabil de authenticated', v_p; END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_logistica\_alocari\_%') <> 5 THEN RAISE EXCEPTION '20270227b: postconditie: 5 functii fn_logistica_alocari_*'; END IF;
END $post$;
