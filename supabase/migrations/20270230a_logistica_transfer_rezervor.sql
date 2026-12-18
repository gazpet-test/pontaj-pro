-- Version 20270230100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270230a — Logistică: transferul de motorină între rezervoarele proprii (ex. Oscar 1 → Oscar 2), aprobarea A156, varianta B.
--   Un transfer = IEȘIRE din rezervorul sursă + INTRARE în rezervorul destinație + aviz intern de transfer TR-<an>-<nr>, într-UN RPC atomic;
--   anularea inversează ambele stocuri și păstrează rândul (cine, când, de ce). Specificația: docs/logistica/TRANSFER_REZERVOARE.md.
-- Ce creează (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * public.logistica_transferuri_rezervor (registrul transferurilor; RLS: citire pentru conturile logate; NICIUN drept de scriere directă)
--   * public.logistica_transferuri_rezervor_contor (contorul avizelor pe an; nicio citire / scriere pentru clienți)
--   * public.fn_logistica_transfer_rezervor(...) și public.fn_logistica_transfer_rezervor_anuleaza(...): SECURITY DEFINER, search_path fix,
--     EXECUTE doar pentru authenticated; dreptul = public.fn_logistica_alocari_poate_scrie() (owner sau logistica / logistica.active admin|editor)
--   * v_rezervor_consistenta: delta_calc / delta_neexplicat_baseline includ transferurile neanulate (+ intrări, − ieșiri); aceleași 11 coloane
--     (revenirea pune definiția veche cu CREATE OR REPLACE, fără DROP). Celelalte 6 view-uri de motorină NU se schimbă (motivele: specificația).
-- Ordinea lock-urilor (L06), aceeași în transfer și în anulare: (1) advisory pe cheia intenției / pe transfer, apoi (anularea) pe cheia
--   anulării (așteaptă, fără niciun rezervor ținut);
--   (2) doar transferul: rândul contorului anului FOR UPDATE (așteaptă, fără niciun rezervor ținut); (3) cele DOUĂ rezervoare în ordinea id-ului,
--   FOR UPDATE NOWAIT — ocupat = refuz imediat „încearcă din nou”, deci un transfer nu așteaptă NICIODATĂ ținând un rezervor; (4) scrierile pe
--   rândurile deja blocate (FK-ul ia KEY SHARE pe rezervoarele deja ale noastre). Trigger-ele existente de stoc NU se schimbă (rezidual: specificația §6).
-- Refuzurile sunt RAISE cu SQLSTATE PT400 / PT404 / PT409 (PostgREST le dă ca HTTP 400 / 404 / 409 = refuz cert, nimic scris); mesajul = codul.
-- Fișa de securitate a–e (RPC-uri, nu automatizări): (a) nu citesc conținut extern; (b) scriu doar registrul, contorul și stocul celor două
--   rezervoare, nu trimit mesaje, nu ating bani / drepturi; (c) DEFINER cu search_path fix, identitatea = auth.uid(); (d) doar authenticated;
--   (e) fiecare transfer / anulare e un gest explicit al unui om în ecran, cu confirmare; istoricul rămâne.
-- Preflight (sub lock): definiția view-ului = md5 5c058f5aa1417af9a3b500279151b7c0 (extrasul din 18.12.2026) cu security_invoker; funcția de drept
--   = corpul revizuit (md5 4372f65347dd0c73abe769ea148afc09); logistica_rezervoare fără trigger-e proprii; obiectele noi lipsesc.
-- Revenire: supabase/revenire/20270230a_logistica_transfer_rezervor_ROLLBACK.sql (refuză dacă există vreun transfer sau vreun contor).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270230a_logistica_transfer_rezervor:' || txid_current() THEN
    RAISE EXCEPTION '20270230a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270230a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270230a: necesita READ COMMITTED';
  END IF;
  -- lock-urile de mai jos nu stau la coadă în spatele unor tranzacții lungi (o coadă în spatele lor ar bloca alimentările)
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;

DO $stare$
DECLARE v_scale integer;
BEGIN
  IF to_regclass('public.logistica_transferuri_rezervor') IS NOT NULL OR to_regclass('public.logistica_transferuri_rezervor_contor') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_logistica_transfer_rezervor%') THEN
    RAISE EXCEPTION '20270230a: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.logistica_rezervoare') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.v_rezervor_consistenta') IS NULL THEN
    RAISE EXCEPTION '20270230a: lipsesc obiectele de baza';
  END IF;
  -- coloanele citite / scrise de RPC-uri: forma așteptată (id integer PK, stocul numeric cu cel puțin 2 zecimale — cantitatea are cel mult 2)
  IF (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'id' AND NOT a.attisdropped) IS DISTINCT FROM 'integer'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_rezervoare'::regclass AND k.contype = 'p' AND pg_get_constraintdef(k.oid) = 'PRIMARY KEY (id)')
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'tip' AND NOT a.attisdropped) IS DISTINCT FROM 'text'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'activ' AND NOT a.attisdropped) IS DISTINCT FROM 'boolean'
     OR (SELECT a.atttypid FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'capacitate_litri' AND NOT a.attisdropped) IS DISTINCT FROM 'numeric'::regtype
     OR (SELECT a.atttypid FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'stoc_curent_litri' AND NOT a.attisdropped) IS DISTINCT FROM 'numeric'::regtype
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'name' AND NOT a.attisdropped) IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION '20270230a: coloanele logistica_rezervoare / profiles nu au forma asteptata';
  END IF;
  SELECT CASE WHEN a.atttypmod < 0 THEN NULL ELSE (a.atttypmod - 4) & 65535 END INTO v_scale
    FROM pg_attribute a WHERE a.attrelid = 'public.logistica_rezervoare'::regclass AND a.attname = 'stoc_curent_litri';
  IF v_scale IS NOT NULL AND v_scale < 2 THEN
    RAISE EXCEPTION '20270230a: stoc_curent_litri are % zecimale (cantitatea transferului are pana la 2)', v_scale;
  END IF;
  -- stocul îl scriu și trigger-ele EXISTENTE de pe alimentări / achiziții / cesiuni; pe rezervor nu trebuie să existe trigger-e (lock-uri ascunse)
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_rezervoare'::regclass AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION '20270230a: logistica_rezervoare are trigger-e nerevizuite — nimic schimbat';
  END IF;
  -- dreptul: funcția revizuită (20270227b), neschimbată
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_logistica_alocari_poate_scrie()') AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND p.prorettype = 'boolean'::regtype
                   AND md5(replace(p.prosrc, chr(13), '')) = '4372f65347dd0c73abe769ea148afc09') THEN
    RAISE EXCEPTION '20270230a: public.fn_logistica_alocari_poate_scrie() lipseste sau nu e cea revizuita — nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_rezervor_consistenta'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270230a: v_rezervor_consistenta nu e un view al lui postgres';
  END IF;
END $stare$;

-- lock pe view ÎNAINTEA verificării definiției (L14): ALTER … OWNER TO proprietarul lui actual (verificat mai sus: postgres) nu schimbă nimic, dar ia
-- ACCESS EXCLUSIVE DOAR pe view (LOCK TABLE pe un view ar bloca recursiv și tabelele lui, inclusiv alimentările). Ordinea: view → rezervoare (FK).
ALTER VIEW public.v_rezervor_consistenta OWNER TO postgres;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true)) IS DISTINCT FROM '5c058f5aa1417af9a3b500279151b7c0' THEN
    RAISE EXCEPTION '20270230a: definitia v_rezervor_consistenta nu e cea revizuita (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_rezervor_consistenta'::regclass
                   AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_rezervor_consistenta'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270230a: v_rezervor_consistenta nu are exact optiunea security_invoker = on — nimic schimbat';
  END IF;
END $pre$;

-- ─── 1. Registrul transferurilor + contorul avizelor ──────────────────────────────────────────────────────────────────────
CREATE TABLE public.logistica_transferuri_rezervor_contor (
  an integer NOT NULL,
  ultima integer NOT NULL,
  CONSTRAINT logistica_transferuri_rezervor_contor_pkey PRIMARY KEY (an),
  CONSTRAINT ck_ltr_contor_an CHECK (an BETWEEN 2020 AND 2100),
  CONSTRAINT ck_ltr_contor_ultima CHECK (ultima >= 0)
);

CREATE TABLE public.logistica_transferuri_rezervor (
  id bigint GENERATED ALWAYS AS IDENTITY,
  cheie uuid NOT NULL,                        -- cheia intenției (L04), din ecran, aceeași la retrimitere
  numar_aviz text NOT NULL,                   -- TR-<an>-<nr, minim 4 cifre>
  an integer NOT NULL,
  secventa integer NOT NULL,
  rezervor_sursa_id integer NOT NULL,
  rezervor_destinatie_id integer NOT NULL,
  cantitate_litri numeric(12,2) NOT NULL,
  data_transfer date NOT NULL,
  observatii text,
  motiv_stoc text,                            -- obligatoriu când stocul sursei e insuficient sau necunoscut (NULL)
  stoc_sursa_inainte numeric,                 -- fotografia stocurilor la transfer (NULL = necunoscut)
  stoc_destinatie_inainte numeric,
  creat_de uuid NOT NULL,
  creat_de_nume text,
  creat_la timestamptz NOT NULL DEFAULT now(),
  anulat_la timestamptz,
  anulat_de uuid,
  anulat_de_nume text,
  motiv_anulare text,
  cheie_anulare uuid,
  CONSTRAINT logistica_transferuri_rezervor_pkey PRIMARY KEY (id),
  CONSTRAINT fk_ltr_sursa FOREIGN KEY (rezervor_sursa_id) REFERENCES public.logistica_rezervoare(id),
  CONSTRAINT fk_ltr_destinatie FOREIGN KEY (rezervor_destinatie_id) REFERENCES public.logistica_rezervoare(id),
  CONSTRAINT ck_ltr_rezervoare_diferite CHECK (rezervor_sursa_id <> rezervor_destinatie_id),
  CONSTRAINT ck_ltr_cantitate CHECK (cantitate_litri > 0 AND cantitate_litri <= 200000),
  CONSTRAINT ck_ltr_an CHECK (an BETWEEN 2020 AND 2100 AND an = extract(year FROM data_transfer)::integer),
  CONSTRAINT ck_ltr_data CHECK (data_transfer >= DATE '2020-01-01'),
  CONSTRAINT ck_ltr_secventa CHECK (secventa > 0),
  CONSTRAINT ck_ltr_numar CHECK (numar_aviz = 'TR-' || an::text || '-' || lpad(secventa::text, greatest(4, length(secventa::text)), '0')),
  CONSTRAINT ck_ltr_observatii CHECK (observatii IS NULL OR (length(observatii) <= 500 AND observatii ~ '[^[:space:]]')),
  CONSTRAINT ck_ltr_motiv_stoc CHECK (motiv_stoc IS NULL OR (length(motiv_stoc) BETWEEN 3 AND 300 AND motiv_stoc ~ '[^[:space:]]')),
  CONSTRAINT ck_ltr_anulare CHECK (
    (anulat_la IS NULL AND anulat_de IS NULL AND anulat_de_nume IS NULL AND motiv_anulare IS NULL AND cheie_anulare IS NULL)
    OR (anulat_la IS NOT NULL AND anulat_de IS NOT NULL AND cheie_anulare IS NOT NULL AND motiv_anulare IS NOT NULL
        AND length(motiv_anulare) BETWEEN 3 AND 300 AND motiv_anulare ~ '[^[:space:]]'))
);
CREATE UNIQUE INDEX ux_ltr_cheie ON public.logistica_transferuri_rezervor (cheie);
CREATE UNIQUE INDEX ux_ltr_numar_aviz ON public.logistica_transferuri_rezervor (numar_aviz);
CREATE UNIQUE INDEX ux_ltr_an_secventa ON public.logistica_transferuri_rezervor (an, secventa);
CREATE UNIQUE INDEX ux_ltr_cheie_anulare ON public.logistica_transferuri_rezervor (cheie_anulare) WHERE cheie_anulare IS NOT NULL;
CREATE INDEX ix_ltr_sursa ON public.logistica_transferuri_rezervor (rezervor_sursa_id);
CREATE INDEX ix_ltr_destinatie ON public.logistica_transferuri_rezervor (rezervor_destinatie_id);

-- drepturi: citire pentru conturile logate (ca rezervoarele); scrierea DOAR prin RPC-urile de mai jos (nicio cale directă PostgREST, L07)
ALTER TABLE public.logistica_transferuri_rezervor ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_transferuri_rezervor_contor ENABLE ROW LEVEL SECURITY;
CREATE POLICY ltr_select_authenticated ON public.logistica_transferuri_rezervor FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE ALL ON TABLE public.logistica_transferuri_rezervor, public.logistica_transferuri_rezervor_contor FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.logistica_transferuri_rezervor_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.logistica_transferuri_rezervor TO authenticated, service_role;

-- ─── 2. Transferul ────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_logistica_transfer_rezervor(p_cheie uuid, p_sursa integer, p_destinatie integer, p_cantitate numeric, p_data date,
  p_observatii text DEFAULT NULL, p_motiv_stoc text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
-- Ordinea lock-urilor: (1) advisory pe cheie → (2) contorul anului FOR UPDATE → (3) rezervoarele în ordinea id-ului FOR UPDATE NOWAIT → (4) scrieri
DECLARE
  v_uid uuid := auth.uid();
  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;
  v_obs text := nullif(btrim(coalesce(p_observatii, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  v_motiv text := nullif(btrim(coalesce(p_motiv_stoc, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  v_ex public.logistica_transferuri_rezervor%ROWTYPE;
  v_src public.logistica_rezervoare%ROWTYPE;
  v_dst public.logistica_rezervoare%ROWTYPE;
  v_an integer;
  v_secv integer;
  v_numar text;
  v_id bigint;
  v_nume text;
  v_n integer;
  v_src_dupa numeric;
  v_dst_dupa numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  -- forma (nimic citit / scris încă)
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'CHEIE_LIPSA' USING ERRCODE = 'PT400', HINT = 'Lipsește cheia cererii (reîncarcă pagina).'; END IF;
  IF p_sursa IS NULL OR p_destinatie IS NULL THEN RAISE EXCEPTION 'REZERVOR_LIPSA' USING ERRCODE = 'PT400', HINT = 'Alege rezervorul sursă și rezervorul destinație.'; END IF;
  IF p_sursa = p_destinatie THEN RAISE EXCEPTION 'ACELASI_REZERVOR' USING ERRCODE = 'PT400', HINT = 'Sursa și destinația trebuie să fie rezervoare diferite.'; END IF;
  -- cel mult 2 zecimale: stocul are 2 zecimale, altfel s-ar rotunji în tăcere
  IF p_cantitate IS NULL OR p_cantitate <= 0 OR p_cantitate > 200000 OR p_cantitate <> round(p_cantitate, 2) THEN
    RAISE EXCEPTION 'CANTITATE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Cantitatea: peste 0, cel mult 200.000 L, cel mult 2 zecimale.';
  END IF;
  -- ziua de azi = ziua din România (L17); fără transferuri în viitor
  IF p_data IS NULL OR p_data < DATE '2020-01-01' OR p_data > v_azi THEN
    RAISE EXCEPTION 'DATA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Data transferului: între 01.01.2020 și azi.';
  END IF;
  IF v_obs IS NOT NULL AND length(v_obs) > 500 THEN RAISE EXCEPTION 'OBSERVATII_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Observațiile: cel mult 500 de caractere.'; END IF;
  IF v_motiv IS NOT NULL AND (length(v_motiv) < 3 OR length(v_motiv) > 300) THEN
    RAISE EXCEPTION 'MOTIV_STOC_INVALID' USING ERRCODE = 'PT400', HINT = 'Motivul: între 3 și 300 de caractere.';
  END IF;

  -- (1) cheia intenției: retrimiterile aceleiași chei se serializează aici (L04); aceeași cheie + același conținut = rândul existent
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor:' || p_cheie::text, 0));
  SELECT * INTO v_ex FROM public.logistica_transferuri_rezervor t WHERE t.cheie = p_cheie;
  IF FOUND THEN
    IF v_ex.rezervor_sursa_id = p_sursa AND v_ex.rezervor_destinatie_id = p_destinatie AND v_ex.cantitate_litri = p_cantitate
       AND v_ex.data_transfer = p_data AND v_ex.observatii IS NOT DISTINCT FROM v_obs AND v_ex.motiv_stoc IS NOT DISTINCT FROM v_motiv
       AND v_ex.creat_de = v_uid THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'id', v_ex.id, 'numar_aviz', v_ex.numar_aviz, 'anulat', v_ex.anulat_la IS NOT NULL);
    END IF;
    RAISE EXCEPTION 'CHEIE_ALTA' USING ERRCODE = 'PT409', DETAIL = jsonb_build_object('numar_aviz', v_ex.numar_aviz)::text,
      HINT = 'Cheia acestei cereri a fost folosită deja pentru alt transfer (' || v_ex.numar_aviz || '): reîncarcă lista.';
  END IF;

  -- (2) contorul anului (anul DATEI transferului): rândul se creează la primul transfer din an, apoi FOR UPDATE — nu ține încă niciun rezervor
  v_an := extract(year FROM p_data)::integer;
  INSERT INTO public.logistica_transferuri_rezervor_contor (an, ultima) VALUES (v_an, 0) ON CONFLICT (an) DO NOTHING;
  SELECT c.ultima INTO v_secv FROM public.logistica_transferuri_rezervor_contor c WHERE c.an = v_an FOR UPDATE;

  -- (3) ambele rezervoare, în ordinea id-ului, FOR UPDATE NOWAIT: nu se așteaptă niciodată ținând un rezervor (L06)
  BEGIN
    PERFORM 1 FROM (SELECT r.id FROM public.logistica_rezervoare r WHERE r.id IN (p_sursa, p_destinatie) ORDER BY r.id FOR UPDATE NOWAIT) x;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'REZERVOR_OCUPAT' USING ERRCODE = 'PT409', HINT = 'Unul din rezervoare e folosit chiar acum de altă operație: încearcă din nou peste câteva secunde.';
  END;
  -- citite DUPĂ lock (L01)
  SELECT * INTO v_src FROM public.logistica_rezervoare r WHERE r.id = p_sursa;
  IF NOT FOUND THEN RAISE EXCEPTION 'REZERVOR_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Rezervorul sursă nu există.'; END IF;
  SELECT * INTO v_dst FROM public.logistica_rezervoare r WHERE r.id = p_destinatie;
  IF NOT FOUND THEN RAISE EXCEPTION 'REZERVOR_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Rezervorul destinație nu există.'; END IF;
  IF v_src.activ IS NOT TRUE OR v_dst.activ IS NOT TRUE THEN
    RAISE EXCEPTION 'REZERVOR_INACTIV' USING ERRCODE = 'PT409', HINT = 'Transferul se face doar între rezervoare active.';
  END IF;
  IF v_src.tip IS DISTINCT FROM 'rezervor_propriu' OR v_dst.tip IS DISTINCT FROM 'rezervor_propriu' THEN
    RAISE EXCEPTION 'REZERVOR_NU_E_PROPRIU' USING ERRCODE = 'PT409', HINT = 'Transferul se face doar între rezervoarele proprii.';
  END IF;
  -- stocul sursei: insuficient sau NECUNOSCUT (NULL ≠ 0) = refuz, cu excepția unui motiv scris (păstrat pe rând)
  IF v_src.stoc_curent_litri IS NULL AND v_motiv IS NULL THEN
    RAISE EXCEPTION 'STOC_NECUNOSCUT' USING ERRCODE = 'PT409', DETAIL = jsonb_build_object('rezervor', v_src.nume, 'stoc', NULL)::text,
      HINT = 'Stocul rezervorului sursă nu e cunoscut: transferul cere un motiv scris.';
  END IF;
  IF v_src.stoc_curent_litri < p_cantitate AND v_motiv IS NULL THEN
    RAISE EXCEPTION 'STOC_INSUFICIENT' USING ERRCODE = 'PT409', DETAIL = jsonb_build_object('rezervor', v_src.nume, 'stoc', v_src.stoc_curent_litri)::text,
      HINT = 'Stocul rezervorului sursă (' || v_src.stoc_curent_litri || ' L) e mai mic decât cantitatea: transferul cere un motiv scris.';
  END IF;

  -- (4) scrierile, pe rândurile deja blocate
  UPDATE public.logistica_transferuri_rezervor_contor c SET ultima = c.ultima + 1 WHERE c.an = v_an RETURNING c.ultima INTO v_secv;
  v_numar := 'TR-' || v_an::text || '-' || lpad(v_secv::text, greatest(4, length(v_secv::text)), '0');
  SELECT p.name INTO v_nume FROM public.profiles p WHERE p.id = v_uid;
  INSERT INTO public.logistica_transferuri_rezervor (cheie, numar_aviz, an, secventa, rezervor_sursa_id, rezervor_destinatie_id, cantitate_litri, data_transfer,
      observatii, motiv_stoc, stoc_sursa_inainte, stoc_destinatie_inainte, creat_de, creat_de_nume)
    VALUES (p_cheie, v_numar, v_an, v_secv, p_sursa, p_destinatie, p_cantitate, p_data,
      v_obs, v_motiv, v_src.stoc_curent_litri, v_dst.stoc_curent_litri, v_uid, v_nume)
    RETURNING id INTO v_id;
  -- stocul necunoscut (NULL) rămâne necunoscut: NULL − q = NULL (nu devine 0 − q)
  UPDATE public.logistica_rezervoare r SET stoc_curent_litri = r.stoc_curent_litri - p_cantitate WHERE r.id = p_sursa RETURNING r.stoc_curent_litri INTO v_src_dupa;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'stocul sursei nu s-a putut scrie'; END IF;
  UPDATE public.logistica_rezervoare r SET stoc_curent_litri = r.stoc_curent_litri + p_cantitate WHERE r.id = p_destinatie RETURNING r.stoc_curent_litri INTO v_dst_dupa;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'stocul destinatiei nu s-a putut scrie'; END IF;

  RETURN jsonb_build_object('ok', true, 'deja', false, 'id', v_id, 'numar_aviz', v_numar,
    'stoc_sursa_dupa', v_src_dupa, 'stoc_destinatie_dupa', v_dst_dupa,
    -- capacitatea: doar semnalată (ecranul avertizează înainte), nu refuzată
    'depaseste_capacitate', coalesce(v_dst.capacitate_litri > 0 AND v_dst_dupa > v_dst.capacitate_litri, false));
END $fn$;

-- ─── 3. Anularea ──────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_logistica_transfer_rezervor_anuleaza(p_transfer bigint, p_cheie uuid, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
-- Ordinea lock-urilor: (1) advisory pe transfer → (1b) advisory pe cheia anulării → (3) rezervoarele în ordinea id-ului FOR UPDATE NOWAIT →
-- rândul transferului FOR UPDATE → scrieri. Rândul transferului îl blochează doar anularea, serializată de pasul (1); indexul unic al cheii de
-- anulare îl scrie doar anularea, serializată de pasul (1b): nimic nu se așteaptă ținând un rezervor (r2, Jakarinos: fără (1b), două anulări pe
-- transferuri diferite cu aceeași cheie așteptau pe indexul unic ținând rezervoarele).
DECLARE
  v_uid uuid := auth.uid();
  v_motiv text := nullif(btrim(coalesce(p_motiv, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  v_t public.logistica_transferuri_rezervor%ROWTYPE;
  v_nume text;
  v_n integer;
  v_src_dupa numeric;
  v_dst_dupa numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_transfer IS NULL THEN RAISE EXCEPTION 'TRANSFER_LIPSA' USING ERRCODE = 'PT400', HINT = 'Alege transferul.'; END IF;
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'CHEIE_LIPSA' USING ERRCODE = 'PT400', HINT = 'Lipsește cheia cererii (reîncarcă pagina).'; END IF;
  IF v_motiv IS NULL OR length(v_motiv) < 3 OR length(v_motiv) > 300 THEN
    RAISE EXCEPTION 'MOTIV_ANULARE_INVALID' USING ERRCODE = 'PT400', HINT = 'Motivul anulării e obligatoriu: între 3 și 300 de caractere.';
  END IF;

  -- (1) anulările aceluiași transfer se serializează aici
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor_anulare:' || p_transfer::text, 0));
  -- (1b) cheia anulării: anulările cu aceeași cheie (chiar pe transferuri diferite) se serializează aici, ÎNAINTEA rezervoarelor; după el,
  --      verificarea „cheie folosită” vede tot ce s-a comis, iar INSERT-ul în indexul unic nu mai poate aștepta altă tranzacție
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor_cheie_anulare:' || p_cheie::text, 0));
  SELECT * INTO v_t FROM public.logistica_transferuri_rezervor t WHERE t.id = p_transfer;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Transferul nu există.'; END IF;
  IF v_t.anulat_la IS NOT NULL THEN
    -- retrimiterea aceleiași anulări (aceeași cheie, același motiv, același cont) = rezultatul existent; orice altceva = a doua anulare, refuzată
    IF v_t.cheie_anulare = p_cheie AND v_t.motiv_anulare = v_motiv AND v_t.anulat_de = v_uid THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'id', v_t.id, 'numar_aviz', v_t.numar_aviz);
    END IF;
    RAISE EXCEPTION 'DEJA_ANULAT' USING ERRCODE = 'PT409', HINT = 'Transferul ' || v_t.numar_aviz || ' e deja anulat.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_transferuri_rezervor t WHERE t.cheie_anulare = p_cheie) THEN
    RAISE EXCEPTION 'CHEIE_ALTA' USING ERRCODE = 'PT409', HINT = 'Cheia acestei anulări a fost folosită deja: reîncarcă lista.';
  END IF;

  -- (3) rezervoarele (id-urile transferului nu se schimbă niciodată: nicio cale de scriere în afara acestor RPC-uri), apoi rândul
  BEGIN
    PERFORM 1 FROM (SELECT r.id FROM public.logistica_rezervoare r WHERE r.id IN (v_t.rezervor_sursa_id, v_t.rezervor_destinatie_id) ORDER BY r.id FOR UPDATE NOWAIT) x;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'REZERVOR_OCUPAT' USING ERRCODE = 'PT409', HINT = 'Unul din rezervoare e folosit chiar acum de altă operație: încearcă din nou peste câteva secunde.';
  END;
  SELECT * INTO v_t FROM public.logistica_transferuri_rezervor t WHERE t.id = p_transfer FOR UPDATE;
  IF v_t.anulat_la IS NOT NULL THEN RAISE EXCEPTION 'DEJA_ANULAT' USING ERRCODE = 'PT409', HINT = 'Transferul ' || v_t.numar_aviz || ' e deja anulat.'; END IF;

  SELECT p.name INTO v_nume FROM public.profiles p WHERE p.id = v_uid;
  UPDATE public.logistica_transferuri_rezervor t SET anulat_la = now(), anulat_de = v_uid, anulat_de_nume = v_nume, motiv_anulare = v_motiv, cheie_anulare = p_cheie
   WHERE t.id = p_transfer AND t.anulat_la IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'anularea nu s-a putut scrie'; END IF;
  -- inversul transferului: sursa primește înapoi, destinația dă înapoi (poate ajunge sub zero: anularea nu se blochează, ecranul avertizează)
  UPDATE public.logistica_rezervoare r SET stoc_curent_litri = r.stoc_curent_litri + v_t.cantitate_litri WHERE r.id = v_t.rezervor_sursa_id RETURNING r.stoc_curent_litri INTO v_src_dupa;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'stocul sursei nu s-a putut scrie'; END IF;
  UPDATE public.logistica_rezervoare r SET stoc_curent_litri = r.stoc_curent_litri - v_t.cantitate_litri WHERE r.id = v_t.rezervor_destinatie_id RETURNING r.stoc_curent_litri INTO v_dst_dupa;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'stocul destinatiei nu s-a putut scrie'; END IF;

  RETURN jsonb_build_object('ok', true, 'deja', false, 'id', v_t.id, 'numar_aviz', v_t.numar_aviz,
    'stoc_sursa_dupa', v_src_dupa, 'stoc_destinatie_dupa', v_dst_dupa, 'destinatie_sub_zero', coalesce(v_dst_dupa < 0, false));
END $fn$;

REVOKE ALL ON FUNCTION public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text),
  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text),
  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) TO authenticated;

-- ─── 4. v_rezervor_consistenta: transferurile neanulate intră în delta (+ intrări pe destinație, − ieșiri pe sursă) ────────────────
-- Coloanele existente: aceleași nume, tipuri și ordine (achizițiile / alimentările istorice NU includ transferuri); două coloane noi la final.
-- Proprietarul, drepturile (ACL), security_invoker și coloanele vechi (nume + tip exact): aceleași (verificate în același bloc, față de citirea de dinainte).
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_rezervor_consistenta'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_rezervor_consistenta'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  CREATE OR REPLACE VIEW public.v_rezervor_consistenta WITH (security_invoker = on) AS
  WITH ach AS (
    SELECT logistica_achizitii_vrac.rezervor_id,
      COALESCE(sum(logistica_achizitii_vrac.cantitate_litri), 0::numeric) AS total_in
    FROM logistica_achizitii_vrac
    GROUP BY logistica_achizitii_vrac.rezervor_id
  ), alim AS (
    SELECT logistica_alimentari.rezervor_id,
      COALESCE(sum(logistica_alimentari.cantitate_litri), 0::numeric) AS total_out,
      count(*) AS nr_alim
    FROM logistica_alimentari
    WHERE logistica_alimentari.rezervor_id IS NOT NULL
    GROUP BY logistica_alimentari.rezervor_id
  ), tr AS (
    SELECT x.rezervor_id,
      COALESCE(sum(x.intrari), 0::numeric) AS total_tr_in,
      COALESCE(sum(x.iesiri), 0::numeric) AS total_tr_out
    FROM (
      SELECT t.rezervor_destinatie_id AS rezervor_id, t.cantitate_litri::numeric AS intrari, 0::numeric AS iesiri
      FROM logistica_transferuri_rezervor t
      WHERE t.anulat_la IS NULL
      UNION ALL
      SELECT t.rezervor_sursa_id AS rezervor_id, 0::numeric AS intrari, t.cantitate_litri::numeric AS iesiri
      FROM logistica_transferuri_rezervor t
      WHERE t.anulat_la IS NULL
    ) x
    GROUP BY x.rezervor_id
  )
  SELECT r.id,
    r.nume,
    r.capacitate_litri,
    r.stoc_curent_litri AS stoc_raportat,
    COALESCE(ach.total_in, 0::numeric) AS total_achizitii_istoric,
    COALESCE(alim.total_out, 0::numeric) AS total_alimentari_istoric,
    COALESCE(alim.nr_alim, 0::bigint) AS nr_alimentari,
    COALESCE(ach.total_in, 0::numeric) - COALESCE(alim.total_out, 0::numeric) + COALESCE(tr.total_tr_in, 0::numeric) - COALESCE(tr.total_tr_out, 0::numeric) AS delta_calc,
    r.stoc_curent_litri - (COALESCE(ach.total_in, 0::numeric) - COALESCE(alim.total_out, 0::numeric) + COALESCE(tr.total_tr_in, 0::numeric) - COALESCE(tr.total_tr_out, 0::numeric)) AS delta_neexplicat_baseline,
    CASE
      WHEN r.capacitate_litri > 0::numeric THEN round(100.0 * r.stoc_curent_litri / r.capacitate_litri, 1)
      ELSE 0::numeric
    END AS stoc_procent,
    CASE
      WHEN r.capacitate_litri > 0::numeric AND r.stoc_curent_litri < (r.capacitate_litri * COALESCE(r.prag_alerta_procent, 10::numeric) / 100::numeric) THEN true
      ELSE false
    END AS sub_prag_alerta
  FROM logistica_rezervoare r
    LEFT JOIN ach ON ach.rezervor_id = r.id
    LEFT JOIN alim ON alim.rezervor_id = r.id
    LEFT JOIN tr ON tr.rezervor_id = r.id
  WHERE r.activ = true;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_rezervor_consistenta'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl THEN RAISE EXCEPTION '20270230a: drepturile view-ului s-au schimbat (% -> %)', v_acl, v_acl2; END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_rezervor_consistenta'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_col2 IS DISTINCT FROM v_col OR v_col NOT LIKE 'id:integer,nume:text,%,sub_prag_alerta:boolean' THEN
    RAISE EXCEPTION '20270230a: coloanele view-ului (% -> %)', v_col, v_col2;
  END IF;
END $view$;

-- ─── 5. Postcondiții ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE
  v_t regclass := 'public.logistica_transferuri_rezervor'::regclass;
  v_c regclass := 'public.logistica_transferuri_rezervor_contor'::regclass;
  v_s regclass := 'public.logistica_transferuri_rezervor_id_seq'::regclass;
  v_v regclass := 'public.v_rezervor_consistenta'::regclass;
  v_fn regprocedure[] := ARRAY['public.fn_logistica_transfer_rezervor(uuid,integer,integer,numeric,date,text,text)'::regprocedure,
                               'public.fn_logistica_transfer_rezervor_anuleaza(bigint,uuid,text)'::regprocedure];
  v_p regprocedure;
  v_rol text;
  v_dr text;
  v_def text;
BEGIN
  -- tabelele: RLS activ, o singură politică (SELECT pentru authenticated pe registru, niciuna pe contor), nicio scriere directă pentru nimeni
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_t) OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_c)
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = v_t) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = v_t AND p.polname = 'ltr_select_authenticated' AND p.polcmd = 'r' AND p.polpermissive
                      AND p.polroles = ARRAY['authenticated'::regrole::oid] AND pg_get_expr(p.polqual, p.polrelid) = '(auth.uid() IS NOT NULL)')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = v_c) THEN
    RAISE EXCEPTION '20270230a post: RLS / politicile tabelelor noi';
  END IF;
  FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    -- has_table_privilege(rol, t, 'A,B') = adevărat dacă e ORICARE: fiecare drept se verifică separat
    FOREACH v_dr IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(v_rol, v_t, v_dr) OR has_table_privilege(v_rol, v_c, v_dr) THEN
        RAISE EXCEPTION '20270230a post: % are % pe tabelele noi', v_rol, v_dr;
      END IF;
    END LOOP;
    IF has_table_privilege(v_rol, v_c, 'SELECT') THEN RAISE EXCEPTION '20270230a post: % poate citi contorul', v_rol; END IF;
    FOREACH v_dr IN ARRAY ARRAY['USAGE', 'SELECT', 'UPDATE'] LOOP
      IF has_sequence_privilege(v_rol, v_s, v_dr) THEN RAISE EXCEPTION '20270230a post: % are % pe secventa registrului', v_rol, v_dr; END IF;
    END LOOP;
  END LOOP;
  IF has_table_privilege('anon', v_t, 'SELECT') OR NOT has_table_privilege('authenticated', v_t, 'SELECT') OR NOT has_table_privilege('service_role', v_t, 'SELECT')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid IN (v_t, v_c) AND a.attnum > 0 AND a.attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid IN (v_t, v_c, v_s) AND x.grantee = 0) THEN
    RAISE EXCEPTION '20270230a post: drepturile de citire pe registru (authenticated + service_role, nu anon, nu PUBLIC, nimic pe coloane)';
  END IF;
  -- unicitățile (L16)
  IF (SELECT count(*) FROM pg_index i WHERE i.indrelid = v_t AND i.indisunique AND i.indisvalid) <> 5 THEN
    RAISE EXCEPTION '20270230a post: indexurile unice ale registrului (pk, cheie, numar, an+secventa, cheie_anulare)';
  END IF;
  -- funcțiile: DEFINER, proprietar postgres, search_path fix, EXECUTE doar authenticated
  FOREACH v_p IN ARRAY v_fn LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270230a post: functia % (DEFINER / owner / search_path / EXECUTE)', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_logistica_transfer_rezervor%') <> 2 THEN
    RAISE EXCEPTION '20270230a post: exact 2 functii fn_logistica_transfer_rezervor*';
  END IF;
  -- view-ul: security_invoker, proprietarul, aceleași 11 coloane (nume + tip verificate în $view$), definiția cu transferurile neanulate
  v_def := pg_get_viewdef(v_v, true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_v AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = v_v) IS DISTINCT FROM 'postgres'
     OR (SELECT string_agg(a.attname, ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = v_v AND a.attnum > 0 AND NOT a.attisdropped)
        IS DISTINCT FROM 'id,nume,capacitate_litri,stoc_raportat,total_achizitii_istoric,total_alimentari_istoric,nr_alimentari,delta_calc,delta_neexplicat_baseline,stoc_procent,sub_prag_alerta'
     OR v_def NOT LIKE '%FROM logistica_transferuri_rezervor t%' OR v_def NOT LIKE '%t.anulat_la IS NULL%'
     OR v_def NOT LIKE '%COALESCE(tr.total_tr_in, 0::numeric) - COALESCE(tr.total_tr_out, 0::numeric) AS delta_calc%'
     OR md5(v_def) = '5c058f5aa1417af9a3b500279151b7c0' THEN
    RAISE EXCEPTION '20270230a post: v_rezervor_consistenta (security_invoker / proprietar / coloane / transferuri)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270230a_logistica_transfer_rezervor:' || txid_current() THEN
    RAISE EXCEPTION '20270230a: garda finala invalida';
  END IF;
END $post$;
