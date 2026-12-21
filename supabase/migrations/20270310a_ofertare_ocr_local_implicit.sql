-- Version 20270310100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270310a - Ofertare: OCR local ca drum IMPLICIT pentru documentele SCANATE (Faza 2, deciziile owner-ului din 21.12.2026 pe raportul F1:
--   Q1 = C (Claude verifica TOATE diferentele dintre cele doua citiri locale, cu rezervare de buget inaintea fiecarui apel si plafon pe
--   licitatie aprobat de owner / responsabil inainte de pornire), Q3 = A cu plasa, Q4 = A, Q5 = DA). Design: docs/ofertare/OCR_LOCAL_IMPLICIT.md.
-- Fluxul:
--   1. Pornirea (ecran, „Proceseaza” / „Pe server”): fn_ofertare_ocrl_porneste(licitatie, plafon) = plafonul de verificare Claude al licitatiei
--      aprobat de cel care porneste (auth.uid() + poarta pe cheltuiala fn_ofertare_poate_cheltui) + pornirea cozii de citire de pe NAS
--      (ofertare_coada_porneste, neschimbata) in ACEEASI tranzactie. Plafon 0 = citire locala fara verificare Claude.
--   2. Workerul NAS (service_role) scoate gratuit textul PDF-urilor cu strat de text (ca azi); un PDF SCANAT nu mai pleaca la edge-ul platit:
--      fn_ofertare_ocrl_cere(document, tokenul garzii de citire, sha256, octeti, pagini) creeaza cererea de citire locala si inchide incercarea
--      garzii („predat”, documentul 'in_lucru') ATOMIC. cerut_de = cel care a pornit coada (din BD), nu un parametru.
--   3. Serverul AI (edge-ul ofertare-ocrl, secretul OCR_LOCAL_SECRET deja folosit de pilot; RPC-urile de server au EXECUTE doar service_role):
--      _preia (token + termen 2 h) -> _pdf (calea, cel mult 5 descarcari) -> _heartbeat -> citirea cu doi cititori in coada locala ->
--      _rezerva / _deconteaza pe fiecare apel Claude (plafonul licitatiei + plafonul lunar general ai_plafon_rezervari, cheie
--      'ofertare-ocr-local') -> _text_scrie (textul pe pagini cu ⟦PAGINA n⟧ in text_extras prin garda de citire + provenienta
--      'ocr_local_neverificat' prin fn_ofertare_cb_text_scrie, atomic) sau _esec.
-- Obiecte NOI (nimic existent nu se schimba; functiile existente sunt doar CHEMATE, cu amprenta verificata mai jos):
--   * ofertare_ocrl_plafon (o linie pe licitatie), ofertare_ocrl_cereri (o cerere pe document + sha256), ofertare_ocrl_rezervari (un apel
--     platit = o rezervare, cheia = uuid-ul apelului); RLS activ, citire doar cu acces Ofertare, scriere DOAR prin functiile de mai jos.
--   * functii SECURITY DEFINER (search_path = public, pg_temp; fara SQL dinamic): ecran (authenticated): _porneste, _plafon_opreste, _anuleaza;
--     worker NAS + server AI (DOAR service_role): _cere, _preia, _pdf, _heartbeat, _rezerva, _deconteaza, _text_scrie, _esec.
-- Identitate (L08): ecranul = auth.uid(); serverul = rolul service_role al edge-ului (poarta lui = secretul din Vault); nimeni nu trimite un
--   utilizator ca parametru (cerut_de / aprobat_de se citesc din BD).
-- Ordinea lock-urilor (L06), aceeasi pe toate caile:
--   * banii:  ofertare_ocrl_plafon (FOR UPDATE) -> ofertare_ocrl_cereri (FOR UPDATE) -> ai_plafon_lunar (prin fn_ai_plafon_*) -> rezervarea.
--   * documentul: ofertare_ingest_garda (FOR UPDATE, prin garda) -> ofertare_ocrl_cereri (FOR UPDATE) -> licitatia FOR KEY SHARE (explicit,
--     inaintea documentului, ca ordinea comuna licitatie -> document din fn_ofertare_cb_text_scrie) -> ofertare_documente_atribuire (prin
--     garda_rezultat, apoi fn_ofertare_cb_text_scrie). Garda e mutexul documentului: toate caile care scriu documentul o iau intai.
--   * rezervarile NU au FK pe licitatie (FK = FOR KEY SHARE pe licitatie, care ar inchide un ciclu cu pornirea).
-- Revenire: supabase/revenire/20270310a_ofertare_ocr_local_implicit_ROLLBACK.sql (refuza daca exista cereri / plafoane / rezervari).
-- Fisa de securitate a-e (CLAUDE.md pct. 7): docs/ofertare/OCR_LOCAL_IMPLICIT.md §5 si antetul supabase/functions/ofertare-ocrl/index.ts.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310a_ofertare_ocr_local_implicit:' || txid_current() THEN
    RAISE EXCEPTION '20270310a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270310a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270310a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE s text; v_amp text; v text;
  -- C_PREFLIGHT inceput
  -- amprenta = md5(corp fara CR | DEFINER | proprietar | configuratie | volatilitate), formula 20270307c; corpurile = cele din migrarile
  -- de pe main (verificate de scripts/pglite/test_ofertare_ocr_local_implicit_local.mjs pe textul migrarilor; pe clona = producția)
  c_dependente CONSTANT jsonb := '{"public.fn_ofertare_poate_cheltui(bigint, uuid)":"5d3426cfda06904a48ed10be70cc5f71",
    "public.ofertare_coada_porneste(text, bigint)":"9fffb75839b719bc729e890e00d9ec85",
    "public.ofertare_ingest_garda_incearca(bigint, bigint, text, text)":"bfcb37070b298424735e99cb613fc133",
    "public.ofertare_ingest_garda_rezultat(bigint, uuid, text, text, bigint, text, text, jsonb)":"41b8d0f969765aea8fac4e7175735537",
    "public.fn_ofertare_cb_text_scrie(bigint, text, text, text, text, integer[])":"a40514612c2cf8f2109f734b577ac391",
    "public.fn_ai_plafon_rezerva(text, numeric, numeric, uuid)":"67c50a2b3cf83393079e7c7f391debd0",
    "public.fn_ai_plafon_deconteaza(bigint, numeric)":"524974e5c3a8dd39129de3b941d6b5ee",
    "public.fn_ofertare_document_eligibil(bigint)":"4f46fa04ee85b8b250ad9f267b284fcd",
    "public.fn_ofertare_eligibilitate(bigint, bigint)":"57a45c02250dce3662676b698bb0a29c",
    "public.ofertare_ingest_garda_notifica(bigint, text)":"7f19c17adb76be6023bc0f49cbbc09c2",
    "public.fn_are_acces_ofertare()":"f9e3859534e951febc041bbee35564ab"}'::jsonb;
  -- C_PREFLIGHT sfarsit
BEGIN
  IF to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.ofertare_licitatii') IS NULL
     OR to_regclass('public.ofertare_documente_atribuire') IS NULL OR to_regclass('public.ofertare_ingest_garda') IS NULL
     OR to_regclass('public.ofertare_ingest_coada') IS NULL OR to_regclass('public.ofertare_doc_texte_prov') IS NULL
     OR to_regclass('public.ai_plafon_lunar') IS NULL OR to_regclass('public.ai_plafon_rezervari') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270310a: lipsesc obiectele de baza';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ofertare\_ocrl\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%') THEN
    RAISE EXCEPTION '20270310a: obiectele ofertare_ocrl_* exista deja (aplicata?)';
  END IF;
  -- dependentele, exact in forma revizuita (corp | DEFINER | proprietar | configuratie | volatilitate)
  FOR s IN SELECT jsonb_object_keys(c_dependente) LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS DISTINCT FROM (c_dependente ->> s) THEN
      RAISE EXCEPTION '20270310a: % lipseste sau nu e in forma revizuita - nimic schimbat', s;
    END IF;
  END LOOP;
  -- proveniența 'ocr_local_neverificat' (20261101b) admisa; coloanele documentului scrise prin garda (forma de pe producție)
  IF pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conrelid = 'public.ofertare_doc_texte_prov'::regclass
                             AND conname = 'ofertare_doc_texte_prov_origine_check')) NOT LIKE '%ocr_local_neverificat%' THEN
    RAISE EXCEPTION '20270310a: 20261101b nu e aplicata (proveniența ocr_local_neverificat lipseste)';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.ofertare_documente_atribuire'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'licitatie_id', 'fisier_path', 'tip', 'status_procesare', 'text_extras', 'pagini_necitite', 'pagina_offset'))
     IS DISTINCT FROM 'fisier_path:text,id:bigint,licitatie_id:bigint,pagina_offset:integer,pagini_necitite:integer[],status_procesare:text,text_extras:text,tip:text' THEN
    RAISE EXCEPTION '20270310a: coloanele ofertare_documente_atribuire nu au forma asteptata';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.ofertare_ingest_coada'::regclass AND NOT a.attisdropped AND a.attname IN ('licitatie_id', 'activ', 'cerut_de'))
     IS DISTINCT FROM 'activ:boolean,cerut_de:uuid,licitatie_id:integer' THEN
    RAISE EXCEPTION '20270310a: coloanele ofertare_ingest_coada nu au forma asteptata';
  END IF;
  -- starea INAINTE a drepturilor EXECUTE ale clientilor in public (POST: dupa = inainte + EXACT functiile declarate)
  FOREACH v IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    PERFORM set_config('gazpet.ocrl_exec_' || v, coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(v, p.oid, 'EXECUTE')), ''), true);
  END LOOP;
END $stare$;

-- --- 1. Tabelele ------------------------------------------------------------------------------------------------------------------------
-- Plafonul verificarii Claude pe licitatie (Q1 = C): aprobat de cel care porneste, afisat inainte. 0 = fara verificare Claude.
CREATE TABLE public.ofertare_ocrl_plafon (
  licitatie_id  bigint PRIMARY KEY REFERENCES public.ofertare_licitatii(id),
  plafon_usd    numeric(8,2) NOT NULL CHECK (plafon_usd >= 0 AND plafon_usd <= 50),
  rezervat_usd  numeric(12,4) NOT NULL DEFAULT 0 CHECK (rezervat_usd >= 0),
  consumat_usd  numeric(12,4) NOT NULL DEFAULT 0 CHECK (consumat_usd >= 0),
  activ         boolean NOT NULL DEFAULT true,
  aprobat_de    uuid NOT NULL,
  aprobat_la    timestamptz NOT NULL DEFAULT now(),
  oprit_de      uuid,
  oprit_la      timestamptz,
  CHECK (rezervat_usd + consumat_usd <= plafon_usd),
  CHECK ((oprit_la IS NULL) = (oprit_de IS NULL))
);

-- O cerere de citire locala pe document. Identitatea = documentul + sha256-ul PDF-ului (L16). O singura cerere VIE pe document.
CREATE TABLE public.ofertare_ocrl_cereri (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  licitatie_id      bigint NOT NULL REFERENCES public.ofertare_licitatii(id),
  document_id       bigint NOT NULL REFERENCES public.ofertare_documente_atribuire(id),
  cerut_de          uuid NOT NULL,
  fisier_path       text NOT NULL CHECK (length(fisier_path) BETWEEN 1 AND 1024),
  pdf_sha256        text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_octeti        bigint NOT NULL CHECK (pdf_octeti > 0),
  pagini            integer NOT NULL CHECK (pagini BETWEEN 1 AND 9999),
  -- bucata unui PDF spart: paginile ei sunt pagina_offset + 1 .. pagina_offset + pagini in original (marcajele ⟦PAGINA n⟧ si paginile
  -- necitite se scriu in numerotarea originalului, ca pe drumul NAS - citire_mare.compuneText)
  pagina_offset     integer NOT NULL DEFAULT 0 CHECK (pagina_offset BETWEEN 0 AND 99999),
  -- fisa de date / clarificari / formulare (Q3 = A cu plasa): paginile pe care citirea locala nu le poate da trec la Claude (cu plafon)
  critic            boolean NOT NULL,
  -- textul documentului in clipa cererii (sha256 sau NULL): scrierea rezultatului e CAS pe el (L03)
  text_sha_cerere   text CHECK (text_sha_cerere IS NULL OR text_sha_cerere ~ '^[0-9a-f]{64}$'),
  stare             text NOT NULL DEFAULT 'ceruta'
                    CHECK (stare IN ('ceruta', 'preluata', 'scrisa', 'esuata', 'anulata', 'depasita')),
  token             uuid,
  lease_pana        timestamptz,
  preluari          integer NOT NULL DEFAULT 0 CHECK (preluari BETWEEN 0 AND 5),
  descarcari        integer NOT NULL DEFAULT 0 CHECK (descarcari BETWEEN 0 AND 5),
  faza              text CHECK (faza IS NULL OR faza IN ('descarcare', 'plan', 'citire', 'arbitraj', 'transcriere', 'scriere')),
  text_sha256       text CHECK (text_sha256 IS NULL OR text_sha256 ~ '^[0-9a-f]{64}$'),
  pagini_necitite   integer[],
  rezumat           jsonb CHECK (rezumat IS NULL OR (jsonb_typeof(rezumat) = 'object' AND pg_column_size(rezumat) <= 65536)),
  motiv             text CHECK (motiv IS NULL OR length(motiv) <= 300),
  creat_la          timestamptz NOT NULL DEFAULT now(),
  preluat_la        timestamptz,
  heartbeat_la      timestamptz,
  terminat_la       timestamptz,
  CHECK ((stare = 'preluata') = (token IS NOT NULL AND lease_pana IS NOT NULL)),
  CHECK ((token IS NULL) = (lease_pana IS NULL)),
  CHECK ((stare = 'scrisa') = (text_sha256 IS NOT NULL)),
  CHECK ((stare IN ('ceruta', 'preluata')) = (terminat_la IS NULL))
);
CREATE UNIQUE INDEX ofertare_ocrl_cereri_o_vie ON public.ofertare_ocrl_cereri (document_id) WHERE stare IN ('ceruta', 'preluata');
CREATE INDEX ofertare_ocrl_cereri_lic_idx ON public.ofertare_ocrl_cereri (licitatie_id, id DESC);
CREATE INDEX ofertare_ocrl_cereri_coada_idx ON public.ofertare_ocrl_cereri (stare, critic DESC, id) WHERE stare IN ('ceruta', 'preluata');

-- Un apel platit = o rezervare (L22). cheie = uuid-ul apelului (acelasi la reincercarea rezervarii, L04); decontare o singura data.
CREATE TABLE public.ofertare_ocrl_rezervari (
  cheie            uuid PRIMARY KEY,
  cerere_id        bigint NOT NULL REFERENCES public.ofertare_ocrl_cereri(id),
  scop             text NOT NULL CHECK (scop IN ('arbitraj', 'transcriere')),
  suma             numeric(10,4) NOT NULL CHECK (suma > 0 AND suma <= 1),
  stare            text NOT NULL DEFAULT 'deschisa' CHECK (stare IN ('deschisa', 'decontata', 'pastrata')),
  cost_real        numeric(10,4) CHECK (cost_real IS NULL OR (cost_real >= 0 AND cost_real <= suma)),
  ai_rezervare_id  bigint NOT NULL UNIQUE REFERENCES public.ai_plafon_rezervari(id),
  creat_la         timestamptz NOT NULL DEFAULT now(),
  inchisa_la       timestamptz,
  CHECK ((stare = 'deschisa') = (inchisa_la IS NULL)),
  CHECK ((stare = 'decontata') = (cost_real IS NOT NULL))
);
CREATE INDEX ofertare_ocrl_rezervari_cerere_idx ON public.ofertare_ocrl_rezervari (cerere_id);

-- RLS: citire doar cu acces Ofertare (ecranul); scriere doar prin functiile DEFINER. Drepturile date explicit (fara SQL dinamic).
ALTER TABLE public.ofertare_ocrl_plafon ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ofertare_ocrl_cereri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ofertare_ocrl_rezervari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ofertare_ocrl_plafon, public.ofertare_ocrl_cereri, public.ofertare_ocrl_rezervari FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ofertare_ocrl_plafon, public.ofertare_ocrl_cereri, public.ofertare_ocrl_rezervari TO authenticated;
-- secventa identitatii cererilor: drepturile implicite Supabase (ALL pentru rolurile API) retrase; doar proprietarul (functiile DEFINER) o
-- foloseste (Jakarinos #1486 r6 P2: setval din client = coliziuni / epuizarea id-urilor)
REVOKE ALL ON SEQUENCE public.ofertare_ocrl_cereri_id_seq FROM PUBLIC, anon, authenticated, service_role;
-- workerul NAS citeste cererile vii (filtrul candidatilor: un document cu cerere vie nu se mai ia)
GRANT SELECT ON public.ofertare_ocrl_cereri TO service_role;
CREATE POLICY ofertare_ocrl_plafon_select ON public.ofertare_ocrl_plafon FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY ofertare_ocrl_cereri_select ON public.ofertare_ocrl_cereri FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY ofertare_ocrl_rezervari_select ON public.ofertare_ocrl_rezervari FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
COMMENT ON TABLE public.ofertare_ocrl_plafon IS '20270310a: plafonul verificarii Claude (OCR local implicit) pe licitatie; scriere doar prin fn_ofertare_ocrl_*.';
COMMENT ON TABLE public.ofertare_ocrl_cereri IS '20270310a: cererile de citire locala (doi cititori) ale documentelor scanate; scriere doar prin fn_ofertare_ocrl_*.';
COMMENT ON TABLE public.ofertare_ocrl_rezervari IS '20270310a: rezervarile de cost ale apelurilor Claude din citirea locala; scriere doar prin fn_ofertare_ocrl_*.';

-- --- 2. Ecranul (authenticated) -------------------------------------------------------------------------------------------------------
-- Pornirea: plafonul aprobat + coada de citire de pe NAS pornita, in aceeasi tranzactie (L02). Doar cine trece poarta pe cheltuiala.
CREATE FUNCTION public.fn_ofertare_ocrl_porneste(p_licitatie_id bigint, p_plafon_usd numeric)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE v_uid uuid := auth.uid(); p public.ofertare_ocrl_plafon%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR p_licitatie_id IS NULL OR NOT coalesce(public.fn_ofertare_poate_cheltui(p_licitatie_id, v_uid), false) THEN
    RAISE EXCEPTION 'Citirea costa: o porneste doar ownerul sau un responsabil al licitatiei numit de owner / un admin Ofertare.' USING ERRCODE = '42501';
  END IF;
  IF p_plafon_usd IS NULL OR p_plafon_usd < 0 OR p_plafon_usd > 50 OR p_plafon_usd <> round(p_plafon_usd, 2) THEN
    RAISE EXCEPTION 'Plafonul verificarii automate: intre 0 si 50 USD, cel mult 2 zecimale' USING ERRCODE = '22023';
  END IF;
  -- ordinea banilor: plafonul intai (FOR UPDATE prin INSERT ... ON CONFLICT); FK-ul pe licitatie ia FOR KEY SHARE (compatibil cu rezervarile,
  -- care nu ating licitatia)
  INSERT INTO public.ofertare_ocrl_plafon (licitatie_id, plafon_usd, activ, aprobat_de)
  VALUES (p_licitatie_id, p_plafon_usd, p_plafon_usd > 0, v_uid)
  ON CONFLICT (licitatie_id) DO NOTHING;
  SELECT * INTO p FROM public.ofertare_ocrl_plafon WHERE licitatie_id = p_licitatie_id FOR UPDATE;
  IF p.rezervat_usd + p.consumat_usd > p_plafon_usd THEN
    RAISE EXCEPTION 'Plafonul nu poate fi sub ce s-a cheltuit / rezervat deja pe licitatie (% USD)', p.rezervat_usd + p.consumat_usd USING ERRCODE = '22023';
  END IF;
  UPDATE public.ofertare_ocrl_plafon SET plafon_usd = p_plafon_usd, activ = p_plafon_usd > 0, aprobat_de = v_uid, aprobat_la = now(),
         oprit_de = NULL, oprit_la = NULL
   WHERE licitatie_id = p_licitatie_id RETURNING * INTO p;
  -- coada NAS: functia existenta (reverifica poarta; cerut_de = auth.uid())
  PERFORM public.ofertare_coada_porneste('ingest', p_licitatie_id);
  RETURN jsonb_build_object('ok', true, 'licitatie_id', p_licitatie_id, 'plafon_usd', p.plafon_usd, 'activ', p.activ,
                            'rezervat_usd', p.rezervat_usd, 'consumat_usd', p.consumat_usd);
END $f$;

-- Oprirea verificarii Claude nu costa: oricine cu acces Ofertare (ca „Opreste” la cozi, L20: siguranta ocoleste poarta pe cheltuiala).
CREATE FUNCTION public.fn_ofertare_ocrl_plafon_opreste(p_licitatie_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE v_n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.fn_are_acces_ofertare(), false) THEN
    RAISE EXCEPTION 'Fara acces la Ofertare' USING ERRCODE = '42501';
  END IF;
  UPDATE public.ofertare_ocrl_plafon SET activ = false, oprit_de = auth.uid(), oprit_la = now()
   WHERE licitatie_id = p_licitatie_id AND activ;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'oprite', v_n);
END $f$;

-- Anularea unei cereri vii (ex. blocata dupa 5 preluari): doar cine trece poarta pe cheltuiala licitatiei. Documentul se intoarce la
-- 'neprocesat' PRIN garda (mutexul documentului); o alta incercare in curs pe document = refuz (reincearca).
CREATE FUNCTION public.fn_ofertare_ocrl_anuleaza(p_cerere_id bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE c public.ofertare_ocrl_cereri%ROWTYPE; g jsonb; r jsonb; v_ok boolean;
BEGIN
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id;
  -- acelasi mesaj pentru „nu exista” si „nu ai drept”
  IF NOT FOUND OR auth.uid() IS NULL OR NOT coalesce(public.fn_ofertare_poate_cheltui(c.licitatie_id, auth.uid()), false) THEN
    RAISE EXCEPTION 'Cerere inexistenta sau fara drept de anulare' USING ERRCODE = '42501';
  END IF;
  g := public.ofertare_ingest_garda_incearca(c.document_id, c.pdf_octeti, NULL, 'ocr_local:anulare');
  IF g ->> 'actiune' IS DISTINCT FROM 'continua' THEN
    RAISE EXCEPTION 'Documentul e ocupat acum (%): reincearca peste cateva minute', coalesce(g ->> 'motiv', g ->> 'actiune') USING ERRCODE = '55000';
  END IF;
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  IF c.stare NOT IN ('ceruta', 'preluata') THEN
    RAISE EXCEPTION 'Cererea e deja inchisa (%)', c.stare USING ERRCODE = '55000';
  END IF;
  -- documentul citit SUB lock (licitatie -> document), ca decizia „neprocesat” sa nu se bazeze pe o citire veche
  PERFORM 1 FROM public.ofertare_licitatii WHERE id = c.licitatie_id FOR KEY SHARE;
  SELECT (x.status_procesare = 'in_lucru' AND x.fisier_path = c.fisier_path AND greatest(coalesce(x.pagina_offset, 0), 0) = c.pagina_offset) INTO v_ok
    FROM public.ofertare_documente_atribuire x WHERE x.id = c.document_id FOR NO KEY UPDATE;
  r := public.ofertare_ingest_garda_rezultat(c.document_id, (g ->> 'token')::uuid, 'predat', NULL, NULL, NULL, 'citire locala anulata',
         CASE WHEN coalesce(v_ok, false)
              THEN jsonb_build_object('status_procesare', 'neprocesat', 'eroare', 'Citirea locala a fost anulata de utilizator.') END);
  IF (r ->> 'acceptat') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Garda documentului a refuzat inchiderea' USING ERRCODE = '55000';
  END IF;
  -- rezervarile deschise RAMAN (un apel deja trimis se poate deconta si dupa anulare)
  UPDATE public.ofertare_ocrl_cereri SET stare = 'anulata', token = NULL, lease_pana = NULL, motiv = 'anulata de utilizator', terminat_la = now()
   WHERE id = p_cerere_id;
  RETURN jsonb_build_object('ok', true, 'cerere_id', p_cerere_id);
END $f$;

-- --- 3. Workerul NAS (service_role): scanatul -> cererea de citire locala -------------------------------------------------------------
-- Tokenul garzii de citire (incercarea acordata workerului) dovedeste ca el detine documentul acum; incercarea se inchide „predat” in
-- aceeasi tranzactie. Idempotent: o cerere vie cu acelasi sha256 se intoarce; alt sha256 = documentul s-a schimbat -> cea veche 'depasita'.
CREATE FUNCTION public.fn_ofertare_ocrl_cere(p_doc_id bigint, p_garda_token uuid, p_pdf_sha256 text, p_pdf_octeti bigint, p_pagini integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE g public.ofertare_ingest_garda%ROWTYPE; d record; v_cerut uuid; v_el jsonb; c public.ofertare_ocrl_cereri%ROWTYPE; v_id bigint; r jsonb;
  v_vie boolean;
BEGIN
  IF p_doc_id IS NULL OR p_garda_token IS NULL OR p_pdf_sha256 IS NULL OR p_pdf_sha256 !~ '^[0-9a-f]{64}$'
     OR p_pdf_octeti IS NULL OR p_pdf_octeti <= 0 OR p_pagini IS NULL OR p_pagini NOT BETWEEN 1 AND 9999 THEN
    RAISE EXCEPTION 'Parametri invalizi' USING ERRCODE = '22023';
  END IF;
  -- 1. garda documentului (mutexul): tokenul trebuie sa fie incercarea activa
  SELECT * INTO g FROM public.ofertare_ingest_garda WHERE doc_id = p_doc_id FOR UPDATE;
  IF NOT FOUND OR g.incercare_token IS DISTINCT FROM p_garda_token THEN
    RAISE EXCEPTION 'Tokenul garzii nu e incercarea activa a documentului' USING ERRCODE = '42501';
  END IF;
  SELECT x.licitatie_id, x.fisier_path, x.tip, x.text_extras, greatest(coalesce(x.pagina_offset, 0), 0) AS pagina_offset
    INTO d FROM public.ofertare_documente_atribuire x WHERE x.id = p_doc_id;
  IF NOT FOUND OR d.fisier_path IS NULL THEN RAISE EXCEPTION 'Document inexistent' USING ERRCODE = '22023'; END IF;
  -- cine a pornit citirea: coada NAS activa a licitatiei (scrisa doar de ofertare_coada_porneste = auth.uid() al celui care a pornit)
  SELECT q.cerut_de INTO v_cerut FROM public.ofertare_ingest_coada q WHERE q.licitatie_id = d.licitatie_id AND q.activ;
  IF v_cerut IS NULL THEN
    RAISE EXCEPTION 'Coada de citire a licitatiei nu e pornita' USING ERRCODE = '55000';
  END IF;
  v_el := public.fn_ofertare_document_eligibil(p_doc_id);
  IF NOT coalesce((v_el ->> 'eligibil')::boolean, false) THEN
    RAISE EXCEPTION 'Documentul nu e eligibil (%)', v_el ->> 'motiv' USING ERRCODE = '55000';
  END IF;
  -- 2. cererea vie a documentului
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE document_id = p_doc_id AND stare IN ('ceruta', 'preluata') FOR UPDATE;
  v_vie := FOUND;
  -- documentul SUB lock (licitatie FOR KEY SHARE -> document FOR NO KEY UPDATE) si reverificat fata de citirea de mai sus
  PERFORM 1 FROM public.ofertare_licitatii WHERE id = d.licitatie_id FOR KEY SHARE;
  IF NOT EXISTS (SELECT 1 FROM public.ofertare_documente_atribuire x WHERE x.id = p_doc_id AND x.fisier_path = d.fisier_path
                   AND greatest(coalesce(x.pagina_offset, 0), 0) = d.pagina_offset
                   AND x.text_extras IS NOT DISTINCT FROM d.text_extras FOR NO KEY UPDATE) THEN
    RAISE EXCEPTION 'Documentul s-a schimbat in timpul cererii' USING ERRCODE = '55000';
  END IF;
  IF v_vie AND c.pdf_sha256 = p_pdf_sha256 AND c.fisier_path = d.fisier_path AND c.pagina_offset = d.pagina_offset THEN
    v_id := c.id;
  ELSE
    IF v_vie THEN
      UPDATE public.ofertare_ocrl_cereri SET stare = 'depasita', token = NULL, lease_pana = NULL, terminat_la = now(),
             motiv = 'documentul s-a schimbat (alt fisier / alt sha256)'
       WHERE id = c.id;
    END IF;
    INSERT INTO public.ofertare_ocrl_cereri (licitatie_id, document_id, cerut_de, fisier_path, pdf_sha256, pdf_octeti, pagini, pagina_offset, critic,
                                             text_sha_cerere)
    VALUES (d.licitatie_id, p_doc_id, v_cerut, d.fisier_path, p_pdf_sha256, p_pdf_octeti, p_pagini, d.pagina_offset,
            coalesce(d.tip IN ('fisa_date', 'raspuns_clarificare', 'formular'), false),
            CASE WHEN d.text_extras IS NULL THEN NULL ELSE encode(sha256(convert_to(d.text_extras, 'UTF8')), 'hex') END)
    RETURNING id INTO v_id;
  END IF;
  -- 3. incercarea garzii se inchide „predat” (contoarele neatinse); documentul 'in_lucru' cu nota vizibila in ecran
  r := public.ofertare_ingest_garda_rezultat(p_doc_id, p_garda_token, 'predat', NULL, p_pdf_octeti, NULL, 'scanat: citire locala (cererea ' || v_id || ')',
         jsonb_build_object('status_procesare', 'in_lucru', 'pagini', p_pagini, 'size_bytes', p_pdf_octeti, 'ocr', true,
                            'eroare', 'Scanat: citire locala cu doi cititori, in coada serverului (cererea ' || v_id || ').'));
  IF (r ->> 'acceptat') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Garda documentului a refuzat predarea: %', coalesce(r ->> 'motiv', '?') USING ERRCODE = '55000';
  END IF;
  -- documentul nu mai e cel cererii (scriere concurenta intre garda si aici) = nimic scris
  IF (SELECT x.fisier_path FROM public.ofertare_documente_atribuire x WHERE x.id = p_doc_id) IS DISTINCT FROM d.fisier_path THEN
    RAISE EXCEPTION 'Documentul s-a schimbat in timpul cererii' USING ERRCODE = '55000';
  END IF;
  RETURN jsonb_build_object('ok', true, 'cerere_id', v_id);
END $f$;

-- --- 4. Serverul AI (service_role, prin edge-ul ofertare-ocrl) -------------------------------------------------------------------------
-- Preluarea: cea mai veche cerere (critice intai) ceruta sau cu termenul expirat; token nou, termen 2 h. Peste 5 preluari cererea nu se
-- mai ia (ramane vizibila in ecran, se anuleaza de om). Intoarce si starea plafonului licitatiei (cat se poate cheltui pe verificare).
CREATE FUNCTION public.fn_ofertare_ocrl_preia(p_lucrator text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE c public.ofertare_ocrl_cereri%ROWTYPE; p public.ofertare_ocrl_plafon%ROWTYPE;
BEGIN
  IF p_lucrator IS NULL OR p_lucrator !~ '^[a-z0-9._-]{1,40}$' THEN RAISE EXCEPTION 'lucrator invalid' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM public.ofertare_ocrl_cereri
   WHERE (stare = 'ceruta' OR (stare = 'preluata' AND lease_pana < now())) AND preluari < 5
   ORDER BY critic DESC, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN jsonb_build_object('cerere', NULL); END IF;
  UPDATE public.ofertare_ocrl_cereri SET stare = 'preluata', token = gen_random_uuid(), lease_pana = now() + interval '2 hours',
         preluari = preluari + 1, preluat_la = now(), heartbeat_la = now(), faza = 'descarcare'
   WHERE id = c.id RETURNING * INTO c;
  SELECT * INTO p FROM public.ofertare_ocrl_plafon WHERE licitatie_id = c.licitatie_id;
  RETURN jsonb_build_object('cerere', jsonb_build_object('id', c.id, 'licitatie_id', c.licitatie_id, 'document_id', c.document_id,
    'pdf_sha256', c.pdf_sha256, 'pdf_octeti', c.pdf_octeti, 'pagini', c.pagini, 'pagina_offset', c.pagina_offset, 'critic', c.critic, 'token', c.token,
    'lease_pana', c.lease_pana, 'preluari', c.preluari),
    'plafon', CASE WHEN p.licitatie_id IS NULL THEN NULL ELSE jsonb_build_object('plafon_usd', p.plafon_usd, 'activ', p.activ,
      'disponibil_usd', greatest(p.plafon_usd - p.rezervat_usd - p.consumat_usd, 0)) END);
END $f$;

-- Calea PDF-ului pentru linkul semnat (edge-ul semneaza 300 s): doar detinatorul tokenului, cel mult 5 descarcari pe cerere.
CREATE FUNCTION public.fn_ofertare_ocrl_pdf(p_cerere_id bigint, p_token uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE c public.ofertare_ocrl_cereri%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  IF NOT FOUND OR c.stare <> 'preluata' OR c.token IS DISTINCT FROM p_token THEN
    RETURN jsonb_build_object('rezultat', 'respins');
  END IF;
  IF c.descarcari >= 5 THEN RETURN jsonb_build_object('rezultat', 'limita'); END IF;
  UPDATE public.ofertare_ocrl_cereri SET descarcari = descarcari + 1 WHERE id = c.id;
  RETURN jsonb_build_object('rezultat', 'permis', 'fisier_path', c.fisier_path, 'pdf_sha256', c.pdf_sha256);
END $f$;

-- Semnul de viata + faza (prelungeste termenul cu 2 h). Doar tokenul propriu (CAS, L03); termenul expirat fara alta preluare = acceptat.
CREATE FUNCTION public.fn_ofertare_ocrl_heartbeat(p_cerere_id bigint, p_token uuid, p_faza text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
BEGIN
  IF p_faza IS NULL OR p_faza NOT IN ('descarcare', 'plan', 'citire', 'arbitraj', 'transcriere', 'scriere') THEN
    RAISE EXCEPTION 'faza invalida' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ofertare_ocrl_cereri SET lease_pana = now() + interval '2 hours', heartbeat_la = now(), faza = p_faza
   WHERE id = p_cerere_id AND stare = 'preluata' AND token = p_token;
  RETURN jsonb_build_object('acceptat', FOUND);
END $f$;

-- Rezervarea unui apel Claude INAINTEA apelului (L22): plafonul licitatiei (activ, aprobat de cineva care inca trece poarta pe cheltuiala)
-- + plafonul lunar general. Idempotenta pe cheie (L04): aceeasi cheie + aceeasi suma / cerere / scop = aceeasi rezervare; altfel refuz.
-- Refuzurile de buget intorc {refuz} (nimic scris), ca pasul sa se opreasca curat la plafon.
CREATE FUNCTION public.fn_ofertare_ocrl_rezerva(p_cerere_id bigint, p_token uuid, p_cheie uuid, p_suma numeric, p_scop text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE v_lic bigint; p public.ofertare_ocrl_plafon%ROWTYPE; c public.ofertare_ocrl_cereri%ROWTYPE; x public.ofertare_ocrl_rezervari%ROWTYPE;
  v_ai bigint; v_ex boolean;
BEGIN
  IF p_cheie IS NULL OR p_suma IS NULL OR p_suma <= 0 OR p_suma > 1 OR p_suma <> round(p_suma, 4)
     OR p_scop IS NULL OR p_scop NOT IN ('arbitraj', 'transcriere') THEN
    RAISE EXCEPTION 'Parametri invalizi' USING ERRCODE = '22023';
  END IF;
  SELECT licitatie_id INTO v_lic FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cerere inexistenta' USING ERRCODE = '22023'; END IF;
  -- ordinea banilor: plafonul -> cererea -> plafonul lunar (fn_ai_plafon_rezerva) -> rezervarea
  SELECT * INTO p FROM public.ofertare_ocrl_plafon WHERE licitatie_id = v_lic FOR UPDATE;
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  SELECT * INTO x FROM public.ofertare_ocrl_rezervari WHERE cheie = p_cheie;
  v_ex := FOUND;
  IF v_ex AND NOT (x.cerere_id = p_cerere_id AND x.suma = p_suma AND x.scop = p_scop) THEN
    RAISE EXCEPTION 'Cheia rezervarii e folosita deja pentru alt apel' USING ERRCODE = '22023';
  END IF;
  -- rezervarea INCHISA (decontata / pastrata): apelul ei s-a incheiat; aceeasi cheie nu mai autorizeaza niciun apel
  IF v_ex AND x.stare <> 'deschisa' THEN
    RETURN jsonb_build_object('refuz', 'inchisa', 'cheie', x.cheie, 'existenta', true, 'stare', x.stare,
                              'motiv', 'rezervarea acestei chei e deja decontata: apelul nu se mai face');
  END IF;
  -- autorizarea se reverifica si pentru o rezervare DESCHISA existenta (reincercare dupa un raspuns pierdut, Jakarinos r1 P1): token, plafon
  -- activ, poarta. Refuzul lasa rezervarea deschisa ('existenta' = true): apelantul, care n-a facut apelul, o inchide cu cost 0.
  IF c.stare <> 'preluata' OR c.token IS DISTINCT FROM p_token THEN
    RETURN jsonb_build_object('refuz', 'token', 'existenta', v_ex, 'motiv', 'cererea nu mai e a acestui lucrator');
  END IF;
  IF p.licitatie_id IS NULL OR NOT p.activ THEN
    RETURN jsonb_build_object('refuz', 'plafon_oprit', 'existenta', v_ex, 'motiv', 'verificarea automata nu e aprobata / a fost oprita pe licitatie');
  END IF;
  IF v_ex THEN
    IF NOT coalesce(public.fn_ofertare_poate_cheltui(v_lic, p.aprobat_de), false) THEN
      RETURN jsonb_build_object('refuz', 'poarta', 'existenta', true, 'motiv', 'cel care a aprobat plafonul nu mai are drept de cheltuiala pe licitatie');
    END IF;
    -- suma e deja rezervata (in plafonul licitatiei si in cel lunar): nimic de rezervat din nou
    RETURN jsonb_build_object('ok', true, 'cheie', x.cheie, 'existenta', true, 'stare', x.stare);
  END IF;
  IF p.rezervat_usd + p.consumat_usd + p_suma > p.plafon_usd THEN
    RETURN jsonb_build_object('refuz', 'plafon', 'motiv', 'plafonul licitatiei atins', 'plafon_usd', p.plafon_usd,
                              'cheltuit_usd', p.rezervat_usd + p.consumat_usd);
  END IF;
  -- cel care a aprobat plafonul trebuie sa treaca INCA poarta pe cheltuiala (o responsabilitate retrasa opreste cheltuiala)
  IF NOT coalesce(public.fn_ofertare_poate_cheltui(v_lic, p.aprobat_de), false) THEN
    RETURN jsonb_build_object('refuz', 'poarta', 'motiv', 'cel care a aprobat plafonul nu mai are drept de cheltuiala pe licitatie');
  END IF;
  BEGIN
    v_ai := public.fn_ai_plafon_rezerva('ofertare-ocr-local', p_suma, 100, p.aprobat_de);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'plafon_depasit' THEN
      RETURN jsonb_build_object('refuz', 'plafon_lunar', 'motiv', 'plafonul lunar general al citirii locale (ofertare-ocr-local) atins');
    END IF;
    RAISE;
  END;
  INSERT INTO public.ofertare_ocrl_rezervari (cheie, cerere_id, scop, suma, ai_rezervare_id) VALUES (p_cheie, p_cerere_id, p_scop, p_suma, v_ai);
  UPDATE public.ofertare_ocrl_plafon SET rezervat_usd = rezervat_usd + p_suma WHERE licitatie_id = v_lic;
  RETURN jsonb_build_object('ok', true, 'cheie', p_cheie, 'existenta', false);
END $f$;

-- Decontarea, o singura data (L22): costul real (<= suma rezervata) sau NULL = cost necunoscut (raspuns ambiguu: suma rezervata ramane
-- socotita, 'pastrata'). Fara token: un apel deja trimis se deconteaza si dupa pierderea cererii (cheltuiala nu dispare din evidenta).
CREATE FUNCTION public.fn_ofertare_ocrl_deconteaza(p_cheie uuid, p_cost numeric)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE v_lic bigint; x public.ofertare_ocrl_rezervari%ROWTYPE; v_cost numeric;
BEGIN
  IF p_cheie IS NULL OR (p_cost IS NOT NULL AND (p_cost < 0 OR p_cost <> round(p_cost, 4))) THEN
    RAISE EXCEPTION 'Parametri invalizi' USING ERRCODE = '22023';
  END IF;
  SELECT c.licitatie_id INTO v_lic FROM public.ofertare_ocrl_rezervari r JOIN public.ofertare_ocrl_cereri c ON c.id = r.cerere_id WHERE r.cheie = p_cheie;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rezervare inexistenta' USING ERRCODE = '22023'; END IF;
  -- ordinea banilor: plafonul -> rezervarea -> plafonul lunar
  PERFORM 1 FROM public.ofertare_ocrl_plafon WHERE licitatie_id = v_lic FOR UPDATE;
  SELECT * INTO x FROM public.ofertare_ocrl_rezervari WHERE cheie = p_cheie FOR UPDATE;
  IF x.stare <> 'deschisa' THEN
    -- repetarea aceleiasi decontari = idempotenta; alta valoare = refuz (decontare unica)
    IF (x.stare = 'decontata' AND x.cost_real = p_cost) OR (x.stare = 'pastrata' AND p_cost IS NULL) THEN
      RETURN jsonb_build_object('ok', true, 'deja', true);
    END IF;
    RAISE EXCEPTION 'Rezervarea e deja decontata altfel' USING ERRCODE = '55000';
  END IF;
  IF p_cost IS NOT NULL AND p_cost > x.suma THEN
    RAISE EXCEPTION 'Costul real depaseste rezervarea: se deconteaza ca necunoscut (NULL)' USING ERRCODE = '22023';
  END IF;
  v_cost := coalesce(p_cost, x.suma);
  PERFORM public.fn_ai_plafon_deconteaza(x.ai_rezervare_id, p_cost);
  UPDATE public.ofertare_ocrl_rezervari SET stare = CASE WHEN p_cost IS NULL THEN 'pastrata' ELSE 'decontata' END, cost_real = p_cost, inchisa_la = now()
   WHERE cheie = p_cheie;
  UPDATE public.ofertare_ocrl_plafon SET rezervat_usd = rezervat_usd - x.suma, consumat_usd = consumat_usd + v_cost WHERE licitatie_id = v_lic;
  RETURN jsonb_build_object('ok', true, 'deja', false, 'cost_usd', v_cost);
END $f$;

-- Rezultatul: textul pe pagini in text_extras (prin garda, atomic cu tokenul ei) + proveniența 'ocr_local_neverificat' pe EXACT acel text
-- (fn_ofertare_cb_text_scrie) + cererea 'scrisa', intr-o singura tranzactie (L02). CAS (L03): documentul trebuie sa fie inca cel cererii
-- (aceeasi cale, 'in_lucru', acelasi text ca la cerere); altfel cererea devine 'depasita' si documentul nu se atinge.
CREATE FUNCTION public.fn_ofertare_ocrl_text_scrie(p_cerere_id bigint, p_token uuid, p_text text, p_pagini_necitite integer[],
                                                  p_producator text, p_rezumat jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE c public.ofertare_ocrl_cereri%ROWTYPE; d record; g jsonb; r jsonb; pv jsonb; v_sha text; v_nec integer[]; v_status text; v_doc bigint;
BEGIN
  IF p_text IS NULL OR length(p_text) > 900000 OR p_text !~ '^⟦PAGINA [0-9]+⟧'
     OR p_producator IS NULL OR p_producator !~ '^ocr-local-(lighton-mineru|fara-benzi)(-claude|-claude-partial)?(-transcriere)?$'
     OR (p_rezumat IS NOT NULL AND (jsonb_typeof(p_rezumat) <> 'object' OR pg_column_size(p_rezumat) > 65536))
     OR array_position(p_pagini_necitite, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Parametri invalizi' USING ERRCODE = '22023';
  END IF;
  SELECT document_id INTO v_doc FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cerere inexistenta' USING ERRCODE = '22023'; END IF;
  -- 1. garda documentului (mutexul): o incercare noua; alta in curs = refuz cert, nimic scris (se reia)
  g := public.ofertare_ingest_garda_incearca(v_doc, NULL, NULL, 'ocr_local:text');
  IF g ->> 'actiune' IS DISTINCT FROM 'continua' THEN
    RAISE EXCEPTION 'Documentul e ocupat sau blocat de garda (%)', coalesce(g ->> 'motiv', g ->> 'actiune') USING ERRCODE = '55000';
  END IF;
  -- 2. cererea: tokenul propriu (CAS); termenul expirat fara alta preluare = acceptat
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  IF c.stare <> 'preluata' OR c.token IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION 'Cererea nu mai e a acestui lucrator' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_nec FROM unnest(coalesce(p_pagini_necitite, '{}')) x;
  -- numerotarea originalului (bucata unui PDF spart: pagina_offset + 1 .. pagina_offset + pagini)
  IF EXISTS (SELECT 1 FROM unnest(coalesce(v_nec, '{}')) x WHERE x < c.pagina_offset + 1 OR x > c.pagina_offset + c.pagini) THEN
    RAISE EXCEPTION 'Pagini necitite in afara documentului' USING ERRCODE = '22023';
  END IF;
  v_sha := encode(sha256(convert_to(p_text, 'UTF8')), 'hex');
  -- 3. documentul e inca cel cererii? Comparatia SUB lock (Jakarinos r2 P1): licitatia FOR KEY SHARE, apoi documentul FOR NO KEY UPDATE
  --    (ordinea comuna licitatie -> document, ca fn_ofertare_cb_text_scrie); o scriere directa concurenta asteapta commit-ul nostru si nu
  --    poate fi suprascrisa pe baza unei citiri vechi. Offsetul (bucata unui PDF spart) face parte din identitate.
  PERFORM 1 FROM public.ofertare_licitatii WHERE id = c.licitatie_id FOR KEY SHARE;
  SELECT x.fisier_path, x.status_procesare, x.text_extras, greatest(coalesce(x.pagina_offset, 0), 0) AS pagina_offset INTO d
    FROM public.ofertare_documente_atribuire x WHERE x.id = c.document_id FOR NO KEY UPDATE;
  IF d.fisier_path IS DISTINCT FROM c.fisier_path OR d.status_procesare IS DISTINCT FROM 'in_lucru' OR d.pagina_offset IS DISTINCT FROM c.pagina_offset
     OR (CASE WHEN d.text_extras IS NULL THEN NULL ELSE encode(sha256(convert_to(d.text_extras, 'UTF8')), 'hex') END) IS DISTINCT FROM c.text_sha_cerere THEN
    r := public.ofertare_ingest_garda_rezultat(c.document_id, (g ->> 'token')::uuid, 'predat', NULL, NULL, NULL, 'citire locala depasita', NULL);
    UPDATE public.ofertare_ocrl_cereri SET stare = 'depasita', token = NULL, lease_pana = NULL, terminat_la = now(),
           motiv = 'documentul s-a schimbat intre cerere si rezultat: textul local nu s-a scris'
     WHERE id = c.id;
    RETURN jsonb_build_object('refuz', 'depasit');
  END IF;
  -- 4. scrierea prin garda (tokenul ei, in aceeasi tranzactie; licitatia si documentul sunt deja blocate la pasul 3), apoi proveniența
  --    pe exact acest text
  v_status := CASE WHEN coalesce(cardinality(v_nec), 0) > 0 THEN 'partial' ELSE 'procesat' END;
  r := public.ofertare_ingest_garda_rezultat(c.document_id, (g ->> 'token')::uuid, 'succes', c.pdf_sha256, c.pdf_octeti, NULL, NULL,
         jsonb_build_object('text_extras', p_text, 'pagini', c.pagini, 'pagini_procesate', c.pagini, 'pagini_necitite', coalesce(v_nec, '{}'),
           'status_procesare', v_status, 'ocr', true, 'procesat_la', now(), 'procesat_de', c.cerut_de,
           -- nota vizibila colegilor (fara nume de AI, regula casei); producatorul spune EXACT ce s-a facut (#1486 r9 P2):
           -- ocr-local-<lighton-mineru | fara-benzi>[-claude | -claude-partial][-transcriere]
           'eroare', CASE WHEN p_producator LIKE 'ocr-local-fara-benzi%' THEN 'Fara citire locala pe benzi (orientare nerezolvata / pagini albe)'
                          ELSE 'Citit local cu doi cititori' END
             || CASE WHEN p_producator LIKE '%-claude-partial%' THEN ', doar o parte din diferente verificate automat'
                     WHEN p_producator LIKE '%-claude%' THEN ', diferentele verificate automat' ELSE '' END
             || CASE WHEN p_producator LIKE '%-transcriere' THEN ', paginile fara citire locala transcrise automat (un singur cititor)' ELSE '' END
             || CASE WHEN v_status = 'partial' THEN '; ' || cardinality(v_nec) || ' pagini necitite' ELSE '' END
             || '. Text NEVERIFICAT de om: cifrele se confirma pe document.'));
  IF (r ->> 'acceptat') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Garda documentului a refuzat scrierea: %', coalesce(r ->> 'motiv', '?') USING ERRCODE = '55000';
  END IF;
  pv := public.fn_ofertare_cb_text_scrie(c.document_id, p_text, 'ocr_local_neverificat', p_producator,
          CASE WHEN v_status = 'partial' THEN 'partial' ELSE 'integral' END, coalesce(v_nec, '{}'));
  IF (pv ->> 'ok') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Proveniența textului nu s-a putut scrie (%)', coalesce(pv ->> 'refuz', '?') USING ERRCODE = '55000';
  END IF;
  UPDATE public.ofertare_ocrl_cereri SET stare = 'scrisa', token = NULL, lease_pana = NULL, faza = 'scriere', text_sha256 = v_sha,
         pagini_necitite = coalesce(v_nec, '{}'), rezumat = p_rezumat, terminat_la = now(), motiv = NULL
   WHERE id = c.id;
  RETURN jsonb_build_object('ok', true, 'text_sha256', v_sha, 'status', v_status, 'prov_id', pv -> 'prov_id');
END $f$;

-- Esecul definitiv al citirii locale (plan imposibil, PDF ilizibil, citire esuata de 3 ori): documentul 'eroare' cu motivul, prin garda
-- („esec”: contorul ei de esecuri creste, ca la orice citire esuata), cererea 'esuata'. Acelasi CAS pe document ca la text_scrie.
CREATE FUNCTION public.fn_ofertare_ocrl_esec(p_cerere_id bigint, p_token uuid, p_motiv text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $f$
DECLARE c public.ofertare_ocrl_cereri%ROWTYPE; d record; g jsonb; r jsonb; v_doc bigint; v_m text;
BEGIN
  IF p_motiv IS NULL OR p_motiv !~ '[^[:space:]]' OR length(p_motiv) > 300 THEN RAISE EXCEPTION 'Motiv invalid' USING ERRCODE = '22023'; END IF;
  v_m := btrim(p_motiv);
  SELECT document_id INTO v_doc FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cerere inexistenta' USING ERRCODE = '22023'; END IF;
  g := public.ofertare_ingest_garda_incearca(v_doc, NULL, NULL, 'ocr_local:esec');
  IF g ->> 'actiune' IS DISTINCT FROM 'continua' THEN
    RAISE EXCEPTION 'Documentul e ocupat sau blocat de garda (%)', coalesce(g ->> 'motiv', g ->> 'actiune') USING ERRCODE = '55000';
  END IF;
  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  IF c.stare <> 'preluata' OR c.token IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION 'Cererea nu mai e a acestui lucrator' USING ERRCODE = '42501';
  END IF;
  -- comparatia SUB lock, in ordinea licitatie -> document (ca la text_scrie)
  PERFORM 1 FROM public.ofertare_licitatii WHERE id = c.licitatie_id FOR KEY SHARE;
  SELECT x.fisier_path, x.status_procesare, greatest(coalesce(x.pagina_offset, 0), 0) AS pagina_offset INTO d
    FROM public.ofertare_documente_atribuire x WHERE x.id = c.document_id FOR NO KEY UPDATE;
  IF d.fisier_path IS DISTINCT FROM c.fisier_path OR d.status_procesare IS DISTINCT FROM 'in_lucru' OR d.pagina_offset IS DISTINCT FROM c.pagina_offset THEN
    r := public.ofertare_ingest_garda_rezultat(c.document_id, (g ->> 'token')::uuid, 'predat', NULL, NULL, NULL, 'citire locala depasita', NULL);
    UPDATE public.ofertare_ocrl_cereri SET stare = 'depasita', token = NULL, lease_pana = NULL, terminat_la = now(), motiv = left('esec dupa schimbarea documentului: ' || v_m, 300)
     WHERE id = c.id;
    RETURN jsonb_build_object('refuz', 'depasit');
  END IF;
  r := public.ofertare_ingest_garda_rezultat(c.document_id, (g ->> 'token')::uuid, 'esec', NULL, NULL, NULL, left('citire locala: ' || v_m, 500),
         jsonb_build_object('status_procesare', 'eroare', 'eroare', left('Citirea locala a esuat: ' || v_m, 500)));
  IF (r ->> 'acceptat') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Garda documentului a refuzat esecul: %', coalesce(r ->> 'motiv', '?') USING ERRCODE = '55000';
  END IF;
  UPDATE public.ofertare_ocrl_cereri SET stare = 'esuata', token = NULL, lease_pana = NULL, terminat_la = now(), motiv = left(v_m, 300)
   WHERE id = c.id;
  RETURN jsonb_build_object('ok', true);
END $f$;

-- --- 5. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) -----------------------------
REVOKE ALL ON FUNCTION public.fn_ofertare_ocrl_porneste(bigint, numeric), public.fn_ofertare_ocrl_plafon_opreste(bigint),
  public.fn_ofertare_ocrl_anuleaza(bigint), public.fn_ofertare_ocrl_cere(bigint, uuid, text, bigint, integer),
  public.fn_ofertare_ocrl_preia(text), public.fn_ofertare_ocrl_pdf(bigint, uuid), public.fn_ofertare_ocrl_heartbeat(bigint, uuid, text),
  public.fn_ofertare_ocrl_rezerva(bigint, uuid, uuid, numeric, text), public.fn_ofertare_ocrl_deconteaza(uuid, numeric),
  public.fn_ofertare_ocrl_text_scrie(bigint, uuid, text, integer[], text, jsonb), public.fn_ofertare_ocrl_esec(bigint, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ofertare_ocrl_porneste(bigint, numeric), public.fn_ofertare_ocrl_plafon_opreste(bigint),
  public.fn_ofertare_ocrl_anuleaza(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_ofertare_ocrl_cere(bigint, uuid, text, bigint, integer), public.fn_ofertare_ocrl_preia(text),
  public.fn_ofertare_ocrl_pdf(bigint, uuid), public.fn_ofertare_ocrl_heartbeat(bigint, uuid, text),
  public.fn_ofertare_ocrl_rezerva(bigint, uuid, uuid, numeric, text), public.fn_ofertare_ocrl_deconteaza(uuid, numeric),
  public.fn_ofertare_ocrl_text_scrie(bigint, uuid, text, integer[], text, jsonb), public.fn_ofertare_ocrl_esec(bigint, uuid, text)
  TO service_role;

-- --- 6. Postconditii ---------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE r text; v_noi text[]; v_asteptat text[];
BEGIN
  -- drepturile EXECUTE in public: fiecare rol = inainte + EXACT functiile declarate; nimic retras
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    v_asteptat := CASE r
      WHEN 'authenticated' THEN ARRAY['fn_ofertare_ocrl_anuleaza(bigint)', 'fn_ofertare_ocrl_plafon_opreste(bigint)',
                                      'fn_ofertare_ocrl_porneste(bigint,numeric)']
      WHEN 'service_role' THEN ARRAY['fn_ofertare_ocrl_cere(bigint,uuid,text,bigint,integer)', 'fn_ofertare_ocrl_deconteaza(uuid,numeric)',
                                     'fn_ofertare_ocrl_esec(bigint,uuid,text)', 'fn_ofertare_ocrl_heartbeat(bigint,uuid,text)',
                                     'fn_ofertare_ocrl_pdf(bigint,uuid)', 'fn_ofertare_ocrl_preia(text)',
                                     'fn_ofertare_ocrl_rezerva(bigint,uuid,uuid,numeric,text)',
                                     'fn_ofertare_ocrl_text_scrie(bigint,uuid,text,integer[],text,jsonb)']
      ELSE NULL END;
    SELECT array_agg(x ORDER BY x) INTO v_noi FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND has_function_privilege(r, p.oid, 'EXECUTE')
        EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.ocrl_exec_' || r, true), chr(30))) y) d;
    IF v_noi IS DISTINCT FROM v_asteptat
       OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.ocrl_exec_' || r, true), chr(30))) y
                  EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                    AND has_function_privilege(r, p.oid, 'EXECUTE')) THEN
      RAISE EXCEPTION '20270310a: drepturile EXECUTE ale lui % nu sunt cele declarate (%)', r, v_noi;
    END IF;
    PERFORM set_config('gazpet.ocrl_exec_' || r, '', true);
  END LOOP;
  -- functiile noi: toate DEFINER, proprietar postgres, calea fixa
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%'
        AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) <> 11
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%') <> 11 THEN
    RAISE EXCEPTION '20270310a: functiile noi nu sunt toate DEFINER / postgres / search_path fix';
  END IF;
  -- tabelele: RLS activ, clientii doar SELECT (authenticated) / SELECT pe cereri (service_role), nimic pentru anon
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.ofertare_ocrl_plafon'::regclass, 'public.ofertare_ocrl_cereri'::regclass,
               'public.ofertare_ocrl_rezervari'::regclass) AND NOT c.relrowsecurity)
     OR has_table_privilege('anon', 'public.ofertare_ocrl_cereri', 'SELECT') OR has_table_privilege('anon', 'public.ofertare_ocrl_plafon', 'SELECT')
     OR has_table_privilege('anon', 'public.ofertare_ocrl_rezervari', 'SELECT')
     OR has_table_privilege('authenticated', 'public.ofertare_ocrl_cereri', 'INSERT') OR has_table_privilege('authenticated', 'public.ofertare_ocrl_cereri', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ofertare_ocrl_cereri', 'DELETE') OR has_table_privilege('authenticated', 'public.ofertare_ocrl_plafon', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ofertare_ocrl_plafon', 'UPDATE') OR has_table_privilege('authenticated', 'public.ofertare_ocrl_plafon', 'DELETE')
     OR has_table_privilege('authenticated', 'public.ofertare_ocrl_rezervari', 'INSERT') OR has_table_privilege('authenticated', 'public.ofertare_ocrl_rezervari', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ofertare_ocrl_rezervari', 'DELETE')
     OR has_table_privilege('service_role', 'public.ofertare_ocrl_cereri', 'INSERT') OR has_table_privilege('service_role', 'public.ofertare_ocrl_cereri', 'UPDATE')
     OR has_table_privilege('service_role', 'public.ofertare_ocrl_plafon', 'SELECT') OR has_table_privilege('service_role', 'public.ofertare_ocrl_rezervari', 'SELECT') THEN
    RAISE EXCEPTION '20270310a: RLS / drepturile tabelelor noi nu sunt cele declarate';
  END IF;
  -- secventa: niciun drept pentru PUBLIC / rolurile API (ACL = doar proprietarul)
  IF EXISTS (SELECT 1 FROM pg_class s CROSS JOIN LATERAL aclexplode(coalesce(s.relacl, acldefault('S', s.relowner))) x
              WHERE s.oid = 'public.ofertare_ocrl_cereri_id_seq'::regclass AND x.grantee <> s.relowner) THEN
    RAISE EXCEPTION '20270310a: secventa ofertare_ocrl_cereri_id_seq are drepturi pentru alte roluri decat proprietarul';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310a_ofertare_ocr_local_implicit:' || txid_current() THEN
    RAISE EXCEPTION '20270310a: garda final invalida';
  END IF;
END $post$;
