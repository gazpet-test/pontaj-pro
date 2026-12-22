-- Previzualizarea migrarii 20270310b pe datele de AZI: ce ar face PRIMA consolidare dupa aplicare (public.fn_concediu_consolidare(NULL, NULL)
-- fara JWT = consolidarea zilnica; HR / owner au acelasi drept de anulare, deci acelasi rezultat), FARA sa schimbe nimic.
-- DOAR CITIRE: o singura instructiune SELECT (CTE-uri), intr-o tranzactie READ ONLY care se anuleaza; nicio functie / tabel / tabel temporar
-- creat, nicio scriere. Nu foloseste obiectele noi ale migrarii (ruleaza la fel pe productie INAINTE si pe clona DUPA aplicare).
-- Rulare: psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270310b_previzualizare_productie.sql (ca postgres: citirile ocolesc RLS, ca functia DEFINER).
--
-- O singura definitie (L19): motivul anularii = corpul public.fn_concediu_motiv_anulare (marcajele MOTIV, r4; inlocuirile sunt scrise la CTE-ul
-- anulare). Planul dorit = corpul public.fn_concediu_plan_auto din migrare, VERBATIM, intre marcajele PLAN inceput / sfarsit,
-- cu exact trei inlocuiri mecanice (functia nu exista inca pe productie si previzualizarea nu are voie s-o creeze):
--   p_employee_id -> f.e, p_de_la -> f.dl (fereastra angajatului, ca apelul din consolidare: fn_concediu_plan_auto(v_emp, v_min)),
--   public.fn_concediu_auto_modificabila(X.sursa, ..., X.scan_path) -> corpul ei (coalesce(...)) cu p_<coloana> -> X.<coloana>.
-- Aceeasi inlocuire a predicatului da coloana cereri.modif (folosita de pasii consolidarii). Paritatea textuala (marcajele de aici = migrarea +
-- inlocuirile) si paritatea de comportament (previzualizarea = jurnalul + notificarile + valoarea intoarsa de consolidare dupa aplicare, pe
-- aceleasi date sintetice) le verifica scripts/pglite/test_concedii_pe_luni_local.mjs, sectiunea t6. Pasii consolidarii (1) creare, (2) anulare
-- cu motiv, (3) semnalare, (4) suprapuneri intre cereri protejate (r5) sunt rescrisi aici ca SELECT din corpul plpgsql al migrarii.
--
-- Rezultatul (coloana sectiune):
--   1 detaliu  - fiecare actiune, in forma jurnalului hr_concediu_auto_jurnal (actiune, angajat, cerere, perioada, motiv, zile; zile_lucratoare
--                pentru cererile create); cerere_id e gol la 'creata' (id-ul se da la creare);
--   2 angajat  - pe angajat: numarul de actiuni pe actiune si motiv;
--   3 luna     - cererile create pe luna calendaristica a inceputului (numar + zile lucratoare);
--   4 total    - pe actiune si motiv; 'notificari HR' = semnalarile + 1 notificare de rezumat (daca s-a creat o perioada sau s-a anulat ceva);
--                'valoarea intoarsa' = numarul cererilor create; '(context)' = cererile automate nesemnate active de azi (toate / peste luna).
-- Comparatia pe clona DUPA aplicare (coordonatoarea): (a) aceasta previzualizare, inainte de consolidare = cea de pe productie (aceleasi date);
--   (b) dupa SELECT public.fn_concediu_consolidare(NULL, NULL) fara JWT, jurnalul
--     SELECT j.actiune, j.employee_id, j.cerere_id, j.data_start, j.data_sfarsit, j.motiv, j.zile FROM public.hr_concediu_auto_jurnal j ORDER BY 2, 1, 4, 3;
--   = sectiunea 1 (la 'creata' fara cerere_id), numarul notificarilor noi = 'notificari HR', valoarea intoarsa = 'valoarea intoarsa'.
--   Previzualizarea descrie PRIMA rulare (jurnalul gol): dupa o rulare, semnalarile raman listate aici, dar functia nu le mai trimite a doua
--   oara (index unic pe cerere + motiv + zile + pereche in jurnal), iar creari / anulari nu mai apar (idempotenta).
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';
WITH RECURSIVE
-- fereastra implicita a consolidarii (migrarea, v_min0): inceputul anului sau al lunii trecute (ianuarie), ziua = Europe/Bucharest
p0 AS (
  SELECT date_trunc('month', coalesce(NULL::date, least(date_trunc('year', (now() AT TIME ZONE 'Europe/Bucharest'))::date,
           (date_trunc('month', (now() AT TIME ZONE 'Europe/Bucharest')) - interval '1 month')::date))::timestamp)::date AS min0
),
-- PRED inceput: cererile, cu predicatul fn_concediu_auto_modificabila inline (cerere automata NESEMNATA = singura pe care sistemul o schimba)
cereri AS (
  SELECT c.id, c.employee_id, c.data_start, c.data_sfarsit, c.status, c.sursa,
         (coalesce(c.sursa = 'reconciliere' AND c.status = 'depusa' AND c.semnatura_angajat_path IS NULL AND c.semnat_mp_de IS NULL
                  AND c.semnat_mp_la IS NULL AND c.semnat_hr_de IS NULL AND c.semnat_hr_la IS NULL AND c.scan_path IS NULL, false)) AS modif
    FROM public.hr_cereri_concediu c
),
-- PRED sfarsit
-- angajatii parcursi (bucla FOR v_emp): CO in pontaj sau cereri active in fereastra, doar cei din employees
angajati AS (
  SELECT x.e, e.name AS nume FROM (
    SELECT pr.employee_id::integer AS e FROM public.pontaj_records pr CROSS JOIN p0 WHERE pr.norma = 'CO' AND pr.date >= p0.min0
    UNION
    SELECT c.employee_id FROM public.hr_cereri_concediu c CROSS JOIN p0 WHERE c.status NOT IN ('respinsa', 'anulata') AND c.data_sfarsit >= p0.min0
  ) x JOIN public.employees e ON e.id = x.e
),
-- fereastra angajatului (bucla LOOP ... EXIT WHEN): extinsa, pas cu pas, pana la inceputul lunii oricarei cereri automate nesemnate care o atinge
fer(e, dl) AS (
  SELECT a.e, p0.min0 FROM angajati a CROSS JOIN p0
  UNION ALL
  SELECT fr.e, n.dl FROM fer fr CROSS JOIN LATERAL (
    SELECT date_trunc('month', min(c.data_start)::timestamp)::date AS dl FROM cereri c
     WHERE c.employee_id = fr.e AND c.data_start < fr.dl AND c.data_sfarsit >= fr.dl AND c.modif) n
   WHERE n.dl < fr.dl
),
f AS (SELECT fer.e, min(fer.dl) AS dl FROM fer GROUP BY fer.e),
-- planul dorit pe angajat = fn_concediu_plan_auto(v_emp, v_min)
plan AS (
  SELECT f.e AS emp, p.data_start, p.data_sfarsit, p.nr_zile, p.tip FROM f CROSS JOIN LATERAL (
-- PLAN inceput
  WITH par AS (
    SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS azi,
           date_trunc('month', coalesce(f.dl, date_trunc('year', (now() AT TIME ZONE 'Europe/Bucharest'))::date)::timestamp)::date AS dl
  ),
  co AS (
    SELECT DISTINCT pr.employee_id::integer AS e, pr.date AS d
      FROM public.pontaj_records pr CROSS JOIN par
     WHERE pr.norma = 'CO' AND pr.date >= par.dl AND (f.e IS NULL OR pr.employee_id = f.e)
  ),
  grp AS (SELECT co.e, co.d, co.d - (row_number() OVER (PARTITION BY co.e ORDER BY co.d))::integer AS g FROM co),
  rulari AS (SELECT grp.e, min(grp.d) AS ds, max(grp.d) AS de FROM grp GROUP BY grp.e, grp.g),
  inc AS (
    SELECT rl.e, rl.ds, rl.de,
           (rl.de + 1 < par.azi OR extract(isodow FROM rl.de + 1) >= 6
            OR EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = rl.de + 1)
            OR EXISTS (SELECT 1 FROM public.pontaj_records p2 WHERE p2.employee_id = rl.e AND p2.date = rl.de + 1 AND coalesce(p2.norma, '') <> 'CO')) AS inchisa
      FROM rulari rl CROSS JOIN par
  ),
  zile AS (
    SELECT inc.e, z.d::date AS d, inc.inchisa
      FROM inc CROSS JOIN LATERAL generate_series(inc.ds::timestamp, inc.de::timestamp, interval '1 day') AS z(d)
  ),
  libere AS (
    SELECT zl.e, zl.d, zl.inchisa FROM zile zl
     WHERE NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu c
                        WHERE c.employee_id = zl.e AND zl.d BETWEEN c.data_start AND c.data_sfarsit AND c.status NOT IN ('respinsa', 'anulata')
                          AND (coalesce(c.sursa = 'reconciliere' AND c.status = 'depusa' AND c.semnatura_angajat_path IS NULL AND c.semnat_mp_de IS NULL
                  AND c.semnat_mp_la IS NULL AND c.semnat_hr_de IS NULL AND c.semnat_hr_la IS NULL AND c.scan_path IS NULL, false)) IS NOT TRUE)
  ),
  bucati AS (
    SELECT x.e, min(x.d) AS ds, max(x.d) AS de
      FROM (SELECT lb.e, lb.d, date_trunc('month', lb.d::timestamp) AS luna,
                   lb.d - (row_number() OVER (PARTITION BY lb.e, date_trunc('month', lb.d::timestamp) ORDER BY lb.d))::integer AS g
              FROM libere lb WHERE lb.inchisa) x
     GROUP BY x.e, x.luna, x.g
  )
  SELECT q.e, q.ds, q.de, q.z, q.t FROM (
    SELECT b.e, b.ds, b.de, public.fn_zile_lucratoare(b.ds, b.de) AS z, CASE WHEN b.de > b.ds THEN 'perioada' ELSE 'zi' END AS t FROM bucati b
    UNION ALL
    SELECT lb.e, lb.d, lb.d, public.fn_zile_lucratoare(lb.d, lb.d), 'zi_deschisa' FROM libere lb WHERE NOT lb.inchisa
  ) q
  WHERE q.z > 0
  ORDER BY q.e, q.ds
-- PLAN sfarsit
  ) AS p(angajat_id, data_start, data_sfarsit, nr_zile, tip)
),
-- v_plan si v_deschise (daterange[], gol = '{}', ca in consolidare)
planr AS (
  SELECT f.e AS emp, coalesce((SELECT array_agg(daterange(pl.data_start, pl.data_sfarsit, '[]') ORDER BY pl.data_start) FROM plan pl WHERE pl.emp = f.e),
                              '{}'::daterange[]) AS v_plan,
         coalesce((SELECT array_agg(daterange(pl.data_start, pl.data_sfarsit, '[]') ORDER BY pl.data_start) FROM plan pl WHERE pl.emp = f.e AND pl.tip = 'zi_deschisa'),
                  '{}'::daterange[]) AS v_deschise
    FROM f
),
-- pasul (1): bucatile din plan fara o cerere activa cu exact aceeasi perioada (calea cu drept de anulare: fara conditia de suprapunere)
creare AS (
  SELECT pl.emp, pl.data_start, pl.data_sfarsit, pl.nr_zile FROM plan pl
   WHERE NOT EXISTS (SELECT 1 FROM cereri c WHERE c.employee_id = pl.emp AND c.status NOT IN ('respinsa', 'anulata')
                       AND c.data_start = pl.data_start AND c.data_sfarsit = pl.data_sfarsit)
),
-- pasul (2): cererile automate nesemnate din fereastra care nu sunt exact o bucata din plan, sau dubluri (id mai mare) ale unei cereri active;
--   motivul = corpul public.fn_concediu_motiv_anulare din migrare, VERBATIM intre marcajele MOTIV inceput / sfarsit, cu inlocuirile
--   mecanice p_employee_id -> c.employee_id, p_id -> c.id, p_ds -> c.data_start, p_de -> c.data_sfarsit, p_plan -> pr.v_plan,
--   p_deschise -> pr.v_deschise si predicatul inline (cererile create la pasul 1 sunt in plan si fara dubluri, cele semnate nu se schimba,
--   iar pontajul nu se schimba in consolidare, deci motivul se poate calcula pe starea de dinainte)
anulare AS (
  SELECT c.id, c.employee_id AS emp, c.data_start, c.data_sfarsit,
         (
-- MOTIV inceput
  SELECT CASE
    WHEN daterange(c.data_start, c.data_sfarsit, '[]') = ANY (pr.v_plan) THEN 'dublura'
    WHEN EXISTS (SELECT 1 FROM generate_series(c.data_start::timestamp, c.data_sfarsit::timestamp, interval '1 day') AS z(d)
                  WHERE public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
                    AND NOT EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date AND p.norma = 'CO')
                    AND EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date)) THEN 'pontaj_alt_cod'
    WHEN EXISTS (SELECT 1 FROM generate_series(c.data_start::timestamp, c.data_sfarsit::timestamp, interval '1 day') AS z(d)
                  WHERE public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
                    AND NOT EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date)) THEN 'co_scos'
    WHEN date_trunc('month', c.data_start::timestamp) <> date_trunc('month', c.data_sfarsit::timestamp) THEN 'retaiere_luna'
    WHEN EXISTS (SELECT 1 FROM unnest(pr.v_plan) AS q(x) WHERE q.x @> daterange(c.data_start, c.data_sfarsit, '[]')) THEN 'consolidare'
    WHEN EXISTS (SELECT 1 FROM public.hr_cereri_concediu y WHERE y.employee_id = c.employee_id AND y.id <> c.id AND y.status NOT IN ('respinsa', 'anulata')
                   AND y.data_start <= c.data_sfarsit AND y.data_sfarsit >= c.data_start
                   AND NOT (coalesce(y.sursa = 'reconciliere' AND y.status = 'depusa' AND y.semnatura_angajat_path IS NULL AND y.semnat_mp_de IS NULL
                  AND y.semnat_mp_la IS NULL AND y.semnat_hr_de IS NULL AND y.semnat_hr_la IS NULL AND y.scan_path IS NULL, false))) THEN 'acoperita'
    WHEN c.data_sfarsit > c.data_start AND EXISTS (SELECT 1 FROM unnest(pr.v_deschise) AS q(x) WHERE q.x && daterange(c.data_start, c.data_sfarsit, '[]')) THEN 'perioada_deschisa'
    ELSE 'nepotrivire_plan' END
-- MOTIV sfarsit
         ) AS motiv
    FROM cereri c JOIN f ON f.e = c.employee_id JOIN planr pr ON pr.emp = c.employee_id
   WHERE c.data_sfarsit >= f.dl AND c.modif
     AND (NOT (daterange(c.data_start, c.data_sfarsit, '[]') = ANY (pr.v_plan))
          OR EXISTS (SELECT 1 FROM cereri d WHERE d.employee_id = c.employee_id AND d.id < c.id AND d.status NOT IN ('respinsa', 'anulata')
                       AND d.data_start = c.data_start AND d.data_sfarsit = c.data_sfarsit))
),
-- pasul (3): cererile pe care sistemul nu le schimba: zilele lucratoare din fereastra pontate cu altceva decat CO
semnalare AS (
  SELECT c.id, c.employee_id AS emp, c.data_start, c.data_sfarsit, array_agg(z.d::date ORDER BY z.d) AS zile
    FROM cereri c JOIN f ON f.e = c.employee_id
         CROSS JOIN LATERAL generate_series(greatest(c.data_start, f.dl)::timestamp, c.data_sfarsit::timestamp, interval '1 day') AS z(d)
   WHERE c.status NOT IN ('respinsa', 'anulata') AND c.data_sfarsit >= f.dl AND NOT c.modif
     AND public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
     AND EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date AND coalesce(p.norma, '') <> 'CO')
   GROUP BY c.id, c.employee_id, c.data_start, c.data_sfarsit
),
-- pasul (4) (r5): doua cereri active suprapuse, ambele pe care sistemul nu le schimba; perechea (id mai mic, id mai mare), zilele comune
--   (pasii 1 / 2 nu schimba cererile protejate, deci perechile se pot calcula pe starea de dinainte)
suprapunere AS (
  SELECT a.id AS id_a, b.id, a.employee_id AS emp, b.data_start, b.data_sfarsit, array_agg(z.d::date ORDER BY z.d) AS zile
    FROM cereri a JOIN f ON f.e = a.employee_id
    JOIN cereri b ON b.employee_id = a.employee_id AND b.id > a.id AND b.status NOT IN ('respinsa', 'anulata') AND NOT b.modif
         AND b.data_start <= a.data_sfarsit AND a.data_start <= b.data_sfarsit
         CROSS JOIN LATERAL generate_series(greatest(a.data_start, b.data_start)::timestamp, least(a.data_sfarsit, b.data_sfarsit)::timestamp,
                                            interval '1 day') AS z(d)
   WHERE a.status NOT IN ('respinsa', 'anulata') AND NOT a.modif AND least(a.data_sfarsit, b.data_sfarsit) >= f.dl
   GROUP BY a.id, b.id, a.employee_id, b.data_start, b.data_sfarsit
),
actiuni AS (
  SELECT 'creata'::text AS actiune, cr.emp, NULL::bigint AS cerere_id, cr.data_start, cr.data_sfarsit, cr.nr_zile,
         CASE WHEN cr.data_sfarsit > cr.data_start THEN 'perioada' ELSE 'zi' END AS motiv, NULL::date[] AS zile FROM creare cr
  UNION ALL
  SELECT 'anulata', an.emp, an.id, an.data_start, an.data_sfarsit, NULL::integer, an.motiv, NULL::date[] FROM anulare an
  UNION ALL
  SELECT 'semnalata', s.emp, s.id, s.data_start, s.data_sfarsit, NULL::integer, 'pontaj_fara_co', s.zile FROM semnalare s
  UNION ALL
  SELECT 'semnalata', sp.emp, sp.id, sp.data_start, sp.data_sfarsit, NULL::integer, 'suprapunere', sp.zile FROM suprapunere sp
),
tot AS (
  SELECT count(*) FILTER (WHERE a.actiune = 'creata') AS create_,
         count(*) FILTER (WHERE a.actiune = 'creata' AND a.motiv = 'perioada') AS perioade,
         count(*) FILTER (WHERE a.actiune = 'anulata') AS anulate,
         count(*) FILTER (WHERE a.actiune = 'semnalata') AS semnalate
    FROM actiuni a
),
rez AS (
  SELECT '1 detaliu'::text AS sectiune, a.emp AS angajat_id, an.nume, a.actiune, a.motiv, NULL::text AS luna, a.cerere_id, a.data_start, a.data_sfarsit,
         a.nr_zile AS zile_lucratoare, a.zile, 1::bigint AS numar
    FROM actiuni a JOIN angajati an ON an.e = a.emp
  UNION ALL
  SELECT '2 angajat', a.emp, min(an.nume), a.actiune, a.motiv, NULL, NULL, NULL, NULL, sum(a.nr_zile)::integer, NULL, count(*)
    FROM actiuni a JOIN angajati an ON an.e = a.emp GROUP BY a.emp, a.actiune, a.motiv
  UNION ALL
  SELECT '3 luna', NULL, NULL, 'creata', NULL, to_char(cr.data_start, 'YYYY-MM'), NULL, NULL, NULL, sum(cr.nr_zile)::integer, NULL, count(*)
    FROM creare cr GROUP BY to_char(cr.data_start, 'YYYY-MM')
  UNION ALL
  SELECT '4 total', NULL, NULL, a.actiune, a.motiv, NULL, NULL, NULL, NULL, sum(a.nr_zile)::integer, NULL, count(*) FROM actiuni a GROUP BY a.actiune, a.motiv
  UNION ALL
  SELECT '4 total', NULL, NULL, 'notificari HR', 'semnalari + rezumat', NULL, NULL, NULL, NULL, NULL, NULL,
         t.semnalate + CASE WHEN t.perioade > 0 OR t.anulate > 0 THEN 1 ELSE 0 END FROM tot t
  UNION ALL
  SELECT '4 total', NULL, NULL, 'valoarea intoarsa', 'cereri create', NULL, NULL, NULL, NULL, NULL, NULL, t.create_ FROM tot t
  UNION ALL
  SELECT '4 total', NULL, NULL, '(context)', 'automate nesemnate active', NULL, NULL, NULL, NULL, NULL, NULL, count(*) FROM cereri c WHERE c.modif
  UNION ALL
  SELECT '4 total', NULL, NULL, '(context)', 'automate nesemnate active peste luna', NULL, NULL, NULL, NULL, NULL, NULL, count(*) FROM cereri c
   WHERE c.modif AND date_trunc('month', c.data_start::timestamp) <> date_trunc('month', c.data_sfarsit::timestamp)
)
SELECT r.* FROM rez r
 ORDER BY r.sectiune, r.angajat_id NULLS FIRST, r.actiune, r.motiv, r.luna, r.data_start, r.cerere_id;
ROLLBACK;
