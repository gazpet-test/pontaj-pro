-- REVENIRE 20270229f_izometrie_avize_istorice. Versiunea 20270229170001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/revenire/20270229f_izometrie_avize_istorice_ROLLBACK.l15.tsv (manifestul generat pe clonă, după aplicarea migrării). Plafonul EXTINS, ca
--   revenirea 20270229b: porțile Izometrie de două ori (PRE + POST, ~2,6 s / apel pe producție) + cele 5 ștampile nu încap în 5000 ms.
-- Scoate mașinăria importului de avize istorice (cele 10 funcții fn_izo_avize_istorice_* și cele 3 tabele de staging), DOAR dacă nu există nicio
--   urmă de date: niciun lot / rând / contor în staging și niciun eveniment „izo_aviz_istoric” în registru (L14: lock-ul ÎNAINTEA verificării).
--   Un lot aplicat se revine întâi pe date (fn_izo_avize_istorice_revino, cu preview și „da”), iar istoricul (evenimentele și storno-urile) rămâne
--   în registru: revenirea codului refuză cât timp există, ca să nu rămână evenimente fără mașinăria care le explică / le poate reveni.
-- Lock-uri (L06, toate NOWAIT): staging ACCESS EXCLUSIVE → magazie_bucati_evenimente SHARE (niciun eveniment nou între verificare și DROP).
-- Ritualul porților: PRE verde → DROP → cele 5 ștampile calculate → POST verde.
DO $pre$
DECLARE v_plafon text;
BEGIN
 IF current_user IS DISTINCT FROM 'postgres' OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229f_izometrie_avize_istorice_ROLLBACK:' || txid_current() THEN RAISE EXCEPTION '20270229f revenire: garda start invalida'; END IF;
 IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN RAISE EXCEPTION '20270229f revenire: armare persistenta'; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270229f revenire: necesita PG17 si READ COMMITTED'; END IF;
 SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
 IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN RAISE EXCEPTION '20270229f revenire: plafon invalid'; END IF;
 PERFORM set_config('lock_timeout','100ms',true);
 PERFORM set_config('search_path','public, pg_temp',true);
 IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace=pg_my_temp_schema() AND c.relkind='r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$' AND c.xmin::text=(txid_current()%4294967296)::text AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation=c.oid AND l.pid=pg_backend_pid() AND l.granted)) THEN RAISE EXCEPTION '20270229f revenire: AMPRENTA_GLOBALA_LIPSA'; END IF;
 -- PRE: porțile verzi (starea lăsată de migrare)
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270229f revenire: porti invalide inainte: %', public.fn_izo_porti_lipsa(); END IF;
 -- exact obiectele migrării: 10 funcții (9 owner postgres, scrie owner izo_registru_writer) și 3 tabele
 IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_avize\_istorice\_%') <> 10
    OR to_regprocedure('public.fn_izo_avize_istorice_scrie(uuid,bigint,text)') IS NULL
    OR (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_avize_istorice_scrie(uuid,bigint,text)')) IS DISTINCT FROM 'izo_registru_writer'
    OR to_regclass('public.izo_avize_istorice_loturi') IS NULL OR to_regclass('public.izo_avize_istorice_contoare') IS NULL
    OR to_regclass('public.izo_avize_istorice_randuri') IS NULL THEN
  RAISE EXCEPTION '20270229f revenire: obiectele migrarii lipsesc sau difera (migrarea nu e aplicata?)';
 END IF;
END $pre$;

-- L14: lock-ul înaintea verificării „fără date” (NOWAIT: o aplicare / revenire de lot în curs = refuz, nimic schimbat)
LOCK TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.magazie_bucati_evenimente IN SHARE MODE NOWAIT;
DO $date$
DECLARE v_l bigint; v_r bigint; v_c bigint; v_e bigint;
BEGIN
  SELECT count(*) INTO v_l FROM public.izo_avize_istorice_loturi;
  SELECT count(*) INTO v_r FROM public.izo_avize_istorice_randuri;
  SELECT count(*) INTO v_c FROM public.izo_avize_istorice_contoare;
  SELECT count(*) INTO v_e FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric';
  IF v_l + v_r + v_c + v_e > 0 THEN
    RAISE EXCEPTION '20270229f revenire refuzata: % loturi, % randuri, % contoare in staging si % evenimente izo_aviz_istoric in registru (decizie a owner-ului inainte); nimic schimbat',
      v_l, v_r, v_c, v_e;
  END IF;
END $date$;

DO $scoate$
BEGIN
  -- funcția scriitorului: DROP-ul îl poate face doar owner-ul (postgres e membru SET, fără INHERIT)
  SET LOCAL ROLE izo_registru_writer;
  DROP FUNCTION public.fn_izo_avize_istorice_scrie(uuid, bigint, text);
  RESET ROLE;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION '20270229f revenire: rolul nerestabilit'; END IF;
END $scoate$;
DROP FUNCTION public.fn_izo_avize_istorice_revino(uuid, text, text);
DROP FUNCTION public.fn_izo_avize_istorice_aplica(uuid, text);
DROP FUNCTION public.fn_izo_avize_istorice_tinta(uuid, bigint, text);
DROP FUNCTION public.fn_izo_avize_istorice_previzualizare(uuid);
DROP FUNCTION public.fn_izo_avize_istorice_abateri(uuid, bigint);
DROP FUNCTION public.fn_izo_avize_istorice_legaturi(bigint);
DROP FUNCTION public.fn_izo_avize_istorice_canonic(uuid);
DROP FUNCTION public.fn_izo_avize_istorice_pachete(bigint);
DROP FUNCTION public.fn_izo_avize_istorice_eticheta(text, integer);
DROP TABLE public.izo_avize_istorice_randuri;
DROP TABLE public.izo_avize_istorice_contoare;
DROP TABLE public.izo_avize_istorice_loturi;

DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_avize\_istorice\_%')
     OR to_regclass('public.izo_avize_istorice_loturi') IS NOT NULL OR to_regclass('public.izo_avize_istorice_contoare') IS NOT NULL
     OR to_regclass('public.izo_avize_istorice_randuri') IS NOT NULL THEN
    RAISE EXCEPTION '20270229f revenire post: obiecte ramase';
  END IF;
  -- POST: porțile verzi după ștampile
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270229f revenire: porti invalide dupa: %', public.fn_izo_porti_lipsa(); END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229f_izometrie_avize_istorice_ROLLBACK:' || txid_current() THEN RAISE EXCEPTION '20270229f revenire: garda finala invalida'; END IF;
END $post$;
