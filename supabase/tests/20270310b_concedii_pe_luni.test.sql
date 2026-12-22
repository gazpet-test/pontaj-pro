-- Proba SQL a migrarii 20270310b (concedii: cereri automate pe luni + refacere la corectura de pontaj + semnalarea cererilor semnate).
-- Calea CONSOLIDARII ZILNICE (postgres, fara JWT). Ruleaza DUPA migrare, ca postgres, intr-o tranzactie care se anuleaza la final
-- (ROLLBACK): nu lasa nimic in urma. Baza: scripts/pglite/test_concedii_pe_luni_local.mjs (PGlite) sau clona (coordonatoarea).
-- Asteptarile sunt scrise din cerere (brief 22.12), cu zilele numarate de mana (2030-03-04 = luni), nu din codul migrarii.
-- Angajati sintetici 990601..990603, zile in 2030 (viitor: o perioada ramane deschisa pana la o zi pontata cu altceva / weekend).
-- r3 (proba clonei 22.12.2026): fixture-urile scriu coloanele NOT NULL fara implicit ale schemei reale (employees.department) si o garda le
-- verifica pe toate inaintea primului INSERT; pe clona (diurna reala, nu sonda) ordinea la DELETE se masoara cu un trigger-sonda AFTER ROW pus
-- doar in tranzactia probei; notificarile se numara doar pe cele de semnalare ale angajatului de proba.
-- r4: motivele anularilor sunt verificate explicit (pontaj_alt_cod in A2, co_scos + perioada_deschisa in A3 / A8). Cursa cu semnarea are
-- proba ei cu doua sesiuni: supabase/tests/20270310b_concedii_concurenta.sh.
-- r5: A9 = ordinea comuna a angajatilor in trigger-ul de salvare (L06); A10 = cererea depusa de om + cererea automata semnata de MP,
-- suprapuse = o singura semnalare HR, nimic anulat. Angajatii 990604..990606.
-- r6: A11 = UPSERT mixt intr-o instructiune (ca importul pontajului): UPDATE inaintea INSERT, lock-ul global al consolidarii tinut.
--     Angajatii 990607..990608.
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
-- r3 (proba clonei 22.12: employees.department NOT NULL): fixture-urile scriu TOATE coloanele NOT NULL fara valoare implicita ale tabelelor
-- in care insereaza, dupa schema reala. Garda: orice alta coloana NOT NULL fara implicit (nici identitate / generata) pe aceste tabele = refuz
-- cu lista completa, inaintea primului INSERT (nu o coloana pe rulare). Coloanele scrise de fixture-uri, pe tabel:
--   employees: id, name, department, active; pontaj_records: employee_id, date, norma;
--   hr_cereri_concediu: employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii (+ scan_path / semnat_mp_*)
SELECT pg_temp.ok('fixture: nicio coloana NOT NULL fara implicit nescrisa de proba (' || coalesce(x.l, '-') || ')', x.l IS NULL)
  FROM (SELECT string_agg(c.relname || '.' || a.attname, ', ' ORDER BY c.relname, a.attnum) AS l
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         WHERE c.oid IN ('public.employees'::regclass, 'public.pontaj_records'::regclass, 'public.hr_cereri_concediu'::regclass)
           AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef AND a.attidentity = '' AND a.attgenerated = ''
           AND (c.relname, a.attname) NOT IN (('employees', 'id'), ('employees', 'name'), ('employees', 'department'), ('employees', 'active'),
                 ('pontaj_records', 'employee_id'), ('pontaj_records', 'date'), ('pontaj_records', 'norma'),
                 ('hr_cereri_concediu', 'employee_id'), ('hr_cereri_concediu', 'an'), ('hr_cereri_concediu', 'data_start'),
                 ('hr_cereri_concediu', 'data_sfarsit'), ('hr_cereri_concediu', 'nr_zile_lucratoare'), ('hr_cereri_concediu', 'status'),
                 ('hr_cereri_concediu', 'sursa'), ('hr_cereri_concediu', 'observatii'))) x;
INSERT INTO public.employees (id, name, department, active)
VALUES (990601, 'T_LUNI_UNU', 'proba 20270310b', true), (990602, 'T_LUNI_DOI', 'proba 20270310b', true), (990603, 'T_LUNI_TREI', 'proba 20270310b', true),
       (990604, 'T_LUNI_PATRU', 'proba 20270310b', true), (990605, 'T_LUNI_CINCI', 'proba 20270310b', true), (990606, 'T_LUNI_SASE', 'proba 20270310b', true);
-- Sonda ordinii la DELETE (A3 / A8). Pe schelet (PGlite) functia de diurna ESTE sonda; pe clona / productie corpul real nu scrie gazpet.t_diurna,
-- deci proba pune, DOAR in aceasta tranzactie (ROLLBACK-ul o scoate), un trigger-sonda de ACELASI tip (AFTER ROW la DELETE): ordinea dovedita
-- (toate evenimentele AFTER ROW ale instructiunii inaintea celui AFTER STATEMENT al refacerii) e aceeasi pentru orice trigger AFTER ROW.
DO $t$ BEGIN
  IF (SELECT strpos(p.prosrc, 'gazpet.t_diurna') FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_pontaj_warn_diurna_retroactiv()')) IS DISTINCT FROM 0 THEN
    RAISE NOTICE 'sonda ordinii: functia de diurna a scheletului';
    RETURN;
  END IF;
  EXECUTE $s$CREATE FUNCTION public.t_sonda_diurna_20270310b() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  PERFORM set_config('gazpet.t_diurna', coalesce(nullif(current_setting('gazpet.t_diurna', true), ''), '') || '[' || OLD.employee_id || ' ' || OLD.date || ' '
    || coalesce((SELECT string_agg(c.data_start || '..' || c.data_sfarsit, ',' ORDER BY c.data_start, c.id) FROM public.hr_cereri_concediu c
                  WHERE c.employee_id = OLD.employee_id AND c.status NOT IN ('respinsa', 'anulata')), '-') || ']', true);
  RETURN OLD;
END $f$$s$;
  EXECUTE 'CREATE TRIGGER t_sonda_diurna_20270310b AFTER DELETE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.t_sonda_diurna_20270310b()';
  RAISE NOTICE 'sonda ordinii: trigger-sonda AFTER ROW in tranzactia probei (corpul real al diurnei nu e sonda)';
END $t$;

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

-- A2. corectura: 28.03 devine N -> 27.03 (1 zi) + 29-31.03 (vineri + weekend = 1) + 01-02.04 (neschimbata); 27-31.03 anulata
--     r4: motivul e verificat EXPLICIT - 28.03 (joi, zi lucratoare) e pontata acum N, fara CO -> pontaj_alt_cod (nu o ramura implicita)
UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 990601 AND date = '2030-03-28';
SELECT pg_temp.ok('A2 refacere la UPDATE: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-31:1,04-01..04-02:2');
SELECT pg_temp.ok('A2 cererea veche anulata: o zi pontata cu alt cod (pontaj_alt_cod): ' || pg_temp.motive(990601),
  EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = 990601 AND c.data_start = '2030-03-27' AND c.data_sfarsit = '2030-03-31'
            AND c.status = 'anulata' AND c.observatii LIKE '%[auto] Anulată: în pontaj, o zi din cerere are acum alt cod decât CO.%')
  AND pg_temp.motive(990601) = 'creata:perioada,creata:perioada,creata:zi,creata:perioada,anulata:pontaj_alt_cod');

-- A3. stergerea zilei 02.04 din pontaj: perioada 29.03-01.04 ramane DESCHISA (02.04 marti, viitor, nepontat) -> zile de cate o zi
--     + ordinea fata de trigger-ul de diurna (AFTER ROW, tgtype 29): diurna ruleaza INTAI si vede cererile de DINAINTEA refacerii (A2)
SELECT set_config('gazpet.t_diurna', '', true);
DELETE FROM public.pontaj_records WHERE employee_id = 990601 AND date = '2030-04-02';
SELECT pg_temp.ok('A3 refacere la DELETE: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-29:1,04-01..04-01:1');
SELECT pg_temp.ok('A3 diurna a rulat o data, INAINTEA refacerii: ' || current_setting('gazpet.t_diurna', true),
  current_setting('gazpet.t_diurna', true) = '[990601 2030-04-02 2030-03-27..2030-03-27,2030-03-29..2030-03-31,2030-04-01..2030-04-02]');
-- r4: motivele EXPLICITE ale anularilor de la stergere: 01-02.04 -> 02.04 (marti) nu mai are niciun rand de pontaj (co_scos);
--     29-31.03 -> toate zilele lucratoare (29.03) au CO, dar perioada 29.03-01.04 e inca deschisa (perioada_deschisa)
SELECT pg_temp.ok('A3 motive explicite: 01-02.04 co_scos, 29-31.03 perioada_deschisa',
  EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990601 AND j.actiune = 'anulata' AND j.motiv = 'co_scos'
            AND j.data_start = '2030-04-01' AND j.data_sfarsit = '2030-04-02')
  AND EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990601 AND j.actiune = 'anulata' AND j.motiv = 'perioada_deschisa'
            AND j.data_start = '2030-03-29' AND j.data_sfarsit = '2030-03-31')
  AND EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = 990601 AND c.data_start = '2030-04-01' AND c.data_sfarsit = '2030-04-02'
            AND c.status = 'anulata' AND c.observatii LIKE '%[auto] Anulată: CO a fost scos din pontaj într-o zi a cererii.%')
  AND EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = 990601 AND c.data_start = '2030-03-29' AND c.data_sfarsit = '2030-03-31'
            AND c.status = 'anulata' AND c.observatii LIKE '%[auto] Anulată: perioada de CO nu e încă închisă în pontaj%'));
-- ... si la loc: 02.04 CO din nou -> perioada se inchide (03.04 N), zilele se consolideaza pe luni
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990601, '2030-04-02', 'CO');
SELECT pg_temp.ok('A3 consolidare dupa inchidere: ' || pg_temp.active(990601), pg_temp.active(990601) = '03-27..03-27:1,03-29..03-31:1,04-01..04-02:2');
SELECT pg_temp.ok('A3 zilele deschise anulate ca CONSOLIDARE (2)',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990601 AND j.actiune = 'anulata' AND j.motiv = 'consolidare') = 2);

-- A4. cererea SCANATA nu se atinge niciodata; nicio cerere automata peste ea; pontajul N in perioada ei = o singura notificare HR pe acelasi set
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, scan_path, observatii)
VALUES (990602, 2030, '2030-05-06', '2030-05-08', 3, 'depusa', 'import_scanat', 'concedii/990602/scan_t.pdf', 'scan de proba');
CREATE TEMP TABLE t_scan AS SELECT to_jsonb(c) AS r FROM public.hr_cereri_concediu c WHERE c.employee_id = 990602;
-- r3: doar notificarile de semnalare ale angajatului de proba (pe clona, trigger-ele reale pot scrie si alte notificari)
CREATE FUNCTION pg_temp.notif_doi() RETURNS bigint LANGUAGE sql AS $t$
  SELECT count(*) FROM public.notifications n WHERE n.title = '⚠️ Concediu: cerere diferită de pontaj' AND n.message LIKE '%(T_LUNI_DOI, %'
$t$;
CREATE TEMP TABLE t_notif AS SELECT pg_temp.notif_doi() AS n;
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990602, '2030-05-06', 'CO'), (990602, '2030-05-07', 'N');
SELECT pg_temp.ok('A4 nicio cerere automata peste cea scanata: ' || pg_temp.active(990602), pg_temp.active(990602) = '05-06..05-08:3');
SELECT pg_temp.ok('A4 cererea scanata neschimbata',
  (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990602) = (SELECT r FROM t_scan));
SELECT pg_temp.ok('A4 semnalata o data (07.05)',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990602 AND j.actiune = 'semnalata' AND j.zile = ARRAY['2030-05-07'::date]) = 1
  AND pg_temp.notif_doi() = (SELECT n FROM t_notif) + 1);
UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 990602 AND date = '2030-05-07';
SELECT pg_temp.ok('A4 aceeasi semnalare nu se repeta', pg_temp.notif_doi() = (SELECT n FROM t_notif) + 1);
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990602, '2030-05-08', 'N');
SELECT pg_temp.ok('A4 set nou de zile = semnalare noua',
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990602 AND j.actiune = 'semnalata') = 2
  AND pg_temp.notif_doi() = (SELECT n FROM t_notif) + 2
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
SELECT pg_temp.ok('A8 motive explicite 990603: ' || pg_temp.motive(990603),
  pg_temp.motive(990603) LIKE '%,anulata:perioada_deschisa,anulata:co_scos'
  AND EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990603 AND j.motiv = 'perioada_deschisa'
                AND j.data_start = '2030-08-28' AND j.data_sfarsit = '2030-08-31')
  AND EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990603 AND j.motiv = 'co_scos'
                AND j.data_start = '2030-09-01' AND j.data_sfarsit = '2030-09-03'));
SELECT pg_temp.ok('A8 cererea semnata ramane neschimbata',
  (SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990603 AND c.status = 'aprobata_mp') = (SELECT r FROM t_semnata));

-- A9 (r5, L06). Salvarea pontajului pe DOI angajati intr-o singura instructiune, scrisi in ordinea 990605, 990604: trigger-ul de salvare ii
--     ia CRESCATOR (ordinea comuna cu consolidarea zilnica si cu stergerea), deci cererea lui 990604 se creeaza INTAI (jurnalul, in ordinea id).
--     03.06.2030 luni CO, 04.06 N -> cate o cerere de o zi. (Cursa reala cu doua sesiuni: S5 / S6 in 20270310b_concedii_concurenta.sh.)
INSERT INTO public.pontaj_records (employee_id, date, norma)
VALUES (990605, '2030-06-03', 'CO'), (990604, '2030-06-03', 'CO'), (990605, '2030-06-04', 'N'), (990604, '2030-06-04', 'N');
SELECT pg_temp.ok('A9 cate o cerere: ' || pg_temp.active(990604) || ' / ' || pg_temp.active(990605),
  pg_temp.active(990604) = '06-03..06-03:1' AND pg_temp.active(990605) = '06-03..06-03:1');
SELECT pg_temp.ok('A9 angajatii procesati crescator: ' || x.o, x.o = '990604,990605')
  FROM (SELECT string_agg(j.employee_id::text, ',' ORDER BY j.id) AS o FROM public.hr_concediu_auto_jurnal j
         WHERE j.employee_id IN (990604, 990605) AND j.actiune = 'creata') x;
SELECT pg_temp.ok('A9 trigger-ul de salvare are ordinea comuna (inserarea 20270310b, o data)',
  (SELECT (length(p.prosrc) - length(replace(p.prosrc, 'FROM new_rows ORDER BY employee_id /* 20270310b L06:', '')))
            = length('FROM new_rows ORDER BY employee_id /* 20270310b L06:')
     FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')));

-- A10 (r5, review P1 2). Cererea automata si o cerere depusa de om in aceeasi clipa (depunerea nu vede cererile automate:
--     fn_concediu_suprapunere le exclude), apoi MP semneaza cererea automata INAINTEA urmatoarei consolidari: ambele sunt protejate si
--     suprapuse. Consolidarea NU anuleaza nimic si le SEMNALEAZA la HR o singura data (jurnal 'semnalata' / 'suprapunere' pe pereche).
--     11.11.2030 luni, 12.11 marti CO, 13.11 N -> cererea automata 11-12.11 (2 zile).
CREATE FUNCTION pg_temp.notif_sase() RETURNS bigint LANGUAGE sql AS $t$
  SELECT count(*) FROM public.notifications n WHERE n.title = '⚠️ Concediu: cereri suprapuse' AND n.message LIKE '% ale lui T_LUNI_SASE %'
$t$;
CREATE TEMP TABLE t_notif6 AS SELECT pg_temp.notif_sase() AS n;
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990606, '2030-11-11', 'CO'), (990606, '2030-11-12', 'CO'), (990606, '2030-11-13', 'N');
SELECT pg_temp.ok('A10 cererea automata: ' || pg_temp.active(990606), pg_temp.active(990606) = '11-11..11-12:2');
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
VALUES (990606, 2030, '2030-11-11', '2030-11-12', 2, 'depusa', 'erp', 'depusa de angajat in aceeasi clipa (proba)');
UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = '38d7120e-76be-40f5-9159-47f89b907bcc', semnat_mp_la = now()
 WHERE employee_id = 990606 AND sursa = 'reconciliere' AND status = 'depusa';
CREATE TEMP TABLE t_pereche AS SELECT min(c.id) AS id_a, max(c.id) AS id_b, md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) AS h
  FROM public.hr_cereri_concediu c WHERE c.employee_id = 990606;
SELECT pg_temp.ok('A10 consolidarea: nimic creat', public.fn_concediu_consolidare(990606, NULL) = 0);
SELECT pg_temp.ok('A10 nicio cerere anulata / schimbata (ambele protejate): ' || pg_temp.active(990606),
  pg_temp.active(990606) = '11-11..11-12:2,11-11..11-12:2'
  AND (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c WHERE c.employee_id = 990606) = (SELECT h FROM t_pereche));
SELECT pg_temp.ok('A10 semnalata o data, pe pereche, cu zilele comune: ' || pg_temp.motive(990606),
  (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990606 AND j.actiune = 'semnalata') = 1
  AND EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal j, t_pereche p WHERE j.employee_id = 990606 AND j.actiune = 'semnalata'
                AND j.motiv = 'suprapunere' AND j.cerere_id = p.id_b AND j.cerere_pereche = p.id_a
                AND j.zile = ARRAY['2030-11-11'::date, '2030-11-12'::date])
  AND pg_temp.notif_sase() = (SELECT n FROM t_notif6) + 1);
SELECT pg_temp.ok('A10 a doua consolidare: nicio semnalare / notificare noua',
  public.fn_concediu_consolidare(990606, NULL) = 0
  AND (SELECT count(*) FROM public.hr_concediu_auto_jurnal j WHERE j.employee_id = 990606 AND j.actiune = 'semnalata') = 1
  AND pg_temp.notif_sase() = (SELECT n FROM t_notif6) + 1);

-- A11 (r6, review jak r3 P1). UPSERT MIXT intr-o singura instructiune, ca importul pontajului (src/App.jsx: upsert pe employee_id,date):
--     990608 are deja 03.06 (N) -> randul e ACTUALIZAT; 990607 nu are 03.06 -> randul e INSERAT. PostgreSQL ruleaza trigger-ul AFTER UPDATE
--     (randurile actualizate) INAINTEA celui AFTER INSERT, deci instructiunea il ia pe 990608 INAINTEA lui 990607 (ordinea jurnalului) -
--     de aceea ordinea crescatoare nu ajunge, iar consolidarea ia lock-ul GLOBAL inaintea oricarui lock de angajat: tranzactia il tine,
--     impreuna cu lock-urile ambilor angajati (pg_locks). 04.06 N inchide perioada -> cate o cerere 03.06. (Cursa reala cu doua sesiuni:
--     S7 / S7m in 20270310b_concedii_concurenta.sh.)
INSERT INTO public.employees (id, name, department, active)
VALUES (990607, 'T_LUNI_SAPTE', 'proba 20270310b', true), (990608, 'T_LUNI_OPT', 'proba 20270310b', true);
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990608, '2030-06-03', 'N'), (990607, '2030-06-04', 'N'), (990608, '2030-06-04', 'N');
CREATE TEMP TABLE t_upsert AS SELECT id FROM public.pontaj_records WHERE employee_id = 990608 AND date = '2030-06-03';
INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990607, '2030-06-03', 'CO'), (990608, '2030-06-03', 'CO')
  ON CONFLICT (employee_id, date) DO UPDATE SET norma = EXCLUDED.norma;
SELECT pg_temp.ok('A11 randurile: 990608 actualizat (acelasi id), 990607 inserat',
  (SELECT string_agg(p.employee_id || ':' || p.norma || ':' || (p.id = (SELECT id FROM t_upsert))::text, ',' ORDER BY p.employee_id)
     FROM public.pontaj_records p WHERE p.employee_id IN (990607, 990608) AND p.date = '2030-06-03') = '990607:CO:false,990608:CO:true');
SELECT pg_temp.ok('A11 cate o cerere: ' || pg_temp.active(990607) || ' / ' || pg_temp.active(990608),
  pg_temp.active(990607) = '06-03..06-03:1' AND pg_temp.active(990608) = '06-03..06-03:1');
SELECT pg_temp.ok('A11 o instructiune, UPDATE inaintea INSERT: angajatul actualizat (mare) procesat inaintea celui inserat (mic): ' || x.o,
  x.o = '990608,990607')
  FROM (SELECT string_agg(j.employee_id::text, ',' ORDER BY j.id) AS o FROM public.hr_concediu_auto_jurnal j
         WHERE j.employee_id IN (990607, 990608) AND j.actiune = 'creata') x;
SELECT pg_temp.ok('A11 tranzactia tine lock-ul GLOBAL al consolidarii si lock-urile ambilor angajati',
  (SELECT count(*) FROM pg_locks l
     JOIN (SELECT hashtextextended(s, 0) AS k FROM unnest(ARRAY['concediu.consolidare', 'concediu.consolidare:990607', 'concediu.consolidare:990608']) AS s) c
       ON l.classid::bigint = ((c.k >> 32) & 4294967295) AND l.objid::bigint = (c.k & 4294967295)
    WHERE l.locktype = 'advisory' AND l.objsubid = 1 AND l.pid = pg_backend_pid() AND l.granted AND l.mode = 'ExclusiveLock') = 3);
SELECT pg_temp.ok('A11 consolidarea ia lock-ul global O DATA, imediat inaintea lock-ului de angajat',
  (SELECT (length(p.prosrc) - length(replace(p.prosrc, 'hashtextextended(''concediu.consolidare'', 0)', '')))
            = length('hashtextextended(''concediu.consolidare'', 0)')
          AND strpos(p.prosrc, 'PERFORM pg_advisory_xact_lock(hashtextextended(''concediu.consolidare'', 0));' || chr(10)
                     || '    -- L01: lock-ul angajatului inaintea citirilor') > 0
     FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_concediu_consolidare(integer,date)')));

ROLLBACK;
