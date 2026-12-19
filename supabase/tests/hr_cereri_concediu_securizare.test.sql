-- Teste SQL pentru 20270304a (securizarea hr_cereri_concediu). Ruleaza ca postgres, DUPA schelet (20270304a_hr_cereri_concediu_schelet.sql)
-- + migrare, pe o baza noua. Rulat de: scripts/test_hr_cereri_concediu_securizare.sh (PG17, psql -v ON_ERROR_STOP=1) si
-- scripts/pglite/test_hr_cereri_concediu_securizare_local.mjs (PGlite 0.4 = PG 17.5). Fara comenzi psql (\set etc.): acelasi text pe ambele.
-- Orice abatere = EXCEPTION 'TEST ...' (oprire); fiecare verificare reusita = NOTICE 'OK   ...'; ultima linie: 'TESTE SQL: TOATE OK'.
-- Asteptarile vin din regula ceruta (brief + plan), nu din codul testat (L25): HR = owner SAU modulul 'hr' editor / admin.
-- Conturi: a1 owner, a2 HR editor, a3 HR admin, a4 HR viewer, a5 hr.training viewer, a6 hr.personal admin, a7 admin pe alt modul,
--          a8 fara profil, a9 aprobator fara modul HR. Cereri: 1 depusa, 2 aprobata_mp, 3 aprobata, 4 respinsa, 5 depusa (aprobator a9), 6 anulata.
RESET ROLE;
SET client_min_messages = notice;
SELECT teste.tine('md5_neatinse', (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c WHERE c.id IN (3, 4, 6)));

-- ═══ C. catalogul ═══
SELECT teste.e('C1 politici: doar hr_cereri_sel_hr (SELECT, authenticated, predicatul HR)',
  (SELECT string_agg(p.polname || ':' || p.polcmd::text, ',') FROM pg_policy p WHERE p.polrelid = 'public.hr_cereri_concediu'::regclass) = 'hr_cereri_sel_hr:r'
  AND (SELECT pg_get_expr(p.polqual, p.polrelid) FROM pg_policy p WHERE p.polname = 'hr_cereri_sel_hr') ~ 'fn_concediu_este_hr');
SELECT teste.e('C2 authenticated: doar SELECT pe cereri (fiecare drept verificat separat)',
  has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'DELETE') AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'TRUNCATE')
  AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'REFERENCES') AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'TRIGGER')
  AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'MAINTAIN'));
SELECT teste.e('C3 anon: nimic pe cereri si pe jurnal', NOT EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) d(p),
  unnest(ARRAY['public.hr_cereri_concediu','public.hr_cereri_concediu_jurnal']) t(n) WHERE has_table_privilege('anon', t.n, d.p)));
SELECT teste.e('C4 service_role pastreaza tot pe cereri (edge concediu-mobil)', has_table_privilege('service_role', 'public.hr_cereri_concediu', 'SELECT')
  AND has_table_privilege('service_role', 'public.hr_cereri_concediu', 'INSERT') AND has_table_privilege('service_role', 'public.hr_cereri_concediu', 'UPDATE')
  AND has_table_privilege('service_role', 'public.hr_cereri_concediu', 'DELETE'));
SELECT teste.e('C5 RLS activ, FARA FORCE (cron-ul DEFINER scrie ca proprietar)', (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid = 'public.hr_cereri_concediu'::regclass));
SELECT teste.e('C6 RPC-uri: EXECUTE doar authenticated (nu anon, nu service_role, nu PUBLIC)', NOT EXISTS (
  SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (left(p.proname, 15) = 'fn_concediu_hr_' OR p.proname = 'fn_concediu_este_hr')
    AND p.proname <> 'fn_concediu_hr_valideaza_perioada'
    AND (NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')))
  AND (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 15) = 'fn_concediu_hr_' AND p.prosecdef) = 7);
SELECT teste.e('C7 functiile interne: fara EXECUTE pentru clienti', NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_valideaza_perioada(date,date,integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_concediu_jurnal_doar_adaugare()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fn_concediu_hr_valideaza_perioada(date,date,integer)', 'EXECUTE'));
SELECT teste.e('C8 jurnal: authenticated doar SELECT, service_role nimic de scriere', has_table_privilege('authenticated', 'public.hr_cereri_concediu_jurnal', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.hr_cereri_concediu_jurnal', 'INSERT') AND NOT has_table_privilege('service_role', 'public.hr_cereri_concediu_jurnal', 'INSERT')
  AND NOT has_table_privilege('service_role', 'public.hr_cereri_concediu_jurnal', 'UPDATE') AND NOT has_table_privilege('service_role', 'public.hr_cereri_concediu_jurnal', 'DELETE'));
SELECT teste.e('C9 trigger-ul de atingere neschimbat', (SELECT string_agg(t.tgname, ',') FROM pg_trigger t WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT t.tgisinternal) = 'trg_hr_cereri_touch');

-- ═══ N. conturile care NU sunt HR: citire 0, scriere directa refuzata, RPC-uri 42501 ═══
DO $n$
DECLARE
  v_uid uuid;
  v_n bigint;
  v_cont text;
BEGIN
  FOREACH v_cont IN ARRAY ARRAY['a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'nul'] LOOP
    v_uid := CASE v_cont WHEN 'nul' THEN NULL ELSE ('00000000-0000-4000-8000-0000000000' || v_cont)::uuid END;
    PERFORM teste.ca(v_uid);
    SELECT count(*) INTO v_n FROM public.hr_cereri_concediu;
    IF v_n <> 0 THEN RAISE EXCEPTION 'TEST N1 % : vede % cereri', v_cont, v_n; END IF;
    SELECT count(*) INTO v_n FROM public.hr_cereri_concediu_jurnal;
    IF v_n <> 0 THEN RAISE EXCEPTION 'TEST N1 % : vede % randuri de jurnal', v_cont, v_n; END IF;
    PERFORM teste.eroare('N2 ' || v_cont || ' INSERT direct', $s$INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa) VALUES (201, 2026, '2026-12-14', '2026-12-14', 1, 'aprobata', 'erp')$s$, '42501');
    PERFORM teste.eroare('N3 ' || v_cont || ' UPDATE direct', $s$UPDATE public.hr_cereri_concediu SET status = 'aprobata' WHERE id = 1$s$, '42501');
    PERFORM teste.eroare('N4 ' || v_cont || ' DELETE direct', $s$DELETE FROM public.hr_cereri_concediu WHERE id = 1$s$, '42501');
    PERFORM teste.eroare('N5 ' || v_cont || ' INSERT in jurnal', $s$INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_noi) VALUES (1, 'creeaza', gen_random_uuid(), '{}')$s$, '42501');
    PERFORM teste.eroare('N6 ' || v_cont || ' creeaza', $s$SELECT public.fn_concediu_hr_creeaza(201, '2026-12-14', '2026-12-14', 1, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N7 ' || v_cont || ' semneaza mp', $s$SELECT public.fn_concediu_hr_semneaza(1, 'mp')$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N8 ' || v_cont || ' respinge', $s$SELECT public.fn_concediu_hr_respinge(1, 'x')$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N9 ' || v_cont || ' actualizeaza_perioada', $s$SELECT public.fn_concediu_hr_actualizeaza_perioada(1, '2026-07-06', '2026-07-07', 2)$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N10 ' || v_cont || ' seteaza_fisier', $s$SELECT public.fn_concediu_hr_seteaza_fisier(1, 'pdf_path', 'concedii/201/2026_cerere_1.pdf')$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N11 ' || v_cont || ' sterge', $s$SELECT public.fn_concediu_hr_sterge(1)$s$, '42501', 'CONCEDII_FARA_DREPT');
    PERFORM teste.eroare('N11b ' || v_cont || ' sterge_import_esuat', $s$SELECT public.fn_concediu_hr_sterge_import_esuat(1)$s$, '42501', 'CONCEDII_FARA_DREPT');
    IF public.fn_concediu_este_hr() IS NOT FALSE THEN RAISE EXCEPTION 'TEST N12 % : fn_concediu_este_hr() nu e false', v_cont; END IF;
    RESET ROLE;
  END LOOP;
  RAISE NOTICE 'OK   N1-N12 non-HR (hr viewer, hr.training, hr.personal admin, alt modul, fara profil, aprobator non-HR, fara identitate)';
END $n$;
RESET ROLE;
SELECT teste.e('N13 nimic scris de non-HR: cererea 1 neschimbata, jurnal gol',
  (SELECT status FROM public.hr_cereri_concediu WHERE id = 1) = 'depusa' AND NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu_jurnal));
-- decizia (2): aprobatorul non-HR al cererii 5 nu mai semneaza pasul MP
SELECT teste.ca('00000000-0000-4000-8000-0000000000a9');
SELECT teste.eroare('N14 aprobatorul non-HR nu semneaza cererea lui', $s$SELECT public.fn_concediu_hr_semneaza(5, 'mp')$s$, '42501');
RESET ROLE;
-- sondarea altui cont: predicatul raspunde doar pentru apelant (L08)
SELECT teste.ca('00000000-0000-4000-8000-0000000000a7');
SELECT teste.e('N15 un non-HR nu poate afla daca alt cont e HR', public.fn_concediu_este_hr('00000000-0000-4000-8000-0000000000a2') = false
  AND public.fn_concediu_este_hr('00000000-0000-4000-8000-0000000000a1') = false);
RESET ROLE;
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.e('N16 HR intreband despre alt cont = false (doar despre sine = true)', public.fn_concediu_este_hr('00000000-0000-4000-8000-0000000000a1') = false
  AND public.fn_concediu_este_hr('00000000-0000-4000-8000-0000000000a2') = true AND public.fn_concediu_este_hr() = true);
RESET ROLE;

-- ═══ A. anon si service_role ═══
SELECT teste.ca(NULL, 'anon');
SELECT teste.eroare('A1 anon citeste cererile', $s$SELECT count(*) FROM public.hr_cereri_concediu$s$, '42501');
SELECT teste.eroare('A2 anon citeste jurnalul', $s$SELECT count(*) FROM public.hr_cereri_concediu_jurnal$s$, '42501');
SELECT teste.eroare('A3 anon cheama creeaza', $s$SELECT public.fn_concediu_hr_creeaza(201, '2026-12-14', '2026-12-14', 1, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, '42501');
SELECT teste.eroare('A4 anon cheama predicatul', $s$SELECT public.fn_concediu_este_hr()$s$, '42501');
RESET ROLE;
SELECT teste.ca(NULL, 'service_role');
SELECT teste.e('A5 service_role citeste toate cererile (edge concediu-mobil)', (SELECT count(*) FROM public.hr_cereri_concediu) = 6);
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa)
VALUES (203, 2026, '2026-12-21', '2026-12-22', 2, '00000000-0000-4000-8000-0000000000a2', 'depusa', 'mobil');
SELECT teste.e('A6 service_role insereaza o cerere mobil', (SELECT count(*) FROM public.hr_cereri_concediu WHERE sursa = 'mobil' AND data_start = '2026-12-21') = 1);
SELECT teste.eroare('A7 service_role nu cheama RPC-urile', $s$SELECT public.fn_concediu_hr_semneaza(1, 'mp')$s$, '42501');
RESET ROLE;
SELECT teste.tine('id_mobil', (SELECT id::text FROM public.hr_cereri_concediu WHERE sursa = 'mobil' AND data_start = '2026-12-21'));

-- ═══ H. HR editor / HR admin / owner ═══
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.e('H1 HR editor citeste toate cererile', (SELECT count(*) FROM public.hr_cereri_concediu) = 7);
-- creare din formular (an = anul inceputului, NU anul curent)
SELECT teste.tine('id_erp', public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-08', 5, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)::text);
SELECT teste.e('H2 creeaza erp: depusa, an 2027, aprobator, sursa', (SELECT status = 'depusa' AND an = 2027 AND sursa = 'erp' AND nr_zile_lucratoare = 5
  AND aprobator_id = '00000000-0000-4000-8000-0000000000a2' AND semnat_mp_de IS NULL AND observatii IS NULL
  FROM public.hr_cereri_concediu WHERE id = teste.ia('id_erp')::bigint));
SELECT teste.eroare('H3a sursa mobil refuzata', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-04', 1, 'mobil', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'SURSA_INVALIDA');
SELECT teste.eroare('H3b sursa reconciliere refuzata', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-04', 1, 'reconciliere', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'SURSA_INVALIDA');
SELECT teste.eroare('H3c angajat inexistent', $s$SELECT public.fn_concediu_hr_creeaza(999, '2027-01-04', '2027-01-04', 1, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'ANGAJAT_INEXISTENT');
SELECT teste.eroare('H3d sfarsit inainte de inceput', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-08', '2027-01-04', 1, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'PERIOADA_INVALIDA');
SELECT teste.eroare('H3e zero zile', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-08', 0, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'NR_ZILE_INVALID');
SELECT teste.eroare('H3f mai multe zile decat perioada', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-05', 3, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'NR_ZILE_INVALID');
SELECT teste.eroare('H3g aprobator inexistent', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-04', 1, 'erp', '00000000-0000-4000-8000-0000000000ff', NULL)$s$, 'PT400', 'APROBATOR_INVALID');
SELECT teste.eroare('H3h aprobator lipsa', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2027-01-04', 1, 'erp', NULL, NULL)$s$, 'PT400', 'APROBATOR_INVALID');
SELECT teste.eroare('H3i perioada lipsa', $s$SELECT public.fn_concediu_hr_creeaza(201, NULL, '2027-01-04', 1, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'PERIOADA_INVALIDA');
SELECT teste.eroare('H3j perioada peste un an', $s$SELECT public.fn_concediu_hr_creeaza(201, '2027-01-04', '2028-02-04', 5, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)$s$, 'PT400', 'PERIOADA_INVALIDA');
SELECT teste.eroare('H3k observatii prea lungi', 'SELECT public.fn_concediu_hr_creeaza(201, ''2027-01-04'', ''2027-01-04'', 1, ''erp'', ''00000000-0000-4000-8000-0000000000a2'', repeat(''x'', 2001))', 'PT400', 'OBSERVATII_PREA_LUNGI');
-- semnare MP (din depusa), identitatea = apelantul
SELECT teste.tine('semn_mp', public.fn_concediu_hr_semneaza(teste.ia('id_erp')::bigint, 'mp')::text);
SELECT teste.e('H4 semneaza mp: aprobata_mp, semnat_mp_de = apelantul, randul intors', (teste.ia('semn_mp')::jsonb ->> 'status') = 'aprobata_mp'
  AND (teste.ia('semn_mp')::jsonb ->> 'semnat_mp_de') = '00000000-0000-4000-8000-0000000000a2' AND (teste.ia('semn_mp')::jsonb ->> 'id') = teste.ia('id_erp')
  AND (teste.ia('semn_mp')::jsonb ->> 'semnat_mp_la') IS NOT NULL AND (teste.ia('semn_mp')::jsonb ->> 'employee_id') = '201');
SELECT teste.eroare('H5a a doua semnatura mp = conflict de stare', 'SELECT public.fn_concediu_hr_semneaza(' || teste.ia('id_erp') || ', ''mp'')', 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H5b semnatura hr pe o cerere depusa = conflict', $s$SELECT public.fn_concediu_hr_semneaza(1, 'hr')$s$, 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H5c semnatura pe o cerere aprobata = conflict', $s$SELECT public.fn_concediu_hr_semneaza(3, 'hr')$s$, 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H5d rol invalid', $s$SELECT public.fn_concediu_hr_semneaza(1, 'manager')$s$, 'PT400', 'ROL_INVALID');
SELECT teste.eroare('H5e cerere inexistenta', $s$SELECT public.fn_concediu_hr_semneaza(987654, 'mp')$s$, 'PT404', 'CERERE_INEXISTENTA');
SELECT teste.eroare('H5f id lipsa', $s$SELECT public.fn_concediu_hr_semneaza(NULL, 'mp')$s$, 'PT404', 'CERERE_INEXISTENTA');
RESET ROLE;
-- semnare HR de HR admin
SELECT teste.ca('00000000-0000-4000-8000-0000000000a3');
SELECT teste.tine('semn_hr', public.fn_concediu_hr_semneaza(teste.ia('id_erp')::bigint, 'hr')::text);
SELECT teste.e('H6 HR admin semneaza hr: aprobata, semnat_hr_de = apelantul, semnatura MP pastrata', (teste.ia('semn_hr')::jsonb ->> 'status') = 'aprobata'
  AND (teste.ia('semn_hr')::jsonb ->> 'semnat_hr_de') = '00000000-0000-4000-8000-0000000000a3'
  AND (teste.ia('semn_hr')::jsonb ->> 'semnat_mp_de') = '00000000-0000-4000-8000-0000000000a2');
SELECT teste.eroare('H7a perioada pe o cerere aprobata = conflict', 'SELECT public.fn_concediu_hr_actualizeaza_perioada(' || teste.ia('id_erp') || ', ''2027-01-04'', ''2027-01-05'', 2)', 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H7b respingerea unei cereri aprobate = conflict', 'SELECT public.fn_concediu_hr_respinge(' || teste.ia('id_erp') || ', ''x'')', 'PT409', 'CONFLICT_STARE');
-- perioada pe o cerere aprobata_mp (2): an = anul noului inceput
SELECT teste.tine('per', public.fn_concediu_hr_actualizeaza_perioada(2, '2027-01-11', '2027-01-13', 3)::text);
SELECT teste.e('H8 perioada pe aprobata_mp: date + an noi, starea pastrata', (SELECT data_start = '2027-01-11' AND data_sfarsit = '2027-01-13' AND nr_zile_lucratoare = 3
  AND an = 2027 AND status = 'aprobata_mp' FROM public.hr_cereri_concediu WHERE id = 2) AND (teste.ia('per')::jsonb ->> 'an') = '2027');
SELECT teste.eroare('H9a perioada invalida la editare', $s$SELECT public.fn_concediu_hr_actualizeaza_perioada(2, '2027-01-13', '2027-01-11', 1)$s$, 'PT400', 'PERIOADA_INVALIDA');
SELECT teste.eroare('H9b zile peste perioada la editare', $s$SELECT public.fn_concediu_hr_actualizeaza_perioada(2, '2027-01-11', '2027-01-11', 2)$s$, 'PT400', 'NR_ZILE_INVALID');
SELECT teste.eroare('H9c perioada pe cerere respinsa = conflict', $s$SELECT public.fn_concediu_hr_actualizeaza_perioada(4, '2026-09-07', '2026-09-07', 1)$s$, 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H9d perioada pe cerere anulata = conflict', $s$SELECT public.fn_concediu_hr_actualizeaza_perioada(6, '2026-11-02', '2026-11-02', 1)$s$, 'PT409', 'CONFLICT_STARE');
RESET ROLE;
-- owner: respingere (motivul gol = NULL), alta respingere cu motiv, refuzuri
SELECT teste.ca('00000000-0000-4000-8000-0000000000a1');
SELECT teste.e('H10 owner citeste tot', (SELECT count(*) FROM public.hr_cereri_concediu) = 8);
SELECT teste.tine('resp', public.fn_concediu_hr_respinge(1, '   ')::text);
SELECT teste.e('H11 respinge depusa, motiv gol = NULL', (teste.ia('resp')::jsonb ->> 'status') = 'respinsa' AND (teste.ia('resp')::jsonb -> 'motiv_respingere') = 'null'::jsonb);
SELECT teste.tine('resp2', public.fn_concediu_hr_respinge(2, ' Suprapunere cu alt concediu ')::text);
SELECT teste.e('H12 respinge aprobata_mp, motivul taiat la margini', (teste.ia('resp2')::jsonb ->> 'status') = 'respinsa'
  AND (teste.ia('resp2')::jsonb ->> 'motiv_respingere') = 'Suprapunere cu alt concediu');
SELECT teste.eroare('H13a respingerea unei cereri respinse = conflict', $s$SELECT public.fn_concediu_hr_respinge(4, 'x')$s$, 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H13b respingerea unei cereri anulate = conflict', $s$SELECT public.fn_concediu_hr_respinge(6, 'x')$s$, 'PT409', 'CONFLICT_STARE');
SELECT teste.eroare('H13c motiv prea lung', 'SELECT public.fn_concediu_hr_respinge(5, repeat(''m'', 1001))', 'PT400', 'MOTIV_PREA_LUNG');
-- owner semneaza MP pe cererea 5 (aprobator non-HR): HR / owner pot
SELECT teste.e('H14 owner semneaza mp pe cererea aprobatorului non-HR', (public.fn_concediu_hr_semneaza(5, 'mp') ->> 'semnat_mp_de') = '00000000-0000-4000-8000-0000000000a1');
RESET ROLE;
-- fisiere: PDF generat si scan
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.e('H15 seteaza pdf_path valid', (public.fn_concediu_hr_seteaza_fisier(teste.ia('id_erp')::bigint, 'pdf_path', 'concedii/201/2027_cerere_' || teste.ia('id_erp') || '.pdf') ->> 'pdf_path')
  = 'concedii/201/2027_cerere_' || teste.ia('id_erp') || '.pdf');
SELECT teste.eroare('H16a calea altui angajat', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', ''concedii/202/2027_cerere_' || teste.ia('id_erp') || '.pdf'')', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16b calea altei cereri', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', ''concedii/201/2026_cerere_1.pdf'')', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16c urcare in director (..)', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', ''concedii/201/../202/2027_cerere_' || teste.ia('id_erp') || '.pdf'')', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16d alt bucket / prefix', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', ''hr-semnaturi/201/2027_cerere_' || teste.ia('id_erp') || '.pdf'')', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16e cale lipsa', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', NULL)', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16f camp invalid', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''status'', ''concedii/201/x.pdf'')', 'PT400', 'CAMP_INVALID');
SELECT teste.eroare('H16g scan pe o cerere care nu e importata scanat', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''scan_path'', ''concedii/201/scan_' || teste.ia('id_erp') || '.pdf'')', 'PT400', 'CALE_INVALIDA');
SELECT teste.eroare('H16h sufix dupa .pdf', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_erp') || ', ''pdf_path'', ''concedii/201/2027_cerere_' || teste.ia('id_erp') || '.pdfx'')', 'PT400', 'CALE_INVALIDA');
-- import scanat: creare -> (urcare) -> scan_path; reincercarea pe aceeasi cale e acceptata
SELECT teste.tine('id_scan', public.fn_concediu_hr_creeaza(202, '2026-12-28', '2026-12-30', 3, 'import_scanat', '00000000-0000-4000-8000-0000000000a2', '  Cerere depusa pe hartie (scanata), completata manual de HR.  ')::text);
SELECT teste.e('H17 creeaza import_scanat: observatii taiate, fara scan inca', (SELECT sursa = 'import_scanat' AND scan_path IS NULL AND an = 2026
  AND observatii = 'Cerere depusa pe hartie (scanata), completata manual de HR.' FROM public.hr_cereri_concediu WHERE id = teste.ia('id_scan')::bigint));
SELECT teste.e('H18a seteaza scan_path', (public.fn_concediu_hr_seteaza_fisier(teste.ia('id_scan')::bigint, 'scan_path', 'concedii/202/scan_' || teste.ia('id_scan') || '.pdf') ->> 'scan_path')
  = 'concedii/202/scan_' || teste.ia('id_scan') || '.pdf');
SELECT teste.e('H18b reincercarea pe aceeasi cale e acceptata', (public.fn_concediu_hr_seteaza_fisier(teste.ia('id_scan')::bigint, 'scan_path', 'concedii/202/scan_' || teste.ia('id_scan') || '.pdf') ->> 'scan_path')
  = 'concedii/202/scan_' || teste.ia('id_scan') || '.pdf');
SELECT teste.eroare('H19 scan cu alt nume', 'SELECT public.fn_concediu_hr_seteaza_fisier(' || teste.ia('id_scan') || ', ''scan_path'', ''concedii/202/scan_' || teste.ia('id_scan') || '_b.pdf'')', 'PT400', 'CALE_INVALIDA');
-- stergere: randul dispare, jurnalul il pastreaza; a doua oara = inexistenta
SELECT teste.tine('sters', public.fn_concediu_hr_sterge(teste.ia('id_scan')::bigint)::text);
SELECT teste.e('H20 sterge: intoarce randul (cu caile fisierelor), randul nu mai exista', (teste.ia('sters')::jsonb ->> 'scan_path') = 'concedii/202/scan_' || teste.ia('id_scan') || '.pdf'
  AND NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu WHERE id = teste.ia('id_scan')::bigint));
SELECT teste.eroare('H21 a doua stergere = inexistenta', 'SELECT public.fn_concediu_hr_sterge(' || teste.ia('id_scan') || ')', 'PT404', 'CERERE_INEXISTENTA');
-- compensarea importului scanat (refuz clar la urcare): sterge DOAR cererea proprie, neatinsa de altcineva (r1 Jakarinos P1)
SELECT teste.tine('id_imp1', public.fn_concediu_hr_creeaza(203, '2027-02-08', '2027-02-09', 2, 'import_scanat', '00000000-0000-4000-8000-0000000000a2', NULL)::text);
SELECT teste.eroare('H21b compensarea pe o cerere erp = refuz', 'SELECT public.fn_concediu_hr_sterge_import_esuat(' || teste.ia('id_erp') || ')', 'PT409', 'IMPORT_MODIFICAT');
SELECT teste.eroare('H21c compensarea pe o cerere inexistenta', $s$SELECT public.fn_concediu_hr_sterge_import_esuat(987654)$s$, 'PT404', 'CERERE_INEXISTENTA');
RESET ROLE;
SELECT teste.ca('00000000-0000-4000-8000-0000000000a3');
SELECT teste.eroare('H21d compensarea cererii create de alt cont = refuz', 'SELECT public.fn_concediu_hr_sterge_import_esuat(' || teste.ia('id_imp1') || ')', 'PT409', 'IMPORT_MODIFICAT');
SELECT teste.e('H21e intre timp alt HR semneaza importul', (public.fn_concediu_hr_semneaza(teste.ia('id_imp1')::bigint, 'mp') ->> 'status') = 'aprobata_mp');
RESET ROLE;
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.eroare('H21f compensarea dupa semnatura altuia = refuz', 'SELECT public.fn_concediu_hr_sterge_import_esuat(' || teste.ia('id_imp1') || ')', 'PT409', 'IMPORT_MODIFICAT');
SELECT teste.e('H21g cererea semnata a ramas', EXISTS (SELECT 1 FROM public.hr_cereri_concediu WHERE id = teste.ia('id_imp1')::bigint AND status = 'aprobata_mp'));
SELECT teste.tine('id_imp2', public.fn_concediu_hr_creeaza(203, '2027-02-15', '2027-02-16', 2, 'import_scanat', '00000000-0000-4000-8000-0000000000a2', NULL)::text);
SELECT teste.e('H21h compensarea propriei cereri neatinse: stearsa', (public.fn_concediu_hr_sterge_import_esuat(teste.ia('id_imp2')::bigint) ->> 'id') = teste.ia('id_imp2'));
SELECT teste.e('H21i cererea compensata nu mai exista', NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu WHERE id = teste.ia('id_imp2')::bigint));
-- o scriere fara jurnal (edge-ul / cron-ul, service_role) intre creare si compensare: randul difera de cel creat -> refuz
SELECT teste.tine('id_imp3', public.fn_concediu_hr_creeaza(203, '2027-02-22', '2027-02-23', 2, 'import_scanat', '00000000-0000-4000-8000-0000000000a2', NULL)::text);
RESET ROLE;
SELECT teste.ca(NULL, 'service_role');
UPDATE public.hr_cereri_concediu SET observatii = 'modificat in afara RPC-urilor' WHERE id = teste.ia('id_imp3')::bigint;
RESET ROLE;
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.eroare('H21j compensarea dupa o scriere fara jurnal = refuz', 'SELECT public.fn_concediu_hr_sterge_import_esuat(' || teste.ia('id_imp3') || ')', 'PT409', 'IMPORT_MODIFICAT');
-- HR nu scrie direct (doar prin RPC-uri) si nu atinge jurnalul
SELECT teste.eroare('H22a HR: UPDATE direct refuzat', $s$UPDATE public.hr_cereri_concediu SET status = 'aprobata' WHERE id = 5$s$, '42501');
SELECT teste.eroare('H22b HR: DELETE direct refuzat', $s$DELETE FROM public.hr_cereri_concediu WHERE id = 5$s$, '42501');
SELECT teste.eroare('H22c HR: INSERT direct refuzat', $s$INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare) VALUES (201, 2026, '2026-12-14', '2026-12-14', 1)$s$, '42501');
SELECT teste.eroare('H22d HR: UPDATE pe jurnal refuzat', $s$UPDATE public.hr_cereri_concediu_jurnal SET actiune = 'sterge'$s$, '42501');
SELECT teste.eroare('H22e HR: DELETE pe jurnal refuzat', $s$DELETE FROM public.hr_cereri_concediu_jurnal$s$, '42501');
SELECT teste.e('H23 HR citeste jurnalul', (SELECT count(*) FROM public.hr_cereri_concediu_jurnal) > 0);
RESET ROLE;

-- ═══ J. jurnalul: exact operatiile reusite, cu apelantul real; append-only si pentru proprietar ═══
SELECT teste.e('J1 jurnalul = exact operatiile reusite (asteptat independent)',
  (SELECT string_agg(actiune || '@' || CASE facut_de WHEN '00000000-0000-4000-8000-0000000000a1' THEN 'owner' WHEN '00000000-0000-4000-8000-0000000000a2' THEN 'hred'
                                                     WHEN '00000000-0000-4000-8000-0000000000a3' THEN 'hrad' ELSE facut_de::text END, ',' ORDER BY id) FROM public.hr_cereri_concediu_jurnal)
  = 'creeaza@hred,semneaza_mp@hred,semneaza_hr@hrad,actualizeaza_perioada@hrad,respinge@owner,respinge@owner,semneaza_mp@owner,seteaza_pdf_path@hred,'
    || 'creeaza@hred,seteaza_scan_path@hred,seteaza_scan_path@hred,sterge@hred,'
    || 'creeaza@hred,semneaza_mp@hrad,creeaza@hred,sterge_import_esuat@hred,creeaza@hred');
SELECT teste.e('J2 date_vechi / date_noi: creare fara vechi, stergere fara nou, restul ambele', NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu_jurnal j
  WHERE (j.actiune = 'creeaza' AND (j.date_vechi IS NOT NULL OR j.date_noi IS NULL))
     OR (j.actiune IN ('sterge', 'sterge_import_esuat') AND (j.date_vechi IS NULL OR j.date_noi IS NOT NULL))
     OR (j.actiune NOT IN ('creeaza', 'sterge', 'sterge_import_esuat') AND (j.date_vechi IS NULL OR j.date_noi IS NULL))));
SELECT teste.e('J3 jurnalul stergerii pastreaza randul sters', (SELECT date_vechi ->> 'sursa' FROM public.hr_cereri_concediu_jurnal WHERE actiune = 'sterge') = 'import_scanat');
SELECT teste.eroare('J4 proprietarul nu modifica jurnalul', $s$UPDATE public.hr_cereri_concediu_jurnal SET actiune = 'sterge'$s$, 'PT409', 'JURNAL_DOAR_ADAUGARE');
SELECT teste.eroare('J5 proprietarul nu sterge din jurnal', $s$DELETE FROM public.hr_cereri_concediu_jurnal$s$, 'PT409', 'JURNAL_DOAR_ADAUGARE');
SELECT teste.eroare('J6 proprietarul nu goleste jurnalul', $s$TRUNCATE public.hr_cereri_concediu_jurnal$s$, 'PT409', 'JURNAL_DOAR_ADAUGARE');
SELECT teste.e('J7 cererile neatinse de teste sunt identice (3, 4, 6)',
  (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c WHERE c.id IN (3, 4, 6)) = teste.ia('md5_neatinse'));
SELECT teste.e('J8 trigger-ul de atingere ruleaza la scrierile prin RPC', (SELECT updated_at > created_at OR updated_at = now() FROM public.hr_cereri_concediu WHERE id = 2));

-- ═══ K. cron-ul (fixture-uri DEFINER ale lui postgres) cu politicile noi ═══
-- ca in pg_cron: fara JWT (identitate goala), rolul proprietarului functiilor
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
SELECT teste.tine('k_inainte', (SELECT count(*)::text FROM public.hr_cereri_concediu WHERE sursa = 'reconciliere'));
SELECT teste.e('K1a consolidare (cron) insereaza 2 cereri sintetice (CO neacoperit; ziua acoperita de cererea aprobata nu)', public.fn_concediu_consolidare(NULL, NULL) = 2);
SELECT teste.e('K1b cererile sintetice sunt in tabel', (SELECT count(*) FROM public.hr_cereri_concediu WHERE sursa = 'reconciliere') = teste.ia('k_inainte')::bigint + 2);
SELECT teste.e('K2a reconciliere (cron) citeste TOATE cererile in asteptare',
  public.fn_concediu_reconciliere() = (SELECT count(*) FROM public.hr_cereri_concediu WHERE status IN ('depusa', 'aprobata_mp')));
SELECT teste.e('K2b reconciliere a scris notificarea (o data, pentru owner)', (SELECT count(*) FROM public.notifications) = 1);
INSERT INTO teste_fix.co_pontat (employee_id, zi) VALUES (203, '2026-12-03');
-- butonul „Genereaza cereri lipsa” din ecran: autogen chemat de HR (DEFINER, neschimbat)
SELECT teste.ca('00000000-0000-4000-8000-0000000000a2');
SELECT teste.e('K3 autogen chemat de HR din ecran merge (DEFINER)', public.fn_concediu_autogen(203) = 1);
RESET ROLE;
SELECT teste.e('K4 cererea autogenerata exista (vazuta de proprietar)', EXISTS (SELECT 1 FROM public.hr_cereri_concediu WHERE employee_id = 203 AND data_start = '2026-12-03' AND sursa = 'reconciliere'));

DO $fin$ BEGIN RAISE NOTICE 'TESTE SQL: TOATE OK'; END $fin$;
