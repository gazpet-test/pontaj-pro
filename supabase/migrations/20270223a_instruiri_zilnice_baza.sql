-- Version 20270223120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează coordonatorul / pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270217a).
-- 20270223a_instruiri_zilnice_baza — Instruiri zilnice de șantier (cererea owner-ului 12.12.2026): baza de date pentru cele 3 documente zilnice
--   (permis de lucru cu foc, listă echipamente, PV de instruire SSM), generate din ERP pe proiect / tronson / echipă.
-- REFĂCUT 12.12.2026 (varianta A a owner-ului): NICIO atingere pe executie_proiecte (fără coloane, fără trigger) → fără ritualul porților Izometrie și fără
--   funcții-gardă; setările pe proiect stau în tabelul nou instruiri_proiect_setari. Toate SCRIERILE pe tabelele de lucru trec prin RPC-uri SECURITY DEFINER
--   cu verificare de drept în cod (clienții au doar SELECT) → nicio cale de scriere directă de ocolit, nicio variabilă de sesiune de falsificat, o SINGURĂ
--   ordine a lock-urilor: rândul dosarului → rândurile copil (în ordinea id) → rândul de setări (contoare).
-- Ce face (o tranzacție):
--   1. public.instruiri_proiect_setari — un rând pe proiect: comutatorul funcției (implicit false), supraveghetorul (rol nou „Supraveghetor șantier”, FK employees),
--        codul Transgaz din subsol (identic pe cele 3 documente), ISU, contoarele „următorul număr” pentru permis și PV. Clienții (project writers) scriu DOAR
--        cele 4 câmpuri de configurare (drept pe coloane); contoarele le mișcă doar rezervarea (+1) sau owner-ul prin RPC.
--   2. public.instruiri_prezenta — cine e la instruire în ziua D pe ce tronson / echipă (pontajul rămâne NEATINS; lista zilei = pontații, mutările / debifările
--        MP-ului se țin aici). Un om, un singur loc pe zi.
--   3. public.instruiri_zi — „dosarul zilei” pe proiect: starea (ciorna → confirmat → trimis / anulat), PDF-ul unic, confirmarea MP, trimiterea, NAS.
--   4. public.instruiri_zi_doc — documentele dosarului (permis_foc / utilaje / pv_instruire), cu numărul de ordine FĂRĂ goluri (unic pe proiect și tip).
--   5. public.instruiri_semnatura_invitatii — invitația „înregistrează-ți semnătura”: doar hash-ul tokenului, cu expirare.
--   6. public.instruiri_scanuri — fișierul semnat de mână, încărcat în ERP.
--   7. RPC-uri (SECURITY DEFINER, search_path fix, EXECUTE doar authenticated / service_role, drept verificat în cod cu fn_executie_acces_*):
--        fn_instruiri_zi_deschide, fn_instruiri_prezenta_seteaza, fn_instruiri_doc_seteaza, fn_instruiri_rezerva_numere, fn_instruiri_confirma_zi,
--        fn_instruiri_anuleaza_zi, fn_instruiri_seteaza_contor (owner). Rezervarea numerelor = un singur pas atomic și idempotent (fără goluri).
-- Ce NU face: nu atinge pontaj_records / SalariiPage / executie_proiecte / nicio funcție sau trigger existent, nu scrie date, nu creează bucket de storage
--   (urmează cu ecranul MP), nu creează automatizări (trimiterea Resend + NAS vine în PR-ul E4, cu fișa a–e din CLAUDE.md pct. 7).
-- Revenire: supabase/revenire/20270223a_instruiri_zilnice_baza_ROLLBACK.sql (refuză dacă tabelele noi conțin rânduri).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270223a_instruiri_zilnice_baza:' || txid_current() THEN
    RAISE EXCEPTION '20270223a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270223a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270223a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270223a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270223a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (FK-urile noi iau SHARE ROW EXCLUSIVE pe tabelele referite)
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL
     OR to_regprocedure('public.fn_executie_acces_proprii_citire()') IS NULL
     OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270223a: lipsesc tabelele / functiile de acces Executie';
  END IF;
  IF to_regclass('public.instruiri_proiect_setari') IS NOT NULL OR to_regclass('public.instruiri_prezenta') IS NOT NULL OR to_regclass('public.instruiri_zi') IS NOT NULL
     OR to_regclass('public.instruiri_zi_doc') IS NOT NULL OR to_regclass('public.instruiri_semnatura_invitatii') IS NOT NULL OR to_regclass('public.instruiri_scanuri') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') THEN
    RAISE EXCEPTION '20270223a: obiectele exista deja (aplicata?)';
  END IF;
END $stare$;

-- 1. setările pe proiect (un rând pe proiect); contoarele NU au drept de scriere pentru clienți
CREATE TABLE public.instruiri_proiect_setari (
  proiect_id bigint PRIMARY KEY REFERENCES public.executie_proiecte(id),
  instruiri_active boolean NOT NULL DEFAULT false,
  supraveghetor_employee_id integer REFERENCES public.employees(id),
  cod_transgaz text,
  isu_text text,
  nr_permis integer NOT NULL DEFAULT 1,
  nr_pv integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruiri_setari_nr_ck CHECK (nr_permis >= 1 AND nr_pv >= 1),
  CONSTRAINT instruiri_setari_cod_ck CHECK (cod_transgaz IS NULL OR btrim(cod_transgaz) <> ''),
  CONSTRAINT instruiri_setari_isu_ck CHECK (isu_text IS NULL OR btrim(isu_text) <> '')
);
COMMENT ON TABLE public.instruiri_proiect_setari IS 'Instruiri zilnice: setarile pe proiect (comutator, supraveghetor, cod Transgaz, ISU, contoarele de numere); 20270223a';
COMMENT ON COLUMN public.instruiri_proiect_setari.nr_permis IS 'Urmatorul numar de ordine al permisului de lucru cu foc (nu e numarul contractului); il misca doar rezervarea (+1) sau owner-ul';
COMMENT ON COLUMN public.instruiri_proiect_setari.nr_pv IS 'Urmatorul numar de ordine al PV de instruire (la afisare: numar + litera echipei); il misca doar rezervarea (+1) sau owner-ul';

-- 2. prezența la instruire pe zi / tronson / echipă
CREATE TABLE public.instruiri_prezenta (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  data date NOT NULL,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  tronson_cod text,
  echipa text,
  prezent boolean NOT NULL DEFAULT true,
  confirmat_de uuid,
  confirmat_la timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruiri_prezenta_zi_om_uk UNIQUE (data, employee_id),
  CONSTRAINT instruiri_prezenta_tronson_ck CHECK (tronson_cod IS NULL OR (btrim(tronson_cod) <> '' AND length(tronson_cod) <= 20)),
  CONSTRAINT instruiri_prezenta_echipa_ck CHECK (echipa IS NULL OR echipa ~ '^[A-Z]$'),
  CONSTRAINT instruiri_prezenta_confirmare_ck CHECK ((confirmat_la IS NULL) = (confirmat_de IS NULL))
);
CREATE INDEX instruiri_prezenta_proiect_zi_ix ON public.instruiri_prezenta (proiect_id, data);

-- 3. dosarul zilei pe proiect
CREATE TABLE public.instruiri_zi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  data date NOT NULL,
  status text NOT NULL DEFAULT 'ciorna',
  pdf_path text,
  confirmat_de uuid,
  confirmat_la timestamptz,
  trimis_la timestamptz,
  trimis_catre text[],
  nas_synced boolean NOT NULL DEFAULT false,
  nas_path text,
  nas_salvat_la timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruiri_zi_proiect_data_uk UNIQUE (proiect_id, data),
  CONSTRAINT instruiri_zi_id_proiect_uk UNIQUE (id, proiect_id),
  CONSTRAINT instruiri_zi_status_ck CHECK (status IN ('ciorna', 'confirmat', 'trimis', 'anulat')),
  CONSTRAINT instruiri_zi_confirmare_ck CHECK (status NOT IN ('confirmat', 'trimis') OR (confirmat_la IS NOT NULL AND confirmat_de IS NOT NULL AND pdf_path IS NOT NULL)),
  CONSTRAINT instruiri_zi_trimis_ck CHECK (status <> 'trimis' OR trimis_la IS NOT NULL),
  CONSTRAINT instruiri_zi_pdf_ck CHECK (pdf_path IS NULL OR btrim(pdf_path) <> ''),
  CONSTRAINT instruiri_zi_nas_ck CHECK (NOT nas_synced OR (nas_path IS NOT NULL AND nas_salvat_la IS NOT NULL AND pdf_path IS NOT NULL))
);
CREATE INDEX instruiri_zi_data_ix ON public.instruiri_zi (data, status);
-- coada workerului NAS (ca facturi_emise: pdf_path nenul și nas_synced = false)
CREATE INDEX instruiri_zi_nas_coada_ix ON public.instruiri_zi (id) WHERE pdf_path IS NOT NULL AND NOT nas_synced;

-- 4. documentele din dosar
CREATE TABLE public.instruiri_zi_doc (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zi_id bigint NOT NULL,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  tip text NOT NULL,
  tronson_cod text,
  echipa text,
  numar integer,
  numar_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruiri_zi_doc_zi_fk FOREIGN KEY (zi_id, proiect_id) REFERENCES public.instruiri_zi (id, proiect_id) ON DELETE CASCADE,
  CONSTRAINT instruiri_zi_doc_tip_ck CHECK (tip IN ('permis_foc', 'utilaje', 'pv_instruire')),
  CONSTRAINT instruiri_zi_doc_echipa_ck CHECK (echipa IS NULL OR echipa ~ '^[A-Z]$'),
  CONSTRAINT instruiri_zi_doc_numar_ck CHECK (numar IS NULL OR numar >= 1),
  CONSTRAINT instruiri_zi_doc_utilaje_fara_numar_ck CHECK (tip <> 'utilaje' OR (numar IS NULL AND numar_text IS NULL)),
  CONSTRAINT instruiri_zi_doc_numar_text_ck CHECK ((numar IS NULL) = (numar_text IS NULL)
    AND (numar_text IS NULL OR numar_text = numar::text || CASE WHEN tip = 'pv_instruire' THEN coalesce(echipa, '') ELSE '' END))
);
CREATE UNIQUE INDEX instruiri_zi_doc_numar_uk ON public.instruiri_zi_doc (proiect_id, tip, numar) WHERE numar IS NOT NULL;
CREATE UNIQUE INDEX instruiri_zi_doc_loc_uk ON public.instruiri_zi_doc (zi_id, tip, coalesce(tronson_cod, ''), coalesce(echipa, ''));

-- 5. invitațiile de semnătură (doar hash-ul tokenului)
CREATE TABLE public.instruiri_semnatura_invitatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  token_hash text NOT NULL,
  canal text NOT NULL DEFAULT 'telefon',
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  expira_la timestamptz NOT NULL,
  folosit_la timestamptz,
  CONSTRAINT instruiri_sem_inv_token_uk UNIQUE (token_hash),
  CONSTRAINT instruiri_sem_inv_canal_ck CHECK (canal IN ('telefon', 'tableta')),
  CONSTRAINT instruiri_sem_inv_hash_ck CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT instruiri_sem_inv_expirare_ck CHECK (expira_la > creat_la AND expira_la <= creat_la + interval '7 days')
);
CREATE INDEX instruiri_sem_inv_om_ix ON public.instruiri_semnatura_invitatii (employee_id);

-- 6. scanurile semnate de mână
CREATE TABLE public.instruiri_scanuri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zi_id bigint NOT NULL,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  fisier_path text NOT NULL,
  fisier_nume text NOT NULL,
  fisier_mime text,
  fisier_size_bytes bigint,
  uploadat_de uuid,
  uploadat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruiri_scanuri_zi_fk FOREIGN KEY (zi_id, proiect_id) REFERENCES public.instruiri_zi (id, proiect_id) ON DELETE CASCADE,
  CONSTRAINT instruiri_scanuri_cale_ck CHECK (btrim(fisier_path) <> '' AND btrim(fisier_nume) <> '')
);
CREATE INDEX instruiri_scanuri_zi_ix ON public.instruiri_scanuri (zi_id);

-- 7. RPC-uri. Toate: SECURITY DEFINER (proprietar postgres), search_path fix, identitate cerută (auth.uid()), drept pe proiect verificat în cod cu aceeași regulă ca
--    politicile Execuției (cont nerestrâns sau proiectul în lista de scriere). ORDINEA LOCK-URILOR, aceeași în toate: rândul dosarului (FOR UPDATE) →
--    rândurile copil (în ordinea id / employee_id) → rândul de setări (contoare). Nicio cheie advisory, nicio variabilă de sesiune.

-- dosarul zilei: îl creează dacă lipsește (proiectul trebuie să aibă funcția pornită)
CREATE FUNCTION public.fn_instruiri_zi_deschide(p_proiect bigint, p_data date) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_zi bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_proiect IS NULL OR p_data IS NULL THEN
    RAISE EXCEPTION 'proiect si data obligatorii' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT (public.fn_executie_acces_nerestrans() OR p_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'fara drept de scriere pe proiect' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.instruiri_proiect_setari s WHERE s.proiect_id = p_proiect AND s.instruiri_active) THEN
    RAISE EXCEPTION 'instruirile zilnice nu sunt pornite pe acest proiect' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p_proiect, p_data) ON CONFLICT (proiect_id, data) DO NOTHING;
  SELECT z.id INTO v_zi FROM public.instruiri_zi z WHERE z.proiect_id = p_proiect AND z.data = p_data;
  RETURN v_zi;
END $fn$;

-- prezența: p_randuri = [{employee_id, tronson_cod, echipa, prezent}]; p_confirma = MP confirmă rândurile trimise (confirmarea = contul care apelează, ora = BD)
CREATE FUNCTION public.fn_instruiri_prezenta_seteaza(p_zi bigint, p_randuri jsonb, p_confirma boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date; v_status text; r record; n integer := 0; k integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id, z.data INTO v_proiect, v_data FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_randuri IS NULL OR jsonb_typeof(p_randuri) <> 'array' THEN
    RAISE EXCEPTION 'p_randuri trebuie sa fie un tablou' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status <> 'ciorna' THEN
    RAISE EXCEPTION 'ziua nu mai e ciorna: prezenta nu se mai schimba' USING ERRCODE = 'check_violation';
  END IF;
  FOR r IN SELECT (x ->> 'employee_id')::integer AS employee_id, nullif(btrim(x ->> 'tronson_cod'), '') AS tronson_cod, nullif(x ->> 'echipa', '') AS echipa,
                  coalesce((x ->> 'prezent')::boolean, true) AS prezent
             FROM jsonb_array_elements(p_randuri) x ORDER BY (x ->> 'employee_id')::integer LOOP
    INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, tronson_cod, echipa, prezent, confirmat_de, confirmat_la)
    VALUES (v_proiect, v_data, r.employee_id, r.tronson_cod, r.echipa, r.prezent, CASE WHEN p_confirma THEN auth.uid() END, CASE WHEN p_confirma THEN now() END)
    ON CONFLICT (data, employee_id) DO UPDATE
      SET tronson_cod = EXCLUDED.tronson_cod, echipa = EXCLUDED.echipa, prezent = EXCLUDED.prezent, updated_at = now(),
          confirmat_de = CASE WHEN p_confirma THEN auth.uid() ELSE NULL END, confirmat_la = CASE WHEN p_confirma THEN now() ELSE NULL END
      WHERE instruiri_prezenta.proiect_id = EXCLUDED.proiect_id;
    GET DIAGNOSTICS k = ROW_COUNT;
    IF k = 0 THEN
      RAISE EXCEPTION 'omul % e deja pe alt proiect in aceeasi zi', r.employee_id USING ERRCODE = 'unique_violation';
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $fn$;

-- documentele ciornei: p_docuri = [{tip, tronson_cod, echipa}] = setul DORIT; adaugă ce lipsește, scoate documentele fără număr care nu mai sunt dorite;
-- un document numerotat nu se scoate (dosarul se anulează)
CREATE FUNCTION public.fn_instruiri_doc_seteaza(p_zi bigint, p_docuri jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_status text; r record; n integer := 0; v_dorite jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id INTO v_proiect FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_docuri IS NULL OR jsonb_typeof(p_docuri) <> 'array' THEN
    RAISE EXCEPTION 'p_docuri trebuie sa fie un tablou' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status <> 'ciorna' THEN
    RAISE EXCEPTION 'dosarul nu mai e ciorna: documentele nu se mai schimba' USING ERRCODE = 'check_violation';
  END IF;
  -- setul dorit, normalizat (tronson / echipa lipsă = șir gol), fără dubluri
  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('tip', x ->> 'tip', 'tronson_cod', coalesce(nullif(btrim(x ->> 'tronson_cod'), ''), ''), 'echipa', coalesce(nullif(x ->> 'echipa', ''), ''))), '[]'::jsonb)
    INTO v_dorite FROM jsonb_array_elements(p_docuri) x;
  -- documentele existente, în ordinea id (blocate în aceeași ordine)
  PERFORM 1 FROM public.instruiri_zi_doc d WHERE d.zi_id = p_zi ORDER BY d.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc d WHERE d.zi_id = p_zi AND d.numar IS NOT NULL
               AND NOT (v_dorite @> jsonb_build_array(jsonb_build_object('tip', d.tip, 'tronson_cod', coalesce(d.tronson_cod, ''), 'echipa', coalesce(d.echipa, ''))))) THEN
    RAISE EXCEPTION 'un document numerotat nu se scoate (dosarul se anuleaza)' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM public.instruiri_zi_doc d WHERE d.zi_id = p_zi AND d.numar IS NULL
    AND NOT (v_dorite @> jsonb_build_array(jsonb_build_object('tip', d.tip, 'tronson_cod', coalesce(d.tronson_cod, ''), 'echipa', coalesce(d.echipa, ''))));
  FOR r IN SELECT x ->> 'tip' AS tip, nullif(x ->> 'tronson_cod', '') AS tronson_cod, nullif(x ->> 'echipa', '') AS echipa
             FROM jsonb_array_elements(v_dorite) x ORDER BY x ->> 'tip', x ->> 'tronson_cod', x ->> 'echipa' LOOP
    INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod, echipa) VALUES (p_zi, v_proiect, r.tip, r.tronson_cod, r.echipa)
    ON CONFLICT (zi_id, tip, coalesce(tronson_cod, ''), coalesce(echipa, '')) DO NOTHING;
    n := n + 1;
  END LOOP;
  RETURN n;
END $fn$;

-- numerele permisului / PV-ului, FĂRĂ goluri: un singur pas atomic și idempotent (doar documentele fără număr); întoarce documentele dosarului
CREATE FUNCTION public.fn_instruiri_rezerva_numere(p_zi bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_status text; d record; v integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id INTO v_proiect FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status <> 'ciorna' THEN
    RAISE EXCEPTION 'numerele se rezerva doar pe ciorna' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi ORDER BY x.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.instruiri_proiect_setari s WHERE s.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'proiectul nu are setari de instruiri' USING ERRCODE = 'check_violation';
  END IF;
  FOR d IN SELECT x.id, x.tip, x.echipa FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL
           ORDER BY x.tip, coalesce(x.tronson_cod, ''), coalesce(x.echipa, ''), x.id LOOP
    IF d.tip = 'permis_foc' THEN
      UPDATE public.instruiri_proiect_setari SET nr_permis = nr_permis + 1, updated_at = now() WHERE proiect_id = v_proiect RETURNING nr_permis - 1 INTO v;
    ELSE
      UPDATE public.instruiri_proiect_setari SET nr_pv = nr_pv + 1, updated_at = now() WHERE proiect_id = v_proiect RETURNING nr_pv - 1 INTO v;
    END IF;
    UPDATE public.instruiri_zi_doc SET numar = v, numar_text = v::text || CASE WHEN d.tip = 'pv_instruire' THEN coalesce(d.echipa, '') ELSE '' END WHERE id = d.id;
  END LOOP;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tip', x.tip, 'tronson_cod', x.tronson_cod, 'echipa', x.echipa, 'numar', x.numar, 'numar_text', x.numar_text)
                                    ORDER BY x.tip, x.tronson_cod, x.echipa, x.id), '[]'::jsonb)
            FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi);
END $fn$;

-- confirmarea MP: PDF-ul e încărcat (cale dată), toate permisele / PV-urile au număr, toată prezența marcată „prezent” e confirmată
CREATE FUNCTION public.fn_instruiri_confirma_zi(p_zi bigint, p_pdf_path text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date; v_status text;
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
  UPDATE public.instruiri_zi SET status = 'confirmat', pdf_path = p_pdf_path, confirmat_de = auth.uid(), confirmat_la = now(), updated_at = now() WHERE id = p_zi;
END $fn$;

-- anularea: din ciornă sau din confirmat (documentele numerotate rămân în registru, numărul rămâne consumat); „trimis” nu se mai anulează
CREATE FUNCTION public.fn_instruiri_anuleaza_zi(p_zi bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id INTO v_proiect FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status NOT IN ('ciorna', 'confirmat') THEN
    RAISE EXCEPTION 'dosarul in starea % nu se mai anuleaza', v_status USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.instruiri_zi SET status = 'anulat', updated_at = now() WHERE id = p_zi;
END $fn$;

-- contoarele „următorul număr”: DOAR owner-ul, DOAR ca număr de PORNIRE (înainte să existe vreun document numerotat de acel tip pe proiect): după emiterea unui număr
-- contorul nu se mai schimbă (altfel ar crea goluri sau coliziuni). Lock-ul pe rândul de setări serializează cu rezervarea (care incrementează sub același lock).
CREATE FUNCTION public.fn_instruiri_seteaza_contor(p_proiect bigint, p_tip text, p_valoare integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner) THEN
    RAISE EXCEPTION 'doar owner-ul seteaza contoarele' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_tip IS NULL OR p_tip NOT IN ('permis_foc', 'pv_instruire') OR p_valoare IS NULL OR p_valoare < 1 THEN
    RAISE EXCEPTION 'tip sau valoare invalide' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.executie_proiecte e WHERE e.id = p_proiect) THEN
    RAISE EXCEPTION 'proiect inexistent' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  INSERT INTO public.instruiri_proiect_setari (proiect_id) VALUES (p_proiect) ON CONFLICT (proiect_id) DO NOTHING;
  PERFORM 1 FROM public.instruiri_proiect_setari s WHERE s.proiect_id = p_proiect FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc d WHERE d.proiect_id = p_proiect AND d.tip = p_tip AND d.numar IS NOT NULL) THEN
    RAISE EXCEPTION 'contorul nu se mai schimba dupa emiterea primului numar' USING ERRCODE = 'check_violation';
  END IF;
  IF p_tip = 'permis_foc' THEN
    UPDATE public.instruiri_proiect_setari SET nr_permis = p_valoare, updated_at = now() WHERE proiect_id = p_proiect;
  ELSE
    UPDATE public.instruiri_proiect_setari SET nr_pv = p_valoare, updated_at = now() WHERE proiect_id = p_proiect;
  END IF;
END $fn$;

REVOKE ALL ON FUNCTION public.fn_instruiri_zi_deschide(bigint, date), public.fn_instruiri_prezenta_seteaza(bigint, jsonb, boolean), public.fn_instruiri_doc_seteaza(bigint, jsonb),
  public.fn_instruiri_rezerva_numere(bigint), public.fn_instruiri_confirma_zi(bigint, text), public.fn_instruiri_anuleaza_zi(bigint),
  public.fn_instruiri_seteaza_contor(bigint, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_zi_deschide(bigint, date), public.fn_instruiri_prezenta_seteaza(bigint, jsonb, boolean), public.fn_instruiri_doc_seteaza(bigint, jsonb),
  public.fn_instruiri_rezerva_numere(bigint), public.fn_instruiri_confirma_zi(bigint, text), public.fn_instruiri_anuleaza_zi(bigint),
  public.fn_instruiri_seteaza_contor(bigint, text, integer) TO authenticated, service_role;

-- RLS + drepturi: citire pe proiect; clienții NU scriu direct în dosar / prezență / documente (doar prin RPC); scanurile și invitațiile: inserare directă
ALTER TABLE public.instruiri_proiect_setari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_prezenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_zi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_zi_doc ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_semnatura_invitatii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_scanuri ENABLE ROW LEVEL SECURITY;

CREATE POLICY instruiri_setari_sel ON public.instruiri_proiect_setari FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_setari_ins ON public.instruiri_proiect_setari FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_setari_upd ON public.instruiri_proiect_setari FOR UPDATE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]))
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));

CREATE POLICY instruiri_prezenta_sel ON public.instruiri_prezenta FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_zi_sel ON public.instruiri_zi FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_zi_doc_sel ON public.instruiri_zi_doc FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));

CREATE POLICY instruiri_scanuri_sel ON public.instruiri_scanuri FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_scanuri_ins ON public.instruiri_scanuri FOR INSERT TO authenticated
  WITH CHECK (uploadat_de = auth.uid() AND ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[])));
CREATE POLICY instruiri_scanuri_del ON public.instruiri_scanuri FOR DELETE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));

-- invitațiile: doar owner / superadmin / manager_santier / HR cu date personale (cine „trimite linkul”); validarea tokenului o face funcția publică din PR-ul E3 (service_role)
CREATE POLICY instruiri_sem_inv_sel ON public.instruiri_semnatura_invitatii FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));
CREATE POLICY instruiri_sem_inv_ins ON public.instruiri_semnatura_invitatii FOR INSERT TO authenticated
  WITH CHECK (creat_de = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));

REVOKE ALL ON public.instruiri_proiect_setari, public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc, public.instruiri_semnatura_invitatii, public.instruiri_scanuri FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc TO authenticated;
GRANT SELECT, INSERT (proiect_id, instruiri_active, supraveghetor_employee_id, cod_transgaz, isu_text), UPDATE (instruiri_active, supraveghetor_employee_id, cod_transgaz, isu_text) ON public.instruiri_proiect_setari TO authenticated;
-- proveniența (uploadat_la, creat_la, folosit_la) o pune serverul: clientul inserează doar câmpurile de conținut
GRANT SELECT, DELETE, INSERT (zi_id, proiect_id, fisier_path, fisier_nume, fisier_mime, fisier_size_bytes, uploadat_de) ON public.instruiri_scanuri TO authenticated;
GRANT SELECT, INSERT (employee_id, token_hash, canal, creat_de, expira_la) ON public.instruiri_semnatura_invitatii TO authenticated;
GRANT ALL ON public.instruiri_proiect_setari, public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc, public.instruiri_semnatura_invitatii, public.instruiri_scanuri TO service_role;

DO $post$
DECLARE v_t text[] := ARRAY['instruiri_proiect_setari', 'instruiri_prezenta', 'instruiri_zi', 'instruiri_zi_doc', 'instruiri_semnatura_invitatii', 'instruiri_scanuri']; v_x text;
  v_f regprocedure[] := ARRAY['public.fn_instruiri_zi_deschide(bigint,date)'::regprocedure, 'public.fn_instruiri_prezenta_seteaza(bigint,jsonb,boolean)'::regprocedure,
    'public.fn_instruiri_doc_seteaza(bigint,jsonb)'::regprocedure, 'public.fn_instruiri_rezerva_numere(bigint)'::regprocedure, 'public.fn_instruiri_confirma_zi(bigint,text)'::regprocedure,
    'public.fn_instruiri_anuleaza_zi(bigint)'::regprocedure, 'public.fn_instruiri_seteaza_contor(bigint,text,integer)'::regprocedure];
  v_p regprocedure;
BEGIN
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity AND c.relname = ANY (v_t)) <> 6 THEN
    RAISE EXCEPTION '20270223a: postconditie RLS';
  END IF;
  -- politicile: EXACT cele 11 (tabela.nume), pe cele 6 tabele
  IF (SELECT array_agg(p.tablename || '.' || p.policyname ORDER BY p.tablename, p.policyname) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = ANY (v_t))
     IS DISTINCT FROM ARRAY['instruiri_prezenta.instruiri_prezenta_sel', 'instruiri_proiect_setari.instruiri_setari_ins', 'instruiri_proiect_setari.instruiri_setari_sel', 'instruiri_proiect_setari.instruiri_setari_upd',
       'instruiri_scanuri.instruiri_scanuri_del', 'instruiri_scanuri.instruiri_scanuri_ins', 'instruiri_scanuri.instruiri_scanuri_sel',
       'instruiri_semnatura_invitatii.instruiri_sem_inv_ins', 'instruiri_semnatura_invitatii.instruiri_sem_inv_sel',
       'instruiri_zi.instruiri_zi_sel', 'instruiri_zi_doc.instruiri_zi_doc_sel']::text[] THEN
    RAISE EXCEPTION '20270223a: postconditie politici (lista exacta)';
  END IF;
  -- drepturile: anon nimic; authenticated doar ce e listat (fara scriere directa pe dosar / prezenta / documente; contoarele nu se scriu din client)
  FOREACH v_x IN ARRAY v_t LOOP
    IF has_table_privilege('anon', 'public.' || v_x, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_table_privilege('authenticated', 'public.' || v_x, 'TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION '20270223a: postconditie drepturi tabela %', v_x;
    END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.instruiri_prezenta', 'INSERT, UPDATE, DELETE') OR has_table_privilege('authenticated', 'public.instruiri_zi', 'INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.instruiri_zi_doc', 'INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.instruiri_scanuri', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_scanuri', 'uploadat_la', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'creat_la', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'folosit_la', 'INSERT, UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.instruiri_scanuri', 'fisier_path', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'token_hash', 'INSERT')
     OR has_table_privilege('authenticated', 'public.instruiri_proiect_setari', 'DELETE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_permis', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_pv', 'INSERT, UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'cod_transgaz', 'INSERT, UPDATE')
     OR NOT has_table_privilege('authenticated', 'public.instruiri_zi', 'SELECT') THEN
    RAISE EXCEPTION '20270223a: postconditie drepturi authenticated';
  END IF;
  -- RPC-urile: DEFINER, proprietar postgres, cale fixa, fara EXECUTE pentru anon / PUBLIC, cu EXECUTE pentru authenticated
  FOREACH v_p IN ARRAY v_f LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR NOT has_function_privilege('authenticated', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270223a: postconditie functie %', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 7
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = ANY (ARRAY['public.instruiri_proiect_setari'::regclass, 'public.instruiri_prezenta'::regclass,
          'public.instruiri_zi'::regclass, 'public.instruiri_zi_doc'::regclass, 'public.instruiri_semnatura_invitatii'::regclass, 'public.instruiri_scanuri'::regclass])) THEN
    RAISE EXCEPTION '20270223a: postconditie: 7 functii, niciun trigger propriu';
  END IF;
END $post$;
