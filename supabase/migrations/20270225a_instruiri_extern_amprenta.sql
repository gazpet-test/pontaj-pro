-- Version 20270225120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270224a).
-- 20270225a_instruiri_extern_amprenta — Instruiri zilnice, E3b / S4: (1) persoană EXTERNĂ la supraveghetor / „ajutat de” (aceeași persoană poate fi pe oricâte proiecte);
--   (2) confirmarea dosarului legată ATOMIC de prezența din care s-au generat documentele (amprenta prezenței).
-- Ce face (o tranzacție):
--   1. public.instruiri_proiect_setari: + supraveghetor_extern_id, ajutor_permis_extern_id (bigint, FK -> hr_personal_extern(id) ON DELETE RESTRICT), CHECK „cel mult unul”
--        pe fiecare rol (angajat SAU extern, nu amândouă); drept pe coloane pentru authenticated ca la celelalte câmpuri de configurare. Persoana e legată de FIRMĂ / persoană, nu de proiect:
--        fără unicitate între proiecte (EUROTEAM pe Lot 1 și Lot 2), iar în cadrul unui proiect setarea are UN titular pe rol (un rând de setări pe proiect).
--   2. public.fn_instruiri_confirma_zi(bigint, text, text): ÎNLOCUIEȘTE varianta (bigint, text). Al treilea argument (p_amprenta, sha256 hex) e OBLIGATORIU: sub lock-urile deja luate
--        (rândul dosarului, documentele, rândurile de prezență) se calculează amprenta prezenței „prezent” a zilei — sha256 din liniile „<angajat>:<octeți tronson>:<tronson>:<octeți echipă>:<echipă>”
--        (câmpuri cu LUNGIME în octeți: reprezentare NEAMBIGUĂ, tronsonul poate conține orice caracter), ordonate după angajat, unite cu LF — și confirmarea REFUZĂ dacă diferă de cea a clientului (prezența a fost schimbată între generarea documentelor și confirmare). Restul regulilor, neschimbate.
-- Ce NU face: nu atinge executie_proiecte / pontaj / hr_personal_extern (structura), nu scrie date, nu trimite nimic.
-- Revenire: supabase/revenire/20270225a_instruiri_extern_amprenta_ROLLBACK.sql (refuză dacă vreun rol extern e setat).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270225a_instruiri_extern_amprenta:' || txid_current() THEN
    RAISE EXCEPTION '20270225a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270225a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270225a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270225a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270225a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.hr_personal_extern IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_proiect_setari') IS NULL OR to_regclass('public.hr_personal_extern') IS NULL OR to_regclass('public.instruiri_prezenta') IS NULL
     OR to_regclass('public.instruiri_zi') IS NULL OR to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text)') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270225a: lipsesc obiectele din 20270223a / 20270224a / HR';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname IN ('supraveghetor_extern_id', 'ajutor_permis_extern_id') AND NOT attisdropped)
     OR to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION '20270225a: obiectele exista deja (aplicata?)';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270225a: asteptate exact cele 16 functii fn_instruiri_* din 20270223a + 20270224a';
  END IF;
END $stare$;

-- 1. persoana externă la supraveghetor / „ajutat de”
ALTER TABLE public.instruiri_proiect_setari
  ADD COLUMN supraveghetor_extern_id bigint REFERENCES public.hr_personal_extern(id) ON DELETE RESTRICT,
  ADD COLUMN ajutor_permis_extern_id bigint REFERENCES public.hr_personal_extern(id) ON DELETE RESTRICT,
  ADD CONSTRAINT instruiri_setari_supr_unul_ck CHECK (num_nonnulls(supraveghetor_employee_id, supraveghetor_extern_id) <= 1),
  ADD CONSTRAINT instruiri_setari_ajutor_unul_ck CHECK (num_nonnulls(ajutor_permis_employee_id, ajutor_permis_extern_id) <= 1);
CREATE INDEX instruiri_setari_supr_extern_ix ON public.instruiri_proiect_setari (supraveghetor_extern_id) WHERE supraveghetor_extern_id IS NOT NULL;
CREATE INDEX instruiri_setari_ajutor_extern_ix ON public.instruiri_proiect_setari (ajutor_permis_extern_id) WHERE ajutor_permis_extern_id IS NOT NULL;
COMMENT ON COLUMN public.instruiri_proiect_setari.supraveghetor_extern_id IS 'Supraveghetor ales din personalul extern (hr_personal_extern); exclusiv cu supraveghetor_employee_id; 20270225a';
COMMENT ON COLUMN public.instruiri_proiect_setari.ajutor_permis_extern_id IS 'Permis cu foc „ajutat de” ales din personalul extern (hr_personal_extern); exclusiv cu ajutor_permis_employee_id; 20270225a';
GRANT INSERT (supraveghetor_extern_id, ajutor_permis_extern_id), UPDATE (supraveghetor_extern_id, ajutor_permis_extern_id) ON public.instruiri_proiect_setari TO authenticated;

-- 2. confirmarea legată atomic de prezența generată
DROP FUNCTION public.fn_instruiri_confirma_zi(bigint, text);
CREATE FUNCTION public.fn_instruiri_confirma_zi(p_zi bigint, p_pdf_path text, p_amprenta text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date; v_status text; v_real text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id, z.data INTO v_proiect, v_data FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_pdf_path IS NULL OR btrim(p_pdf_path) = '' THEN
    RAISE EXCEPTION 'calea PDF-ului e obligatorie' USING ERRCODE = 'check_violation';
  END IF;
  IF p_amprenta IS NULL OR p_amprenta !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'amprenta prezentei e obligatorie (sha256 hex)' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status <> 'ciorna' THEN
    RAISE EXCEPTION 'doar ciorna se confirma' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi ORDER BY x.id FOR UPDATE;
  PERFORM 1 FROM public.instruiri_prezenta p WHERE p.proiect_id = v_proiect AND p.data = v_data ORDER BY p.employee_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi) THEN
    RAISE EXCEPTION 'dosarul nu are niciun document' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL) THEN
    RAISE EXCEPTION 'permisul / PV-ul fara numar nu se pot confirma (rezervati numerele)' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_prezenta p WHERE p.proiect_id = v_proiect AND p.data = v_data AND p.prezent AND p.confirmat_la IS NULL) THEN
    RAISE EXCEPTION 'exista persoane prezente neconfirmate' USING ERRCODE = 'check_violation';
  END IF;
  -- prezența curentă (sub lock-urile de mai sus: nimeni n-o poate schimba până la COMMIT) trebuie să fie EXACT cea din care clientul a generat documentele și semnăturile
  SELECT encode(sha256(convert_to(coalesce(string_agg(p.employee_id::text || ':' || octet_length(coalesce(p.tronson_cod, ''))::text || ':' || coalesce(p.tronson_cod, '') || ':' || octet_length(coalesce(p.echipa, ''))::text || ':' || coalesce(p.echipa, ''), E'\n' ORDER BY p.employee_id), ''), 'UTF8')), 'hex')
    INTO v_real FROM public.instruiri_prezenta p WHERE p.proiect_id = v_proiect AND p.data = v_data AND p.prezent;
  IF v_real IS DISTINCT FROM p_amprenta THEN
    RAISE EXCEPTION 'prezenta s-a schimbat fata de documentele generate: reincarca lista si reia' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.instruiri_zi SET status = 'confirmat', pdf_path = p_pdf_path, confirmat_de = auth.uid(), confirmat_la = now(), updated_at = now() WHERE id = p_zi;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_instruiri_confirma_zi(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_confirma_zi(bigint, text, text) TO authenticated, service_role;

DO $post$
DECLARE v_p regprocedure := 'public.fn_instruiri_confirma_zi(bigint,text,text)'::regprocedure;
BEGIN
  IF to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text)') IS NOT NULL THEN
    RAISE EXCEPTION '20270225a: postconditie: varianta veche a functiei mai exista';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR has_function_privilege('anon', v_p, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0)
     OR NOT has_function_privilege('authenticated', v_p, 'EXECUTE') OR NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
    RAISE EXCEPTION '20270225a: postconditie functie (DEFINER / owner / cale / drepturi)';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270225a: postconditie: 16 functii fn_instruiri_*';
  END IF;
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname IN ('supraveghetor_extern_id', 'ajutor_permis_extern_id') AND NOT attisdropped) <> 2
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.instruiri_proiect_setari'::regclass AND conname IN ('instruiri_setari_supr_unul_ck', 'instruiri_setari_ajutor_unul_ck')) <> 2
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.instruiri_proiect_setari'::regclass AND contype = 'f' AND confrelid = 'public.hr_personal_extern'::regclass AND confdeltype = 'r') <> 2 THEN
    RAISE EXCEPTION '20270225a: postconditie coloane / constrangeri';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'supraveghetor_extern_id', 'INSERT, UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'ajutor_permis_extern_id', 'INSERT, UPDATE')
     OR has_column_privilege('anon', 'public.instruiri_proiect_setari', 'supraveghetor_extern_id', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_pv', 'INSERT, UPDATE') THEN
    RAISE EXCEPTION '20270225a: postconditie drepturi pe coloane';
  END IF;
END $post$;
