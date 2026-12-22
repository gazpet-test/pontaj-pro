-- Version 20270310200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270310b - HR / Concedii: cererile generate automat din pontaj se taie pe LUNI calendaristice, se refac la corecturile de pontaj si
--   soldul de zile CO se poate citi pe angajat si an (cererea owner-ului 22.12.2026 + intrebarile HR: fara dubluri cu cererile scanate,
--   cererea automata micsorata / anulata cand se scot zile CO din pontaj).
-- DEPENDENTA: se aplica DOAR dupa 20270309b (trg_pontaj_co_autogen invelita) si 20270309c (fn_hr_cereri_stare cu ramura pontajului,
--   poarta fn_portal_porti_lipsa_co). Preflight-ul cere corpul de azi al fn_concediu_consolidare EXACT (textul din dump-ul clonei
--   10.11 / 13.11.2026, constanta c_corp_vechi); orice abatere = refuz, nimic schimbat (proba pe clona o face coordonatoarea).
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * public.fn_concediu_consolidare(integer, date): ACEEASI semnatura, OID, proprietar, DEFINER, search_path, ACL, comentariu; corpul nou:
--     - planul dorit vine dintr-o singura definitie (L19), public.fn_concediu_plan_auto: perioadele de CO consecutive din pontaj; o perioada
--       INCHISA (ziua de dupa ultima zi CO e trecuta / weekend / sarbatoare / pontata cu altceva - regula de azi) = cate O cerere pe fiecare
--       luna calendaristica (28.11-05.12 -> 28.11-30.11 + 01.12-05.12); o perioada inca deschisa = cereri de o zi, ca azi; zilele acoperite de
--       o cerere care NU e automata-nesemnata (semnata, scanata, din portal / ERP / mobil) nu se mai genereaza (fara dubluri);
--     - cererile automate NESEMNATE (public.fn_concediu_auto_modificabila: sursa 'reconciliere', 'depusa', fara nicio semnatura, fara scan)
--       care nu mai sunt exact o bucata din plan se ANULEAZA (status + observatii, ca azi), cu motivul in observatii si in jurnal, calculat
--       EXPLICIT de public.fn_concediu_motiv_anulare (r4: fiecare motiv e o verificare, nu o ramura implicita): dublura / zi pontata acum cu
--       alt cod (pontaj_alt_cod) / CO scos din pontaj (co_scos) / re-taiere pe luni / consolidare / acoperita de alta cerere / perioada inca
--       deschisa (perioada_deschisa) / altfel nepotrivire_plan; bucatile lipsa se creeaza (o cerere 'depusa', ca azi);
--     - cererile care NU sunt automate-nesemnate nu se modifica NICIODATA automat: daca in pontaj o zi lucratoare din ele e pontata cu
--       altceva decat CO, HR primeste O notificare (o singura data pe acelasi set de zile: index unic in jurnal);
--     - drept de anulare (L08, auth.uid()): calea fara JWT (consolidarea zilnica) si HR (fn_concediu_este_hr). Managerul fara HR (calea
--       20270309c) doar CREEAZA bucatile care nu se suprapun cu nicio cerere activa; consolidarea / refacerea o face HR sau consolidarea
--       zilnica (fara ea, un refuz de anulare ar anula tot pasul prin invelisul 20270309b). Stiva de apeluri ceruta de 20270309c ramane:
--       INSERT-ul cererii e scris direct in fn_concediu_consolidare, corpul nu contine ghilimele duble;
--     - fereastra: implicit de la inceputul anului (sau al lunii trecute, in ianuarie), aliniata la LUNA si extinsa pana la inceputul
--       oricarei cereri automate nesemnate care o atinge (o cerere care incepe inainte se recalculeaza intreaga); ziua de azi = Europe/Bucharest;
--     - lock consultativ pe angajat ('concediu.consolidare:<id>') inaintea citirilor: doua salvari de pontaj concurente pe acelasi angajat nu
--       mai pot crea aceeasi cerere de doua ori (L01);
--     - (r4, cursa cu semnarea) imediat dupa lock-ul consultativ, INAINTEA ferestrei si a planului, cererile ACTIVE ale angajatului se
--       blocheaza FOR NO KEY UPDATE (ORDER BY id): o semnare / scanare / anulare in curs (UPDATE pe cerere = lock de rand) e asteptata si
--       planul se calculeaza DUPA ea (cererea semnata e vazuta protejata, nu se mai creeaza o inlocuitoare peste ea); o semnare care incepe
--       dupa asteapta COMMIT-ul consolidarii si isi reverifica starea (CAS-ul clientului pe status = 'depusa'). Semnarea nu ia niciun lock
--       consultativ, deci ordinea ramane fara cicluri. Proba cu doua sesiuni: supabase/tests/20270310b_concedii_concurenta.sh.
--   * public.hr_concediu_auto_jurnal: jurnalul actiunilor automate (creata / anulata / semnalata), append-only pe toate caile (acelasi trigger
--     ca jurnalul cererilor, fn_concediu_jurnal_doar_adaugare), citire doar HR / owner (RLS, fn_concediu_este_hr), fara scrieri din client.
--   * public.trg_pontaj_co_corectura() + trigger-ul trg_pontaj_co_corectura_del (AFTER DELETE ... REFERENCING OLD TABLE, pe instructiune):
--     stergerea unor zile CO din pontaj reface cererile automate ale angajatilor atinsi. Un refuz de drept (42501) = pontajul se sterge,
--     refacerea o face consolidarea zilnica / HR (ca 20270309b); orice alta eroare trece mai departe.
--     Langa trigger-ul de azi tg_pontaj_warn_diurna_retroactiv (AFTER ROW la INSERT / UPDATE / DELETE, tgtype 29; preflight-ul cere lista
--     EXACTA a trigger-elor de pe pontaj_records): la un DELETE, evenimentele AFTER ROW ale diurnei se pun in coada pe masura ce se sterg
--     randurile, iar cel AFTER STATEMENT nou la sfarsitul instructiunii -> diurna ruleaza INTAI, pe fiecare rand, apoi refacerea, o data,
--     cu toate randurile sterse in old_rows (un trigger AFTER nu poate suprima randuri; valorile intoarse - RETURN OLD / NULL - sunt ignorate).
--     O eroare in diurna anuleaza DELETE-ul inainte de refacere (ca azi). Refacerea nu scrie in pontaj_records, deci nu mai porneste nici
--     diurna, nici generarea. Trigger-ul de diurna si functia lui raman neatinse (amprenta completa comparata in postconditii si in revenire).
--   * public.fn_hr_concediu_sold(p_an integer DEFAULT NULL): soldul de zile CO pe angajat activ si an, DOAR HR / owner (42501 altfel; INVOKER,
--     citirile trec prin RLS-ul de azi): drept anual = employees.co_maxim_zile (implicit 21, coloana existenta), zile lucratoare din cererile
--     aprobate / in curs (zile distincte, intersectate cu anul, fn_zile_lucratoare), zile CO din pontaj (zile lucratoare), zile CO din
--     pontaj fara nicio cerere activa care sa le acopere (r4: diferenta de MULTIMI de zile, nu de totaluri), ramase = drept -
--     (aprobate + in curs). Reportul din anii trecuti NU exista in schema (nicio coloana / tabel): nu se inventeaza aici (propunere in raport).
--   * (r5, L06) public.trg_pontaj_co_autogen() (trigger-ul de salvare a pontajului, invelit de 20270309b): O SINGURA schimbare in corpul
--     interior, bucla pe angajatii instructiunii primeste ORDINEA COMUNA: "FROM new_rows LOOP" -> "FROM new_rows ORDER BY employee_id
--     /* 20270310b L06 ... */ LOOP" (crescator, ca bucla consolidarii zilnice si trigger-ul de stergere). (r6) Protectia impotriva
--     ciclului intre angajati e acum lock-ul GLOBAL din consolidare (mai jos, Ordinea lock-urilor); ordinea crescatoare ramane ca parcurgere
--     stabila, aceeasi pe toate caile, dar nu mai e ea cea care impiedica 40P01 (proba S6: bucla DESC + lock-ul global = fara deadlock).
--     Preflight-ul cere corpul interior EXACT cel de azi (dump-ul clonei: textul din supabase/tests/20270309c_pontaj_co_autogen_b_schelet.sql,
--     comparat cu spatiile normalizate) si invelisul 20270309b intact (marcajele lui, amprenta corpului vechi din antet = corpul interior);
--     definitia se reconstruieste din pg_get_functiondef (antetul exact al productiei, ca 20270309b), doar corpul primeste inserarea.
--     Postconditia: corpul nou = corpul vechi + inserarea, o data; atributele (proprietar, DEFINER, configuratie, ACL, comentariu) si
--     trigger-ele functiei neschimbate; fara ghilimele duble (lantul verificat de fn_hr_cereri_stare, 20270309c, ramane valid: acelasi
--     PERFORM, aceeasi functie). Revenirea scoate exact inserarea (corpul 20270309b de dinainte, octet cu octet).
--   * (r5) suprapuneri intre cereri pe care sistemul NU le poate anula (semnate, scanate, depuse de om; de ex. o cerere depusa de angajat in
--     aceeasi clipa cu cererea automata, apoi cererea automata semnata de MP): consolidarea le SEMNALEAZA la HR (jurnal 'semnalata' /
--     'suprapunere', o singura notificare pe pereche si pe acelasi interval, index unic), fara sa anuleze nimic. Repararea automata NU e
--     garantata: o face omul din notificare.
-- NU face: nicio schimbare pe fn_hr_cereri_stare / fn_concediu_autogen / fn_concediu_este_hr / v_hr_sold_co, pe trigger-ele de pe pontaj
--   (aceleasi, aceeasi functie; in corpul trg_pontaj_co_autogen doar ordinea buclei, mai sus), pe politici sau drepturi existente, pe
--   user_module_access; nu modifica date la aplicare (cererile se refac la urmatoarea consolidare);
--   niciun mail / mesaj in afara notificarii interne catre HR (ca azi).
-- Consecinta declarata: la PRIMA consolidare dupa aplicare (pontaj salvat de HR / consolidarea zilnica), cererile automate nesemnate din an
--   care trec peste luna sau nu mai corespund pontajului se anuleaza si se refac (observatii + jurnal). Previzualizare pe clona, dupa aplicare:
--   SELECT * FROM public.fn_concediu_plan_auto(NULL, NULL) (planul dorit) fata de cererile automate nesemnate.
-- Identitate (L08): auth.uid(); niciun employee_id / drept din parametri pentru drepturi.
-- Ordinea lock-urilor (L06): migrarea: SHARE ROW EXCLUSIVE pe pontaj_records (cerut de CREATE TRIGGER; opreste scurt salvarile de pontaj),
--   apoi SHARE UPDATE EXCLUSIVE pe hr_cereri_concediu. Executia: instructiunea de pontaj -> (r6) lock consultativ GLOBAL
--   'concediu.consolidare' -> lock consultativ pe angajat -> TOATE cererile
--   active ale angajatului FOR NO KEY UPDATE (ORDER BY id; r4) -> plan -> creare / anulare (aceleasi randuri, deja blocate) -> jurnalul
--   automat -> notificarile. Semnarea / scanarea (UPDATE direct pe cerere): randul cererii -> (doar la schimbarea perioadei) lock-ul
--   persoanei 'portal.persoana', pe care consolidarea NU il ia -> nicio ordine inversa.
--   (r5) Intre ANGAJATI: toate caile care iau lock-ul angajatului ii parcurg CRESCATOR dupa employee_id, intr-o singura instructiune:
--   consolidarea globala (ORDER BY x.e), trigger-ul de salvare (ORDER BY employee_id, schimbarea de mai sus), trigger-ul de stergere
--   (ORDER BY 1); consolidarea pe un angajat ia un singur angajat.
--   (r6, review jak r3 P1) Ordinea crescatoare NU ajunge pentru o singura instructiune UPSERT (importul pontajului, src/App.jsx: upsert pe
--   employee_id,date): PostgreSQL ruleaza AFTER UPDATE (randurile actualizate) INAINTEA AFTER INSERT (randurile inserate), deci B actualizat
--   + A inserat = B apoi A, iar consolidarea zilnica ia A apoi B -> ciclu. De aceea consolidarea ia INTAI lock-ul consultativ GLOBAL
--   'concediu.consolidare' (inaintea primului lock de angajat, tinut pana la COMMIT; e singurul loc care ia lock-uri de angajat). Invariant:
--   orice tranzactie care tine lock-ul unui angajat il tine si pe cel global -> lock-urile de angajat nu pot fi tinute de doua tranzactii
--   deodata -> niciun ciclu intre ele, oricare ar fi ordinea dintr-o instructiune (UPSERT mixt, DESC, mai multe instructiuni). Lock-ul global
--   se ia DUPA ce instructiunea de pontaj si-a scris randurile (trigger-e AFTER pe instructiune); cine il tine asteapta doar lock-uri de
--   angajat (tinute doar de el), randuri de cereri (semnare / scanare = o instructiune care nu cere lock-ul global) si lock-ul persoanei
--   din portal (idem). Pretul: consolidarile (salvari de pontaj cu angajati de consolidat, consolidarea zilnica, butonul HR) se executa una
--   dupa alta, fiecare pana la COMMIT-ul tranzactiei ei (o instructiune pe cerere in ecran / PostgREST: milisecunde; consolidarea zilnica:
--   cat dureaza ea). Limita declarata: o tranzactie cu MAI MULTE instructiuni care, dupa o consolidare, scrie din nou pontaj / cereri pe
--   randuri pe care le tine o salvare concurenta poate da 40P01 (randul de pontaj / cerere contra lock-ului global); ecranul si PostgREST
--   trimit o instructiune pe cerere. Probe cu doua sesiuni: S5-S7 in supabase/tests/20270310b_concedii_concurenta.sh (S7 = UPSERT mixt).
-- Fisa de securitate a-e: (a) nu citeste continut extern (doar pontajul si cererile); (b) creeaza / anuleaza DOAR cereri automate nesemnate
--   (sursa 'reconciliere'), scrie jurnalul automat si notificari interne catre HR; nu trimite mailuri / SMS, nu atinge bani / drepturi;
--   (c) DEFINER postgres (consolidarea, trigger-ul de stergere; ca azi), identitatea = auth.uid() verificata si de fn_hr_cereri_stare;
--   (d) pornita de salvarea pontajului (trigger-ele de azi + stergerea), de butonul HR si de consolidarea zilnica; soldul: doar HR;
--   (e) aprobarea cererilor ramane la MP / HR; cererile semnate / scanate se schimba doar de om.
-- Revenire: supabase/revenire/20270310b_concedii_pe_luni_sold_ROLLBACK.sql (corpul vechi VERBATIM, sterge obiectele noi; jurnalul se
--   pastreaza redenumit daca are randuri; cererile create / anulate intre timp raman, sunt cereri obisnuite, iar jurnalul le arata).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara storage ACL). SQL dinamic: DOAR redefinirea
--   lui public.trg_pontaj_co_autogen() din blocul $ordine$ (tinta fixa, ca 20270309b); niciun corp de functie nu contine SQL dinamic.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310b_concedii_pe_luni_sold:' || txid_current() THEN
    RAISE EXCEPTION '20270310b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270310b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270310b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$ BEGIN
  IF to_regclass('public.hr_concediu_auto_jurnal') IS NOT NULL OR to_regprocedure('public.trg_pontaj_co_corectura()') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_plan_auto(integer,date)') IS NOT NULL OR to_regprocedure('public.fn_hr_concediu_sold(integer)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])') IS NOT NULL
     OR (SELECT strpos(p.prosrc, '20270310b') FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')) > 0 THEN
    RAISE EXCEPTION '20270310b: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.pontaj_records') IS NULL OR to_regclass('public.hr_cereri_concediu') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regclass('public.calendar_days') IS NULL OR to_regclass('public.notifications') IS NULL
     OR to_regprocedure('public.fn_concediu_consolidare(integer,date)') IS NULL OR to_regprocedure('public.trg_pontaj_co_autogen()') IS NULL
     OR to_regprocedure('public.fn_concediu_este_hr(uuid)') IS NULL OR to_regprocedure('public.fn_zile_lucratoare(date,date)') IS NULL
     OR to_regprocedure('public.fn_concediu_jurnal_doar_adaugare()') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NULL
     OR to_regprocedure('public.fn_hr_cereri_stare()') IS NULL THEN
    RAISE EXCEPTION '20270310b: lipsesc obiectele de baza (20270309b / 20270309c aplicate?) - nimic schimbat';
  END IF;
END $stare$;

-- L14: lock-urile INAINTEA verificarii starii exacte (functiile / trigger-ele nu se mai pot schimba intre verificare si inlocuire)
LOCK TABLE public.pontaj_records IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.hr_cereri_concediu IN SHARE UPDATE EXCLUSIVE MODE;

DO $pre$
DECLARE
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_ts text; v_a integer; v_b integer; v_int text;
  -- (r5) corpul INTERIOR de azi al trg_pontaj_co_autogen (cel invelit de 20270309b), cu spatiile normalizate: dump-ul clonei, reprodus in
  -- supabase/tests/20270309c_pontaj_co_autogen_b_schelet.sql (corpul productiei). Orice abatere = refuz, nimic schimbat.
  c_trg_interior CONSTANT text := 'DECLARE r record; BEGIN FOR r IN SELECT DISTINCT employee_id FROM new_rows LOOP '
    || 'PERFORM public.fn_concediu_consolidare(r.employee_id, NULL); END LOOP; RETURN NULL; END';
  c_m1 CONSTANT text := '  -- 20270309b corpul anterior:' || chr(10);
  c_m2 CONSTANT text := '  -- 20270309b sfarsitul corpului anterior' || chr(10);
  -- C_PRE inceput
  -- fn_hr_cereri_stare in forma 20270309c (amprenta portii co: corp | DEFINER | proprietar | configuratie | volatilitate)
  c_stare_09c CONSTANT text := 'f719f6639fa86a127f1295f5c12f4c3d';
  -- corpul de azi al fn_concediu_consolidare, VERBATIM (dump-ul clonei 10.11 / 13.11.2026); revenirea il repune exact
  c_corp_vechi CONSTANT text := $vechi$
DECLARE
  v_natalia uuid := '38d7120e-76be-40f5-9159-47f89b907bcc';
  v_min date := coalesce(p_de_la, date_trunc('year', current_date)::date);
  r record; s record; v_zile int; v_id bigint; v_msg text; v_count int := 0; v_singles int := 0;
  c_msg constant text := ' nu a depus cerere de concediu oficială, aceasta este generată automat de sistemul ERP-GAZPET pentru a nu rămâne neacoperită conform cerințelor legale. Orice mustrare, sub orice formă, venită din partea organelor de control este suportată de angajatul care nu și-a depus cererea de concediu, de MP-ul care a confirmat cererea verbal și de responsabilul HR care nu a urmărit depunerea ei.';
BEGIN
  FOR r IN
    WITH co AS (SELECT DISTINCT pr.employee_id, pr.date AS d FROM public.pontaj_records pr
                WHERE pr.norma = 'CO' AND pr.date >= v_min AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)),
    grp AS (SELECT employee_id, d, d - (row_number() OVER (PARTITION BY employee_id ORDER BY d))::int AS g FROM co),
    runs AS (SELECT employee_id, min(d) AS ds, max(d) AS de FROM grp GROUP BY employee_id, g)
    SELECT rn.employee_id, rn.ds, rn.de, e.name FROM runs rn JOIN public.employees e ON e.id = rn.employee_id
    WHERE rn.de > rn.ds
      AND ( rn.de + 1 < current_date OR extract(isodow FROM rn.de + 1) >= 6
            OR EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = rn.de + 1)
            OR EXISTS (SELECT 1 FROM public.pontaj_records p2 WHERE p2.employee_id = rn.employee_id AND p2.date = rn.de + 1 AND coalesce(p2.norma,'') <> 'CO') )
    ORDER BY rn.employee_id, rn.ds
  LOOP
    FOR s IN
      WITH z AS (SELECT g::date AS d FROM generate_series(r.ds, r.de, interval '1 day') g
                 WHERE NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = r.employee_id AND cc.status NOT IN ('respinsa','anulata')
                                   AND g::date BETWEEN cc.data_start AND cc.data_sfarsit
                                   AND (cc.sursa <> 'reconciliere' OR cc.semnat_mp_la IS NOT NULL OR cc.semnat_hr_la IS NOT NULL))),
      gz AS (SELECT d, d - (row_number() OVER (ORDER BY d))::int AS g FROM z)
      SELECT min(d) AS ds, max(d) AS de FROM gz GROUP BY g ORDER BY 1
    LOOP
      v_zile := public.fn_zile_lucratoare(s.ds, s.de);
      IF v_zile = 0 THEN CONTINUE; END IF;
      IF EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = r.employee_id AND cc.status NOT IN ('respinsa','anulata') AND cc.data_start = s.ds AND cc.data_sfarsit = s.de) THEN CONTINUE; END IF;
      v_msg := 'Angajatul «' || r.name || '»' || c_msg;
      INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
      VALUES (r.employee_id, extract(year from s.ds)::int, s.ds, s.de, v_zile, v_natalia, 'depusa', 'reconciliere', v_msg) RETURNING id INTO v_id;
      v_count := v_count + 1;
      UPDATE public.hr_cereri_concediu cc
      SET status = 'anulata', observatii = coalesce(cc.observatii,'') || E'\n[auto] Consolidată în cererea cumulată #' || v_id || ' (' || to_char(s.ds,'DD.MM.YYYY') || '–' || to_char(s.de,'DD.MM.YYYY') || ').', updated_at = now()
      WHERE cc.employee_id = r.employee_id AND cc.id <> v_id AND cc.sursa = 'reconciliere' AND cc.status = 'depusa'
        AND cc.semnat_mp_la IS NULL AND cc.semnat_hr_la IS NULL AND cc.data_start <= s.de AND cc.data_sfarsit >= s.ds;
    END LOOP;
  END LOOP;
  UPDATE public.hr_cereri_concediu x
  SET status = 'anulata', observatii = coalesce(x.observatii,'') || E'\n[auto] Anulată: perioada e acoperită de cererea #' || y.id || '.', updated_at = now()
  FROM public.hr_cereri_concediu y
  WHERE x.sursa = 'reconciliere' AND x.status = 'depusa' AND x.semnat_mp_la IS NULL AND x.semnat_hr_la IS NULL
    AND (p_employee_id IS NULL OR x.employee_id = p_employee_id)
    AND y.employee_id = x.employee_id AND y.id <> x.id AND y.status NOT IN ('respinsa','anulata')
    AND x.data_start <= y.data_sfarsit AND y.data_start <= x.data_sfarsit
    AND (y.sursa <> 'reconciliere' OR y.semnat_mp_la IS NOT NULL OR y.semnat_hr_la IS NOT NULL OR y.created_at > x.created_at);
  FOR r IN
    SELECT DISTINCT pr.employee_id, pr.date AS d, e.name FROM public.pontaj_records pr JOIN public.employees e ON e.id = pr.employee_id
    WHERE pr.norma = 'CO' AND pr.date >= v_min AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)
      AND extract(isodow FROM pr.date) < 6 AND NOT EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = pr.date)
      AND NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = pr.employee_id AND cc.status NOT IN ('respinsa','anulata') AND pr.date BETWEEN cc.data_start AND cc.data_sfarsit)
    ORDER BY pr.employee_id, pr.date
  LOOP
    v_msg := 'Angajatul «' || r.name || '»' || c_msg;
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
    VALUES (r.employee_id, extract(year from r.d)::int, r.d, r.d, 1, v_natalia, 'depusa', 'reconciliere', v_msg);
    v_singles := v_singles + 1;
  END LOOP;
  IF v_count > 0 THEN
    INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
    VALUES (v_natalia, 'warning', 'HR', '🌴 Cereri CO cumulate generate',
            v_count || ' cerere(i) cumulate de concediu generate automat la închiderea perioadelor de CO (cererile zilnice au fost arhivate). Verifică și aprobă.', '/hr?tab=concedii');
  END IF;
  RETURN v_count + v_singles;
END $vechi$;
  -- C_PRE sfarsit
BEGIN
  -- fn_concediu_consolidare: corpul de azi EXACT, DEFINER al lui postgres, cale fixa, semnatura cu valorile implicite de azi
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_c AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND l.lanname = 'plpgsql'
                    AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND p.prorettype = 'integer'::regtype AND NOT p.proretset
                    AND pg_get_function_arguments(p.oid) = 'p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date') THEN
    RAISE EXCEPTION '20270310b: fn_concediu_consolidare nu are forma asteptata (DEFINER postgres, cale fixa, argumente) - nimic schimbat';
  END IF;
  IF (SELECT replace(p.prosrc, chr(13), '') FROM pg_proc p WHERE p.oid = v_c) IS DISTINCT FROM c_corp_vechi THEN
    RAISE EXCEPTION '20270310b: corpul fn_concediu_consolidare difera de cel revizuit (md5 %) - nimic schimbat',
      (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_c);
  END IF;
  -- lantul pontajului: 20270309b (invelisul) si 20270309c (fn_hr_cereri_stare cu ramura pontajului) aplicate, trigger-ele de azi active
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_t AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND left(p.prosrc, 22) = chr(10) || '-- 20270309b inceput:')
     OR (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgfoid = v_t)
        IS DISTINCT FROM 'pontaj_records.trg_pontaj_co_autogen_ins:O,pontaj_records.trg_pontaj_co_autogen_upd:O' THEN
    RAISE EXCEPTION '20270310b: trg_pontaj_co_autogen nu e invelita de 20270309b / trigger-ele ei nu sunt cele active - nimic schimbat';
  END IF;
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_hr_cereri_stare()'))
       IS DISTINCT FROM c_stare_09c THEN
    RAISE EXCEPTION '20270310b: fn_hr_cereri_stare nu e in forma 20270309c - nimic schimbat';
  END IF;
  -- trigger-ele de pe pontaj_records: EXACT lista de azi (clona = productia, verificata de coordonatoare 22.12.2026), nume : functie : tgtype.
  --   tg_pontaj_warn_diurna_retroactiv 29 = ROW | INSERT | DELETE | UPDATE, FARA bitul BEFORE (2) -> AFTER ROW: valoarea intoarsa e ignorata,
  --   nu poate suprima randuri, deci old_rows al trigger-ului nou vede toate randurile sterse; trg_pontaj_co_autogen_ins 4 / _upd 16 = AFTER
  --   STATEMENT. Orice alt trigger (alt nume / functie / tip, inclusiv unul BEFORE la DELETE) = refuz cu lista reala, nimic schimbat.
  IF (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'tg_pontaj_warn_diurna_retroactiv:fn_pontaj_warn_diurna_retroactiv():29,'
       || 'trg_pontaj_co_autogen_ins:trg_pontaj_co_autogen():4,trg_pontaj_co_autogen_upd:trg_pontaj_co_autogen():16' THEN
    RAISE EXCEPTION '20270310b: trigger-ele de pe pontaj_records nu sunt cele revizuite (%) - nimic schimbat',
      (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text, ',' ORDER BY t.tgname COLLATE "C")
         FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal);
  END IF;
  -- (r5, L06) trg_pontaj_co_autogen: invelisul 20270309b intact si corpul interior EXACT cel revizuit (bucla pe new_rows fara ordine),
  --   o singura bucla "FROM new_rows ... LOOP" in tot corpul, fara ghilimele duble (lantul 20270309c)
  SELECT p.prosrc INTO v_ts FROM pg_proc p WHERE p.oid = v_t;
  v_a := strpos(v_ts, c_m1);
  v_b := strpos(v_ts, c_m2);
  IF v_a = 0 OR v_b <= v_a OR strpos(substr(v_ts, v_a + 1), c_m1) > 0 OR strpos(substr(v_ts, v_b + 1), c_m2) > 0 OR strpos(v_ts, '"') > 0 THEN
    RAISE EXCEPTION '20270310b: trg_pontaj_co_autogen nu are invelisul 20270309b in forma asteptata - nimic schimbat';
  END IF;
  v_int := substr(v_ts, v_a + length(c_m1), v_b - v_a - length(c_m1));
  -- terminatia blocului interior (20270309b): LF ; LF (corp fara ; dupa END) sau LF; corpul vechi = restul, cu amprenta din antetul 20270309b
  v_int := CASE WHEN right(v_int, 3) = chr(10) || ';' || chr(10) THEN left(v_int, length(v_int) - 3)
                WHEN right(v_int, 1) = chr(10) THEN left(v_int, length(v_int) - 1) END;
  IF v_int IS NULL OR md5(v_int) IS DISTINCT FROM substring(v_ts FROM '-- Amprente la aplicare: corp ([0-9a-f]{32}) atribute ') THEN
    RAISE EXCEPTION '20270310b: corpul interior al trg_pontaj_co_autogen nu mai e cel invelit de 20270309b - nimic schimbat';
  END IF;
  IF regexp_replace(btrim(v_int, ' ' || chr(9) || chr(10) || chr(13)), '\s+', ' ', 'g') IS DISTINCT FROM c_trg_interior
     OR (SELECT count(*) FROM regexp_matches(v_ts, 'FROM new_rows\s+LOOP', 'g')) <> 1 THEN
    RAISE EXCEPTION '20270310b: corpul interior al trg_pontaj_co_autogen difera de cel revizuit (md5 %: %) - nimic schimbat',
      md5(v_int), left(regexp_replace(btrim(v_int, ' ' || chr(9) || chr(10) || chr(13)), '\s+', ' ', 'g'), 400);
  END IF;
  -- fotografia trigger-ului INAINTE: corpul (revenirea il reface octet cu octet), atributele fara corp (ca 20270309b), trigger-ele lui
  PERFORM set_config('gazpet.cs_trg_md5', md5(v_ts), true);
  PERFORM set_config('gazpet.cs_trg_atribute', (SELECT md5(concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_t), true);
  PERFORM set_config('gazpet.cs_trg_triggere', (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':'
      || t.tgtype::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_t), true);
  -- coloanele citite / scrise (forma de azi)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'employee_id', 'an', 'data_start',
         'data_sfarsit', 'nr_zile_lucratoare', 'aprobator_id', 'status', 'sursa', 'observatii', 'semnatura_angajat_path', 'semnat_mp_de',
         'semnat_mp_la', 'semnat_hr_de', 'semnat_hr_la', 'scan_path', 'updated_at'))
     IS DISTINCT FROM 'an:integer,aprobator_id:uuid,data_sfarsit:date,data_start:date,employee_id:integer,id:bigint,nr_zile_lucratoare:integer,'
       || 'observatii:text,scan_path:text,semnat_hr_de:uuid,semnat_hr_la:timestamp with time zone,semnat_mp_de:uuid,semnat_mp_la:timestamp with time zone,'
       || 'semnatura_angajat_path:text,status:text,sursa:text,updated_at:timestamp with time zone'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.employees'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'active', 'co_maxim_zile'))
     IS DISTINCT FROM 'active:boolean,co_maxim_zile:integer,id:integer,name:text'
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.pontaj_records'::regclass AND NOT a.attisdropped
           AND a.attname IN ('employee_id', 'date', 'norma')) <> 3
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.pontaj_records'::regclass AND a.attname = 'date' AND NOT a.attisdropped)
        IS DISTINCT FROM 'date'
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.notifications'::regclass AND NOT a.attisdropped
           AND a.attname IN ('profile_id', 'type', 'modul', 'title', 'message', 'link_to')) <> 6 THEN
    RAISE EXCEPTION '20270310b: coloanele hr_cereri_concediu / employees / pontaj_records / notifications nu au forma asteptata - nimic schimbat';
  END IF;
  -- fotografia INAINTE: poarta co (postconditia: aceeasi dupa), atributele consolidarii fara corp, restul obiectelor din public
  PERFORM set_config('gazpet.cs_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.cs_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'),
      pg_get_function_arguments(p.oid), pg_get_function_result(p.oid))
      FROM pg_proc p WHERE p.oid = v_c), true);
  -- trigger-ul de diurna si functia lui: raman NEATINSE (postconditia compara amprenta completa: activare, definitie, corp, atribute, drepturi)
  PERFORM set_config('gazpet.cs_diurna', (SELECT concat_ws('|', t.oid, t.tgenabled::text, t.tgtype, pg_get_triggerdef(t.oid), p.oid, md5(p.prosrc),
      p.prosecdef, pg_get_userbyid(p.proowner), coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), p.provolatile::text)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.pontaj_records'::regclass AND t.tgname = 'tg_pontaj_warn_diurna_retroactiv' AND NOT t.tgisinternal), true);
  PERFORM set_config('gazpet.cs_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM v_c AND p.oid IS DISTINCT FROM v_t
          AND p.proname NOT IN ('fn_concediu_auto_modificabila', 'fn_concediu_motiv_anulare', 'fn_concediu_plan_auto', 'fn_hr_concediu_sold', 'trg_pontaj_co_corectura'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
          AND c.relname <> 'hr_concediu_auto_jurnal' AND t.tgname <> 'trg_pontaj_co_corectura_del')
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_id_seq', 'hr_concediu_auto_jurnal_pkey', 'ix_hcaj_cerere', 'ux_hcaj_semnalata'))
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> 'hr_concediu_auto_jurnal'), '-'), true);
END $pre$;

-- --- 1. Jurnalul actiunilor automate (append-only) -----------------------------------------------------------------------------
CREATE TABLE public.hr_concediu_auto_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY,
  cerere_id bigint NOT NULL,                  -- fara FK: randul ramane si dupa stergerea cererii
  employee_id integer NOT NULL,
  data_start date NOT NULL,                   -- perioada cererii la momentul actiunii
  data_sfarsit date NOT NULL,
  actiune text NOT NULL,
  motiv text NOT NULL,
  zile date[],                                -- semnalata: pontaj_fara_co = zilele lucratoare din cerere pontate cu altceva decat CO;
                                              --   suprapunere = zilele comune celor doua cereri
  cerere_pereche bigint,                      -- (r5) suprapunere: cealalta cerere (id mai mic); NULL la celelalte actiuni; fara FK, ca cerere_id
  facut_de uuid,                              -- auth.uid() al celui care a pornit consolidarea; NULL = consolidarea zilnica (fara JWT)
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_concediu_auto_jurnal_pkey PRIMARY KEY (id),
  CONSTRAINT ck_hcaj_actiune CHECK (actiune IN ('creata', 'anulata', 'semnalata')),
  CONSTRAINT ck_hcaj_motiv CHECK ((actiune = 'creata' AND motiv IN ('perioada', 'zi'))
    OR (actiune = 'anulata' AND motiv IN ('dublura', 'pontaj_alt_cod', 'co_scos', 'retaiere_luna', 'consolidare', 'acoperita', 'perioada_deschisa',
                                          'nepotrivire_plan'))
    OR (actiune = 'semnalata' AND motiv IN ('pontaj_fara_co', 'suprapunere'))),
  CONSTRAINT ck_hcaj_zile CHECK ((actiune = 'semnalata') = (zile IS NOT NULL AND cardinality(zile) > 0)),
  CONSTRAINT ck_hcaj_pereche CHECK ((motiv = 'suprapunere') = (cerere_pereche IS NOT NULL) AND (cerere_pereche IS NULL OR cerere_pereche < cerere_id)),
  CONSTRAINT ck_hcaj_perioada CHECK (data_sfarsit >= data_start)
);
CREATE INDEX ix_hcaj_cerere ON public.hr_concediu_auto_jurnal (cerere_id, id);
-- L16: o singura semnalare pe cerere, motiv, acelasi set de zile si (la suprapunere) aceeasi pereche (consolidarea ruleaza la fiecare salvare
-- de pontaj); NULLS NOT DISTINCT: la pontaj_fara_co perechea e NULL si tot o singura semnalare
CREATE UNIQUE INDEX ux_hcaj_semnalata ON public.hr_concediu_auto_jurnal (cerere_id, motiv, zile, cerere_pereche) NULLS NOT DISTINCT WHERE actiune = 'semnalata';
ALTER TABLE public.hr_concediu_auto_jurnal ENABLE ROW LEVEL SECURITY;
CREATE POLICY hcaj_sel_hr ON public.hr_concediu_auto_jurnal FOR SELECT TO authenticated USING ((SELECT public.fn_concediu_este_hr()));
REVOKE ALL ON TABLE public.hr_concediu_auto_jurnal FROM PUBLIC, anon, authenticated, service_role, teren;
REVOKE ALL ON SEQUENCE public.hr_concediu_auto_jurnal_id_seq FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT SELECT ON TABLE public.hr_concediu_auto_jurnal TO authenticated;
CREATE TRIGGER hcaj_doar_adaugare BEFORE UPDATE OR DELETE ON public.hr_concediu_auto_jurnal
  FOR EACH ROW EXECUTE FUNCTION public.fn_concediu_jurnal_doar_adaugare();
CREATE TRIGGER hcaj_fara_golire BEFORE TRUNCATE ON public.hr_concediu_auto_jurnal
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_concediu_jurnal_doar_adaugare();
COMMENT ON TABLE public.hr_concediu_auto_jurnal IS 'HR concedii: jurnalul actiunilor automate pe cererile din pontaj (creata / anulata / semnalata). Append-only, citire HR. 20270310b';

-- --- 2. Predicatul unic: cerere automata NESEMNATA (singura pe care sistemul o poate anula / reface) (L19) -------------------------
CREATE FUNCTION public.fn_concediu_auto_modificabila(p_sursa text, p_status text, p_semnatura_angajat_path text, p_semnat_mp_de uuid,
  p_semnat_mp_la timestamptz, p_semnat_hr_de uuid, p_semnat_hr_la timestamptz, p_scan_path text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(p_sursa = 'reconciliere' AND p_status = 'depusa' AND p_semnatura_angajat_path IS NULL AND p_semnat_mp_de IS NULL
                  AND p_semnat_mp_la IS NULL AND p_semnat_hr_de IS NULL AND p_semnat_hr_la IS NULL AND p_scan_path IS NULL, false)
$fn$;
COMMENT ON FUNCTION public.fn_concediu_auto_modificabila(text, text, text, uuid, timestamptz, uuid, timestamptz, text) IS
  'HR concedii (intern): cerere generata automat din pontaj, depusa, fara nicio semnatura si fara scan = singura pe care consolidarea o poate anula / reface. 20270310b';

-- --- 3. Planul dorit al cererilor automate (o singura definitie; consolidarea il aplica, coordonatoarea il poate previzualiza) ------------
-- Perioadele de CO consecutive din pontaj (de la inceputul lunii lui p_de_la). Perioada INCHISA (regula de azi: ziua de dupa ultima zi CO e
-- trecuta / weekend / in calendar_days / pontata cu altceva) = o bucata pe fiecare luna calendaristica, din zilele neacoperite de o cerere care
-- nu e automata-nesemnata; bucatile fara zile lucratoare nu se genereaza. Perioada DESCHISA = cate o zi lucratoare (ca azi).
CREATE FUNCTION public.fn_concediu_plan_auto(p_employee_id integer, p_de_la date)
RETURNS TABLE(angajat_id integer, data_start date, data_sfarsit date, nr_zile integer, tip text)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH par AS (
    SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS azi,
           date_trunc('month', coalesce(p_de_la, date_trunc('year', (now() AT TIME ZONE 'Europe/Bucharest'))::date)::timestamp)::date AS dl
  ),
  co AS (
    SELECT DISTINCT pr.employee_id::integer AS e, pr.date AS d
      FROM public.pontaj_records pr CROSS JOIN par
     WHERE pr.norma = 'CO' AND pr.date >= par.dl AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)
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
                          AND public.fn_concediu_auto_modificabila(c.sursa, c.status, c.semnatura_angajat_path, c.semnat_mp_de, c.semnat_mp_la,
                                                                   c.semnat_hr_de, c.semnat_hr_la, c.scan_path) IS NOT TRUE)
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
$fn$;
COMMENT ON FUNCTION public.fn_concediu_plan_auto(integer, date) IS
  'HR concedii (intern): cererile automate dorite din pontajul CO (perioade inchise taiate pe luni = perioada / zi, zile din perioade deschise = zi_deschisa), fara zilele acoperite de cereri semnate / scanate / depuse de om. 20270310b';

-- --- 3b. Motivul anularii unei cereri automate nesemnate (r4: fiecare motiv e o verificare EXPLICITA; o singura definitie, L19) ----------
-- Primeste cererea (angajat, id, perioada) si planul angajatului (bucatile; zilele din perioade inca deschise). In ordine:
--   dublura          - perioada e exact o bucata din plan (deci a fost aleasa pentru ca exista o cerere activa mai veche identica);
--   pontaj_alt_cod   - o zi lucratoare din cerere nu mai are CO in pontaj, dar e pontata (alt cod / norma goala);
--   co_scos          - o zi lucratoare din cerere nu mai are niciun rand de pontaj (CO sters);
--   retaiere_luna    - toate zilele lucratoare au CO, cererea trece peste luna calendaristica;
--   consolidare      - cererea e cuprinsa intr-o bucata mai mare din plan (perioada s-a inchis / s-a lungit);
--   acoperita        - se suprapune cu o cerere activa care nu e automata-nesemnata (semnata, scanata, depusa de om);
--   perioada_deschisa - cerere de mai multe zile peste o perioada de CO inca deschisa (planul cere cate o zi pana la inchidere);
--   nepotrivire_plan - orice alt caz (de ex. cererea acopera zile CO din doua perioade diferite); numarat separat in previzualizare.
CREATE FUNCTION public.fn_concediu_motiv_anulare(p_employee_id integer, p_id bigint, p_ds date, p_de date, p_plan daterange[], p_deschise daterange[])
RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE
    WHEN daterange(p_ds, p_de, '[]') = ANY (p_plan) THEN 'dublura'
    WHEN EXISTS (SELECT 1 FROM generate_series(p_ds::timestamp, p_de::timestamp, interval '1 day') AS z(d)
                  WHERE public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
                    AND NOT EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = p_employee_id AND p.date = z.d::date AND p.norma = 'CO')
                    AND EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = p_employee_id AND p.date = z.d::date)) THEN 'pontaj_alt_cod'
    WHEN EXISTS (SELECT 1 FROM generate_series(p_ds::timestamp, p_de::timestamp, interval '1 day') AS z(d)
                  WHERE public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
                    AND NOT EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = p_employee_id AND p.date = z.d::date)) THEN 'co_scos'
    WHEN date_trunc('month', p_ds::timestamp) <> date_trunc('month', p_de::timestamp) THEN 'retaiere_luna'
    WHEN EXISTS (SELECT 1 FROM unnest(p_plan) AS q(x) WHERE q.x @> daterange(p_ds, p_de, '[]')) THEN 'consolidare'
    WHEN EXISTS (SELECT 1 FROM public.hr_cereri_concediu y WHERE y.employee_id = p_employee_id AND y.id <> p_id AND y.status NOT IN ('respinsa', 'anulata')
                   AND y.data_start <= p_de AND y.data_sfarsit >= p_ds
                   AND NOT public.fn_concediu_auto_modificabila(y.sursa, y.status, y.semnatura_angajat_path, y.semnat_mp_de, y.semnat_mp_la,
                                                                y.semnat_hr_de, y.semnat_hr_la, y.scan_path)) THEN 'acoperita'
    WHEN p_de > p_ds AND EXISTS (SELECT 1 FROM unnest(p_deschise) AS q(x) WHERE q.x && daterange(p_ds, p_de, '[]')) THEN 'perioada_deschisa'
    ELSE 'nepotrivire_plan' END
$fn$;
COMMENT ON FUNCTION public.fn_concediu_motiv_anulare(integer, bigint, date, date, daterange[], daterange[]) IS
  'HR concedii (intern): motivul anularii unei cereri automate nesemnate care nu mai e o bucata din plan (verificari explicite pe pontaj, luna, plan, cereri protejate). 20270310b';

-- --- 4. Consolidarea: corpul nou (aceeasi semnatura; CREATE OR REPLACE pastreaza OID, proprietar, ACL, comentariu) ---------------------
CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- 20270310b: cererile automate pe luni calendaristice, refacute la corecturile de pontaj; cererile semnate / scanate doar semnalate HR.
-- Planul dorit = public.fn_concediu_plan_auto (o singura definitie); cererea automata nesemnata = public.fn_concediu_auto_modificabila.
-- Ordinea lock-urilor (L06): lock consultativ GLOBAL concediu.consolidare (r6) -> lock consultativ pe angajat -> TOATE cererile active ale
-- angajatului FOR NO KEY UPDATE (ORDER BY id), INAINTEA planului (r4: o semnare / scanare in curs e asteptata, planul o vede) -> jurnalul
-- automat -> notificarile. Motivul anularii = public.fn_concediu_motiv_anulare (verificari explicite). Intre angajati (r6): lock-ul global
-- se ia inaintea ORICARUI lock de angajat si se tine pana la COMMIT, deci o singura tranzactie odata tine lock-uri de angajat; ordinea in
-- care o instructiune atinge angajatii (UPSERT: AFTER UPDATE inaintea AFTER INSERT) nu mai poate forma un ciclu. In plus, crescator dupa id.
-- Corpul nu contine ghilimele duble, iar INSERT-ul cererii ramane scris direct aici (stiva verificata de fn_hr_cereri_stare, 20270309c).
DECLARE
  v_natalia uuid := '38d7120e-76be-40f5-9159-47f89b907bcc';
  v_uid uuid := auth.uid();
  v_min0 date := date_trunc('month', coalesce(p_de_la, least(date_trunc('year', (now() AT TIME ZONE 'Europe/Bucharest'))::date,
                   (date_trunc('month', (now() AT TIME ZONE 'Europe/Bucharest')) - interval '1 month')::date))::timestamp)::date;
  v_poate_anula boolean;
  v_emp integer; v_nume text; v_min date; v_ext date; v_plan daterange[]; v_deschise daterange[];
  r record; v_id bigint; v_jid bigint; v_n integer; v_motiv text; v_text text; v_inloc bigint[];
  v_create int := 0; v_perioade int := 0; v_anulate int := 0;
  c_msg constant text := ' nu a depus cerere de concediu oficială, aceasta este generată automat de sistemul ERP-GAZPET pentru a nu rămâne neacoperită conform cerințelor legale. Orice mustrare, sub orice formă, venită din partea organelor de control este suportată de angajatul care nu și-a depus cererea de concediu, de MP-ul care a confirmat cererea verbal și de responsabilul HR care nu a urmărit depunerea ei.';
BEGIN
  -- L08: anularea / refacerea = consolidarea fara JWT (zilnica) sau HR; managerul fara HR doar creeaza bucatile libere (20270309c)
  v_poate_anula := v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS TRUE;
  FOR v_emp IN
    SELECT x.e FROM (
      SELECT pr.employee_id::integer AS e FROM public.pontaj_records pr
       WHERE pr.norma = 'CO' AND pr.date >= v_min0 AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)
      UNION
      SELECT c.employee_id FROM public.hr_cereri_concediu c
       WHERE c.status NOT IN ('respinsa', 'anulata') AND c.data_sfarsit >= v_min0 AND (p_employee_id IS NULL OR c.employee_id = p_employee_id)
    ) x JOIN public.employees e ON e.id = x.e
    ORDER BY x.e
  LOOP
    -- L06 (r6): lock-ul GLOBAL inaintea lock-ului de angajat (reintrant; luat doar cand exista un angajat de consolidat)
    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare', 0));
    -- L01: lock-ul angajatului inaintea citirilor (doua salvari concurente nu creeaza aceeasi cerere de doua ori)
    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare:' || v_emp::text, 0));
    -- L01 / L06 (r4): cererile active ale angajatului blocate INAINTEA ferestrei si a planului. O semnare / scanare / anulare in curs (UPDATE
    -- pe cerere = lock de rand) e asteptata aici, iar instructiunile de mai jos (snapshot nou, READ COMMITTED) o vad: cererea semnata intra in
    -- plan ca protejata si nu se creeaza o inlocuitoare peste ea. O semnare care incepe dupa asteapta COMMIT-ul consolidarii.
    PERFORM 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = v_emp AND c.status NOT IN ('respinsa', 'anulata') ORDER BY c.id FOR NO KEY UPDATE;
    SELECT e.name INTO v_nume FROM public.employees e WHERE e.id = v_emp;
    -- fereastra: aliniata la luna si extinsa pana la inceputul oricarei cereri automate nesemnate care o atinge
    v_min := v_min0;
    LOOP
      SELECT date_trunc('month', min(c.data_start)::timestamp)::date INTO v_ext FROM public.hr_cereri_concediu c
       WHERE c.employee_id = v_emp AND c.data_start < v_min AND c.data_sfarsit >= v_min
         AND public.fn_concediu_auto_modificabila(c.sursa, c.status, c.semnatura_angajat_path, c.semnat_mp_de, c.semnat_mp_la,
                                                  c.semnat_hr_de, c.semnat_hr_la, c.scan_path);
      EXIT WHEN v_ext IS NULL OR v_ext >= v_min;
      v_min := v_ext;
    END LOOP;
    SELECT coalesce(array_agg(daterange(p.data_start, p.data_sfarsit, '[]') ORDER BY p.data_start), '{}'::daterange[]),
           coalesce(array_agg(daterange(p.data_start, p.data_sfarsit, '[]') ORDER BY p.data_start) FILTER (WHERE p.tip = 'zi_deschisa'), '{}'::daterange[])
      INTO v_plan, v_deschise
      FROM public.fn_concediu_plan_auto(v_emp, v_min) p;

    -- (1) bucatile din plan care lipsesc (nicio cerere activa cu exact aceeasi perioada); fara drept de anulare, doar cele libere
    FOR r IN
      SELECT lower(q.x) AS ds, upper(q.x) - 1 AS de FROM unnest(v_plan) AS q(x)
       WHERE NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = v_emp AND c.status NOT IN ('respinsa', 'anulata')
                           AND c.data_start = lower(q.x) AND c.data_sfarsit = upper(q.x) - 1)
         AND (v_poate_anula OR NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = v_emp
                           AND c.status NOT IN ('respinsa', 'anulata') AND c.data_start < upper(q.x) AND c.data_sfarsit >= lower(q.x)))
       ORDER BY lower(q.x)
    LOOP
      INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
      VALUES (v_emp, extract(year FROM r.ds)::integer, r.ds, r.de, public.fn_zile_lucratoare(r.ds, r.de), v_natalia, 'depusa', 'reconciliere',
              'Angajatul «' || v_nume || '»' || c_msg) RETURNING id INTO v_id;
      INSERT INTO public.hr_concediu_auto_jurnal (cerere_id, employee_id, data_start, data_sfarsit, actiune, motiv, facut_de)
      VALUES (v_id, v_emp, r.ds, r.de, 'creata', CASE WHEN r.de > r.ds THEN 'perioada' ELSE 'zi' END, v_uid);
      v_create := v_create + 1;
      IF r.de > r.ds THEN v_perioade := v_perioade + 1; END IF;
    END LOOP;

    -- (2) cererile automate nesemnate care nu mai sunt exact o bucata din plan (sau dubluri ale ei) se anuleaza, cu motivul
    IF v_poate_anula THEN
      FOR r IN
        SELECT c.id, c.data_start AS ds, c.data_sfarsit AS de FROM public.hr_cereri_concediu c
         WHERE c.employee_id = v_emp AND c.data_sfarsit >= v_min
           AND public.fn_concediu_auto_modificabila(c.sursa, c.status, c.semnatura_angajat_path, c.semnat_mp_de, c.semnat_mp_la,
                                                    c.semnat_hr_de, c.semnat_hr_la, c.scan_path)
           AND (NOT (daterange(c.data_start, c.data_sfarsit, '[]') = ANY (v_plan))
                OR EXISTS (SELECT 1 FROM public.hr_cereri_concediu d WHERE d.employee_id = c.employee_id AND d.id < c.id
                             AND d.status NOT IN ('respinsa', 'anulata') AND d.data_start = c.data_start AND d.data_sfarsit = c.data_sfarsit))
         ORDER BY c.id
         FOR NO KEY UPDATE OF c
      LOOP
        v_motiv := public.fn_concediu_motiv_anulare(v_emp, r.id, r.ds, r.de, v_plan, v_deschise);
        -- cererile active care acopera acum perioada: bucatile din plan si cererile semnate / scanate / depuse de om
        SELECT array_agg(y.id ORDER BY y.id) INTO v_inloc FROM public.hr_cereri_concediu y
         WHERE y.employee_id = v_emp AND y.id <> r.id AND y.status NOT IN ('respinsa', 'anulata') AND y.data_start <= r.de AND y.data_sfarsit >= r.ds
           AND (daterange(y.data_start, y.data_sfarsit, '[]') = ANY (v_plan)
                OR NOT public.fn_concediu_auto_modificabila(y.sursa, y.status, y.semnatura_angajat_path, y.semnat_mp_de, y.semnat_mp_la,
                                                            y.semnat_hr_de, y.semnat_hr_la, y.scan_path));
        v_text := chr(10) || '[auto] Anulată: ' || CASE v_motiv
            WHEN 'dublura' THEN 'dublură a altei cereri pe aceeași perioadă'
            WHEN 'pontaj_alt_cod' THEN 'în pontaj, o zi din cerere are acum alt cod decât CO'
            WHEN 'co_scos' THEN 'CO a fost scos din pontaj într-o zi a cererii'
            WHEN 'retaiere_luna' THEN 'refăcută pe luni calendaristice'
            WHEN 'consolidare' THEN 'consolidată în cererea pe toată perioada'
            WHEN 'acoperita' THEN 'perioada e acoperită de o cerere semnată, scanată sau depusă de angajat'
            WHEN 'perioada_deschisa' THEN 'perioada de CO nu e încă închisă în pontaj (până la închidere se generează câte o cerere pe zi)'
            ELSE 'perioada cererii nu mai corespunde perioadelor de CO din pontaj' END || '.'
          || CASE WHEN v_inloc IS NULL THEN '' ELSE ' Perioada e acoperită acum de cererea #' || array_to_string(v_inloc, ', #') || '.' END;
        -- CAS: aceeasi stare (inca automata nesemnata) la scriere
        UPDATE public.hr_cereri_concediu c SET status = 'anulata', observatii = coalesce(c.observatii, '') || v_text, updated_at = now()
         WHERE c.id = r.id AND public.fn_concediu_auto_modificabila(c.sursa, c.status, c.semnatura_angajat_path, c.semnat_mp_de, c.semnat_mp_la,
                                                                    c.semnat_hr_de, c.semnat_hr_la, c.scan_path);
        GET DIAGNOSTICS v_n = ROW_COUNT;
        IF v_n = 1 THEN
          INSERT INTO public.hr_concediu_auto_jurnal (cerere_id, employee_id, data_start, data_sfarsit, actiune, motiv, facut_de)
          VALUES (r.id, v_emp, r.ds, r.de, 'anulata', v_motiv, v_uid);
          v_anulate := v_anulate + 1;
        END IF;
      END LOOP;
    END IF;

    -- (3) cererile pe care sistemul NU le modifica (semnate, scanate, depuse de om): zilele lucratoare pontate cu altceva decat CO =
    --     o notificare catre HR, o singura data pe acelasi set de zile (index unic in jurnal)
    FOR r IN
      SELECT c.id, c.data_start AS ds, c.data_sfarsit AS de, array_agg(z.d::date ORDER BY z.d) AS zile
        FROM public.hr_cereri_concediu c
             CROSS JOIN LATERAL generate_series(greatest(c.data_start, v_min)::timestamp, c.data_sfarsit::timestamp, interval '1 day') AS z(d)
       WHERE c.employee_id = v_emp AND c.status NOT IN ('respinsa', 'anulata') AND c.data_sfarsit >= v_min
         AND NOT public.fn_concediu_auto_modificabila(c.sursa, c.status, c.semnatura_angajat_path, c.semnat_mp_de, c.semnat_mp_la,
                                                      c.semnat_hr_de, c.semnat_hr_la, c.scan_path)
         AND public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
         AND EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date AND coalesce(p.norma, '') <> 'CO')
       GROUP BY c.id, c.data_start, c.data_sfarsit
       ORDER BY c.id
    LOOP
      INSERT INTO public.hr_concediu_auto_jurnal (cerere_id, employee_id, data_start, data_sfarsit, actiune, motiv, zile, facut_de)
      VALUES (r.id, v_emp, r.ds, r.de, 'semnalata', 'pontaj_fara_co', r.zile, v_uid)
      ON CONFLICT (cerere_id, motiv, zile, cerere_pereche) WHERE actiune = 'semnalata' DO NOTHING
      RETURNING id INTO v_jid;
      IF v_jid IS NOT NULL THEN
        INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
        VALUES (v_natalia, 'warning', 'HR', '⚠️ Concediu: cerere diferită de pontaj',
                'Cererea #' || r.id || ' (' || v_nume || ', ' || to_char(r.ds, 'DD.MM.YYYY') || '–' || to_char(r.de, 'DD.MM.YYYY')
                || ') nu se mai potrivește cu pontajul: în zilele ' || (SELECT string_agg(to_char(d, 'DD.MM'), ', ' ORDER BY d) FROM unnest(r.zile) AS d)
                || ' pontajul nu mai are CO. Cererea nu se modifică automat (e semnată, scanată sau depusă de angajat): verific-o.', '/hr?tab=concedii');
      END IF;
    END LOOP;

    -- (4) r5: doua cereri ACTIVE suprapuse, ambele pe care sistemul NU le poate anula (semnate, scanate, depuse de om - de ex. o cerere depusa
    --     de angajat in aceeasi clipa cu cea automata, apoi cea automata semnata de MP) = o notificare catre HR, o singura data pe pereche si
    --     pe acelasi set de zile comune (index unic in jurnal). Nimic nu se anuleaza automat: decide omul. (Dupa pasul 2, o cerere automata
    --     nesemnata nu mai poate ramane suprapusa cu una protejata cand exista drept de anulare; fara drept, o repara consolidarea zilnica.)
    FOR r IN
      SELECT a.id AS id_a, b.id AS id_b, b.data_start AS ds, b.data_sfarsit AS de, a.data_start AS ads, a.data_sfarsit AS ade,
             array_agg(z.d::date ORDER BY z.d) AS zile
        FROM public.hr_cereri_concediu a
        JOIN public.hr_cereri_concediu b ON b.employee_id = a.employee_id AND b.id > a.id AND b.status NOT IN ('respinsa', 'anulata')
             AND b.data_start <= a.data_sfarsit AND a.data_start <= b.data_sfarsit
             AND NOT public.fn_concediu_auto_modificabila(b.sursa, b.status, b.semnatura_angajat_path, b.semnat_mp_de, b.semnat_mp_la,
                                                          b.semnat_hr_de, b.semnat_hr_la, b.scan_path)
             CROSS JOIN LATERAL generate_series(greatest(a.data_start, b.data_start)::timestamp, least(a.data_sfarsit, b.data_sfarsit)::timestamp,
                                                interval '1 day') AS z(d)
       WHERE a.employee_id = v_emp AND a.status NOT IN ('respinsa', 'anulata') AND least(a.data_sfarsit, b.data_sfarsit) >= v_min
         AND NOT public.fn_concediu_auto_modificabila(a.sursa, a.status, a.semnatura_angajat_path, a.semnat_mp_de, a.semnat_mp_la,
                                                      a.semnat_hr_de, a.semnat_hr_la, a.scan_path)
       GROUP BY a.id, b.id, b.data_start, b.data_sfarsit, a.data_start, a.data_sfarsit
       ORDER BY a.id, b.id
    LOOP
      INSERT INTO public.hr_concediu_auto_jurnal (cerere_id, cerere_pereche, employee_id, data_start, data_sfarsit, actiune, motiv, zile, facut_de)
      VALUES (r.id_b, r.id_a, v_emp, r.ds, r.de, 'semnalata', 'suprapunere', r.zile, v_uid)
      ON CONFLICT (cerere_id, motiv, zile, cerere_pereche) WHERE actiune = 'semnalata' DO NOTHING
      RETURNING id INTO v_jid;
      IF v_jid IS NOT NULL THEN
        INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
        VALUES (v_natalia, 'warning', 'HR', '⚠️ Concediu: cereri suprapuse',
                'Cererile #' || r.id_a || ' (' || to_char(r.ads, 'DD.MM.YYYY') || '–' || to_char(r.ade, 'DD.MM.YYYY') || ') și #' || r.id_b
                || ' (' || to_char(r.ds, 'DD.MM.YYYY') || '–' || to_char(r.de, 'DD.MM.YYYY') || ') ale lui ' || v_nume
                || ' se suprapun în zilele ' || to_char(r.zile[1], 'DD.MM.YYYY')
                || CASE WHEN cardinality(r.zile) > 1 THEN '–' || to_char(r.zile[cardinality(r.zile)], 'DD.MM.YYYY') ELSE '' END
                || '. Niciuna nu se modifică automat (sunt semnate, scanate sau depuse de angajat): anulează cererea în plus.', '/hr?tab=concedii');
      END IF;
    END LOOP;
  END LOOP;
  IF v_perioade > 0 OR v_anulate > 0 THEN
    INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
    VALUES (v_natalia, 'warning', 'HR', '🌴 Cereri CO cumulate generate',
            ltrim(CASE WHEN v_perioade > 0 THEN v_perioade || ' cerere(i) de concediu generate automat la închiderea perioadelor de CO, câte una pe fiecare lună calendaristică.' ELSE '' END
            || CASE WHEN v_anulate > 0 THEN ' ' || v_anulate || ' cerere(i) automate nesemnate au fost anulate și refăcute după pontaj (motivul e în observațiile fiecăreia).' ELSE '' END)
            || ' Verifică și aprobă.', '/hr?tab=concedii');
  END IF;
  RETURN v_create;
END $function$;

-- --- 5. Stergerea zilelor CO din pontaj reface cererile automate (trigger nou, pe instructiune) --------------------------------------
CREATE FUNCTION public.trg_pontaj_co_corectura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT o.employee_id::integer AS e FROM old_rows o WHERE o.norma = 'CO' ORDER BY 1 LOOP
    BEGIN
      PERFORM public.fn_concediu_consolidare(r.e, NULL);
    EXCEPTION WHEN insufficient_privilege THEN
      -- ca 20270309b: un refuz de drept nu opreste stergerea; refacerea o face consolidarea zilnica / HR (text constant)
      RAISE NOTICE '20270310b: cererile de concediu nu s-au refacut la stergerea din pontaj (refuz de drept)';
    END;
  END LOOP;
  RETURN NULL;
END $fn$;
COMMENT ON FUNCTION public.trg_pontaj_co_corectura() IS 'Pontaj: la stergerea unor zile CO reface cererile automate nesemnate ale angajatilor atinsi (fn_concediu_consolidare). 20270310b';
CREATE TRIGGER trg_pontaj_co_corectura_del AFTER DELETE ON public.pontaj_records REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_pontaj_co_corectura();

-- --- 5b. (r5, L06) Trigger-ul de salvare a pontajului parcurge angajatii CRESCATOR (ordinea comuna) --------------------------------
-- Definitia se reconstruieste din pg_get_functiondef (antetul exact al productiei: semnatura, DEFINER, configuratie), ca 20270309b; corpul
-- = corpul de azi (verificat in preflight, amprenta gazpet.cs_trg_md5) cu O SINGURA inserare dupa "FROM new_rows". Tinta EXECUTE e fixa.
DO $ordine$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_def text; v_tag text; v_cap text; v_nou text; v_tag_nou text; v_k integer;
  c_ins CONSTANT text := ' ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */';
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  IF md5(v_src) IS DISTINCT FROM current_setting('gazpet.cs_trg_md5', true) THEN
    RAISE EXCEPTION '20270310b: trg_pontaj_co_autogen s-a schimbat dupa preflight - nimic schimbat';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  -- delimitatorul ales de pg_get_functiondef: $function$ + "x"-uri pana nu mai apare in corp
  v_k := 0;
  WHILE strpos(v_src, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag := '$function' || repeat('x', v_k) || '$';
  v_cap := left(v_def, length(v_def) - length(v_tag) - length(v_src) - length(v_tag) - 1);
  IF v_def IS DISTINCT FROM v_cap || v_tag || v_src || v_tag || chr(10) OR right(v_cap, 4) IS DISTINCT FROM chr(10) || 'AS '
     OR left(v_cap, length('CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)))
        IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10) THEN
    RAISE EXCEPTION '20270310b: definitia trg_pontaj_co_autogen din catalog nu are forma asteptata (antet / delimitator) - nimic schimbat';
  END IF;
  v_nou := regexp_replace(v_src, '(FROM new_rows)(\s+LOOP)', '\1' || c_ins || '\2');
  IF v_nou = v_src OR replace(v_nou, c_ins, '') IS DISTINCT FROM v_src OR strpos(v_nou, '"') > 0 THEN
    RAISE EXCEPTION '20270310b: inserarea ordinii in trg_pontaj_co_autogen nu a reusit exact o data - nimic schimbat';
  END IF;
  v_k := 0;
  WHILE strpos(v_nou, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag_nou := '$function' || repeat('x', v_k) || '$';
  EXECUTE v_cap || v_tag_nou || v_nou || v_tag_nou;
END $ordine$;

-- --- 6. Soldul de zile CO (citire HR) -------------------------------------------------------------------------------------------
CREATE FUNCTION public.fn_hr_concediu_sold(p_an integer DEFAULT NULL) RETURNS TABLE(angajat_id integer, an integer, drept_zile integer,
  zile_aprobate integer, zile_in_curs integer, zile_co_pontaj integer, zile_co_fara_cerere integer, zile_ramase integer)
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v_an integer := coalesce(p_an, extract(year FROM (now() AT TIME ZONE 'Europe/Bucharest'))::integer);
  v_ian date; v_dec date;
BEGIN
  -- L08 / L18: doar HR / owner (acelasi predicat ca citirea cererilor); altfel refuz explicit, nu o lista goala
  IF auth.uid() IS NULL OR public.fn_concediu_este_hr(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  IF v_an NOT BETWEEN 2000 AND 2100 THEN
    RAISE EXCEPTION 'SOLD_AN_INVALID' USING ERRCODE = 'PT400', HINT = 'Anul trebuie sa fie intre 2000 si 2100.';
  END IF;
  v_ian := make_date(v_an, 1, 1);
  v_dec := make_date(v_an, 12, 31);
  RETURN QUERY
    WITH ang AS (
      SELECT e.id AS e, coalesce(e.co_maxim_zile, 21) AS drept FROM public.employees e WHERE e.active IS TRUE
    ),
    -- zilele lucratoare DISTINCTE acoperite de cererile active ale anului (o zi acoperita de doua cereri se numara o data)
    zc AS (
      SELECT c.employee_id AS e, z.d::date AS d, bool_or(c.status = 'aprobata') AS aprobata
        FROM public.hr_cereri_concediu c
             CROSS JOIN LATERAL generate_series(greatest(c.data_start, v_ian)::timestamp, least(c.data_sfarsit, v_dec)::timestamp, interval '1 day') AS z(d)
       WHERE c.status IN ('depusa', 'aprobata_mp', 'aprobata') AND c.data_start <= v_dec AND c.data_sfarsit >= v_ian
         AND public.fn_zile_lucratoare(z.d::date, z.d::date) = 1
       GROUP BY c.employee_id, z.d
    ),
    zca AS (
      SELECT zc.e, count(*) FILTER (WHERE zc.aprobata)::integer AS aprob, count(*) FILTER (WHERE NOT zc.aprobata)::integer AS curs
        FROM zc GROUP BY zc.e
    ),
    -- zilele lucratoare DISTINCTE cu CO in pontaj
    zpd AS (
      SELECT pr.employee_id::integer AS e, pr.date AS d FROM public.pontaj_records pr
       WHERE pr.norma = 'CO' AND pr.date BETWEEN v_ian AND v_dec AND public.fn_zile_lucratoare(pr.date, pr.date) = 1
       GROUP BY pr.employee_id, pr.date
    ),
    -- r4 (P2): fara cerere = zilele CO din pontaj care NU sunt in multimea zilelor acoperite de o cerere activa (diferenta de multimi, nu de
    -- totaluri: 5 zile CO in iulie fara cerere + 5 zile cerute in august = 5 fara cerere, nu 0)
    zp AS (
      SELECT zpd.e, count(*)::integer AS n,
             count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM zc WHERE zc.e = zpd.e AND zc.d = zpd.d))::integer AS fara
        FROM zpd GROUP BY zpd.e
    )
    SELECT a.e, v_an, a.drept, coalesce(zca.aprob, 0), coalesce(zca.curs, 0), coalesce(zp.n, 0), coalesce(zp.fara, 0),
           a.drept - coalesce(zca.aprob, 0) - coalesce(zca.curs, 0)
      FROM ang a LEFT JOIN zca ON zca.e = a.e LEFT JOIN zp ON zp.e = a.e
     ORDER BY a.e;
END $fn$;
COMMENT ON FUNCTION public.fn_hr_concediu_sold(integer) IS
  'HR concedii: soldul de zile CO pe angajat activ si an (drept = employees.co_maxim_zile, implicit 21; aprobate / in curs din cereri, zile lucratoare distincte; CO din pontaj; CO din pontaj fara cerere activa). Fara report din anii trecuti. Doar HR / owner. 20270310b';

-- --- 7. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_concediu_auto_modificabila(text, text, text, uuid, timestamptz, uuid, timestamptz, text),
  public.fn_concediu_motiv_anulare(integer, bigint, date, date, daterange[], daterange[]),
  public.fn_concediu_plan_auto(integer, date), public.trg_pontaj_co_corectura(), public.fn_hr_concediu_sold(integer)
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_hr_concediu_sold(integer) TO authenticated;

-- --- 8. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  v_j oid := to_regclass('public.hr_concediu_auto_jurnal');
  v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_dupa text[]; v_ts text;
  c_ins CONSTANT text := ' ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */';
BEGIN
  -- (r5, L06) trigger-ul de salvare: corpul = cel de dinainte + inserarea ordinii, EXACT o data, in bucla pe new_rows; invelisul 20270309b
  --   la inceput, fara ghilimele duble; atributele (OID, proprietar, DEFINER, configuratie, ACL, comentariu) si trigger-ele lui neschimbate
  SELECT p.prosrc INTO v_ts FROM pg_proc p WHERE p.oid = v_t;
  IF v_ts IS NULL OR md5(replace(v_ts, c_ins, '')) IS DISTINCT FROM current_setting('gazpet.cs_trg_md5', true)
     OR length(v_ts) - length(replace(v_ts, c_ins, '')) <> length(c_ins)
     OR (SELECT count(*) FROM regexp_matches(v_ts, 'FROM new_rows ORDER BY employee_id /\* 20270310b L06:[^*]*\*/\s+LOOP', 'g')) <> 1
     OR strpos(v_ts, '"') > 0 OR left(v_ts, 22) IS DISTINCT FROM chr(10) || '-- 20270309b inceput:' THEN
    RAISE EXCEPTION '20270310b post: corpul trg_pontaj_co_autogen nu e cel de dinainte + ordinea buclei';
  END IF;
  IF (SELECT md5(concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_t)
       IS DISTINCT FROM current_setting('gazpet.cs_trg_atribute', true)
     OR (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':'
      || t.tgtype::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_t)
       IS DISTINCT FROM current_setting('gazpet.cs_trg_triggere', true) THEN
    RAISE EXCEPTION '20270310b post: atributele / trigger-ele trg_pontaj_co_autogen s-au schimbat';
  END IF;
  -- consolidarea: corpul nou (marcaj, fara ghilimele duble), aceleasi atribute (OID, proprietar, DEFINER, cale, ACL, comentariu, semnatura)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_c AND strpos(p.prosrc, '"') = 0
                   AND left(p.prosrc, 13) = chr(10) || '-- 20270310b') THEN
    RAISE EXCEPTION '20270310b post: corpul nou al fn_concediu_consolidare';
  END IF;
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'),
      pg_get_function_arguments(p.oid), pg_get_function_result(p.oid))
      FROM pg_proc p WHERE p.oid = v_c) IS DISTINCT FROM current_setting('gazpet.cs_atribute', true) THEN
    RAISE EXCEPTION '20270310b post: atributele fn_concediu_consolidare s-au schimbat';
  END IF;
  -- functiile noi: proprietar postgres, cale fixa, INVOKER (in afara trigger-ului), drepturile exacte (non-proprietar)
  IF (SELECT string_agg(p.proname || ':' || l.lanname || ':' || p.provolatile::text || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner) || ':'
          || coalesce((p.proconfig = ARRAY['search_path=public, pg_temp'])::text, '-') || ':'
          || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ';' ORDER BY a.grantee, a.privilege_type)
               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee <> p.proowner), '-'), ',' ORDER BY p.proname COLLATE "C")
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
       WHERE p.oid IN (to_regprocedure('public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)'),
                       to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])'),
                       to_regprocedure('public.fn_concediu_plan_auto(integer,date)'), to_regprocedure('public.trg_pontaj_co_corectura()'),
                       to_regprocedure('public.fn_hr_concediu_sold(integer)')))
     IS DISTINCT FROM 'fn_concediu_auto_modificabila:sql:i:false:postgres:true:-,'
       || 'fn_concediu_motiv_anulare:sql:s:false:postgres:true:-,'
       || 'fn_concediu_plan_auto:sql:s:false:postgres:true:-,'
       || 'fn_hr_concediu_sold:plpgsql:s:false:postgres:true:authenticated=EXECUTE,'
       || 'trg_pontaj_co_corectura:plpgsql:v:true:postgres:true:-' THEN
    RAISE EXCEPTION '20270310b post: functiile noi nu au atributele / drepturile asteptate';
  END IF;
  -- trigger-ele de pe pontaj_records care pornesc generarea: cele doua de azi + stergerea, active
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal
         AND t.tgfoid IN (to_regprocedure('public.trg_pontaj_co_autogen()'), to_regprocedure('public.trg_pontaj_co_corectura()')))
     IS DISTINCT FROM 'trg_pontaj_co_autogen_ins:4:O:trg_pontaj_co_autogen(),trg_pontaj_co_autogen_upd:16:O:trg_pontaj_co_autogen(),'
       || 'trg_pontaj_co_corectura_del:8:O:trg_pontaj_co_corectura()' THEN
    RAISE EXCEPTION '20270310b post: trigger-ele de pe pontaj_records nu sunt cele asteptate';
  END IF;
  -- lista COMPLETA de pe pontaj_records = cea din preflight + trigger-ul nou (AFTER STATEMENT DELETE, tgtype 8), nimic altceva
  IF (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'tg_pontaj_warn_diurna_retroactiv:fn_pontaj_warn_diurna_retroactiv():29,'
       || 'trg_pontaj_co_autogen_ins:trg_pontaj_co_autogen():4,trg_pontaj_co_autogen_upd:trg_pontaj_co_autogen():16,'
       || 'trg_pontaj_co_corectura_del:trg_pontaj_co_corectura():8' THEN
    RAISE EXCEPTION '20270310b post: lista trigger-elor de pe pontaj_records nu e cea asteptata';
  END IF;
  -- trigger-ul de diurna si functia lui: amprenta identica cu cea din preflight
  IF (SELECT concat_ws('|', t.oid, t.tgenabled::text, t.tgtype, pg_get_triggerdef(t.oid), p.oid, md5(p.prosrc),
      p.prosecdef, pg_get_userbyid(p.proowner), coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), p.provolatile::text)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.pontaj_records'::regclass AND t.tgname = 'tg_pontaj_warn_diurna_retroactiv' AND NOT t.tgisinternal)
     IS DISTINCT FROM nullif(current_setting('gazpet.cs_diurna', true), '') THEN
    RAISE EXCEPTION '20270310b post: trigger-ul de diurna s-a schimbat';
  END IF;
  -- jurnalul: RLS activ, o politica de citire, drepturile exacte (non-proprietar), cele doua trigger-e append-only
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_j)
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text, ',') FROM pg_policy p WHERE p.polrelid = v_j)
        IS DISTINCT FROM 'hcaj_sel_hr:r:{authenticated}'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ';' ORDER BY a.grantee, a.privilege_type) FROM pg_class c
           CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = v_j AND a.grantee <> c.relowner)
        IS DISTINCT FROM 'authenticated=SELECT'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ';' ORDER BY a.grantee, a.privilege_type) FROM pg_class c
           CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('S', c.relowner))) a
          WHERE c.oid = to_regclass('public.hr_concediu_auto_jurnal_id_seq') AND a.grantee <> c.relowner) IS NOT NULL
     OR (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgrelid = v_j AND NOT t.tgisinternal)
        IS DISTINCT FROM 'hcaj_doar_adaugare:fn_concediu_jurnal_doar_adaugare(),hcaj_fara_golire:fn_concediu_jurnal_doar_adaugare()' THEN
    RAISE EXCEPTION '20270310b post: jurnalul automat nu are RLS / politica / drepturile / trigger-ele asteptate';
  END IF;
  -- portile portalului: identice (teren nu primeste nimic nou)
  v_dupa := public.fn_portal_porti_lipsa_co();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.cs_porti_inainte', true) THEN
    RAISE EXCEPTION '20270310b post: poarta co difera de cea dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  -- nimic altceva schimbat in public: functii (corp + atribute), trigger-e, tabele (ACL, RLS, proprietar), politici
  IF (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM v_c AND p.oid IS DISTINCT FROM v_t
          AND p.proname NOT IN ('fn_concediu_auto_modificabila', 'fn_concediu_motiv_anulare', 'fn_concediu_plan_auto', 'fn_hr_concediu_sold', 'trg_pontaj_co_corectura'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
          AND c.relname <> 'hr_concediu_auto_jurnal' AND t.tgname <> 'trg_pontaj_co_corectura_del')
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_id_seq', 'hr_concediu_auto_jurnal_pkey', 'ix_hcaj_cerere', 'ux_hcaj_semnalata'))
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> 'hr_concediu_auto_jurnal'), '-') IS DISTINCT FROM current_setting('gazpet.cs_alte', true) THEN
    RAISE EXCEPTION '20270310b post: alte functii / trigger-e / tabele / politici din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310b_concedii_pe_luni_sold:' || txid_current() THEN
    RAISE EXCEPTION '20270310b: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.cs_porti_inainte', '', true);
  PERFORM set_config('gazpet.cs_atribute', '', true);
  PERFORM set_config('gazpet.cs_diurna', '', true);
  PERFORM set_config('gazpet.cs_alte', '', true);
  PERFORM set_config('gazpet.cs_trg_md5', '', true);
  PERFORM set_config('gazpet.cs_trg_atribute', '', true);
  PERFORM set_config('gazpet.cs_trg_triggere', '', true);
END $post$;
