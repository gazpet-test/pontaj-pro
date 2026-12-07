-- Schelet LOCAL (PGlite) SUPLIMENTAR pentru 20270205a (CTC S4b): izo_suduri la forma PRODUCȚIEI de după 20270117a. NU se rulează pe nicio bază reală.
-- Se încarcă DUPĂ scheletele S0a / S0b / S9a (supabase/tests/20270122a_*, 20270123a_*, 20270126a_*_schelet.sql) și ÎNAINTEA fixturilor și a lanțului de migrări
-- (scripts/pglite/test_ctc_pvla_registru_local.mjs, supabase/tests/20270205a_ctc_pvla_registru_concurenta.sh).
-- DE CE (clona 176, 06.12.2026): dry-run-ul 20270205a insera în izo_suduri un rând sursa = 'dosar' FĂRĂ dosar_import_id; pe producție 20270117a (aplicată) îl refuză cu
--   izo_suduri_dosar_ck, iar scheletul S9a (izo_suduri cu coloana sursa, fără CHECK-ul perechii) nu vedea defectul. 20270117a NU se poate aplica pe baza CTC ($pre$ cere
--   lanțul E4b întreg: izo_declaratii, executie_tevi, executie_pachete_lansare, magazie_bucati, fn_sud_drept, fn_izo_citire, rolurile scriitoare…), deci obiectele ei care
--   guvernează fixturile se reproduc aici VERBATIM (blocurile PARITATE_20270117A_1 / _2, comparate cu textul migrării de proba PGlite): fn_izo_sudura_sursa,
--   izo_dosar_importuri (CHECK-uri, UNIQUE, indexuri), coloanele sursa / dosar_import_id + izo_suduri_dosar_ck + indexul, gărzile fn_izo_dosar_imuabil / fn_izo_dosar_garda,
--   trigger-ul a1_izo_suduri_dosar (ENABLE ALWAYS) și trigger-ele imuabile ale importurilor.
-- Limite declarate: PGlite = o conexiune, superuser `postgres` (gărzile lasă fixturile administrative, ca pe producție); izo_declaratii lipsește → declaratie_id fără FK;
--   fără politici RLS pe izo_dosar_importuri (clienții nu o citesc în probele S4b; RLS activ + REVOKE, ca izo_suduri în scheletul S9a); fără izo_dosar_suduri / izo_dosar_istoric
--   (nu intră în fixturi). Rândurile de import ale fixturilor se scriu ca proprietarul, ca în dry-run-ul S9a (20270126a) care a trecut pe producție.

-- izo_suduri cum o lasă 20261109b pe coloanele atinse de 20270117a: scheletul S9a a pus `sursa` direct (fără pereche) și nu are declaratie_id → se readuce la starea de
-- DINAINTEA lui 20270117a (tabelul e gol aici), ca blocul 1 să se aplice exact ca pe producție (ADD COLUMN sursa / dosar_import_id, DROP NOT NULL, CHECK-ul perechii)
ALTER TABLE public.izo_suduri DROP COLUMN sursa;
ALTER TABLE public.izo_suduri ADD COLUMN declaratie_id bigint NOT NULL, ALTER COLUMN data_sudura SET NOT NULL;

-- PARITATE_20270117A_1_INCEPUT
-- ─────────── O singură definiție a sursei (L19): NULL = fluxul de teren (coloana nu e atinsă de RPC-urile E4b), 'dosar' = import retrospectiv ───────────
CREATE FUNCTION public.fn_izo_sudura_sursa(p_sursa text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(p_sursa, 'teren')
$f$;

-- ─────────── tabelele noi ───────────
CREATE TABLE public.izo_dosar_importuri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  tronson_id bigint NOT NULL REFERENCES public.executie_tronsoane(id),
  import_id text NOT NULL CONSTRAINT izo_dosar_importuri_import_id_ck CHECK (import_id ~ '^[A-Za-z0-9_.:-]{3,80}$'),
  format text NOT NULL CONSTRAINT izo_dosar_importuri_format_ck CHECK (format IN ('centralizator_intern', 'centralizator_dwg')),
  fisier text NOT NULL CONSTRAINT izo_dosar_importuri_fisier_ck CHECK (btrim(fisier) <> '' AND length(fisier) <= 300),
  foaie text NOT NULL CONSTRAINT izo_dosar_importuri_foaie_ck CHECK (btrim(foaie) <> '' AND length(foaie) <= 200),
  fisier_sha256 text NOT NULL CONSTRAINT izo_dosar_importuri_fisier_sha256_ck CHECK (fisier_sha256 ~ '^[0-9a-f]{64}$'),
  payload_sha256 text NOT NULL CONSTRAINT izo_dosar_importuri_payload_sha256_ck CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  -- amprenta stării previzualizate și confirmate (fn_izo_dosar_plan → 'amprenta'), parte din identitatea cererii
  amprenta_plan text NOT NULL CONSTRAINT izo_dosar_importuri_amprenta_ck CHECK (amprenta_plan ~ '^[0-9a-f]{64}$'),
  motiv text NOT NULL CONSTRAINT izo_dosar_importuri_motiv_ck CHECK (length(btrim(motiv)) BETWEEN 3 AND 500),
  n_randuri integer NOT NULL CONSTRAINT izo_dosar_importuri_n_randuri_ck CHECK (n_randuri BETWEEN 1 AND 5000),
  rezultat jsonb CONSTRAINT izo_dosar_importuri_rezultat_ck CHECK (rezultat IS NULL OR jsonb_typeof(rezultat) = 'object'),
  stare text NOT NULL DEFAULT 'aplicat' CONSTRAINT izo_dosar_importuri_stare_ck CHECK (stare IN ('aplicat')),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT izo_dosar_importuri_cheie_uq UNIQUE (proiect_id, import_id)
);
-- sursa = fișierul (sha256) + foaia: aceeași foaie a aceluiași fișier nu se aplică de două ori pe proiect; altă foaie a aceluiași registru = altă sursă
CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256, foaie) WHERE stare = 'aplicat';
CREATE INDEX izo_dosar_importuri_tronson_ix ON public.izo_dosar_importuri (tronson_id, creat_la DESC);

-- izo_suduri: proveniența retrospectivă (coloane NULL pe teren — vezi antetul)
ALTER TABLE public.izo_suduri
  ADD COLUMN sursa text CONSTRAINT izo_suduri_sursa_ck CHECK (sursa IS NULL OR sursa = 'dosar'),
  ADD COLUMN dosar_import_id bigint CONSTRAINT izo_suduri_dosar_import_fk REFERENCES public.izo_dosar_importuri(id);
ALTER TABLE public.izo_suduri ALTER COLUMN declaratie_id DROP NOT NULL;
ALTER TABLE public.izo_suduri ALTER COLUMN data_sudura DROP NOT NULL;
-- toate ramurile fără UNKNOWN (fn_izo_sudura_sursa dă mereu text nenul)
ALTER TABLE public.izo_suduri ADD CONSTRAINT izo_suduri_dosar_ck CHECK (
  (public.fn_izo_sudura_sursa(sursa) = 'dosar') = (dosar_import_id IS NOT NULL)
  AND (public.fn_izo_sudura_sursa(sursa) = 'dosar' OR (declaratie_id IS NOT NULL AND data_sudura IS NOT NULL))
  AND (public.fn_izo_sudura_sursa(sursa) = 'teren' OR declaratie_id IS NULL));
CREATE INDEX izo_suduri_dosar_import_ix ON public.izo_suduri (dosar_import_id) WHERE dosar_import_id IS NOT NULL;
-- PARITATE_20270117A_1_SFARSIT
ALTER TABLE public.izo_dosar_importuri ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.izo_dosar_importuri FROM PUBLIC, anon, authenticated, service_role;

-- PARITATE_20270117A_2_INCEPUT
-- ─────────── gărzile (owner postgres, INVOKER; fără EXECUTE pentru clienți) ───────────
-- jurnalul și importurile nu se șterg / nu se trunchiază; istoricul nu se modifică
CREATE FUNCTION public.fn_izo_dosar_imuabil() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'izo_dosar: % pe % este interzis (istoricul importurilor e imuabil)', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
END $f$;
-- garda provenienței pe izo_suduri (după a0_izo_suduri_proiectie, care verifică imaginea exactă pusă de scriitor):
--   INSERT 'dosar' doar ca izo_montaj_writer (fn_izo_dosar_aplica); INSERT de teren doar ca izo_teren_editor, fără coloanele dosar;
--   sursa nu se schimbă; un rând 'dosar' se modifică doar ca izo_montaj_writer. Fixturile administrative (postgres direct) trec, ca la E4b.
CREATE FUNCTION public.fn_izo_dosar_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  IF current_user = 'postgres' AND session_user = 'postgres' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public.fn_izo_sudura_sursa(NEW.sursa) = 'dosar' THEN
      IF current_user <> 'izo_montaj_writer' THEN RAISE EXCEPTION 'izo_dosar: sudura din dosar se scrie doar prin importul din dosar' USING ERRCODE = '42501'; END IF;
    ELSE
      IF current_user <> 'izo_teren_editor' OR NEW.dosar_import_id IS NOT NULL THEN
        RAISE EXCEPTION 'izo_dosar: sudura de teren se scrie doar prin fluxul de teren, fara coloanele dosar' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSE
    IF public.fn_izo_sudura_sursa(NEW.sursa) IS DISTINCT FROM public.fn_izo_sudura_sursa(OLD.sursa) THEN
      RAISE EXCEPTION 'izo_dosar: sursa unei suduri nu se schimba' USING ERRCODE = '42501';
    END IF;
    IF public.fn_izo_sudura_sursa(OLD.sursa) = 'dosar' AND current_user <> 'izo_montaj_writer' THEN
      RAISE EXCEPTION 'izo_dosar: sudura din dosar se modifica doar prin importul din dosar' USING ERRCODE = '42501';
    END IF;
    IF public.fn_izo_sudura_sursa(OLD.sursa) = 'teren' AND NEW.dosar_import_id IS NOT NULL THEN
      RAISE EXCEPTION 'izo_dosar: coloanele dosar nu se pun pe o sudura de teren' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER a1_izo_suduri_dosar BEFORE INSERT OR UPDATE ON public.izo_suduri FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_garda();
ALTER TABLE public.izo_suduri ENABLE ALWAYS TRIGGER a1_izo_suduri_dosar;
CREATE TRIGGER a0_izo_dosar_imuabil BEFORE DELETE ON public.izo_dosar_importuri FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_truncate BEFORE TRUNCATE ON public.izo_dosar_importuri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
-- PARITATE_20270117A_2_SFARSIT
ALTER TABLE public.izo_dosar_importuri ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;

-- ștampilele STUB-urilor porților Izometrie, REFĂCUTE: funcțiile fn_izo_ noi din pg_proc schimbă fn_izo_porti_e4b_definitii(), iar porțile trebuie să fie verzi
-- înaintea primei migrări a lanțului (20270122a $pre$). Același bloc $stampile$ ca în scheletul S9a (verificat de proba PGlite).
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;
