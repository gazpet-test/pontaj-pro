-- Version 20270129120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9)
--   DIN START (regula din brief-ul S6, după 20270126a): pe clonă garda S9a a trecut la ~1,9 s, iar proba cu ROLLBACK pe producție a depășit de două ori
--   plafonul standard de 5000 ms (amprenta globală singură ~1,2–1,4 s). Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh
--   --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270129a_ctc_subtraversari.l15.obiecte.tsv. Preview pe producție (doar citire): supabase/tests/20270129a_ctc_subtraversari_preview.sql.
--   Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270129a_ctc_subtraversari_dryrun.sql. Proba locală: scripts/pglite/test_ctc_subtraversari_local.mjs.
-- 20270129a_ctc_subtraversari — CTC S6: registrul subtraversărilor pe carte (= proiect), cu istoric, fără ștergere
--   (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md v1.3 §0, §1, §4 rândul S6, §5 regula comună; contractul: docs/ctc/S6_SUBTRAVERSARI.md). Vine DUPĂ S0a (20270122a),
--   S0b (20270123a) și S9a (20270126a + 20270127a), toate aplicate pe producție; cere în $pre$ funcțiile de drept S0a și accesul pe proiect al Execuției.
-- Ce face:
--   1. ctc_subtraversari: o subtraversare a proiectului cărții — codul (TA = apă, TD = drum, THC, CF = cale ferată, + numărul: TA4, TD14, THC), denumirea,
--      tronsonul OPȚIONAL (executie_tronsoane al proiectului), unitatea cărții OPȚIONALĂ (ctc_carte_unitati de tip „subtraversare”, S0a), km de la–la,
--      lungimea țevii și a tubului de protecție, tipul (lest / tub de protecție / fir curent / necunoscut), metoda (săpătură deschisă / foraj orizontal /
--      necunoscut), planșa, starea execuției (planificat / executat, cu data). Valoare lipsă = NULL = „necunoscut”; „nu se aplică” NU se scrie ca NULL:
--      lungimea tubului se aplică doar tipului tub_protectie (la lest / fir curent e „nu se aplică”, derivat din tip; la tip necunoscut rămâne necunoscută).
--   2. Editarea = versiune + 1 cu motiv (CAS pe identitatea și versiunea citite, 40001); fiecare modificare scrie rândul de dinainte / de după în
--      ctc_subtraversari_istoric. Fără ștergere: o subtraversare greșită se ANULEAZĂ cu motiv (o singură dată; codul se poate refolosi după anulare).
--   3. Legătura cu sudurile Izometriei (codul TD<n>, cheia v3.1 „…@TD<n>”, 20270125a) NU e în BD: ecranul o citește pe calea Izometriei existente (doar
--      citire, sub dreptul Izometriei); migrarea nu numește și nu atinge nimic izo_* / fn_izo_* / sud_*.
-- Dreptul: citirea = fn_ctc_carte_drept(carte, false) ȘI fn_executie_proiect_permis(proiect, false); scrierea = fn_ctc_carte_drept(carte, true) (editor /
--   admin ctc) ȘI accesul pe proiect (L09); refuz generic 42501 (carte inexistentă = fără drept). Clienții (authenticated) doar CITESC (RLS); scrierile trec
--   prin 2 RPC-uri SECURITY DEFINER (proprietar postgres, search_path fix, EXECUTE doar authenticated, cheie de intenție UUID per acțiune — L04 / L05);
--   anon / service_role: nimic. Proveniența (creat_de, actualizat_de, anulata_de, proiect_id) o scrie garda BEFORE (L08). Fără DELETE / TRUNCATE.
--   Proiectul cărții e înghețat de S0a cât cartea are configurație (trg_ctc_carti_proiect_inghetat), iar o subtraversare se scrie DOAR pe o carte cu
--   configurație activă → proiect_id rămâne al cărții (fără trigger nou pe ctc_carti).
-- Lock-uri (L01 / L06): cheia intenției (INSERT … ON CONFLICT, înaintea oricărui lock) → ctc_carti FOR KEY SHARE (se serializează cu RPC-urile S0a, care
--   iau cartea FOR UPDATE) → configurația activă FOR SHARE → unitatea legată FOR SHARE → subtraversarea FOR UPDATE. Migrarea creează doar obiecte noi;
--   singurul FK spre un tabel existent e carte_id → ctc_carti (ca registrul S0b): lock SHARE ROW EXCLUSIVE scurt pe ctc_carti, fără alte lock-uri puternice.
-- Date: nicio dată existentă nu e schimbată; niciun obiect existent nu e schimbat. Fără seed (exemplele Lot 1 apar doar în dry-run, sintetice).
-- IZO_PORTI: neatins — obiectele noi sunt ctc_subtravers* / fn_ctc_subtravers*; FK doar spre ctc_carti; executie_tronsoane și ctc_carte_unitati doar citite din gardă
-- Ordinea livrării: (1) această migrare, (2) merge PR-ului de ecran (fila „Subtraversări”). Ecranul înaintea BD-ului arată „încă neactiv” (42P01 /
--   PGRST202), fără scrieri. Revenire: supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql (refuză cu date în tabelele noi).
-- Funcțiile fn_ctc_ STRĂINE (existente, neatinse) sunt EXACT 80, după nume: autorizațiile (5), rubrica S2b (2), scheletul S0a (21), registrul S0b (21),
--   S9a (31; 20270127a a înlocuit două corpuri, fără nume noi); lista v_straine (aceeași în $pre$, $post$ și în revenire); orice altă fn_ctc_% = refuz în $pre$.
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270129a_ctc_subtraversari:' || txid_current() THEN
    RAISE EXCEPTION '20270129a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270129a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270129a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270129a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270129a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a / 20270123a / 20270126a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270129a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270129a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_carte_configuratii') IS NULL OR to_regclass('public.ctc_carte_unitati') IS NULL
     OR to_regclass('public.executie_tronsoane') IS NULL THEN
    RAISE EXCEPTION '20270129a: lipseste ctc_carti / ctc_carte_configuratii / ctc_carte_unitati / executie_tronsoane';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume și după prefix
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\_subtravers%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_subtravers%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_subtravers%') THEN
    RAISE EXCEPTION '20270129a: obiectele exista deja (reaplicare)';
  END IF;
  -- S0a (20270122a) aplicată ÎNAINTE: tabelele citite cu RLS + funcțiile chemate de cele noi, cu corpurile livrate (md5 pe prosrc fără CR),
  -- DEFINER / volatilitatea / calea / proprietarul / EXECUTE; fn_executie_proiect_permis (20261209a) — accesul pe proiect. Aceleași amprente ca în 20270126a.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['ctc_carte_configuratii', 'ctc_carte_unitati']) t
              WHERE NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || t) AND c.relkind = 'r' AND c.relrowsecurity))
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true)
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270129a: 20270122a (S0a) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S6 se aplica DUPA S0a; nimic schimbat';
  END IF;
  -- S0a: unitățile de tip „subtraversare” există în lista tipurilor; proiectul cărții e înghețat de trigger-ul S0a (pe care S6 se bazează)
  IF NOT coalesce(public.fn_ctc_config_optiuni() -> 'unitati' -> 'tipuri' ? 'subtraversare', false)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_carti'::regclass AND tg.tgname = 'trg_ctc_carti_proiect_inghetat' AND NOT tg.tgisinternal
                      AND tg.tgenabled::text = 'O' AND tg.tgfoid = to_regprocedure('public.fn_ctc_carti_proiect_inghetat()')) THEN
    RAISE EXCEPTION '20270129a: S0a fara tipul de unitate subtraversare sau fara trigger-ul trg_ctc_carti_proiect_inghetat activ; nimic schimbat';
  END IF;
  -- în afara obiectelor noi (refuzate mai sus), singurele fn_ctc_% sunt cele 80 străine, după nume (nu după prefix)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270129a: functii fn_ctc_ straine necunoscute (lista exacta: autorizatiile, rubrica S2b, S0a, S0b, S9a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- coloanele citite de gardă / RPC-uri, cu tipurile acceptate (se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
      ('ctc_carte_configuratii', 'carte_id', 'bigint'), ('ctc_carte_configuratii', 'stare', 'text'),
      ('ctc_carte_unitati', 'id', 'bigint'), ('ctc_carte_unitati', 'carte_id', 'bigint'), ('ctc_carte_unitati', 'tip', 'text'), ('ctc_carte_unitati', 'stare', 'text'),
      ('executie_tronsoane', 'id', 'bigint'), ('executie_tronsoane', 'proiect_id', 'bigint')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270129a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- singura atingere a unui obiect existent: FK-ul carte_id → ctc_carti (SHARE ROW EXCLUSIVE pe ctc_carti, cât durează CREATE TABLE); momentul declarat
  -- pentru diagnosticul runnerului (LOCK_TINUT) = începutul schimbărilor
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270129a: inceputul schimbarilor la % ms de la BEGIN (singurul lock pe un obiect existent: FK-ul spre ctc_carti)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $pre$;

-- ─── 2. Listele: O SINGURĂ definiție (L19) pentru CHECK-uri, gardă, RPC-uri și ecran ────────────────────────────────────────────────────────
-- categorii = prefixul codului (TA = traversare de apă, TD = de drum, THC, CF = de cale ferată); cod_re = forma canonică a codului (majuscule, prefixul +
-- numărul 1…999 fără zerouri în față, opțional: „THC” singur e un cod valid); tipuri = soluția de traversare (lest / tub de protecție / fir curent,
-- îngropat fără protecție / necunoscut); metode = execuția (săpătură deschisă / foraj orizontal dirijat / necunoscut); executie = planificat / executat;
-- izometrie_cheie = categoriile pe care cheia sudurii din Izometrie (v3.1, 20270125a) ține traversarea (doar TD), cu marcajul din sufix — o citește ecranul.
CREATE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'CF'),
    'cod_re', '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$',
    'tipuri', jsonb_build_array('lest', 'tub_protectie', 'fir_curent', 'necunoscut'),
    'tipuri_cu_tub', jsonb_build_array('tub_protectie'),
    'metode', jsonb_build_array('sapatura_deschisa', 'foraj_orizontal', 'necunoscut'),
    'executie', jsonb_build_array('planificat', 'executat'),
    'lungime_max_m', 100000,
    'izometrie_cheie', jsonb_build_object('TD', '@TD'),
    'operatii', jsonb_build_array('salveaza', 'anuleaza'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversari_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversari_optiuni() IS 'CTC (S6): listele subtraversărilor — categoriile codului, forma canonică a codului, tipurile (lest / tub de protecție / fir curent / necunoscut), metodele, starea execuției, categoriile cu traversarea în cheia Izometriei, operațiile. Singura definiție; o citesc CHECK-urile, garda, RPC-urile și ecranul. 20270129a.';

-- ─── 3. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- O subtraversare a proiectului cărții. NULL = necunoscut (km, lungimi, planșa, data execuției); tipul / metoda au valoarea explicită „necunoscut”.
-- Textele: cel puțin un caracter care nu e alb, fără alb (spațiu, tab, rând nou) la capete (review r1 P2-1: btrim() taie doar spațiul).
CREATE TABLE public.ctc_subtraversari (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id          bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id        bigint NOT NULL,   -- scris de gardă din carte (proiectul cărții, înghețat de S0a cât cartea are configurație)
  categorie         text NOT NULL CHECK (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? categorie),
  cod               text NOT NULL CHECK (cod ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')),
  denumire          text NOT NULL CHECK (denumire ~ '[^[:space:]]' AND denumire !~ '^[[:space:]]|[[:space:]]$' AND length(denumire) <= 200),
  unitate_id        bigint,   -- ctc_carte_unitati.id (aceeași carte, tip subtraversare, activă la legare), verificat de gardă (fără FK: tabel S0a)
  tronson_id        bigint,   -- executie_tronsoane.id al proiectului, verificat de gardă (fără FK: porțile Izometriei)
  km_start_m        integer CHECK (km_start_m IS NULL OR km_start_m >= 0),
  km_end_m          integer CHECK (km_end_m IS NULL OR km_end_m >= 0),
  lungime_teava_m   numeric(9,2) CHECK (lungime_teava_m IS NULL OR (lungime_teava_m > 0 AND lungime_teava_m <= 100000)),
  tip               text NOT NULL CHECK (public.fn_ctc_subtraversari_optiuni() -> 'tipuri' ? tip),
  lungime_tub_m     numeric(9,2) CHECK (lungime_tub_m IS NULL OR (lungime_tub_m > 0 AND lungime_tub_m <= 100000)),
  metoda            text NOT NULL CHECK (public.fn_ctc_subtraversari_optiuni() -> 'metode' ? metoda),
  plansa            text CHECK (plansa IS NULL OR (plansa ~ '[^[:space:]]' AND plansa !~ '^[[:space:]]|[[:space:]]$' AND length(plansa) <= 60)),
  executie          text NOT NULL CHECK (public.fn_ctc_subtraversari_optiuni() -> 'executie' ? executie),
  data_executie     date,
  observatii        text CHECK (observatii IS NULL OR (observatii ~ '[^[:space:]]' AND observatii !~ '^[[:space:]]|[[:space:]]$' AND length(observatii) <= 500)),
  versiune          integer NOT NULL DEFAULT 1 CHECK (versiune >= 1),
  motiv_modificare  text CHECK (motiv_modificare IS NULL OR (motiv_modificare ~ '[^[:space:]]' AND motiv_modificare !~ '^[[:space:]]|[[:space:]]$' AND length(motiv_modificare) <= 500)),
  stare             text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'anulata')),
  motiv_anulare     text CHECK (motiv_anulare IS NULL OR (motiv_anulare ~ '[^[:space:]]' AND motiv_anulare !~ '^[[:space:]]|[[:space:]]$' AND length(motiv_anulare) <= 500)),
  anulata_de        uuid,
  anulata_la        timestamptz,
  creat_de          uuid NOT NULL,
  creat_la          timestamptz NOT NULL DEFAULT now(),
  actualizat_de     uuid NOT NULL,
  actualizat_la     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_subtraversari_categorie_ck CHECK (cod ~ ('^' || categorie || '([1-9][0-9]{0,2})?$')),
  CONSTRAINT ctc_subtraversari_km_ck CHECK ((km_start_m IS NULL) = (km_end_m IS NULL) AND (km_start_m IS NULL OR km_start_m <= km_end_m)),
  CONSTRAINT ctc_subtraversari_tub_ck CHECK (lungime_tub_m IS NULL OR public.fn_ctc_subtraversari_optiuni() -> 'tipuri_cu_tub' ? tip),
  CONSTRAINT ctc_subtraversari_executie_ck CHECK (executie = 'executat' OR data_executie IS NULL),
  CONSTRAINT ctc_subtraversari_versiune_ck CHECK ((versiune = 1) = (motiv_modificare IS NULL)),
  CONSTRAINT ctc_subtraversari_anulata_ck CHECK ((stare = 'anulata') = (motiv_anulare IS NOT NULL AND anulata_de IS NOT NULL AND anulata_la IS NOT NULL))
);
-- L16: un cod viu pe carte; o unitate a cărții are cel mult o subtraversare vie
CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari (carte_id, cod) WHERE stare = 'activa';
CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari (unitate_id) WHERE stare = 'activa' AND unitate_id IS NOT NULL;
CREATE INDEX ctc_subtraversari_carte_ix ON public.ctc_subtraversari (carte_id, km_start_m, id);
COMMENT ON TABLE public.ctc_subtraversari IS '[CTC S6] Subtraversările proiectului cărții: cod (TA / TD / THC / CF + număr), denumire, tronson și unitate opționale, km, lungimi, tip (lest / tub de protecție / fir curent / necunoscut), metodă, planșă, execuție. NULL = necunoscut. Editare = versiune + motiv (istoric); fără ștergere: anulare cu motiv. Scriere doar prin RPC-uri. 20270129a.';

CREATE TABLE public.ctc_subtraversari_intentii (
  cheie        uuid PRIMARY KEY,
  operatie     text NOT NULL CHECK (public.fn_ctc_subtraversari_optiuni() -> 'operatii' ? operatie),
  amprenta     text NOT NULL CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat_id  bigint,
  creat_de     uuid NOT NULL,
  creat_la     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_subtraversari_intentii IS '[CTC S6] Cheile de intenție ale scrierilor S6 (L04 / L05): operația, amprenta cererii, rezultatul. Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = CT409. 20270129a.';

CREATE TABLE public.ctc_subtraversari_istoric (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subtraversare_id  bigint NOT NULL REFERENCES public.ctc_subtraversari(id),
  carte_id          bigint NOT NULL,
  proiect_id        bigint NOT NULL,
  operatie          text NOT NULL CHECK (operatie IN ('modificare', 'anulare')),
  inainte           jsonb NOT NULL,
  dupa              jsonb NOT NULL,
  motiv             text NOT NULL,
  de                uuid NOT NULL,
  la                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ctc_subtraversari_istoric_rand_ix ON public.ctc_subtraversari_istoric (subtraversare_id, id);
COMMENT ON TABLE public.ctc_subtraversari_istoric IS '[CTC S6] Istoricul subtraversărilor (rândul de dinainte și de după, motivul, cine, când), scris de trigger-ul AFTER UPDATE; nu se modifică și nu se șterge. 20270129a.';

-- ─── 4. Gărzile (L07 / L08): proveniența din auth.uid(), proiectul din carte, legăturile verificate, fără ștergeri ──────────────────────────
-- INSERT: cartea are proiect ȘI configurație activă (proiectul e atunci înghețat de S0a); unitatea = a cărții, tip subtraversare, activă; tronsonul = al
-- proiectului. UPDATE: carte / proiect / proveniența înghețate; o modificare = versiune + 1 cu motiv (legăturile SCHIMBATE se reverifică: o unitate
-- retrasă între timp rămâne legată cât nu se schimbă, ecranul o arată retrasă); anularea = o dată, cu motiv, fără alte schimbări; anulata = finală.
CREATE FUNCTION public.fn_ctc_subtraversare_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_u record; v_tr_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: subtraversările se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    IF v_proiect IS NULL THEN
      RAISE EXCEPTION 'ctc: cartea nu există sau nu e legată de un proiect' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = NEW.carte_id AND k.stare = 'activa') THEN
      RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte); subtraversările se adaugă după configurare' USING ERRCODE = '23514';
    END IF;
    NEW.proiect_id := v_proiect;
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    IF NEW.stare <> 'activa' OR NEW.motiv_modificare IS NOT NULL OR NEW.motiv_anulare IS NOT NULL OR NEW.anulata_de IS NOT NULL OR NEW.anulata_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o subtraversare nouă e activă, fără motiv de modificare și fără anulare' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF OLD.stare = 'anulata' THEN RAISE EXCEPTION 'ctc: o subtraversare anulată nu se mai modifică' USING ERRCODE = '23514'; END IF;
    IF NEW.carte_id <> OLD.carte_id OR NEW.proiect_id <> OLD.proiect_id OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
      RAISE EXCEPTION 'ctc: cartea, proiectul și proveniența unei subtraversări sunt înghețate' USING ERRCODE = '23514';
    END IF;
    IF NEW.stare = 'anulata' THEN
      IF to_jsonb(NEW) - 'stare' - 'motiv_anulare' - 'anulata_de' - 'anulata_la' - 'actualizat_de' - 'actualizat_la'
         IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'motiv_anulare' - 'anulata_de' - 'anulata_la' - 'actualizat_de' - 'actualizat_la' THEN
        RAISE EXCEPTION 'ctc: anularea nu schimbă datele subtraversării' USING ERRCODE = '23514';
      END IF;
      NEW.anulata_de := auth.uid(); NEW.anulata_la := now();
    ELSE
      IF NEW.motiv_anulare IS NOT NULL OR NEW.anulata_de IS NOT NULL OR NEW.anulata_la IS NOT NULL THEN
        RAISE EXCEPTION 'ctc: anularea se scrie doar odată cu starea anulata' USING ERRCODE = '23514';
      END IF;
      IF NEW.versiune IS DISTINCT FROM OLD.versiune + 1 OR NEW.motiv_modificare IS NULL THEN
        RAISE EXCEPTION 'ctc: o modificare a subtraversării crește versiunea cu 1 și are motiv' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  END IF;
  IF NEW.unitate_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.unitate_id IS DISTINCT FROM OLD.unitate_id) THEN
    SELECT u.carte_id, u.tip, u.stare INTO v_u FROM public.ctc_carte_unitati u WHERE u.id = NEW.unitate_id;
    IF v_u.carte_id IS DISTINCT FROM NEW.carte_id OR v_u.tip IS DISTINCT FROM 'subtraversare' OR v_u.stare IS DISTINCT FROM 'activa' THEN
      RAISE EXCEPTION 'ctc: unitatea legată nu e o unitate activă de tip subtraversare a acestei cărți' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.tronson_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id) THEN
    SELECT t.proiect_id INTO v_tr_proiect FROM public.executie_tronsoane t WHERE t.id = NEW.tronson_id;
    IF v_tr_proiect IS NULL OR v_tr_proiect <> NEW.proiect_id THEN
      RAISE EXCEPTION 'ctc: tronsonul legat nu există sau nu e al proiectului cărții' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_garda() IS 'CTC (trigger S6): subtraversările — proveniența din auth.uid(), proiectul din carte (cu configurație activă), unitatea / tronsonul verificate la legare; modificare = versiune + 1 cu motiv; anulare o dată, cu motiv, finală. 20270129a.';
CREATE TRIGGER trg_ctc_subtraversare_garda BEFORE INSERT OR UPDATE ON public.ctc_subtraversari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_garda();

CREATE FUNCTION public.fn_ctc_subtraversare_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.rezultat_id := NULL;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'rezultat_id' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat_id' OR OLD.rezultat_id IS NOT NULL OR NEW.rezultat_id IS NULL
     OR OLD.creat_de <> auth.uid() THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_intentie_garda() IS 'CTC (trigger S6): cheile de intenție — proveniența din auth.uid(); singura schimbare = rezultatul, o dată. 20270129a.';
CREATE TRIGGER trg_ctc_subtraversare_intentie_garda BEFORE INSERT OR UPDATE ON public.ctc_subtraversari_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_intentie_garda();

-- istoricul: rândul de dinainte / de după la ORICE modificare (AFTER UPDATE, aceeași tranzacție); motivul = al modificării sau al anulării
CREATE FUNCTION public.fn_ctc_subtraversare_istoric_scrie() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  INSERT INTO public.ctc_subtraversari_istoric (subtraversare_id, carte_id, proiect_id, operatie, inainte, dupa, motiv, de)
  VALUES (NEW.id, NEW.carte_id, NEW.proiect_id, CASE WHEN NEW.stare IS DISTINCT FROM OLD.stare THEN 'anulare' ELSE 'modificare' END,
          to_jsonb(OLD), to_jsonb(NEW), CASE WHEN NEW.stare IS DISTINCT FROM OLD.stare THEN NEW.motiv_anulare ELSE NEW.motiv_modificare END, auth.uid());
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_istoric_scrie() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_istoric_scrie() IS 'CTC (trigger S6, AFTER UPDATE): scrie în ctc_subtraversari_istoric rândul de dinainte și de după, motivul și contul. 20270129a.';
CREATE TRIGGER trg_ctc_subtraversare_istoric AFTER UPDATE ON public.ctc_subtraversari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_istoric_scrie();

CREATE FUNCTION public.fn_ctc_subtraversare_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se șterge și nu se rescrie (subtraversările păstrează istoricul: se anulează cu motiv)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_refuz_stergere() IS 'CTC (trigger S6): refuză DELETE / TRUNCATE pe tabelele S6 și UPDATE pe istoric. 20270129a.';
CREATE TRIGGER trg_ctc_subtraversari_fara_stergere BEFORE DELETE ON public.ctc_subtraversari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
CREATE TRIGGER trg_ctc_subtraversari_fara_truncate BEFORE TRUNCATE ON public.ctc_subtraversari FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
CREATE TRIGGER trg_ctc_subtraversari_intentii_fara_stergere BEFORE DELETE ON public.ctc_subtraversari_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
CREATE TRIGGER trg_ctc_subtraversari_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_subtraversari_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
CREATE TRIGGER trg_ctc_subtraversari_istoric_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_subtraversari_istoric FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();
CREATE TRIGGER trg_ctc_subtraversari_istoric_fara_truncate BEFORE TRUNCATE ON public.ctc_subtraversari_istoric FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();

-- ─── 5. RLS + drepturi: clienții doar citesc (authenticated, prin drept + accesul pe proiect); anon / service_role nimic; scrierile doar prin RPC-uri ─
ALTER TABLE public.ctc_subtraversari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_subtraversari_intentii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_subtraversari_istoric ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_subtraversari, public.ctc_subtraversari_intentii, public.ctc_subtraversari_istoric FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_subtraversari_id_seq, public.ctc_subtraversari_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_subtraversari, public.ctc_subtraversari_intentii, public.ctc_subtraversari_istoric TO authenticated;
CREATE POLICY ctc_subtraversari_select ON public.ctc_subtraversari FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC
CREATE POLICY ctc_subtraversari_intentii_select ON public.ctc_subtraversari_intentii FOR SELECT TO authenticated USING (creat_de = auth.uid() AND public.fn_ctc_drept(false));
CREATE POLICY ctc_subtraversari_istoric_select ON public.ctc_subtraversari_istoric FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));

-- ─── 6. Unealta internă (EXECUTE doar proprietarul) ────────────────────────────────────────────────────────────────────────────────────
-- cheia intenției (L04): revendicare atomică ÎNAINTEA oricărui lock; NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409
CREATE FUNCTION public.fn_ctc_subtraversare_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_subtraversari_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_subtraversari_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_subtraversari_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat_id IS NULL THEN
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text) IS 'CTC (intern S6): revendicarea cheii de intenție (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270129a.';

-- ─── 7. RPC-urile (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06): cheia intenției → ctc_carti FOR KEY SHARE → configurația activă
--     FOR SHARE → unitatea legată FOR SHARE → subtraversarea FOR UPDATE. ────────────────────────────────────────────────────────────────────
-- creare (p_subtraversare + p_versiune + p_motiv NULL) sau modificare (toate trei date: CAS pe IDENTITATEA citită și pe versiunea ei — 40001 dacă s-a
-- schimbat — + motiv). Codul se scrie cu majuscule, fără spații (ta 4 → TA4); categoria = prefixul codului (scrisă de server). Lungimile cu mai mult de
-- 2 zecimale = refuz (numeric(9,2) ar rotunji în tăcere). Lungimea tubului doar la tipul tub_protectie. Data execuției doar la „executat”, nu în viitor.
-- Dreptul: scrierea CTC pe carte + accesul pe proiectul cărții în Execuție (o carte inexistentă și una nepermisă dau același 42501, fără oracol).
CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(p_cheie uuid, p_carte bigint, p_subtraversare bigint, p_versiune integer, p_cod text, p_denumire text,
  p_unitate bigint, p_tronson bigint, p_km_start_m integer, p_km_end_m integer, p_lungime_teava_m numeric, p_tip text, p_lungime_tub_m numeric,
  p_metoda text, p_plansa text, p_executie text, p_data_executie date, p_observatii text, p_motiv text)
RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_s public.ctc_subtraversari%ROWTYPE; v_o jsonb := public.fn_ctc_subtraversari_optiuni();
  v_cod text := upper(regexp_replace(coalesce(p_cod, ''), '[[:space:]]+', '', 'g')); v_categorie text;
  -- textele fără alb (spațiu / tab / rând nou) la capete; doar alb = gol (review r1 P2-1)
  v_den text := regexp_replace(coalesce(p_denumire, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'); v_plansa text := nullif(regexp_replace(coalesce(p_plansa, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_obs text := nullif(regexp_replace(coalesce(p_observatii, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''); v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_teava numeric; v_tub numeric;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF v_proiect IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_proiect IS NULL THEN
    RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514';
  END IF;
  IF v_cod !~ (v_o ->> 'cod_re') THEN
    RAISE EXCEPTION 'ctc: codul subtraversării = TA / TD / THC / CF + numărul (1…999, fără zerouri în față), ex. TA4, TD14, THC' USING ERRCODE = '22023';
  END IF;
  v_categorie := substring(v_cod FROM '^(THC|TA|TD|CF)');
  IF v_den = '' OR length(v_den) > 200 OR length(v_plansa) > 60 OR length(v_obs) > 500 THEN
    RAISE EXCEPTION 'ctc: denumirea e obligatorie (max. 200); planșa max. 60; observațiile max. 500' USING ERRCODE = '22023';
  END IF;
  IF (p_km_start_m IS NULL) <> (p_km_end_m IS NULL) OR p_km_start_m < 0 OR p_km_end_m < p_km_start_m THEN
    RAISE EXCEPTION 'ctc: km de la–la: ambele sau niciunul (necunoscut), pozitive, de la ≤ până la' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_teava_m <= 0 OR p_lungime_teava_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_teava_m <> round(p_lungime_teava_m, 2)
     OR p_lungime_tub_m <= 0 OR p_lungime_tub_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_tub_m <> round(p_lungime_tub_m, 2) THEN
    RAISE EXCEPTION 'ctc: lungimile sunt pozitive, cel mult 100000 m, cu cel mult 2 zecimale (lipsa = necunoscut)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică (32.5 = 32.50): aceeași cerere scrisă altfel are aceeași amprentă a cheii de intenție (rotunjirea e exactă după verificarea de mai sus)
  v_teava := round(p_lungime_teava_m, 2); v_tub := round(p_lungime_tub_m, 2);
  IF p_tip IS NULL OR NOT (v_o -> 'tipuri' ? p_tip) OR p_metoda IS NULL OR NOT (v_o -> 'metode' ? p_metoda)
     OR p_executie IS NULL OR NOT (v_o -> 'executie' ? p_executie) THEN
    RAISE EXCEPTION 'ctc: tipul / metoda / starea execuției sunt din liste (necunoscut se alege explicit)' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_tub_m IS NOT NULL AND NOT (v_o -> 'tipuri_cu_tub' ? p_tip) THEN
    RAISE EXCEPTION 'ctc: lungimea tubului de protecție se dă doar la tipul tub_protectie (la lest / fir curent nu se aplică)' USING ERRCODE = '22023';
  END IF;
  IF p_data_executie IS NOT NULL AND (p_executie <> 'executat' OR p_data_executie > (now() AT TIME ZONE 'Europe/Bucharest')::date OR p_data_executie < DATE '2000-01-01') THEN
    RAISE EXCEPTION 'ctc: data execuției se dă doar la „executat”, nu în viitor și nu înainte de 2000 (lipsa = necunoscută)' USING ERRCODE = '22023';
  END IF;
  IF (p_subtraversare IS NULL) <> (p_versiune IS NULL) OR (p_subtraversare IS NULL) <> (v_motiv IS NULL) OR length(v_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: crearea nu are motiv; o modificare cere subtraversarea și versiunea citite și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'salveaza', md5(jsonb_build_array(p_carte, p_subtraversare, p_versiune, v_cod, v_den, p_unitate, p_tronson,
             p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, v_plansa, p_executie, p_data_executie, v_obs, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  -- review r1 P1-1: proiectul citit mai sus poate fi vechi (o carte FĂRĂ schelet își poate schimba proiectul și primi prima configurație într-o
  -- tranzacție concurentă care ține cartea FOR UPDATE). După lock-ul cărții (FOR KEY SHARE: proiect_id e coloană a unei chei unice, deci o mutare ar
  -- cere FOR UPDATE și ar aștepta după noi) și după configurația activă (care îngheață proiectul, S0a), proiectul se RECITEȘTE și dreptul se
  -- REVERIFICĂ pe proiectul efectiv; refuzul anulează și cheia de intenție (aceeași tranzacție).
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte); subtraversările se adaugă după configurare' USING ERRCODE = '23514';
  END IF;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte FOR SHARE;
  END IF;
  IF p_subtraversare IS NOT NULL THEN
    SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare AND x.carte_id = p_carte FOR UPDATE;
    IF v_s.id IS NULL THEN RAISE EXCEPTION 'ctc: subtraversarea nu există în această carte' USING ERRCODE = '23514'; END IF;
    IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e anulată; nu se mai modifică' USING ERRCODE = '23514'; END IF;
    IF v_s.versiune IS DISTINCT FROM p_versiune THEN
      RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
    END IF;
  END IF;
  -- mesajele de unicitate pentru ecran (indexurile unice rămân garanția, L16)
  IF EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.carte_id = p_carte AND x.cod = v_cod AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: codul % e deja folosit de o subtraversare activă a cărții', v_cod USING ERRCODE = '23505';
  END IF;
  IF p_unitate IS NOT NULL AND EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.unitate_id = p_unitate AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: unitatea aleasă e deja legată de altă subtraversare activă' USING ERRCODE = '23505';
  END IF;
  IF p_subtraversare IS NULL THEN
    INSERT INTO public.ctc_subtraversari (carte_id, proiect_id, categorie, cod, denumire, unitate_id, tronson_id, km_start_m, km_end_m, lungime_teava_m, tip,
                                          lungime_tub_m, metoda, plansa, executie, data_executie, observatii, creat_de, actualizat_de)
    VALUES (p_carte, v_proiect, v_categorie, v_cod, v_den, p_unitate, p_tronson, p_km_start_m, p_km_end_m, v_teava, p_tip,
            v_tub, p_metoda, v_plansa, p_executie, p_data_executie, v_obs, auth.uid(), auth.uid())
    RETURNING * INTO v_s;
  ELSE
    UPDATE public.ctc_subtraversari x SET categorie = v_categorie, cod = v_cod, denumire = v_den, unitate_id = p_unitate, tronson_id = p_tronson,
           km_start_m = p_km_start_m, km_end_m = p_km_end_m, lungime_teava_m = v_teava, tip = p_tip, lungime_tub_m = v_tub,
           metoda = p_metoda, plansa = v_plansa, executie = p_executie, data_executie = p_data_executie, observatii = v_obs,
           versiune = x.versiune + 1, motiv_modificare = v_motiv
     WHERE x.id = v_s.id RETURNING * INTO v_s;
  END IF;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) IS 'CTC (S6): subtraversarea unei cărți — creare sau modificare cu CAS pe identitatea + versiunea citite (40001) și motiv; codul canonic, legăturile opționale (unitate, tronson), km, lungimi, tip, metodă, planșă, execuție. Fără drept = 42501. 20270129a.';

-- anularea (fără ștergere): CAS pe versiunea citită + motiv; o singură dată (anulata = finală)
CREATE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_s public.ctc_subtraversari%ROWTYPE; v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
BEGIN
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare;
  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) OR NOT public.fn_executie_proiect_permis(v_s.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_motiv IS NULL OR length(v_motiv) > 500 OR p_versiune IS NULL THEN
    RAISE EXCEPTION 'ctc: anularea cere versiunea citită și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_subtraversare, p_versiune, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_s.carte_id FOR KEY SHARE;
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare FOR UPDATE;
  IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e deja anulată' USING ERRCODE = '23514'; END IF;
  IF v_s.versiune IS DISTINCT FROM p_versiune THEN
    RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
  END IF;
  UPDATE public.ctc_subtraversari x SET stare = 'anulata', motiv_anulare = v_motiv WHERE x.id = p_subtraversare RETURNING * INTO v_s;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text) IS 'CTC (S6): anularea unei subtraversări (fără ștergere): CAS pe versiunea citită (40001) + motiv; o singură dată. Fără drept = 42501. 20270129a.';

-- ─── 8. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text; v_n integer;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica'];
  -- funcțiile străine pe care cele noi AU VOIE să le cheme (EXACT după nume): dreptul S0a și accesul pe proiect (20261209a)
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis'];
BEGIN
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT; anon / service_role nimic), o politică
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_subtraversari_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))'),
      ('ctc_subtraversari_istoric', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270129a: postconditie: tabelul % (RLS / proprietar / drepturi exacte)', r.t;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270129a: postconditie: politica de citire a tabelului %', r.t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
               AND s.relname IN ('ctc_subtraversari_id_seq', 'ctc_subtraversari_istoric_id_seq')
               AND (has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                    OR has_sequence_privilege('anon', s.oid, 'SELECT') OR has_sequence_privilege('authenticated', s.oid, 'SELECT') OR has_sequence_privilege('service_role', s.oid, 'SELECT')
                    OR has_sequence_privilege('anon', s.oid, 'UPDATE') OR has_sequence_privilege('authenticated', s.oid, 'UPDATE') OR has_sequence_privilege('service_role', s.oid, 'UPDATE')))
     OR (SELECT count(*) FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'ctc\_subtravers%') <> 2 THEN
    RAISE EXCEPTION '20270129a: postconditie: secventele tabelelor noi (lipsa sau cu drepturi pentru rolurile API)';
  END IF;
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_subtraversari_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_istoric_scrie()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text)',
       'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil
                      AND p.prokind::text = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270129a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- în afara celor 80 străine (după nume), fn_ctc_% = EXACT cele 8 de aici
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 8 THEN RAISE EXCEPTION '20270129a: postconditie: % functii fn_ctc_ noi (asteptat 8)', v_n; END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile lor și cele 3 permise (v_permise, după nume); nimic dinamic, nimic fn_izo_ / izo_.
  -- Perimetru: verificare LEXICALĂ a formei nume"?<spații>( (după nume, în orice schemă). Riscuri reziduale declarate: un comentariu între nume și „(”,
  -- apelurile prin casturi / operatori.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'fn\_ctc\_%' AND p2.proname <> ALL (v_straine))
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname = ANY (v_permise));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|sud_')) THEN
    RAISE EXCEPTION '20270129a: postconditie: functiile noi cheama in afara auth.uid(), a functiilor proprii si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din registrul Izometriei / NDT');
  END IF;
  -- trigger-ele EXACTE: garda BEFORE INSERT OR UPDATE ROW (23), istoricul AFTER UPDATE ROW (17), refuzurile BEFORE DELETE ROW (11) / BEFORE UPDATE OR
  -- DELETE ROW (27) / BEFORE TRUNCATE STATEMENT (34); fără WHEN / argumente / coloane
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', 'trg_ctc_subtraversare_garda', 'public.fn_ctc_subtraversare_garda()', 23),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversare_intentie_garda', 'public.fn_ctc_subtraversare_intentie_garda()', 23),
      ('ctc_subtraversari', 'trg_ctc_subtraversare_istoric', 'public.fn_ctc_subtraversare_istoric_scrie()', 17),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_modificare', 'public.fn_ctc_subtraversare_refuz_stergere()', 27),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270129a: postconditie: trigger-ul %.% (functie / moment / evenimente / stare)', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN (to_regclass('public.ctc_subtraversari'), to_regclass('public.ctc_subtraversari_intentii'),
        to_regclass('public.ctc_subtraversari_istoric'))) <> 9 THEN
    RAISE EXCEPTION '20270129a: postconditie: alte trigger-e pe tabelele noi';
  END IF;
  -- ctc_carti (existent): singura schimbare = trigger-ele INTERNE ale FK-ului nou; trigger-ele utilizator EXACT cele de dinainte (S0a: înghețarea proiectului)
  IF (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal AND tgname LIKE 'trg\_ctc\_%')
       IS DISTINCT FROM 'trg_ctc_carti_proiect_inghetat'
     OR (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ': ' || pg_get_constraintdef(k.oid) || ' ' || k.convalidated::text || '/' || k.condeferrable::text,
                           ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.contype = 'f' AND (k.conrelid::regclass::text LIKE 'ctc\_subtravers%' OR k.confrelid::regclass::text LIKE 'ctc\_subtravers%'))
        IS DISTINCT FROM 'ctc_subtraversari.ctc_subtraversari_carte_id_fkey: FOREIGN KEY (carte_id) REFERENCES ctc_carti(id) true/false | '
                         'ctc_subtraversari_istoric.ctc_subtraversari_istoric_subtraversare_id_fkey: FOREIGN KEY (subtraversare_id) REFERENCES ctc_subtraversari(id) true/false' THEN
    RAISE EXCEPTION '20270129a: postconditie: ctc_carti (trigger-ele S0a) / FK-urile exacte ale tabelelor noi';
  END IF;
  -- indexurile unice EXACTE (L16)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari_cod_uq', 'CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari USING btree (carte_id, cod) WHERE (stare = ''activa''::text)'),
      ('ctc_subtraversari_unitate_uq', 'CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari USING btree (unitate_id) WHERE ((stare = ''activa''::text) AND (unitate_id IS NOT NULL))')
    ) v(ix, def) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || r.ix) AND i.indisunique AND i.indisvalid AND pg_get_indexdef(i.indexrelid) = r.def) THEN
      RAISE EXCEPTION '20270129a: postconditie: indexul unic %', r.ix;
    END IF;
  END LOOP;
  -- listele: categoriile = prefixele din forma codului; tipul cu tub ∈ tipuri; TD (singura categorie cu traversarea în cheia Izometriei) ∈ categorii
  IF (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'categorii') x) IS DISTINCT FROM ARRAY['CF', 'TA', 'TD', 'THC']
     OR NOT ((public.fn_ctc_subtraversari_optiuni() -> 'tipuri') @> (public.fn_ctc_subtraversari_optiuni() -> 'tipuri_cu_tub'))
     OR NOT (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? 'TD')
     OR NOT ('TA4' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR NOT ('THC' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR ('TD014' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR ('TD0' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR ('TX4' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR ('TD1000' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) THEN
    RAISE EXCEPTION '20270129a: postconditie: listele subtraversarilor';
  END IF;
  -- nicio dată în tabelele noi
  IF (SELECT count(*) FROM public.ctc_subtraversari) + (SELECT count(*) FROM public.ctc_subtraversari_intentii) + (SELECT count(*) FROM public.ctc_subtraversari_istoric) <> 0 THEN
    RAISE EXCEPTION '20270129a: postconditie: date in tabelele noi';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270129a_ctc_subtraversari:' || txid_current() THEN
    RAISE EXCEPTION '20270129a: garda final invalida';
  END IF;
  RAISE NOTICE '20270129a: sfarsit la % ms de la BEGIN, % ms de la inceputul schimbarilor', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
