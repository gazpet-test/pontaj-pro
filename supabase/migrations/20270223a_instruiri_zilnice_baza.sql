-- Version 20270223120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270217a).
-- 20270223a_instruiri_zilnice_baza — Instruiri zilnice de șantier (cererea owner-ului 12.12.2026): baza de date pentru cele 3 documente zilnice
--   (permis de lucru cu foc, listă echipamente, PV de instruire SSM), generate din ERP pe proiect / tronson / echipă.
-- Ce face (o tranzacție):
--   1. public.executie_proiecte: 6 coloane noi, toate cu implicit / NULL (nimic existent nu se schimbă):
--        instruiri_active (implicit false — funcția se pornește pe proiect, test: Lot 1 și Lot 2), supraveghetor_employee_id (rolul nou „Supraveghetor
--        șantier”, FK employees), cod_transgaz (textul din subsolul documentelor, ex. „29-30-TGN-HSE-DOC-00001”, identic pe toate cele 3), isu_text
--        (ISU la care se anunță, ex. „ISU DR.TR.SEVERIN”), instruiri_nr_permis / instruiri_nr_pv (contoarele „următorul număr”, setate de owner).
--   2. public.instruiri_prezenta — cine e la instruire în ziua D pe ce tronson / echipă. Pontajul (pontaj_records) rămâne NEATINS (salarii!):
--        lista zilei = pontații zilei, iar mutarea / debifarea făcută de MP se ține AICI. Un om are un singur loc pe zi (UNIQUE data + employee_id).
--   3. public.instruiri_zi — „dosarul zilei” pe proiect (un rând pe proiect și zi): starea (ciorna → confirmat → trimis / anulat), PDF-ul unic,
--        confirmarea MP, trimiterea (cui, când), salvarea pe NAS.
--   4. public.instruiri_zi_doc — documentele din dosar (permis_foc / utilaje / pv_instruire), cu numărul de ordine (unic pe proiect și tip).
--   5. public.instruiri_semnatura_invitatii — invitația „înregistrează-ți semnătura” (telefon / tabletă): se ține DOAR hash-ul tokenului, cu expirare.
--   6. public.instruiri_scanuri — fișierul semnat de mână, încărcat în ERP (până au toți semnătură electronică).
--   7. public.fn_instruiri_rezerva_numere(dosar) — numerele permisului / PV-ului, FĂRĂ goluri (un singur pas atomic, idempotent), SECURITY INVOKER: cine nu poate scrie pe proiect
--        (RLS pe executie_proiecte) nu primește număr.
--   RLS pe toate tabelele noi, cu aceleași funcții de acces ca restul modulului Execuție (fn_executie_acces_*); invitațiile: doar owner / superadmin /
--   manager_santier / HR cu date personale. Drepturi: authenticated + service_role (funcțiile de trimitere / semnătură publică vin în PR-urile următoare).
--   8. 4 triggere de gardă (zi / prezență / documente / contoare): starea, proveniența confirmării, înghețarea după confirmare, numerele doar din rezervare.
-- IZO_PORTI: executie_proiecte (coloane + trigger) e amprentat de porțile Izometrie → ritualul din docs/izometrie/PORTI_REGULA.md e în migrare și în revenire
--   (PRE verde, ștampilele calculate, POST verde, în aceeași tranzacție).
-- Ce NU face: nu atinge pontaj_records / SalariiPage / nicio funcție sau trigger existent, nu scrie date (nici măcar implicitele pe proiecte: Lot 1 / Lot 2
--   se setează separat, cu „da”), nu creează bucket de storage (urmează cu ecranul MP), nu creează automatizări (trimiterea Resend + NAS vine în PR-ul E4,
--   cu fișa a–e din CLAUDE.md pct. 7).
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
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270223a: porti Izometrie invalide inainte de migrare: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie
LOCK TABLE public.executie_proiecte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL
     OR to_regprocedure('public.fn_executie_acces_proprii_citire()') IS NULL
     OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270223a: lipsesc tabelele / functiile de acces Executie';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.executie_proiecte'::regclass AND NOT attisdropped
               AND attname IN ('instruiri_active', 'supraveghetor_employee_id', 'cod_transgaz', 'isu_text', 'instruiri_nr_permis', 'instruiri_nr_pv'))
     OR to_regclass('public.instruiri_prezenta') IS NOT NULL OR to_regclass('public.instruiri_zi') IS NOT NULL
     OR to_regclass('public.instruiri_zi_doc') IS NOT NULL OR to_regclass('public.instruiri_semnatura_invitatii') IS NOT NULL
     OR to_regclass('public.instruiri_scanuri') IS NOT NULL
     OR to_regprocedure('public.fn_instruiri_rezerva_numere(bigint)') IS NOT NULL
     OR to_regprocedure('public.fn_instruiri_zi_garda()') IS NOT NULL OR to_regprocedure('public.fn_instruiri_prezenta_garda()') IS NOT NULL
     OR to_regprocedure('public.fn_instruiri_doc_garda()') IS NOT NULL OR to_regprocedure('public.fn_instruiri_contoare_garda()') IS NOT NULL THEN
    RAISE EXCEPTION '20270223a: obiectele exista deja (aplicata?)';
  END IF;
END $stare$;

-- 1. coloane noi pe proiect (toate cu implicit / NULL)
ALTER TABLE public.executie_proiecte
  ADD COLUMN instruiri_active boolean NOT NULL DEFAULT false,
  ADD COLUMN supraveghetor_employee_id integer REFERENCES public.employees(id),
  ADD COLUMN cod_transgaz text,
  ADD COLUMN isu_text text,
  ADD COLUMN instruiri_nr_permis integer NOT NULL DEFAULT 1,
  ADD COLUMN instruiri_nr_pv integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT executie_proiecte_instruiri_nr_ck CHECK (instruiri_nr_permis >= 1 AND instruiri_nr_pv >= 1);
COMMENT ON COLUMN public.executie_proiecte.supraveghetor_employee_id IS 'Rol „Supraveghetor șantier” (permis de lucru cu foc: supraveghere); 20270223a';
COMMENT ON COLUMN public.executie_proiecte.cod_transgaz IS 'Codificarea Transgaz din subsolul instruirilor zilnice, identică pe cele 3 documente (ex. 29-30-TGN-HSE-DOC-00001); 20270223a';
COMMENT ON COLUMN public.executie_proiecte.instruiri_nr_permis IS 'Următorul număr de ordine al permisului de lucru cu foc (nu e numărul contractului); 20270223a';
COMMENT ON COLUMN public.executie_proiecte.instruiri_nr_pv IS 'Următorul număr de ordine al PV de instruire (la afișare: număr + litera echipei); 20270223a';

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
  CONSTRAINT instruiri_zi_status_ck CHECK (status IN ('ciorna', 'confirmat', 'trimis', 'anulat')),
  CONSTRAINT instruiri_zi_confirmare_ck CHECK (status NOT IN ('confirmat', 'trimis') OR (confirmat_la IS NOT NULL AND confirmat_de IS NOT NULL AND pdf_path IS NOT NULL)),
  CONSTRAINT instruiri_zi_trimis_ck CHECK (status <> 'trimis' OR trimis_la IS NOT NULL),
  CONSTRAINT instruiri_zi_pdf_ck CHECK (pdf_path IS NULL OR btrim(pdf_path) <> ''),
  CONSTRAINT instruiri_zi_nas_ck CHECK (NOT nas_synced OR (nas_path IS NOT NULL AND nas_salvat_la IS NOT NULL AND pdf_path IS NOT NULL)),
  CONSTRAINT instruiri_zi_id_proiect_uk UNIQUE (id, proiect_id)
);
CREATE INDEX instruiri_zi_data_ix ON public.instruiri_zi (data, status);
-- coada workerului NAS (ca facturi_emise: pdf_path nenul si nas_synced = false)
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
  CONSTRAINT instruiri_zi_doc_numar_text_ck CHECK (numar_text IS NULL OR (numar IS NOT NULL AND numar_text = numar::text || CASE WHEN tip = 'pv_instruire' THEN coalesce(echipa, '') ELSE '' END)),
  CONSTRAINT instruiri_zi_doc_tip_ck CHECK (tip IN ('permis_foc', 'utilaje', 'pv_instruire')),
  CONSTRAINT instruiri_zi_doc_echipa_ck CHECK (echipa IS NULL OR echipa ~ '^[A-Z]$'),
  CONSTRAINT instruiri_zi_doc_numar_ck CHECK (numar IS NULL OR numar >= 1),
  CONSTRAINT instruiri_zi_doc_utilaje_fara_numar_ck CHECK (tip <> 'utilaje' OR (numar IS NULL AND numar_text IS NULL))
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
  CONSTRAINT instruiri_sem_inv_expirare_ck CHECK (expira_la > creat_la)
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

-- 7. Numerele permisului / PV-ului, FARA goluri (decizia owner-ului 12.12.2026): rezervarea e un singur pas atomic pe dosarul zilei (rand dosar FOR UPDATE →
--    UPDATE contor ... RETURNING → numar pe document), idempotent (doar documentele fara numar), SECURITY INVOKER (RLS pe executie_proiecte decide cine poate).
--    Numerele nu se mai pot scrie / schimba / sterge de client (garda documentului); un dosar cu documente numerotate nu se mai sterge, doar se anuleaza
--    (numarul ramane consumat de un document anulat, ca intr-un registru). Browserul: rezerva → construieste PDF-ul cu numerele → incarca → confirma.
CREATE FUNCTION public.fn_instruiri_rezerva_numere(p_zi bigint) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE z public.instruiri_zi%ROWTYPE; d record; v integer; v_status text;
BEGIN
  SELECT * INTO z FROM public.instruiri_zi WHERE id = p_zi;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- ordinea lock-urilor (aceeasi ca in garzi): randurile documentelor (in ordinea id) → cheia advisory → contorul proiectului
  PERFORM 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL ORDER BY x.id FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtextextended('instruiri:' || z.proiect_id || ':' || z.data, 0));
  SELECT y.status INTO v_status FROM public.instruiri_zi y WHERE y.id = p_zi;
  IF v_status IS DISTINCT FROM 'ciorna' THEN
    RAISE EXCEPTION 'numerele se rezerva doar pe ciorna' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('instruiri.rpc', txid_current()::text, true);
  FOR d IN SELECT x.id, x.tip FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL
           ORDER BY x.tip, coalesce(x.tronson_cod, ''), coalesce(x.echipa, ''), x.id LOOP
    v := NULL;
    IF d.tip = 'permis_foc' THEN
      UPDATE public.executie_proiecte SET instruiri_nr_permis = instruiri_nr_permis + 1 WHERE id = z.proiect_id RETURNING instruiri_nr_permis - 1 INTO v;
    ELSE
      UPDATE public.executie_proiecte SET instruiri_nr_pv = instruiri_nr_pv + 1 WHERE id = z.proiect_id RETURNING instruiri_nr_pv - 1 INTO v;
    END IF;
    IF v IS NULL THEN
      RAISE EXCEPTION 'proiect inexistent sau fara drept de scriere' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE public.instruiri_zi_doc SET numar = v WHERE id = d.id;
  END LOOP;
  PERFORM set_config('instruiri.rpc', '', true);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tip', x.tip, 'tronson_cod', x.tronson_cod, 'echipa', x.echipa, 'numar', x.numar, 'numar_text', x.numar_text)
                                    ORDER BY x.tip, x.tronson_cod, x.echipa, x.id), '[]'::jsonb)
            FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi);
END $fn$;
REVOKE ALL ON FUNCTION public.fn_instruiri_rezerva_numere(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_rezerva_numere(bigint) TO authenticated, service_role;

-- 7b. Contoarele „următorul număr” nu se scriu liber din client (fără goluri): le mișcă doar rezervarea (+1, în tranzacția ei) sau owner-ul (setează numărul de pornire,
--    cu „da” — Răzvan stabilește numărul real după ce sistemul e gata). Declanșat DOAR când UPDATE-ul atinge aceste două coloane.
CREATE FUNCTION public.fn_instruiri_contoare_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.instruiri_nr_permis = OLD.instruiri_nr_permis AND NEW.instruiri_nr_pv = OLD.instruiri_nr_pv THEN
    RETURN NEW;
  END IF;
  IF coalesce(current_setting('instruiri.rpc', true), '') = txid_current()::text THEN
    IF NEW.instruiri_nr_permis - OLD.instruiri_nr_permis NOT IN (0, 1) OR NEW.instruiri_nr_pv - OLD.instruiri_nr_pv NOT IN (0, 1) THEN
      RAISE EXCEPTION 'rezervarea mareste un contor cu cel mult 1' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'contoarele de numere le seteaza doar owner-ul (sau rezervarea)' USING ERRCODE = 'insufficient_privilege';
END $fn$;
CREATE TRIGGER trg_instruiri_contoare_garda BEFORE UPDATE OF instruiri_nr_permis, instruiri_nr_pv ON public.executie_proiecte
FOR EACH ROW EXECUTE FUNCTION public.fn_instruiri_contoare_garda();
REVOKE ALL ON FUNCTION public.fn_instruiri_contoare_garda() FROM PUBLIC, anon, authenticated;

-- 8. Gărzile de stare și de proveniență (L07 / L08 / L20): oricine scrie ca UTILIZATOR (auth.uid() NU e NULL) trece prin ele; serverul (service_role /
--    postgres: auth.uid() NULL) nu e limitat de ele — doar el scrie trimis_* / nas_*. SECURITY INVOKER, fără SQL dinamic.
CREATE FUNCTION public.fn_instruiri_zi_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    -- serializare cu documentele / prezenta aceleiasi zile (confirmarea vs. modificarile copiilor): aceeasi cheie in cele 3 garzi
    PERFORM pg_advisory_xact_lock(hashtextextended('instruiri:' || OLD.proiect_id || ':' || OLD.data, 0));
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'ciorna' OR NEW.confirmat_de IS NOT NULL OR NEW.confirmat_la IS NOT NULL OR NEW.trimis_la IS NOT NULL OR NEW.trimis_catre IS NOT NULL
       OR NEW.nas_synced OR NEW.nas_path IS NOT NULL OR NEW.nas_salvat_la IS NOT NULL THEN
      RAISE EXCEPTION 'dosarul se creeaza doar ca ciorna, fara confirmare / trimitere / NAS' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.proiect_id <> OLD.proiect_id OR NEW.data <> OLD.data THEN
    RAISE EXCEPTION 'proiectul si data dosarului nu se schimba' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.trimis_la, NEW.trimis_catre, NEW.nas_synced, NEW.nas_path, NEW.nas_salvat_la) IS DISTINCT FROM (OLD.trimis_la, OLD.trimis_catre, OLD.nas_synced, OLD.nas_path, OLD.nas_salvat_la) THEN
    RAISE EXCEPTION 'trimiterea si salvarea pe NAS le scrie doar serverul' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status IN ('trimis', 'anulat') THEN
    RAISE EXCEPTION 'dosarul e inchis (%)', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'confirmat' THEN
    IF NEW.status <> 'anulat' OR (NEW.confirmat_de, NEW.confirmat_la, NEW.pdf_path) IS DISTINCT FROM (OLD.confirmat_de, OLD.confirmat_la, OLD.pdf_path) THEN
      RAISE EXCEPTION 'dosarul confirmat se poate doar anula, nu modifica' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- OLD.status = 'ciorna'
  IF NEW.status = 'confirmat' THEN
    IF NEW.confirmat_de IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'confirmarea se scrie cu contul care confirma' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc d WHERE d.zi_id = NEW.id AND d.tip <> 'utilaje' AND d.numar IS NULL) THEN
      RAISE EXCEPTION 'permisul / PV-ul fara numar nu se pot confirma' USING ERRCODE = 'check_violation';
    END IF;
    NEW.confirmat_la := now();
  ELSIF NEW.status = 'ciorna' THEN
    IF NEW.confirmat_de IS NOT NULL OR NEW.confirmat_la IS NOT NULL THEN
      RAISE EXCEPTION 'ciorna nu are confirmare' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status <> 'anulat' THEN
    RAISE EXCEPTION 'starea % o scrie doar serverul', NEW.status USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_instruiri_zi_garda BEFORE INSERT OR UPDATE ON public.instruiri_zi FOR EACH ROW EXECUTE FUNCTION public.fn_instruiri_zi_garda();

CREATE FUNCTION public.fn_instruiri_prezenta_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_p bigint; v_d date;
BEGIN
  IF auth.uid() IS NULL THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_p := CASE WHEN TG_OP = 'DELETE' THEN OLD.proiect_id ELSE NEW.proiect_id END;
  v_d := CASE WHEN TG_OP = 'DELETE' THEN OLD.data ELSE NEW.data END;
  PERFORM pg_advisory_xact_lock(hashtextextended('instruiri:' || v_p || ':' || v_d, 0));
  IF TG_OP <> 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.instruiri_zi z WHERE z.proiect_id = OLD.proiect_id AND z.data = OLD.data AND z.status IN ('confirmat', 'trimis')) THEN
      RAISE EXCEPTION 'ziua e confirmata: prezenta nu se mai schimba' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi z WHERE z.proiect_id = NEW.proiect_id AND z.data = NEW.data AND z.status IN ('confirmat', 'trimis')) THEN
    RAISE EXCEPTION 'ziua e confirmata: prezenta nu se mai schimba' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.proiect_id <> OLD.proiect_id OR NEW.data <> OLD.data OR NEW.employee_id <> OLD.employee_id) THEN
    RAISE EXCEPTION 'proiectul, data si omul nu se schimba (se muta doar tronsonul / echipa)' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  -- ora confirmarii o pune BD-ul, odata cu schimbarea persoanei; nu se poate edita separat
  IF TG_OP = 'UPDATE' AND NEW.confirmat_de IS NOT DISTINCT FROM OLD.confirmat_de THEN
    NEW.confirmat_la := OLD.confirmat_la;
  ELSIF NEW.confirmat_de IS NOT NULL THEN
    IF NEW.confirmat_de <> auth.uid() THEN
      RAISE EXCEPTION 'confirmarea se scrie cu contul care confirma' USING ERRCODE = 'check_violation';
    END IF;
    NEW.confirmat_la := now();
  ELSE
    NEW.confirmat_la := NULL;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_instruiri_prezenta_garda BEFORE INSERT OR UPDATE OR DELETE ON public.instruiri_prezenta FOR EACH ROW EXECUTE FUNCTION public.fn_instruiri_prezenta_garda();

CREATE FUNCTION public.fn_instruiri_doc_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_p bigint; v_d date; v_zi bigint; v_rpc boolean;
BEGIN
  -- textul numarului il calculeaza BD-ul (numar + litera echipei la PV), pe toate caile
  IF TG_OP <> 'DELETE' THEN
    NEW.numar_text := CASE WHEN NEW.numar IS NULL THEN NULL
                           ELSE NEW.numar::text || CASE WHEN NEW.tip = 'pv_instruire' THEN coalesce(NEW.echipa, '') ELSE '' END END;
  END IF;
  IF auth.uid() IS NULL THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_zi := CASE WHEN TG_OP = 'DELETE' THEN OLD.zi_id ELSE NEW.zi_id END;
  -- ordinea lock-urilor, UNICA pe toate caile: randul propriu (documentul / dosarul) → cheia advisory; NICIUN lock pe randul dosarului din garda documentului
  -- (proiectul si data dosarului sunt imutabile: citirea simpla e sigura; la DELETE ... CASCADE dosarul nu mai e vizibil → fara advisory, deci fara ciclu)
  SELECT z.proiect_id, z.data INTO v_p, v_d FROM public.instruiri_zi z WHERE z.id = v_zi;
  IF v_p IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('instruiri:' || v_p || ':' || v_d, 0));
  END IF;
  IF TG_OP <> 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.instruiri_zi z WHERE z.id = OLD.zi_id AND z.status <> 'ciorna') THEN
      RAISE EXCEPTION 'dosarul nu mai e ciorna: documentele nu se mai schimba' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  v_rpc := coalesce(current_setting('instruiri.rpc', true), '') = txid_current()::text;
  IF TG_OP = 'DELETE' THEN
    IF OLD.numar IS NOT NULL THEN
      RAISE EXCEPTION 'documentul numerotat nu se sterge (dosarul se anuleaza)' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi z WHERE z.id = NEW.zi_id AND z.status <> 'ciorna') THEN
    RAISE EXCEPTION 'dosarul nu mai e ciorna: documentele nu se mai schimba' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.numar IS NOT NULL THEN
    RAISE EXCEPTION 'numarul vine doar din rezervarea numerelor' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.numar IS DISTINCT FROM OLD.numar AND NOT (v_rpc AND OLD.numar IS NULL) THEN
      RAISE EXCEPTION 'numarul nu se schimba (doar rezervarea il pune, o singura data)' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.numar IS NOT NULL AND (NEW.tip <> OLD.tip OR NEW.echipa IS DISTINCT FROM OLD.echipa) THEN
      RAISE EXCEPTION 'tipul si echipa unui document numerotat nu se schimba' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.zi_id <> OLD.zi_id OR NEW.proiect_id <> OLD.proiect_id) THEN
    RAISE EXCEPTION 'documentul nu isi schimba dosarul' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_instruiri_doc_garda BEFORE INSERT OR UPDATE OR DELETE ON public.instruiri_zi_doc FOR EACH ROW EXECUTE FUNCTION public.fn_instruiri_doc_garda();
REVOKE ALL ON FUNCTION public.fn_instruiri_zi_garda(), public.fn_instruiri_prezenta_garda(), public.fn_instruiri_doc_garda() FROM PUBLIC, anon, authenticated;

-- RLS + drepturi
ALTER TABLE public.instruiri_prezenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_zi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_zi_doc ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_semnatura_invitatii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruiri_scanuri ENABLE ROW LEVEL SECURITY;

CREATE POLICY instruiri_prezenta_sel ON public.instruiri_prezenta FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_prezenta_ins ON public.instruiri_prezenta FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_prezenta_upd ON public.instruiri_prezenta FOR UPDATE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]))
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_prezenta_del ON public.instruiri_prezenta FOR DELETE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));

CREATE POLICY instruiri_zi_sel ON public.instruiri_zi FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_zi_ins ON public.instruiri_zi FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_zi_upd ON public.instruiri_zi FOR UPDATE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]))
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_zi_del ON public.instruiri_zi FOR DELETE TO authenticated
  USING (status = 'ciorna' AND NOT EXISTS (SELECT 1 FROM public.instruiri_zi_doc d WHERE d.zi_id = instruiri_zi.id AND d.numar IS NOT NULL)
         AND ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[])));

CREATE POLICY instruiri_zi_doc_sel ON public.instruiri_zi_doc FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_zi_doc_ins ON public.instruiri_zi_doc FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_zi_doc_upd ON public.instruiri_zi_doc FOR UPDATE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]))
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_zi_doc_del ON public.instruiri_zi_doc FOR DELETE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));

CREATE POLICY instruiri_scanuri_sel ON public.instruiri_scanuri FOR SELECT TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_citire())::bigint[]));
CREATE POLICY instruiri_scanuri_ins ON public.instruiri_scanuri FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));
CREATE POLICY instruiri_scanuri_del ON public.instruiri_scanuri FOR DELETE TO authenticated
  USING ((SELECT public.fn_executie_acces_nerestrans()) OR proiect_id = ANY ((SELECT public.fn_executie_acces_proprii_scriere())::bigint[]));

-- invitațiile: doar owner / superadmin / manager_santier / HR cu date personale (cine „trimite linkul”); validarea tokenului o face funcția publică din PR-ul E3 (service_role)
CREATE POLICY instruiri_sem_inv_sel ON public.instruiri_semnatura_invitatii FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));
CREATE POLICY instruiri_sem_inv_ins ON public.instruiri_semnatura_invitatii FOR INSERT TO authenticated
  WITH CHECK (creat_de = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));

REVOKE ALL ON public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc, public.instruiri_semnatura_invitatii, public.instruiri_scanuri FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc, public.instruiri_scanuri TO authenticated;
GRANT SELECT, INSERT ON public.instruiri_semnatura_invitatii TO authenticated;
GRANT ALL ON public.instruiri_prezenta, public.instruiri_zi, public.instruiri_zi_doc, public.instruiri_semnatura_invitatii, public.instruiri_scanuri TO service_role;

-- Ritualul porților Izometrie (docs/izometrie/PORTI_REGULA.md; executie_proiecte e amprentat): PRE verde (în $pre$), schimbările, ștampilele calculate, POST verde
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;
DO $post$
DECLARE v_t text[] := ARRAY['instruiri_prezenta', 'instruiri_zi', 'instruiri_zi_doc', 'instruiri_semnatura_invitatii', 'instruiri_scanuri']; v_x text;
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.executie_proiecte'::regclass AND NOT attisdropped
        AND attname IN ('instruiri_active', 'supraveghetor_employee_id', 'cod_transgaz', 'isu_text', 'instruiri_nr_permis', 'instruiri_nr_pv')) <> 6 THEN
    RAISE EXCEPTION '20270223a: postconditie coloane executie_proiecte';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity AND c.relname = ANY (v_t)) <> 5 THEN
    RAISE EXCEPTION '20270223a: postconditie RLS';
  END IF;
  -- politicile: EXACT cele 17 (tabela.nume), pe cele 5 tabele
  IF (SELECT array_agg(p.tablename || '.' || p.policyname ORDER BY p.tablename, p.policyname) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = ANY (v_t))
     IS DISTINCT FROM ARRAY['instruiri_prezenta.instruiri_prezenta_del', 'instruiri_prezenta.instruiri_prezenta_ins', 'instruiri_prezenta.instruiri_prezenta_sel', 'instruiri_prezenta.instruiri_prezenta_upd',
       'instruiri_scanuri.instruiri_scanuri_del', 'instruiri_scanuri.instruiri_scanuri_ins', 'instruiri_scanuri.instruiri_scanuri_sel',
       'instruiri_semnatura_invitatii.instruiri_sem_inv_ins', 'instruiri_semnatura_invitatii.instruiri_sem_inv_sel',
       'instruiri_zi.instruiri_zi_del', 'instruiri_zi.instruiri_zi_ins', 'instruiri_zi.instruiri_zi_sel', 'instruiri_zi.instruiri_zi_upd',
       'instruiri_zi_doc.instruiri_zi_doc_del', 'instruiri_zi_doc.instruiri_zi_doc_ins', 'instruiri_zi_doc.instruiri_zi_doc_sel', 'instruiri_zi_doc.instruiri_zi_doc_upd']::text[] THEN
    RAISE EXCEPTION '20270223a: postconditie politici (lista exacta)';
  END IF;
  -- drepturile: anon nimic pe nicio tabela; authenticated fara TRUNCATE / REFERENCES / TRIGGER; invitatiile doar SELECT + INSERT
  FOREACH v_x IN ARRAY v_t LOOP
    IF has_table_privilege('anon', 'public.' || v_x, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       OR has_table_privilege('authenticated', 'public.' || v_x, 'TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION '20270223a: postconditie drepturi tabela %', v_x;
    END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'UPDATE, DELETE')
     OR NOT has_table_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'SELECT, INSERT') THEN
    RAISE EXCEPTION '20270223a: postconditie drepturi invitatii';
  END IF;
  -- functiile: INVOKER; numerotarea doar authenticated / service_role; gardile de trigger fara EXECUTE pentru clienti
  IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = ANY (ARRAY['public.fn_instruiri_rezerva_numere(bigint)'::regprocedure, 'public.fn_instruiri_zi_garda()'::regprocedure,
        'public.fn_instruiri_prezenta_garda()'::regprocedure, 'public.fn_instruiri_doc_garda()'::regprocedure, 'public.fn_instruiri_contoare_garda()'::regprocedure]) AND prosecdef) THEN
    RAISE EXCEPTION '20270223a: functiile trebuie sa fie INVOKER';
  END IF;
  IF has_function_privilege('anon', 'public.fn_instruiri_rezerva_numere(bigint)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.fn_instruiri_rezerva_numere(bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_instruiri_zi_garda()', 'EXECUTE') OR has_function_privilege('anon', 'public.fn_instruiri_prezenta_garda()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_instruiri_contoare_garda()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270223a: postconditie drepturi functii';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('trg_instruiri_zi_garda', 'trg_instruiri_prezenta_garda', 'trg_instruiri_doc_garda', 'trg_instruiri_contoare_garda') AND tgenabled = 'O') <> 4 THEN
    RAISE EXCEPTION '20270223a: postconditie triggere';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_proiecte WHERE instruiri_active OR supraveghetor_employee_id IS NOT NULL OR cod_transgaz IS NOT NULL
               OR isu_text IS NOT NULL OR instruiri_nr_permis <> 1 OR instruiri_nr_pv <> 1) THEN
    RAISE EXCEPTION '20270223a: postconditie: coloanele noi trebuie sa fie pe implicit';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270223a: porti Izometrie invalide dupa migrare: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
