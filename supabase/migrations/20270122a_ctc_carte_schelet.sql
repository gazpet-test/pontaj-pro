-- Version 20270122120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270122a_ctc_carte_schelet.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270122a_ctc_carte_schelet.l15.obiecte.tsv. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270122a_ctc_carte_schelet_dryrun.sql. Proba locală: scripts/pglite/test_ctc_carte_schelet_local.mjs.
-- 20270122a_ctc_carte_schelet — CTC S0a: scheletul cărții tehnice generate (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md §1 D2 / D13 / D14 / D15 +
--   S0-1…S0-3, §2, §4 rândul S0, §5 regula comună, §7 profilul Transgaz; contractul: docs/ctc/S0_SCHELET_CARTE.md). Felia S0 e împărțită:
--   S0a (aici) = profilul cărții, configurația cărții pe proiect, unitățile cărții cu tip, PCCVI structurat; S0b (migrare separată, după) =
--   registrul comun al documentelor emise + extinderea surselor din ctc_documente_carte.
-- Ce face (DOAR obiecte noi; nu schimbă nicio coloană, politică sau drept pe tabelele existente ctc_* din 20260930h):
--   1. PROFILUL cărții, versionat (ctc_profiluri → ctc_profil_versiuni → ctc_profil_pozitii): pozițiile cu volum, partea (I / II / III), cod de
--      formular, granularitate, tip (generat / atașat / comun), obligativitate (cerut / condiționat cu condiția ENUMERATĂ / opțional /
--      de_confirmat = „necunoscut” până la confirmarea CTC, §5.18), legătura cu tipul de cerință PCCVI, regula de ordonare (profil / după PVRC-ul
--      părinte / în blocul unității / proba (grupat sau intercalat după configurație; proba pe tot firul deschide blocul final) / blocul final:
--      cuplări, închidere, as-built — §2) și rolurile semnatarilor (D14). Scriere DOAR prin migrare (clienții doar citesc). Seed: profilul
--      'transgaz' v1 (activ) cu pozițiile din §7, confirmate de opisul cărții predate (30.11.2026).
--   2. CONFIGURAȚIA cărții pe proiect (ctc_carte_configuratii), versionată: profilul + versiunea lui, politica de numerotare pe tip de document
--      (S0-1 / S0-2: PVRC + PVLA + PV de probă = serie comună pe proiect × volum; tabel de sudură / buletin VT = numerotare proprie; FD de probă =
--      registrul constructorului; PVV = fără număr; decizie = dezactivat — propunere, nu decizie), regula planșelor PVLA, forma tabelului de
--      sudură, locul probelor, cuplările / piesele de închidere după proba finală, locul certificatelor de etalonare, participarea ISC la FD,
--      informarea autorităților, pachetul de probă / de lansare, volumele. TOATE valorile sunt enumerate — O SINGURĂ definiție a listelor:
--      fn_ctc_config_optiuni() (citită de CHECK-uri, de RPC și de ecran). Valoarea necunoscută e explicită ('necunoscut'), nu lipsă: piesele care
--      depind de ea rămân „necunoscut” (§1 precizări D15). O schimbare = versiune nouă cu motiv, prin fn_ctc_config_noua (versiunea veche rămâne
--      'inlocuita'); o configurație identică cu cea activă = refuz (nu se creează versiuni goale).
--   3. UNITĂȚILE cărții (ctc_carte_unitati): tip (tronson / etapă de montaj / subtraversare / robinet / stație-DN / obiect / porțiune probată),
--      volumul (din configurația activă), localizarea potrivită tipului (interval de km / fără km / segmente de km, CHECK pe formă), legătura
--      OPȚIONALĂ cu executie_tronsoane (tronson_id, verificată de gardă pe același proiect; FĂRĂ FK: un FK ar pune trigger-e interne pe
--      executie_tronsoane, obiect amprentat de porțile Izometrie — docs/izometrie/PORTI_REGULA.md; S0 nu atinge Izometria), poziția în carte
--      ('normala' sau 'bloc_final_cuplare' = sudurile de cuplare de după proba pe tot firul, §2). Identitatea unei unități e înghețată (gardă);
--      o unitate greșită se RETRAGE cu motiv (istoric), nu se șterge; codul rămâne unic doar între unitățile active (L16).
--   4. PCCVI STRUCTURAT (ctc_pccvi_randuri): rândurile programului de control, cu identificatorul din PT, tipul de cerință (lista comună
--      fn_ctc_pccvi_tipuri(), aceeași ca pe pozițiile profilului), descrierea, faza determinantă, piesa cerută; stare extras / confirmat /
--      respins; confirmarea LISTEI (ctc_pccvi_confirmari) poartă amprenta rândurilor la momentul confirmării: orice schimbare ulterioară se
--      vede ('schimbat'), deci „confirmat” nu rămâne în picioare pe altă listă (§5.18: PCCVI lipsă / neconfirmat = cerințe „necunoscute”).
--      Regula de ordonare a pozițiilor: 'profil' (ordinea din profil), 'dupa_parinte' (imediat după piesa părinte: certificatele după PVRC,
--      atestatul după decizie), 'bloc_unitate' (în blocul unității, în ordinea execuției), 'proba' (grupat / intercalat după configurație;
--      proba pe tot firul = ultima probă), 'bloc_final_as_built' (ultima piesă a volumului). Cuplările de după proba finală sunt UNITĂȚI cu
--      pozitie_in_carte = 'bloc_final_cuplare'; piesele de închidere sunt faze PVLA datate după proba finală (regula în S4).
--   5. v_ctc_carte_schelet (security_invoker): pe fiecare carte, configurația activă (cu numărul setărilor necunoscute), unitățile active, starea
--      PCCVI (lipsa / neconfirmat / schimbat / confirmat).
-- Dreptul (O SINGURĂ definiție, fn_ctc_drept(p_scriere); aceeași regulă de modul ca 20261222b fn_ctc_autorizatii_drept și ca intrarea în modul
--   din App.jsx — proba PGlite verifică paritatea celor două la citire): apelantul = auth.uid() (L08), owner sau user_module_access 'ctc' /
--   'ctc.%' cu nivelul editor / admin la scriere (viewer doar la citire). NU folosește profiles.can_access_ctc (steagul din 20260930h, a doua
--   definiție istorică): alinierea tabelelor vechi e o migrare separată. fn_ctc_carte_drept(p_carte, p_scriere) = dreptul + cartea există;
--   refuzul e generic (42501), fără oracol pe existența cărții. Toate scrierile trec prin RPC-uri SECURITY DEFINER (proprietar postgres,
--   search_path fix, EXECUTE doar authenticated): clienții n-au INSERT / UPDATE / DELETE pe niciun tabel nou (L07); provenienta (creat_de,
--   actualizat_de, retrasa_de, confirmat_de) o scrie serverul din auth.uid() (gărzi BEFORE). anon și service_role: niciun drept pe nimic nou.
-- Lock-uri (L01 / L06), în fiecare RPC, ÎNAINTEA oricărei verificări de stare: rândul cărții (ctc_carti FOR UPDATE) → rândurile copil ale ei
--   (configurații / unități / rânduri PCCVI, ORDER BY id). Niciun RPC nu blochează alte tabele (executie_tronsoane doar citit). Migrarea: lock
--   explicit SHARE ROW EXCLUSIVE NOWAIT pe public.ctc_carti (ținta FK-urilor noi; CREATE TABLE … REFERENCES l-ar lua implicit), cu bugetul de
--   1 s de la prima încercare (blocul $lock$); ocupat = 55P03, nimic schimbat.
-- Date: nicio dată existentă nu e atinsă; seed-ul scrie DOAR în tabelele noi (profilul Transgaz v1). ctc_carti nu primește coloane noi.
-- Ștergerea unei cărți (owner, 20260930h) e REFUZATĂ cât timp are configurații / unități / PCCVI (FK fără CASCADE): cartea se închide, nu
--   dispare cu istoricul ei.
-- IZO_PORTI: neatins — obiectele noi sunt ctc_* / fn_ctc_* / v_ctc_*; FK-urile referă doar ctc_carti și tabelele noi; executie_tronsoane e doar
--   citit în gardă (fără FK, fără trigger, fără drept nou); nicio funcție nouă nu are SQL dinamic.
-- Ordinea livrării: (1) această migrare, (2) merge PR-ului de ecran (CTC → „🧱 Schelet carte”). Ecranul înaintea BD-ului arată „încă neactiv”
--   (42P01 / PGRST202), fără scrieri. Revenire: supabase/revenire/20270122a_ctc_carte_schelet_ROLLBACK.sql (refuză cu date de proiect în tabelele noi).
-- Versiunea: 20270122a (renumerotată din 20270121a, 01.12.2026: 20270121a e felia S2b, izometrie_ndt_drept_ctc, APLICATĂ pe producție pe 01.12.2026).
--   S0a vine DUPĂ S2b și o CERE în $pre$ (rubrica ctc_responsabili + fn_ctc_responsabil_adauga / _retrage + fn_sud_drept_buletine, cu amprentele
--   corpurilor din postcondiția 20270121a). Nu atinge nimic din ce a schimbat S2b (fn_sud_*, politicile storage sud_ndt_*, comentariile-ștampilă ale
--   celor 5 fn_izo_porti_*_definitii, rubrica și rândurile ei). Funcțiile fn_ctc_ STRĂINE (existente, neatinse) sunt EXACT 7, după nume: autorizațiile
--   (fn_ctc_autorizatii_drept / _sudori / _ndt, fn_ctc_autorizatie_fisier / _ndt_fisier — 20261222b / 20270111a) și rubrica (fn_ctc_responsabil_adauga /
--   _retrage — 20270121a); verificările de aici pe fn_ctc_% le exclud doar pe ele (lista v_straine), orice altă fn_ctc_% = refuz în $pre$.
--   Amprenta globală L15 v2 „înainte” se citește pe starea DE DUPĂ 20270121a (runnerul o citește în aceeași tranzacție).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
  -- funcțiile fn_ctc_ străine, EXACT după nume (aceeași listă în $post$ și în revenire)
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270122a_ctc_carte_schelet:' || txid_current() THEN
    RAISE EXCEPTION '20270122a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270122a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270122a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270122a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270122a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270111a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270122a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270122a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL OR to_regclass('public.executie_proiecte') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL THEN
    RAISE EXCEPTION '20270122a: lipseste ctc_carti / executie_tronsoane / executie_proiecte / profiles / user_module_access';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND c.relname IN ('ctc_profiluri', 'ctc_profil_versiuni', 'ctc_profil_pozitii', 'ctc_carte_configuratii', 'ctc_carte_unitati',
                                'ctc_pccvi_randuri', 'ctc_pccvi_confirmari', 'v_ctc_carte_schelet'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
                 AND (c.relname LIKE 'ctc\_profil%' OR c.relname LIKE 'ctc\_carte\_%' OR c.relname LIKE 'ctc\_pccvi%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND p.proname IN ('fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_numerotare_valida',
                                   'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_pccvi_tipuri', 'fn_ctc_config_setari_valide',
                                   'fn_ctc_config_noua', 'fn_ctc_unitate_garda', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage',
                                   'fn_ctc_pccvi_garda', 'fn_ctc_pccvi_rand_salveaza', 'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma', 'fn_ctc_refuz_stergere',
                                   'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_config%' OR p.proname LIKE 'fn\_ctc\_unitate%'
                 OR p.proname LIKE 'fn\_ctc\_pccvi%' OR p.proname LIKE 'fn\_ctc\_confirmare%' OR p.proname LIKE 'fn\_ctc\_carti%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_%') THEN
    RAISE EXCEPTION '20270122a: obiectele exista deja (reaplicare)';
  END IF;
  -- 20270121a (CTC S2b) aplicată ÎNAINTE, cu amprentele ei: rubrica (tabel cu RLS) + cele 3 funcții, corpurile = constantele postcondiției 20270121a
  -- (md5 pe prosrc fără CR), limbajul, volatilitatea, DEFINER, calea, proprietarul postgres, EXECUTE doar pentru authenticated
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.ctc_responsabili') AND c.relkind = 'r' AND c.relrowsecurity)
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's'),
          ('public.fn_ctc_responsabil_adauga(integer, date, text)', '404c499b3d3e0382ce23cde019f3d3af', 'plpgsql', 'v'),
          ('public.fn_ctc_responsabil_retrage(bigint, text)', 'fb04c221d35d4fbb693c4022a12b293f', 'plpgsql', 'v')) a(semnatura, amprenta, limbaj, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile IS DISTINCT FROM a.vol OR p.prosecdef IS NOT TRUE
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270122a: 20270121a (CTC S2b: ctc_responsabili, fn_ctc_responsabil_*, fn_sud_drept_buletine) lipseste sau nu are amprentele livrate; S0a se aplica DUPA S2b; nimic schimbat';
  END IF;
  -- în afara obiectelor noi (refuzate mai sus), singurele fn_ctc_% sunt cele 7 străine, după nume (nu după prefix)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270122a: functii fn_ctc_ straine necunoscute (lista exacta: autorizatiile 20261222b / 20270111a + rubrica 20270121a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- coloanele citite de gărzi / RPC-uri / view, cu tipurile acceptate (tabelele vechi sunt create direct în producție: se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'), ('ctc_carti', 'denumire_obiectiv', 'text'), ('ctc_carti', 'status', 'text'),
      ('executie_tronsoane', 'id', 'bigint'), ('executie_tronsoane', 'proiect_id', 'bigint'), ('executie_tronsoane', 'cod', 'text'),
      ('executie_proiecte', 'id', 'bigint|integer'),
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'),
      ('user_module_access', 'profile_id', 'uuid'), ('user_module_access', 'module', 'text|character varying'),
      ('user_module_access', 'access_level', 'text|character varying')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270122a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- cheia primară a cărții e pe id (ținta FK-urilor noi)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_carti'::regclass AND k.contype = 'p'
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'id') THEN
    RAISE EXCEPTION '20270122a: ctc_carti nu are cheia primara pe id';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14): SHARE ROW EXCLUSIVE NOWAIT pe ctc_carti (ținta FK-urilor noi), bugetul 1 s de la
--     PRIMA încercare (șablonul 20270111a); momentul în gazpet.lock_puternic_la pentru LOCK_TINUT. Ocupat peste buget = 55P03, nimic schimbat.
--     Tabelele noi nu au ce bloca; celelalte tabele existente sunt doar citite (lock_timeout 100 ms pentru lock-urile implicite). ──
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270122a: BUGET_LOCK: ctc_carti ocupat; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270122a: BUGET_LOCK: lock-ul pe ctc_carti obtinut abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270122a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea de dinainte (sub lock): trigger-ele ctc_carti sunt cele din 20260930h (nimic de aici nu le atinge; se verifică și după) ──
DO $stare$
DECLARE v_rau text; v_n bigint;
BEGIN
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger
   WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_carti_updated_at' THEN
    RAISE EXCEPTION '20270122a: triggerele ctc_carti difera de 20260930h: %', coalesce(v_rau, '(niciunul)');
  END IF;
  SELECT count(*) INTO v_n FROM public.ctc_carti;
  RAISE NOTICE '20270122a: carti existente (neatinse; primesc configuratie / unitati / PCCVI doar din ecran, dupa): %', v_n;
END $stare$;

-- ─── 2. Dreptul: O SINGURĂ definiție (L19, L08); refuz generic, fără oracol ─────────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_ctc_drept(p_scriere boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT auth.uid() IS NOT NULL AND p_scriere IS NOT NULL
    AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)
         OR EXISTS (SELECT 1 FROM public.user_module_access u
                     WHERE u.profile_id = auth.uid() AND (u.module = 'ctc' OR u.module LIKE 'ctc.%')
                       AND (u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE AND u.access_level = 'viewer'))))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_drept(boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_drept(boolean) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_drept(boolean) IS 'CTC (scheletul cărții): apelantul (auth.uid()) e owner sau are modulul ctc / ctc.* (editor / admin la scriere; viewer doar la citire). Singura definiție a dreptului pe profil / configurație / unități / PCCVI. 20270122a.';

CREATE FUNCTION public.fn_ctc_carte_drept(p_carte bigint, p_scriere boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT p_carte IS NOT NULL AND public.fn_ctc_drept(p_scriere)
    AND EXISTS (SELECT 1 FROM public.ctc_carti c WHERE c.id = p_carte)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_drept(bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_drept(bigint, boolean) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_carte_drept(bigint, boolean) IS 'CTC (scheletul cărții): fn_ctc_drept + cartea există. Folosit de politicile RLS și de RPC-uri. 20270122a.';

-- ─── 3. Listele enumerate: O SINGURĂ definiție pentru CHECK-uri, RPC-uri și ecran ──────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_ctc_config_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'setari', jsonb_build_object(
      'plansa_pvla',                 jsonb_build_array('plansa_unitatii', 'plansele_traseului_dupa_km', 'necunoscut'),
      'forma_tabel_sudura',          jsonb_build_array('grupat_pe_echipe', 'un_rand_pe_sudura', 'necunoscut'),
      'locul_probelor',              jsonb_build_array('grupate', 'intercalate', 'necunoscut'),
      'cuplari_dupa_proba_finala',   jsonb_build_array('da', 'nu', 'necunoscut'),
      'inchidere_dupa_proba_finala', jsonb_build_array('da', 'nu', 'necunoscut'),
      'locul_etalonarilor',          jsonb_build_array('langa_proba', 'o_data_partea_I', 'necunoscut'),
      'isc_pe_fd',                   jsonb_build_array('dupa_program_avizat', 'fara_participare', 'necunoscut'),
      'informare_autoritati',        jsonb_build_array('ceruta', 'neceruta', 'necunoscut'),
      'pachet_proba',                jsonb_build_array('cerut', 'necerut', 'necunoscut'),
      'pachet_lansare',              jsonb_build_array('cerut', 'necerut', 'necunoscut')),
    'numerotare', jsonb_build_object(
      'tipuri',   jsonb_build_array('pvrc', 'pvla', 'pv_proba', 'fd_proba', 'pvv', 'tabel_sudura', 'buletin_vt', 'decizie'),
      'politici', jsonb_build_array('serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar', 'dezactivat', 'necunoscut')),
    'volume', jsonb_build_array('conducta', 'constructii', 'fibra_optica', 'electrice'),
    'unitati', jsonb_build_object(
      'tipuri',     jsonb_build_array('tronson', 'etapa_montaj', 'subtraversare', 'robinet', 'statie_dn', 'obiect', 'portiune_probata'),
      'localizari', jsonb_build_array('interval_km', 'fara_km', 'segmente_km'),
      'pozitii',    jsonb_build_array('normala', 'bloc_final_cuplare')),
    'pccvi_stari', jsonb_build_array('extras', 'confirmat', 'respins'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_config_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_config_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_config_optiuni() IS 'CTC (scheletul cărții): listele enumerate ale configurației (setări, numerotare pe tip de document, volume, unități). Singura definiție; o citesc CHECK-urile, RPC-urile și ecranul. 20270122a.';

CREATE FUNCTION public.fn_ctc_config_valori(p_setare text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_config_optiuni() -> 'setari' -> p_setare)), ARRAY[]::text[])
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_config_valori(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_config_valori(text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_config_valori(text) IS 'CTC (scheletul cărții): valorile permise ale unei setări din fn_ctc_config_optiuni (CHECK-urile coloanelor). 20270122a.';

CREATE FUNCTION public.fn_ctc_pccvi_tipuri() RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT ARRAY['faza_determinanta', 'proba_presiune', 'control_ndt', 'examinare_vizuala', 'verificare_izolatie', 'lucrare_ascunsa', 'receptie_material',
               'trasare', 'calificare_personal', 'procedura_sudare', 'etalonare_aparat', 'documentatie_as_built', 'alta']::text[]
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_tipuri() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_tipuri() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_tipuri() IS 'CTC (scheletul cărții): tipurile de cerință PCCVI, aceleași pe rândurile PCCVI ale cărții și pe pozițiile profilului (legătura §5.18). 20270122a.';

-- numerotarea: un obiect cu EXACT tipurile de document din listă, fiecare cu o politică din listă (necunoscutul e explicit)
CREATE FUNCTION public.fn_ctc_numerotare_valida(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT p IS NOT NULL AND jsonb_typeof(p) = 'object'
    AND NOT EXISTS (SELECT 1 FROM jsonb_each(p) e
                     WHERE NOT (public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri' ? e.key)
                        OR jsonb_typeof(e.value) <> 'string'
                        OR NOT (public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici' ? (e.value #>> '{}')))
    AND (SELECT count(*) FROM jsonb_object_keys(p)) = jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri')
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_numerotare_valida(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_numerotare_valida(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_numerotare_valida(jsonb) IS 'CTC (scheletul cărții): politica de numerotare = obiect cu exact tipurile de document din fn_ctc_config_optiuni, fiecare cu o politică din listă. 20270122a.';

-- volumele: fără dubluri, doar din listă, Conducta mereu
CREATE FUNCTION public.fn_ctc_volume_valide(p text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT p IS NOT NULL AND cardinality(p) >= 1 AND 'conducta' = ANY (p)
    AND NOT EXISTS (SELECT 1 FROM unnest(p) v WHERE v IS NULL OR NOT (public.fn_ctc_config_optiuni() -> 'volume' ? v))
    AND cardinality(p) = (SELECT count(DISTINCT v) FROM unnest(p) v)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_volume_valide(text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_volume_valide(text[]) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_volume_valide(text[]) IS 'CTC (scheletul cărții): volumele cărții = submulțime fără dubluri a listei, cu Conducta mereu. 20270122a.';

-- segmentele de km ale unei unități: listă nevidă de {de_la_m, pana_la_m} (EXACT aceste două chei) întregi ≥ 0, de_la < pana_la, ordonate și fără
-- suprapuneri. Fiecare condiție e scrisă fail-closed (L18): o cheie lipsă dă NULL la jsonb_typeof / ->> și NU trebuie să treacă (Jakarinos r1 P1).
CREATE FUNCTION public.fn_ctc_segmente_valide(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
DECLARE e jsonb; v_de bigint; v_pana bigint; v_prev bigint := -1;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'array' OR jsonb_array_length(p) = 0 OR jsonb_array_length(p) > 200 THEN RETURN false; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p) x LOOP
    IF jsonb_typeof(e) IS DISTINCT FROM 'object'
       OR (SELECT string_agg(k, ',' ORDER BY k COLLATE "C") FROM jsonb_object_keys(e) k) IS DISTINCT FROM 'de_la_m,pana_la_m'
       OR jsonb_typeof(e -> 'de_la_m') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'pana_la_m') IS DISTINCT FROM 'number'
       OR NOT ((e ->> 'de_la_m') ~ '^[0-9]{1,9}$') OR NOT ((e ->> 'pana_la_m') ~ '^[0-9]{1,9}$') THEN
      RETURN false;
    END IF;
    v_de := (e ->> 'de_la_m')::bigint; v_pana := (e ->> 'pana_la_m')::bigint;
    IF v_de IS NULL OR v_pana IS NULL OR v_de >= v_pana OR v_de < v_prev THEN RETURN false; END IF;
    v_prev := v_pana;
  END LOOP;
  RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_segmente_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_segmente_valide(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_segmente_valide(jsonb) IS 'CTC (scheletul cărții): segmentele de km ale unei unități (fibră optică): listă nevidă de {de_la_m, pana_la_m} întregi, ordonate, fără suprapuneri. 20270122a.';

-- setările unei configurații (payload-ul RPC-ului): EXACT cheile setărilor + numerotare + volume, fiecare validă
CREATE FUNCTION public.fn_ctc_config_setari_valide(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT p IS NOT NULL AND jsonb_typeof(p) = 'object'
    AND (SELECT count(*) FROM jsonb_object_keys(p)) = (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) + 2
    AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari') k
                     WHERE jsonb_typeof(p -> k) IS DISTINCT FROM 'string' OR NOT ((p ->> k) = ANY (public.fn_ctc_config_valori(k))))
    AND public.fn_ctc_numerotare_valida(p -> 'numerotare')
    AND jsonb_typeof(p -> 'volume') = 'array'
    AND public.fn_ctc_volume_valide(ARRAY(SELECT jsonb_array_elements_text(p -> 'volume')))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_config_setari_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_config_setari_valide(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_config_setari_valide(jsonb) IS 'CTC (scheletul cărții): payload-ul configurației = exact setările enumerate + numerotare + volume, fiecare din listele fn_ctc_config_optiuni. 20270122a.';

-- ─── 4. Profilul cărții (scriere doar prin migrare) ─────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.ctc_profiluri (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cod       text NOT NULL CHECK (cod ~ '^[a-z][a-z0-9_]{1,39}$'),
  denumire  text NOT NULL CHECK (btrim(denumire) <> ''),
  activ     boolean NOT NULL DEFAULT true,
  creat_la  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_profiluri_cod_uq UNIQUE (cod)
);
COMMENT ON TABLE public.ctc_profiluri IS '[CTC S0] Profilurile cărții tehnice pe tip de beneficiar (D15). Scriere doar prin migrare. 20270122a.';

CREATE TABLE public.ctc_profil_versiuni (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profil_id  bigint NOT NULL REFERENCES public.ctc_profiluri(id),
  versiune   integer NOT NULL CHECK (versiune >= 1),
  stare      text NOT NULL CHECK (stare IN ('ciorna', 'activa', 'retrasa')),
  sursa      text NOT NULL CHECK (btrim(sursa) <> ''),
  creat_la   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_profil_versiuni_uq UNIQUE (profil_id, versiune)
);
COMMENT ON TABLE public.ctc_profil_versiuni IS '[CTC S0] Versiunile unui profil (o schimbare a listei de piese = versiune nouă; cărțile își fixează versiunea în configurație). 20270122a.';

CREATE TABLE public.ctc_profil_pozitii (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profil_versiune_id  bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  cod                 text NOT NULL CHECK (cod ~ '^[a-z0-9][a-z0-9_]{1,59}$'),
  ordine              integer NOT NULL CHECK (ordine > 0),
  volum               text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  partea              text NOT NULL CHECK (partea IN ('I', 'II', 'III')),
  denumire            text NOT NULL CHECK (btrim(denumire) <> ''),
  cod_formular        text CHECK (cod_formular IS NULL OR btrim(cod_formular) <> ''),
  granularitate       text NOT NULL CHECK (granularitate IN ('proiect', 'volum', 'unitate', 'faza', 'lot_examinare', 'sudura', 'proba', 'material', 'laborator', 'persoana', 'aparat')),
  tip                 text NOT NULL CHECK (tip IN ('generat', 'atasat', 'comun')),
  obligativitate      text NOT NULL CHECK (obligativitate IN ('cerut', 'conditionat', 'optional', 'de_confirmat')),
  conditie            text CHECK (conditie IS NULL OR conditie IN ('isc_participa_fd', 'proba_cere_etanseitate', 'pachet_proba_cerut', 'pachet_lansare_cerut',
                                                                  'informare_autoritati_ceruta', 'obiect_foraj', 'ordin_sistare_emis', 'laborator_ndt_extern',
                                                                  'volum_contractat', 'etalonari_in_partea_I', 'etalonari_langa_proba', 'proiect_cere')),
  pccvi_tip_cerinta   text CHECK (pccvi_tip_cerinta IS NULL OR pccvi_tip_cerinta = ANY (public.fn_ctc_pccvi_tipuri())),
  ordonare            text NOT NULL CHECK (ordonare IN ('profil', 'dupa_parinte', 'bloc_unitate', 'proba', 'bloc_final_as_built')),
  roluri_semnatari    text[] NOT NULL DEFAULT '{}' CHECK (roluri_semnatari <@ ARRAY['ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor']::text[]),
  observatii          text,
  CONSTRAINT ctc_profil_pozitii_conditie_ck CHECK ((obligativitate = 'conditionat') = (conditie IS NOT NULL)),
  CONSTRAINT ctc_profil_pozitii_cod_uq UNIQUE (profil_versiune_id, cod),
  CONSTRAINT ctc_profil_pozitii_ordine_uq UNIQUE (profil_versiune_id, ordine)
);
COMMENT ON TABLE public.ctc_profil_pozitii IS '[CTC S0] Pozițiile unei versiuni de profil: volum, partea, cod formular, granularitate, generat / atașat / comun, obligativitate (cerut / condiționat + condiția / opțional / de_confirmat = necunoscut), tipul de cerință PCCVI, regula de ordonare, rolurile semnatarilor (D14). Scriere doar prin migrare. 20270122a.';

-- ─── 5. Configurația cărții pe proiect, versionată (scriere doar prin fn_ctc_config_noua) ─────────────────────────────────────────────────
CREATE TABLE public.ctc_carte_configuratii (
  id                           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id                     bigint NOT NULL REFERENCES public.ctc_carti(id),
  versiune                     integer NOT NULL CHECK (versiune >= 1),
  stare                        text NOT NULL CHECK (stare IN ('activa', 'inlocuita')),
  profil_versiune_id           bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  numerotare                   jsonb NOT NULL CHECK (public.fn_ctc_numerotare_valida(numerotare)),
  plansa_pvla                  text NOT NULL CHECK (plansa_pvla = ANY (public.fn_ctc_config_valori('plansa_pvla'))),
  forma_tabel_sudura           text NOT NULL CHECK (forma_tabel_sudura = ANY (public.fn_ctc_config_valori('forma_tabel_sudura'))),
  locul_probelor               text NOT NULL CHECK (locul_probelor = ANY (public.fn_ctc_config_valori('locul_probelor'))),
  cuplari_dupa_proba_finala    text NOT NULL CHECK (cuplari_dupa_proba_finala = ANY (public.fn_ctc_config_valori('cuplari_dupa_proba_finala'))),
  inchidere_dupa_proba_finala  text NOT NULL CHECK (inchidere_dupa_proba_finala = ANY (public.fn_ctc_config_valori('inchidere_dupa_proba_finala'))),
  locul_etalonarilor           text NOT NULL CHECK (locul_etalonarilor = ANY (public.fn_ctc_config_valori('locul_etalonarilor'))),
  isc_pe_fd                    text NOT NULL CHECK (isc_pe_fd = ANY (public.fn_ctc_config_valori('isc_pe_fd'))),
  informare_autoritati         text NOT NULL CHECK (informare_autoritati = ANY (public.fn_ctc_config_valori('informare_autoritati'))),
  pachet_proba                 text NOT NULL CHECK (pachet_proba = ANY (public.fn_ctc_config_valori('pachet_proba'))),
  pachet_lansare               text NOT NULL CHECK (pachet_lansare = ANY (public.fn_ctc_config_valori('pachet_lansare'))),
  volume                       text[] NOT NULL CHECK (public.fn_ctc_volume_valide(volume)),
  motiv                        text NOT NULL CHECK (btrim(motiv) <> '' AND length(motiv) <= 500),
  creat_de                     uuid NOT NULL,
  creat_la                     timestamptz NOT NULL DEFAULT now(),
  inlocuita_la                 timestamptz,
  CONSTRAINT ctc_carte_configuratii_inlocuita_ck CHECK ((stare = 'inlocuita') = (inlocuita_la IS NOT NULL)),
  CONSTRAINT ctc_carte_configuratii_versiune_uq UNIQUE (carte_id, versiune)
);
CREATE UNIQUE INDEX ctc_carte_configuratii_activa_uq ON public.ctc_carte_configuratii (carte_id) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_carte_configuratii IS '[CTC S0] Configurația cărții pe proiect (D15, S0-1, S0-2): profilul + versiunea lui și setările enumerate; o schimbare = versiune nouă cu motiv, cea veche rămâne inlocuita. Scriere doar prin fn_ctc_config_noua. 20270122a.';

-- ─── 6. Unitățile cărții (scriere doar prin fn_ctc_unitate_adauga / fn_ctc_unitate_retrage; identitate înghețată; fără ștergere) ───────
CREATE TABLE public.ctc_carte_unitati (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id          bigint NOT NULL REFERENCES public.ctc_carti(id),
  tip               text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'unitati' -> 'tipuri' ? tip),
  cod               text NOT NULL CHECK (cod ~ '^[A-Za-z0-9][A-Za-z0-9 ._/+-]{0,39}$'),
  denumire          text NOT NULL CHECK (btrim(denumire) <> '' AND length(denumire) <= 200),
  volum             text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  localizare        text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'unitati' -> 'localizari' ? localizare),
  km_start_m        integer CHECK (km_start_m IS NULL OR km_start_m >= 0),
  km_end_m          integer CHECK (km_end_m IS NULL OR km_end_m >= 0),
  segmente          jsonb,
  tronson_id        bigint,   -- executie_tronsoane.id al aceluiași proiect, verificat de gardă (fără FK: porțile Izometrie)
  pozitie_in_carte  text NOT NULL DEFAULT 'normala' CHECK (public.fn_ctc_config_optiuni() -> 'unitati' -> 'pozitii' ? pozitie_in_carte),
  ordine            integer NOT NULL DEFAULT 0 CHECK (ordine >= 0),
  stare             text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere   text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  creat_de          uuid NOT NULL,
  creat_la          timestamptz NOT NULL DEFAULT now(),
  retrasa_de        uuid,
  retrasa_la        timestamptz,
  CONSTRAINT ctc_carte_unitati_localizare_ck CHECK (
    (localizare = 'interval_km' AND km_start_m IS NOT NULL AND km_end_m IS NOT NULL AND km_start_m <= km_end_m AND segmente IS NULL)
    OR (localizare = 'fara_km' AND km_start_m IS NULL AND km_end_m IS NULL AND segmente IS NULL)
    OR (localizare = 'segmente_km' AND km_start_m IS NULL AND km_end_m IS NULL AND public.fn_ctc_segmente_valide(segmente))),
  CONSTRAINT ctc_carte_unitati_tip_km_ck CHECK (tip NOT IN ('tronson', 'etapa_montaj', 'subtraversare', 'portiune_probata') OR localizare <> 'fara_km'),
  CONSTRAINT ctc_carte_unitati_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL))
);
CREATE UNIQUE INDEX ctc_carte_unitati_cod_uq ON public.ctc_carte_unitati (carte_id, cod) WHERE stare = 'activa';
CREATE INDEX ctc_carte_unitati_carte_ix ON public.ctc_carte_unitati (carte_id, ordine, id);
COMMENT ON TABLE public.ctc_carte_unitati IS '[CTC S0] Unitățile de execuție ale cărții (tronson / etapă de montaj / subtraversare / robinet / stație-DN / obiect / porțiune probată), cu localizarea potrivită tipului și legătura opțională cu executie_tronsoane. Identitate înghețată; retragere cu motiv, fără ștergere. 20270122a.';

-- ─── 7. PCCVI structurat (scriere doar prin fn_ctc_pccvi_rand_salveaza / fn_ctc_pccvi_confirma; fără ștergere) ──────────────────────────
CREATE TABLE public.ctc_pccvi_randuri (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id           bigint NOT NULL REFERENCES public.ctc_carti(id),
  identificator      text NOT NULL CHECK (identificator ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'),
  tip_cerinta        text NOT NULL CHECK (tip_cerinta = ANY (public.fn_ctc_pccvi_tipuri())),
  descriere          text NOT NULL CHECK (btrim(descriere) <> '' AND length(descriere) <= 2000),
  faza_determinanta  boolean NOT NULL DEFAULT false,
  piesa_ceruta       text CHECK (piesa_ceruta IS NULL OR (btrim(piesa_ceruta) <> '' AND length(piesa_ceruta) <= 300)),
  sursa              text NOT NULL CHECK (sursa IN ('pt', 'manual')),
  stare              text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'pccvi_stari' ? stare),
  creat_de           uuid NOT NULL,
  creat_la           timestamptz NOT NULL DEFAULT now(),
  actualizat_de      uuid NOT NULL,
  actualizat_la      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pccvi_randuri_uq UNIQUE (carte_id, identificator)
);
COMMENT ON TABLE public.ctc_pccvi_randuri IS '[CTC S0] Rândurile PCCVI ale cărții (identificatorul din PT, tipul de cerință, descrierea, faza determinantă, piesa cerută), stare extras / confirmat / respins. §5.18. 20270122a.';

CREATE TABLE public.ctc_pccvi_confirmari (
  carte_id      bigint PRIMARY KEY REFERENCES public.ctc_carti(id),
  amprenta      text NOT NULL CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  nr_randuri    integer NOT NULL CHECK (nr_randuri > 0),
  observatii    text CHECK (observatii IS NULL OR length(observatii) <= 1000),
  confirmat_de  uuid NOT NULL,
  confirmat_la  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_pccvi_confirmari IS '[CTC S0] Confirmarea CTC a listei PCCVI a cărții: amprenta rândurilor la confirmare (o schimbare ulterioară = „schimbat”, nu „confirmat”). 20270122a.';

-- ─── 8. Gărzile (L07): provenienta din auth.uid(), identitate înghețată, fără ștergeri; tronsonul pe același proiect ─────────────────────
CREATE FUNCTION public.fn_ctc_unitate_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_tr_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: unitățile cărții se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.stare <> 'activa' OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL OR NEW.motiv_retragere IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o unitate nouă e activă, fără retragere' USING ERRCODE = '23514';
    END IF;
    IF NEW.tronson_id IS NOT NULL THEN
      SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
      SELECT t.proiect_id INTO v_tr_proiect FROM public.executie_tronsoane t WHERE t.id = NEW.tronson_id;
      IF v_proiect IS NULL OR v_tr_proiect IS NULL OR v_tr_proiect <> v_proiect THEN
        RAISE EXCEPTION 'ctc: tronsonul legat nu există sau nu e al proiectului cărții' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: identitatea și proveniența sunt înghețate; se schimbă doar denumirea, ordinea și retragerea (o singură dată)
  IF NEW.carte_id <> OLD.carte_id OR NEW.tip <> OLD.tip OR NEW.cod <> OLD.cod OR NEW.volum <> OLD.volum OR NEW.localizare <> OLD.localizare
     OR NEW.km_start_m IS DISTINCT FROM OLD.km_start_m OR NEW.km_end_m IS DISTINCT FROM OLD.km_end_m OR NEW.segmente IS DISTINCT FROM OLD.segmente
     OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id OR NEW.pozitie_in_carte <> OLD.pozitie_in_carte
     OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'ctc: identitatea unei unități e înghețată (altă localizare = altă unitate; cea greșită se retrage)' USING ERRCODE = '23514';
  END IF;
  IF OLD.stare = 'retrasa' AND (NEW.stare <> 'retrasa' OR NEW.motiv_retragere IS DISTINCT FROM OLD.motiv_retragere
                                 OR NEW.retrasa_de IS DISTINCT FROM OLD.retrasa_de OR NEW.retrasa_la IS DISTINCT FROM OLD.retrasa_la) THEN
    RAISE EXCEPTION 'ctc: o unitate retrasă rămâne retrasă' USING ERRCODE = '23514';
  END IF;
  IF OLD.stare = 'activa' AND NEW.stare = 'retrasa' THEN
    NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_unitate_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_unitate_garda() IS 'CTC (trigger): unitățile cărții — proveniența din auth.uid(), identitate înghețată, retragere o singură dată, tronsonul legat pe proiectul cărții. 20270122a.';
CREATE TRIGGER trg_ctc_unitate_garda BEFORE INSERT OR UPDATE ON public.ctc_carte_unitati FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_unitate_garda();

CREATE FUNCTION public.fn_ctc_pccvi_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: rândurile PCCVI se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
  ELSIF NEW.carte_id <> OLD.carte_id OR NEW.identificator <> OLD.identificator OR NEW.sursa <> OLD.sursa
        OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'ctc: cartea, identificatorul și sursa unui rând PCCVI sunt înghețate' USING ERRCODE = '23514';
  END IF;
  NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pccvi_garda() IS 'CTC (trigger): rândurile PCCVI — proveniența din auth.uid(), cartea / identificatorul / sursa înghețate. 20270122a.';
CREATE TRIGGER trg_ctc_pccvi_garda BEFORE INSERT OR UPDATE ON public.ctc_pccvi_randuri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pccvi_garda();

-- configurațiile: proveniența din auth.uid(); singura schimbare permisă = activa → inlocuita (o dată), prin RPC (Jakarinos r1 P2: gărzi pe toate cele patru tabele)
CREATE FUNCTION public.fn_ctc_config_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: configurațiile cărții se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.stare <> 'activa' OR NEW.inlocuita_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o configurație nouă e activă, fără înlocuire' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'inlocuita_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'inlocuita_la'
     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'inlocuita') THEN
    RAISE EXCEPTION 'ctc: o configurație nu se modifică (schimbarea = versiune nouă); versiunea activă devine doar înlocuită' USING ERRCODE = '23514';
  END IF;
  NEW.inlocuita_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_config_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_config_garda() IS 'CTC (trigger): configurațiile cărții — proveniența din auth.uid(); imuabile, în afara trecerii activa → inlocuita. 20270122a.';
CREATE TRIGGER trg_ctc_config_garda BEFORE INSERT OR UPDATE ON public.ctc_carte_configuratii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_config_garda();

-- confirmările PCCVI: proveniența din auth.uid() (inserare și reconfirmare)
CREATE FUNCTION public.fn_ctc_confirmare_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: confirmarea PCCVI se scrie doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.carte_id <> OLD.carte_id THEN
    RAISE EXCEPTION 'ctc: confirmarea PCCVI nu se mută pe altă carte' USING ERRCODE = '23514';
  END IF;
  NEW.confirmat_de := auth.uid(); NEW.confirmat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_confirmare_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_confirmare_garda() IS 'CTC (trigger): confirmarea PCCVI — proveniența (confirmat_de / confirmat_la) din auth.uid(), cartea înghețată. 20270122a.';
CREATE TRIGGER trg_ctc_confirmare_garda BEFORE INSERT OR UPDATE ON public.ctc_pccvi_confirmari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_confirmare_garda();

-- proiectul cărții e ÎNGHEȚAT cât cartea are schelet (configurații / unități / PCCVI): altfel un UPDATE pe ctc_carti.proiect_id (permis conturilor CTC
-- de politicile 20260930h) ar lăsa unitățile legate de tronsoanele altui proiect (Jakarinos r1 P1). SECURITY DEFINER: citește rândurile scheletului
-- ca proprietar, indiferent de drepturile apelantului (un cont doar cu steagul vechi nu le-ar vedea prin RLS). Un singur trigger NOU pe ctc_carti.
CREATE FUNCTION public.fn_ctc_carti_proiect_inghetat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NEW.proiect_id IS DISTINCT FROM OLD.proiect_id
     AND (EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = OLD.id)
          OR EXISTS (SELECT 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = OLD.id)
          OR EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = OLD.id)
          OR EXISTS (SELECT 1 FROM public.ctc_pccvi_confirmari c WHERE c.carte_id = OLD.id)) THEN
    RAISE EXCEPTION 'ctc: proiectul cărții nu se mai schimbă cât cartea are schelet (configurație / unități / PCCVI)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carti_proiect_inghetat() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_carti_proiect_inghetat() IS 'CTC (trigger pe ctc_carti): proiect_id înghețat cât cartea are configurații / unități / PCCVI (integritatea legăturii unitate → tronson). 20270122a.';
CREATE TRIGGER trg_ctc_carti_proiect_inghetat BEFORE UPDATE OF proiect_id ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_carti_proiect_inghetat();

CREATE FUNCTION public.fn_ctc_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se șterge (istoricul cărții rămâne; unitățile se retrag, rândurile PCCVI se resping)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_refuz_stergere() IS 'CTC (trigger): refuză DELETE / TRUNCATE pe configurații, unități și rânduri PCCVI (istoric). 20270122a.';
CREATE TRIGGER trg_ctc_configuratii_fara_stergere BEFORE DELETE ON public.ctc_carte_configuratii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_refuz_stergere();
CREATE TRIGGER trg_ctc_configuratii_fara_truncate BEFORE TRUNCATE ON public.ctc_carte_configuratii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_refuz_stergere();
CREATE TRIGGER trg_ctc_unitati_fara_stergere BEFORE DELETE ON public.ctc_carte_unitati FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_refuz_stergere();
CREATE TRIGGER trg_ctc_unitati_fara_truncate BEFORE TRUNCATE ON public.ctc_carte_unitati FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_fara_stergere BEFORE DELETE ON public.ctc_pccvi_randuri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_fara_truncate BEFORE TRUNCATE ON public.ctc_pccvi_randuri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_refuz_stergere();

-- ─── 9. RLS + drepturi: clienții doar citesc (authenticated, prin drept); anon / service_role nimic; scrierile doar prin RPC-uri ──────────
ALTER TABLE public.ctc_profiluri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_profil_versiuni ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_profil_pozitii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_carte_configuratii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_carte_unitati ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pccvi_randuri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pccvi_confirmari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_profiluri, public.ctc_profil_versiuni, public.ctc_profil_pozitii, public.ctc_carte_configuratii, public.ctc_carte_unitati,
  public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_profiluri_id_seq, public.ctc_profil_versiuni_id_seq, public.ctc_profil_pozitii_id_seq, public.ctc_carte_configuratii_id_seq,
  public.ctc_carte_unitati_id_seq, public.ctc_pccvi_randuri_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_profiluri, public.ctc_profil_versiuni, public.ctc_profil_pozitii, public.ctc_carte_configuratii, public.ctc_carte_unitati,
  public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari TO authenticated;
CREATE POLICY ctc_profiluri_select ON public.ctc_profiluri FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_profil_versiuni_select ON public.ctc_profil_versiuni FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_profil_pozitii_select ON public.ctc_profil_pozitii FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_carte_configuratii_select ON public.ctc_carte_configuratii FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
CREATE POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
CREATE POLICY ctc_pccvi_randuri_select ON public.ctc_pccvi_randuri FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
CREATE POLICY ctc_pccvi_confirmari_select ON public.ctc_pccvi_confirmari FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));

-- ─── 10. RPC-urile (SECURITY DEFINER, proprietar postgres; lock: cartea FOR UPDATE, apoi copiii ORDER BY id) ─────────────────────────────
-- configurație nouă = versiune nouă; cea activă devine inlocuita; identică = refuz (23505)
CREATE FUNCTION public.fn_ctc_config_noua(p_carte bigint, p_profil_versiune_id bigint, p_setari jsonb, p_motiv text)
RETURNS public.ctc_carte_configuratii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_activa public.ctc_carte_configuratii%ROWTYPE; v_noua public.ctc_carte_configuratii%ROWTYPE;
        v_ver integer; v_volume text[];
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul configurației lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  IF NOT public.fn_ctc_config_setari_valide(p_setari) THEN
    RAISE EXCEPTION 'ctc: setările configurației nu sunt din listele permise (fiecare setare, numerotarea pe tip de document și volumele sunt obligatorii și enumerate)' USING ERRCODE = '22023';
  END IF;
  -- L01: cartea, apoi configurațiile ei
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
                  WHERE v.id = p_profil_versiune_id AND v.stare = 'activa' AND p.activ) THEN
    RAISE EXCEPTION 'ctc: versiunea de profil nu există sau nu e activă' USING ERRCODE = '22023';
  END IF;
  v_volume := ARRAY(SELECT jsonb_array_elements_text(p_setari -> 'volume'));
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte ORDER BY k.id FOR UPDATE;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR SHARE;
  SELECT k.* INTO v_activa FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF FOUND
     AND v_activa.profil_versiune_id = p_profil_versiune_id AND v_activa.numerotare = (p_setari -> 'numerotare')
     AND v_activa.plansa_pvla = (p_setari ->> 'plansa_pvla') AND v_activa.forma_tabel_sudura = (p_setari ->> 'forma_tabel_sudura')
     AND v_activa.locul_probelor = (p_setari ->> 'locul_probelor') AND v_activa.cuplari_dupa_proba_finala = (p_setari ->> 'cuplari_dupa_proba_finala')
     AND v_activa.inchidere_dupa_proba_finala = (p_setari ->> 'inchidere_dupa_proba_finala') AND v_activa.locul_etalonarilor = (p_setari ->> 'locul_etalonarilor')
     AND v_activa.isc_pe_fd = (p_setari ->> 'isc_pe_fd') AND v_activa.informare_autoritati = (p_setari ->> 'informare_autoritati')
     AND v_activa.pachet_proba = (p_setari ->> 'pachet_proba') AND v_activa.pachet_lansare = (p_setari ->> 'pachet_lansare')
     AND v_activa.volume = v_volume THEN
    RAISE EXCEPTION 'ctc: configurația e identică cu versiunea activă %; nu se creează o versiune nouă', v_activa.versiune USING ERRCODE = '23505';
  END IF;
  -- volumele nu se pot scoate cât au unități active (Jakarinos r1 P2): unitatea rămâne în volumul ei; se retrage întâi
  IF EXISTS (SELECT 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume))) THEN
    RAISE EXCEPTION 'ctc: configurația scoate un volum care are unități active (%); unitățile se retrag întâi',
      (SELECT string_agg(DISTINCT u.volum, ', ') FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume)))
      USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(max(k.versiune), 0) + 1 INTO v_ver FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte;
  UPDATE public.ctc_carte_configuratii k SET stare = 'inlocuita', inlocuita_la = now() WHERE k.carte_id = p_carte AND k.stare = 'activa';
  INSERT INTO public.ctc_carte_configuratii (carte_id, versiune, stare, profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor,
      cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, motiv, creat_de)
  VALUES (p_carte, v_ver, 'activa', p_profil_versiune_id, p_setari -> 'numerotare', p_setari ->> 'plansa_pvla', p_setari ->> 'forma_tabel_sudura', p_setari ->> 'locul_probelor',
      p_setari ->> 'cuplari_dupa_proba_finala', p_setari ->> 'inchidere_dupa_proba_finala', p_setari ->> 'locul_etalonarilor', p_setari ->> 'isc_pe_fd',
      p_setari ->> 'informare_autoritati', p_setari ->> 'pachet_proba', p_setari ->> 'pachet_lansare', v_volume, btrim(p_motiv), auth.uid())
  RETURNING * INTO v_noua;
  RETURN v_noua;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_config_noua(bigint, bigint, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_config_noua(bigint, bigint, jsonb, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_config_noua(bigint, bigint, jsonb, text) IS 'CTC (scheletul cărții): versiune nouă de configurație a cărții (setări enumerate + numerotare + volume, cu motiv); cea activă devine inlocuita; identică = 23505; fără drept = 42501. 20270122a.';

-- unitate nouă: volumul din configurația activă; localizarea după tip (CHECK-uri); tronsonul pe proiectul cărții (gardă)
CREATE FUNCTION public.fn_ctc_unitate_adauga(p_carte bigint, p_tip text, p_cod text, p_denumire text, p_volum text, p_localizare text,
                                              p_km_start_m integer, p_km_end_m integer, p_segmente jsonb, p_tronson_id bigint, p_pozitie_in_carte text)
RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_u public.ctc_carte_unitati%ROWTYPE; v_ordine integer;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea unităților' USING ERRCODE = '23514';
  END IF;
  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul nu e în configurația activă a cărții' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR UPDATE;
  SELECT coalesce(max(u.ordine), 0) + 10 INTO v_ordine FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte;
  INSERT INTO public.ctc_carte_unitati (carte_id, tip, cod, denumire, volum, localizare, km_start_m, km_end_m, segmente, tronson_id, pozitie_in_carte, ordine, creat_de)
  VALUES (p_carte, p_tip, btrim(p_cod), btrim(p_denumire), p_volum, p_localizare, p_km_start_m, p_km_end_m, p_segmente, p_tronson_id,
          coalesce(p_pozitie_in_carte, 'normala'), v_ordine, auth.uid())
  RETURNING * INTO v_u;
  RETURN v_u;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text) IS 'CTC (scheletul cărții): unitate nouă a cărții (tip, cod, localizare după tip, volum din configurația activă, tronson opțional pe același proiect, poziția în carte). Cod dublu între unitățile active = 23505; fără drept = 42501. 20270122a.';

CREATE FUNCTION public.fn_ctc_unitate_retrage(p_unitate bigint, p_motiv text) RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_u public.ctc_carte_unitati%ROWTYPE; v_carte bigint;
BEGIN
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  SELECT u.carte_id INTO v_carte FROM public.ctc_carte_unitati u WHERE u.id = p_unitate;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  SELECT u.* INTO v_u FROM public.ctc_carte_unitati u WHERE u.id = p_unitate FOR UPDATE;
  IF v_u.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: unitatea e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_carte_unitati u SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE u.id = p_unitate RETURNING * INTO v_u;
  RETURN v_u;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_unitate_retrage(bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_unitate_retrage(bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_unitate_retrage(bigint, text) IS 'CTC (scheletul cărții): retrage o unitate activă, cu motiv (istoric; nu se șterge). Fără drept = 42501. 20270122a.';

-- rând PCCVI: inserare / actualizare după (carte, identificator); sursa manual la inserare (extragerea din PT = felie separată)
CREATE FUNCTION public.fn_ctc_pccvi_rand_salveaza(p_carte bigint, p_identificator text, p_tip_cerinta text, p_descriere text, p_faza_determinanta boolean,
                                                   p_piesa_ceruta text, p_stare text)
RETURNS public.ctc_pccvi_randuri
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_r public.ctc_pccvi_randuri%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT r.* INTO v_r FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte AND r.identificator = btrim(p_identificator) FOR UPDATE;
  IF FOUND THEN
    UPDATE public.ctc_pccvi_randuri r
       SET tip_cerinta = p_tip_cerinta, descriere = btrim(p_descriere), faza_determinanta = coalesce(p_faza_determinanta, false),
           piesa_ceruta = nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), stare = p_stare
     WHERE r.id = v_r.id RETURNING * INTO v_r;
  ELSE
    INSERT INTO public.ctc_pccvi_randuri (carte_id, identificator, tip_cerinta, descriere, faza_determinanta, piesa_ceruta, sursa, stare, creat_de, actualizat_de)
    VALUES (p_carte, btrim(p_identificator), p_tip_cerinta, btrim(p_descriere), coalesce(p_faza_determinanta, false),
            nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), 'manual', p_stare, auth.uid(), auth.uid())
    RETURNING * INTO v_r;
  END IF;
  RETURN v_r;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text) IS 'CTC (scheletul cărții): rând PCCVI nou sau actualizat (cheia = carte + identificator); tipul din fn_ctc_pccvi_tipuri, starea extras / confirmat / respins. Fără drept = 42501. 20270122a.';

-- amprenta rândurilor PCCVI (O definiție; INVOKER: citirea trece prin RLS — un cont fără drept vede 0 rânduri, deci NULL, nu eroare).
-- Serializare STRUCTURATĂ (jsonb, un tablou pe rând, NULL păstrat ca null): o concatenare cu separator ar fi ambiguă când textul conține separatorul
-- („A|false|B” + „C” ≠ „A” + „B|false|C”, Jakarinos r1 P1).
CREATE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT md5(jsonb_agg(jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta, r.stare)
                       ORDER BY r.identificator COLLATE "C", r.id)::text)
    FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) IS 'CTC (scheletul cărții): md5 al rândurilor PCCVI ale cărții (identificator, tip, descriere, FD, piesă, stare), sub RLS-ul apelantului; NULL fără rânduri. Aceeași definiție la confirmare și în view. 20270122a.';

CREATE FUNCTION public.fn_ctc_pccvi_confirma(p_carte bigint, p_observatii text) RETURNS public.ctc_pccvi_confirmari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_extrase integer; v_amp text; v_k public.ctc_pccvi_confirmari%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_observatii IS NOT NULL AND length(p_observatii) > 1000 THEN RAISE EXCEPTION 'ctc: observațiile depășesc 1000 de caractere' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte ORDER BY r.id FOR UPDATE;
  SELECT count(*), count(*) FILTER (WHERE r.stare = 'extras') INTO v_n, v_extrase FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte;
  IF v_n = 0 THEN RAISE EXCEPTION 'ctc: PCCVI-ul nu are rânduri; nu există ce confirma' USING ERRCODE = '23514'; END IF;
  IF v_extrase > 0 THEN RAISE EXCEPTION 'ctc: % rânduri PCCVI sunt doar extrase (neconfirmate / nerespinse)', v_extrase USING ERRCODE = '23514'; END IF;
  v_amp := public.fn_ctc_pccvi_amprenta(p_carte);
  INSERT INTO public.ctc_pccvi_confirmari (carte_id, amprenta, nr_randuri, observatii, confirmat_de, confirmat_la)
  VALUES (p_carte, v_amp, v_n, nullif(btrim(coalesce(p_observatii, '')), ''), auth.uid(), now())
  ON CONFLICT (carte_id) DO UPDATE SET amprenta = EXCLUDED.amprenta, nr_randuri = EXCLUDED.nr_randuri, observatii = EXCLUDED.observatii,
    confirmat_de = EXCLUDED.confirmat_de, confirmat_la = EXCLUDED.confirmat_la
  RETURNING * INTO v_k;
  RETURN v_k;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_confirma(bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_confirma(bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_confirma(bigint, text) IS 'CTC (scheletul cărții): confirmarea CTC a listei PCCVI (toate rândurile confirmate / respinse, cel puțin unul), cu amprenta rândurilor la confirmare. Fără drept = 42501. 20270122a.';

-- ─── 11. Starea scheletului pe carte (security_invoker: rândurile sub RLS-ul cărții și al tabelelor noi) ──────────────────────────────────
CREATE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS
SELECT c.id AS carte_id,
       k.id AS configuratie_id, k.versiune AS configuratie_versiune, k.creat_la AS configuratie_la,
       pv.id AS profil_versiune_id, pv.versiune AS profil_versiune, p.cod AS profil_cod, p.denumire AS profil_denumire,
       k.volume,
       (CASE WHEN k.id IS NULL THEN NULL ELSE
          (SELECT count(*)::integer FROM unnest(ARRAY[k.plansa_pvla, k.forma_tabel_sudura, k.locul_probelor, k.cuplari_dupa_proba_finala, k.inchidere_dupa_proba_finala,
                                                     k.locul_etalonarilor, k.isc_pe_fd, k.informare_autoritati, k.pachet_proba, k.pachet_lansare]) s WHERE s = 'necunoscut')
          + (SELECT count(*)::integer FROM jsonb_each_text(k.numerotare) n WHERE n.value = 'necunoscut') END) AS setari_necunoscute,
       (SELECT count(*)::integer FROM public.ctc_carte_unitati u WHERE u.carte_id = c.id AND u.stare = 'activa') AS unitati_active,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) AS pccvi_randuri,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id AND r.stare = 'extras') AS pccvi_extrase,
       (CASE WHEN NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) THEN 'lipsa'
             WHEN kc.carte_id IS NULL THEN 'neconfirmat'
             WHEN kc.amprenta IS DISTINCT FROM public.fn_ctc_pccvi_amprenta(c.id) THEN 'schimbat'
             ELSE 'confirmat' END) AS pccvi_stare,
       kc.confirmat_la AS pccvi_confirmat_la
  FROM public.ctc_carti c
  LEFT JOIN public.ctc_carte_configuratii k ON k.carte_id = c.id AND k.stare = 'activa'
  LEFT JOIN public.ctc_profil_versiuni pv ON pv.id = k.profil_versiune_id
  LEFT JOIN public.ctc_profiluri p ON p.id = pv.profil_id
  LEFT JOIN public.ctc_pccvi_confirmari kc ON kc.carte_id = c.id
 -- doar pentru conturile cu dreptul scheletului: un cont doar cu steagul vechi can_access_ctc vede cartea, dar RLS i-ar ascunde configurația și
 -- PCCVI-ul, iar rândul ar minți („fără configurație”, „PCCVI lipsă”) — Jakarinos r1 (a). Fără drept = niciun rând (ecranul spune „fără drept”).
 WHERE public.fn_ctc_drept(false);
REVOKE ALL ON public.v_ctc_carte_schelet FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_ctc_carte_schelet TO authenticated;
COMMENT ON VIEW public.v_ctc_carte_schelet IS '[CTC S0] Pe fiecare carte: configurația activă (profil, versiune, volume, setări necunoscute), unitățile active, starea PCCVI (lipsa / neconfirmat / schimbat / confirmat). security_invoker. 20270122a.';

-- ─── 12. Seed: profilul Transgaz v1 (spec §7, confirmat de opisul cărții predate, 30.11.2026). Nicio dată de proiect. ─────────────────────
-- Semnatarii pe rol (D14): PVRC / PVLA = ctc, sef_santier, diriginte, rte; PVV = sef_santier, controlor; tabel sudură = sef_santier; buletin VT =
-- sef_santier, examinator_vt; tabelul sudorilor = rts; FD probă = proiectant, sef_santier, rte, diriginte (+ isc unde participă); PV probă = ctc,
-- sef_santier, rte, proiectant, diriginte. Rolul 'ctc' corespunde rol_cod 'responsabil_cq' din hr_decizii_tipuri (S9a leagă titularii).
WITH pr AS (
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('transgaz', 'Transgaz — conductă de transport (profil D15)') RETURNING id
), pv AS (
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa)
  SELECT pr.id, 1, 'activa', 'docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md v1.3 §7 (Lot 1 + Bentu, cărți în lucru) + opisul unei cărți predate (30.11.2026)' FROM pr RETURNING id
)
INSERT INTO public.ctc_profil_pozitii (profil_versiune_id, cod, ordine, volum, partea, denumire, cod_formular, granularitate, tip, obligativitate, conditie, pccvi_tip_cerinta, ordonare, roluri_semnatari, observatii)
SELECT pv.id, v.cod, v.ordine, v.volum, v.partea, v.denumire, v.cod_formular, v.granularitate, v.tip, v.oblig, v.conditie, v.pccvi, v.ordonare, v.roluri::text[], v.obs
FROM pv, (VALUES
  -- Partea I — o dată pe proiect (volumul Conductă); borderoul și coperta pe fiecare volum
  ('p1_borderou',                 100, 'conducta', 'I', 'Borderou centralizator (pagina de la–la)',                                   NULL, 'volum',    'generat', 'cerut',        NULL, NULL, 'profil', '{}', 'Coloanele și granularitatea (o poziție pe grup de piese, „Alte date” cu nr. / dată act) rămân de confirmat (§7 pct. 1).'),
  ('p1_coperta',                  110, 'conducta', 'I', 'Copertă „Capitolul B — Cartea tehnică”',                                     NULL, 'volum',    'generat', 'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_autorizatie_construire',   120, 'conducta', 'I', 'Autorizația de construire',                                                  NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', 'Act Transgaz (folderul calitate al lucrării).'),
  ('p1_comunicare_emitent',       130, 'conducta', 'I', 'Comunicarea de începere către emitentul autorizației',                        NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_comunicare_isc',           140, 'conducta', 'I', 'Comunicarea de începere către ISC',                                           NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_raspuns_isc',              150, 'conducta', 'I', 'Răspunsul ISC / programul fazelor determinante avizat',                       NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', 'Din el rezultă setarea isc_pe_fd și participarea ISC pe fiecare FD (S7).'),
  ('p1_pccvi',                    160, 'conducta', 'I', 'Programul de control al calității (PCCVI), extras din PT',                    NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', 'Și lista de control a pieselor cerute (§5.18): rândurile structurate stau în ctc_pccvi_randuri.'),
  ('p1_pv_amplasament',           170, 'conducta', 'I', 'PV predare-primire amplasament și borne de reper (+ coordonate)',             NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_ordin_incepere',           180, 'conducta', 'I', 'Ordinul de începere (cu dirigenții pe domenii)',                              NULL, 'proiect',  'atasat',  'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_ordin_sistare',            190, 'conducta', 'I', 'Ordinul de sistare',                                                          NULL, 'proiect',  'atasat',  'conditionat',  'ordin_sistare_emis', NULL, 'profil', '{}', 'Opis cartea predată (a).'),
  ('p1_ordin_reincepere',         200, 'conducta', 'I', 'Ordinul de reîncepere',                                                       NULL, 'proiect',  'atasat',  'conditionat',  'ordin_sistare_emis', NULL, 'profil', '{}', 'Opis cartea predată (a).'),
  ('p1_certificat_iso',           210, 'conducta', 'I', 'Certificatele ISO ale firmei (cu valabilitate)',                              NULL, 'proiect',  'comun',   'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_autorizatii_anre',         220, 'conducta', 'I', 'Autorizațiile ANRE ale firmei (cu valabilitate)',                             NULL, 'proiect',  'comun',   'cerut',        NULL, NULL, 'profil', '{}', NULL),
  ('p1_autorizatii_laborator',    230, 'conducta', 'I', 'Autorizațiile laboratoarelor NDT care au emis rapoartele',                    NULL, 'laborator','atasat',  'conditionat',  'laborator_ndt_extern', NULL, 'profil', '{}', 'Legate de laboratorul emitent (20270111a).'),
  ('p1_decizie_rte',              240, 'conducta', 'I', 'Decizia de numire RTE (rol + perioadă)',                                      NULL, 'persoana', 'generat', 'cerut',        NULL, 'calificare_personal', 'profil', '{}', 'Șablon HR (hr_decizii); numerotarea deciziilor în registrul comun = propunere (S0b), nu decizie.'),
  ('p1_atestat_rte',              250, 'conducta', 'I', 'Autorizația ISC a RTE',                                                       NULL, 'persoana', 'atasat',  'cerut',        NULL, 'calificare_personal', 'dupa_parinte', '{}', 'Imediat după decizia RTE.'),
  ('p1_decizie_rts',              260, 'conducta', 'I', 'Decizia de numire RTS (rol + perioadă)',                                      NULL, 'persoana', 'generat', 'cerut',        NULL, 'calificare_personal', 'profil', '{}', NULL),
  ('p1_atestat_rts',              270, 'conducta', 'I', 'Atestatul RTS + certificatul VT al examinatorului',                           NULL, 'persoana', 'atasat',  'cerut',        NULL, 'calificare_personal', 'dupa_parinte', '{}', 'Imediat după decizia RTS.'),
  ('p1_decizie_sef_santier',      280, 'conducta', 'I', 'Decizia de numire MP / șef de șantier (rol + perioadă)',                      NULL, 'persoana', 'generat', 'cerut',        NULL, 'calificare_personal', 'profil', '{}', NULL),
  ('p1_decizie_ctc',              290, 'conducta', 'I', 'Decizia de numire a responsabilului CTC (rol + perioadă)',                    NULL, 'persoana', 'generat', 'cerut',        NULL, 'calificare_personal', 'profil', '{}', NULL),
  ('p1_tabel_sudori',             300, 'conducta', 'I', 'Tabelul sudorilor autorizați',                                                NULL, 'proiect',  'generat', 'cerut',        NULL, 'calificare_personal', 'profil', '{rts}', NULL),
  ('p1_autorizatii_sudori',       310, 'conducta', 'I', 'Autorizațiile sudorilor',                                                     NULL, 'persoana', 'atasat',  'cerut',        NULL, 'calificare_personal', 'dupa_parinte', '{}', 'hr_autorizatii (20261222b); imediat după tabelul sudorilor.'),
  ('p1_instructiune_sudare',      320, 'conducta', 'I', 'Instrucțiunea de lucru pentru sudare',                                        NULL, 'proiect',  'atasat',  'optional',     NULL, 'procedura_sudare', 'profil', '{}', NULL),
  ('p1_wps',                      330, 'conducta', 'I', 'WPS — specificațiile procedurilor de sudare',                                 NULL, 'proiect',  'atasat',  'optional',     NULL, 'procedura_sudare', 'profil', '{}', 'REV2 Bentu și cartea predată au doar WPQR.'),
  ('p1_wpqr',                     340, 'conducta', 'I', 'WPQR — cu procesul și domeniul (grosime)',                                    NULL, 'proiect',  'atasat',  'cerut',        NULL, 'procedura_sudare', 'profil', '{}', 'Entitate cu valabilitate în S9a.'),
  ('p1_certificat_detector',      350, 'conducta', 'I', 'Certificatul de etalonare al detectorului de izolație (PVV)',                 NULL, 'aparat',   'atasat',  'conditionat',  'etalonari_in_partea_I', 'etalonare_aparat', 'profil', '{}', 'S0-3: valabil doar până la data de expirare de pe certificat; fără dată = necunoscut.'),
  ('p1_certificat_manometru',     360, 'conducta', 'I', 'Certificatul de etalonare al manometrului / înregistratorului (probe)',       NULL, 'aparat',   'atasat',  'conditionat',  'etalonari_in_partea_I', 'etalonare_aparat', 'profil', '{}', 'Manometrul folosit efectiv la probă (șeful probei). S0-3.'),
  ('p1_pvrc_material',            370, 'conducta', 'I', 'PVRC pe material (țeavă, curbe, protecție mecanică, benzi / manșoane, bicomponent, electrozi)', NULL, 'material', 'generat', 'cerut', NULL, 'receptie_material', 'profil', '{ctc,sef_santier,diriginte,rte}', 'Cu referința la fișa tehnică din PT. §5.20: data PVRC ≥ data certificatelor.'),
  ('p1_certificate_material',     380, 'conducta', 'I', 'Documentele de calitate ale materialului (declarație de conformitate, certificat 3.1 / de inspecție, listă de ambalare, rapoarte)', NULL, 'material', 'atasat', 'cerut', NULL, 'receptie_material', 'dupa_parinte', '{}', 'Imediat după PVRC-ul lor; maparea pe șarjă = S12 (D8).'),
  -- Partea II — pe unitate de execuție, în ordinea execuției
  ('p2_pv_trasare',               400, 'conducta', 'II', 'PV de trasare + coordonate',                                                  NULL, 'unitate',  'atasat',  'cerut',        NULL, 'trasare', 'bloc_unitate', '{}', 'Nu apare în actele Bentu citite, dar FD-ul îl citează: rămâne cerut.'),
  ('p2_pvrc_unitate',             410, 'conducta', 'II', 'PVRC al unității (pe categorie de material)',                                NULL, 'unitate',  'generat', 'de_confirmat', NULL, 'receptie_material', 'bloc_unitate', '{ctc,sef_santier,diriginte,rte}', 'Obligativitate de confirmat de CTC (§7 pct. 17): până atunci „necunoscut”, nu omitere.'),
  ('p2_pvla',                     420, 'conducta', 'II', 'PVLA — procesele-verbale de lucrări ascunse, pe faze (inclusiv lansarea, pistonarea, astuparea, redarea terenului)', 'il_029_001', 'faza', 'generat', 'cerut', NULL, 'lucrare_ascunsa', 'bloc_unitate', '{ctc,sef_santier,diriginte,rte}', 'Catalogul fazelor și registrul = S4; cronologic; PVLA-urile de închidere de după proba finală intră în blocul final (setarea inchidere_dupa_proba_finala).'),
  ('p2_pvv',                      430, 'conducta', 'II', 'PVV — verificarea izolației (pe lansare / lot de montaj / obiect)',          'MP-002-F1', 'faza', 'generat', 'cerut',      NULL, 'verificare_izolatie', 'bloc_unitate', '{sef_santier,controlor}', 'S5; legătura explicită cu PVLA-urile acoperite; data verificării păstrată în ERP.'),
  ('p2_tabel_sudura',             440, 'conducta', 'II', 'Tabelul n de execuție a sudurilor (lot de examinare)',                       NULL, 'lot_examinare', 'generat', 'cerut',    NULL, 'examinare_vizuala', 'bloc_unitate', '{sef_santier}', 'S3; numerotare proprie (n = 1..k pe carte); forma din configurație (forma_tabel_sudura).'),
  ('p2_buletin_vt',               450, 'conducta', 'II', 'Buletinul n de examinare vizuală a sudurilor',                               NULL, 'lot_examinare', 'generat', 'cerut',    NULL, 'examinare_vizuala', 'bloc_unitate', '{sef_santier,examinator_vt}', 'S3; rândurile propuse, confirmate de examinatorul VT; aceeași mulțime ca tabelul n.'),
  ('p2_rapoarte_ndt',             460, 'conducta', 'II', 'Rapoartele NDT pe metodele cerute (identificate prin laborator + metodă + număr + an)', NULL, 'sudura', 'atasat', 'cerut', NULL, 'control_ndt', 'bloc_unitate', '{}', 'Arhiva sud_* (S2); după tabelul și buletinul lotului.'),
  ('p2_program_ndt',              470, 'conducta', 'II', 'Programul NDT al laboratorului (sursă auxiliară)',                           NULL, 'lot_examinare', 'atasat', 'optional',  NULL, 'control_ndt', 'bloc_unitate', '{}', 'Bentu; nu dovedește singur metoda, rezultatul sau data.'),
  ('p2_schema_montaj',            480, 'conducta', 'II', 'Schema de montaj internă (izometrică)',                                      NULL, 'unitate',  'generat', 'cerut',        NULL, 'documentatie_as_built', 'bloc_unitate', '{}', 'S11; în actele Bentu e citată, dar neinclusă: rămâne cerută.'),
  ('p2_centralizator',            490, 'conducta', 'II', 'Centralizatorul țevi / suduri al beneficiarului',                             NULL, 'unitate',  'generat', 'cerut',        NULL, 'documentatie_as_built', 'bloc_unitate', '{}', 'Există deja (Export IZO).'),
  ('p2_pachet_lansare',           500, 'conducta', 'II', 'Pachetul de lansare validat de beneficiar',                                  NULL, 'unitate',  'atasat',  'de_confirmat', NULL, NULL, 'bloc_unitate', '{}', 'Apare doar la Lot 1; obligativitate de confirmat (§7 pct. 23).'),
  ('p2_verif_protectie_mecanica', 510, 'conducta', 'II', 'Verificarea protecției mecanice (PV + raport + buletin de măsurare, de la beneficiar)', NULL, 'unitate', 'atasat', 'conditionat', 'obiect_foraj', NULL, 'bloc_unitate', '{}', 'Coloanele trase prin foraj (opis cartea predată, b).'),
  ('p2_raport_izolatie_tragere',  520, 'conducta', 'II', 'Raportul de verificare a izolației după tragere (de la beneficiar)',          NULL, 'unitate',  'atasat',  'conditionat',  'obiect_foraj', NULL, 'bloc_unitate', '{}', 'Opis cartea predată (b).'),
  ('p2_tabel_foraj',              530, 'conducta', 'II', 'Tabelul forajului executat (de la executantul forajului)',                    NULL, 'unitate',  'atasat',  'conditionat',  'obiect_foraj', NULL, 'bloc_unitate', '{}', 'Opis cartea predată (c).'),
  ('p2_as_built_foraj',           540, 'conducta', 'II', 'As-built-ul forajului (de la executantul forajului)',                          NULL, 'unitate',  'atasat',  'conditionat',  'obiect_foraj', NULL, 'bloc_unitate', '{}', 'Opis cartea predată (c).'),
  -- Probe (porțiunea probată, S7): grupate sau intercalate după configurație; proba pe tot firul = ultima probă, deschide blocul final
  ('p3_convocare_isc',            600, 'conducta', 'III', 'Convocarea ISC la faza determinantă',                                       NULL, 'proba',    'generat', 'conditionat',  'isc_participa_fd', 'faza_determinanta', 'proba', '{ctc}', 'Setare pe FD (S7), după programul avizat; neclar = necunoscut.'),
  ('p3_informare_autoritati',     610, 'conducta', 'III', 'Informarea autorităților (≥ 72 h, cu timestamp și dovadă)',                 NULL, 'proba',    'generat', 'conditionat',  'informare_autoritati_ceruta', 'proba_presiune', 'proba', '{ctc}', NULL),
  ('p3_pachet_proba',             620, 'conducta', 'III', 'Pachetul de probă validat de beneficiar',                                   NULL, 'proba',    'atasat',  'conditionat',  'pachet_proba_cerut', 'proba_presiune', 'proba', '{}', '§5.9: validat înaintea probei.'),
  ('p3_fd_rezistenta',            630, 'conducta', 'III', 'PV de fază determinantă — proba de rezistență',                              NULL, 'proba',    'generat', 'cerut',        NULL, 'faza_determinanta', 'proba', '{proiectant,sef_santier,rte,diriginte}', 'Număr din registrul constructorului, pe proiect (S0-2); + isc la FD-urile cu participare.'),
  ('p3_pv_rezistenta',            640, 'conducta', 'III', 'PV pentru proba de presiune — rezistență',                                  NULL, 'proba',    'generat', 'cerut',        NULL, 'proba_presiune', 'proba', '{ctc,sef_santier,rte,proiectant,diriginte}', 'Serie comună pe proiect × volum (S0-1). D7: realizat = palierul fazei, confirmat de om.'),
  ('p3_fd_etanseitate',           650, 'conducta', 'III', 'PV de fază determinantă — proba de etanșeitate',                             NULL, 'proba',    'generat', 'conditionat',  'proba_cere_etanseitate', 'faza_determinanta', 'proba', '{proiectant,sef_santier,rte,diriginte}', 'Tot firul da; porțiunile locale cu apă de regulă nu.'),
  ('p3_pv_etanseitate',           660, 'conducta', 'III', 'PV pentru proba de presiune — etanșeitate',                                 NULL, 'proba',    'generat', 'conditionat',  'proba_cere_etanseitate', 'proba_presiune', 'proba', '{ctc,sef_santier,rte,proiectant,diriginte}', NULL),
  ('p3_diagrama',                 670, 'conducta', 'III', 'Diagrama înregistratorului (citită și confirmată, D7)',                     NULL, 'proba',    'atasat',  'cerut',        NULL, 'proba_presiune', 'proba', '{}', 'Șeful probei.'),
  ('p3_certificat_etalonare',     680, 'conducta', 'III', 'Certificatul de etalonare al manometrului / înregistratorului, lângă probă', NULL, 'proba',    'atasat',  'conditionat',  'etalonari_langa_proba', 'etalonare_aparat', 'proba', '{}', 'Lot 1; S0-3.'),
  -- Blocul final (§2): după proba pe tot firul vin cuplările (unități cu pozitie_in_carte = bloc_final_cuplare, cu piesele lor din Partea II),
  -- apoi piesele de închidere (PVLA pistonare / astupare după proba finală, din p2_pvla), apoi as-built-ul final
  ('p4_as_built_final',           700, 'conducta', 'III', 'As-built-ul final (ultima piesă a volumului)',                              NULL, 'volum',    'atasat',  'cerut',        NULL, 'documentatie_as_built', 'bloc_final_as_built', '{}', 'Opis cartea predată (d).'),
  -- Volumul Construcții (fundații, platforme, împrejmuiri): formularul Gazpet, faze proprii, obiect în loc de km, diriginte / RTE proprii
  ('c_pvla',                      800, 'constructii', 'II', 'PVLA pe fazele construcțiilor (săpătură → egalizare → armare → turnare → decofrare)', 'il_029_001', 'faza', 'generat', 'conditionat', 'volum_contractat', 'lucrare_ascunsa', 'bloc_unitate', '{ctc,sef_santier,diriginte,rte}', 'Serie comună pe proiect × volum (S0-1).'),
  ('c_pvrc',                      810, 'constructii', 'I',  'PVRC pe material (betoane, armături, prefabricate)',                        NULL, 'material', 'generat', 'conditionat',  'volum_contractat', 'receptie_material', 'profil', '{ctc,sef_santier,diriginte,rte}', NULL),
  ('c_certificate_material',      820, 'constructii', 'I',  'Documentele de calitate ale materialelor volumului',                        NULL, 'material', 'atasat',  'conditionat',  'volum_contractat', 'receptie_material', 'dupa_parinte', '{}', NULL),
  -- Volumele subcontractorilor (fibră optică / electrice): piese atașate pe formularul subcontractorului, cu număr, dată, km / segmente / obiect
  ('f_pv_subcontractor',          900, 'fibra_optica', 'II', 'PV-urile subcontractorului (formularul lui), pe faze',                   NULL, 'faza',     'atasat',  'conditionat',  'volum_contractat', 'lucrare_ascunsa', 'bloc_unitate', '{subcontractor,sef_santier,diriginte}', 'Numerotarea subcontractorului, introdusă ca atare.'),
  ('f_masuratori_cablu',          910, 'fibra_optica', 'II', 'Măsurătorile și certificatele cablului',                                  NULL, 'unitate',  'atasat',  'conditionat',  'proiect_cere', NULL, 'bloc_unitate', '{}', NULL),
  ('e_pv_subcontractor',          950, 'electrice', 'II',  'PV-urile subcontractorului (formularul lui), pe faze',                      NULL, 'faza',     'atasat',  'conditionat',  'volum_contractat', 'lucrare_ascunsa', 'bloc_unitate', '{subcontractor,sef_santier,diriginte}', NULL)
) AS v(cod, ordine, volum, partea, denumire, cod_formular, granularitate, tip, oblig, conditie, pccvi, ordonare, roluri, obs);

-- ─── 13. Postcondiții ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_rau text; v_alt text; v_n integer;
  -- funcțiile fn_ctc_ străine, EXACT după nume (aceeași listă ca în $pre$)
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'];
BEGIN
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT; anon / service_role nimic)
  FOR r IN SELECT * FROM (VALUES ('ctc_profiluri'), ('ctc_profil_versiuni'), ('ctc_profil_pozitii'), ('ctc_carte_configuratii'), ('ctc_carte_unitati'),
                                 ('ctc_pccvi_randuri'), ('ctc_pccvi_confirmari')) v(t) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270122a: postconditie: tabelul % (RLS / proprietar / drepturi exacte)', r.t;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                        AND pg_get_expr(p.polqual, p.polrelid) = CASE WHEN r.t LIKE 'ctc\_profil%' THEN 'fn_ctc_drept(false)' ELSE 'fn_ctc_carte_drept(carte_id, false)' END) THEN
      RAISE EXCEPTION '20270122a: postconditie: politica de citire a tabelului %', r.t;
    END IF;
  END LOOP;
  -- secvențele identity: niciun drept pentru rolurile API (privilegiile implicite ale schemei le-ar fi dat ALL)
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
               AND s.relname IN ('ctc_profiluri_id_seq', 'ctc_profil_versiuni_id_seq', 'ctc_profil_pozitii_id_seq', 'ctc_carte_configuratii_id_seq', 'ctc_carte_unitati_id_seq', 'ctc_pccvi_randuri_id_seq')
               AND (has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                    OR has_sequence_privilege('anon', s.oid, 'SELECT') OR has_sequence_privilege('authenticated', s.oid, 'SELECT') OR has_sequence_privilege('service_role', s.oid, 'SELECT')
                    OR has_sequence_privilege('anon', s.oid, 'UPDATE') OR has_sequence_privilege('authenticated', s.oid, 'UPDATE') OR has_sequence_privilege('service_role', s.oid, 'UPDATE')))
     OR (SELECT count(*) FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
           AND s.relname IN ('ctc_profiluri_id_seq', 'ctc_profil_versiuni_id_seq', 'ctc_profil_pozitii_id_seq', 'ctc_carte_configuratii_id_seq', 'ctc_carte_unitati_id_seq', 'ctc_pccvi_randuri_id_seq')) <> 6 THEN
    RAISE EXCEPTION '20270122a: postconditie: secventele tabelelor noi (lipsa sau cu drepturi pentru rolurile API)';
  END IF;
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE (forma amprentei, rol:drept)
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_drept(boolean)', 'sql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_carte_drept(bigint, boolean)', 'sql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_config_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_config_valori(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_tipuri()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_numerotare_valida(jsonb)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_volume_valide(text[])', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_segmente_valide(jsonb)', 'plpgsql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_config_setari_valide(jsonb)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_unitate_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_config_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_confirmare_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_carti_proiect_inghetat()', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_config_noua(bigint, bigint, jsonb, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_unitate_retrage(bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_amprenta(bigint)', 'sql', false, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_confirma(bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile = r.volatil
                      AND p.prokind = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270122a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
   AND (p.proname LIKE 'fn\_ctc\_config%' OR p.proname LIKE 'fn\_ctc\_unitate%' OR p.proname LIKE 'fn\_ctc\_pccvi%' OR p.proname LIKE 'fn\_ctc\_confirmare%' OR p.proname LIKE 'fn\_ctc\_carti%'
        OR p.proname IN ('fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_refuz_stergere'));
  IF v_n <> 21 THEN RAISE EXCEPTION '20270122a: postconditie: % functii fn_ctc_ noi (asteptat 21)', v_n; END IF;
  -- în afara celor 7 străine (după nume), fn_ctc_% = EXACT cele 21 de aici
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)) <> 21 THEN
    RAISE EXCEPTION '20270122a: postconditie: alte functii fn_ctc_ decat cele 21 noi si cele 7 straine';
  END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR auth.uid() și funcții de aici; nimic dinamic. Cele 7 străine (autorizațiile, rubrica S2b, care
  -- cheamă _hr_azi()) nu sunt nici apelanți verificați aici, nici „funcții proprii” permise apelanților — lista exactă v_straine, nu un prefix.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'fn\_ctc\_%' AND p2.proname <> ALL (v_straine));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
                  AND regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]') THEN
    RAISE EXCEPTION '20270122a: postconditie: functiile noi cheama in afara auth.uid() si a functiilor proprii: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- trigger-ele EXACTE: gărzile BEFORE INSERT OR UPDATE ROW (tgtype 23), refuzurile BEFORE DELETE ROW (11) și BEFORE TRUNCATE STATEMENT (34); fără WHEN / argumente / coloane
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carte_unitati', 'trg_ctc_unitate_garda', 'public.fn_ctc_unitate_garda()', 23),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_garda', 'public.fn_ctc_pccvi_garda()', 23),
      ('ctc_carte_configuratii', 'trg_ctc_config_garda', 'public.fn_ctc_config_garda()', 23),
      ('ctc_pccvi_confirmari', 'trg_ctc_confirmare_garda', 'public.fn_ctc_confirmare_garda()', 23),
      ('ctc_carte_configuratii', 'trg_ctc_configuratii_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_carte_configuratii', 'trg_ctc_configuratii_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34),
      ('ctc_carte_unitati', 'trg_ctc_unitati_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_carte_unitati', 'trg_ctc_unitati_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270122a: postconditie: trigger-ul %.% (functie / moment / evenimente / stare)', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN (
        to_regclass('public.ctc_profiluri'), to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'), to_regclass('public.ctc_carte_configuratii'),
        to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'), to_regclass('public.ctc_pccvi_confirmari'))) <> 10 THEN
    RAISE EXCEPTION '20270122a: postconditie: alte trigger-e pe tabelele noi';
  END IF;
  -- ctc_carti: EXACT trigger-ul vechi + cel nou (BEFORE UPDATE OF proiect_id, ROW, tgtype 19, DEFINER); nicio altă schimbare pe ctc_carti
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat' THEN RAISE EXCEPTION '20270122a: postconditie: triggerele ctc_carti: %', v_rau; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_carti'::regclass AND tg.tgname = 'trg_ctc_carti_proiect_inghetat' AND NOT tg.tgisinternal
                   AND tg.tgfoid = to_regprocedure('public.fn_ctc_carti_proiect_inghetat()') AND tg.tgtype = 19 AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(tg.tgattr::int2[]) k(n)
                          JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'proiect_id') THEN
    RAISE EXCEPTION '20270122a: postconditie: trigger-ul ctc_carti.trg_ctc_carti_proiect_inghetat (functie / moment / coloana / stare)';
  END IF;
  -- seed-ul profilului e EXACT cel livrat (amprentă structurată peste profil + versiune + poziții; aceeași constantă o cere revenirea)
  IF (SELECT md5(jsonb_agg(jsonb_build_array(p.cod, p.denumire, p.activ, v.versiune, v.stare, v.sursa, z.cod, z.ordine, z.volum, z.partea, z.denumire, z.cod_formular,
                                             z.granularitate, z.tip, z.obligativitate, z.conditie, z.pccvi_tip_cerinta, z.ordonare, z.roluri_semnatari, z.observatii)
                           ORDER BY p.cod COLLATE "C", v.versiune, z.ordine)::text)
        FROM public.ctc_profil_pozitii z JOIN public.ctc_profil_versiuni v ON v.id = z.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id)
     IS DISTINCT FROM '605b551d924652431863f3af37ebbfc6' THEN  -- SEED_MD5_20270122a
    RAISE EXCEPTION '20270122a: postconditie: seed-ul profilului transgaz v1 nu are amprenta livrata';
  END IF;
  -- indexurile unice parțiale EXACTE (L16: unicitatea doar între rândurile vii)
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.ctc_carte_unitati_cod_uq') AND i.indisunique AND i.indisvalid
                   AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX ctc_carte_unitati_cod_uq ON public.ctc_carte_unitati USING btree (carte_id, cod) WHERE (stare = ''activa''::text)')
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.ctc_carte_configuratii_activa_uq') AND i.indisunique AND i.indisvalid
                   AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX ctc_carte_configuratii_activa_uq ON public.ctc_carte_configuratii USING btree (carte_id) WHERE (stare = ''activa''::text)') THEN
    RAISE EXCEPTION '20270122a: postconditie: indexurile unice partiale';
  END IF;
  -- view-ul: security_invoker, drepturi exacte
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_carte_schelet') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND c.reloptions @> ARRAY['security_invoker=on']
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                       = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE') THEN
    RAISE EXCEPTION '20270122a: postconditie: v_ctc_carte_schelet (security_invoker / proprietar / drepturi)';
  END IF;
  -- seed-ul: profilul transgaz v1 activ, 60 de poziții valide față de listele comune; nimic altceva în tabelele de date
  IF (SELECT count(*) FROM public.ctc_profiluri) <> 1 OR (SELECT count(*) FROM public.ctc_profil_versiuni WHERE stare = 'activa') <> 1
     OR (SELECT count(*) FROM public.ctc_profil_pozitii) <> 60
     OR EXISTS (SELECT 1 FROM public.ctc_profil_pozitii WHERE (obligativitate = 'conditionat') <> (conditie IS NOT NULL))
     OR (SELECT count(*) FROM public.ctc_carte_configuratii) + (SELECT count(*) FROM public.ctc_carte_unitati) + (SELECT count(*) FROM public.ctc_pccvi_randuri) + (SELECT count(*) FROM public.ctc_pccvi_confirmari) <> 0 THEN
    RAISE EXCEPTION '20270122a: postconditie: seed-ul profilului transgaz v1 (1 profil, 1 versiune activa, 60 pozitii) sau date straine';
  END IF;
  -- listele comune, ca referință pentru ecran (schimbarea lor = altă migrare): 10 setări, 8 tipuri de document, 7 politici, 4 volume, 13 tipuri PCCVI
  IF (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) <> 10
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri') <> 8
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici') <> 7
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'volume') <> 4
     OR cardinality(public.fn_ctc_pccvi_tipuri()) <> 13 THEN
    RAISE EXCEPTION '20270122a: postconditie: listele comune (fn_ctc_config_optiuni / fn_ctc_pccvi_tipuri)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270122a_ctc_carte_schelet:' || txid_current() THEN
    RAISE EXCEPTION '20270122a: garda final invalida';
  END IF;
  RAISE NOTICE '20270122a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
