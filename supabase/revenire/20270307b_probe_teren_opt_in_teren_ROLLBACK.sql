-- REVENIRE 20270307b_probe_teren_opt_in_teren. Versiunea 20270307200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Inchide deschiderea Probe pentru rolul teren: retrage EXECUTE-ul lui teren pe cele 6 RPC-uri de scriere ale ecranului, repune EXACT
-- (VERBATIM) invelisurile SQL din 20261114a / 20261115a si fn_probe_creeaza_teren din 20261115a, sterge probe_teren_acces, cele 6 citiri
-- fn_probe_teren_* si poarta Probe; amprentele si ACL-urile verificate la final (aceeasi formula ca portile F1 / F1c / ERP).
-- DATELE RAMAN: calculele / citirile / intervalele scrise intre timp (si de conturile teren) NU se sterg (sunt probe reale, cu registrul
--   operatiilor); revenirea le numara (NOTICE agregat) si NU refuza.
-- ORDINEA REVENIRILOR: 20270307b se revine INAINTEA lui 20270307a (poarta Probe o cheama pe cea ERP).
-- ATENTIE: dupa revenire, ecranul Probe din branch-ul acestei migrari (citirile prin fn_probe_teren_*) nu mai merge: revenirea se face odata
--   cu revenirea ecranului (deploy-ul anterior).
-- Ordinea lock-urilor (L06): nicio tabela blocata explicit; CREATE OR REPLACE / DROP iau doar randul functiei (lock_timeout 2 s).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307b_probe_teren_opt_in_teren_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270307b revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.probe_teren_acces(boolean)') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_probe()') IS NULL
     OR to_regprocedure('public.fn_portal_porti_lipsa_erp()') IS NULL THEN
    RAISE EXCEPTION '20270307b revenire: starea nu e cea pusa de migrare (sau 20270307a a fost revenita intai); nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

-- L14 / L15: INAINTEA oricarei schimbari, starea trebuie sa fie EXACT cea instalata de 20270307b: corpul portii Probe = cel revizuit (md5
-- generat de scripts/portal/probe_amprente.mjs) si poarta nu raporteaza nicio abatere 'probe ...' (amprentele functiilor noi / redefinite si
-- ale dependentelor, ACL-urile pe intrari complete, vederea, nimic pentru anon). O corectie ulterioara = refuz, nimic suprascris.
DO $deriva$
DECLARE v text[];
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()'))
       IS DISTINCT FROM
       -- C_MD5_POARTA_PROBE inceput
       '303ea2371199ce9b79b3ab3715e7d30f'
       -- C_MD5_POARTA_PROBE sfarsit
  THEN
    RAISE EXCEPTION '20270307b revenire: poarta Probe nu e cea instalata de migrare (modificata dupa aplicare?); nimic schimbat';
  END IF;
  SELECT array_agg(x) INTO v FROM unnest(public.fn_portal_porti_lipsa_probe()) x WHERE x LIKE 'probe %';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION '20270307b revenire: deriva fata de starea instalata de migrare (%); nimic schimbat', array_to_string(v, '; ');
  END IF;
  -- postconditia revenirii: poarta ERP de dupa = poarta Probe de acum (aceeasi stare, fara exceptiile deschiderii)
  PERFORM set_config('gazpet.probe_rev_porti', coalesce(array_to_string(public.fn_portal_porti_lipsa_probe(), chr(30)), 'NULL'), true);
END $deriva$;

DO $date$ DECLARE v_c bigint; v_o bigint; BEGIN
  -- doar informativ: ce au scris conturile teren raman (nu se sterg)
  SELECT count(*) INTO v_c FROM public.probe_calcule c WHERE EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = c.created_by);
  SELECT count(*) INTO v_o FROM public.probe_teren_operatii o WHERE EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = o.creat_de);
  RAISE NOTICE '20270307b revenire: raman (nu se sterg) % calcule si % operatii ale conturilor teren', v_c, v_o;
END $date$;

REVOKE EXECUTE ON FUNCTION public.fn_probe_creeaza_teren(bigint, bigint, text, text, text, bigint, text, text, text),
  public.fn_probe_porneste(bigint, jsonb, numeric, text, text), public.fn_probe_citire(bigint, numeric, text, jsonb, text, boolean, text, text),
  public.fn_probe_schimba_faza(bigint, text, numeric, text, jsonb, text, boolean, text, text),
  public.fn_probe_opreste_utilaj(bigint, bigint, numeric, text, text, text, jsonb, text, boolean, text),
  public.fn_probe_inchide(bigint, text, numeric, text, jsonb, text, text)
  FROM teren;
-- invelisurile: corpurile 20261114a / 20261115a, VERBATIM
CREATE OR REPLACE FUNCTION public.fn_probe_porneste(p_calc_id bigint,p_utilaje jsonb,p_presiune_bar numeric,p_poza_manometru text,p_cheie text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt_porneste_20261114a$
 SELECT public.probe_teren_scrie('porneste',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'presiune',p_presiune_bar,'poza_manometru',p_poza_manometru),p_cheie);
$pt_porneste_20261114a$;
CREATE OR REPLACE FUNCTION public.fn_probe_citire(p_calc_id bigint,p_presiune_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_confirma_salt boolean,p_motiv_salt text,p_cheie text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt_citire_20261114a$
 SELECT public.probe_teren_scrie('citire',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'presiune',p_presiune_bar,'poza_manometru',p_poza_manometru,'observatii',p_observatii,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
$pt_citire_20261114a$;
CREATE OR REPLACE FUNCTION public.fn_probe_opreste_utilaj(p_calc_id bigint,p_active_id bigint,p_ore_bord numeric,p_poza text,p_motiv text,p_observatii text,p_inlocuitor jsonb,p_cheie text,p_confirma_salt boolean DEFAULT false,p_motiv_salt text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt_opreste_20261114a$
 SELECT public.probe_teren_scrie('opreste_utilaj',p_calc_id,jsonb_build_object('active_id',p_active_id,'ore_bord',p_ore_bord,'poza',p_poza,'motiv',p_motiv,'observatii',p_observatii,'inlocuitor',p_inlocuitor,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
$pt_opreste_20261114a$;
CREATE OR REPLACE FUNCTION public.fn_probe_inchide(p_calc_id bigint,p_rezultat text,p_presiune_finala_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_cheie text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt_inchide_20261114a$
 SELECT public.probe_teren_scrie('inchide',p_calc_id,jsonb_build_object('utilaje',p_utilaje,'rezultat',p_rezultat,'presiune',p_presiune_finala_bar,'poza_manometru',p_poza_manometru,'observatii',p_observatii),p_cheie);
$pt_inchide_20261114a$;
CREATE OR REPLACE FUNCTION public.fn_probe_completeaza_executie(p_calc_id bigint,p_config_real_id bigint,p_temperatura_c numeric,p_operator_nume text,p_responsabil_nume text,p_pv_path text,p_pv_generat_la timestamptz,p_aep_diagrama_path text,p_cheie text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt_completeaza_20261114a$
 SELECT public.probe_teren_scrie('completeaza_executie',p_calc_id,jsonb_build_object(
   'config_real_id',p_config_real_id,'temperatura_c',p_temperatura_c,
   'operator_nume',p_operator_nume,'responsabil_nume',p_responsabil_nume,
   'pv_path',p_pv_path,'pv_generat_la',p_pv_generat_la,'aep_diagrama_path',p_aep_diagrama_path),p_cheie);
$pt_completeaza_20261114a$;
CREATE OR REPLACE FUNCTION public.fn_probe_schimba_faza(p_calc_id bigint,p_faza_noua text,p_presiune_bar numeric,p_poza_manometru text,p_utilaje jsonb,p_observatii text,p_confirma_salt boolean,p_motiv_salt text,p_cheie text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt2_schimba_20261115a$
 SELECT public.probe_teren_scrie('schimba_faza',p_calc_id,jsonb_build_object('faza_noua',p_faza_noua,'presiune',p_presiune_bar,
 'poza_manometru',p_poza_manometru,'utilaje',p_utilaje,'observatii',p_observatii,'confirma_salt',p_confirma_salt,'motiv_salt',p_motiv_salt),p_cheie);
$pt2_schimba_20261115a$;
-- crearea din teren: corpul 20261115a, VERBATIM
CREATE OR REPLACE FUNCTION public.fn_probe_creeaza_teren(p_proiect_id bigint,p_tronson_id bigint,p_tip_fluid text,p_beneficiar_tip text,p_tert_ref_tip text,p_tert_ref_id bigint,p_tert_ref_text text,p_tert_client text,p_cheie text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $pt2_creeaza_20261115a$
DECLARE op public.probe_teren_operatii%ROWTYPE; payload jsonb; v_id bigint;
  v_tronson bigint:=p_tronson_id; v_nr_tronsoane bigint; v_unic_tronson bigint;
BEGIN
  IF NOT public.probe_teren_drept(true) THEN RAISE EXCEPTION 'pt_acces: drept explicit de scriere probe_teren necesar' USING ERRCODE='42501'; END IF;
  IF p_cheie IS NULL OR length(btrim(p_cheie)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'pt_cheie: cheie obligatorie'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('probe_teren_scriere'));
  payload:=jsonb_build_object('proiect_id',p_proiect_id,'tronson_id',p_tronson_id,'tip_fluid',p_tip_fluid,'beneficiar_tip',p_beneficiar_tip,
    'tert_ref_tip',p_tert_ref_tip,'tert_ref_id',p_tert_ref_id,'tert_ref_text',p_tert_ref_text,'tert_client',p_tert_client);
  SELECT * INTO op FROM public.probe_teren_operatii WHERE cheie=p_cheie;
  IF FOUND THEN
    IF op.actiune<>'creeaza_teren' OR op.continut IS DISTINCT FROM payload OR op.creat_de IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'pt_cheie_conflict: alt continut sau autor'; END IF;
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
  RETURN v_id;
END $pt2_creeaza_20261115a$;
DROP FUNCTION public.fn_portal_porti_lipsa_probe();
DROP FUNCTION public.fn_probe_teren_stare(bigint);
DROP FUNCTION public.fn_probe_teren_referinte(text);
DROP FUNCTION public.fn_probe_teren_calcule(bigint);
DROP FUNCTION public.fn_probe_teren_tronsoane(bigint);
DROP FUNCTION public.fn_probe_teren_active();
DROP FUNCTION public.fn_probe_teren_proiecte();
DROP FUNCTION public.probe_teren_acces(boolean);

-- --- verificari la final -------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE s text; v_acl text[]; v_amp text;
  -- C_INAINTE_REV inceput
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
  -- C_INAINTE_REV sfarsit
BEGIN
  -- amprentele de dinaintea migrarii (aceleasi constante ca preflight-ul ei): invelisurile, crearea, dependentele
  FOR s IN SELECT jsonb_object_keys(c_inainte) LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS DISTINCT FROM (c_inainte ->> s) THEN
      RAISE EXCEPTION '20270307b revenire: % nu a revenit la forma de dinainte', s;
    END IF;
  END LOOP;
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
      RAISE EXCEPTION '20270307b revenire: ACL-ul % nu a revenit (%)', s, v_acl;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND (p.proname IN ('probe_teren_acces', 'fn_portal_porti_lipsa_probe') OR p.proname ~ '^fn_probe_teren_')) THEN
    RAISE EXCEPTION '20270307b revenire: functiile deschiderii Probe nu au fost sterse';
  END IF;
  IF coalesce(array_to_string(public.fn_portal_porti_lipsa_erp(), chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.probe_rev_porti', true) THEN
    RAISE EXCEPTION '20270307b revenire: poarta ERP de dupa nu e starea dinainte: %', array_to_string(public.fn_portal_porti_lipsa_erp(), '; ');
  END IF;
  PERFORM set_config('gazpet.probe_rev_porti', '', true);
END $post$;
