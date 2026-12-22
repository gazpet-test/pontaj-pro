-- Version 20270310200001. NEAPLICAT. Revenirea migrarii 20270310b_concedii_pe_luni_sold (runner: scripts/livrare_migrare.sh, marcajul legat de txid).
-- Ce face (o tranzactie): repune fn_concediu_consolidare EXACT cu corpul de dinainte (VERBATIM, acelasi OID, proprietar, DEFINER, search_path,
--   ACL, comentariu), sterge trigger-ul trg_pontaj_co_corectura_del si functiile noi (trg_pontaj_co_corectura, fn_hr_concediu_sold,
--   fn_concediu_plan_auto, fn_concediu_motiv_anulare, fn_concediu_auto_modificabila). Jurnalul automat: GOL = sters; cu randuri = pastrat redenumit
--   hr_concediu_auto_jurnal_arh_20270310b (aceleasi RLS / politica / trigger-e append-only), ca istoricul sa nu se piarda.
--   (r5) public.trg_pontaj_co_autogen(): scoate EXACT inserarea ordinii puse de migrare (" ORDER BY employee_id /* 20270310b L06 ... */"),
--   corpul revine octet cu octet la cel invelit de 20270309b (amprenta din antetul lui se potriveste din nou, deci si revenirea 20270309b
--   ramane posibila DUPA aceasta); acelasi OID, proprietar, DEFINER, configuratie, ACL, comentariu, aceleasi trigger-e.
-- Refuza (nimic schimbat) daca: migrarea nu e aplicata; corpul / atributele consolidarii difera de cele puse de 20270310b; functiile noi,
--   trigger-ele de pe pontaj sau jurnalul nu mai sunt cum le-a lasat migrarea; arhiva jurnalului exista deja (o revenire anterioara).
-- NU sterge si NU repune cererile create / anulate intre timp: sunt cereri obisnuite (le trateaza HR); jurnalul (arhiva) le arata pe fiecare.
-- ATENTIE la ordine: intai ecranul vechi (fara panoul Sold zile, care cheama fn_hr_concediu_sold), apoi revenirea BD.
-- Ordinea lock-urilor: pontaj_records (ACCESS EXCLUSIVE: DROP TRIGGER; scurt), hr_cereri_concediu (SHARE UPDATE EXCLUSIVE), apoi jurnalul
--   (ACCESS EXCLUSIVE: verificarea randurilor si stergerea / redenumirea).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310b_concedii_pe_luni_sold_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270310b revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270310b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270310b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$ BEGIN
  IF to_regclass('public.hr_concediu_auto_jurnal') IS NULL OR to_regprocedure('public.trg_pontaj_co_corectura()') IS NULL
     OR to_regprocedure('public.fn_concediu_plan_auto(integer,date)') IS NULL OR to_regprocedure('public.fn_hr_concediu_sold(integer)') IS NULL
     OR to_regprocedure('public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)') IS NULL
     OR to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])') IS NULL
     OR to_regprocedure('public.fn_concediu_consolidare(integer,date)') IS NULL OR to_regclass('public.pontaj_records') IS NULL
     OR to_regclass('public.hr_cereri_concediu') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NULL
     OR coalesce((SELECT strpos(p.prosrc, ' ORDER BY employee_id /* 20270310b L06:') FROM pg_proc p
                   WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')), 0) = 0 THEN
    RAISE EXCEPTION '20270310b revenire: migrarea nu e aplicata (lipsesc obiectele ei) - nimic schimbat';
  END IF;
  IF to_regclass('public.hr_concediu_auto_jurnal_arh_20270310b') IS NOT NULL THEN
    RAISE EXCEPTION '20270310b revenire: arhiva jurnalului exista deja (revenire anterioara) - mutati-o inainte; nimic schimbat';
  END IF;
END $stare$;

LOCK TABLE public.pontaj_records IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.hr_cereri_concediu IN SHARE UPDATE EXCLUSIVE MODE;
LOCK TABLE public.hr_concediu_auto_jurnal IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  v_j oid := to_regclass('public.hr_concediu_auto_jurnal');
  v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_ts text; v_vechi text; v_a integer; v_b integer; v_int text;
  -- (r5) inserarea pusa de migrare si corpul interior de dinainte (spatii normalizate), ca preflight-ul migrarii
  c_ins CONSTANT text := ' ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */';
  c_trg_interior CONSTANT text := 'DECLARE r record; BEGIN FOR r IN SELECT DISTINCT employee_id FROM new_rows LOOP '
    || 'PERFORM public.fn_concediu_consolidare(r.employee_id, NULL); END LOOP; RETURN NULL; END';
  c_m1 CONSTANT text := '  -- 20270309b corpul anterior:' || chr(10);
  c_m2 CONSTANT text := '  -- 20270309b sfarsitul corpului anterior' || chr(10);
  -- C_PRE inceput
  -- corpul pus de 20270310b, VERBATIM (orice schimbare dupa aplicare = refuz)
  c_corp_nou CONSTANT text := $nou$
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
END $nou$;
  -- C_PRE sfarsit
BEGIN
  IF (SELECT replace(p.prosrc, chr(13), '') FROM pg_proc p WHERE p.oid = v_c) IS DISTINCT FROM c_corp_nou THEN
    RAISE EXCEPTION '20270310b revenire: corpul fn_concediu_consolidare nu mai e cel pus de 20270310b (md5 %) - nimic schimbat',
      (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_c);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_c AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND l.lanname = 'plpgsql'
                    AND p.proconfig = ARRAY['search_path=public, pg_temp']
                    AND pg_get_function_arguments(p.oid) = 'p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date') THEN
    RAISE EXCEPTION '20270310b revenire: atributele fn_concediu_consolidare s-au schimbat dupa aplicare - nimic schimbat';
  END IF;
  -- functiile noi: exact cum le-a lasat migrarea (aceeasi expresie ca postconditia ei)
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
    RAISE EXCEPTION '20270310b revenire: functiile noi s-au schimbat dupa aplicare - nimic schimbat';
  END IF;
  -- trigger-ele: cele doua de azi + stergerea; trigger-ul de stergere e folosit doar pe pontaj_records
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal
         AND t.tgfoid IN (to_regprocedure('public.trg_pontaj_co_autogen()'), to_regprocedure('public.trg_pontaj_co_corectura()')))
     IS DISTINCT FROM 'trg_pontaj_co_autogen_ins:4:O:trg_pontaj_co_autogen(),trg_pontaj_co_autogen_upd:16:O:trg_pontaj_co_autogen(),'
       || 'trg_pontaj_co_corectura_del:8:O:trg_pontaj_co_corectura()'
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.trg_pontaj_co_corectura()')) <> 1 THEN
    RAISE EXCEPTION '20270310b revenire: trigger-ele de pe pontaj_records s-au schimbat dupa aplicare - nimic schimbat';
  END IF;
  -- lista COMPLETA de pe pontaj_records = cea lasata de migrare (diurna AFTER ROW 29, generarea 4 / 16, stergerea 8), nume : functie : tgtype
  IF (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'tg_pontaj_warn_diurna_retroactiv:fn_pontaj_warn_diurna_retroactiv():29,'
       || 'trg_pontaj_co_autogen_ins:trg_pontaj_co_autogen():4,trg_pontaj_co_autogen_upd:trg_pontaj_co_autogen():16,'
       || 'trg_pontaj_co_corectura_del:trg_pontaj_co_corectura():8' THEN
    RAISE EXCEPTION '20270310b revenire: trigger-ele de pe pontaj_records nu sunt cele lasate de migrare (%) - nimic schimbat',
      (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text, ',' ORDER BY t.tgname COLLATE "C")
         FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal);
  END IF;
  -- trigger-ul de diurna ramane NEATINS: amprenta completa inainte, comparata dupa DROP TRIGGER
  PERFORM set_config('gazpet.cs_rev_diurna', (SELECT concat_ws('|', t.oid, t.tgenabled::text, t.tgtype, pg_get_triggerdef(t.oid), p.oid, md5(p.prosrc),
      p.prosecdef, pg_get_userbyid(p.proowner), coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), p.provolatile::text)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.pontaj_records'::regclass AND t.tgname = 'tg_pontaj_warn_diurna_retroactiv' AND NOT t.tgisinternal), true);
  -- jurnalul: cele doua trigger-e append-only, o politica (forma migrarii)
  IF (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgrelid = v_j AND NOT t.tgisinternal)
       IS DISTINCT FROM 'hcaj_doar_adaugare:fn_concediu_jurnal_doar_adaugare(),hcaj_fara_golire:fn_concediu_jurnal_doar_adaugare()'
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text, ',') FROM pg_policy p WHERE p.polrelid = v_j)
        IS DISTINCT FROM 'hcaj_sel_hr:r:{authenticated}'
     OR to_regclass('public.hr_concediu_auto_jurnal_id_seq') IS NULL OR to_regclass('public.hr_concediu_auto_jurnal_pkey') IS NULL
     OR to_regclass('public.ix_hcaj_cerere') IS NULL OR to_regclass('public.ux_hcaj_semnalata') IS NULL THEN
    RAISE EXCEPTION '20270310b revenire: jurnalul automat nu mai e in forma migrarii - nimic schimbat';
  END IF;
  -- nimic nu mai depinde de obiectele care se sterg (vederi, alte functii SQL cu corp atomic, alte trigger-e)
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
               AND d.refobjid IN (to_regprocedure('public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)'),
                                  to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])'),
                                  to_regprocedure('public.fn_concediu_plan_auto(integer,date)'), to_regprocedure('public.fn_hr_concediu_sold(integer)'))) THEN
    RAISE EXCEPTION '20270310b revenire: alte obiecte depind de functiile noi - nimic schimbat';
  END IF;
  -- (r5) trg_pontaj_co_autogen: inserarea EXACT o data; fara ea, corpul = invelisul 20270309b cu corpul interior revizuit (amprenta din
  --   antetul 20270309b se potriveste) -> scoaterea inserarii reface corpul de dinainte octet cu octet
  SELECT p.prosrc INTO v_ts FROM pg_proc p WHERE p.oid = v_t;
  v_vechi := replace(v_ts, c_ins, '');
  v_a := strpos(v_vechi, c_m1);
  v_b := strpos(v_vechi, c_m2);
  IF v_ts IS NULL OR length(v_ts) - length(v_vechi) <> length(c_ins) OR strpos(v_ts, '"') > 0
     OR left(v_ts, 22) IS DISTINCT FROM chr(10) || '-- 20270309b inceput:' OR strpos(v_vechi, '20270310b') > 0
     OR v_a = 0 OR v_b <= v_a OR strpos(substr(v_vechi, v_a + 1), c_m1) > 0 OR strpos(substr(v_vechi, v_b + 1), c_m2) > 0 THEN
    RAISE EXCEPTION '20270310b revenire: trg_pontaj_co_autogen nu mai e in forma lasata de migrare - nimic schimbat';
  END IF;
  v_int := substr(v_vechi, v_a + length(c_m1), v_b - v_a - length(c_m1));
  v_int := CASE WHEN right(v_int, 3) = chr(10) || ';' || chr(10) THEN left(v_int, length(v_int) - 3)
                WHEN right(v_int, 1) = chr(10) THEN left(v_int, length(v_int) - 1) END;
  IF v_int IS NULL OR md5(v_int) IS DISTINCT FROM substring(v_vechi FROM '-- Amprente la aplicare: corp ([0-9a-f]{32}) atribute ')
     OR regexp_replace(btrim(v_int, ' ' || chr(9) || chr(10) || chr(13)), '\s+', ' ', 'g') IS DISTINCT FROM c_trg_interior THEN
    RAISE EXCEPTION '20270310b revenire: corpul interior al trg_pontaj_co_autogen nu e cel de dinainte + ordinea - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.cs_rev_trg_vechi', md5(v_vechi), true);
  PERFORM set_config('gazpet.cs_rev_trg_atribute', (SELECT md5(concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_t), true);
  PERFORM set_config('gazpet.cs_rev_trg_triggere', (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':'
      || t.tgtype::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_t), true);
  -- fotografia INAINTE
  PERFORM set_config('gazpet.cs_rev_porti', coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.cs_rev_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'),
      pg_get_function_arguments(p.oid), pg_get_function_result(p.oid))
      FROM pg_proc p WHERE p.oid = v_c), true);
  PERFORM set_config('gazpet.cs_rev_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM v_c AND p.oid IS DISTINCT FROM v_t
          AND p.proname NOT IN ('fn_concediu_auto_modificabila', 'fn_concediu_motiv_anulare', 'fn_concediu_plan_auto', 'fn_hr_concediu_sold', 'trg_pontaj_co_corectura'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_arh_20270310b') AND t.tgname <> 'trg_pontaj_co_corectura_del')
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_id_seq', 'hr_concediu_auto_jurnal_pkey', 'ix_hcaj_cerere', 'ux_hcaj_semnalata',
                                'hr_concediu_auto_jurnal_arh_20270310b', 'hr_concediu_auto_jurnal_arh_20270310b_id_seq', 'hr_concediu_auto_jurnal_arh_20270310b_pkey',
                                'ix_hcaj_arh_20270310b_cerere', 'ux_hcaj_arh_20270310b_semnalata'))
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_arh_20270310b')), '-'), true);
END $pre$;

-- --- 1. Consolidarea: corpul de dinainte, VERBATIM (pg_get_functiondef al clonei, 10.11 / 13.11.2026) -------------------------------
CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
END $function$;

-- --- 1b. (r5) trg_pontaj_co_autogen: corpul de dinainte (fara inserarea ordinii), definitia reconstruita din pg_get_functiondef ---------
DO $ordine$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_def text; v_tag text; v_cap text; v_nou text; v_tag_nou text; v_k integer;
  c_ins CONSTANT text := ' ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */';
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_nou := replace(v_src, c_ins, '');
  IF md5(v_nou) IS DISTINCT FROM current_setting('gazpet.cs_rev_trg_vechi', true) OR length(v_src) - length(v_nou) <> length(c_ins) THEN
    RAISE EXCEPTION '20270310b revenire: trg_pontaj_co_autogen s-a schimbat dupa verificare - nimic schimbat';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_k := 0;
  WHILE strpos(v_src, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag := '$function' || repeat('x', v_k) || '$';
  v_cap := left(v_def, length(v_def) - length(v_tag) - length(v_src) - length(v_tag) - 1);
  IF v_def IS DISTINCT FROM v_cap || v_tag || v_src || v_tag || chr(10) OR right(v_cap, 4) IS DISTINCT FROM chr(10) || 'AS '
     OR left(v_cap, length('CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)))
        IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10) THEN
    RAISE EXCEPTION '20270310b revenire: definitia trg_pontaj_co_autogen din catalog nu are forma asteptata - nimic schimbat';
  END IF;
  v_k := 0;
  WHILE strpos(v_nou, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag_nou := '$function' || repeat('x', v_k) || '$';
  EXECUTE v_cap || v_tag_nou || v_nou || v_tag_nou;
END $ordine$;

-- --- 2. Obiectele noi ---------------------------------------------------------------------------------------------------------
DROP TRIGGER trg_pontaj_co_corectura_del ON public.pontaj_records;
DROP FUNCTION public.trg_pontaj_co_corectura();
DROP FUNCTION public.fn_hr_concediu_sold(integer);
DROP FUNCTION public.fn_concediu_plan_auto(integer, date);
DROP FUNCTION public.fn_concediu_motiv_anulare(integer, bigint, date, date, daterange[], daterange[]);
DROP FUNCTION public.fn_concediu_auto_modificabila(text, text, text, uuid, timestamptz, uuid, timestamptz, text);

-- --- 3. Jurnalul automat: gol = sters; cu randuri = pastrat redenumit (lock-ul ACCESS EXCLUSIVE e luat mai sus, inaintea numararii) -----
DO $jurnal$
BEGIN
  IF EXISTS (SELECT 1 FROM public.hr_concediu_auto_jurnal) THEN
    ALTER TABLE public.hr_concediu_auto_jurnal RENAME TO hr_concediu_auto_jurnal_arh_20270310b;
    ALTER INDEX public.hr_concediu_auto_jurnal_pkey RENAME TO hr_concediu_auto_jurnal_arh_20270310b_pkey;
    ALTER INDEX public.ix_hcaj_cerere RENAME TO ix_hcaj_arh_20270310b_cerere;
    ALTER INDEX public.ux_hcaj_semnalata RENAME TO ux_hcaj_arh_20270310b_semnalata;
    ALTER SEQUENCE public.hr_concediu_auto_jurnal_id_seq RENAME TO hr_concediu_auto_jurnal_arh_20270310b_id_seq;
    COMMENT ON TABLE public.hr_concediu_auto_jurnal_arh_20270310b IS 'HR concedii: ARHIVA jurnalului actiunilor automate (revenirea 20270310b). Append-only, citire HR.';
    RAISE NOTICE '20270310b revenire: jurnalul automat are randuri, pastrat ca hr_concediu_auto_jurnal_arh_20270310b';
  ELSE
    DROP TABLE public.hr_concediu_auto_jurnal;
  END IF;
END $jurnal$;

-- --- 4. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_dupa text[];
  -- C_POST inceput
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
  -- C_POST sfarsit
BEGIN
  IF (SELECT replace(p.prosrc, chr(13), '') FROM pg_proc p WHERE p.oid = v_c) IS DISTINCT FROM c_corp_vechi THEN
    RAISE EXCEPTION '20270310b revenire post: corpul fn_concediu_consolidare nu e cel de dinainte';
  END IF;
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'),
      pg_get_function_arguments(p.oid), pg_get_function_result(p.oid))
      FROM pg_proc p WHERE p.oid = v_c) IS DISTINCT FROM current_setting('gazpet.cs_rev_atribute', true) THEN
    RAISE EXCEPTION '20270310b revenire post: atributele fn_concediu_consolidare s-au schimbat';
  END IF;
  IF to_regprocedure('public.trg_pontaj_co_corectura()') IS NOT NULL OR to_regprocedure('public.fn_hr_concediu_sold(integer)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_plan_auto(integer,date)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])') IS NOT NULL
     OR to_regclass('public.hr_concediu_auto_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND t.tgname = 'trg_pontaj_co_corectura_del') THEN
    RAISE EXCEPTION '20270310b revenire post: obiectele noi nu au fost scoase';
  END IF;
  -- (r5) trigger-ul de salvare: corpul de dinainte (fara ordinea pusa de migrare), aceleasi atribute si trigger-e
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = v_t) IS DISTINCT FROM current_setting('gazpet.cs_rev_trg_vechi', true)
     OR (SELECT strpos(p.prosrc, '20270310b') FROM pg_proc p WHERE p.oid = v_t) <> 0
     OR (SELECT md5(concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_t)
       IS DISTINCT FROM current_setting('gazpet.cs_rev_trg_atribute', true)
     OR (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':'
      || t.tgtype::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_t)
       IS DISTINCT FROM current_setting('gazpet.cs_rev_trg_triggere', true) THEN
    RAISE EXCEPTION '20270310b revenire post: trg_pontaj_co_autogen nu e cel de dinainte (corp / atribute / trigger-e)';
  END IF;
  -- pontaj_records: exact trigger-ele de dinaintea migrarii; diurna neatinsa (aceeasi amprenta completa)
  IF (SELECT string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype::text || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal AND t.tgname <> 'tg_pontaj_warn_diurna_retroactiv')
     IS DISTINCT FROM 'trg_pontaj_co_autogen_ins:trg_pontaj_co_autogen():4:O,trg_pontaj_co_autogen_upd:trg_pontaj_co_autogen():16:O'
     OR (SELECT concat_ws('|', t.oid, t.tgenabled::text, t.tgtype, pg_get_triggerdef(t.oid), p.oid, md5(p.prosrc),
      p.prosecdef, pg_get_userbyid(p.proowner), coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), p.provolatile::text)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.pontaj_records'::regclass AND t.tgname = 'tg_pontaj_warn_diurna_retroactiv' AND NOT t.tgisinternal)
     IS DISTINCT FROM nullif(current_setting('gazpet.cs_rev_diurna', true), '') THEN
    RAISE EXCEPTION '20270310b revenire post: trigger-ele de pe pontaj_records nu sunt cele de dinainte / diurna s-a schimbat';
  END IF;
  -- arhiva (daca exista): RLS activ, politica de citire HR, trigger-ele append-only
  IF to_regclass('public.hr_concediu_auto_jurnal_arh_20270310b') IS NOT NULL
     AND (NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.hr_concediu_auto_jurnal_arh_20270310b'))
          OR (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.hr_concediu_auto_jurnal_arh_20270310b') AND NOT t.tgisinternal) <> 2
          OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.hr_concediu_auto_jurnal_arh_20270310b')) <> 1) THEN
    RAISE EXCEPTION '20270310b revenire post: arhiva jurnalului nu are RLS / politica / trigger-ele';
  END IF;
  v_dupa := public.fn_portal_porti_lipsa_co();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.cs_rev_porti', true) THEN
    RAISE EXCEPTION '20270310b revenire post: poarta co difera de cea dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  IF (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM v_c AND p.oid IS DISTINCT FROM v_t
          AND p.proname NOT IN ('fn_concediu_auto_modificabila', 'fn_concediu_motiv_anulare', 'fn_concediu_plan_auto', 'fn_hr_concediu_sold', 'trg_pontaj_co_corectura'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_arh_20270310b') AND t.tgname <> 'trg_pontaj_co_corectura_del')
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_id_seq', 'hr_concediu_auto_jurnal_pkey', 'ix_hcaj_cerere', 'ux_hcaj_semnalata',
                                'hr_concediu_auto_jurnal_arh_20270310b', 'hr_concediu_auto_jurnal_arh_20270310b_id_seq', 'hr_concediu_auto_jurnal_arh_20270310b_pkey',
                                'ix_hcaj_arh_20270310b_cerere', 'ux_hcaj_arh_20270310b_semnalata'))
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace AND c.relname NOT IN ('hr_concediu_auto_jurnal', 'hr_concediu_auto_jurnal_arh_20270310b')), '-')
     IS DISTINCT FROM current_setting('gazpet.cs_rev_alte', true) THEN
    RAISE EXCEPTION '20270310b revenire post: alte functii / trigger-e / tabele / politici din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310b_concedii_pe_luni_sold_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270310b revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.cs_rev_porti', '', true);
  PERFORM set_config('gazpet.cs_rev_atribute', '', true);
  PERFORM set_config('gazpet.cs_rev_diurna', '', true);
  PERFORM set_config('gazpet.cs_rev_alte', '', true);
  PERFORM set_config('gazpet.cs_rev_trg_vechi', '', true);
  PERFORM set_config('gazpet.cs_rev_trg_atribute', '', true);
  PERFORM set_config('gazpet.cs_rev_trg_triggere', '', true);
END $post$;
