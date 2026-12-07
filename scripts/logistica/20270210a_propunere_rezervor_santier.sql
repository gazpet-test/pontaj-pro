-- PROPUNERE DE DATE pentru 20270210a (rezervorul șantierului). NEAPLICATĂ. Se rulează DOAR după migrare, de coordonator, cu „da”-ul owner-ului
-- (CLAUDE.md pct. 3: previzualizare → confirmare → aplicare cu RETURNING → verificare). Repo-ul e public: aici nu stau nume de șantiere sau cifre reale.
--
-- PASUL 1 — PREVIZUALIZARE (doar citire). Pentru fiecare rezervor: tipul, starea, stocul și pe ce șantiere s-a alimentat din el în ultimele 180 de zile
--   (rândurile cu rezervor_id, oricare sursă). „propunere” = șantierul cu cel puțin 80% din rânduri și minim 5 rânduri; altfel NULL (decide omul).
--   Rezervoarele externe (tip = 'statie_externa') și cele inactive nu primesc propunere: QR-ul nu le folosește oricum.
--   Ce arată pagina QR după legare: un șantier cu UN rezervor propriu activ legat = butonul „Rezervor șantier”; cu DOUĂ sau mai multe = refuz clar
--   („mai multe rezervoare pe șantier”); fără = butonul nu apare. Previzualizarea arată și acest efect (coloana „efect_qr”).
WITH istoric AS (
  SELECT a.rezervor_id, a.site_id, count(*) AS n
    FROM public.logistica_alimentari a
   WHERE a.rezervor_id IS NOT NULL AND a.data_alimentare >= (now() AT TIME ZONE 'Europe/Bucharest')::date - 180
   GROUP BY a.rezervor_id, a.site_id
), pe_rezervor AS (
  SELECT i.rezervor_id, sum(i.n) AS total,
         (array_agg(i.site_id ORDER BY i.n DESC, i.site_id))[1] AS site_dominant,
         max(i.n) AS n_dominant,
         string_agg(coalesce(i.site_id::text, 'fara santier') || ': ' || i.n, ', ' ORDER BY i.n DESC) AS detaliu
    FROM istoric i GROUP BY i.rezervor_id
), propunere AS (
  SELECT r.id, r.nume, r.tip, r.activ, r.stoc_curent_litri, r.locatie, r.site_id AS site_actual, p.total, p.detaliu,
         CASE WHEN r.tip = 'rezervor_propriu' AND r.activ IS TRUE AND p.site_dominant IS NOT NULL AND p.n_dominant >= 5
                   AND p.n_dominant >= 0.8 * p.total THEN p.site_dominant END AS site_propus
    FROM public.logistica_rezervoare r LEFT JOIN pe_rezervor p ON p.rezervor_id = r.id
)
SELECT pr.id, pr.nume, pr.tip, pr.activ, pr.stoc_curent_litri, pr.locatie, pr.site_actual, pr.site_propus,
       (SELECT s.name FROM public.sites s WHERE s.id = pr.site_propus) AS santier_propus,
       pr.total AS randuri_180_zile, pr.detaliu,
       CASE WHEN pr.site_propus IS NULL THEN '-'
            WHEN (SELECT count(*) FROM propunere x WHERE x.site_propus = pr.site_propus) > 1 THEN 'MAI_MULTE_REZERVOARE pe santier (QR refuza)'
            ELSE 'buton Rezervor santier' END AS efect_qr
  FROM propunere pr
 ORDER BY pr.id;

-- PASUL 2 — APLICARE (după „da”, cu lista EXACTĂ aprobată). Se completează valorile din previzualizarea aprobată în tabelul aprobat(rezervor_id, site_id)
--   de mai jos și se rulează blocul ÎNTREG într-o tranzacție. Garda: lista nu poate fi goală; fiecare rezervor trebuie să existe, să fie propriu și activ,
--   cu site_id încă NULL (CAS: altfel cineva l-a legat între timp → nimic schimbat); fiecare șantier trebuie să existe și să fie activ. Ieșirea:
--   rândurile schimbate (RETURNING) = copia de siguranță; revenirea datelor = UPDATE … SET site_id = NULL WHERE id IN (<id-urile întoarse>).
-- BEGIN;
-- CREATE TEMP TABLE aprobat (rezervor_id integer PRIMARY KEY, site_id integer NOT NULL) ON COMMIT DROP;
-- INSERT INTO aprobat (rezervor_id, site_id) VALUES
--   (<id rezervor>, <id santier>)          -- câte un rând pe rezervor, EXACT ca în previzualizarea aprobată
-- ;
-- DO $g$
-- DECLARE v_n integer; v_rau text;
-- BEGIN
--   SELECT count(*) INTO v_n FROM aprobat;
--   IF v_n = 0 THEN RAISE EXCEPTION 'lista aprobata e goala; nimic schimbat'; END IF;
--   PERFORM 1 FROM public.logistica_rezervoare r WHERE r.id IN (SELECT rezervor_id FROM aprobat) ORDER BY r.id FOR UPDATE;
--   SELECT string_agg(a.rezervor_id::text, ', ') INTO v_rau FROM aprobat a
--     LEFT JOIN public.logistica_rezervoare r ON r.id = a.rezervor_id LEFT JOIN public.sites s ON s.id = a.site_id
--    WHERE r.id IS NULL OR r.tip IS DISTINCT FROM 'rezervor_propriu' OR r.activ IS NOT TRUE OR r.site_id IS NOT NULL OR s.id IS NULL OR s.active IS FALSE;
--   IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'rezervoare / santiere care nu trec garda: %; nimic schimbat', v_rau; END IF;
-- END $g$;
-- UPDATE public.logistica_rezervoare r SET site_id = a.site_id FROM aprobat a WHERE r.id = a.rezervor_id AND r.site_id IS NULL
--   RETURNING r.id, r.nume, r.site_id;
-- -- verificarea: numărul de rânduri întoarse = numărul din lista aprobată, altfel ROLLBACK;
-- COMMIT;
-- PASUL 3 — CONTROL: SELECT id, nume, site_id FROM public.logistica_rezervoare ORDER BY id;  +  SELECT * FROM public.fn_qr_rezervoare_santier(NULL);
