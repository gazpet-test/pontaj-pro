-- DRY 20270122a_ctc_carte_schelet: se ruleaza DUPA 20270122a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_carte_schelet_local.mjs). Nimic nu ramane scris.
-- Conturi si proiecte SINTETICE (fara date reale): u_ed = modulul ctc editor, u_vw = modulul ctc viewer, u_ni = niciun modul, u_cx = modulul sintetic
--   'ctcx' (nume asemanator, nu e ctc; inregistrat in app_modules doar in tranzactie) + modulul real 'executie'. Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse: request.jwt.claim.sub si request.jwt.claims),
--   verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS. Cartile DRY se creeaza ca postgres (fixtura), pe proiecte DRY.
--   t_drept    viewer / editor vad profilul (60 pozitii transgaz v1), u_ni / u_cx / u_fl (doar steagul vechi) vad 0 randuri si 0 in view si primesc 42501
--              la RPC; u_fl vede totusi cartea in ctc_carti; anon = 42501 la SELECT; paritatea fn_ctc_drept(false) = fn_ctc_autorizatii_drept() (20261222b);
--   t_config   v1 din setari valide; identica = 23505; v2 cu schimbare -> v1 inlocuita; view-ul da exact 1 rand; valoare / cheie lipsa / cheie in plus /
--              numerotare incompleta / volume fara conducta / versiune de profil inexistenta / motiv gol = 22023; viewer = 42501; carte inexistenta = 42501;
--              DELETE = 23514; scriere fara cont logat = 42501; configuratia imuabila (motiv, reactivare) = 23514; proiectul cartii cu schelet inghetat
--              (UPDATE direct = 23514), cartea fara schelet se muta;
--   t_unitati  fara configuratie = 23514; tronson cu interval ok; configuratia care scoate un volum cu unitati active = 23514; acelasi cod activ = 23505;
--              tronson fara_km = 23514; robinet fara_km ok; segmente valide ok / suprapuse / chei straine / chei lipsa / text / negative / obiect = 23514;
--              tronson_id al altui proiect = 23514; tronson_id bun ok; volum in afara configuratiei = 23514; retragere -> retrasa (retrasa_de / retrasa_la
--              puse de server), a doua retragere = 23514, acelasi cod din nou ok; DELETE / UPDATE de identitate (chiar ca postgres) = 23514; viewer = 42501;
--   t_pccvi    randuri salvate (extras / confirmat); confirmarea cu randuri extrase = 23514; dupa confirmare stare 'confirmat'; schimbarea unui rand ->
--              'schimbat'; reconfirmare -> 'confirmat'; separatorul mutat intre campuri / piesa scoasa = 'schimbat' (amprenta structurata); carte fara
--              randuri = 'lipsa'; u_ni nu vede randurile; DELETE = 23514; confirmarea fara cont logat = 42501, mutata pe alta carte = 23514.
-- FIXTURI: coloanele si constrangerile sunt cele ale PRODUCTIEI (dumpul schemei clonei), nu ale scheletului PGlite: user_module_access.module → app_modules(key),
--   access_level in (admin, editor, viewer), profiles.id → auth.users, profiles.role explicit (implicitul 'manager' pica CHECK-ul), executie_proiecte.cod_intern
--   NOT NULL UNIQUE, executie_tronsoane UNIQUE (proiect_id, cod). Proba de clona 01.12.2026 a picat pe FK-ul modulului ('ctcx' neinregistrat); scheletul
--   PGlite 20270122a are acum aceleasi constrangeri (comparate exact cu lista scrisa de mana), iar proba locala ruleaza si fixtura veche (trebuie sa pice).
--   Daca pe clona apare alta constrangere, se completeaza doar blocul FIXTURI + scheletul + lista.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; v_p1 bigint; v_p2 bigint; v_p3 bigint; v_t1 bigint; v_t2 bigint; v_t3 bigint; v_c1 bigint; v_c2 bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270122a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270122a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_config_noua(bigint, bigint, jsonb, text)') IS NULL OR to_regclass('public.ctc_profil_pozitii') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270122a nu e aplicata (RPC-urile / tabelele lipsesc)';
  END IF;
  -- modulele: user_module_access.module → app_modules(key) (FK pe productie, user_module_access_module_fk). 'ctc' si 'executie' exista pe productie
  -- (ON CONFLICT = nimic scris); 'ctcx' e un modul SINTETIC cu nume asemanator lui ctc, inregistrat in app_modules doar in aceasta tranzactie (ROLLBACK),
  -- ca FK-ul sa fie respectat, nu ocolit: u_cx are 'ctcx' (prinde un predicat pe prefix, LIKE 'ctc%') SI modulul real 'executie' (un modul strain real);
  -- niciunul nu da dreptul CTC
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true),
    ('ctcx', NULL, 'DRY S0 modul strain', true, false)
    ON CONFLICT (key) DO NOTHING;
  -- u_fl = DOAR steagul vechi can_access_ctc (fara modul): vede cartile din 20260930h, dar nu scheletul (declarat in migrare)
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000121a1'::uuid, 'ctc', 'editor'), ('f0000000-0000-4000-8000-0000000121a2'::uuid, 'ctc', 'viewer'),
                                       ('f0000000-0000-4000-8000-0000000121a3'::uuid, NULL, NULL), ('f0000000-0000-4000-8000-0000000121a4'::uuid, 'ctcx', 'admin'),
                                       ('f0000000-0000-4000-8000-0000000121a5'::uuid, NULL, NULL)) v LOOP
    -- productia: profiles.id → auth.users(id); profiles.role NOT NULL cu implicitul 'manager', care NU trece profiles_role_chk → rolul se da explicit
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    -- conturile cu modul primesc și steagul vechi can_access_ctc (20260930h): un responsabil CTC real le are pe amândouă, iar view-ul
    -- (security_invoker peste ctc_carti) dă rânduri doar cu steagul; fără el, verificările pe view ar fi NULL (vacue) — vezi t_pccvi
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc) VALUES (u, false, 'teren', coalesce(m, '') = 'ctc' OR u ='f0000000-0000-4000-8000-0000000121a5'::uuid)
      ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN
      INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n);
    END IF;
  END LOOP;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f0000000-0000-4000-8000-0000000121a4'::uuid, 'executie', 'admin');
  -- productia: executie_proiecte.cod_intern NOT NULL UNIQUE (fara implicit), nume NOT NULL
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S0A-P1', 'DRY S0 PROIECT UNU') RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S0A-P2', 'DRY S0 PROIECT DOI') RETURNING id INTO v_p2;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S0A-P3', 'DRY S0 PROIECT TREI (fara carte)') RETURNING id INTO v_p3;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-T1') RETURNING id INTO v_t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-T2') RETURNING id INTO v_t2;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p2, 'DRY-T9') RETURNING id INTO v_t3;
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S0 carte unu') RETURNING id INTO v_c1;
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S0 carte doi') RETURNING id INTO v_c2;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true); PERFORM set_config('dry.p3', v_p3::text, true);
  PERFORM set_config('dry.t1', v_t1::text, true); PERFORM set_config('dry.t2', v_t2::text, true); PERFORM set_config('dry.t9', v_t3::text, true);
  PERFORM set_config('dry.c1', v_c1::text, true); PERFORM set_config('dry.c2', v_c2::text, true);
END $fix$;
CREATE FUNCTION pg_temp.rd_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.rd_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000121a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000121a2'
                WHEN 'cx' THEN 'f0000000-0000-4000-8000-0000000121a4' WHEN 'fl' THEN 'f0000000-0000-4000-8000-0000000121a5' ELSE 'f0000000-0000-4000-8000-0000000121a3' END::uuid $f$;
-- devine contul k (rolul authenticated, ambele surse JWT), verificat; înapoi la postgres cu rd_postgres()
CREATE FUNCTION pg_temp.rd_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.rd_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.rd_u(k)
     OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'rd_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.rd_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'rd_postgres: rol %', current_user; END IF;
END $f$;
-- setările Transgaz (S0-1 / S0-2), scrise de mână; un câmp se poate suprascrie cu p_schimba
CREATE FUNCTION pg_temp.rd_setari(p_schimba jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object(
    'plansa_pvla', 'plansa_unitatii', 'forma_tabel_sudura', 'grupat_pe_echipe', 'locul_probelor', 'intercalate', 'cuplari_dupa_proba_finala', 'da',
    'inchidere_dupa_proba_finala', 'da', 'locul_etalonarilor', 'langa_proba', 'isc_pe_fd', 'dupa_program_avizat', 'informare_autoritati', 'ceruta',
    'pachet_proba', 'cerut', 'pachet_lansare', 'cerut',
    'numerotare', jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum',
                                     'fd_proba', 'registrul_constructorului', 'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie',
                                     'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
    'volume', jsonb_build_array('conducta')) || p_schimba
$f$;
CREATE FUNCTION pg_temp.rd_profil_v1() RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 $f$;
-- așteaptă un cod SQLSTATE la un apel făcut ca contul k (NULL = ca postgres, cu JWT-ul pus de apelant, pe care nu-l atinge); întoarce true dacă a venit exact acel cod
CREATE FUNCTION pg_temp.rd_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_ca(k); END IF;
    EXECUTE sql;
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_postgres(); END IF;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_postgres(); END IF;
    IF v_cod <> cod THEN RAISE EXCEPTION 'rd_refuza: % a dat % (astepta %) la: %', coalesce(k, 'postgres'), v_cod, cod, left(sql, 160); END IF;
    RETURN true;
  END;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.rd_v(text), pg_temp.rd_u(text), pg_temp.rd_ca(text), pg_temp.rd_postgres(), pg_temp.rd_setari(jsonb), pg_temp.rd_profil_v1() TO authenticated;

-- ── t_drept ──
DO $t$
DECLARE v_n integer; k text; v_a boolean; v_b boolean;
BEGIN
  FOREACH k IN ARRAY ARRAY['ed', 'vw'] LOOP
    PERFORM pg_temp.rd_ca(k);
    SELECT count(*) INTO v_n FROM public.ctc_profil_pozitii z JOIN public.ctc_profil_versiuni v ON v.id = z.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
     WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa';
    IF v_n <> 60 THEN RAISE EXCEPTION 't_drept FAIL: % vede % pozitii transgaz v1 (astepta 60)', k, v_n; END IF;
    SELECT count(*) INTO v_n FROM public.ctc_profil_pozitii z WHERE z.obligativitate = 'conditionat' AND z.conditie IS NULL;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_drept FAIL: pozitii conditionate fara conditie'; END IF;
    PERFORM pg_temp.rd_postgres();
  END LOOP;
  FOREACH k IN ARRAY ARRAY['ni', 'cx', 'fl'] LOOP
    PERFORM pg_temp.rd_ca(k);
    SELECT count(*) INTO v_n FROM public.ctc_profil_pozitii;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_drept FAIL: % (fara modulul ctc) vede % pozitii', k, v_n; END IF;
    -- view-ul nu da niciun rand fara dreptul scheletului (nici contul doar cu steagul vechi, care vede cartea in ctc_carti)
    SELECT count(*) INTO v_n FROM public.v_ctc_carte_schelet s;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_drept FAIL: % (fara modulul ctc) vede % randuri in view', k, v_n; END IF;
    PERFORM pg_temp.rd_postgres();
    IF NOT pg_temp.rd_refuza(k, 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), ''dry'')', '42501') THEN
      RAISE EXCEPTION 't_drept FAIL: % (fara modulul ctc) a trecut de RPC', k;
    END IF;
  END LOOP;
  -- contul doar cu steagul vechi vede cartea (politicile 20260930h), dar nu scheletul ei: ecranul ii spune „fara drept”, nu „fara configuratie”
  PERFORM pg_temp.rd_ca('fl');
  SELECT count(*) INTO v_n FROM public.ctc_carti c WHERE c.id = pg_temp.rd_v('c1');
  IF v_n <> 1 THEN RAISE EXCEPTION 't_drept FAIL: contul doar cu steagul vechi nu vede cartea (astepta 1, are %)', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  -- anon: niciun drept pe tabelele noi
  PERFORM set_config('request.jwt.claim.sub', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM 1 FROM public.ctc_profiluri;
    RAISE EXCEPTION 't_drept FAIL: anon citeste ctc_profiluri';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.fn_ctc_drept(false);
    RAISE EXCEPTION 't_drept FAIL: anon executa fn_ctc_drept';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  -- paritatea cu predicatul 20261222b (aceeași regulă de modul la citire), pe toate conturile sintetice
  IF to_regprocedure('public.fn_ctc_autorizatii_drept()') IS NOT NULL THEN
    FOREACH k IN ARRAY ARRAY['ed', 'vw', 'ni', 'cx'] LOOP
      PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
      SELECT public.fn_ctc_drept(false), public.fn_ctc_autorizatii_drept() INTO v_a, v_b;
      IF v_a IS DISTINCT FROM v_b THEN RAISE EXCEPTION 't_drept FAIL: paritate drept citire pe %: fn_ctc_drept % vs fn_ctc_autorizatii_drept %', k, v_a, v_b; END IF;
      IF (k = 'vw' AND public.fn_ctc_drept(true)) OR (k = 'ed' AND NOT public.fn_ctc_drept(true)) THEN RAISE EXCEPTION 't_drept FAIL: dreptul de scriere pe %', k; END IF;
      PERFORM set_config('request.jwt.claim.sub', '', true);
    END LOOP;
  END IF;
  RAISE NOTICE 'DRY 20270122a t_drept OK';
END $t$;

-- ── t_config ──
DO $t$
DECLARE v1 public.ctc_carte_configuratii; v2 public.ctc_carte_configuratii; r record; v_n integer;
BEGIN
  PERFORM pg_temp.rd_ca('ed');
  v1 := public.fn_ctc_config_noua(pg_temp.rd_v('c1'), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), 'configurare initiala (dry)');
  IF v1.versiune <> 1 OR v1.stare <> 'activa' OR v1.creat_de <> pg_temp.rd_u('ed') OR v1.volume <> ARRAY['conducta'] OR v1.numerotare ->> 'fd_proba' <> 'registrul_constructorului' THEN
    RAISE EXCEPTION 't_config FAIL: v1 = %', to_jsonb(v1);
  END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), ''identica'')', '23505') THEN
    RAISE EXCEPTION 't_config FAIL: configuratie identica acceptata';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  v2 := public.fn_ctc_config_noua(pg_temp.rd_v('c1'), pg_temp.rd_profil_v1(), pg_temp.rd_setari('{"locul_probelor": "grupate", "volume": ["conducta", "constructii"]}'::jsonb), 'probele grupate (dry)');
  IF v2.versiune <> 2 OR v2.stare <> 'activa' OR v2.locul_probelor <> 'grupate' OR v2.volume <> ARRAY['conducta', 'constructii'] THEN RAISE EXCEPTION 't_config FAIL: v2 = %', to_jsonb(v2); END IF;
  SELECT count(*) INTO v_n FROM public.ctc_carte_configuratii k WHERE k.carte_id = pg_temp.rd_v('c1') AND k.stare = 'activa';
  IF v_n <> 1 THEN RAISE EXCEPTION 't_config FAIL: % configuratii active', v_n; END IF;
  SELECT k.* INTO v1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = pg_temp.rd_v('c1') AND k.versiune = 1;
  IF v1.stare <> 'inlocuita' OR v1.inlocuita_la IS NULL THEN RAISE EXCEPTION 't_config FAIL: v1 nu e inlocuita'; END IF;
  -- view-ul dă exact un rând pentru carte (security_invoker: cere citirea cărții; fără rând, verificările de mai jos ar fi NULL = vacue)
  SELECT count(*) INTO v_n FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 1 THEN RAISE EXCEPTION 't_config FAIL: view-ul da % randuri pentru carte (astepta 1)', v_n; END IF;
  SELECT s.* INTO r FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF r.configuratie_versiune IS DISTINCT FROM 2 OR r.profil_cod IS DISTINCT FROM 'transgaz' OR r.profil_versiune IS DISTINCT FROM 1 OR r.setari_necunoscute IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 't_config FAIL: view = %', to_jsonb(r);
  END IF;
  PERFORM pg_temp.rd_postgres();
  -- refuzuri 22023 (nimic scris): valoare din afara listei, cheie lipsa, cheie in plus, numerotare incompleta, volume fara conducta, profil inexistent, motiv gol
  FOR r IN SELECT * FROM (VALUES
      ('valoare in afara listei', $$pg_temp.rd_setari('{"locul_probelor": "oriunde"}'::jsonb)$$),
      ('cheie lipsa', $$pg_temp.rd_setari() - 'isc_pe_fd'$$),
      ('cheie in plus', $$pg_temp.rd_setari('{"culoare": "rosu"}'::jsonb)$$),
      ('numerotare incompleta', $$pg_temp.rd_setari(jsonb_build_object('numerotare', (pg_temp.rd_setari() -> 'numerotare') - 'pvv'))$$),
      ('numerotare cu politica necunoscuta listei', $$pg_temp.rd_setari(jsonb_build_object('numerotare', (pg_temp.rd_setari() -> 'numerotare') || '{"pvv": "la_intamplare"}'::jsonb))$$),
      ('volume fara conducta', $$pg_temp.rd_setari('{"volume": ["constructii"]}'::jsonb)$$),
      ('volume cu dublura', $$pg_temp.rd_setari('{"volume": ["conducta", "conducta"]}'::jsonb)$$),
      ('setari = text', $$'"x"'::jsonb$$)
    ) v(ce, expr) LOOP
    IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), ' || r.expr || ', ''dry'')', '22023') THEN
      RAISE EXCEPTION 't_config FAIL: % acceptat', r.ce;
    END IF;
  END LOOP;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), 999999, pg_temp.rd_setari(), ''dry'')', '22023') THEN RAISE EXCEPTION 't_config FAIL: profil inexistent acceptat'; END IF;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), ''  '')', '22023') THEN RAISE EXCEPTION 't_config FAIL: motiv gol acceptat'; END IF;
  IF NOT pg_temp.rd_refuza('vw', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), pg_temp.rd_setari(''{"isc_pe_fd": "fara_participare"}''::jsonb), ''dry'')', '42501') THEN RAISE EXCEPTION 't_config FAIL: viewer a scris configuratia'; END IF;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(999999, pg_temp.rd_profil_v1(), pg_temp.rd_setari(), ''dry'')', '42501') THEN RAISE EXCEPTION 't_config FAIL: carte inexistenta acceptata'; END IF;
  SELECT count(*) INTO v_n FROM public.ctc_carte_configuratii k WHERE k.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 2 THEN RAISE EXCEPTION 't_config FAIL: % versiuni dupa refuzuri (astepta 2)', v_n; END IF;
  -- viewer citeste configuratiile; u_ni nu
  PERFORM pg_temp.rd_ca('vw');
  SELECT count(*) INTO v_n FROM public.ctc_carte_configuratii k WHERE k.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 2 THEN RAISE EXCEPTION 't_config FAIL: viewer vede % configuratii', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  PERFORM pg_temp.rd_ca('ni');
  SELECT count(*) INTO v_n FROM public.ctc_carte_configuratii k;
  IF v_n <> 0 THEN RAISE EXCEPTION 't_config FAIL: u_ni vede % configuratii', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  -- DELETE refuzat chiar ca postgres (istoricul ramane); configuratia e imuabila (garda), scrierea fara cont logat e refuzata
  IF NOT pg_temp.rd_refuza(NULL, 'DELETE FROM public.ctc_carte_configuratii WHERE carte_id = pg_temp.rd_v(''c1'') AND versiune = 1', '23514') THEN RAISE EXCEPTION 't_config FAIL: DELETE acceptat'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_configuratii SET motiv = ''x'' WHERE carte_id = pg_temp.rd_v(''c1'') AND versiune = 2', '42501') THEN RAISE EXCEPTION 't_config FAIL: scriere fara cont logat acceptata'; END IF;
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u('ed')::text, true);
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_configuratii SET motiv = ''x'' WHERE carte_id = pg_temp.rd_v(''c1'') AND versiune = 2', '23514') THEN RAISE EXCEPTION 't_config FAIL: configuratia s-a modificat'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_configuratii SET stare = ''activa'', inlocuita_la = NULL WHERE carte_id = pg_temp.rd_v(''c1'') AND versiune = 1', '23514') THEN RAISE EXCEPTION 't_config FAIL: versiunea inlocuita reactivata'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- proiectul cartii e inghetat cat are schelet (c1 are configuratie): un UPDATE direct al contului CTC (politicile 20260930h) e refuzat; c2 (fara schelet)
  -- se poate muta pe p3 (proiect fara carte; UNIQUE(proiect_id) din 20260930h) si inapoi
  IF NOT pg_temp.rd_refuza('ed', 'UPDATE public.ctc_carti SET proiect_id = pg_temp.rd_v(''p3'') WHERE id = pg_temp.rd_v(''c1'')', '23514') THEN RAISE EXCEPTION 't_config FAIL: proiectul cartii cu schelet s-a schimbat'; END IF;
  PERFORM pg_temp.rd_ca('ed');
  UPDATE public.ctc_carti SET proiect_id = pg_temp.rd_v('p3') WHERE id = pg_temp.rd_v('c2');
  IF NOT FOUND THEN RAISE EXCEPTION 't_config FAIL: cartea fara schelet nu s-a putut muta'; END IF;
  UPDATE public.ctc_carti SET proiect_id = pg_temp.rd_v('p2') WHERE id = pg_temp.rd_v('c2');
  PERFORM pg_temp.rd_postgres();
  IF (SELECT proiect_id FROM public.ctc_carti WHERE id = pg_temp.rd_v('c1')) IS DISTINCT FROM pg_temp.rd_v('p1') THEN RAISE EXCEPTION 't_config FAIL: proiectul c1 schimbat'; END IF;
  RAISE NOTICE 'DRY 20270122a t_config OK';
END $t$;

-- ── t_unitati ──
DO $t$
DECLARE u1 public.ctc_carte_unitati; u2 public.ctc_carte_unitati; u3 public.ctc_carte_unitati; r record; v_n integer;
BEGIN
  -- cartea doi nu are configuratie: unitatile asteapta
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_unitate_adauga(pg_temp.rd_v(''c2''), ''tronson'', ''T1'', ''Tronsonul 1'', ''conducta'', ''interval_km'', 0, 1000, NULL, NULL, NULL)', '23514') THEN
    RAISE EXCEPTION 't_unitati FAIL: unitate fara configuratie acceptata';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  u1 := public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'tronson', 'T1', 'Tronsonul 1 (dry)', 'conducta', 'interval_km', 0, 12500, NULL, pg_temp.rd_v('t1'), NULL);
  IF u1.stare <> 'activa' OR u1.creat_de <> pg_temp.rd_u('ed') OR u1.pozitie_in_carte <> 'normala' OR u1.tronson_id <> pg_temp.rd_v('t1') OR u1.ordine <> 10 THEN RAISE EXCEPTION 't_unitati FAIL: u1 = %', to_jsonb(u1); END IF;
  u2 := public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'robinet', 'R1', 'Robinetul 1 (dry)', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  u3 := public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'obiect', 'FO', 'Fibra optica (dry)', 'constructii', 'segmente_km', NULL, NULL,
          '[{"de_la_m": 0, "pana_la_m": 500}, {"de_la_m": 500, "pana_la_m": 900}]'::jsonb, NULL, 'bloc_final_cuplare');
  IF u2.ordine <> 20 OR u3.ordine <> 30 OR u3.pozitie_in_carte <> 'bloc_final_cuplare' THEN RAISE EXCEPTION 't_unitati FAIL: ordinea / pozitia (% / %)', u2.ordine, u3.ordine; END IF;
  PERFORM pg_temp.rd_postgres();
  -- volumul constructii are o unitate activa (FO): o configuratie fara el e refuzata (23514), nimic scris
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_config_noua(pg_temp.rd_v(''c1''), pg_temp.rd_profil_v1(), pg_temp.rd_setari(''{"locul_probelor": "grupate"}''::jsonb), ''scot constructii'')', '23514') THEN
    RAISE EXCEPTION 't_unitati FAIL: configuratia a scos un volum cu unitati active';
  END IF;
  SELECT count(*) INTO v_n FROM public.ctc_carte_configuratii k WHERE k.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 2 THEN RAISE EXCEPTION 't_unitati FAIL: % versiuni de configuratie dupa refuz (astepta 2)', v_n; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('acelasi cod activ', $$'tronson', 'T1', 'din nou', 'conducta', 'interval_km', 0, 100, NULL, NULL, NULL$$, '23505'),
      ('tronson fara km', $$'tronson', 'T2', 'x', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL$$, '23514'),
      ('interval cu km inversat', $$'tronson', 'T2', 'x', 'conducta', 'interval_km', 900, 100, NULL, NULL, NULL$$, '23514'),
      ('interval cu segmente', $$'tronson', 'T2', 'x', 'conducta', 'interval_km', 0, 100, '[]'::jsonb, NULL, NULL$$, '23514'),
      ('segmente suprapuse', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": 0, "pana_la_m": 500}, {"de_la_m": 400, "pana_la_m": 900}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu capete egale', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": 5, "pana_la_m": 5}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu cheie straina', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": 0, "pana_la_m": 5, "x": 1}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu alte chei (fara km): NULL-urile nu trec (Jakarinos r1)', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"x": 0, "y": 1}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu o singura cheie', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": 0}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu km ca text', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": "0", "pana_la_m": "5"}]'::jsonb, NULL, NULL$$, '23514'),
      ('segment cu km negativ', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '[{"de_la_m": -5, "pana_la_m": 5}]'::jsonb, NULL, NULL$$, '23514'),
      ('segmente = obiect, nu lista', $$'obiect', 'FO2', 'x', 'conducta', 'segmente_km', NULL, NULL, '{"de_la_m": 0, "pana_la_m": 5}'::jsonb, NULL, NULL$$, '23514'),
      ('tronsonul altui proiect', $$'tronson', 'T2', 'x', 'conducta', 'interval_km', 0, 100, NULL, pg_temp.rd_v('t9'), NULL$$, '23514'),
      ('tronson inexistent', $$'tronson', 'T2', 'x', 'conducta', 'interval_km', 0, 100, NULL, 999999, NULL$$, '23514'),
      ('volum in afara configuratiei', $$'obiect', 'EL', 'x', 'electrice', 'fara_km', NULL, NULL, NULL, NULL, NULL$$, '23514'),
      ('tip necunoscut', $$'camin', 'C1', 'x', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL$$, '23514'),
      ('pozitie necunoscuta', $$'obiect', 'O9', 'x', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, 'la_inceput'$$, '23514'),
      ('cod gol', $$'obiect', '  ', 'x', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL$$, '23514')
    ) v(ce, args, cod) LOOP
    IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_unitate_adauga(pg_temp.rd_v(''c1''), ' || r.args || ')', r.cod) THEN
      RAISE EXCEPTION 't_unitati FAIL: % acceptat', r.ce;
    END IF;
  END LOOP;
  IF NOT pg_temp.rd_refuza('vw', 'SELECT public.fn_ctc_unitate_adauga(pg_temp.rd_v(''c1''), ''robinet'', ''R2'', ''x'', ''conducta'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)', '42501') THEN RAISE EXCEPTION 't_unitati FAIL: viewer a adaugat'; END IF;
  -- tronsonul T2 al aceluiasi proiect, cu interval
  PERFORM pg_temp.rd_ca('ed');
  u2 := public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'etapa_montaj', 'E2', 'Etapa 2 (dry)', 'conducta', 'interval_km', 12500, 20000, NULL, pg_temp.rd_v('t2'), NULL);
  PERFORM pg_temp.rd_postgres();
  -- retragerea: serverul pune retrasa_de / retrasa_la; a doua retragere = refuz; codul se poate refolosi
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_unitate_retrage(' || u1.id || ', '' '')', '22023') THEN RAISE EXCEPTION 't_unitati FAIL: retragere fara motiv acceptata'; END IF;
  IF NOT pg_temp.rd_refuza('vw', 'SELECT public.fn_ctc_unitate_retrage(' || u1.id || ', ''viewer'')', '42501') THEN RAISE EXCEPTION 't_unitati FAIL: viewer a retras'; END IF;
  PERFORM pg_temp.rd_ca('ed');
  u1 := public.fn_ctc_unitate_retrage(u1.id, 'km gresiti (dry)');
  IF u1.stare <> 'retrasa' OR u1.retrasa_de <> pg_temp.rd_u('ed') OR u1.retrasa_la IS NULL OR u1.motiv_retragere <> 'km gresiti (dry)' THEN RAISE EXCEPTION 't_unitati FAIL: retragerea = %', to_jsonb(u1); END IF;
  u3 := public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'tronson', 'T1', 'Tronsonul 1 corectat (dry)', 'conducta', 'interval_km', 0, 12000, NULL, pg_temp.rd_v('t1'), NULL);
  SELECT count(*) INTO v_n FROM public.ctc_carte_unitati u WHERE u.carte_id = pg_temp.rd_v('c1') AND u.stare = 'activa';
  IF v_n <> 4 THEN RAISE EXCEPTION 't_unitati FAIL: % unitati active (astepta 4)', v_n; END IF;
  SELECT s.unitati_active INTO v_n FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_n IS DISTINCT FROM 4 THEN RAISE EXCEPTION 't_unitati FAIL: view unitati_active = %', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_unitate_retrage(' || u1.id || ', ''din nou'')', '23514') THEN RAISE EXCEPTION 't_unitati FAIL: a doua retragere acceptata'; END IF;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_unitate_retrage(999999, ''x'')', '42501') THEN RAISE EXCEPTION 't_unitati FAIL: retragere pe unitate inexistenta fara 42501'; END IF;
  -- identitatea inghetata si fara stergere, chiar ca postgres (proprietarul)
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u('ed')::text, true);
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_unitati SET km_end_m = 13000 WHERE id = ' || u3.id, '23514') THEN RAISE EXCEPTION 't_unitati FAIL: km schimbati pe o unitate'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_unitati SET tronson_id = NULL WHERE id = ' || u3.id, '23514') THEN RAISE EXCEPTION 't_unitati FAIL: tronsonul schimbat pe o unitate'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_unitati SET stare = ''activa'', motiv_retragere = NULL, retrasa_de = NULL, retrasa_la = NULL WHERE id = ' || u1.id, '23514') THEN RAISE EXCEPTION 't_unitati FAIL: unitate retrasa reactivata'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'DELETE FROM public.ctc_carte_unitati WHERE id = ' || u2.id, '23514') THEN RAISE EXCEPTION 't_unitati FAIL: DELETE acceptat'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- fara JWT (sesiune administrativa), scrierea directa e refuzata de garda
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_carte_unitati SET denumire = ''x'' WHERE id = ' || u3.id, '42501') THEN RAISE EXCEPTION 't_unitati FAIL: scriere fara cont logat acceptata'; END IF;
  -- viewer citeste unitatile; u_ni nu
  PERFORM pg_temp.rd_ca('vw');
  SELECT count(*) INTO v_n FROM public.ctc_carte_unitati u WHERE u.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 5 THEN RAISE EXCEPTION 't_unitati FAIL: viewer vede % unitati (astepta 5, cu cea retrasa)', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  PERFORM pg_temp.rd_ca('ni');
  SELECT count(*) INTO v_n FROM public.ctc_carte_unitati u;
  IF v_n <> 0 THEN RAISE EXCEPTION 't_unitati FAIL: u_ni vede % unitati', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  RAISE NOTICE 'DRY 20270122a t_unitati OK';
END $t$;

-- ── t_pccvi ──
DO $t$
DECLARE r1 public.ctc_pccvi_randuri; r2 public.ctc_pccvi_randuri; k public.ctc_pccvi_confirmari; v_stare text; v_n integer; v_amp text;
BEGIN
  PERFORM pg_temp.rd_ca('ed');
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'lipsa' THEN RAISE EXCEPTION 't_pccvi FAIL: fara randuri stare = %', v_stare; END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_pccvi_confirma(pg_temp.rd_v(''c1''), NULL)', '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: confirmare fara randuri acceptata'; END IF;
  PERFORM pg_temp.rd_ca('ed');
  r1 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '3.1', 'faza_determinanta', 'Proba de presiune la rezistenta (dry)', true, 'PV FD + PV proba', 'extras');
  r2 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '2.4', 'control_ndt', 'Control nedistructiv al sudurilor (dry)', false, NULL, 'confirmat');
  IF r1.sursa <> 'manual' OR r1.creat_de <> pg_temp.rd_u('ed') OR r1.actualizat_de <> pg_temp.rd_u('ed') OR r2.piesa_ceruta IS NOT NULL THEN RAISE EXCEPTION 't_pccvi FAIL: randuri = % / %', to_jsonb(r1), to_jsonb(r2); END IF;
  SELECT s.pccvi_stare, s.pccvi_randuri INTO v_stare, v_n FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'neconfirmat' OR v_n IS DISTINCT FROM 2 THEN RAISE EXCEPTION 't_pccvi FAIL: inainte de confirmare stare = %, randuri = %', v_stare, v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_pccvi_confirma(pg_temp.rd_v(''c1''), NULL)', '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: confirmare cu rand extras acceptata'; END IF;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v(''c1''), ''9.9'', ''inventat'', ''x'', false, NULL, ''confirmat'')', '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: tip de cerinta strain acceptat'; END IF;
  IF NOT pg_temp.rd_refuza('ed', 'SELECT public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v(''c1''), ''9.9'', ''alta'', ''x'', false, NULL, ''verificat'')', '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: stare straina acceptata'; END IF;
  IF NOT pg_temp.rd_refuza('vw', 'SELECT public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v(''c1''), ''9.9'', ''alta'', ''x'', false, NULL, ''confirmat'')', '42501') THEN RAISE EXCEPTION 't_pccvi FAIL: viewer a scris PCCVI'; END IF;
  PERFORM pg_temp.rd_ca('ed');
  r1 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '3.1', 'faza_determinanta', 'Proba de presiune la rezistenta (dry)', true, 'PV FD + PV proba', 'confirmat');
  IF r1.stare <> 'confirmat' OR r1.sursa <> 'manual' THEN RAISE EXCEPTION 't_pccvi FAIL: actualizarea randului 3.1'; END IF;
  SELECT count(*) INTO v_n FROM public.ctc_pccvi_randuri r WHERE r.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 2 THEN RAISE EXCEPTION 't_pccvi FAIL: % randuri dupa actualizare (astepta 2)', v_n; END IF;
  k := public.fn_ctc_pccvi_confirma(pg_temp.rd_v('c1'), 'lista completa (dry)');
  v_amp := public.fn_ctc_pccvi_amprenta(pg_temp.rd_v('c1'));
  IF k.nr_randuri <> 2 OR k.confirmat_de <> pg_temp.rd_u('ed') OR k.amprenta IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_pccvi FAIL: confirmarea = % (amprenta %)', to_jsonb(k), v_amp; END IF;
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'confirmat' THEN RAISE EXCEPTION 't_pccvi FAIL: dupa confirmare stare = %', v_stare; END IF;
  -- o schimbare de stare pe un rand (respins) = lista confirmata nu mai e cea de azi
  r2 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '2.4', 'control_ndt', 'Control nedistructiv al sudurilor (dry)', false, NULL, 'respins');
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'schimbat' THEN RAISE EXCEPTION 't_pccvi FAIL: dupa schimbare stare = %', v_stare; END IF;
  k := public.fn_ctc_pccvi_confirma(pg_temp.rd_v('c1'), NULL);
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'confirmat' OR k.observatii IS NOT NULL THEN RAISE EXCEPTION 't_pccvi FAIL: dupa reconfirmare stare = %', v_stare; END IF;
  -- amprenta e structurata: mutarea unui separator dintr-un camp in altul („A|false|B” + „C” vs „A” + „B|false|C”) se vede ca schimbare (Jakarinos r1 P1)
  r1 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '5.1', 'alta', 'A|false|B', false, 'C', 'confirmat');
  k := public.fn_ctc_pccvi_confirma(pg_temp.rd_v('c1'), NULL);
  r1 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '5.1', 'alta', 'A', false, 'B|false|C', 'confirmat');
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'schimbat' THEN RAISE EXCEPTION 't_pccvi FAIL: separatorul mutat intre campuri nu schimba amprenta (stare = %)', v_stare; END IF;
  -- si piesa NULL vs sir gol sunt stari diferite
  k := public.fn_ctc_pccvi_confirma(pg_temp.rd_v('c1'), NULL);
  r1 := public.fn_ctc_pccvi_rand_salveaza(pg_temp.rd_v('c1'), '5.1', 'alta', 'A', false, NULL, 'confirmat');
  SELECT s.pccvi_stare INTO v_stare FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_stare IS DISTINCT FROM 'schimbat' THEN RAISE EXCEPTION 't_pccvi FAIL: piesa scoasa nu schimba amprenta (stare = %)', v_stare; END IF;
  PERFORM pg_temp.rd_postgres();
  -- confirmarea: scrierea directa fara cont logat e refuzata; cu cont, cartea e inghetata
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_pccvi_confirmari SET observatii = ''x'' WHERE carte_id = pg_temp.rd_v(''c1'')', '42501') THEN RAISE EXCEPTION 't_pccvi FAIL: confirmarea scrisa fara cont logat'; END IF;
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u('ed')::text, true);
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_pccvi_confirmari SET carte_id = pg_temp.rd_v(''c2'') WHERE carte_id = pg_temp.rd_v(''c1'')', '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: confirmarea mutata pe alta carte'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- u_ni nu vede randurile si nici view-ul nu-i da cartea
  PERFORM pg_temp.rd_ca('ni');
  SELECT count(*) INTO v_n FROM public.ctc_pccvi_randuri r;
  IF v_n <> 0 THEN RAISE EXCEPTION 't_pccvi FAIL: u_ni vede % randuri PCCVI', v_n; END IF;
  IF public.fn_ctc_pccvi_amprenta(pg_temp.rd_v('c1')) IS NOT NULL THEN RAISE EXCEPTION 't_pccvi FAIL: u_ni primeste amprenta'; END IF;
  SELECT count(*) INTO v_n FROM public.v_ctc_carte_schelet s WHERE s.carte_id = pg_temp.rd_v('c1');
  IF v_n <> 0 THEN RAISE EXCEPTION 't_pccvi FAIL: u_ni vede cartea in view'; END IF;
  PERFORM pg_temp.rd_postgres();
  -- identificatorul inghetat si fara stergere, chiar ca postgres
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u('ed')::text, true);
  IF NOT pg_temp.rd_refuza(NULL, 'UPDATE public.ctc_pccvi_randuri SET identificator = ''3.2'' WHERE id = ' || r1.id, '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: identificator schimbat'; END IF;
  IF NOT pg_temp.rd_refuza(NULL, 'DELETE FROM public.ctc_pccvi_randuri WHERE id = ' || r1.id, '23514') THEN RAISE EXCEPTION 't_pccvi FAIL: DELETE acceptat'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'DRY 20270122a t_pccvi OK';
END $t$;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270122a TOTUL OK'; END $t$;
ROLLBACK;
