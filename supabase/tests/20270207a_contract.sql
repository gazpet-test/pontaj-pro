-- Sursă a migrării 20270207a, NU se aplică separat (scripts/pglite/genereaza_20270207a.mjs o copiază în migrare).
-- L04: intenția durabilă (cheie UUID per intenție + hash pe payload + rezultat) e separată de marcajul retractabil (sud_pachete_subcontractor).
-- Fără FK spre executie_*: tabelele din perimetrul porților Izometrie rămân neatinse (niciun trigger RI nou pe ele).
CREATE TABLE public.sud_subcontr_intentii (
  cheie uuid PRIMARY KEY,
  proiect_id bigint NOT NULL,
  tronson_id bigint NOT NULL,
  creat_de uuid NOT NULL,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  rezultat jsonb CHECK (rezultat IS NULL OR jsonb_typeof(rezultat) = 'object'),
  creat_la timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sud_subcontr_intentii FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.sud_subcontr_intentii TO authenticated;
CREATE POLICY sud_subcontr_intentii_citire ON public.sud_subcontr_intentii FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND creat_de = auth.uid() AND public.fn_sud_drept(proiect_id, 'scriere'));

-- PR6 (D19, varianta A a owner-ului, 04.12.2026): pachetul de la subcontractor creat ÎNTR-O SINGURĂ TRANZACȚIE: antetul cu codul real,
-- marcajul (fn_sud_subcontr_marcheaza, aceeași definiție a validărilor de fișiere) și TOATE rândurile centralizatorului; orice refuz = nimic scris.
-- Codul real: numai forma produsă de numerotarea proiectului (tg_pachete_lansare_assign_numar: prefix_cod_document + 5 cifre [+ _rev_N]);
-- altă formă = refuz explicit, fără număr inventat și fără UPDATE ulterior al codului.
-- Tronson cu flux montaj activ = refuz (rândurile de pachet nu se scriu din client pe flux, E4 §7.4; triggerul a0_izo_flux_tevi ar refuza oricum).
-- Ordinea lock-urilor (L06, E4_MONTAJ_DESIGN §10.5 și §7.4 „antetul creat din client”): proiectul FOR UPDATE (același lock ca triggerul de
-- numerotare) → tronsonul FOR SHARE → advisory partajat (73010, proiect) → fluxul citit DUPĂ advisory → cheia intenției (PK)
-- → antetul nou (triggerele lui reiau reentrant proiectul și advisory-ul) → marcajul (antetul nou FOR UPDATE) → rândurile, în ordinea Excel.
-- r8 (poarta E2, închiderea citirilor): corpul unei funcții DEFINER din afara public.fn_izo_* NU numește nicio funcție fn_izo_* (toate sunt
-- ținte ale închiderii, 20261230a r5g) — nici în comentarii. Advisory-ul partajat se ia direct, cu EXACT protocolul funcției revizuite a
-- registrului (READ COMMITTED cerut, aceeași cheie (73010, proiect::integer), mod partajat); corpul ei e fixat prin md5 în PRE, iar proba
-- PGlite compară lock-ul luat aici cu cel luat de ea (pg_locks).
CREATE FUNCTION public.fn_sud_subcontr_pachet_creeaza(
  p_tronson bigint, p_cod_document text, p_revizie integer, p_subcontractor text,
  p_pdf_path text, p_pdf_nume text, p_pdf_sha256 text,
  p_excel_path text, p_excel_nume text, p_excel_sha256 text, p_randuri jsonb, p_cheie uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_proiect bigint; v_actual bigint; v_prefix text; v_hash text; v_claim uuid; i public.sud_subcontr_intentii%ROWTYPE;
  v_cheie_cod text; v_sufix text; v_baza text; v_cifre text; v_numar integer;
  v_id bigint; v_cod_full text; v_rev integer; v_nr integer; v_marcaj bigint; v_rezultat jsonb;
  r jsonb; k text; v_lung numeric; v_poz integer := 0;
  v_campuri text[] := ARRAY['tip_rand','lot','serie_unica','tip','dimensiune','sarja','lungime_m','sudura_cod',
    'sudura_refacuta','sudura_sant_pending','pm_cod','pa_ut_cod','ut_cod','observatii','unghi_curba','import_metadata'];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'sud: cheia intentiei este obligatorie' USING ERRCODE = '22023'; END IF;
  -- citirea fără lock doar alege proiectul de blocat; dreptul se decide după lock, pe proiectul recitit
  SELECT proiect_id INTO v_proiect FROM public.executie_tronsoane WHERE id = p_tronson;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: tronson inexistent sau fara drept' USING ERRCODE = '42501'; END IF;
  SELECT prefix_cod_document INTO v_prefix FROM public.executie_proiecte WHERE id = v_proiect FOR UPDATE;
  SELECT proiect_id INTO v_actual FROM public.executie_tronsoane WHERE id = p_tronson FOR SHARE;
  IF v_actual IS DISTINCT FROM v_proiect THEN RAISE EXCEPTION 'sud: tronsonul s-a schimbat; reincarca' USING ERRCODE = '40001'; END IF;
  -- advisory partajat pe proiect, protocolul registrului: sub REPEATABLE READ o activare comisă între timp n-ar fi văzută
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'sud: importul cere READ COMMITTED (acum %)', current_setting('transaction_isolation') USING ERRCODE = '25001';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(73010, v_proiect::integer);
  IF public.fn_sud_drept(v_proiect, 'scriere') IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: fara drept de scriere pe proiect' USING ERRCODE = '42501';
  END IF;
  IF p_randuri IS NULL OR jsonb_typeof(p_randuri) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'sud: randurile trebuie sa fie o lista' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_randuri) NOT BETWEEN 1 AND 5000 OR octet_length(p_randuri::text) > 8000000 THEN
    RAISE EXCEPTION 'sud: se accepta 1-5000 randuri, maximum 8 MB' USING ERRCODE = '22023';
  END IF;
  -- L04: hash pe TOT payloadul (jsonb are o singură formă textuală); claim prin PK, fără SELECT-apoi-INSERT
  v_hash := encode(sha256(convert_to(jsonb_build_array(p_tronson, p_cod_document, p_revizie, p_subcontractor,
    p_pdf_path, p_pdf_nume, p_pdf_sha256, p_excel_path, p_excel_nume, p_excel_sha256, p_randuri)::text, 'UTF8')), 'hex');
  INSERT INTO public.sud_subcontr_intentii (cheie, proiect_id, tronson_id, creat_de, payload_sha256)
    VALUES (p_cheie, v_proiect, p_tronson, auth.uid(), v_hash) ON CONFLICT (cheie) DO NOTHING RETURNING cheie INTO v_claim;
  IF v_claim IS NULL THEN
    SELECT * INTO i FROM public.sud_subcontr_intentii WHERE cheie = p_cheie;
    IF i.creat_de IS DISTINCT FROM auth.uid() OR i.tronson_id IS DISTINCT FROM p_tronson OR i.payload_sha256 IS DISTINCT FROM v_hash
       OR i.rezultat IS NULL THEN
      RAISE EXCEPTION 'sud: cheia intentiei a fost folosita cu alt continut' USING ERRCODE = '22023';
    END IF;
    -- L05: reluarea aceleiași intenții întoarce rezultatul comis, înaintea verificărilor de vechime a fișierelor / flux / marcaj (fără scrieri noi)
    RETURN i.rezultat;
  END IF;
  IF EXISTS (SELECT 1 FROM public.izo_tronson_config WHERE tronson_id = p_tronson AND flux_montaj) THEN
    RAISE EXCEPTION 'sud: pachetul de la subcontractor nu se poate importa pe un tronson cu flux montaj activ' USING ERRCODE = '42501';
  END IF;
  IF p_cod_document IS NULL OR btrim(p_cod_document) = '' OR length(p_cod_document) > 200
     OR p_revizie IS NULL OR p_revizie NOT BETWEEN 0 AND 999
     OR p_subcontractor IS NULL OR btrim(p_subcontractor) = '' OR length(p_subcontractor) > 200 THEN
    RAISE EXCEPTION 'sud: cod / revizie / subcontractor invalide' USING ERRCODE = '22023';
  END IF;
  IF p_pdf_path IS NULL OR p_excel_path IS NULL OR p_excel_sha256 IS NULL OR p_excel_nume IS NULL THEN
    RAISE EXCEPTION 'sud: PDF-ul aprobat si Excel-ul centralizatorului sunt obligatorii' USING ERRCODE = '22023';
  END IF;
  -- Identitatea reală = forma numerotării proiectului: <prefix_cod_document><5 cifre>[_rev_<revizie>] (aceeași normalizare ca marcajul:
  -- trim, fără spații, majuscule). Sufixul de revizie e acceptat doar exact pentru revizia declarată.
  v_cheie_cod := upper(regexp_replace(btrim(p_cod_document), '\s+', '', 'g'));
  v_sufix := CASE WHEN p_revizie > 0 THEN '_REV_' || p_revizie::text ELSE '' END;
  v_baza := v_cheie_cod;
  IF v_sufix <> '' AND right(v_baza, length(v_sufix)) = v_sufix THEN v_baza := left(v_baza, length(v_baza) - length(v_sufix)); END IF;
  v_cifre := substring(v_baza FROM '([0-9]{5})$');
  IF v_prefix IS NULL OR v_cifre IS NULL OR v_cifre = '00000'
     OR upper(regexp_replace(v_prefix, '\s+', '', 'g')) || v_cifre IS DISTINCT FROM v_baza THEN
    RAISE EXCEPTION 'sud: codul real nu are forma numerotarii proiectului (prefix + 5 cifre); pachetul nu se creeaza' USING ERRCODE = '22023';
  END IF;
  v_numar := v_cifre::integer;
  -- sub lock-ul proiectului (toate anteturile noi trec prin el) verificarea e exactă; UNIQUE (proiect_id, numar_document, revizie) rămâne plasa
  IF EXISTS (SELECT 1 FROM public.executie_pachete_lansare WHERE proiect_id = v_proiect AND numar_document = v_numar AND revizie = p_revizie) THEN
    RAISE EXCEPTION 'sud: pachetul cu acest cod si aceasta revizie exista deja in proiect; marcheaza-l pe cel existent' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, numar_document, revizie)
    VALUES (v_proiect, p_tronson, v_numar, p_revizie)
    RETURNING id, cod_document_full, revizie, numar_document INTO v_id, v_cod_full, v_rev, v_nr;
  IF upper(regexp_replace(btrim(coalesce(v_cod_full, '')), '\s+', '', 'g')) IS DISTINCT FROM v_baza || v_sufix
     OR v_rev IS DISTINCT FROM p_revizie OR v_nr IS DISTINCT FROM v_numar THEN
    RAISE EXCEPTION 'sud: numerotarea proiectului a produs alt cod decat cel real; nimic scris' USING ERRCODE = '22023';
  END IF;
  -- O singură definiție a validărilor de fișiere / SHA / distinctivitate / marcaj activ (L19): RPC-ul existent, în ACEEAȘI tranzacție.
  v_marcaj := public.fn_sud_subcontr_marcheaza(v_id, v_cod_full, p_revizie, p_subcontractor,
    p_pdf_path, p_pdf_nume, p_pdf_sha256, p_excel_path, p_excel_nume, p_excel_sha256, NULL);
  FOR r IN SELECT e.value FROM jsonb_array_elements(p_randuri) WITH ORDINALITY e ORDER BY e.ordinality LOOP
    v_poz := v_poz + 1;
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'sud: randul % nu este obiect', v_poz USING ERRCODE = '22023';
    END IF;
    IF NOT (r ?& v_campuri) OR EXISTS (SELECT 1 FROM jsonb_object_keys(r) j WHERE NOT (j = ANY (v_campuri))) THEN
      RAISE EXCEPTION 'sud: randul % are chei lipsa / necunoscute', v_poz USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(r->'tip_rand') IS DISTINCT FROM 'string' OR r->>'tip_rand' NOT IN ('teava', 'curba', 'legare', 'separator')
       OR jsonb_typeof(r->'sudura_refacuta') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(r->'sudura_sant_pending') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(r->'lungime_m') NOT IN ('null', 'number')
       OR jsonb_typeof(r->'import_metadata') NOT IN ('null', 'object') THEN
      RAISE EXCEPTION 'sud: randul % are tipuri / valori invalide', v_poz USING ERRCODE = '22023';
    END IF;
    -- lungime_m e numeric(8,3) în producție: valorile cu mai mult de 3 zecimale s-ar rotunji în tăcere → refuz, nu rotunjire
    IF jsonb_typeof(r->'lungime_m') = 'number' THEN
      v_lung := (r->>'lungime_m')::numeric;
      IF v_lung <= 0 OR v_lung > 10000 OR v_lung <> round(v_lung, 3) THEN
        RAISE EXCEPTION 'sud: randul % are lungimea invalida (0-10000 m, cel mult 3 zecimale)', v_poz USING ERRCODE = '22023';
      END IF;
    END IF;
    FOREACH k IN ARRAY ARRAY['lot', 'serie_unica', 'tip', 'dimensiune', 'sarja', 'sudura_cod', 'pm_cod', 'pa_ut_cod', 'ut_cod', 'observatii', 'unghi_curba'] LOOP
      IF jsonb_typeof(r->k) NOT IN ('null', 'string') OR length(r->>k) > 2000 THEN
        RAISE EXCEPTION 'sud: randul % campul % invalid', v_poz, k USING ERRCODE = '22023';
      END IF;
    END LOOP;
    -- CHECK-urile / triggerele existente ale rândurilor (serie / sudură unică, garda de flux, renumerotarea) rulează neschimbate; orice refuz anulează tot
    INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, lot, serie_unica, tip, dimensiune, sarja, lungime_m,
      sudura_cod, sudura_refacuta, sudura_sant_pending, pm_cod, pa_ut_cod, ut_cod, observatii, unghi_curba, import_metadata)
    SELECT v_id, v_poz, x.tip_rand, x.lot, x.serie_unica, x.tip, x.dimensiune, x.sarja, x.lungime_m,
      x.sudura_cod, x.sudura_refacuta, x.sudura_sant_pending, x.pm_cod, x.pa_ut_cod, x.ut_cod, x.observatii, x.unghi_curba, x.import_metadata
    FROM jsonb_populate_record(NULL::public.executie_tevi, r) x;
  END LOOP;
  -- Recitire după toate triggerele: identitatea antetului, marcajul activ și numărul de rânduri; orice abatere anulează întregul import.
  IF NOT EXISTS (SELECT 1 FROM public.executie_pachete_lansare WHERE id = v_id AND proiect_id = v_proiect AND tronson_id = p_tronson
                   AND cod_document_full IS NOT DISTINCT FROM v_cod_full AND revizie = p_revizie AND numar_document = v_numar)
     OR NOT EXISTS (SELECT 1 FROM public.sud_pachete_subcontractor WHERE id = v_marcaj AND pachet_id = v_id AND activ)
     OR (SELECT count(*) FROM public.executie_tevi WHERE pachet_id = v_id) <> jsonb_array_length(p_randuri) THEN
    RAISE EXCEPTION 'sud: postconditia importului a esuat; nimic scris' USING ERRCODE = '22023';
  END IF;
  v_rezultat := jsonb_build_object('pachet_id', v_id, 'marcaj_id', v_marcaj, 'nr_randuri', v_poz, 'cod_document', v_cod_full, 'cheie', p_cheie);
  UPDATE public.sud_subcontr_intentii SET rezultat = v_rezultat WHERE cheie = p_cheie;
  RETURN v_rezultat;
END $f$;
REVOKE ALL ON FUNCTION public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid) TO authenticated;
