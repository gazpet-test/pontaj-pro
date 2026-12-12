-- Version 20270224120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează coordonatorul / pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270223a).
-- 20270224a_instruiri_semnaturi_bd — Instruiri zilnice, E3b / S1: baza de date pentru semnăturile electronice (link pe telefon / tabletă) + „ajutat de” pe permis.
--   Planul și fișa de securitate a–e: docs/executie/INSTRUIRI_SEMNATURI.md (PR #1398). Nu atinge executie_proiecte, storage.objects, pontaj sau vreo funcție / trigger existent.
-- Ce face (o tranzacție):
--   1. public.instruiri_proiect_setari: coloana ajutor_permis_employee_id (FK employees) = „ajutat de” pe permisul de lucru cu foc (decizia beneficiarului 12.12.2026:
--        „domnului” = supraveghetorul proiectului, „ajutat de” = această setare); drept pe coloană pentru authenticated ca la celelalte câmpuri de configurare.
--   2. public.instruiri_semnatura_incercari — jurnalul încercărilor EȘUATE pe linkul public (hash de IP + hash de token, motiv) + baza limitei de rată; nimeni în afară de
--        service_role / funcțiile de mai jos nu o citește sau scrie.
--   3. RPC-uri SECURITY DEFINER (proprietar postgres, search_path fix, drept verificat în cod):
--        pentru UTILIZATORI (authenticated): fn_instruiri_invitatie_creeaza (token din 2 × gen_random_uuid(), în BD doar sha256, 48 h, max 5 active pe om),
--          fn_instruiri_semnatura_status (doar booleeni, pe persoanele prezente din dosar), fn_instruiri_semnatura_confirma (în așteptare → activă; cea veche se dezactivează),
--          fn_instruiri_semnatura_respinge (în așteptare → respinsă);
--        pentru FUNCȚIA EDGE publică (EXECUTE doar service_role): fn_instruiri_invitatie_consuma (atomic, o singură folosire), fn_instruiri_invitatie_elibereaza (doar în
--          2 minute de la consum, dacă încărcarea a eșuat), fn_instruiri_semnatura_inregistreaza (rând hr_semnaturi_electronice cu activ = false, cale validată strict),
--          fn_instruiri_semnatura_incercare_permisa (limită de rată: 5 eșecuri / token și 10 / IP în 10 minute), fn_instruiri_semnatura_incercare_noteaza (jurnal + curățare > 30 zile);
--        intern (fără EXECUTE pentru clienți): fn_instruiri_poate_semnatura (regula de drept, într-un singur loc).
-- Dreptul (aceeași regulă la creare / confirmare / respingere): owner, HR cu date personale, superadmin, manager_santier SAU scriitor pe un proiect în ale cărui prezențe din
--   ultimele 30 de zile apare omul (cont nerestrâns = ca peste tot în Execuție). Confirmarea umană a semnăturii nu se poate ocoli: ce vine prin link rămâne activ = false.
-- Ce NU face: nu creează bucket / politici de Storage, nu scrie date, nu trimite nimic, nu atinge pontaj_records / executie_proiecte.
-- Revenire: supabase/revenire/20270224a_instruiri_semnaturi_bd_ROLLBACK.sql (refuză dacă jurnalul are rânduri sau „ajutat de” e setat).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270224a_instruiri_semnaturi_bd:' || txid_current() THEN
    RAISE EXCEPTION '20270224a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270224a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270224a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270224a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270224a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_proiect_setari') IS NULL OR to_regclass('public.instruiri_prezenta') IS NULL OR to_regclass('public.instruiri_zi') IS NULL
     OR to_regclass('public.instruiri_semnatura_invitatii') IS NULL OR to_regclass('public.hr_semnaturi_electronice') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270224a: lipsesc obiectele din 20270223a / HR / Executie';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname = 'ajutor_permis_employee_id' AND NOT attisdropped)
     OR to_regclass('public.instruiri_semnatura_incercari') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_instruiri_(invitatie|semnatura|poate_semnatura)') THEN
    RAISE EXCEPTION '20270224a: obiectele exista deja (aplicata?)';
  END IF;
  -- RPC-urile din 20270223a (7) sunt la locul lor
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 7 THEN
    RAISE EXCEPTION '20270224a: asteptate exact cele 7 functii fn_instruiri_* din 20270223a';
  END IF;
END $stare$;

-- 1. „ajutat de” pe permis
ALTER TABLE public.instruiri_proiect_setari ADD COLUMN ajutor_permis_employee_id integer REFERENCES public.employees(id);
COMMENT ON COLUMN public.instruiri_proiect_setari.ajutor_permis_employee_id IS 'Permis de lucru cu foc: persoana de la „ajutat de” (domnului = supraveghetor_employee_id); NULL = rubrica ramane cu linie; 20270224a';
GRANT INSERT (ajutor_permis_employee_id), UPDATE (ajutor_permis_employee_id) ON public.instruiri_proiect_setari TO authenticated;

-- 2. jurnalul încercărilor eșuate (baza limitei de rată)
CREATE TABLE public.instruiri_semnatura_incercari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  la timestamptz NOT NULL DEFAULT now(),
  ip_hash text,
  token_hash text,
  motiv text NOT NULL,
  CONSTRAINT instruiri_sem_inc_motiv_ck CHECK (motiv IN ('token', 'imagine', 'limita', 'alta')),
  CONSTRAINT instruiri_sem_inc_ip_ck CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT instruiri_sem_inc_token_ck CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX instruiri_sem_inc_ip_ix ON public.instruiri_semnatura_incercari (ip_hash, la) WHERE ip_hash IS NOT NULL;
CREATE INDEX instruiri_sem_inc_token_ix ON public.instruiri_semnatura_incercari (token_hash, la) WHERE token_hash IS NOT NULL;
ALTER TABLE public.instruiri_semnatura_incercari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruiri_semnatura_incercari FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.instruiri_semnatura_incercari TO service_role;

-- 3. RPC-uri
-- regula de drept, într-un singur loc (INTERNĂ: fără EXECUTE pentru clienți; o cheamă celelalte funcții DEFINER)
CREATE FUNCTION public.fn_instruiri_poate_semnatura(p_employee_id integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL OR p_employee_id IS NULL THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.instruiri_prezenta pr
                  WHERE pr.employee_id = p_employee_id AND pr.data BETWEEN current_date - 30 AND current_date + 1
                    AND (public.fn_executie_acces_nerestrans() OR pr.proiect_id = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])));
END $fn$;

-- invitația: tokenul se întoarce O SINGURĂ DATĂ; în BD rămâne doar sha256 (2 × uuid v4 = 244 de biți aleatori din generatorul criptografic al serverului)
CREATE FUNCTION public.fn_instruiri_invitatie_creeaza(p_employee_id integer, p_canal text DEFAULT 'telefon') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_token text; v_exp timestamptz := now() + interval '48 hours';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_canal IS NULL OR p_canal NOT IN ('telefon', 'tableta') THEN
    RAISE EXCEPTION 'canal invalid' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public.fn_instruiri_poate_semnatura(p_employee_id) THEN
    RAISE EXCEPTION 'fara drept pentru acest angajat' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee_id AND e.active) THEN
    RAISE EXCEPTION 'angajat inexistent sau inactiv' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = p_employee_id FOR UPDATE;   -- serializează cererile pentru același om (limita de 5)
  IF (SELECT count(*) FROM public.instruiri_semnatura_invitatii i WHERE i.employee_id = p_employee_id AND i.folosit_la IS NULL AND i.expira_la > now()) >= 5 THEN
    RAISE EXCEPTION 'prea multe invitatii active pentru acest angajat' USING ERRCODE = 'check_violation';
  END IF;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la)
  VALUES (p_employee_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_canal, auth.uid(), v_exp);
  RETURN jsonb_build_object('token', v_token, 'expira_la', v_exp);
END $fn$;

-- starea semnăturilor persoanelor PREZENTE din dosar (doar booleeni; fără căi, fără imagini)
CREATE FUNCTION public.fn_instruiri_semnatura_status(p_zi bigint) RETURNS TABLE (employee_id integer, are_activa boolean, in_asteptare boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id, z.data INTO v_proiect, v_data FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT pr.employee_id,
           EXISTS (SELECT 1 FROM public.hr_semnaturi_electronice h WHERE h.employee_id = pr.employee_id AND h.activ AND h.deleted_at IS NULL),
           EXISTS (SELECT 1 FROM public.hr_semnaturi_electronice h WHERE h.employee_id = pr.employee_id AND NOT h.activ AND h.deleted_at IS NULL AND h.observatii LIKE 'instruiri-link: în așteptare%')
      FROM public.instruiri_prezenta pr WHERE pr.proiect_id = v_proiect AND pr.data = v_data AND pr.prezent ORDER BY pr.employee_id;
END $fn$;

-- confirmarea umană: ce a venit prin link devine activ DOAR aici; semnătura activă veche se dezactivează (rămâne în tabel, istoric)
CREATE FUNCTION public.fn_instruiri_semnatura_confirma(p_employee_id integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_id bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_instruiri_poate_semnatura(p_employee_id) THEN
    RAISE EXCEPTION 'fara drept pentru acest angajat' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = p_employee_id FOR UPDATE;
  SELECT h.id INTO v_id FROM public.hr_semnaturi_electronice h
   WHERE h.employee_id = p_employee_id AND NOT h.activ AND h.deleted_at IS NULL AND h.observatii LIKE 'instruiri-link: în așteptare%' ORDER BY h.id DESC LIMIT 1;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'nu exista nicio semnatura in asteptare' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.hr_semnaturi_electronice SET activ = false, modificat_la = now(), observatii = coalesce(observatii, '') || ' | inlocuita prin instruiri-link' WHERE employee_id = p_employee_id AND activ AND deleted_at IS NULL;
  UPDATE public.hr_semnaturi_electronice SET deleted_at = now(), deleted_by = auth.uid(), modificat_la = now(), observatii = 'instruiri-link: inlocuita de una mai noua' WHERE employee_id = p_employee_id AND NOT activ AND deleted_at IS NULL AND id <> v_id AND observatii LIKE 'instruiri-link: în așteptare%';
  UPDATE public.hr_semnaturi_electronice SET activ = true, modificat_la = now(), observatii = 'instruiri-link: confirmata de ' || auth.uid()::text || ' la ' || to_char(now(), 'YYYY-MM-DD HH24:MI') WHERE id = v_id;
END $fn$;

CREATE FUNCTION public.fn_instruiri_semnatura_respinge(p_employee_id integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.fn_instruiri_poate_semnatura(p_employee_id) THEN
    RAISE EXCEPTION 'fara drept pentru acest angajat' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.hr_semnaturi_electronice SET deleted_at = now(), deleted_by = auth.uid(), modificat_la = now(), observatii = 'instruiri-link: respinsa de ' || auth.uid()::text
   WHERE employee_id = p_employee_id AND NOT activ AND deleted_at IS NULL AND observatii LIKE 'instruiri-link: în așteptare%';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $fn$;

-- ── pentru funcția edge publică (EXECUTE doar service_role) ──
-- consum atomic: o singură folosire, în termen; NULL = token necunoscut / expirat / folosit (același răspuns pentru toate)
CREATE FUNCTION public.fn_instruiri_invitatie_consuma(p_token_hash text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  UPDATE public.instruiri_semnatura_invitatii SET folosit_la = now() WHERE token_hash = p_token_hash AND folosit_la IS NULL AND expira_la > now() RETURNING employee_id INTO v;
  RETURN v;
END $fn$;

-- încărcarea a eșuat DUPĂ consum și ÎNAINTE de înregistrare: tokenul se eliberează, dar doar în 2 minute de la consum
CREATE FUNCTION public.fn_instruiri_invitatie_elibereaza(p_token_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE n integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;
  UPDATE public.instruiri_semnatura_invitatii SET folosit_la = NULL WHERE token_hash = p_token_hash AND folosit_la IS NOT NULL AND folosit_la > now() - interval '2 minutes' AND expira_la > now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $fn$;

-- rândul „în așteptare”: calea o construiește serverul (id angajat / data / hex), aici doar se validează strict; cele în așteptare mai vechi ale aceluiași om se înlocuiesc
CREATE FUNCTION public.fn_instruiri_semnatura_inregistreaza(p_employee_id integer, p_cale text, p_marime integer, p_w integer, p_h integer) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_id bigint;
BEGIN
  IF p_employee_id IS NULL OR p_cale IS NULL OR p_cale !~ ('^' || p_employee_id::text || '/[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8,32}\.png$') THEN
    RAISE EXCEPTION 'cale invalida' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_marime IS NULL OR p_marime < 100 OR p_marime > 307200 OR p_w IS NULL OR p_w NOT BETWEEN 200 AND 2000 OR p_h IS NULL OR p_h NOT BETWEEN 60 AND 800 THEN
    RAISE EXCEPTION 'dimensiuni invalide' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'angajat inexistent' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.hr_semnaturi_electronice SET deleted_at = now(), modificat_la = now(), observatii = 'instruiri-link: inlocuita de una mai noua' WHERE employee_id = p_employee_id AND NOT activ AND deleted_at IS NULL AND observatii LIKE 'instruiri-link: în așteptare%';
  INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, fisier_size_bytes, fisier_mime, width_px, height_px, activ, observatii, uploadat_de)
  VALUES (p_employee_id, p_cale, substring(p_cale from '[^/]+$'), p_marime, 'image/png', p_w, p_h, false, 'instruiri-link: în așteptare confirmare', NULL) RETURNING id INTO v_id;
  RETURN v_id;
END $fn$;

-- limita de rată: 5 eșecuri / token și 10 / IP în ultimele 10 minute
CREATE FUNCTION public.fn_instruiri_semnatura_incercare_permisa(p_ip_hash text, p_token_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (p_ip_hash IS NOT NULL AND p_ip_hash !~ '^[0-9a-f]{64}$') OR (p_token_hash IS NOT NULL AND p_token_hash !~ '^[0-9a-f]{64}$') THEN
    RETURN false;
  END IF;
  IF p_ip_hash IS NOT NULL AND (SELECT count(*) FROM public.instruiri_semnatura_incercari i WHERE i.ip_hash = p_ip_hash AND i.la > now() - interval '10 minutes') >= 10 THEN
    RETURN false;
  END IF;
  IF p_token_hash IS NOT NULL AND (SELECT count(*) FROM public.instruiri_semnatura_incercari i WHERE i.token_hash = p_token_hash AND i.la > now() - interval '10 minutes') >= 5 THEN
    RETURN false;
  END IF;
  RETURN true;
END $fn$;

CREATE FUNCTION public.fn_instruiri_semnatura_incercare_noteaza(p_ip_hash text, p_token_hash text, p_motiv text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  INSERT INTO public.instruiri_semnatura_incercari (ip_hash, token_hash, motiv) VALUES (p_ip_hash, p_token_hash, p_motiv);
  DELETE FROM public.instruiri_semnatura_incercari WHERE la < now() - interval '30 days';
END $fn$;

REVOKE ALL ON FUNCTION public.fn_instruiri_poate_semnatura(integer), public.fn_instruiri_invitatie_creeaza(integer, text), public.fn_instruiri_semnatura_status(bigint),
  public.fn_instruiri_semnatura_confirma(integer), public.fn_instruiri_semnatura_respinge(integer), public.fn_instruiri_invitatie_consuma(text),
  public.fn_instruiri_invitatie_elibereaza(text), public.fn_instruiri_semnatura_inregistreaza(integer, text, integer, integer, integer),
  public.fn_instruiri_semnatura_incercare_permisa(text, text), public.fn_instruiri_semnatura_incercare_noteaza(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_invitatie_creeaza(integer, text), public.fn_instruiri_semnatura_status(bigint), public.fn_instruiri_semnatura_confirma(integer),
  public.fn_instruiri_semnatura_respinge(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_invitatie_consuma(text), public.fn_instruiri_invitatie_elibereaza(text), public.fn_instruiri_semnatura_inregistreaza(integer, text, integer, integer, integer),
  public.fn_instruiri_semnatura_incercare_permisa(text, text), public.fn_instruiri_semnatura_incercare_noteaza(text, text, text) TO service_role;

DO $post$
DECLARE
  v_user regprocedure[] := ARRAY['public.fn_instruiri_invitatie_creeaza(integer,text)'::regprocedure, 'public.fn_instruiri_semnatura_status(bigint)'::regprocedure,
    'public.fn_instruiri_semnatura_confirma(integer)'::regprocedure, 'public.fn_instruiri_semnatura_respinge(integer)'::regprocedure];
  v_srv regprocedure[] := ARRAY['public.fn_instruiri_invitatie_consuma(text)'::regprocedure, 'public.fn_instruiri_invitatie_elibereaza(text)'::regprocedure,
    'public.fn_instruiri_semnatura_inregistreaza(integer,text,integer,integer,integer)'::regprocedure, 'public.fn_instruiri_semnatura_incercare_permisa(text,text)'::regprocedure,
    'public.fn_instruiri_semnatura_incercare_noteaza(text,text,text)'::regprocedure];
  v_int regprocedure := 'public.fn_instruiri_poate_semnatura(integer)'::regprocedure;
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY v_user || v_srv || v_int LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270224a: postconditie functie % (DEFINER / owner / cale / anon / PUBLIC)', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_user LOOP
    IF NOT has_function_privilege('authenticated', v_p, 'EXECUTE') OR NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: postconditie drepturi utilizator %', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_srv || v_int LOOP
    IF has_function_privilege('authenticated', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: functia % nu trebuie sa fie chemabila de clienti', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_srv LOOP
    IF NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: functia % trebuie sa fie chemabila de service_role', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 17 THEN
    RAISE EXCEPTION '20270224a: postconditie: 17 functii fn_instruiri_*';
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.instruiri_semnatura_incercari'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'instruiri_semnatura_incercari')
     OR has_table_privilege('anon', 'public.instruiri_semnatura_incercari', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_incercari', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
    RAISE EXCEPTION '20270224a: postconditie jurnal incercari (RLS fara politici, fara drepturi pentru clienti)';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'ajutor_permis_employee_id', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_permis', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_pv', 'INSERT, UPDATE') THEN
    RAISE EXCEPTION '20270224a: postconditie drepturi pe coloane la setari';
  END IF;
END $post$;
