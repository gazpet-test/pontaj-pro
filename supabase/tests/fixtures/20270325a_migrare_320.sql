-- Version 20270320100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270320a - Drepturi pe module in baza de date: Achizitii (comenzi furnizor, linii, aprobari), Financiar (facturi emise, contorul de serii),
--   Executie (situatii de plata, linii, ajustari), Magazie (stocuri, miscari, transferuri) si Logistica (alimentari, card, bonuri, bonuri
--   comune, cesiuni, rezervoare). 18 tabele, fara coloane noi, fara schimbari de date.
-- De ce: pe aceste tabele politicile de azi cer doar un cont autentificat; dupa aceasta migrare BAZA decide (L07), pe toate caile (PostgREST
--   direct, ecran, edge):
--   * scriere = doar cine are dreptul modulului (predicatele EXISTENTE acolo unde exista: fn_cf_drept_achizitii_intern,
--     fn_logistica_alocari_poate_scrie; altfel aceeasi regula ca ecranul: owner / nivel pe modul / bifa de profil; facturile = owner sau
--     admin / editor pe financiar - viewer-ul nu mai emite, pentru ca marcarea situatiei de plata i-ar fi picat in gol);
--   * aprobarea unei comenzi = doar pe randul propriu (profile_id = auth.uid()), doar status / decis_la / comentariu;
--   * autorul (created_by / creator_id) il pune serverul din auth.uid() (L08), iar coloanele de identitate ale comenzii furnizor nu pot purta
--     alt cont decat cel care scrie;
--   * transferurile interne si contorul de serii se scriu doar prin functiile existente (fn_transfer_executa, fn_get_next_nr_factura): din
--     client doar citire; functiile de stoc chemate din ecran (fn_stoc_ajustare, fn_transfer_executa, fn_consum_executa - DEFINER, deci
--     ocolesc politicile) primesc aceeasi poarta de drept in fata: corpul existent devine *_intern (neexecutabil de clienti), iar numele vechi
--     devine o functie cu semnatura identica ce verifica dreptul modulului si cheama corpul; fn_cf_intra_stoc (care cheama transferul din
--     interior) e refacuta cu acelasi corp, doar cu apelul mutat pe *_intern;
--   * conturile restranse pe proiect raman restranse (politicile RESTRICTIVE executie_acces_* nu sunt atinse, iar PRE le cere textual);
--   * anon: niciun drept pe cele 18 tabele; service_role neschimbat (functiile edge); regula contorului de serii (fn_get_next_nr_factura, pe rol)
--     ramane cum e.
-- Identitate (L08): auth.uid(); NULL = refuz. Trigger-ele sunt SECURITY INVOKER si deosebesc serverul (lista explicita: service_role =
--   functiile edge, postgres = administrare / runner) de orice alt rol, tratat ca client (authenticated / anon prin PostgREST); predicatele de
--   drept sunt functii DEFINER fara argumente (o singura definitie, L19). Predicatele EXISTENTE interne (fn_cf_drept_achizitii_intern,
--   fn_logistica_alocari_poate_scrie) NU sunt executabile de clienti (20270110a / 20270227b le-au retras EXECUTE): politicile nu le cheama
--   direct, ci prin predicatele noi DEFINER (proprietar postgres), care le pot chema pentru client; testul le probeaza ca authenticated.
-- Ordinea lock-urilor (L06): cele 18 tabele, alfabetic, intr-o singura instructiune, ACCESS EXCLUSIVE NOWAIT (un trigger in lucru pe
--   stocuri_miscari / stocuri tine randuri: migrarea nu asteapta dupa el si nu poate intra in deadlock - pica imediat, fara urme, si se reia),
--   tinute pana la COMMIT.
-- Forma de pornire (L15): PRE cere EXACT exportul productiei din 26.12.2026 (textul celor 64 de politici, drepturile, coloanele, forma
--   predicatelor existente - care trebuie sa si refuze o identitate necunoscuta / lipsa -, functiile de stoc si fn_cf_intra_stoc cu corpul si
--   atributele lor); amprenta de dinainte / dupa cuprinde si inchiderea dependentelor (functiile chemate dupa nume, in lant, si auth.uid()).
-- Revenire: supabase/revenire/20270320a_acces_bani_stoc_motorina_ROLLBACK.sql (refuza la orice deriva fata de forma livrata, inclusiv a
--   functiilor vecine si a lantului lor; reface EXACT politicile, drepturile, numele functiilor de stoc si corpul fn_cf_intra_stoc din export).
-- Interogarea de productie dinaintea aplicarii (cine a scris in ultimele 120 de zile si nu ar mai avea drept):
--   supabase/tests/20270320a_acces_productie_citire.sql - fara raspunsul ei migrarea nu se aplica.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270320a_acces_bani_stoc_motorina:' || txid_current() THEN
    RAISE EXCEPTION '20270320a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270320a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270320a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-urile INAINTEA verificarilor, in ordinea fixa (alfabetic), tinute pana la COMMIT
LOCK TABLE public.comenzi_furnizor, public.comenzi_furnizor_aprobari, public.comenzi_furnizor_linii, public.executie_situatii_plata,
  public.executie_situatii_plata_linii, public.executie_sl_ajustari, public.facturi_emise, public.facturi_serii_counter,
  public.logistica_alimentari, public.logistica_alimentari_card, public.logistica_bonuri_carburant, public.logistica_bonuri_comune,
  public.logistica_cesiuni_subcontractor, public.logistica_rezervoare, public.stocuri, public.stocuri_miscari, public.transferuri_interne,
  public.transferuri_linii IN ACCESS EXCLUSIVE MODE NOWAIT;

-- >>> AMPRENTA_ACCES v2 (identic in migrare, revenire si starea probei; test: supabase/tests/20270320a_acces_migrare.test.js)
-- Forma completa a celor 18 tabele: coloanele (tip, NOT NULL, implicit, ACL pe coloana), constrangerile, indecsii, trigger-ele ne-interne,
-- proprietarul / RLS / drepturile (sortate), TOATE politicile lor, functiile de care depind regulile (definitia completa, proprietar, drepturi
-- sortate: fn_acces_*, functiile trigger-elor de pe cele 18 tabele, predicatele existente, functiile de stoc si cele care le cheama, contorul
-- de serii) si forma coloanelor citite din profiles / user_module_access. Obiectele lipsa = NULL / lipsesc din lista.
CREATE OR REPLACE FUNCTION pg_temp.ac_tabele() RETURNS oid[] LANGUAGE sql STABLE AS $t$
  SELECT ARRAY['public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_aprobari'::regclass, 'public.comenzi_furnizor_linii'::regclass,
    'public.executie_situatii_plata'::regclass, 'public.executie_situatii_plata_linii'::regclass, 'public.executie_sl_ajustari'::regclass,
    'public.facturi_emise'::regclass, 'public.facturi_serii_counter'::regclass, 'public.logistica_alimentari'::regclass,
    'public.logistica_alimentari_card'::regclass, 'public.logistica_bonuri_carburant'::regclass, 'public.logistica_bonuri_comune'::regclass,
    'public.logistica_cesiuni_subcontractor'::regclass, 'public.logistica_rezervoare'::regclass, 'public.stocuri'::regclass,
    'public.stocuri_miscari'::regclass, 'public.transferuri_interne'::regclass, 'public.transferuri_linii'::regclass]::oid[]
$t$;
CREATE OR REPLACE FUNCTION pg_temp.ac_acl(p_acl aclitem[], p_tip "char", p_owner oid) RETURNS text LANGUAGE sql STABLE AS $acl$
  SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '=' || a.privilege_type
           || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS x
      FROM aclexplode(coalesce(p_acl, acldefault(p_tip, p_owner))) a) q
$acl$;
CREATE OR REPLACE FUNCTION pg_temp.ac_politici() RETURNS text LANGUAGE sql STABLE AS $pol$
  SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
           || (SELECT string_agg(q.n, '+' ORDER BY q.n COLLATE "C") FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
           || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
           ORDER BY po.polrelid::regclass::text COLLATE "C", po.polname COLLATE "C")
    FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele())
$pol$;
CREATE OR REPLACE FUNCTION pg_temp.ac_functii() RETURNS oid[] LANGUAGE sql STABLE AS $fnc$
  -- functiile de care depind regulile: trigger-ele celor 18 tabele, predicatele fn_acces_*, lista fixa, auth.uid() - si INCHIDEREA lor:
  -- orice functie din public chemata dupa nume din corpul uneia deja in lista (pana nu mai apare nimic nou)
  WITH RECURSIVE s(o) AS (
    (SELECT t.tgfoid FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = ANY (pg_temp.ac_tabele())
     UNION SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 9) = 'fn_acces_'
     UNION SELECT to_regprocedure(n)::oid FROM unnest(ARRAY['auth.uid()', 'public.fn_is_app_owner(uuid)', 'public.fn_cf_drept_achizitii_intern(uuid)', 'public.fn_facturi_pdf_acces()',
       'public.fn_logistica_alocari_poate_scrie()', 'public.fn_executie_acces_nerestrans()', 'public.fn_executie_acces_proprii_citire()', 'public.fn_executie_acces_proprii_scriere()',
       'public.fn_executie_acces_nerestrans_cont(uuid)', 'public.fn_executie_acces_lista_cont(uuid, boolean)', 'public.fn_get_next_nr_factura(text)',
       'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)', 'public.fn_cf_receptie_adauga(uuid, bigint, numeric, numeric)', 'public.fn_stoc_sterge_pozitie(bigint)',
       'public.fn_stoc_ajustare(text, bigint, text, text, numeric, text)', 'public.fn_stoc_ajustare_intern(text, bigint, text, text, numeric, text)',
       'public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb)', 'public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb)',
       'public.fn_consum_executa(text, bigint, text, text, text, jsonb)', 'public.fn_consum_executa_intern(text, bigint, text, text, text, jsonb)',
       'public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)', 'public.fn_cf_retur_anuleaza(uuid, bigint, text)',
       'public.fn_cf_retur_inchide_fara_inlocuire(uuid, bigint, text)', 'public.fn_cf_reconciliaza_linie(uuid, bigint, numeric, text)',
       'public.fn_factura_ataseaza_pdf(bigint, text, text)', 'public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text)',
       'public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text)']) n
      WHERE to_regprocedure(n) IS NOT NULL)
    UNION
    SELECT p2.oid FROM s JOIN pg_proc p1 ON p1.oid = s.o
      JOIN pg_proc p2 ON p2.pronamespace = 'public'::regnamespace AND p2.oid <> p1.oid
     WHERE p1.prosrc LIKE '%' || p2.proname || '%' AND p1.prosrc ~ ('\m' || p2.proname || '\M')
  )
  SELECT coalesce(array_agg(DISTINCT s.o ORDER BY s.o), '{}'::oid[]) FROM s
$fnc$;
CREATE OR REPLACE FUNCTION pg_temp.ac_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attrelid::regclass::text COLLATE "C", a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = ANY (pg_temp.ac_tabele()) AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text COLLATE "C", k.conname COLLATE "C")
       FROM pg_constraint k WHERE k.conrelid = ANY (pg_temp.ac_tabele())),
    (SELECT string_agg(x.d, ',' ORDER BY x.d COLLATE "C") FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i WHERE i.indrelid = ANY (pg_temp.ac_tabele())) x),
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C")
       FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = ANY (pg_temp.ac_tabele())),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(pg_temp.ac_acl(c.relacl, 'r'::"char", c.relowner), '-'), ',' ORDER BY c.relname COLLATE "C")
       FROM pg_class c WHERE c.oid = ANY (pg_temp.ac_tabele())),
    pg_temp.ac_politici(),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.oid = ANY (pg_temp.ac_functii())),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attrelid::regclass::text COLLATE "C", a.attname COLLATE "C")
       FROM pg_attribute a WHERE NOT a.attisdropped
        AND ((a.attrelid = 'public.profiles'::regclass AND a.attname IN ('id', 'is_owner', 'can_manage_stoc', 'can_create_comenzi', 'can_process_achizitii'))
          OR (a.attrelid = 'public.user_module_access'::regclass AND a.attname IN ('profile_id', 'module', 'access_level'))))))
$amprenta$;
-- <<< AMPRENTA_ACCES v2

DO $pre$
DECLARE v text; v_strain uuid := gen_random_uuid();
BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') OR cardinality(pg_temp.ac_tabele()) <> 18 THEN
    RAISE EXCEPTION '20270320a: lipsesc obiectele de baza';
  END IF;
  -- predicatele existente, refolosite (L19): forma din export (DEFINER, tipul intors, proprietarul, search_path fix, fara alte semnaturi cu
  -- acelasi nume) ...
  v := (SELECT string_agg(p.oid::regprocedure::text || ':' || p.prosecdef::text || ':' || format_type(p.prorettype, NULL) || ':' || pg_get_userbyid(p.proowner) || ':'
                        || coalesce(array_to_string(p.proconfig, ';'), '-'), ' | ' ORDER BY p.oid::regprocedure::text COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_is_app_owner(uuid)'), to_regprocedure('public.fn_cf_drept_achizitii_intern(uuid)'),
                 to_regprocedure('public.fn_logistica_alocari_poate_scrie()'), to_regprocedure('public.fn_executie_acces_nerestrans()'), to_regprocedure('public.fn_executie_acces_proprii_scriere()')));
  IF v IS DISTINCT FROM 'fn_cf_drept_achizitii_intern(uuid):true:boolean:postgres:search_path=public, pg_temp | fn_executie_acces_nerestrans():true:boolean:postgres:search_path=public, pg_temp'
      || ' | fn_executie_acces_proprii_scriere():true:bigint[]:postgres:search_path=public, pg_temp | fn_is_app_owner(uuid):true:boolean:postgres:search_path=public, pg_temp'
      || ' | fn_logistica_alocari_poate_scrie():true:boolean:postgres:search_path=public, pg_temp'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND p.proname IN ('fn_is_app_owner', 'fn_cf_drept_achizitii_intern', 'fn_logistica_alocari_poate_scrie', 'fn_executie_acces_nerestrans', 'fn_executie_acces_proprii_scriere')) <> 5 THEN
    RAISE EXCEPTION '20270320a: predicatele existente (fn_is_app_owner, fn_cf_drept_achizitii_intern, fn_logistica_alocari_poate_scrie, fn_executie_acces_*) nu au forma din export - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- ... si NU dau drept unei identitati necunoscute sau lipsa (un predicat deja slabit, de felul "SELECT true", ar face regulile noi gaurite).
  -- fn_executie_acces_nerestrans() e prin constructie adevarata pentru un cont FARA randuri de restrictie (asa sunt tinute conturile restranse:
  -- prin rand explicit), deci pe identitatea necunoscuta nu se cere falsa; ea nu da singura niciun drept (regulile Executiei o combina cu
  -- predicatul de modul). Fara identitate trebuie sa fie falsa.
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_strain) THEN RAISE EXCEPTION '20270320a: identitatea de proba exista - reia'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_strain, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', v_strain::text, true);
  IF auth.uid() IS DISTINCT FROM v_strain OR public.fn_is_app_owner(v_strain) IS TRUE OR public.fn_cf_drept_achizitii_intern(v_strain) IS TRUE
     OR public.fn_logistica_alocari_poate_scrie() IS TRUE
     OR coalesce(cardinality(public.fn_executie_acces_proprii_scriere()), 0) <> 0 THEN
    RAISE EXCEPTION '20270320a: predicatele existente dau drept unei identitati necunoscute - de vazut intai cu omul, nimic schimbat';
  END IF;
  PERFORM set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  IF auth.uid() IS NOT NULL OR public.fn_is_app_owner(NULL) IS TRUE OR public.fn_cf_drept_achizitii_intern(NULL) IS TRUE
     OR public.fn_logistica_alocari_poate_scrie() IS TRUE OR public.fn_executie_acces_nerestrans() IS TRUE
     OR coalesce(cardinality(public.fn_executie_acces_proprii_scriere()), 0) <> 0 THEN
    RAISE EXCEPTION '20270320a: predicatele existente dau drept fara identitate - de vazut intai cu omul, nimic schimbat';
  END IF;
  -- ... si au CORPUL din migrarile lor (baseline revizuit: 20261209a, 20261213a, 20270110a, 20270227b - md5(prosrc) pe textul dintre $$, LF);
  -- fn_is_app_owner e dinaintea istoricului din repo si ramane pe forma + comportament. O forma corecta cu alt corp (de ex. restrictia pe proiect
  -- scoasa) se opreste aici, inainte ca amprenta de pornire sa o inregistreze ca stare buna.
  v := (SELECT string_agg(p.proname || ':' || md5(p.prosrc), ' | ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_cf_drept_achizitii_intern(uuid)'), to_regprocedure('public.fn_logistica_alocari_poate_scrie()'),
                 to_regprocedure('public.fn_executie_acces_nerestrans()'), to_regprocedure('public.fn_executie_acces_proprii_scriere()')));
  IF v IS DISTINCT FROM 'fn_cf_drept_achizitii_intern:4199571f0ae2403ff4ee871358b8ec7f | fn_executie_acces_nerestrans:b863c5324684dbf4eb9af81474fbc4e1'
      || ' | fn_executie_acces_proprii_scriere:d789f4fffefcf4f61b101f20e375b82f | fn_logistica_alocari_poate_scrie:4372f65347dd0c73abe769ea148afc09' THEN
    RAISE EXCEPTION '20270320a: predicatele existente nu au corpul din migrarile lor (baseline) - de vazut intai cu omul, nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- nimic de-al acestei migrari nu exista deja (a doua aplicare / alt lucru cu acelasi nume)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 9) = 'fn_acces_')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_stoc_ajustare_intern', 'fn_transfer_executa_intern', 'fn_consum_executa_intern'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND left(t.tgname, 10) = 'trg_acces_')
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele())
                  AND po.polname IN ('cf_creare', 'cf_modificare', 'cf_stergere', 'cfa_creare', 'cfa_decizie', 'cfl_scriere', 'sl_citire', 'sl_creare', 'sl_modificare', 'sl_stergere',
                    'linii_sl_creare', 'linii_sl_modificare', 'linii_sl_stergere', 'sl_ajustari_citire', 'sl_ajustari_creare', 'sl_ajustari_modificare', 'sl_ajustari_stergere',
                    'facturi_creare', 'facturi_modificare', 'logistica_alimentari_creare', 'logistica_alimentari_modificare', 'logistica_alimentari_stergere',
                    'logistica_alimentari_card_creare', 'logistica_alimentari_card_modificare', 'logistica_alimentari_card_stergere',
                    'logistica_bonuri_carburant_creare', 'logistica_bonuri_carburant_modificare', 'logistica_bonuri_carburant_stergere',
                    'bon_comun_creare', 'bon_comun_modificare', 'bon_comun_stergere', 'cesiuni_creare', 'cesiuni_modificare',
                    'logistica_rezervoare_creare', 'logistica_rezervoare_modificare', 'logistica_rezervoare_stergere', 'stocuri_modificare', 'sm_creare')) THEN
    RAISE EXCEPTION '20270320a: obiectele migrarii exista deja (aplicata?) - nimic schimbat';
  END IF;
  -- forma de AZI (exportul productiei): coloanele citite / scrise de reguli, cu tipul exact
  IF (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attrelid::regclass::text COLLATE "C", a.attname COLLATE "C")
        FROM pg_attribute a WHERE NOT a.attisdropped AND a.attnum > 0
         AND ((a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname IN ('emisa_de', 'confirmare_juridica_de', 'receptie_mp_profile', 'receptie_achizitii_profile', 'predare_achizitii_profile', 'primire_magazioner_profile'))
           OR (a.attrelid = 'public.comenzi_furnizor_aprobari'::regclass AND a.attname IN ('profile_id', 'status', 'decis_la', 'comentariu', 'semnat_de'))
           OR (a.attrelid = 'public.executie_sl_ajustari'::regclass AND a.attname = 'created_by')
           OR (a.attrelid = 'public.facturi_emise'::regclass AND a.attname = 'created_by')
           OR (a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'created_by')
           OR (a.attrelid = 'public.logistica_cesiuni_subcontractor'::regclass AND a.attname = 'creator_id')
           OR (a.attrelid = 'public.stocuri'::regclass AND a.attname IN ('prag_minim', 'cost_mediu'))
           OR (a.attrelid = 'public.stocuri_miscari'::regclass AND a.attname = 'created_by')
           OR (a.attrelid = 'public.profiles'::regclass AND a.attname IN ('id', 'is_owner', 'can_manage_stoc', 'can_create_comenzi', 'can_process_achizitii'))
           OR (a.attrelid = 'public.user_module_access'::regclass AND a.attname IN ('profile_id', 'module', 'access_level'))))
     IS DISTINCT FROM 'comenzi_furnizor.confirmare_juridica_de:uuid:false,comenzi_furnizor.emisa_de:uuid:false,comenzi_furnizor.predare_achizitii_profile:uuid:false,'
       || 'comenzi_furnizor.primire_magazioner_profile:uuid:false,comenzi_furnizor.receptie_achizitii_profile:uuid:false,comenzi_furnizor.receptie_mp_profile:uuid:false,'
       || 'comenzi_furnizor_aprobari.comentariu:text:false,comenzi_furnizor_aprobari.decis_la:timestamp with time zone:false,comenzi_furnizor_aprobari.profile_id:uuid:true,'
       || 'comenzi_furnizor_aprobari.semnat_de:uuid:false,comenzi_furnizor_aprobari.status:text:true,executie_sl_ajustari.created_by:uuid:false,facturi_emise.created_by:uuid:false,'
       || 'logistica_alimentari.created_by:uuid:false,logistica_cesiuni_subcontractor.creator_id:uuid:false,profiles.can_create_comenzi:boolean:true,profiles.can_manage_stoc:boolean:true,'
       || 'profiles.can_process_achizitii:boolean:true,profiles.id:uuid:true,profiles.is_owner:boolean:true,stocuri.cost_mediu:numeric:false,stocuri.prag_minim:numeric:false,'
       || 'stocuri_miscari.created_by:uuid:false,user_module_access.access_level:text:true,user_module_access.module:text:true,user_module_access.profile_id:uuid:true'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.user_module_access'::regclass AND k.contype = 'u' AND pg_get_constraintdef(k.oid) = 'UNIQUE (profile_id, module)') THEN
    RAISE EXCEPTION '20270320a: coloanele citite de reguli nu sunt cele din export - nimic schimbat';
  END IF;
  -- politicile de azi, exact (fara cele RESTRICTIVE executie_acces_*, care raman si sunt doar numarate)
  v := (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':' || array_to_string(po.polroles::regrole[], '+') || ':'
                        || coalesce(regexp_replace(pg_get_expr(po.polqual, po.polrelid), '\s+', ' ', 'g'), '-') || ':'
                        || coalesce(regexp_replace(pg_get_expr(po.polwithcheck, po.polrelid), '\s+', ' ', 'g'), '-'), ' | '
                        ORDER BY po.polrelid::regclass::text COLLATE "C", po.polname COLLATE "C")
          FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele()) AND left(po.polname, 14) <> 'executie_acces');
  IF v IS DISTINCT FROM
       'comenzi_furnizor.cf_select:r:true:authenticated:true:- | comenzi_furnizor.cf_write:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | comenzi_furnizor_aprobari.cfa_delete:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = auth.uid()) AND (p.is_owner = true)))):-'
    || ' | comenzi_furnizor_aprobari.cfa_insert:a:true:authenticated:-:(auth.uid() IS NOT NULL) | comenzi_furnizor_aprobari.cfa_select:r:true:authenticated:true:-'
    || ' | comenzi_furnizor_aprobari.cfa_update:w:true:authenticated:((profile_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = auth.uid()) AND (p.is_owner = true)))) OR (EXISTS ( SELECT 1 FROM comenzi_furnizor_aprobari mea WHERE ((mea.comanda_furnizor_id = comenzi_furnizor_aprobari.comanda_furnizor_id) AND (mea.profile_id = auth.uid()))))):-'
    || ' | comenzi_furnizor_linii.cfl_select:r:true:authenticated:true:- | comenzi_furnizor_linii.cfl_write:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | executie_situatii_plata.situatii_plata_all_auth:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | executie_situatii_plata_linii.linii_sl_delete:d:true:authenticated:(auth.uid() IS NOT NULL):- | executie_situatii_plata_linii.linii_sl_insert:a:true:authenticated:-:(auth.uid() IS NOT NULL)'
    || ' | executie_situatii_plata_linii.linii_sl_select:r:true:authenticated:(auth.uid() IS NOT NULL):- | executie_situatii_plata_linii.linii_sl_update:w:true:authenticated:(auth.uid() IS NOT NULL):-'
    || ' | executie_sl_ajustari.sl_ajustari_all_auth:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | facturi_emise.facturi_delete:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):-'
    || ' | facturi_emise.facturi_insert:a:true:authenticated:-:(auth.uid() IS NOT NULL) | facturi_emise.facturi_select:r:true:authenticated:(auth.uid() IS NOT NULL):-'
    || ' | facturi_emise.facturi_update:w:true:authenticated:(auth.uid() IS NOT NULL):-'
    || ' | facturi_serii_counter.counter_select:r:true:authenticated:(auth.uid() IS NOT NULL):- | facturi_serii_counter.counter_update:w:true:authenticated:(auth.uid() IS NOT NULL):-'
    || ' | logistica_alimentari.logistica_alimentari_delete_authenticated:d:true:authenticated:(auth.uid() IS NOT NULL):- | logistica_alimentari.logistica_alimentari_insert_authenticated:a:true:authenticated:-:(auth.uid() IS NOT NULL)'
    || ' | logistica_alimentari.logistica_alimentari_select_authenticated:r:true:authenticated:true:- | logistica_alimentari.logistica_alimentari_update_authenticated:w:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | logistica_alimentari_card.logistica_alimentari_card_delete_authenticated:d:true:authenticated:(auth.uid() IS NOT NULL):- | logistica_alimentari_card.logistica_alimentari_card_insert_authenticated:a:true:authenticated:-:(auth.uid() IS NOT NULL)'
    || ' | logistica_alimentari_card.logistica_alimentari_card_select_authenticated:r:true:authenticated:true:- | logistica_alimentari_card.logistica_alimentari_card_update_authenticated:w:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | logistica_bonuri_carburant.logistica_bonuri_carburant_delete_authenticated:d:true:authenticated:(auth.uid() IS NOT NULL):- | logistica_bonuri_carburant.logistica_bonuri_carburant_insert_authenticated:a:true:authenticated:-:(auth.uid() IS NOT NULL)'
    || ' | logistica_bonuri_carburant.logistica_bonuri_carburant_select_authenticated:r:true:authenticated:true:- | logistica_bonuri_carburant.logistica_bonuri_carburant_update_authenticated:w:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | logistica_bonuri_comune.bon_comun_select_auth:r:true:authenticated:(auth.uid() IS NOT NULL):- | logistica_bonuri_comune.bon_comun_write_auth:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | logistica_cesiuni_subcontractor.cesiuni_delete:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.role = ''admin_logistica''::text))))):-'
    || ' | logistica_cesiuni_subcontractor.cesiuni_insert:a:true:authenticated:-:(auth.uid() IS NOT NULL) | logistica_cesiuni_subcontractor.cesiuni_select:r:true:authenticated:true:-'
    || ' | logistica_cesiuni_subcontractor.cesiuni_update:w:true:authenticated:(auth.uid() IS NOT NULL):-'
    || ' | logistica_rezervoare.logistica_rezervoare_delete_authenticated:d:true:authenticated:(auth.uid() IS NOT NULL):- | logistica_rezervoare.logistica_rezervoare_insert_authenticated:a:true:authenticated:-:(auth.uid() IS NOT NULL)'
    || ' | logistica_rezervoare.logistica_rezervoare_select_authenticated:r:true:authenticated:true:- | logistica_rezervoare.logistica_rezervoare_update_authenticated:w:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | stocuri.stocuri_select:r:true:authenticated:true:- | stocuri.stocuri_write:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | stocuri_miscari.sm_delete:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):-'
    || ' | stocuri_miscari.sm_insert:a:true:authenticated:-:(auth.uid() IS NOT NULL) | stocuri_miscari.sm_select:r:true:authenticated:true:-'
    || ' | stocuri_miscari.sm_update:w:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true))))'
    || ' | transferuri_interne.transferuri_interne_select:r:true:authenticated:true:- | transferuri_interne.transferuri_interne_write:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
    || ' | transferuri_linii.transferuri_linii_select:r:true:authenticated:true:- | transferuri_linii.transferuri_linii_write:*:true:authenticated:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)' THEN
    RAISE EXCEPTION '20270320a: politicile tabelelor nu sunt cele din export - nimic schimbat: %', left(coalesce(v, 'NULL'), 600);
  END IF;
  -- politicile RESTRICTIVE executie_acces_* (restrictia pe proiect), textual: raman neatinse, dar regula noua se sprijina pe ele
  v := (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':' || array_to_string(po.polroles::regrole[], '+') || ':'
                        || coalesce(regexp_replace(pg_get_expr(po.polqual, po.polrelid), '\s+', ' ', 'g'), '-') || ':'
                        || coalesce(regexp_replace(pg_get_expr(po.polwithcheck, po.polrelid), '\s+', ' ', 'g'), '-'), ' | '
                        ORDER BY po.polrelid::regclass::text COLLATE "C", po.polname COLLATE "C")
          FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele()) AND left(po.polname, 14) = 'executie_acces');
  IF v IS DISTINCT FROM 'executie_situatii_plata.executie_acces_adauga:a:false:authenticated:-:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))'
    || ' | executie_situatii_plata.executie_acces_citire:r:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT fn_executie_acces_proprii_citire() AS fn_executie_acces_proprii_citire)::bigint[]))):-'
    || ' | executie_situatii_plata.executie_acces_modifica:w:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))):(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))'
    || ' | executie_situatii_plata.executie_acces_sterge:d:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))):-'
    || ' | executie_situatii_plata_linii.executie_acces_adauga:a:false:authenticated:-:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))))'
    || ' | executie_situatii_plata_linii.executie_acces_citire:r:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_citire() AS fn_executie_acces_proprii_citire)::bigint[]))))):-'
    || ' | executie_situatii_plata_linii.executie_acces_modifica:w:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))))):(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))))'
    || ' | executie_situatii_plata_linii.executie_acces_sterge:d:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))))):-'
    || ' | executie_sl_ajustari.executie_acces_adauga:a:false:authenticated:-:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))))'
    || ' | executie_sl_ajustari.executie_acces_citire:r:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_citire() AS fn_executie_acces_proprii_citire)::bigint[]))))):-'
    || ' | executie_sl_ajustari.executie_acces_modifica:w:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))))):(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[])))))'
    || ' | executie_sl_ajustari.executie_acces_sterge:d:false:authenticated:(( SELECT fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (sl_id IN ( SELECT x.id FROM executie_situatii_plata x WHERE (x.proiect_id = ANY (( SELECT fn_executie_acces_proprii_scriere() AS fn_executie_acces_proprii_scriere)::bigint[]))))):-' THEN
    RAISE EXCEPTION '20270320a: politicile RESTRICTIVE executie_acces_* nu sunt cele 12 din export - nimic schimbat: %', left(coalesce(v, 'NULL'), 600);
  END IF;
  -- functiile de stoc chemate din ecran (DEFINER, executabile de authenticated): semnatura, tipul, proprietarul si drepturile exact ca in export
  v := (SELECT string_agg(p.oid::regprocedure::text || '=' || pg_get_function_arguments(p.oid) || ':' || format_type(p.prorettype, NULL) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner)
                        || ':' || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || l.lanname, ' | ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.oid IN (to_regprocedure('public.fn_stoc_ajustare(text, bigint, text, text, numeric, text)'), to_regprocedure('public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb)'),
                         to_regprocedure('public.fn_consum_executa(text, bigint, text, text, text, jsonb)')));
  IF v IS DISTINCT FROM
       'fn_consum_executa(text,bigint,text,text,text,jsonb)=p_locatie_tip text, p_locatie_id bigint, p_predat text, p_primit text, p_obs text, p_linii jsonb:bigint:true:postgres:authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:search_path=public, pg_temp:plpgsql'
    || ' | fn_stoc_ajustare(text,bigint,text,text,numeric,text)=p_locatie_tip text, p_locatie_id bigint, p_material text, p_um text, p_delta numeric, p_motiv text:numeric:true:postgres:authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:search_path=public, pg_temp:plpgsql'
    || ' | fn_transfer_executa(text,bigint,text,bigint,text,jsonb)=p_de_la_tip text, p_de_la_id bigint, p_la_tip text, p_la_id bigint, p_obs text, p_linii jsonb:bigint:true:postgres:authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:search_path=public, pg_temp:plpgsql'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_stoc_ajustare', 'fn_transfer_executa', 'fn_consum_executa')) <> 3 THEN
    RAISE EXCEPTION '20270320a: functiile de stoc (fn_stoc_ajustare, fn_transfer_executa, fn_consum_executa) nu sunt cele din export - nimic schimbat: %', left(coalesce(v, 'NULL'), 900);
  END IF;
  -- fn_cf_intra_stoc (cheama fn_transfer_executa din interior): corpul exact din export, DEFINER, proprietar, drepturi SI atributele pe care
  -- CREATE OR REPLACE le-ar rescrie (volatilitate, strict, leakproof, paralelism, cost, randuri): cele implicite, ca in export - altfel refuz
  v := (SELECT pg_get_function_arguments(p.oid) || ':' || format_type(p.prorettype, NULL) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner) || ':'
               || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || l.lanname || ':' || md5(p.prosrc)
               || ':' || p.provolatile::text || ':' || p.proisstrict::text || ':' || p.proleakproof::text || ':' || p.proparallel::text || ':' || p.procost::text || ':' || p.prorows::text
          FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)'));
  IF v IS DISTINCT FROM 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false:jsonb:true:postgres:authenticated=EXECUTE,postgres=EXECUTE:search_path=public, pg_temp:plpgsql:ff1eb257aab2118afe9a34dfd0250d67:v:false:false:u:100:0'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_intra_stoc') <> 1 THEN
    RAISE EXCEPTION '20270320a: fn_cf_intra_stoc nu e cea din export (corp / drepturi / semnatura / atribute) - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- nimeni altcineva nu cheama functiile de stoc dupa nume (doar fn_cf_intra_stoc, refacuta aici) si nimic nu depinde de ele in catalog
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname NOT IN ('fn_stoc_ajustare', 'fn_transfer_executa', 'fn_consum_executa', 'fn_cf_intra_stoc')
               AND p.prosrc ~ '\m(fn_stoc_ajustare|fn_transfer_executa|fn_consum_executa)\M')
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype <> 'i'
                  AND d.refobjid IN (to_regprocedure('public.fn_stoc_ajustare(text, bigint, text, text, numeric, text)')::oid, to_regprocedure('public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb)')::oid,
                                     to_regprocedure('public.fn_consum_executa(text, bigint, text, text, text, jsonb)')::oid)) THEN
    RAISE EXCEPTION '20270320a: alte functii / obiecte cheama functiile de stoc dupa nume - de vazut intai cu omul, nimic schimbat';
  END IF;
  -- drepturile de azi ale clientilor (exportul): SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER pe toate, fara UPDATE pe tabel la
  -- comenzi_furnizor_linii (authenticated), unde UPDATE e pe coloane (20270110a); nicio alta ACL pe coloane
  IF EXISTS (SELECT 1 FROM unnest(pg_temp.ac_tabele()) t, unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'REFERENCES', 'TRIGGER']) p
              WHERE NOT (t = 'public.comenzi_furnizor_linii'::regclass AND r = 'authenticated' AND p = 'UPDATE') AND NOT has_table_privilege(r, t, p))
     OR EXISTS (SELECT 1 FROM unnest(pg_temp.ac_tabele()) t, unnest(ARRAY['anon', 'authenticated']) r WHERE has_table_privilege(r, t, 'TRUNCATE'))
     OR has_table_privilege('authenticated', 'public.comenzi_furnizor_linii', 'UPDATE')
     OR (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || pg_temp.ac_acl(a.attacl, 'c'::"char", 0), ',' ORDER BY a.attrelid::regclass::text COLLATE "C", a.attname COLLATE "C")
           FROM pg_attribute a WHERE a.attrelid = ANY (pg_temp.ac_tabele()) AND a.attacl IS NOT NULL)
        IS DISTINCT FROM 'comenzi_furnizor_linii.cantitate:authenticated=UPDATE,comenzi_furnizor_linii.comanda_furnizor_id:authenticated=UPDATE,comenzi_furnizor_linii.comanda_linie_id:authenticated=UPDATE,'
          || 'comenzi_furnizor_linii.denumire:authenticated=UPDATE,comenzi_furnizor_linii.display_order:authenticated=UPDATE,comenzi_furnizor_linii.observatii:authenticated=UPDATE,'
          || 'comenzi_furnizor_linii.pret_unitar:authenticated=UPDATE,comenzi_furnizor_linii.termen_livrare:authenticated=UPDATE,comenzi_furnizor_linii.um:authenticated=UPDATE' THEN
    RAISE EXCEPTION '20270320a: drepturile clientilor pe tabele nu sunt cele din export - nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid = ANY (pg_temp.ac_tabele()) AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres') <> 18 THEN
    RAISE EXCEPTION '20270320a: RLS-ul nu e activ pe toate cele 18 tabele / proprietarul nu e postgres - nimic schimbat';
  END IF;
  IF NOT (SELECT r.rolbypassrls FROM pg_roles r WHERE r.rolname = 'postgres') THEN
    RAISE EXCEPTION '20270320a: postgres nu ocoleste RLS';
  END IF;
  PERFORM set_config('gazpet.ac_inainte', pg_temp.ac_amprenta(), true);
END $pre$;

-- --- 1. Predicatele de drept (DEFINER, fara argumente, pe auth.uid(); L19: aceeasi definitie in politici, trigger-e si teste) -----------------
-- nivelul pe un modul: intrarea exacta sau un sub-modul al lui (L09), cu nivelul in lista data
CREATE FUNCTION public.fn_acces_modul(p_uid uuid, p_modul text, p_niveluri text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND p_modul IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_module_access u
     WHERE u.profile_id = p_uid AND (u.module = p_modul OR left(u.module, length(p_modul) + 1) = p_modul || '.')
       AND u.access_level = ANY (p_niveluri))
$fn$;
-- Achizitii: scrie comenzi / linii / trimite in aprobare = dreptul EXISTENT din 20270110a (owner sau bifa can_process_achizitii / can_create_comenzi + modulul)
CREATE FUNCTION public.fn_acces_achizitii_scriere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(public.fn_cf_drept_achizitii_intern(auth.uid()), false)
$fn$;
-- Achizitii: modifica o comanda (starile fluxului: receptie, predare, primire, emitere) = owner sau orice nivel pe modulul achizitii
CREATE FUNCTION public.fn_acces_achizitii_modul() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (coalesce(public.fn_is_app_owner(auth.uid()), false)
    OR public.fn_acces_modul(auth.uid(), 'achizitii', ARRAY['admin', 'editor', 'viewer']))
$fn$;
-- Executie: situatiile de plata, liniile, ajustarile = owner sau editor / admin pe executie (ecranul) sau pe financiar (atasarea certificatului)
CREATE FUNCTION public.fn_acces_sl_scriere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (coalesce(public.fn_is_app_owner(auth.uid()), false)
    OR public.fn_acces_modul(auth.uid(), 'executie', ARRAY['admin', 'editor'])
    OR public.fn_acces_modul(auth.uid(), 'financiar', ARRAY['admin', 'editor']))
$fn$;
-- Financiar: emite / modifica facturi = owner sau admin / editor pe financiar (ecranul lasa azi si viewer-ul, dar marcarea situatiei de plata
-- pe care o face in acelasi pas cere sl_scriere: un viewer ar emite factura si ar lasa situatia nemarcata)
CREATE FUNCTION public.fn_acces_financiar_scriere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (coalesce(public.fn_is_app_owner(auth.uid()), false)
    OR public.fn_acces_modul(auth.uid(), 'financiar', ARRAY['admin', 'editor']))
$fn$;
-- Magazie: pozitii de stoc si corectii = owner sau bifa can_manage_stoc + modulul magazie (ecranul: canManage + ruta)
CREATE FUNCTION public.fn_acces_magazie_scriere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (coalesce(public.fn_is_app_owner(auth.uid()), false)
    OR (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.can_manage_stoc IS TRUE)
        AND public.fn_acces_modul(auth.uid(), 'magazie', ARRAY['admin', 'editor', 'viewer'])))
$fn$;
-- Logistica: scrie = dreptul EXISTENT din 20270227b (owner sau admin / editor pe logistica / logistica.active); sterge = owner sau admin
CREATE FUNCTION public.fn_acces_logistica_scriere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(public.fn_logistica_alocari_poate_scrie(), false)
$fn$;
CREATE FUNCTION public.fn_acces_logistica_stergere() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (coalesce(public.fn_is_app_owner(auth.uid()), false)
    OR EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = auth.uid() AND u.module IN ('logistica', 'logistica.active') AND u.access_level = 'admin'))
$fn$;

-- --- 2. Autorul pus de server (trigger INVOKER: deosebeste clientul de server; L08) ----------------------------------------------------------
-- TG_ARGV[0] = coloana autorului. Client (orice rol in afara listei serverului): la INSERT coloana := auth.uid() (ce trimite clientul nu
-- conteaza; ecranul Magazie nici nu o trimite - autorul e pus AICI, in BEFORE, inaintea politicilor WITH CHECK si a trigger-elor de stoc, care
-- se ordoneaza dupa nume: trg_acces_* < trg_stoc_*); la UPDATE coloana nu se schimba (42501). Server = lista explicita (L08): service_role
-- (functiile edge) si postgres (administrare / runner): neatins. Fara JWT = refuz.
CREATE FUNCTION public.fn_acces_autor_client() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_col text := TG_ARGV[0];
BEGIN
  IF current_user IN ('service_role', 'postgres') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ACCES_IDENTITATE_LIPSA' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object(v_col, v_uid));
  ELSIF (to_jsonb(NEW) ->> v_col) IS DISTINCT FROM (to_jsonb(OLD) ->> v_col) THEN
    RAISE EXCEPTION 'ACCES_CAMP_SERVER' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
-- TG_ARGV = coloanele de identitate ale randului (cine a emis / confirmat / receptionat / predat / primit). Client: o coloana care se schimba
-- poate primi doar contul care scrie (sau NULL); altceva = 42501. Server (service_role / postgres, lista explicita): neatins.
CREATE FUNCTION public.fn_acces_identitate_proprie() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_col text; v_nou text; v_vechi text;
BEGIN
  IF current_user IN ('service_role', 'postgres') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'ACCES_IDENTITATE_LIPSA' USING ERRCODE = '42501';
  END IF;
  FOREACH v_col IN ARRAY TG_ARGV LOOP
    v_nou := to_jsonb(NEW) ->> v_col;
    v_vechi := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ->> v_col END;
    IF v_nou IS DISTINCT FROM v_vechi AND v_nou IS NOT NULL AND v_nou IS DISTINCT FROM v_uid::text THEN
      RAISE EXCEPTION 'ACCES_CAMP_SERVER' USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_acces_autor BEFORE INSERT OR UPDATE ON public.facturi_emise
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_autor_client('created_by');
CREATE TRIGGER trg_acces_autor BEFORE INSERT OR UPDATE ON public.stocuri_miscari
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_autor_client('created_by');
CREATE TRIGGER trg_acces_autor BEFORE INSERT OR UPDATE ON public.logistica_alimentari
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_autor_client('created_by');
CREATE TRIGGER trg_acces_autor BEFORE INSERT OR UPDATE ON public.logistica_cesiuni_subcontractor
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_autor_client('creator_id');
CREATE TRIGGER trg_acces_autor BEFORE INSERT OR UPDATE ON public.executie_sl_ajustari
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_autor_client('created_by');
CREATE TRIGGER trg_acces_identitate BEFORE INSERT OR UPDATE ON public.comenzi_furnizor
  FOR EACH ROW EXECUTE FUNCTION public.fn_acces_identitate_proprie('emisa_de', 'confirmare_juridica_de', 'receptie_mp_profile', 'receptie_achizitii_profile', 'predare_achizitii_profile', 'primire_magazioner_profile');

-- --- 3. Politicile (citirea ramane ca azi; scrierea pe drepturi) ------------------------------------------------------------------------------
-- Achizitii
DROP POLICY cf_write ON public.comenzi_furnizor;
CREATE POLICY cf_creare ON public.comenzi_furnizor FOR INSERT TO authenticated WITH CHECK (public.fn_acces_achizitii_scriere());
CREATE POLICY cf_modificare ON public.comenzi_furnizor FOR UPDATE TO authenticated USING (public.fn_acces_achizitii_modul()) WITH CHECK (public.fn_acces_achizitii_modul());
CREATE POLICY cf_stergere ON public.comenzi_furnizor FOR DELETE TO authenticated USING (public.fn_acces_achizitii_scriere());
DROP POLICY cfa_insert ON public.comenzi_furnizor_aprobari;
DROP POLICY cfa_update ON public.comenzi_furnizor_aprobari;
CREATE POLICY cfa_creare ON public.comenzi_furnizor_aprobari FOR INSERT TO authenticated
  WITH CHECK (public.fn_acces_achizitii_scriere() AND status = 'in_asteptare' AND decis_la IS NULL AND comentariu IS NULL AND semnat_de IS NULL);
CREATE POLICY cfa_decizie ON public.comenzi_furnizor_aprobari FOR UPDATE TO authenticated USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
DROP POLICY cfl_write ON public.comenzi_furnizor_linii;
CREATE POLICY cfl_scriere ON public.comenzi_furnizor_linii FOR ALL TO authenticated USING (public.fn_acces_achizitii_scriere()) WITH CHECK (public.fn_acces_achizitii_scriere());
-- Executie: situatii de plata (politicile RESTRICTIVE executie_acces_* raman: AND cu cele de aici)
DROP POLICY situatii_plata_all_auth ON public.executie_situatii_plata;
CREATE POLICY sl_citire ON public.executie_situatii_plata FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY sl_creare ON public.executie_situatii_plata FOR INSERT TO authenticated WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY sl_modificare ON public.executie_situatii_plata FOR UPDATE TO authenticated USING (public.fn_acces_sl_scriere()) WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY sl_stergere ON public.executie_situatii_plata FOR DELETE TO authenticated USING (public.fn_acces_sl_scriere());
DROP POLICY linii_sl_delete ON public.executie_situatii_plata_linii;
DROP POLICY linii_sl_insert ON public.executie_situatii_plata_linii;
DROP POLICY linii_sl_update ON public.executie_situatii_plata_linii;
CREATE POLICY linii_sl_creare ON public.executie_situatii_plata_linii FOR INSERT TO authenticated WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY linii_sl_modificare ON public.executie_situatii_plata_linii FOR UPDATE TO authenticated USING (public.fn_acces_sl_scriere()) WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY linii_sl_stergere ON public.executie_situatii_plata_linii FOR DELETE TO authenticated USING (public.fn_acces_sl_scriere());
DROP POLICY sl_ajustari_all_auth ON public.executie_sl_ajustari;
CREATE POLICY sl_ajustari_citire ON public.executie_sl_ajustari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY sl_ajustari_creare ON public.executie_sl_ajustari FOR INSERT TO authenticated WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY sl_ajustari_modificare ON public.executie_sl_ajustari FOR UPDATE TO authenticated USING (public.fn_acces_sl_scriere()) WITH CHECK (public.fn_acces_sl_scriere());
CREATE POLICY sl_ajustari_stergere ON public.executie_sl_ajustari FOR DELETE TO authenticated USING (public.fn_acces_sl_scriere());
-- Financiar: facturile = owner sau admin / editor pe financiar; contorul de serii doar prin fn_get_next_nr_factura
DROP POLICY facturi_insert ON public.facturi_emise;
DROP POLICY facturi_update ON public.facturi_emise;
CREATE POLICY facturi_creare ON public.facturi_emise FOR INSERT TO authenticated WITH CHECK (public.fn_acces_financiar_scriere());
CREATE POLICY facturi_modificare ON public.facturi_emise FOR UPDATE TO authenticated USING (public.fn_acces_financiar_scriere()) WITH CHECK (public.fn_acces_financiar_scriere());
DROP POLICY counter_update ON public.facturi_serii_counter;
-- Logistica (motorina)
DROP POLICY logistica_alimentari_delete_authenticated ON public.logistica_alimentari;
DROP POLICY logistica_alimentari_insert_authenticated ON public.logistica_alimentari;
DROP POLICY logistica_alimentari_update_authenticated ON public.logistica_alimentari;
CREATE POLICY logistica_alimentari_creare ON public.logistica_alimentari FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_alimentari_modificare ON public.logistica_alimentari FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_alimentari_stergere ON public.logistica_alimentari FOR DELETE TO authenticated USING (public.fn_acces_logistica_stergere());
DROP POLICY logistica_alimentari_card_delete_authenticated ON public.logistica_alimentari_card;
DROP POLICY logistica_alimentari_card_insert_authenticated ON public.logistica_alimentari_card;
DROP POLICY logistica_alimentari_card_update_authenticated ON public.logistica_alimentari_card;
CREATE POLICY logistica_alimentari_card_creare ON public.logistica_alimentari_card FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_alimentari_card_modificare ON public.logistica_alimentari_card FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_alimentari_card_stergere ON public.logistica_alimentari_card FOR DELETE TO authenticated USING (public.fn_acces_logistica_stergere());
DROP POLICY logistica_bonuri_carburant_delete_authenticated ON public.logistica_bonuri_carburant;
DROP POLICY logistica_bonuri_carburant_insert_authenticated ON public.logistica_bonuri_carburant;
DROP POLICY logistica_bonuri_carburant_update_authenticated ON public.logistica_bonuri_carburant;
CREATE POLICY logistica_bonuri_carburant_creare ON public.logistica_bonuri_carburant FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_bonuri_carburant_modificare ON public.logistica_bonuri_carburant FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_bonuri_carburant_stergere ON public.logistica_bonuri_carburant FOR DELETE TO authenticated USING (public.fn_acces_logistica_stergere());
DROP POLICY bon_comun_write_auth ON public.logistica_bonuri_comune;
CREATE POLICY bon_comun_creare ON public.logistica_bonuri_comune FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY bon_comun_modificare ON public.logistica_bonuri_comune FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY bon_comun_stergere ON public.logistica_bonuri_comune FOR DELETE TO authenticated USING (public.fn_acces_logistica_stergere());
DROP POLICY cesiuni_insert ON public.logistica_cesiuni_subcontractor;
DROP POLICY cesiuni_update ON public.logistica_cesiuni_subcontractor;
CREATE POLICY cesiuni_creare ON public.logistica_cesiuni_subcontractor FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY cesiuni_modificare ON public.logistica_cesiuni_subcontractor FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
DROP POLICY logistica_rezervoare_delete_authenticated ON public.logistica_rezervoare;
DROP POLICY logistica_rezervoare_insert_authenticated ON public.logistica_rezervoare;
DROP POLICY logistica_rezervoare_update_authenticated ON public.logistica_rezervoare;
CREATE POLICY logistica_rezervoare_creare ON public.logistica_rezervoare FOR INSERT TO authenticated WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_rezervoare_modificare ON public.logistica_rezervoare FOR UPDATE TO authenticated USING (public.fn_acces_logistica_scriere()) WITH CHECK (public.fn_acces_logistica_scriere());
CREATE POLICY logistica_rezervoare_stergere ON public.logistica_rezervoare FOR DELETE TO authenticated USING (public.fn_acces_logistica_stergere());
-- Magazie: pozitiile de stoc se modifica doar pe prag / cost mediu (ecranul); miscarile de corectie = dreptul Magaziei; transferurile doar prin RPC
DROP POLICY stocuri_write ON public.stocuri;
CREATE POLICY stocuri_modificare ON public.stocuri FOR UPDATE TO authenticated USING (public.fn_acces_magazie_scriere()) WITH CHECK (public.fn_acces_magazie_scriere());
DROP POLICY sm_insert ON public.stocuri_miscari;
CREATE POLICY sm_creare ON public.stocuri_miscari FOR INSERT TO authenticated WITH CHECK (public.fn_acces_magazie_scriere());
DROP POLICY transferuri_interne_write ON public.transferuri_interne;
DROP POLICY transferuri_linii_write ON public.transferuri_linii;

-- --- 3b. Functiile de stoc chemate din ecran (DEFINER: ocolesc politicile) primesc poarta de drept in fata ----------------------------------------
-- Corpul existent isi pastreaza semnatura, proprietarul si comportamentul, doar numele devine *_intern si nu mai e executabil de clienti;
-- numele vechi devine o functie cu semnatura identica (ecranele nu se schimba) care verifica dreptul modulului si cheama corpul.
ALTER FUNCTION public.fn_stoc_ajustare(text, bigint, text, text, numeric, text) RENAME TO fn_stoc_ajustare_intern;
ALTER FUNCTION public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb) RENAME TO fn_transfer_executa_intern;
ALTER FUNCTION public.fn_consum_executa(text, bigint, text, text, text, jsonb) RENAME TO fn_consum_executa_intern;
REVOKE ALL ON FUNCTION public.fn_stoc_ajustare_intern(text, bigint, text, text, numeric, text), public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb),
  public.fn_consum_executa_intern(text, bigint, text, text, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
-- ajustare de stoc (Magazie): dreptul Magaziei
CREATE FUNCTION public.fn_stoc_ajustare(p_locatie_tip text, p_locatie_id bigint, p_material text, p_um text, p_delta numeric, p_motiv text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NOT public.fn_acces_magazie_scriere() THEN RAISE EXCEPTION 'ACCES_MODUL: fara dreptul Magaziei' USING ERRCODE = '42501'; END IF;
  RETURN public.fn_stoc_ajustare_intern(p_locatie_tip, p_locatie_id, p_material, p_um, p_delta, p_motiv);
END $fn$;
-- transfer intern (Magazie; Logistica il cheama la confirmarea primirii unui transport cu materiale din stoc): dreptul Magaziei sau al Logisticii
CREATE FUNCTION public.fn_transfer_executa(p_de_la_tip text, p_de_la_id bigint, p_la_tip text, p_la_id bigint, p_obs text, p_linii jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NOT (public.fn_acces_magazie_scriere() OR public.fn_acces_logistica_scriere()) THEN RAISE EXCEPTION 'ACCES_MODUL: fara dreptul Magaziei sau al Logisticii' USING ERRCODE = '42501'; END IF;
  RETURN public.fn_transfer_executa_intern(p_de_la_tip, p_de_la_id, p_la_tip, p_la_id, p_obs, p_linii);
END $fn$;
-- consum pe proiect (Magazie): dreptul Magaziei
CREATE FUNCTION public.fn_consum_executa(p_locatie_tip text, p_locatie_id bigint, p_predat text, p_primit text, p_obs text, p_linii jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NOT public.fn_acces_magazie_scriere() THEN RAISE EXCEPTION 'ACCES_MODUL: fara dreptul Magaziei' USING ERRCODE = '42501'; END IF;
  RETURN public.fn_consum_executa_intern(p_locatie_tip, p_locatie_id, p_predat, p_primit, p_obs, p_linii);
END $fn$;
-- fn_cf_intra_stoc: acelasi corp ca in export (md5 ff1eb257aab2118afe9a34dfd0250d67), cu singura schimbare ca transportul direct la santier cheama
-- fn_transfer_executa_intern (dreptul Achizitiilor e deja verificat in corp); proprietarul si drepturile raman (CREATE OR REPLACE)
CREATE OR REPLACE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_transfer boolean := coalesce(p_transfer_proiect, false); v_loc_tip text; v_loc_id bigint; v_loc_err text; v_mid bigint; v_tr bigint; k record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  v_payload := jsonb_build_object('linie', p_linie_id, 'cantitate', trim_scale(p_cantitate), 'transfer_proiect', v_transfer);
  v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_intra_stoc', v_payload);
  IF v_rez IS NOT NULL THEN RETURN v_rez; END IF;
  SELECT * INTO v_p FROM public.fn_cf_linie_pregateste_intern(p_linie_id, true);
  v_l := v_p.linie;
  SELECT * INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = v_l.comanda_furnizor_id;
  -- locația intrării (refuzul vine după verificarea dreptului)
  IF v_transfer THEN
    IF v_cf.proiect_id IS NULL THEN
      v_loc_err := 'CF_LOCATIE_INVALIDA: comanda nu are proiect pentru transportul direct';
    ELSIF v_l.denumire IS DISTINCT FROM btrim(v_l.denumire) THEN
      v_loc_err := 'CF_DENUMIRE_NECANONICA: transportul direct cere denumirea reperului fara spatii la capete';
    END IF;
    v_loc_tip := 'sediu'; v_loc_id := NULL;
  ELSIF v_cf.livrare_tip = 'sediu' THEN
    v_loc_tip := 'sediu'; v_loc_id := NULL;
  ELSIF v_cf.proiect_id IS NOT NULL THEN
    v_loc_tip := 'proiect'; v_loc_id := v_cf.proiect_id;
  ELSE
    v_loc_err := 'CF_LOCATIE_INVALIDA: comanda cu livrare pe santier fara proiect';
  END IF;
  -- pasul 3: toate cheile atinse, ÎNAINTEA primei mișcări (lock-urile consultative sortate, apoi rândurile, în aceeași ordine)
  IF v_loc_err IS NULL THEN
    FOR k IN SELECT x.t, x.i FROM (VALUES (v_loc_tip, v_loc_id, true), ('proiect'::text, v_cf.proiect_id, v_transfer)) x(t, i, atinsa)
              WHERE x.atinsa ORDER BY public.fn_stoc_cheie(x.t, x.i, v_l.denumire) LOOP
      PERFORM public.fn_stoc_cheie_lock(k.t, k.i, v_l.denumire);
    END LOOP;
    FOR k IN SELECT x.t, x.i FROM (VALUES (v_loc_tip, v_loc_id, true), ('proiect'::text, v_cf.proiect_id, v_transfer)) x(t, i, atinsa)
              WHERE x.atinsa ORDER BY public.fn_stoc_cheie(x.t, x.i, v_l.denumire) LOOP
      PERFORM public.fn_stoc_blocheaza(k.t, k.i, v_l.denumire);
    END LOOP;
  END IF;
  IF NOT public.fn_cf_drept_achizitii_intern(v_uid) THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  IF NOT v_l.intrare_reconciliata THEN
    RAISE EXCEPTION 'CF_NERECONCILIATA: receptie veche nereconciliata: reconciliati intai' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.fn_cf_cantitate_valida_intern(p_cantitate) OR p_cantitate <= 0 THEN
    RAISE EXCEPTION 'CF_CANTITATE_INVALIDA: cantitatea predata trebuie sa fie pozitiva, cu cel mult 3 zecimale' USING ERRCODE = 'P0001';
  END IF;
  IF p_cantitate > v_l.cantitate_primita - v_l.cantitate_intrata_stoc THEN
    RAISE EXCEPTION 'CF_PESTE_PRIMIT: se pot preda in stoc cel mult % (primit, neintrat)',
      trim_scale(greatest(v_l.cantitate_primita - v_l.cantitate_intrata_stoc, 0)) USING ERRCODE = 'P0001';
  END IF;
  IF v_loc_err IS NOT NULL THEN RAISE EXCEPTION '%', v_loc_err USING ERRCODE = 'P0001'; END IF;
  SET LOCAL app.cf_cantitati = '1';
  INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
  VALUES (v_loc_tip, v_loc_id, v_l.denumire, v_l.um, p_cantitate, 'intrare_achizitie', 'Predare în stoc ' || v_cf.numar_comanda,
          'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)
  RETURNING id INTO v_mid;
  UPDATE public.comenzi_furnizor_linii l SET cantitate_intrata_stoc = l.cantitate_intrata_stoc + p_cantitate WHERE l.id = p_linie_id RETURNING l.* INTO v_l;
  SET LOCAL app.cf_cantitati = '';
  IF v_transfer THEN
    v_tr := public.fn_transfer_executa_intern('sediu', NULL, 'proiect', v_cf.proiect_id, 'Transport direct la șantier — comanda ' || v_cf.numar_comanda,
              jsonb_build_array(jsonb_build_object('material_denumire', v_l.denumire, 'um', v_l.um, 'cantitate', p_cantitate)));
  END IF;
  v_rez := jsonb_build_object('linie_id', p_linie_id, 'intrata_stoc', trim_scale(v_l.cantitate_intrata_stoc), 'miscare_id', v_mid, 'transfer_id', v_tr,
                              'reluat', false);
  PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_intra_stoc', v_payload, v_rez);
  RETURN v_rez;
END $function$;

-- --- 4. Drepturile tabelelor -------------------------------------------------------------------------------------------------------------------
-- anon: nimic pe cele 18 tabele
REVOKE ALL ON TABLE public.comenzi_furnizor, public.comenzi_furnizor_aprobari, public.comenzi_furnizor_linii, public.executie_situatii_plata,
  public.executie_situatii_plata_linii, public.executie_sl_ajustari, public.facturi_emise, public.facturi_serii_counter,
  public.logistica_alimentari, public.logistica_alimentari_card, public.logistica_bonuri_carburant, public.logistica_bonuri_comune,
  public.logistica_cesiuni_subcontractor, public.logistica_rezervoare, public.stocuri, public.stocuri_miscari, public.transferuri_interne,
  public.transferuri_linii FROM anon;
-- aprobarea: doar status / decis_la / comentariu (restul coloanelor sunt ale serverului / ale creatorului)
REVOKE UPDATE ON TABLE public.comenzi_furnizor_aprobari FROM authenticated;
GRANT UPDATE (status, decis_la, comentariu) ON TABLE public.comenzi_furnizor_aprobari TO authenticated;
-- pozitiile de stoc: fara creare / stergere din client (le fac functiile si trigger-ul miscarilor); modificare doar pe prag / cost mediu
REVOKE INSERT, UPDATE, DELETE ON TABLE public.stocuri FROM authenticated;
GRANT UPDATE (prag_minim, cost_mediu) ON TABLE public.stocuri TO authenticated;
-- contorul de serii si transferurile: din client doar citire
REVOKE INSERT, UPDATE, DELETE ON TABLE public.facturi_serii_counter, public.transferuri_interne, public.transferuri_linii FROM authenticated;

-- --- 5. Drepturile functiilor (Supabase da implicit EXECUTE tuturor: se retrag explicit) --------------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_acces_modul(uuid, text, text[]), public.fn_acces_achizitii_scriere(), public.fn_acces_achizitii_modul(),
  public.fn_acces_sl_scriere(), public.fn_acces_financiar_scriere(), public.fn_acces_magazie_scriere(), public.fn_acces_logistica_scriere(), public.fn_acces_logistica_stergere(),
  public.fn_acces_autor_client(), public.fn_acces_identitate_proprie()
  FROM PUBLIC, anon, authenticated, service_role;
-- politicile si trigger-ele ruleaza ca apelantul (authenticated); ecranele pot intreba dreptul prin RPC
GRANT EXECUTE ON FUNCTION public.fn_acces_achizitii_scriere(), public.fn_acces_achizitii_modul(), public.fn_acces_sl_scriere(), public.fn_acces_financiar_scriere(),
  public.fn_acces_magazie_scriere(), public.fn_acces_logistica_scriere(), public.fn_acces_logistica_stergere() TO authenticated, service_role;
-- functiile de stoc cu poarta: aceleasi drepturi ca functiile vechi (authenticated, service_role); fara identitate (service_role) poarta refuza
REVOKE ALL ON FUNCTION public.fn_stoc_ajustare(text, bigint, text, text, numeric, text), public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb),
  public.fn_consum_executa(text, bigint, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_stoc_ajustare(text, bigint, text, text, numeric, text), public.fn_transfer_executa(text, bigint, text, bigint, text, jsonb),
  public.fn_consum_executa(text, bigint, text, text, text, jsonb) TO authenticated, service_role;

-- --- 6. Postconditii + amprenta pentru revenire -----------------------------------------------------------------------------------------------
DO $post$
DECLARE v text;
BEGIN
  -- anon: niciun drept; authenticated: SELECT peste tot, scrierea pe tabel doar unde o foloseste un ecran / un trigger INVOKER
  IF EXISTS (SELECT 1 FROM unnest(pg_temp.ac_tabele()) t, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'REFERENCES', 'TRIGGER', 'TRUNCATE']) p WHERE has_table_privilege('anon', t, p))
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ANY (pg_temp.ac_tabele()) AND a.attacl IS NOT NULL
                  AND EXISTS (SELECT 1 FROM aclexplode(a.attacl) x WHERE x.grantee = 'anon'::regrole::oid)) THEN
    RAISE EXCEPTION '20270320a post: anon mai are drepturi';
  END IF;
  v := (SELECT string_agg(t::regclass::text || '[' || coalesce((SELECT string_agg(p, ',' ORDER BY p COLLATE "C") FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
                             WHERE has_table_privilege('authenticated', t, p)), '') || ']', ' ' ORDER BY t::regclass::text COLLATE "C") FROM unnest(pg_temp.ac_tabele()) t);
  IF v IS DISTINCT FROM 'comenzi_furnizor[DELETE,INSERT,SELECT,UPDATE] comenzi_furnizor_aprobari[DELETE,INSERT,SELECT] comenzi_furnizor_linii[DELETE,INSERT,SELECT]'
       || ' executie_situatii_plata[DELETE,INSERT,SELECT,UPDATE] executie_situatii_plata_linii[DELETE,INSERT,SELECT,UPDATE] executie_sl_ajustari[DELETE,INSERT,SELECT,UPDATE]'
       || ' facturi_emise[DELETE,INSERT,SELECT,UPDATE] facturi_serii_counter[SELECT] logistica_alimentari[DELETE,INSERT,SELECT,UPDATE]'
       || ' logistica_alimentari_card[DELETE,INSERT,SELECT,UPDATE] logistica_bonuri_carburant[DELETE,INSERT,SELECT,UPDATE] logistica_bonuri_comune[DELETE,INSERT,SELECT,UPDATE]'
       || ' logistica_cesiuni_subcontractor[DELETE,INSERT,SELECT,UPDATE] logistica_rezervoare[DELETE,INSERT,SELECT,UPDATE] stocuri[SELECT] stocuri_miscari[DELETE,INSERT,SELECT,UPDATE]'
       || ' transferuri_interne[SELECT] transferuri_linii[SELECT]' THEN
    RAISE EXCEPTION '20270320a post: drepturile authenticated nu sunt cele declarate: %', v;
  END IF;
  IF (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || pg_temp.ac_acl(a.attacl, 'c'::"char", 0), ',' ORDER BY a.attrelid::regclass::text COLLATE "C", a.attname COLLATE "C")
        FROM pg_attribute a WHERE a.attrelid = ANY (pg_temp.ac_tabele()) AND a.attacl IS NOT NULL)
     IS DISTINCT FROM 'comenzi_furnizor_aprobari.comentariu:authenticated=UPDATE,comenzi_furnizor_aprobari.decis_la:authenticated=UPDATE,comenzi_furnizor_aprobari.status:authenticated=UPDATE,'
       || 'comenzi_furnizor_linii.cantitate:authenticated=UPDATE,comenzi_furnizor_linii.comanda_furnizor_id:authenticated=UPDATE,comenzi_furnizor_linii.comanda_linie_id:authenticated=UPDATE,'
       || 'comenzi_furnizor_linii.denumire:authenticated=UPDATE,comenzi_furnizor_linii.display_order:authenticated=UPDATE,comenzi_furnizor_linii.observatii:authenticated=UPDATE,'
       || 'comenzi_furnizor_linii.pret_unitar:authenticated=UPDATE,comenzi_furnizor_linii.termen_livrare:authenticated=UPDATE,comenzi_furnizor_linii.um:authenticated=UPDATE,'
       || 'stocuri.cost_mediu:authenticated=UPDATE,stocuri.prag_minim:authenticated=UPDATE' THEN
    RAISE EXCEPTION '20270320a post: drepturile pe coloane nu sunt cele declarate';
  END IF;
  -- politicile permisive: pe fiecare tabel, scrierea cere un predicat de drept (nicio politica de scriere cu "auth.uid() IS NOT NULL" singur)
  IF EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele()) AND po.polpermissive AND po.polcmd IN ('a', 'w', 'd', '*')
               AND coalesce(pg_get_expr(po.polwithcheck, po.polrelid), pg_get_expr(po.polqual, po.polrelid)) IN ('(auth.uid() IS NOT NULL)', 'true')) THEN
    RAISE EXCEPTION '20270320a post: a ramas o politica de scriere fara predicat de drept';
  END IF;
  IF (SELECT count(*) FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele())) <> 71
     OR (SELECT count(*) FROM pg_policy po WHERE po.polrelid = ANY (pg_temp.ac_tabele()) AND NOT po.polpermissive) <> 12
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND left(t.tgname, 10) = 'trg_acces_') <> 6 THEN
    RAISE EXCEPTION '20270320a post: numarul de politici / trigger-e nu e cel declarat';
  END IF;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || pg_get_userbyid(p.proowner)
                        || ':' || CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END, ' ' ORDER BY p.oid::regprocedure::text COLLATE "C")
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 9) = 'fn_acces_')
     IS DISTINCT FROM 'fn_acces_achizitii_modul()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_achizitii_scriere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_autor_client()=postgres=EXECUTE:postgres:invoker'
       || ' fn_acces_financiar_scriere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_identitate_proprie()=postgres=EXECUTE:postgres:invoker'
       || ' fn_acces_logistica_scriere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_logistica_stergere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_magazie_scriere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_acces_modul(uuid,text,text[])=postgres=EXECUTE:postgres:definer'
       || ' fn_acces_sl_scriere()=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer' THEN
    RAISE EXCEPTION '20270320a post: functiile fn_acces_* nu sunt cele declarate';
  END IF;
  -- functiile de stoc: numele vechi = poarta (authenticated, service_role), *_intern = doar proprietarul; fn_cf_intra_stoc cheama *_intern
  IF (SELECT string_agg(p.proname || '=' || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text, ' ' ORDER BY p.proname COLLATE "C")
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('fn_stoc_ajustare', 'fn_stoc_ajustare_intern', 'fn_transfer_executa', 'fn_transfer_executa_intern', 'fn_consum_executa', 'fn_consum_executa_intern'))
     IS DISTINCT FROM 'fn_consum_executa=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:true fn_consum_executa_intern=postgres=EXECUTE:postgres:true'
       || ' fn_stoc_ajustare=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:true fn_stoc_ajustare_intern=postgres=EXECUTE:postgres:true'
       || ' fn_transfer_executa=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:true fn_transfer_executa_intern=postgres=EXECUTE:postgres:true' THEN
    RAISE EXCEPTION '20270320a post: functiile de stoc nu sunt cele declarate';
  END IF;
  IF (SELECT md5(p.prosrc) || ':' || coalesce(pg_temp.ac_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text
               || ':' || p.provolatile::text || ':' || p.proisstrict::text || ':' || p.proleakproof::text || ':' || p.proparallel::text || ':' || p.procost::text || ':' || p.prorows::text
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)'))
     IS DISTINCT FROM '77172ed34bf52dbd229784ffdc5dafd3:authenticated=EXECUTE,postgres=EXECUTE:postgres:true:v:false:false:u:100:0' THEN
    RAISE EXCEPTION '20270320a post: fn_cf_intra_stoc nu are corpul / drepturile / atributele declarate';
  END IF;
  EXECUTE format('COMMENT ON FUNCTION public.fn_acces_autor_client() IS %L',
    'acces_20270320a amprenta_inainte=' || current_setting('gazpet.ac_inainte', true) || ' amprenta_dupa=' || pg_temp.ac_amprenta());
  PERFORM set_config('gazpet.ac_inainte', '', true);
END $post$;
DROP FUNCTION pg_temp.ac_amprenta();
DROP FUNCTION pg_temp.ac_functii();
DROP FUNCTION pg_temp.ac_politici();
DROP FUNCTION pg_temp.ac_acl(aclitem[], "char", oid);
DROP FUNCTION pg_temp.ac_tabele();
