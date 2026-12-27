-- Proba pe CLONA pentru 20270321a (alertele de service: depasirile extreme nu mai dispar; "fara ore" = nu se stie). O ruleaza sesiunea
-- coordonatoare, DOAR pe clona, INAINTE de aplicarea prin runner (apoi runner-ul: apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270321a_logistica_alerte_depasiri_clona.sql        (din radacina repo-ului; fisierele
--   migrarii si revenirii sunt LF prin .gitattributes; acest fisier e doar ASCII)
-- Tot ce face e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. Ce dovedeste, pe DATELE clonei (toate activele):
--   1. preconditii: 20270302c aplicata (md5 alerte db2838...), 20270229d (md5 declaratie 8f6ccc...), proprietarul postgres;
--   2. fotografia "inainte" + lista activelor ASCUNSE azi (depasire extrema cu service_ok = true), a utilajelor pe trepte fara ore si a celor
--      "depasit" cu ore necunoscute (randul lor critic trebuie sa ramana identic) - de comparat cu lista auditului (id-uri, fara numere de
--      inmatriculare in iesire);
--   3. migrarea (cu marcajul runner-ului legat de txid): trece preflight-ul si postconditiile ei (singurele diferente = cele cautate);
--      dupa: fiecare activ ascuns are rand critic "de verificat", service_ok = false; utilajele fara ore au rand urgent cu km_ramase NULL si
--      service_ok NULL; niciun alt activ nu si-a schimbat service_ok / poate_emite_declaratie; ecranul nu primeste alt nivel;
--   4. revenirea (cu marcajul ei): md5-urile revin la cele de azi, alertele si declaratia = fotografia "inainte", octet cu octet;
--   5. re-aplicarea: acelasi rezultat ca la 3 (determinism).
-- Iesirea: randuri "OK ..." si, la final, "PROBA_20270321a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
-- LIMITA (Jakarinos r3, P2): fotografia "inainte", listele si verificarile de dupa sunt instructiuni SEPARATE la READ COMMITTED (migrarea
--   cere READ COMMITTED, deci proba nu poate fi REPEATABLE READ): o scriere concurenta in tabelele de Logistica intre ele ar da un refuz FALS
--   al probei (nu al migrarii, ale carei postconditii sunt o singura instructiune). De rulat pe o clona FARA alte sesiuni care scriu; scriptul
--   avertizeaza (NOTICE) daca vede alte sesiuni active pe baza. Un refuz al probei se reia dupa ce clona e linistita, nu se interpreteaza
--   automat ca defect al migrarii.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_temp;

-- 1. preconditii
DO $pre$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'PROBA: ruleaza ca postgres (ca runner-ul)'; END IF;
  IF to_regclass('public.v_ment_trepte_stare') IS NULL THEN RAISE EXCEPTION 'PROBA: 20270302c nu e aplicata pe clona'; END IF;
  -- r3 P2: proba citeste in instructiuni separate; alte sesiuni care scriu pe clona ar putea da un refuz fals (se semnaleaza, nu se refuza)
  IF EXISTS (SELECT 1 FROM pg_stat_activity s WHERE s.datname = current_database() AND s.pid <> pg_backend_pid()
              AND s.backend_type = 'client backend' AND s.state IS DISTINCT FROM 'idle') THEN
    RAISE NOTICE 'ATENTIE: % alte sesiuni active pe baza - o scriere concurenta in Logistica poate da un refuz FALS al probei; reia pe clona linistita',
      (SELECT count(*) FROM pg_stat_activity s WHERE s.datname = current_database() AND s.pid <> pg_backend_pid()
         AND s.backend_type = 'client backend' AND s.state IS DISTINCT FROM 'idle');
  END IF;
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'db2838940bd1921b49d3eee75cd9a1f4' THEN
    RAISE EXCEPTION 'PROBA: v_logistica_alerte_globale nu e definitia 20270302c (md5 %) - 20270321a deja aplicata sau alta definitie',
      md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  IF md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION 'PROBA: v_declaratie_tehnica_status nu e definitia 20270229d (md5 %)', md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true));
  END IF;
  RAISE NOTICE 'OK preconditii: 20270302c + 20270229d pe clona, md5-urile de azi';
END $pre$;

-- 2. fotografia "inainte" (ca postgres, peste RLS) si lista a ce e ascuns azi
CREATE TEMP TABLE proba_alerte_0 ON COMMIT DROP AS
  SELECT g.tip, g.asset_id, g.nr_inmatriculare, g.marca, g.model, g.km_ramase, g.nivel, g.mesaj FROM public.v_logistica_alerte_globale g;
CREATE TEMP TABLE proba_decl_0 ON COMMIT DROP AS SELECT d.* FROM public.v_declaratie_tehnica_status d;
CREATE FUNCTION pg_temp.poza_alerte() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce((SELECT string_agg(concat_ws('|', g.tip, g.asset_id, g.km_ramase, g.nivel, g.mesaj), ';' ORDER BY g.asset_id NULLS LAST, g.tip, g.mesaj)
                        FROM public.v_logistica_alerte_globale g), '')) $f$;
CREATE FUNCTION pg_temp.poza_decl() RETURNS text LANGUAGE sql AS $f$
  SELECT md5(coalesce((SELECT string_agg(to_jsonb(d)::text, ';' ORDER BY d.activ_id) FROM public.v_declaratie_tehnica_status d), '')) $f$;
CREATE TEMP TABLE proba_poza_0 ON COMMIT DROP AS SELECT pg_temp.poza_alerte() AS a, pg_temp.poza_decl() AS d;
-- activele ascunse azi: ultima fisa cu scadenta, depasire extrema (<= -50000 km / <= -5000 ore / <= -365 zile), active, fara plan pe trepte cu baza
CREATE TEMP TABLE proba_ascunse ON COMMIT DROP AS
  WITH uf AS (SELECT DISTINCT ON (f.activ_id) f.activ_id, f.urmatoarea_km, f.urmatoarea_ore, f.urmatoarea_data FROM public.logistica_service_fise f
               WHERE f.urmatoarea_km IS NOT NULL OR f.urmatoarea_data IS NOT NULL OR f.urmatoarea_ore IS NOT NULL ORDER BY f.activ_id, f.data_fisei DESC, f.id DESC),
       pe_trepte AS (SELECT x.activ_id FROM public.logistica_ment_asignari x WHERE x.activa AND x.baza_treapta_ore IS NOT NULL)
  SELECT a.id AS activ_id, x.tip, x.val
    FROM public.logistica_active a JOIN uf ON uf.activ_id = a.id JOIN public.v_active_km_ore k ON k.activ_id = a.id
    CROSS JOIN LATERAL (VALUES ('revizie_km', uf.urmatoarea_km::numeric - k.km_live), ('revizie_ore', uf.urmatoarea_ore::numeric - k.ore_live::numeric),
                                ('revizie_data', (uf.urmatoarea_data - CURRENT_DATE)::numeric)) x(tip, val)
   WHERE a.vandut = false AND a.deep_sleep = false AND coalesce(a.service_la_cerere, false) = false
     AND NOT EXISTS (SELECT 1 FROM pe_trepte p WHERE p.activ_id = a.id)
     AND ((x.tip = 'revizie_km' AND x.val <= -50000) OR (x.tip = 'revizie_ore' AND x.val <= -5000) OR (x.tip = 'revizie_data' AND x.val <= -365));
CREATE TEMP TABLE proba_fara_ore ON COMMIT DROP AS
  SELECT t.activ_id FROM public.v_ment_trepte_stare t JOIN public.logistica_active a ON a.id = t.activ_id
   WHERE t.nivel = 'fara_ore' AND a.vandut = false AND a.deep_sleep = false AND coalesce(a.service_la_cerere, false) = false;
-- cazul r1 P1: utilaje pe trepte "depasit" (restante) cu ore necunoscute - au deja rand critic "(ore necunoscute)"; trebuie sa ramana IDENTIC
CREATE TEMP TABLE proba_depasit_fara_ore ON COMMIT DROP AS
  SELECT t.activ_id FROM public.v_ment_trepte_stare t JOIN public.logistica_active a ON a.id = t.activ_id
   WHERE t.nivel = 'depasit' AND t.ore_ramase IS NULL AND a.vandut = false AND a.deep_sleep = false AND coalesce(a.service_la_cerere, false) = false;
DO $lista$
DECLARE r record; v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM proba_ascunse;
  RAISE NOTICE 'OK inainte: % alerte; % depasiri extreme ascunse azi (% cu marca necunoscuta); % utilaje pe trepte fara ore; % depasite cu ore necunoscute (raman identice)',
    (SELECT count(*) FROM proba_alerte_0), v_n, (SELECT count(*) FROM proba_ascunse p JOIN public.logistica_active a ON a.id = p.activ_id WHERE a.marca IS NULL),
    (SELECT count(*) FROM proba_fara_ore), (SELECT count(*) FROM proba_depasit_fara_ore);
  FOR r IN SELECT f.activ_id, g.mesaj FROM proba_depasit_fara_ore f LEFT JOIN proba_alerte_0 g ON g.asset_id = f.activ_id AND g.tip = 'revizie_ore' ORDER BY 1 LOOP
    IF r.mesaj IS NULL OR r.mesaj NOT LIKE '%(ore necunoscute)%' THEN RAISE EXCEPTION 'PROBA: activul % (depasit, ore necunoscute) nu are randul critic asteptat: %', r.activ_id, r.mesaj; END IF;
    RAISE NOTICE '   depasit cu ore necunoscute: activ % (randul ramane identic dupa migrare)', r.activ_id;
  END LOOP;
  -- r2 P1: activele cu marca necunoscuta (NULL) primesc si ele mesajul nou (COALESCE); se listeaza ca sa se vada in proba
  FOR r IN SELECT p.activ_id, p.tip, p.val, d.service_ok, d.poate_emite_declaratie, (a.marca IS NULL) AS marca_nula,
                  EXISTS (SELECT 1 FROM proba_alerte_0 g WHERE g.asset_id = p.activ_id AND g.tip = p.tip) AS are_rand
             FROM proba_ascunse p LEFT JOIN proba_decl_0 d ON d.activ_id = p.activ_id JOIN public.logistica_active a ON a.id = p.activ_id ORDER BY p.activ_id, p.tip LOOP
    RAISE NOTICE '   ascuns azi: activ % % (% peste scadenta) service_ok=% poate_emite=% are_rand_in_alerte=% marca_necunoscuta=%', r.activ_id, r.tip, abs(r.val), r.service_ok, r.poate_emite_declaratie, r.are_rand, r.marca_nula;
    IF r.are_rand THEN RAISE EXCEPTION 'PROBA: activul % are deja rand % in alerte - nu e "ascuns"; definitia difera de cea asteptata', r.activ_id, r.tip; END IF;
  END LOOP;
  FOR r IN SELECT f.activ_id, d.service_ok FROM proba_fara_ore f LEFT JOIN proba_decl_0 d ON d.activ_id = f.activ_id ORDER BY 1 LOOP
    RAISE NOTICE '   fara ore: activ % service_ok=%', r.activ_id, r.service_ok;
  END LOOP;
END $lista$;

-- 3. migrarea, ca runner-ul (marcajul legat de txid-ul acestei tranzactii)
SELECT set_config('gazpet.livrare_migrare', '20270321a_logistica_alerte_depasiri_extreme:' || txid_current(), true);
\ir ../migrations/20270321a_logistica_alerte_depasiri_extreme.sql
CREATE FUNCTION pg_temp.verifica_dupa(p_pas text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_n integer; v_noi integer;
BEGIN
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'b7da06a906f887e997dc6ae82a9b5bf2'
     OR md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) IS DISTINCT FROM 'ce4ea3a0e0983f4548a408153d1465e2' THEN
    RAISE EXCEPTION 'PROBA %: md5-urile de dupa migrare difera de cele din revenire (alerte %, declaratie %) - PG-ul clonei deparseaza altfel? de reverificat inainte de apply',
      p_pas, md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)), md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true));
  END IF;
  -- fiecare activ ascuns are acum rand critic "de verificat" pe tipul lui, iar declaratia il blocheaza
  SELECT count(*) INTO v_n FROM proba_ascunse p
   WHERE NOT EXISTS (SELECT 1 FROM public.v_logistica_alerte_globale g WHERE g.asset_id = p.activ_id AND g.tip = p.tip AND g.nivel = 'critic' AND g.mesaj LIKE 'de verificat: revizie dep%')
      OR EXISTS (SELECT 1 FROM public.v_declaratie_tehnica_status d WHERE d.activ_id = p.activ_id AND d.fara_service = false AND d.service_ok IS DISTINCT FROM false);
  IF v_n <> 0 THEN RAISE EXCEPTION 'PROBA %: % active ascunse fara rand critic "de verificat" / cu service_ok <> false', p_pas, v_n; END IF;
  SELECT count(*) INTO v_n FROM proba_fara_ore f
   WHERE NOT EXISTS (SELECT 1 FROM public.v_logistica_alerte_globale g WHERE g.asset_id = f.activ_id AND g.tip = 'revizie_ore' AND g.nivel = 'urgent' AND g.km_ramase IS NULL)
      OR EXISTS (SELECT 1 FROM public.v_declaratie_tehnica_status d WHERE d.activ_id = f.activ_id AND d.fara_service = false AND d.service_ok IS NOT NULL);
  IF v_n <> 0 THEN RAISE EXCEPTION 'PROBA %: % utilaje fara ore fara rand urgent cu scadenta necunoscuta / cu service_ok <> NULL', p_pas, v_n; END IF;
  -- randurile noi = exact activele ascunse + cele fara ore (si nimic nu a disparut)
  SELECT count(*) INTO v_noi FROM (SELECT g.tip, g.asset_id, g.km_ramase, g.nivel, g.mesaj FROM public.v_logistica_alerte_globale g
                                   EXCEPT ALL SELECT i.tip, i.asset_id, i.km_ramase, i.nivel, i.mesaj FROM proba_alerte_0 i) x;
  IF v_noi <> (SELECT count(*) FROM proba_ascunse) + (SELECT count(*) FROM proba_fara_ore) THEN
    RAISE EXCEPTION 'PROBA %: % randuri noi, asteptate % (ascunse) + % (fara ore)', p_pas, v_noi, (SELECT count(*) FROM proba_ascunse), (SELECT count(*) FROM proba_fara_ore);
  END IF;
  IF EXISTS (SELECT i.tip, i.asset_id, i.km_ramase, i.nivel, i.mesaj FROM proba_alerte_0 i EXCEPT ALL SELECT g.tip, g.asset_id, g.km_ramase, g.nivel, g.mesaj FROM public.v_logistica_alerte_globale g) THEN
    RAISE EXCEPTION 'PROBA %: randuri de dinainte au disparut', p_pas;
  END IF;
  -- r1 P1: randul critic al utilajelor "depasit" cu ore necunoscute e identic (mesajul vechi, fara "de verificat")
  SELECT count(*) INTO v_n FROM proba_depasit_fara_ore f
   WHERE NOT EXISTS (SELECT 1 FROM public.v_logistica_alerte_globale g JOIN proba_alerte_0 i ON i.asset_id = g.asset_id AND i.tip = g.tip AND i.nivel = g.nivel AND i.mesaj = g.mesaj
                      WHERE g.asset_id = f.activ_id AND g.tip = 'revizie_ore' AND g.nivel = 'critic' AND g.mesaj NOT LIKE '%de verificat%');
  IF v_n <> 0 THEN RAISE EXCEPTION 'PROBA %: % utilaje depasite cu ore necunoscute nu mai au randul critic identic', p_pas, v_n; END IF;
  -- declaratia: nimic altceva schimbat
  SELECT count(*) INTO v_n FROM proba_decl_0 i FULL JOIN public.v_declaratie_tehnica_status d ON d.activ_id = i.activ_id
   WHERE i.activ_id IS NULL OR d.activ_id IS NULL OR (to_jsonb(i) - 'service_ok' - 'poate_emite_declaratie') IS DISTINCT FROM (to_jsonb(d) - 'service_ok' - 'poate_emite_declaratie')
      OR (i.service_ok IS DISTINCT FROM d.service_ok AND i.activ_id NOT IN (SELECT activ_id FROM proba_ascunse UNION SELECT activ_id FROM proba_fara_ore));
  IF v_n <> 0 THEN RAISE EXCEPTION 'PROBA %: % randuri ale declaratiei schimbate in afara activelor vizate', p_pas, v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.v_logistica_alerte_globale g WHERE g.nivel NOT IN ('critic', 'urgent', 'aproape')) THEN
    RAISE EXCEPTION 'PROBA %: nivel necunoscut ecranului', p_pas;
  END IF;
  RAISE NOTICE 'OK %: % alerte dupa (+% noi: % depasiri extreme "de verificat" + % scadente necunoscute); declaratia blocheaza exact activele vizate',
    p_pas, (SELECT count(*) FROM public.v_logistica_alerte_globale), v_noi, (SELECT count(*) FROM proba_ascunse), (SELECT count(*) FROM proba_fara_ore);
END $f$;
SELECT pg_temp.verifica_dupa('dupa aplicare');

-- 4. revenirea, cu marcajul ei
SELECT set_config('gazpet.livrare_migrare', '20270321a_logistica_alerte_depasiri_extreme_ROLLBACK:' || txid_current(), true);
\ir ../revenire/20270321a_logistica_alerte_depasiri_extreme_ROLLBACK.sql
DO $rev$ BEGIN
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'db2838940bd1921b49d3eee75cd9a1f4'
     OR md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION 'PROBA revenire: md5-urile nu au revenit la cele de azi';
  END IF;
  IF pg_temp.poza_alerte() IS DISTINCT FROM (SELECT a FROM proba_poza_0) OR pg_temp.poza_decl() IS DISTINCT FROM (SELECT d FROM proba_poza_0) THEN
    RAISE EXCEPTION 'PROBA revenire: alertele / declaratia difera de fotografia de dinainte';
  END IF;
  RAISE NOTICE 'OK revenire: md5-urile de azi; alertele si declaratia = fotografia de dinainte (octet cu octet)';
END $rev$;

-- 5. re-aplicarea: determinism
SELECT set_config('gazpet.livrare_migrare', '20270321a_logistica_alerte_depasiri_extreme:' || txid_current(), true);
\ir ../migrations/20270321a_logistica_alerte_depasiri_extreme.sql
SELECT pg_temp.verifica_dupa('dupa re-aplicare');
DO $fin$ BEGIN RAISE NOTICE 'PROBA_20270321a_GATA (urmeaza ROLLBACK: clona ramane neschimbata; aplicarea reala = runner-ul, apply -> revenire -> re-apply)'; END $fin$;
ROLLBACK;
