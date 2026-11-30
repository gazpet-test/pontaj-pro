-- FIXTURA (nu se aplica pe nicio baza din aceasta cale): normalizatorul v2 = fn_sud_cod_normalizeaza din 20270120a_izometrie_ndt_remediere
-- (PR #1239, head c03e0154), copiat VERBATIM, cu cheia 'remediere' (R2..R9 = remedieri numerotate ale aceleiasi suduri; R0 / R1 = remediere_ambigua).
-- Folosita de scripts/pglite/test_izometrie_suduri_dosar_local.mjs ca sa probeze 20270117a in AMBELE stari ale normalizatorului; amprenta md5 a corpului
-- (replace(prosrc, chr(13), '')) este a doua amprenta acceptata de precondiția 20270117a. Daca #1239 isi schimba corpul, fixtura si amprenta se refac.
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
  IF v_m IS NOT NULL THEN v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_suf := coalesce(v_m[3], '');
  ELSE
    v_m := regexp_match(v_s, '^(?:S\s*-?\s*)?([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
    IF v_m IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END IF;
    IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
    v_t := p_tronson; v_nr := v_m[1]::integer; v_suf := coalesce(v_m[2], '');
  END IF;
  IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
  IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
  v_suf := regexp_replace(v_suf, '\s', '', 'g');
  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');
  IF v_m IS NOT NULL THEN
    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz
    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');
  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');
  END IF;
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem);
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
END $f$;
