-- Version 20270307200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270307b - Probe teren: DESCHIDERE OPT-IN pentru rolul "teren" (varianta A din planul r4), INAINTEA activarii hook-ului de token.
--   Azi modulul Probe teren (ecranul /m src/ProbeTerenMobil.jsx, RPC-urile E1 / E2a) merge pe rolul authenticated: dreptul probe_teren_drept
--   (owner sau user_module_access 'probe_teren') + politicile RLS TO authenticated. Dupa hook, conturile teren primesc rolul SQL 'teren'
--   (ZERO drepturi pe tabele) si ar pierde modulul. Aici modulul devine accesibil AMBELOR roluri pe O SINGURA cale: functii DEFINER.
-- DEPENDENTA: se aplica DOAR dupa 20270307a (calea ERP a portalului; poarta fn_portal_porti_lipsa_erp in forma revizuita) si 20261115a
--   (Probe E2a). Preflight-ul cere ambele in forma revizuita.
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * probe_teren_acces(p_scriere) (NOUA, predicatul UNIC al accesului, L19): dreptul probe_teren_drept(p_scriere) PRIMUL; apoi, pentru
--     orice cont cu rand conturi_teren (in ORICE stare) sau rolul SQL real 'teren' => EXCLUSIV calea teren: rolul SQL real 'teren' +
--     fn_teren_eligibil (fisa activa, cont activ, nebanat) + fn_portal_sesiune_valida (poarta de 15 minute). Altfel (cont ERP) = dreptul,
--     ca azi. Fara parametru de identitate: auth.uid(). EXECUTE authenticated + teren (ecranul o intreaba ca sa arate modulul).
--   * 6 functii de CITIRE (NOI) fn_probe_teren_*: proiectele active, utilajele, tronsoanele unui proiect, calculele deschise ale unui proiect,
--     referintele tert (oferte / contracte), starea unui calcul. DEFINER, STABLE, search_path fix, coloane explicite, jsonb (fara plafonul
--     max-rows tacut al PostgREST) cu limita explicita (peste limita = eroare vizibila, L23). Fiecare verifica probe_teren_acces(false)
--     INAINTEA oricarei citiri; refuz generic 42501. Filtrul de rand = cel de azi, prin ACELEASI functii ca politicile (L19):
--       executie_proiecte / executie_tronsoane: fn_executie_acces_nerestrans() / fn_executie_acces_proprii_citire() (RESTRICTIVE
--       executie_acces_citire; politicile permisive sunt USING true); probe_oferte: fn_are_acces_ofertare() (probe_oferte_rls_sel);
--       logistica_active / contracte_terti: toate randurile (USING true / auth.uid() IS NOT NULL); probe_calcule / probe_exec_utilaje /
--       probe_log_executie / v_probe_raport: toate randurile pentru cine are dreptul (probe_teren_drept(false) le deschide azi).
--     Preflight-ul fixeaza politicile de citire de azi ale celor 9 tabele citite (direct sau prin v_probe_raport, inclusiv probe_log_utilaje)
--     + definitia vederii (amprenta); o politica schimbata = refuz.
--   * Scrierile: cele 6 RPC-uri ale ecranului (fn_probe_porneste / _citire / _schimba_faza / _opreste_utilaj / _inchide) + fn_probe_completeaza_
--     executie raman invelisuri ale writer-ului probe_teren_scrie (NESCHIMBAT), acum plpgsql: probe_teren_acces(true) INAINTE si DUPA writer
--     (dupa toate asteptarile lui: lacatul global, randul calculului, utilajele, obiectele pozelor); refuz = toata scrierea anulata. Payload-ul
--     catre writer e VERBATIM cel de azi (idempotenta pe cheie compara continutul). fn_probe_creeaza_teren: corpul 20261115a VERBATIM, cu
--     verificarea dreptului inlocuita de probe_teren_acces(true) si reverificata inaintea fiecarui RETURN (dupa lock-uri).
--   * GRANT EXECUTE teren pe: probe_teren_acces, cele 6 citiri, fn_probe_creeaza_teren si cele 5 RPC-uri de executie ale ecranului.
--     fn_probe_completeaza_executie (PV / responsabil, ecranul ERP) NU se deschide pentru teren. Nicio functie ajutatoare (probe_teren_drept,
--     _bazin, _norma, _referinta_exista, _statii_externe) nu se deschide pentru teren: citirile si scrierile le cheama ca proprietar.
--   * poarta NOUA fn_portal_porti_lipsa_probe() = poarta ERP (NEATINSA) + exceptiile exacte: 'functie:' scos DOAR pentru cele 13 functii de
--     mai sus, cu ACL exact {authenticated, postgres, teren} (intrari complete), DEFINER, proprietar postgres, search_path fix; amprentele
--     functiilor noi / redefinite si ale dependentelor; vederea v_probe_raport; nicio functie Probe executabila de anon. Portile E1 / F1 /
--     F1c / ERP NU se modifica. Postconditia: poarta Probe dupa = poarta ERP dinainte.
-- NU face: niciun drept pe tabele pentru teren (nici pe coloane), nicio politica noua, nimic pe storage (pozele: vezi raportul - punctul
--   storage e OPRIT, decizie separata), nicio schimbare pe user_module_access / is_owner / roluri, hook-ul ramane neactivat.
-- Identitate (L08): auth.uid() + rolul SQL real al sesiunii (current_setting('role'): SET ROLE cere apartenenta reala, nu un claim).
-- Ordinea lock-urilor (L06): neschimbata. Invelisurile si citirile NU iau lock-uri; writer-ul: lacatul global probe_teren_scriere -> randul
--   calculului FOR UPDATE -> utilaje / obiecte (ca in 20261114a / 20261115a); fn_probe_creeaza_teren: lacatul global -> proiectul FOR UPDATE ->
--   tronsonul FOR SHARE (ca in 20261115a). Accesul se reevalueaza DUPA ultima asteptare, intr-o instructiune noua (instantaneu nou, READ COMMITTED).
-- Fisa de securitate a-e: (a) citeste doar date ERP (proiecte, utilaje, probe) - fara continut extern nou (fotografiile raman pe calea de azi);
--   (b) scrie DOAR prin writer-ul Probe existent (calcule, citiri, intervale de utilaje, registrul operatiilor), fara mail / SMS, fara bani /
--   drepturi; (c) DEFINER postgres, search_path fix, identitatea = auth.uid() + rolul real; DOUA surse acum: profilul ERP cu dreptul (authenticated)
--   SAU contul teren cu dreptul + eligibilitate + sesiunea de 15 minute (teren); fara service_role; (d) doar cine are dreptul explicit Probe
--   (owner / user_module_access 'probe_teren'); anon / service_role fara EXECUTE; (e) nicio actiune noua care sa ceara confirmare umana
--   (inchiderea probei ramane la teren, ca azi).
-- Revenire: supabase/revenire/20270307b_probe_teren_opt_in_teren_ROLLBACK.sql (repune EXACT corpurile 20261114a / 20261115a si ACL-urile,
--   sterge functiile noi; datele scrise intre timp raman).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (doar CITESTE executie_proiecte / executie_tronsoane in functii DEFINER
--   fara SQL dinamic; fara izo / executie_* modificat, fara storage ACL).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307b_probe_teren_opt_in_teren:' || txid_current() THEN
    RAISE EXCEPTION '20270307b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270307b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE v text; s text; v_acl text[]; v_amp text;
  -- C_PREFLIGHT inceput
  c_inainte CONSTANT jsonb := '{"public.fn_are_acces_ofertare()":"f9e3859534e951febc041bbee35564ab",
    "public.fn_executie_acces_lista_cont(uuid, boolean)":"0cd9ec4702877ff2b32ab00329415651",
    "public.fn_executie_acces_nerestrans()":"54737b170e5c0a87a5f809d907070abb",
    "public.fn_executie_acces_nerestrans_cont(uuid)":"741df9a5fc7d1e072b8e37fb68c55cf5",
    "public.fn_executie_acces_proprii_citire()":"d70f2dac4512e38edd3ecef5947b5677",
    "public.fn_portal_angajat_eligibil(integer)":"e6e1bd423ed48a56ebf13eed7af2c15e",
    "public.fn_portal_jwt_sesiune()":"39ee5e857ee5f64c4305fb0ca0c30d8a",
    "public.fn_portal_sesiune_valida(uuid)":"2bb09ecb0669272a631d16e2ad339103",
    "public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)":"728aa0b9d52bec08718030a04d0c5257",
    "public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)":"b600447f9c412ff6484cd1e112a88160",
    "public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)":"2e9d0a5a1a4cbb1a4d2117c396093f0e",
    "public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)":"a4a0af532a60f8a54a9f155c1cc034d8",
    "public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)":"b5edd65ee9c60d1658155e938262f9cc",
    "public.fn_probe_porneste(bigint, jsonb, numeric, text, text)":"eb5d33ba3045957dc2db1cf5c5106aee",
    "public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)":"b0af30890a770d4ca5cce4760a8c4fcf",
    "public.fn_teren_eligibil(uuid)":"c3ee4b8ec669fc62beb19b12e5364875",
    "public.probe_teren_bazin(bigint)":"a740254ff6ba773ef459293802a6755b",
    "public.probe_teren_bord(bigint, numeric, boolean, text)":"129ec8c27c4fb59d45fd7e9fa7f50a9d",
    "public.probe_teren_drept(boolean)":"3532e11833de632ad342b2c40271ac12",
    "public.probe_teren_faze_guard()":"817ce81396a1a853927e295bcb09d359",
    "public.probe_teren_norma(bigint)":"83949843830438acf3f5c43100e08eb9",
    "public.probe_teren_poza(bigint, text, text)":"4af006a937faa6b5fd810ea8d867173a",
    "public.probe_teren_protejeaza()":"2a5e88a44d58ad777bc184a21eef6338",
    "public.probe_teren_referinta_exista(text, bigint)":"138fcd2a6d0a9f687426b78a157f1a6e",
    "public.probe_teren_scrie(text, bigint, jsonb, text)":"9386837df2f0b84b0f12efca8f340b46",
    "public.probe_teren_scrie_e1(text, bigint, jsonb, text)":"0cd794e0bb9df03b89189cc98e4246cb",
    "public.probe_teren_statii_externe(bigint)":"9d2ff608390d0b89e0f9f17a7dddfcfc"}'::jsonb;
  c_politici CONSTANT jsonb := '{"contracte_terti":"febf0f9700cba05a483eb037cc2d93be",
    "executie_proiecte":"197d70d99f8a9f558100979c2d09e73a",
    "executie_tronsoane":"b52187d68ea4773dd840ec58aa662dd0",
    "logistica_active":"45c10ee0ced8fbd84a8010c7b0439689",
    "probe_calcule":"e428e88d3c463538bff43730cf759c40",
    "probe_exec_utilaje":"265b3eaec0fdf23174c03eed4b5b17d3",
    "probe_log_executie":"5c8ab39f5ab317af6c9bb7b006d5e551",
    "probe_log_utilaje":"598c719a3280b1b871130caf36b4a1ce",
    "probe_oferte":"0b194dc3d72e106afe7c8ccffde9f7f5",
    "v_probe_raport":"5e4668ceb09c66ab086aad865479a628"}'::jsonb;
  -- C_PREFLIGHT sfarsit
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND (p.proname IN ('probe_teren_acces', 'fn_portal_porti_lipsa_probe') OR p.proname ~ '^fn_probe_teren_')) THEN
    RAISE EXCEPTION '20270307b: obiectele deschiderii Probe exista deja (aplicata?)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR to_regprocedure('public.fn_portal_porti_lipsa_erp()') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.v_probe_raport') IS NULL THEN
    RAISE EXCEPTION '20270307b: lipsesc obiectele de baza (20270307a / Probe E2a aplicate?)';
  END IF;
  -- 20270307a aplicata in forma revizuita: corpul portii ERP (aceeasi constanta ca revenirea ei)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_erp()'))
       IS DISTINCT FROM '578f49078d280b468014e47b024e2c82' THEN
    RAISE EXCEPTION '20270307b: poarta ERP (20270307a) nu e cea revizuita - nimic schimbat';
  END IF;
  -- functiile redefinite aici + dependentele caii (corp | DEFINER | proprietar | configuratie | volatilitate, formula portilor F1 / F1c / ERP)
  FOR s IN SELECT jsonb_object_keys(c_inainte) LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS DISTINCT FROM (c_inainte ->> s) THEN
      RAISE EXCEPTION '20270307b: % lipseste sau nu e in forma revizuita - nimic schimbat', s;
    END IF;
  END LOOP;
  -- ACL-ul celor 7 RPC-uri de scriere: exact {authenticated, postgres} (20261114a / 20261115a), pe intrari COMPLETE
  FOREACH s IN ARRAY ARRAY['public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)',
      'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)', 'public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)',
      'public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)',
      'public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)',
      'public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)',
      'public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)'] LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF v_acl IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']::text[] THEN
      RAISE EXCEPTION '20270307b: ACL-ul % nu e cel revizuit (%) - nimic schimbat', s, v_acl;
    END IF;
  END LOOP;
  -- "aceleasi randuri ca azi": politicile de CITIRE (SELECT / ALL) pentru authenticated pe cele 9 tabele citite direct sau prin v_probe_raport
  -- (Jakarinos r1 P1: si probe_log_utilaje, citit de vedere) + definitia vederii; o politica
  -- noua / schimbata = refuz (filtrul de rand al functiilor de citire trebuie revazut intai)
  FOR s IN SELECT jsonb_object_keys(c_politici) LOOP
    IF s = 'v_probe_raport' THEN
      SELECT md5(pg_get_viewdef('public.v_probe_raport'::regclass) || '|' || coalesce(c.reloptions::text, '')) INTO v_amp
        FROM pg_class c WHERE c.oid = 'public.v_probe_raport'::regclass;
    ELSE
      SELECT md5(coalesce(string_agg(po.polname::text || '|' || po.polcmd::text || '|' || po.polpermissive::text || '|'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), ''), chr(30) ORDER BY po.polname COLLATE "C"), '')
                 || '#' || c.relrowsecurity::text || c.relforcerowsecurity::text)
        INTO v_amp FROM pg_class c LEFT JOIN pg_policy po ON po.polrelid = c.oid AND po.polcmd IN ('r', '*')
          AND (0::oid = ANY (po.polroles) OR 'authenticated'::regrole = ANY (po.polroles))
       WHERE c.oid = to_regclass('public.' || s) GROUP BY c.relrowsecurity, c.relforcerowsecurity;
    END IF;
    IF v_amp IS DISTINCT FROM (c_politici ->> s) THEN
      RAISE EXCEPTION '20270307b: politicile de citire / definitia % difera de cele revizuite - nimic schimbat', s;
    END IF;
  END LOOP;
  -- coloanele citite de functiile noi (plpgsql nu le verifica la creare)
  FOR v IN SELECT x FROM unnest(ARRAY['executie_proiecte:id,nume,cod_intern,activ', 'executie_tronsoane:id,cod,denumire,proiect_id,ordine',
      'logistica_active:id,cod_intern,marca,model,nr_inmatriculare',
      'probe_calcule:id,proiect_id,tronson_id,tip_fluid,status,beneficiar_tip,tert_client,tert_ref_tip,tert_ref_id,tert_ref_text,faza_curenta,ora_start',
      'probe_exec_utilaje:id,calc_id,active_id,rol,ora_stop', 'probe_log_executie:id,calc_id,faza,limita_faza,ora_citire,presiune_citita_bar',
      'probe_oferte:id,nr_oferta,client', 'contracte_terti:id,numar_contract,denumire,partener_text',
      'v_probe_raport:calc_id,status,durata_reala_h,faze,citiri_hidraulice']) x LOOP
    IF EXISTS (SELECT 1 FROM unnest(string_to_array(split_part(v, ':', 2), ',')) col
                WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || split_part(v, ':', 1))
                                    AND a.attname = col AND a.attnum > 0 AND NOT a.attisdropped)) THEN
      RAISE EXCEPTION '20270307b: coloanele citite din % lipsesc - nimic schimbat', split_part(v, ':', 1);
    END IF;
  END LOOP;
  -- starea INAINTE: poarta ERP (postconditia: poarta Probe dupa = poarta ERP dinainte) + drepturile EXECUTE ale lui authenticated / teren
  PERFORM set_config('gazpet.probe_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_erp(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.probe_auth_inainte', coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('authenticated', p.oid, 'EXECUTE')), ''), true);
  PERFORM set_config('gazpet.probe_teren_inainte', coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('teren', p.oid, 'EXECUTE')), ''), true);
END $stare$;

-- --- 1. Predicatul unic al accesului la modulul Probe (L19) ------------------------------------------------------------------------------
-- Dreptul PRIMUL (aceeasi definitie ca azi); apoi calea se alege din date + rolul real: orice rand conturi_teren al lui auth.uid() (orice stare)
-- sau rolul SQL 'teren' = EXCLUSIV calea teren (rolul real teren + eligibil + sesiunea de 15 minute). Intoarce doar true / false.
CREATE FUNCTION public.probe_teren_acces(p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF p_scriere IS NULL OR v_uid IS NULL OR public.probe_teren_drept(p_scriere) IS NOT TRUE THEN
    RETURN false;
  END IF;
  IF current_setting('role', true) IS NOT DISTINCT FROM 'teren'
     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid) THEN
    RETURN current_setting('role', true) IS NOT DISTINCT FROM 'teren'
       AND public.fn_teren_eligibil(v_uid) IS TRUE AND public.fn_portal_sesiune_valida(v_uid) IS TRUE;
  END IF;
  RETURN true;
END $fn$;

-- --- 2. Citirile ecranului (aceleasi randuri si coloane ca citirile directe de azi) -------------------------------------------------------
-- Proiectele active vizibile apelantului: politicile de azi = executie_proiecte_select (true) AND executie_acces_citire (RESTRICTIVE).
CREATE FUNCTION public.fn_probe_teren_proiecte() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_toate boolean; v_lista bigint[]; v_n bigint; v jsonb;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  v_toate := public.fn_executie_acces_nerestrans();
  v_lista := public.fn_executie_acces_proprii_citire();
  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nume', e.nume, 'cod_intern', e.cod_intern) ORDER BY e.nume, e.id), '[]'::jsonb)
    INTO v_n, v FROM public.executie_proiecte e
   WHERE e.activ IS TRUE AND (v_toate IS TRUE OR e.id = ANY (v_lista));
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  RETURN v;
END $fn$;

-- Utilajele (logistica_active: politica de citire de azi = true). Coloanele REALE ale tabelului (nu exista "nume" / "cod").
CREATE FUNCTION public.fn_probe_teren_active() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_n bigint; v jsonb;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'cod_intern', a.cod_intern, 'marca', a.marca, 'model', a.model,
           'nr_inmatriculare', a.nr_inmatriculare) ORDER BY a.cod_intern, a.id), '[]'::jsonb)
    INTO v_n, v FROM public.logistica_active a;
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  RETURN v;
END $fn$;

-- Tronsoanele unui proiect, cu aceeasi restrictie de proiect ca politica executie_acces_citire de pe executie_tronsoane.
CREATE FUNCTION public.fn_probe_teren_tronsoane(p_proiect_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_toate boolean; v_lista bigint[]; v_n bigint; v jsonb;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  IF p_proiect_id IS NULL THEN
    RAISE EXCEPTION 'pt_proiect: proiect obligatoriu' USING ERRCODE = '22023';
  END IF;
  v_toate := public.fn_executie_acces_nerestrans();
  v_lista := public.fn_executie_acces_proprii_citire();
  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'cod', t.cod, 'denumire', t.denumire) ORDER BY t.ordine, t.id), '[]'::jsonb)
    INTO v_n, v FROM public.executie_tronsoane t
   WHERE t.proiect_id = p_proiect_id AND (v_toate IS TRUE OR t.proiect_id = ANY (v_lista));
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  RETURN v;
END $fn$;

-- Calculele deschise (planificata / in_executie) ale unui proiect: cu dreptul Probe, azi toate randurile sunt vizibile.
CREATE FUNCTION public.fn_probe_teren_calcule(p_proiect_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_n bigint; v jsonb;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  IF p_proiect_id IS NULL THEN
    RAISE EXCEPTION 'pt_proiect: proiect obligatoriu' USING ERRCODE = '22023';
  END IF;
  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'proiect_id', c.proiect_id, 'tronson_id', c.tronson_id, 'tip_fluid', c.tip_fluid,
           'status', c.status, 'beneficiar_tip', c.beneficiar_tip, 'tert_client', c.tert_client, 'tert_ref_tip', c.tert_ref_tip,
           'tert_ref_id', c.tert_ref_id, 'tert_ref_text', c.tert_ref_text, 'faza_curenta', c.faza_curenta, 'ora_start', c.ora_start)
           ORDER BY c.id DESC), '[]'::jsonb)
    INTO v_n, v FROM public.probe_calcule c
   WHERE c.proiect_id = p_proiect_id AND c.status IN ('planificata', 'in_executie');
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  RETURN v;
END $fn$;

-- Referintele tert: ofertele (politica de azi: fn_are_acces_ofertare; fara ea = lista goala, ca azi) sau contractele (toate).
CREATE FUNCTION public.fn_probe_teren_referinte(p_tip text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_n bigint := 0; v jsonb := '[]'::jsonb;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  IF p_tip IS NOT DISTINCT FROM 'oferta' THEN
    IF public.fn_are_acces_ofertare() IS TRUE THEN
      SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'nr_oferta', o.nr_oferta, 'client', o.client) ORDER BY o.id DESC), '[]'::jsonb)
        INTO v_n, v FROM public.probe_oferte o;
    END IF;
  ELSIF p_tip IS NOT DISTINCT FROM 'contract' THEN
    SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numar_contract', k.numar_contract, 'denumire', k.denumire,
             'partener_text', k.partener_text) ORDER BY k.id DESC), '[]'::jsonb)
      INTO v_n, v FROM public.contracte_terti k;
  ELSE
    RAISE EXCEPTION 'pt_date: tip de referinta invalid' USING ERRCODE = '22023';
  END IF;
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  RETURN v;
END $fn$;

-- Starea unui calcul: calculul, utilajele active, citirile, raportul (v_probe_raport). Calcul inexistent = pt_proba.
CREATE FUNCTION public.fn_probe_teren_stare(p_calc_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_calc jsonb; v_utilaje jsonb; v_citiri jsonb; v_raport jsonb; v_n bigint;
BEGIN
  IF public.probe_teren_acces(false) IS NOT TRUE THEN
    RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object('id', c.id, 'tip_fluid', c.tip_fluid, 'status', c.status, 'faza_curenta', c.faza_curenta, 'ora_start', c.ora_start,
           'beneficiar_tip', c.beneficiar_tip, 'tert_client', c.tert_client)
    INTO v_calc FROM public.probe_calcule c WHERE c.id = p_calc_id;
  IF v_calc IS NULL THEN
    RAISE EXCEPTION 'pt_proba: proba inexistenta' USING ERRCODE = 'P0002';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('active_id', e.active_id, 'rol', e.rol) ORDER BY e.id), '[]'::jsonb)
    INTO v_utilaje FROM public.probe_exec_utilaje e WHERE e.calc_id = p_calc_id AND e.ora_stop IS NULL;
  SELECT count(*), coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'faza', l.faza, 'limita_faza', l.limita_faza, 'ora_citire', l.ora_citire,
           'presiune_citita_bar', l.presiune_citita_bar) ORDER BY l.ora_citire, l.id), '[]'::jsonb)
    INTO v_n, v_citiri FROM public.probe_log_executie l WHERE l.calc_id = p_calc_id;
  IF v_n > 5000 THEN
    RAISE EXCEPTION 'pt_limita: prea multe randuri' USING ERRCODE = '54000';
  END IF;
  SELECT jsonb_build_object('calc_id', r.calc_id, 'status', r.status, 'durata_reala_h', r.durata_reala_h, 'faze', r.faze,
           'citiri_hidraulice', r.citiri_hidraulice)
    INTO v_raport FROM public.v_probe_raport r WHERE r.calc_id = p_calc_id;
  IF v_raport IS NULL THEN
    RAISE EXCEPTION 'pt_proba: proba inexistenta' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object('calcul', v_calc, 'utilaje', v_utilaje, 'citiri', v_citiri, 'raport', v_raport);
END $fn$;

-- --- 3. Scrierile: accesul INAINTE si DUPA writer-ul neschimbat (payload VERBATIM; refuzul de dupa = toata scrierea anulata) ---------------
CREATE OR REPLACE FUNCTION public.fn_probe_porneste(p_calc_id bigint,p_utilaje jsonb,p_presiune_bar numeric,p_poza_manometru text,p_cheie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_porneste_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('porneste',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'presiune',p_presiune_bar,'poza_manometru',p_poza_manometru),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_porneste_20270307b$;
CREATE OR REPLACE FUNCTION public.fn_probe_citire(p_calc_id bigint,p_presiune_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_confirma_salt boolean,p_motiv_salt text,p_cheie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_citire_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('citire',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'presiune',p_presiune_bar,'poza_manometru',p_poza_manometru,'observatii',p_observatii,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_citire_20270307b$;
CREATE OR REPLACE FUNCTION public.fn_probe_opreste_utilaj(p_calc_id bigint,p_active_id bigint,p_ore_bord numeric,p_poza text,p_motiv text,p_observatii text,p_inlocuitor jsonb,p_cheie text,p_confirma_salt boolean DEFAULT false,p_motiv_salt text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_opreste_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('opreste_utilaj',p_calc_id,jsonb_build_object('active_id',p_active_id,'ore_bord',p_ore_bord,'poza',p_poza,'motiv',p_motiv,'observatii',p_observatii,'inlocuitor',p_inlocuitor,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_opreste_20270307b$;
CREATE OR REPLACE FUNCTION public.fn_probe_inchide(p_calc_id bigint,p_rezultat text,p_presiune_finala_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_cheie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_inchide_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('inchide',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'rezultat',p_rezultat,'presiune',p_presiune_finala_bar,'poza_manometru',p_poza_manometru,'observatii',p_observatii),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_inchide_20270307b$;
CREATE OR REPLACE FUNCTION public.fn_probe_completeaza_executie(p_calc_id bigint,p_config_real_id bigint,p_temperatura_c numeric,p_operator_nume text,p_responsabil_nume text,p_pv_path text,p_pv_generat_la timestamptz,p_aep_diagrama_path text,p_cheie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_completeaza_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('completeaza_executie',p_calc_id,jsonb_build_object(
   'config_real_id',p_config_real_id,'temperatura_c',p_temperatura_c,
   'operator_nume',p_operator_nume,'responsabil_nume',p_responsabil_nume,
   'pv_path',p_pv_path,'pv_generat_la',p_pv_generat_la,'aep_diagrama_path',p_aep_diagrama_path),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_completeaza_20270307b$;
CREATE OR REPLACE FUNCTION public.fn_probe_schimba_faza(p_calc_id bigint,p_faza_noua text,p_presiune_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_confirma_salt boolean,p_motiv_salt text,p_cheie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_schimba_20270307b$
DECLARE v_rez jsonb;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  v_rez := public.probe_teren_scrie('schimba_faza',p_calc_id,jsonb_build_object('faza_noua',p_faza_noua,'presiune',p_presiune_bar,
 'poza_manometru',p_poza_manometru,'utilaje',p_utilaje,'observatii',p_observatii,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
  -- L01: dupa toate asteptarile writer-ului (lacatul global, randul calculului, utilajele, pozele)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_rez;
END $pt3_schimba_20270307b$;
-- Crearea din teren: corpul 20261115a VERBATIM; dreptul inlocuit de probe_teren_acces(true), reverificat inaintea fiecarui RETURN.
CREATE OR REPLACE FUNCTION public.fn_probe_creeaza_teren(p_proiect_id bigint,p_tronson_id bigint,p_tip_fluid text,p_beneficiar_tip text,p_tert_ref_tip text,p_tert_ref_id bigint,p_tert_ref_text text,p_tert_client text,p_cheie text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt3_creeaza_20270307b$
DECLARE op public.probe_teren_operatii%ROWTYPE; payload jsonb; v_id bigint;
  v_tronson bigint:=p_tronson_id; v_nr_tronsoane bigint; v_unic_tronson bigint;
BEGIN
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  IF p_cheie IS NULL OR length(btrim(p_cheie)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'pt_cheie: cheie obligatorie'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('probe_teren_scriere'));
  payload:=jsonb_build_object('proiect_id',p_proiect_id,'tronson_id',p_tronson_id,'tip_fluid',p_tip_fluid,'beneficiar_tip',p_beneficiar_tip,
    'tert_ref_tip',p_tert_ref_tip,'tert_ref_id',p_tert_ref_id,'tert_ref_text',p_tert_ref_text,'tert_client',p_tert_client);
  SELECT * INTO op FROM public.probe_teren_operatii WHERE cheie=p_cheie;
  IF FOUND THEN
    IF op.actiune<>'creeaza_teren' OR op.continut IS DISTINCT FROM payload OR op.creat_de IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'pt_cheie_conflict: alt continut sau autor'; END IF;
    -- L01: dupa lacatul global
    IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
    RETURN op.calc_id;
  END IF;
  IF p_tip_fluid IS NULL OR p_tip_fluid NOT IN ('aer','apa') THEN RAISE EXCEPTION 'pt_faza_tip: tip fluid invalid'; END IF;
  IF p_proiect_id IS NULL THEN RAISE EXCEPTION 'pt_proiect: proiect obligatoriu pentru orice beneficiar'; END IF;
  PERFORM 1 FROM public.executie_proiecte WHERE id=p_proiect_id FOR UPDATE; -- lock exclusiv: un tronson nou concurent nu poate trece intre numarare si completare
  IF NOT FOUND THEN RAISE EXCEPTION 'pt_proiect: proiect inexistent'; END IF;
  SELECT count(*),min(id) INTO v_nr_tronsoane,v_unic_tronson FROM public.executie_tronsoane WHERE proiect_id=p_proiect_id;
  IF v_tronson IS NULL THEN
    IF v_nr_tronsoane>=2 THEN RAISE EXCEPTION 'pt_tronson: selectati tronsonul lucrarii'; END IF;
    v_tronson:=v_unic_tronson;
  END IF;
  IF v_tronson IS NOT NULL THEN
    PERFORM 1 FROM public.executie_tronsoane WHERE id=v_tronson AND proiect_id=p_proiect_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'pt_tronson: tronsonul nu apartine proiectului'; END IF;
  END IF;
  IF p_beneficiar_tip IS NULL OR p_beneficiar_tip NOT IN ('gazpet','tert') OR (p_beneficiar_tip='gazpet' AND p_proiect_id IS NULL) THEN RAISE EXCEPTION 'pt_beneficiar: beneficiar sau proiect invalid'; END IF;
  IF p_beneficiar_tip='tert' AND (p_tert_ref_tip IS NULL OR p_tert_ref_tip NOT IN ('oferta','contract','comanda') OR coalesce(btrim(p_tert_client),'')='') THEN RAISE EXCEPTION 'pt_beneficiar: referinta tert si client obligatorii'; END IF;
  -- CHECK-ul E1 si triggerul valideaza structural si existential referintele tert.
  INSERT INTO public.probe_calcule(proiect_id,tronson_id,tip_fluid,beneficiar_tip,tert_ref_tip,tert_ref_id,tert_ref_text,tert_client,
    creat_din_teren,status,created_by,dn_id,lungime_m,presiune_bar,config_id)
    VALUES(p_proiect_id,v_tronson,p_tip_fluid,p_beneficiar_tip,p_tert_ref_tip,p_tert_ref_id,p_tert_ref_text,p_tert_client,
      true,'planificata',auth.uid(),NULL,NULL,NULL,NULL) RETURNING id INTO v_id;
  INSERT INTO public.probe_teren_operatii(cheie,calc_id,actiune,continut,rezultat,creat_de)
    VALUES(p_cheie,v_id,'creeaza_teren',payload,jsonb_build_object('calc_id',v_id,'ora_server',now()),auth.uid());
  -- L01: dupa toate asteptarile (lacatul global, proiectul, tronsonul, cheile straine ale INSERT-ului)
  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;
  RETURN v_id;
END $pt3_creeaza_20270307b$;

-- --- 4. Poarta Probe (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatorul) ------------------------------------------------
-- = poarta ERP (fn_portal_porti_lipsa_erp, NEATINSA) cu exceptiile deschiderii Probe declarate exact:
--   * cele 13 functii executabile de teren: E1 le raporteaza 'functie:<sig>'; scoase DOAR daca sunt DEFINER, proprietar postgres,
--     search_path fix si EXECUTE exact {authenticated, postgres, teren} (intrari complete); altfel 'probe functie:';
--   * fn_probe_completeaza_executie: EXECUTE exact {authenticated, postgres} (teren NU); altfel 'probe functie:';
--   * nicio functie Probe (probe_teren_* / fn_probe_*) executabila de anon / PUBLIC; altfel 'probe functie:';
--   * amprenta functiilor noi / redefinite si a dependentelor caii (writer-ul, pozele, contorul, dreptul, eligibilitatea, sesiunea, filtrele
--     de proiect / oferta, triggerele) + definitia vederii v_probe_raport; altfel 'probe amprenta:';
--   * poarta insasi INVOKER, proprietar postgres, search_path fix, EXECUTE doar postgres.
-- Dreptul lui teren pe ORICE tabel / coloana / secventa ramane raportat de E1 ('relatie:' / 'secventa:') si NU se scoate niciodata aici.
CREATE FUNCTION public.fn_portal_porti_lipsa_probe() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; s text; v_acl text[]; v_amp text;
  c_teren CONSTANT text[] := ARRAY['public.probe_teren_acces(boolean)', 'public.fn_probe_teren_proiecte()', 'public.fn_probe_teren_active()',
    'public.fn_probe_teren_tronsoane(bigint)', 'public.fn_probe_teren_calcule(bigint)', 'public.fn_probe_teren_referinte(text)',
    'public.fn_probe_teren_stare(bigint)', 'public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)',
    'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)', 'public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)',
    'public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)',
    'public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)',
    'public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)'];
  c_erp CONSTANT text[] := ARRAY['public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)'];
  -- C_AMPRENTE_PROBE inceput
  c_amprente CONSTANT jsonb := '{"public.fn_are_acces_ofertare()":"f9e3859534e951febc041bbee35564ab",
    "public.fn_executie_acces_lista_cont(uuid, boolean)":"0cd9ec4702877ff2b32ab00329415651",
    "public.fn_executie_acces_nerestrans()":"54737b170e5c0a87a5f809d907070abb",
    "public.fn_executie_acces_nerestrans_cont(uuid)":"741df9a5fc7d1e072b8e37fb68c55cf5",
    "public.fn_executie_acces_proprii_citire()":"d70f2dac4512e38edd3ecef5947b5677",
    "public.fn_portal_angajat_eligibil(integer)":"e6e1bd423ed48a56ebf13eed7af2c15e",
    "public.fn_portal_jwt_sesiune()":"39ee5e857ee5f64c4305fb0ca0c30d8a",
    "public.fn_portal_sesiune_valida(uuid)":"2bb09ecb0669272a631d16e2ad339103",
    "public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text)":"dda01500f849975217883aa216eb66d4",
    "public.fn_probe_completeaza_executie(bigint, bigint, numeric, text, text, text, timestamp with time zone, text, text)":"e6e37ba3ef7ffb4ee3cb10cd7221a5f2",
    "public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text)":"7828e1c2325079f902dcfd3e800fab1c",
    "public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)":"1011b33e9425891a3afca23049eaee15",
    "public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text)":"ba86993d5025f6b8d9dfd5728f18cc1b",
    "public.fn_probe_porneste(bigint, jsonb, numeric, text, text)":"4a9b33c5c56da3a76dba4a2ba752bc36",
    "public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text)":"a5ffb9b6e5cfc2f78998b8117e273be6",
    "public.fn_probe_teren_active()":"c2dc9316d113e735897d19b640291f75",
    "public.fn_probe_teren_calcule(bigint)":"0818e68f7278159925310b5b6e15d06d",
    "public.fn_probe_teren_proiecte()":"69497520664c5aa401c4cfa5e1625e6c",
    "public.fn_probe_teren_referinte(text)":"6947bc88a182ea7a58999f317d80f669",
    "public.fn_probe_teren_stare(bigint)":"31c71a106e7bdb4ed999fe34481a6bb9",
    "public.fn_probe_teren_tronsoane(bigint)":"5903314c3463e9d7a6a7614900f379f5",
    "public.fn_teren_eligibil(uuid)":"c3ee4b8ec669fc62beb19b12e5364875",
    "public.probe_teren_acces(boolean)":"90c051bb6f1f5e0f93db0c0d4adcb6d3",
    "public.probe_teren_bazin(bigint)":"a740254ff6ba773ef459293802a6755b",
    "public.probe_teren_bord(bigint, numeric, boolean, text)":"129ec8c27c4fb59d45fd7e9fa7f50a9d",
    "public.probe_teren_drept(boolean)":"3532e11833de632ad342b2c40271ac12",
    "public.probe_teren_faze_guard()":"817ce81396a1a853927e295bcb09d359",
    "public.probe_teren_norma(bigint)":"83949843830438acf3f5c43100e08eb9",
    "public.probe_teren_poza(bigint, text, text)":"4af006a937faa6b5fd810ea8d867173a",
    "public.probe_teren_protejeaza()":"2a5e88a44d58ad777bc184a21eef6338",
    "public.probe_teren_referinta_exista(text, bigint)":"138fcd2a6d0a9f687426b78a157f1a6e",
    "public.probe_teren_scrie(text, bigint, jsonb, text)":"9386837df2f0b84b0f12efca8f340b46",
    "public.probe_teren_scrie_e1(text, bigint, jsonb, text)":"0cd794e0bb9df03b89189cc98e4246cb",
    "public.probe_teren_statii_externe(bigint)":"9d2ff608390d0b89e0f9f17a7dddfcfc"}'::jsonb;
  c_vedere CONSTANT text := 'b6adda3f95a9a7786098cfeca4456834';
  -- C_AMPRENTE_PROBE sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_erp();
  FOREACH s IN ARRAY c_teren || c_erp LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF to_regprocedure(s) IS NOT NULL
       AND v_acl IS NOT DISTINCT FROM (CASE WHEN s = ANY (c_teren)
             THEN ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'teren|postgres|EXECUTE|false']
             ELSE ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'] END)::text[]
       AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                     AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
      IF s = ANY (c_teren) THEN
        v := array_remove(v, 'functie:' || s);
      END IF;
    ELSE
      v := array_append(v, 'probe functie:' || s);
    END IF;
  END LOOP;
  -- nicio functie a modulului executabila de anon (direct sau prin PUBLIC)
  FOR s IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname ~ '^(probe_teren_|fn_probe_)' AND has_function_privilege('anon', p.oid, 'EXECUTE')
           ORDER BY 1 LOOP
    v := array_append(v, 'probe functie:anon ' || s);
  END LOOP;
  FOR s IN SELECT jsonb_object_keys(c_amprente) ORDER BY 1 LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS NULL OR v_amp IS DISTINCT FROM (c_amprente ->> s) THEN
      v := array_append(v, 'probe amprenta:' || s);
    END IF;
  END LOOP;
  IF to_regclass('public.v_probe_raport') IS NULL
     OR (SELECT md5(pg_get_viewdef(c.oid) || '|' || coalesce(c.reloptions::text, '') || '|' || pg_get_userbyid(c.relowner))
           FROM pg_class c WHERE c.oid = to_regclass('public.v_probe_raport')) IS DISTINCT FROM c_vedere THEN
    v := array_append(v, 'probe amprenta:public.v_probe_raport');
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'probe functie:public.fn_portal_porti_lipsa_probe()');
  END IF;
  RETURN v;
END $fn$;

-- --- 5. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------------
REVOKE ALL ON FUNCTION public.probe_teren_acces(boolean), public.fn_probe_teren_proiecte(), public.fn_probe_teren_active(),
  public.fn_probe_teren_tronsoane(bigint), public.fn_probe_teren_calcule(bigint), public.fn_probe_teren_referinte(text),
  public.fn_probe_teren_stare(bigint), public.fn_portal_porti_lipsa_probe()
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.probe_teren_acces(boolean), public.fn_probe_teren_proiecte(), public.fn_probe_teren_active(),
  public.fn_probe_teren_tronsoane(bigint), public.fn_probe_teren_calcule(bigint), public.fn_probe_teren_referinte(text),
  public.fn_probe_teren_stare(bigint)
  TO authenticated, teren;
GRANT EXECUTE ON FUNCTION public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text),
  public.fn_probe_porneste(bigint, jsonb, numeric, text, text), public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text),
  public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text),
  public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text),
  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)
  TO teren;

-- --- 6. Postconditii ----------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_inainte text := current_setting('gazpet.probe_porti_inainte', true); v_dupa text[];
BEGIN
  v_dupa := public.fn_portal_porti_lipsa_probe();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION '20270307b: poarta Probe difera de poarta ERP dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  -- drepturile EXECUTE in public: authenticated = inainte + EXACT acces + 6 citiri; teren = inainte + EXACT cele 13; nimic retras
  IF (SELECT array_agg(x ORDER BY x) FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
          EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.probe_auth_inainte', true), chr(30))) y) d)
       IS DISTINCT FROM ARRAY['fn_probe_teren_active()', 'fn_probe_teren_calcule(bigint)', 'fn_probe_teren_proiecte()',
         'fn_probe_teren_referinte(text)', 'fn_probe_teren_stare(bigint)', 'fn_probe_teren_tronsoane(bigint)', 'probe_teren_acces(boolean)']::text[]
     OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.probe_auth_inainte', true), chr(30))) y
                EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND has_function_privilege('authenticated', p.oid, 'EXECUTE'))
     OR (SELECT array_agg(x ORDER BY x) FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege('teren', p.oid, 'EXECUTE')
          EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.probe_teren_inainte', true), chr(30))) y) d)
       IS DISTINCT FROM ARRAY['fn_probe_citire(bigint,numeric,text,jsonb,text,boolean,text,text)',
         'fn_probe_creeaza_teren(bigint,bigint,text,text,text,bigint,text,text,text)', 'fn_probe_inchide(bigint,text,numeric,text,jsonb,text,text)',
         'fn_probe_opreste_utilaj(bigint,bigint,numeric,text,text,text,jsonb,text,boolean,text)', 'fn_probe_porneste(bigint,jsonb,numeric,text,text)',
         'fn_probe_schimba_faza(bigint,text,numeric,text,jsonb,text,boolean,text,text)', 'fn_probe_teren_active()', 'fn_probe_teren_calcule(bigint)',
         'fn_probe_teren_proiecte()', 'fn_probe_teren_referinte(text)', 'fn_probe_teren_stare(bigint)', 'fn_probe_teren_tronsoane(bigint)',
         'probe_teren_acces(boolean)']::text[]
     OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.probe_teren_inainte', true), chr(30))) y
                EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND has_function_privilege('teren', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270307b: drepturile EXECUTE ale lui authenticated / teren nu sunt cele declarate';
  END IF;
  -- teren: niciun drept pe vreun tabel / vedere / coloana / secventa din public (si prin poarta E1, dar verificat si direct)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
               AND public.fn_portal_teren_rel_drept(c.oid) IS NOT FALSE) THEN
    RAISE EXCEPTION '20270307b: rolul teren are drepturi pe un tabel / o secventa din public';
  END IF;
  PERFORM set_config('gazpet.probe_porti_inainte', '', true);
  PERFORM set_config('gazpet.probe_auth_inainte', '', true);
  PERFORM set_config('gazpet.probe_teren_inainte', '', true);
END $post$;
