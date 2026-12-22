-- Proba SQL a migrarii 20270310b (concedii: cereri automate pe luni + refacere la corectura de pontaj + semnalarea cererilor semnate).
-- Calea CONSOLIDARII ZILNICE (postgres, fara JWT). Ruleaza DUPA migrare, ca postgres, intr-o tranzactie care se anuleaza la final
-- (ROLLBACK): nu lasa nimic in urma. Baza: scripts/pglite/test_concedii_pe_luni_local.mjs (PGlite) sau clona (coordonatoarea).
-- Asteptarile sunt scrise din cerere (brief 22.12), cu zilele numarate de mana (2030-03-04 = luni), nu din codul migrarii.
-- Angajati sintetici 990601..990603, zile in 2030 (viitor: o perioada ramane deschisa pana la o zi pontata cu altceva / weekend).
BEGIN;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
CREATE FUNCTION pg_temp.ok(p_et text, p_cond boolean) RETURNS void LANGUAGE plpgsql AS $t$
BEGIN
  IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'TEST % : esuat', p_et; END IF;
  RAISE NOTICE 'OK   %', p_et;
END $t$;
-- cererile ACTIVE ale angajatului: MM-DD..MM-DD:zile, in ordine
CREATE FUNCTION pg_temp.active(p_emp integer) RETURNS text LANGUAGE sql AS $t$
  SELECT coalesce(string_agg(to_char(c.data_start, 'MM-DD') || '..' || to_char(c.data_sfarsit, 'MM-DD') || ':' || c.nr_zile_lucratoare, ','
                             ORDER BY c.data_start, c.id), '-')
    FROM public.hr_cereri_concediu c WHERE c.employee_id = p_emp AND c.status NOT IN ('respinsa', 'anulata')
$t$;
CREATE FUNCTION pg_temp.motive(p_emp integer) RETURNS text LANGUAGE sql AS $t$
  SELECT coalesce(string_agg(j.actiune || ':' || j.motiv, ',' ORDER BY j.id), '-') FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = p_emp
$t$;

SELECT pg_temp.ok('calendarul nu are zile pe intervalul probei (altfel numaratorile de mai jos nu se aplica)',
  NOT EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date BETWEEN '2030-03-01' AND '2030-11-30'));
INSERT INTO public.employees (id, name, active) VALUES (990601, 'T_LUNI_UNU', true), (990602, 'T_LUNI_DOI', true), (990603, 'T_LUNI_TREI', true);

-- A1. perioada 27.03-02.04 (cu weekendul pontat CO), inchisa de 03.04 pontat N: doua cereri, cate una pe luna
--     27.03 mi, 28 j, 29 v, 30 s, 31 d -> 3 zile lucratoare; 01.04 l, 02.04 ma -> 2
INSERT INTO public.pontaj_records (employee_id, date, norma)
SELECT 990601, d::date, 'CO' FROM generate_series('2030-03-27'::timestamp, '2030-04-02'::timestamp, interval '1 day') d
UNION ALL SELECT 990601, '2030-04-03', 'N';
SELECT pg_temp.ok('A1 taiere pe luni: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-31:3,04-01..04-02:2');
SELECT pg_temp.ok('A1 cererile noi: reconciliere, depusa, an 2030, nesemnate',
  (SELECT bool_and(c.sursa = 'reconciliere' AND c.status = 'depusa' AND c.an = 2030 AND c.semnat_mp_la IS NULL AND c.semnat_hr_la IS NULL)
     FROM public.hr_cereri_concediu c WHERE c.employee_id = 990601));
SELECT pg_temp.ok('A1 jurnal: doua cereri create', pg_temp.motive(990601) = 'creata:perioada,creata:perioada');

-- A2. corectura: 28.03 devine N -> 27.03 (1 zi) + 29-31.03 (vineri + weekend = 1) + 01-02.04 (neschimbata); 27-31.03 anulata (corectura)
UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 990601 AND date = '2030-03-28';
SELECT pg_temp.ok('A2 refacere la UPDATE: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-31:1,04-01..04-02:2');
SELECT pg_temp.ok('A2 cererea veche anulata cu motivul corecturii',
  EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = 990601 AND c.data_start = '2030-03-27' AND c.data_sfarsit = '2030-03-31'
            AND c.status = 'anulata' AND c.observatii LIKE '%[auto] Anulată: zilele nu mai corespund pontajului%')
  AND pg_temp.motive(990601) LIKE '%anulata:corectura_pontaj%');

-- A3. stergerea zilei 02.04 din pontaj: perioada 29.03-01.04 ramane DESCHISA (02.04 marti, viitor, nepontat) -> zile de cate o zi
--     + ordinea fata de trigger-ul de diurna (AFTER ROW, tgtype 29): diurna ruleaza INTAI si vede cererile de DINAINTEA refacerii (A2)
SELECT set_config('gazpet.t_diurna', '', true);
DELETE FROM public.pontaj_records WHERE employee_id = 990601 AND date = '2030-04-02';
SELECT pg_temp.ok('A3 refacere la DELETE: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-29:1,04-01..04-01:1');
SELECT pg_temp.ok('A3 diurna a rulat o data, INAINTEA refacerii: ' || current_setting('gazpet.t_diurna', true),
  current_setting('gazpet.t_diurna', true) = '[990601 2030-04-02 2030-03-27..2030-03-27,2030-03-29..2030-03-31,2030-04-01..2030-04-02]');
-- ... si la loc: 02.04 CO din nou -> perioada se inchide (03.04 N), zilele se consolideaza pe luni
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990601, '2030-04-02', 'CO');
SELECT pg_temp.ok('A3 consolidare dupa inchidere: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-31:1,04-01..04-02:2');
SELECT pg_temp.ok('A3 zilele deschise anulate ca CONSOLIDARE (2)',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990601 AND j.actiune = 'anulata' AND j.motiv = 'consolidare') = 2);

-- A4. cererea SCANATA nu se atinge niciodata; nicio cerere automata peste ea; pontajul N in perioada ei = o singura notificare HR pe acelasi set
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, scan_path, observatii)
VALUES (990602, 2030, '2030-05-06', '2030-05-08', 3, 'depusa', 'import_scanat', 'concedii/990602/scan_t.pdf', 'scan de proba');
CREATE TEMP TABLE t_scan AS SELECT to_jsonb(c) AS r FROM public.hr_cereri_concediu c WHERE c.employee_id = 990602;
CREATE TEMP TABLE t_notif AS SELECT count(*) AS n FROM public.notifications;
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990602, '2030-05-06', 'CO'), (990602, '2030-05-07', 'N');
SELECT pg_temp.ok('A4 nicio cerere automata peste cea scanata: ' || pg_temp.active(990602), pg_temp.active(990602) = '05-06..05-08:3');
SELECT pg_temp.ok('A4 cererea scanata neschimbata',
  (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990602) = (SELECT r FROM t_scan));
SELECT pg_temp.ok('A4 semnalata o data (07.05)',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990602 AND j.actiune = 'semnalata' AND j.zile = ARRAY['2030-05-07'::date]) = 1
  AND (SELECT count(*) FROM public.notifications) = (SELECT n FROM t_notif) + 1);
UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 990602 AND date = '2030-05-07';
SELECT pg_temp.ok('A4 aceeasi semnalare nu se repeta', (SELECT count(*) FROM public.notifications) = (SELECT n FROM t_notif) + 1);
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990602, '2030-05-08', 'N');
SELECT pg_temp.ok('A4 set nou de zile = semnalare noua',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990602 AND j.actiune = 'semnalata') = 2
  AND (SELECT count(*) FROM public.notifications) = (SELECT n FROM t_notif) + 2
  AND (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990602) = (SELECT r FROM t_scan));

-- A5. cerere automata NESEMNATA veche peste doua luni (28.08-03.09) -> re-taiere sigura; cererea SEMNATA peste doua luni ramane
--     28.08 mi, 29 j, 30 v, 31 s -> 3; 01.09 d, 02 l, 03 ma -> 2; 04.09 N inchide perioada
ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_ins;
INSERT INTO public.pontaj_records (employee_id, date, norma)
SELECT 990603, d::date, 'CO' FROM generate_series('2030-08-28'::timestamp, '2030-09-03'::timestamp, interval '1 day') d
UNION ALL SELECT 990603, '2030-09-04', 'N'
UNION ALL SELECT 990603, d::date, 'CO' FROM generate_series('2030-10-28'::timestamp, '2030-11-01'::timestamp, interval '1 day') d
UNION ALL SELECT 990603, '2030-11-04', 'N';
ALTER TABLE public.pontaj_records ENABLE TRIGGER trg_pontaj_co_autogen_ins;
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
VALUES (990603, 2030, '2030-08-28', '2030-09-03', 5, 'depusa', 'reconciliere', 'veche, peste luna');
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, semnat_mp_de, semnat_mp_la, observatii)
VALUES (990603, 2030, '2030-10-28', '2030-11-01', 5, 'aprobata_mp', 'reconciliere', '38d7120e-76be-40f5-9159-47f89b907bcc', '2030-10-01 10:00+03', 'semnata de MP');
CREATE TEMP TABLE t_semnata AS SELECT to_jsonb(c) AS r FROM public.hr_cereri_concediu c WHERE c.employee_id = 990603 AND c.status = 'aprobata_mp';
SELECT pg_temp.ok('A5 consolidarea intoarce numarul cererilor create (2)', public.fn_concediu_consolidare(990603, NULL) = 2);
SELECT pg_temp.ok('A5 re-taiere: ' || pg_temp.active(990603), pg_temp.active(990603) = '08-28..08-31:3,09-01..09-03:2,10-28..11-01:5');
SELECT pg_temp.ok('A5 cererea veche anulata ca re-taiere, cu trimitere la cererile noi',
  EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = 990603 AND c.data_start = '2030-08-28' AND c.data_sfarsit = '2030-09-03'
            AND c.status = 'anulata' AND c.observatii LIKE '%refăcută pe luni calendaristice%' AND c.observatii LIKE '%acoperită acum de cererea #%')
  AND pg_temp.motive(990603) LIKE '%anulata:retaiere_luna%');
SELECT pg_temp.ok('A5 cererea semnata peste luna ramane neschimbata',
  (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990603 AND c.status = 'aprobata_mp') = (SELECT r FROM t_semnata));

-- A6. idempotenta: a doua consolidare nu schimba nimic; planul previzualizat = cererile automate active
CREATE TEMP TABLE t_toate AS SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) AS h FROM public.hr_cereri_concediu c;
SELECT pg_temp.ok('A6 a doua consolidare: 0 cereri create', public.fn_concediu_consolidare(990601, NULL) = 0 AND public.fn_concediu_consolidare(990603, NULL) = 0);
SELECT pg_temp.ok('A6 nimic schimbat', (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c) = (SELECT h FROM t_toate));
SELECT pg_temp.ok('A6 planul = cererile automate active (990601)',
  (SELECT string_agg(to_char(p.data_start, 'MM-DD') || '..' || to_char(p.data_sfarsit, 'MM-DD') || ':' || p.nr_zile, ',' ORDER BY p.data_start)
     FROM public.fn_concediu_plan_auto(990601, NULL) p) = pg_temp.active(990601));

-- A7. jurnalul automat e append-only (si pentru proprietar)
DO $t$ BEGIN
  BEGIN
    UPDATE public.hr_concediu_auto_jurnal SET motiv = motiv WHERE employee_id = 990601;
    RAISE EXCEPTION 'TEST A7 : UPDATE pe jurnal a trecut';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN RAISE NOTICE 'OK   A7 jurnalul refuza UPDATE';
  END;
END $t$;

-- A8. un DELETE pe DOI angajati intr-o singura instructiune: diurna o data pe fiecare rand (ambele INAINTEA refacerii, cu cererile vechi),
--     refacerea o data, pentru amandoi (old_rows are ambele randuri). 990601: 29.03-01.04 ramane deschisa (02.04 marti, nepontat) -> zile;
--     990603: 28.08-02.09 ramane deschisa (03.09 marti, nepontat) -> zilele lucratoare 28, 29, 30.08 si 02.09; cererea semnata ramane.
SELECT set_config('gazpet.t_diurna', '', true);
DELETE FROM public.pontaj_records WHERE (employee_id = 990601 AND date = '2030-04-02') OR (employee_id = 990603 AND date = '2030-09-03');
SELECT pg_temp.ok('A8 diurna pe fiecare rand, inaintea refacerii: ' || current_setting('gazpet.t_diurna', true),
  length(current_setting('gazpet.t_diurna', true)) - length(replace(current_setting('gazpet.t_diurna', true), '[', '')) = 2
  AND strpos(current_setting('gazpet.t_diurna', true), '[990601 2030-04-02 2030-03-27..2030-03-27,2030-03-29..2030-03-31,2030-04-01..2030-04-02]') > 0
  AND strpos(current_setting('gazpet.t_diurna', true), '[990603 2030-09-03 2030-08-28..2030-08-31,2030-09-01..2030-09-03,2030-10-28..2030-11-01]') > 0);
SELECT pg_temp.ok('A8 refacere 990601: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-29:1,04-01..04-01:1');
SELECT pg_temp.ok('A8 refacere 990603: ' || pg_temp.active(990603),
  pg_temp.active(990603) = '08-28..08-28:1,08-29..08-29:1,08-30..08-30:1,09-02..09-02:1,10-28..11-01:5');
SELECT pg_temp.ok('A8 cererea semnata ramane neschimbata',
  (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990603 AND c.status = 'aprobata_mp') = (SELECT r FROM t_semnata));

ROLLBACK;
