-- Version 20270229150000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270229d — Logistică / declarația tehnică: vehiculele Camion / Cap tractor (peste 3,5 t) nu mai cer rovinietă — plătesc taxa de drum pe km
-- (TollRo), nu rovinieta pe timp (decizia owner-ului 18.12.2026; spec „Parc auto — urmărire”, paw-data\out\parc_auto\SPEC_rovinieta_peste_3_5t.md).
-- O singură schimbare în v_declaratie_tehnica_status: la clasa 'auto', poate_emite_declaratie nu mai cere rovinieta valabilă când
-- cat_tip IN ('Camion','Cap tractor'). Restul (coloanele, rovinieta_ok / rovinieta_exp afișate ca azi, celelalte clase) e neschimbat.
-- NU se filtrează pe logistica_active.masa_maxima_kg (completat la puțini, greșit la autoturisme); autoutilitarele peste 3,5 t rămân pe
-- rovinietă până se confirmă masa din talon (decizie separată). Rândurile de rovinietă existente nu se ating.
-- Doar CREATE OR REPLACE VIEW (aceleași 15 coloane, aceleași tipuri, security_invoker păstrat, drepturile păstrate — verificate pre / post).
-- Definiția de dinainte: md5 d9f06ff58a5af4f1b04e1373f76833b4 (identică pe producție și pe clonă, 18.12.2026); cea nouă: md5 8f6ccc095813657bf4345b5474b94ed4.
-- Revenire: supabase/revenire/20270229d_logistica_rovinieta_peste_3_5t_ROLLBACK.sql. Ecranul: src/DeclaratieTehnicaSection.jsx (cerințele afișate).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229d_logistica_rovinieta_peste_3_5t:' || txid_current() THEN
    RAISE EXCEPTION '20270229d: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270229d: armare persistenta refuzata';
  END IF;
END $garda$;
-- coordonare DDL (L15): lock exclusiv pe view ÎNAINTEA verificării definiției; o altă schimbare concurentă așteaptă până la COMMIT
LOCK TABLE public.v_declaratie_tehnica_status IN ACCESS EXCLUSIVE MODE;

-- preflight: definiția curentă e cea revizuită (altfel cineva a schimbat-o între timp — oprire); drepturile, exact cele de azi
DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) <> 'd9f06ff58a5af4f1b04e1373f76833b4' THEN
    RAISE EXCEPTION '20270229d: v_declaratie_tehnica_status are altă definiție decât cea revizuită — nu se aplică';
  END IF;
  IF (SELECT relacl::text FROM pg_class WHERE oid = 'public.v_declaratie_tehnica_status'::regclass)
     IS DISTINCT FROM '{postgres=arwdDxtm/postgres,anon=arwdxt/postgres,authenticated=arwdxt/postgres,service_role=arwdDxtm/postgres}' THEN
    RAISE EXCEPTION '20270229d: drepturile view-ului diferă de cele revizuite — nu se aplică';
  END IF;
END $pre$;

CREATE OR REPLACE VIEW public.v_declaratie_tehnica_status WITH (security_invoker = on) AS
 WITH cat AS (
         SELECT a.id AS activ_id,
            COALESCE(a.fara_service_gazpet, false) AS fara_service,
            COALESCE(a.necesita_iscir, false) AS necesita_iscir,
            c.tip AS cat_tip,
                CASE
                    WHEN c.tip = ANY (ARRAY['Autoturism'::text, 'Autoutilitară'::text, 'Camion'::text, 'Cap tractor'::text]) THEN 'auto'::text
                    WHEN c.tip = ANY (ARRAY['Remorcă'::text, 'Semiremorcă'::text, 'Trailer'::text, 'Rulotă'::text]) THEN 'tractat'::text
                    WHEN c.tip = 'Container'::text THEN 'container'::text
                    ELSE 'utilaj'::text
                END AS clasa
           FROM logistica_active a
             LEFT JOIN logistica_categorii c ON c.id = a.categorie_id
          WHERE COALESCE(a.vandut, false) = false
        ), docvalid AS (
         SELECT d.entitate_id AS activ_id,
            t.nume AS tip_nume,
            max(d.data_expirare) AS exp
           FROM logistica_documente d
             JOIN logistica_tipuri_documente t ON t.id = d.tip_id
          WHERE d.entitate_tip::text = 'activ'::text AND (t.nume = ANY (ARRAY['ITP'::text, 'RCA'::text, 'Rovinietă'::text, 'ISCIR'::text])) AND d.data_expirare >= CURRENT_DATE
          GROUP BY d.entitate_id, t.nume
        ), service_dep AS (
         SELECT DISTINCT v_logistica_alerte_globale.asset_id AS activ_id
           FROM v_logistica_alerte_globale
          WHERE (v_logistica_alerte_globale.tip = ANY (ARRAY['revizie_data'::text, 'revizie_km'::text, 'revizie_ore'::text])) AND v_logistica_alerte_globale.nivel = 'critic'::text
        )
 SELECT cat.activ_id,
    cat.clasa,
    cat.cat_tip,
    cat.necesita_iscir,
    cat.fara_service,
    cat.fara_service OR sd.activ_id IS NULL AS service_ok,
    di.exp IS NOT NULL AS itp_ok,
    di.exp AS itp_exp,
    dr.exp IS NOT NULL AS rca_ok,
    dr.exp AS rca_exp,
    dv.exp IS NOT NULL AS rovinieta_ok,
    dv.exp AS rovinieta_exp,
    ds.exp IS NOT NULL AS iscir_ok,
    ds.exp AS iscir_exp,
        CASE cat.clasa
            WHEN 'auto'::text THEN (cat.fara_service OR sd.activ_id IS NULL) AND di.exp IS NOT NULL AND dr.exp IS NOT NULL AND (dv.exp IS NOT NULL OR (cat.cat_tip = ANY (ARRAY['Camion'::text, 'Cap tractor'::text])))
            WHEN 'tractat'::text THEN di.exp IS NOT NULL AND dr.exp IS NOT NULL
            WHEN 'utilaj'::text THEN (cat.fara_service OR sd.activ_id IS NULL) AND (NOT cat.necesita_iscir OR ds.exp IS NOT NULL)
            ELSE false
        END AS poate_emite_declaratie
   FROM cat
     LEFT JOIN service_dep sd ON sd.activ_id = cat.activ_id
     LEFT JOIN docvalid di ON di.activ_id = cat.activ_id AND di.tip_nume = 'ITP'::text
     LEFT JOIN docvalid dr ON dr.activ_id = cat.activ_id AND dr.tip_nume = 'RCA'::text
     LEFT JOIN docvalid dv ON dv.activ_id = cat.activ_id AND dv.tip_nume = 'Rovinietă'::text
     LEFT JOIN docvalid ds ON ds.activ_id = cat.activ_id AND ds.tip_nume = 'ISCIR'::text;

-- postcondiții: security_invoker păstrat, aceleași 15 coloane în aceeași ordine, drepturile neschimbate, definiția = cea revizuită
DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass AND 'security_invoker=on' = ANY (c.reloptions)) THEN
    RAISE EXCEPTION '20270229d: security_invoker lipsește pe v_declaratie_tehnica_status';
  END IF;
  IF (SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'v_declaratie_tehnica_status')
     <> 'activ_id,clasa,cat_tip,necesita_iscir,fara_service,service_ok,itp_ok,itp_exp,rca_ok,rca_exp,rovinieta_ok,rovinieta_exp,iscir_ok,iscir_exp,poate_emite_declaratie' THEN
    RAISE EXCEPTION '20270229d: coloanele v_declaratie_tehnica_status s-au schimbat';
  END IF;
  IF (SELECT relacl::text FROM pg_class WHERE oid = 'public.v_declaratie_tehnica_status'::regclass)
     IS DISTINCT FROM '{postgres=arwdDxtm/postgres,anon=arwdxt/postgres,authenticated=arwdxt/postgres,service_role=arwdDxtm/postgres}' THEN
    RAISE EXCEPTION '20270229d: drepturile view-ului s-au schimbat';
  END IF;
  IF md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) <> '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270229d: definiția rezultată diferă de cea revizuită';
  END IF;
END $post$;

DO $garda_fin$ BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229d_logistica_rovinieta_peste_3_5t:' || txid_current() THEN
    RAISE EXCEPTION '20270229d: garda finala invalida';
  END IF;
END $garda_fin$;
