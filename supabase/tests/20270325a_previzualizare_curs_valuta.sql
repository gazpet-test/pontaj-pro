-- 20270325a - PREVIZUALIZARE (doar citire) a comenzilor in alta moneda decat leul si a miscarilor de stoc vechi in care pretul in valuta a
-- intrat ca pret in lei. NU corecteaza nimic: istoricul NU face parte din 20270325a; lista e pentru decizia omului (curs pe fiecare comanda,
-- apoi o corectie separata, sau "cost necunoscut"). Ruleaza oriunde (productie sau clona), intr-o tranzactie READ ONLY:
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270325a_previzualizare_curs_valuta.sql
-- Inainte de 20270325a coloana curs_ron nu exista: sectiunea 3 se sare singura (NOTICE), sectiunile 1-2 merg oricand.
-- Ambele forme de legatura din istoric: ref_tip 'comanda_furnizor_linie' (ref_id = linia, din 20270110a) si forma veche 'comanda_furnizor'
-- (ref_id = comanda). Moneda "lei" = RON / LEI (fara spatii, orice litere); orice alta moneda, inclusiv goala, intra in sumar.
-- "Pret efectiv gresit" = miscarea are un pret scris, diferit de 0, iar motivul ei NU poarta marcajul conversiei " x curs " (miscarile scrise
-- de 20270325a sunt deja in lei): pretul 0 (reper gratuit) e corect in orice moneda; pretul NULL (linie fara pret) nu e o valoare gresita.
-- Asteptat (coordonatoarea, 26.12.2026): ~86 de miscari pe ~64 de comenzi EUR.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

-- 1. Sumar: cate miscari / comenzi, pe forma de legatura si moneda; separat: cu pret efectiv gresit / pret 0 / fara pret / convertite cu curs
WITH m AS (
  SELECT sm.id, sm.ref_tip, sm.pret_unitar, sm.delta, sm.motiv, c.id AS comanda_id, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor_linii l ON sm.ref_tip = 'comanda_furnizor_linie' AND l.id = sm.ref_id
    JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
   WHERE sm.tip = 'intrare_achizitie'
  UNION ALL
  SELECT sm.id, sm.ref_tip, sm.pret_unitar, sm.delta, sm.motiv, c.id, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor c ON sm.ref_tip = 'comanda_furnizor' AND c.id = sm.ref_id
   WHERE sm.tip = 'intrare_achizitie'
)
SELECT m.ref_tip, coalesce(nullif(btrim(m.moneda), ''), '(goala)') AS moneda,
       count(*) AS miscari, count(DISTINCT m.comanda_id) AS comenzi,
       count(*) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %') AS cu_pret_gresit,
       count(DISTINCT m.comanda_id) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %') AS comenzi_cu_pret_gresit,
       count(*) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') LIKE '% x curs %') AS convertite_cu_curs,
       count(*) FILTER (WHERE m.pret_unitar = 0) AS cu_pret_zero,
       count(*) FILTER (WHERE m.pret_unitar IS NULL) AS fara_pret,
       round(sum(m.delta * m.pret_unitar) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %'), 2) AS valoare_scrisa_gresit_ca_lei
  FROM m
 WHERE upper(btrim(coalesce(m.moneda, ''))) NOT IN ('RON', 'LEI')
 GROUP BY 1, 2
 ORDER BY 1, 2;

-- 2. Detaliu: fiecare miscare cu pret efectiv gresit (id-ul miscarii, comanda, materialul, pretul scris)
WITH m AS (
  SELECT sm.id, sm.ref_tip, sm.created_at, sm.material_denumire, sm.um, sm.delta, sm.pret_unitar, sm.motiv, c.id AS comanda_id, c.numar_comanda, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor_linii l ON sm.ref_tip = 'comanda_furnizor_linie' AND l.id = sm.ref_id
    JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
   WHERE sm.tip = 'intrare_achizitie'
  UNION ALL
  SELECT sm.id, sm.ref_tip, sm.created_at, sm.material_denumire, sm.um, sm.delta, sm.pret_unitar, sm.motiv, c.id, c.numar_comanda, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor c ON sm.ref_tip = 'comanda_furnizor' AND c.id = sm.ref_id
   WHERE sm.tip = 'intrare_achizitie'
)
SELECT m.id AS miscare_id, m.ref_tip, m.created_at::date AS data, m.comanda_id, m.numar_comanda, m.moneda,
       m.material_denumire, m.um, m.delta, m.pret_unitar AS pret_scris_ca_lei
  FROM m
 WHERE upper(btrim(coalesce(m.moneda, ''))) NOT IN ('RON', 'LEI')
   AND m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0 AND coalesce(m.motiv, '') NOT LIKE '% x curs %'
 ORDER BY m.comanda_id, m.id;

-- 3. Comenzile in alta moneda decat leul, dupa 20270325a: cursul completat sau nu, valoarea in moneda si in lei (NULL cat timp cursul lipseste);
--    ce s-ar schimba in stoc daca s-ar completa cursul = coloana "valoare_la_curs" (doar informativ; nimic nu se scrie)
DO $s3$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron' AND NOT a.attisdropped) THEN
    RAISE NOTICE 'sectiunea 3 sarita: coloana curs_ron nu exista inca (20270325a neaplicata)';
  END IF;
END $s3$;
SELECT c.id AS comanda_id, c.numar_comanda, c.status, btrim(c.moneda) AS moneda,
       (SELECT to_jsonb(x) ->> 'curs_ron' FROM public.comenzi_furnizor x WHERE x.id = c.id)::numeric AS curs_ron,
       round(sum(l.cantitate * coalesce(l.pret_unitar, 0)), 2) AS valoare_in_moneda,
       round(sum(l.cantitate * coalesce(l.pret_unitar, 0)) * (SELECT to_jsonb(x) ->> 'curs_ron' FROM public.comenzi_furnizor x WHERE x.id = c.id)::numeric, 2) AS valoare_la_curs,
       count(*) FILTER (WHERE l.cantitate_intrata_stoc > 0) AS linii_intrate_in_stoc,
       CASE WHEN (SELECT to_jsonb(x) ->> 'curs_ron' FROM public.comenzi_furnizor x WHERE x.id = c.id) IS NULL THEN 'de completat cursul' ELSE 'curs completat' END AS stare_curs
  FROM public.comenzi_furnizor c
  LEFT JOIN public.comenzi_furnizor_linii l ON l.comanda_furnizor_id = c.id
 WHERE upper(btrim(coalesce(c.moneda, ''))) NOT IN ('RON', 'LEI')
   AND c.status NOT IN ('anulata', 'respinsa')
 GROUP BY c.id, c.numar_comanda, c.status, c.moneda
 ORDER BY c.id;

ROLLBACK;
