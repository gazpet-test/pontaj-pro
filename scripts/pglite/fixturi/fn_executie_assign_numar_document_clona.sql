-- Fixtura PGlite: corpul VERBATIM al fn_executie_assign_numar_document() din dumpul schemei clonei (pg_dump, refacerea 176).
-- Sursa unica pentru testul 20270207a si pentru amprenta din PRE (scripts/pglite/genereaza_20270207a.mjs). Nu se aplica pe nicio baza.
CREATE FUNCTION public.fn_executie_assign_numar_document() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_prefix TEXT;
  v_proiect_id BIGINT;
BEGIN
  v_proiect_id := NEW.proiect_id;
  
  SELECT prefix_cod_document INTO v_prefix
  FROM public.executie_proiecte
  WHERE id = v_proiect_id
  FOR UPDATE;
  
  IF v_prefix IS NULL THEN
    RAISE EXCEPTION 'Proiectul cu id=% nu există', v_proiect_id;
  END IF;
  
  IF NEW.numar_document IS NULL THEN
    SELECT urmator_numar_document INTO NEW.numar_document
    FROM public.executie_proiecte WHERE id = v_proiect_id;
    
    UPDATE public.executie_proiecte
    SET urmator_numar_document = urmator_numar_document + 1
    WHERE id = v_proiect_id;
  ELSE
    UPDATE public.executie_proiecte
    SET urmator_numar_document = GREATEST(urmator_numar_document, NEW.numar_document + 1)
    WHERE id = v_proiect_id;
  END IF;
  
  NEW.cod_document_full := v_prefix || LPAD(NEW.numar_document::text, 5, '0');
  IF NEW.revizie > 0 THEN
    NEW.cod_document_full := NEW.cod_document_full || '_rev_' || NEW.revizie;
  END IF;
  
  RETURN NEW;
END;
$$;
