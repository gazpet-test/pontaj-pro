-- 20270319a - PREVIZUALIZARE (doar citire) a miscarilor de stoc vechi in care pretul in valuta a intrat ca pret in lei.
-- NU corecteaza nimic: corectarea istoricului NU face parte din 20270319a; lista e pentru decizia omului (curs pe fiecare comanda, sau
-- "cost necunoscut"). Ruleaza oriunde (productie sau clona), intr-o tranzactie READ ONLY:
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270319a_previzualizare_stoc_valuta.sql
-- Ambele forme de legatura din istoric: ref_tip 'comanda_furnizor_linie' (ref_id = linia, din 20270110a) si forma veche 'comanda_furnizor'
-- (ref_id = comanda). Moneda "lei" = RON / LEI (fara spatii, orice litere); orice alta moneda, inclusiv goala, intra in sumar.
-- "Pret efectiv gresit" (review Astra r63 P2) = miscarea are un pret scris, diferit de 0: pretul 0 (reper gratuit) e corect in orice moneda,
-- iar pretul NULL (linie fara pret, sau miscare scrisa DUPA 20270319a, cu "cost necunoscut") nu e o valoare gresita. Sumarul le numara
-- separat; detaliul (lista de corectat) are DOAR miscarile cu pret efectiv gresit.
-- Asteptat (coordonatoarea, 26.12.2026): ~86 de miscari pe ~64 de comenzi EUR.
\set ON_ERROR_STOP 1
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '60s';

-- 1. Sumar: cate miscari / comenzi, pe forma de legatura si moneda; separat: cu pret efectiv gresit / pret 0 / fara pret
WITH m AS (
  SELECT sm.id, sm.ref_tip, sm.pret_unitar, sm.delta, c.id AS comanda_id, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor_linii l ON sm.ref_tip = 'comanda_furnizor_linie' AND l.id = sm.ref_id
    JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
   WHERE sm.tip = 'intrare_achizitie'
  UNION ALL
  SELECT sm.id, sm.ref_tip, sm.pret_unitar, sm.delta, c.id, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor c ON sm.ref_tip = 'comanda_furnizor' AND c.id = sm.ref_id
   WHERE sm.tip = 'intrare_achizitie'
)
SELECT m.ref_tip, coalesce(nullif(btrim(m.moneda), ''), '(goala)') AS moneda,
       count(*) AS miscari, count(DISTINCT m.comanda_id) AS comenzi,
       count(*) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0) AS cu_pret_gresit,
       count(DISTINCT m.comanda_id) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0) AS comenzi_cu_pret_gresit,
       count(*) FILTER (WHERE m.pret_unitar = 0) AS cu_pret_zero,
       count(*) FILTER (WHERE m.pret_unitar IS NULL) AS fara_pret,
       round(sum(m.delta * m.pret_unitar) FILTER (WHERE m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0), 2) AS valoare_scrisa_gresit_ca_lei
  FROM m
 WHERE upper(btrim(coalesce(m.moneda, ''))) NOT IN ('RON', 'LEI')
 GROUP BY 1, 2
 ORDER BY 1, 2;

-- 2. Detaliu: fiecare miscare cu pret efectiv gresit (id-ul miscarii, comanda, materialul, pretul scris)
WITH m AS (
  SELECT sm.id, sm.ref_tip, sm.created_at, sm.material_denumire, sm.um, sm.delta, sm.pret_unitar, c.id AS comanda_id, c.numar_comanda, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor_linii l ON sm.ref_tip = 'comanda_furnizor_linie' AND l.id = sm.ref_id
    JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id
   WHERE sm.tip = 'intrare_achizitie'
  UNION ALL
  SELECT sm.id, sm.ref_tip, sm.created_at, sm.material_denumire, sm.um, sm.delta, sm.pret_unitar, c.id, c.numar_comanda, c.moneda
    FROM public.stocuri_miscari sm
    JOIN public.comenzi_furnizor c ON sm.ref_tip = 'comanda_furnizor' AND c.id = sm.ref_id
   WHERE sm.tip = 'intrare_achizitie'
)
SELECT m.id AS miscare_id, m.ref_tip, m.created_at::date AS data, m.comanda_id, m.numar_comanda, m.moneda,
       m.material_denumire, m.um, m.delta, m.pret_unitar AS pret_scris_ca_lei
  FROM m
 WHERE upper(btrim(coalesce(m.moneda, ''))) NOT IN ('RON', 'LEI')
   AND m.pret_unitar IS NOT NULL AND m.pret_unitar <> 0
 ORDER BY m.comanda_id, m.id;

ROLLBACK;
