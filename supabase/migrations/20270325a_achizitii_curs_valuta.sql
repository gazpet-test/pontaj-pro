-- Version 20270325100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270325a - Achizitii: comenzile in alta moneda decat leul au cursul scris de cine emite comanda (decizia owner-ului 27.12.2026).
-- Fapte (productie, 26.12.2026): 64 de comenzi EUR au intrat in stoc cu pretul in euro scris ca lei (cost mediu / valoarea stocului gresite).
--   Istoricul NU se atinge aici (previzualizare doar-citire: supabase/tests/20270325a_previzualizare_curs_valuta.sql).
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   1. comenzi_furnizor.curs_ron numeric (lei pentru o unitate de moneda; NULL permis pentru istoric; CHECK > 0, < 1000, cel mult 4 zecimale)
--      + comenzi_furnizor.curs_inghetat_la timestamptz = marcajul primei dovezi de receptie vazute pe rand (il pune doar trigger-ul, nimeni nu-l
--      sterge / muta): inghetarea cursului si a monedei e PERMANENTA, nu depinde de un status care se poate intoarce sau de un camp care se
--      poate goli. NULL pe comenzile vechi pana la prima scriere pe rand (pana atunci dovada se citeste din campuri / status / linii / jurnal).
--   2. trigger BEFORE INSERT OR UPDATE (toate coloanele) pe comenzi_furnizor (fn_cf_curs_valuta, INVOKER: deosebeste clientul de server pe
--      current_user, lista explicita service_role / postgres, ca 20270320a; fara JWT = 42501) cu regula in fn_cf_curs_regula_intern (DEFINER,
--      STABLE: dreptul Achizitii + dovada; intoarce NULL sau codul refuzului) si dovada in fn_cf_curs_dovada_intern (DEFINER, STABLE: campurile
--      comenzii, statusul, liniile / jurnalul prin fn_cf_dovada_receptie_intern din 20270110a; fara id = dovada, fail-closed):
--        CF_DREPT         cursul il scrie (pune / schimba) doar cine are dreptul Achizitii (fn_cf_drept_achizitii_intern, ca la creare);
--        CF_CURS_INUTIL   o comanda in RON / LEI nu are curs;
--        CF_CURS_INGHETAT dupa prima dovada de receptie (marcajul SAU dovada pe randul vechi SAU pe cel nou) cursul scris si moneda nu se mai
--                         schimba; completarea unui curs LIPSA ramane permisa oricand (comenzile vechi); marcajul nu se scrie de mana (nici server);
--        CF_CURS_LIPSA    emiterea (status emisa / in_tranzit / ajunsa / receptionata / in_stoc) in alta moneda cere cursul; o comanda VECHE,
--                         deja emisa in valuta fara curs, poate merge mai departe (receptie, statusuri) DOAR cu aceeasi moneda - schimbarea
--                         monedei in alta valuta fara curs e refuzata -, dar nu intra in stoc (pct. 3);
--        CF_PRAG_APROBARE (review r5) pragul de aprobare de 2.500 lei (decizia owner-ului 12.06.2026) se tine si pe server, pe liniile din baza
--                         x cursul randului nou: trecerea in emisa si schimbarea cursului / monedei pe o comanda emisa nu pot duce comanda la
--                         / peste prag fara aprobare completa in comenzi_furnizor_aprobari; scutite comenzile telefonice (fara_formular) si
--                         completarea unui curs LIPSA pe o comanda veche (o comanda veche emisa fara curs ramane cum a fost emisa). La
--                         schimbarea cursului / monedei se refuza doar CRESTEREA valorii in lei (coborarea cursului nu cere aprobare).
--      Dupa regula, trigger-ul pune marcajul curs_inghetat_la = now() daca marcajul lipseste si randul NOU sau cel VECHI are dovada (o comanda
--      veche receptionata ramane inghetata si cand prima ei scriere dupa migrare ii intoarce statusul sau ii goleste campul de receptie).
--      Serverul (service_role / postgres) e scutit DOAR de verificarea dreptului (CF_DREPT); regulile de date se aplica tuturor (L07).
--   2b. trigger BEFORE DELETE pe comenzi_furnizor_linii (fn_cfl_receptionata_protejata, DEFINER, doar citiri): o linie cu dovada de receptie pe
--      ea (cantitate primita / intrata in stoc / jurnal) nu se sterge (CF_LINIE_RECEPTIONATA) - altfel o comanda veche fara marcaj si-ar pierde
--      ultima dovada printr-un DELETE care nu trece prin trigger-ul comenzii. Liniile fara receptie se sterg ca azi.
--   2c. (review r5, runda 2) trigger AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id pe comenzi_furnizor_linii
--      (fn_cfl_prag_aprobare, DEFINER): pragul de la 2a nu se ocoleste prin liniile unei comenzi EMISE - o schimbare comerciala (cantitate /
--      pret marit, linie noua, linie mutata in comanda) care CRESTE valoarea si o duce la / peste 2.500 lei fara aprobare completa = refuz
--      CF_PRAG_APROBARE; scaderile (furnizorul livreaza mai putin) trec; in valuta fara curs cresterea = CF_CURS_LIPSA (completati cursul intai).
--      AFTER ROW: totalul judecat e cel de dupa INTREAGA instructiune (mai multe linii scrise deodata nu trec pe rand). Comanda se blocheaza
--      (FOR NO KEY UPDATE NOWAIT, 55P03 = ocupata, nimic scris): judecata e serializata cu emiterea ei (regula 5) din alta sesiune. Ciornele /
--      in aprobare si comenzile telefonice nu sunt atinse; scrierile de receptie (cantitate primita / intrata, termen, observatii) nu trec pe
--      aici (UPDATE OF).
--   3. public.fn_cf_intra_stoc(...): CREATE OR REPLACE cu corpul de AZI (cel scris de 20270320a, verificat pe md5) + 4 inlocuiri numarate
--      (scripts/achizitii/20270325a_corpuri.mjs): RON / LEI = pretul liniei; alta moneda FARA curs = refuz CF_CURS_LIPSA inaintea oricarei
--      scrieri, oricare ar fi pretul liniei (si 0, si NULL); cu curs: fara pret = fara cost, pretul 0 ramane 0, altfel pret x curs_ron rotunjit
--      O SINGURA DATA, la 4 zecimale, pe pretul unitar al miscarii (costul mediu il calculeaza trigger-ul de stoc din acest pret). Marcajul
--      conversiei ramane in motivul miscarii. Oid / ACL neschimbate.
-- NU face: nicio scriere de date la aplicare, nicio corectare a istoricului, nicio schimbare de politici / drepturi pe tabele / alte functii.
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) scrie curs_ron (prin ecran, sub trigger), curs_inghetat_la (doar trigger-ul) si
--   stocuri_miscari ca azi, cu pretul in lei convertit; (c) trigger INVOKER + regula / dovada DEFINER postgres (doar citiri), fn_cf_intra_stoc
--   DEFINER ca azi; (d) aceiasi apelanti ca azi (ACL fn_cf_intra_stoc neschimbat; regula si dovada au EXECUTE pentru authenticated /
--   service_role, ca predicatele 20270320a: sunt doar citiri); (e) nicio actiune noua fara om.
-- Ordinea lock-urilor (L06): LOCK TABLE comenzi_furnizor ACCESS EXCLUSIVE la inceput (ALTER TABLE il cere oricum; lock_timeout 2 s), apoi
--   catalogul. In fn_cf_intra_stoc ordinea ramane cea din 20270110a; refuzul CF_CURS_LIPSA vine dupa lock-uri, inaintea oricarei scrieri.
--   Trigger-ul liniilor (2c) ia randul comenzii DUPA randul liniei (ordinea din fn_cfl_protectie, 20270110a: linie -> comanda FOR SHARE) si
--   NOWAIT: o comanda tinuta de alta sesiune = 55P03 imediat, fara asteptare si fara deadlock; la mutarea liniei ambele comenzi, in ordinea id-ului.
-- Dependente (L15, amprente pe md5(replace(prosrc, chr(13), ''))): fn_cf_intra_stoc = corpul 20270320a (77172ed3...); fn_cf_drept_achizitii_intern
--   si fn_cf_dovada_receptie_intern = 20270110a; fn_stocuri_aplica_miscare = productie; din 20270320a aplicata: fn_acces_achizitii_scriere /
--   fn_acces_achizitii_modul / fn_acces_identitate_proprie (corp exact, din textul migrarii aplicate), trigger-ul trg_acces_identitate (definitie
--   exacta, activ), cele 4 politici ale comenzii (text exact) cu RLS ACTIV pe tabel, fn_transfer_executa_intern (forma: semnatura, DEFINER, proprietar, drepturi doar
--   postgres, search_path; corpul lui e cel dinaintea 20270320a si nu e in niciun export citit de mine - amprenta exacta o poate adauga
--   coordonatoarea din productie). Revenirea 20270320a refuza cat timp 20270325a e aplicata (corpul fn_cf_intra_stoc difera): se revine intai
--   20270325a.
-- Revenire: supabase/revenire/20270325a_achizitii_curs_valuta_ROLLBACK.sql (refuza daca vreo comanda are deja curs scris: se exporta intai;
--   marcajul curs_inghetat_la e derivat si pleaca odata cu coloana; protectia liniilor si pragul liniilor pleaca si ele; refuza si cat timp
--   20270325b e aplicata peste trigger-ul stocului - se revine intai 20270325b).
--   Proba pe clona: supabase/tests/20270325a_achizitii_curs_valuta_clona.sql. Proba locala PGlite: scripts/pglite/test_achizitii_curs_valuta_local.mjs.
-- IZO_PORTI: neatins - doar Achizitii (comenzi_furnizor + intrarea in stoc); fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325a_achizitii_curs_valuta:' || txid_current() THEN
    RAISE EXCEPTION '20270325a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270325a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270325a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.comenzi_furnizor IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/achizitii/20270325a_corpuri.mjs; exportul productiei 26-27.12.2026)
  c_stoc_azi CONSTANT text := '77172ed34bf52dbd229784ffdc5dafd3';
  c_drept CONSTANT text := '4199571f0ae2403ff4ee871358b8ec7f';
  c_dovada CONSTANT text := 'ded162f2b6bdfd5db27635108b96568d';
  c_aplica CONSTANT text := 'b56c13c686ad49f4c641eb461be371b5';
  -- 20270320a aplicata: corpurile din textul migrarii aplicate (fixtura verbatim; scripts/achizitii/20270325a_corpuri.mjs)
  c_acces_scriere CONSTANT text := 'e7568bb0b4b937b5697e34b91641f69f';
  c_acces_modul CONSTANT text := '78fb4c6f6b3b41851ff31f26d37787f8';
  c_identitate CONSTANT text := '7937b5abb7c287f3de75594ed636b350';
  -- C_PRE sfarsit
  -- 20270320a aplicata: trigger-ul de identitate (pg_get_triggerdef fara "public.") si cele 4 politici ale comenzii (nume:cmd:permisiva:roluri:using:check)
  c_trg_identitate CONSTANT text := 'CREATE TRIGGER trg_acces_identitate BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_acces_identitate_proprie(''emisa_de'', ''confirmare_juridica_de'', ''receptie_mp_profile'', ''receptie_achizitii_profile'', ''predare_achizitii_profile'', ''primire_magazioner_profile'')';
  c_politici CONSTANT text := 'cf_creare:a:true:authenticated:-:fn_acces_achizitii_scriere() cf_modificare:w:true:authenticated:fn_acces_achizitii_modul():fn_acces_achizitii_modul()'
                           || ' cf_select:r:true:authenticated:true:- cf_stergere:d:true:authenticated:fn_acces_achizitii_scriere():-';
  -- drepturile de azi pe fn_cf_intra_stoc, exacte: beneficiar|cine a dat|drept|transmisibil (ordine COLLATE "C")
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  -- atributele care NU sunt in prosrc si pe care CREATE OR REPLACE le rescrie: exact cele de azi
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  -- lista statusurilor comenzii: regula "emisa" din trigger o presupune exact pe aceasta
  c_status_check CONSTANT text := 'CHECK ((status = ANY (ARRAY[''draft''::text, ''in_aprobare''::text, ''emisa''::text, ''in_tranzit''::text, ''ajunsa''::text, ''receptionata''::text, ''in_stoc''::text, ''anulata''::text, ''respinsa''::text])))';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
  v text;
BEGIN
  IF v_stoc IS NULL THEN
    RAISE EXCEPTION '20270325a: fn_cf_intra_stoc lipseste - nimic schimbat';
  END IF;
  -- 20270320a aplicata, exact: predicatele Achizitii si functia trigger-ului de identitate (corp, DEFINER / INVOKER, proprietar, drepturi),
  -- functia de transfer interna (forma: semnatura, DEFINER, proprietar, drepturi doar postgres, search_path, plpgsql)
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner)
                          || ':' || (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_acces_achizitii_scriere()'), to_regprocedure('public.fn_acces_achizitii_modul()'),
                                         to_regprocedure('public.fn_acces_identitate_proprie()')));
  IF v IS DISTINCT FROM 'fn_acces_achizitii_modul=' || c_acces_modul || ':true:postgres:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                     || ' fn_acces_achizitii_scriere=' || c_acces_scriere || ':true:postgres:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                     || ' fn_acces_identitate_proprie=' || c_identitate || ':false:postgres:postgres|EXECUTE'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb)')
                      AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'bigint'::regtype AND NOT p.proretset
                      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.proconfig = ARRAY['search_path=public, pg_temp']
                      AND pg_get_function_arguments(p.oid) = 'p_de_la_tip text, p_de_la_id bigint, p_la_tip text, p_la_id bigint, p_obs text, p_linii jsonb'
                      AND (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                             SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q) = 'postgres|EXECUTE') THEN
    RAISE EXCEPTION '20270325a: necesita 20270320a aplicata (fn_acces_achizitii_* / fn_acces_identitate_proprie cu corpul exact, fn_transfer_executa_intern in forma ei) - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- 20270320a aplicata, exact: trigger-ul de identitate (definitie, activ), politicile comenzii (textul tuturor celor 4) si RLS activ pe tabel
  -- (politicile exacte nu inseamna nimic cu RLS dezactivat)
  IF (SELECT regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') || CASE WHEN t.tgenabled = 'O' THEN '' ELSE ':' || t.tgenabled::text END
        FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_acces_identitate' AND NOT t.tgisinternal) IS DISTINCT FROM c_trg_identitate
     OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_cf) IS DISTINCT FROM true
     OR (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                           || coalesce((SELECT string_agg(r.rolname, '+' ORDER BY r.rolname COLLATE "C") FROM pg_roles r WHERE r.oid = ANY (po.polroles)), 'PUBLIC') || ':'
                           || coalesce(regexp_replace(pg_get_expr(po.polqual, po.polrelid), 'public\.', '', 'g'), '-') || ':'
                           || coalesce(regexp_replace(pg_get_expr(po.polwithcheck, po.polrelid), 'public\.', '', 'g'), '-'), ' ' ORDER BY po.polname COLLATE "C")
           FROM pg_policy po WHERE po.polrelid = v_cf) IS DISTINCT FROM c_politici THEN
    RAISE EXCEPTION '20270325a: necesita 20270320a aplicata (trigger-ul trg_acces_identitate si politicile comenzii, exact, cu RLS activ) - nimic schimbat';
  END IF;
  -- fn_cf_intra_stoc: corpul si atributele de azi, exact (o functie schimbata intre timp nu se rescrie orb)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_azi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_intra_stoc') <> 1 THEN
    RAISE EXCEPTION '20270325a: fn_cf_intra_stoc nu e in forma din 20270320a (corp / DEFINER / proprietar / search_path / STRICT / PARALLEL / argumente cu valorile implicite) - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q)
     IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270325a: drepturile pe fn_cf_intra_stoc nu sunt cele din 20270320a - nimic schimbat';
  END IF;
  -- dependentele lantului: corp exact, DEFINER, proprietar postgres; trigger-ul costului mediu pe stocuri_miscari, AFTER INSERT
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_cf_drept_achizitii_intern(uuid)'),
                                         to_regprocedure('public.fn_cf_dovada_receptie_intern(public.comenzi_furnizor_linii, public.comenzi_furnizor)'),
                                         to_regprocedure('public.fn_stocuri_aplica_miscare()')));
  IF v IS DISTINCT FROM 'fn_cf_dovada_receptie_intern=' || c_dovada || ':true:postgres fn_cf_drept_achizitii_intern=' || c_drept || ':true:postgres fn_stocuri_aplica_miscare=' || c_aplica || ':true:postgres'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.stocuri_miscari'::regclass AND t.tgname = 'trg_stocuri_aplica_miscare' AND NOT t.tgisinternal
                      AND t.tgfoid = to_regprocedure('public.fn_stocuri_aplica_miscare()') AND t.tgtype = 5 AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION '20270325a: lantul (fn_cf_drept_achizitii_intern / fn_cf_dovada_receptie_intern / fn_stocuri_aplica_miscare + trigger) nu e cel asteptat - nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- coloanele citite / scrise (tip exact) si lista statusurilor
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('comenzi_furnizor', 'id'), ('comenzi_furnizor', 'moneda'), ('comenzi_furnizor', 'status'), ('comenzi_furnizor', 'numar_comanda'),
             ('comenzi_furnizor', 'receptie_mp_la'), ('comenzi_furnizor', 'receptie_achizitii_la'), ('comenzi_furnizor', 'fara_formular'),
             ('comenzi_furnizor_aprobari', 'comanda_furnizor_id'), ('comenzi_furnizor_aprobari', 'status'),
             ('comenzi_furnizor_linii', 'comanda_furnizor_id'), ('comenzi_furnizor_linii', 'pret_unitar'), ('comenzi_furnizor_linii', 'um'), ('comenzi_furnizor_linii', 'cantitate'),
             ('comenzi_furnizor_linii', 'cantitate_primita'), ('comenzi_furnizor_linii', 'cantitate_intrata_stoc'),
             ('comenzi_furnizor_receptii', 'linie_id'), ('stocuri_miscari', 'pret_unitar'), ('stocuri_miscari', 'motiv')))
     IS DISTINCT FROM 'comenzi_furnizor.fara_formular:boolean!,comenzi_furnizor.id:bigint!,comenzi_furnizor.moneda:text!,comenzi_furnizor.numar_comanda:text!,comenzi_furnizor.receptie_achizitii_la:timestamp with time zone,'
       || 'comenzi_furnizor.receptie_mp_la:timestamp with time zone,comenzi_furnizor.status:text!,comenzi_furnizor_aprobari.comanda_furnizor_id:bigint!,comenzi_furnizor_aprobari.status:text!,'
       || 'comenzi_furnizor_linii.cantitate:numeric!,comenzi_furnizor_linii.cantitate_intrata_stoc:numeric!,'
       || 'comenzi_furnizor_linii.cantitate_primita:numeric,comenzi_furnizor_linii.comanda_furnizor_id:bigint!,comenzi_furnizor_linii.pret_unitar:numeric,'
       || 'comenzi_furnizor_linii.um:text,comenzi_furnizor_receptii.linie_id:bigint!,stocuri_miscari.motiv:text,stocuri_miscari.pret_unitar:numeric' THEN
    RAISE EXCEPTION '20270325a: coloanele comenzi / aprobari / linii / receptii / stoc nu sunt cele asteptate - nimic schimbat';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_status_check') IS DISTINCT FROM c_status_check THEN
    RAISE EXCEPTION '20270325a: lista statusurilor comenzii (comenzi_furnizor_status_check) nu e cea asteptata - nimic schimbat';
  END IF;
  -- obiectele noi nu exista inca (nume libere)
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname IN ('curs_ron', 'curs_inghetat_la') AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_cf_curs_valuta', 'fn_cf_curs_regula_intern', 'fn_cf_curs_dovada_intern', 'fn_cfl_receptionata_protejata', 'fn_cfl_prag_aprobare'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_cf_curs_valuta')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor_linii'::regclass AND t.tgname IN ('trg_cfl_receptionata_protejata', 'trg_cfl_prag_aprobare'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_curs_ron_check') THEN
    RAISE EXCEPTION '20270325a: un obiect al migrarii exista deja (curs_ron / curs_inghetat_la / fn_cf_curs_* / fn_cfl_receptionata_protejata / fn_cfl_prag_aprobare / trg_cf_curs_valuta / trg_cfl_*) - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-ul functiei de intrare, restul functiilor din public, politicile si trigger-ele comenzii
  PERFORM set_config('gazpet.f325_stoc_oid', v_stoc::text, true);
  PERFORM set_config('gazpet.f325_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_stoc), true);
  PERFORM set_config('gazpet.f325_cf', (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
        || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
        ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = v_cf)
      || ' ' || (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cf AND NOT t.tgisinternal)
      || ' ' || (SELECT 'r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text FROM pg_class c WHERE c.oid = v_cf)
      || ' ' || (SELECT 'tl' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor_linii'::regclass AND NOT t.tgisinternal), true);
END $pre$;

-- --- 1. Cursul pe comanda -----------------------------------------------------------------------------------------------------------------------
ALTER TABLE public.comenzi_furnizor ADD COLUMN curs_ron numeric
  CONSTRAINT comenzi_furnizor_curs_ron_check CHECK (curs_ron IS NULL OR (curs_ron > 0 AND curs_ron < 1000 AND curs_ron = round(curs_ron, 4)));
COMMENT ON COLUMN public.comenzi_furnizor.curs_ron IS
  '20270325a: cursul comenzii in alta moneda decat leul = lei pentru o unitate de moneda, scris de cine emite comanda (ecranul Achizitii). NULL = necompletat (comenzile vechi): comanda nu intra in stoc pana nu e completat. Nu se schimba dupa prima receptie. Pentru RON / LEI ramane NULL. Nu apare pe PDF-ul comenzii.';
ALTER TABLE public.comenzi_furnizor ADD COLUMN curs_inghetat_la timestamptz;
COMMENT ON COLUMN public.comenzi_furnizor.curs_inghetat_la IS
  '20270325a: momentul primei dovezi de receptie vazute pe comanda (status receptionata / in_stoc, campurile de receptie, linii primite, jurnal). Il scrie doar trigger-ul trg_cf_curs_valuta; de atunci cursul scris si moneda nu se mai schimba, oricum s-ar intoarce statusul sau s-ar goli campurile. NULL = nicio dovada vazuta inca.';

-- --- 2. Dovada receptiei, regula cursului si trigger-ul ----------------------------------------------------------------------------------------
-- dovada de receptie a unei comenzi (DEFINER: citeste liniile / jurnalul fara RLS; STABLE): campurile de receptie, statusul, liniile prin
-- fn_cf_dovada_receptie_intern (20270110a). Fara id / status = dovada (fail-closed).
CREATE FUNCTION public.fn_cf_curs_dovada_intern(p_cf public.comenzi_furnizor) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF p_cf.id IS NULL OR p_cf.status IS NULL THEN
    RETURN true;
  END IF;
  IF p_cf.receptie_mp_la IS NOT NULL OR p_cf.receptie_achizitii_la IS NOT NULL OR p_cf.status IN ('receptionata', 'in_stoc') THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_cf.id AND public.fn_cf_dovada_receptie_intern(l, p_cf));
END $f$;
-- regula cursului (DEFINER: dreptul Achizitii + dovada; STABLE; NULL = ok, altfel codul refuzului)
CREATE FUNCTION public.fn_cf_curs_regula_intern(p_op text, p_old public.comenzi_furnizor, p_new public.comenzi_furnizor, p_uid uuid, p_client boolean) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_update boolean := p_op = 'UPDATE';
  v_lei boolean := upper(btrim(coalesce(p_new.moneda, ''))) IN ('RON', 'LEI');
  v_emisa boolean := p_new.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc');
  v_curs_schimbat boolean; v_moneda_schimbata boolean; v_mostenire boolean; v_dovada boolean; v_emitere boolean; v_formalizare boolean;
  v_suma numeric; v_lei_total numeric; v_lei_vechi numeric;
BEGIN
  IF p_op NOT IN ('INSERT', 'UPDATE') THEN
    RETURN 'CF_INVARIANT: regula cursului chemata pentru ' || coalesce(p_op, 'NULL');
  END IF;
  -- 0. marcajul inghetarii il scrie doar trigger-ul, dupa aceasta regula: de mana (client sau server) nu se pune, nu se muta, nu se sterge
  IF (CASE WHEN v_update THEN p_new.curs_inghetat_la IS DISTINCT FROM p_old.curs_inghetat_la ELSE p_new.curs_inghetat_la IS NOT NULL END) THEN
    RETURN 'CF_CURS_INGHETAT: marcajul inghetarii cursului il scrie doar serverul, la prima receptie';
  END IF;
  v_curs_schimbat := CASE WHEN v_update THEN p_new.curs_ron IS DISTINCT FROM p_old.curs_ron ELSE p_new.curs_ron IS NOT NULL END;
  v_moneda_schimbata := v_update AND p_new.moneda IS DISTINCT FROM p_old.moneda;
  -- comanda veche: deja emisa in alta moneda, fara curs - merge mai departe fara curs, DOAR cu aceeasi moneda (dar nu intra in stoc:
  -- fn_cf_intra_stoc refuza); schimbarea monedei pe ea cade pe regulile 3 / 4
  v_mostenire := v_update AND NOT v_moneda_schimbata AND p_old.status IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc')
                 AND upper(btrim(coalesce(p_old.moneda, ''))) NOT IN ('RON', 'LEI') AND p_old.curs_ron IS NULL;
  -- 1. cursul il pune / schimba doar cine are dreptul Achizitii (clientul; serverul e scutit doar aici)
  IF p_client AND v_curs_schimbat AND NOT coalesce(public.fn_cf_drept_achizitii_intern(p_uid), false) THEN
    RETURN 'CF_DREPT: cursul comenzii il scrie doar cine are dreptul Achizitii';
  END IF;
  -- 2. o comanda in lei nu are curs
  IF v_lei AND p_new.curs_ron IS NOT NULL THEN
    RETURN 'CF_CURS_INUTIL: o comanda in lei nu are curs';
  END IF;
  -- 3. dupa prima dovada de receptie, cursul scris si moneda nu se mai schimba (completarea unui curs lipsa ramane permisa): marcajul
  --    permanent de pe rand SAU dovada pe randul vechi (campuri golite in aceeasi scriere) SAU pe cel nou (receptia si schimbarea in aceeasi scriere)
  IF v_update AND (v_moneda_schimbata OR (p_old.curs_ron IS NOT NULL AND v_curs_schimbat)) THEN
    v_dovada := p_old.curs_inghetat_la IS NOT NULL OR public.fn_cf_curs_dovada_intern(p_old) OR public.fn_cf_curs_dovada_intern(p_new);
    IF coalesce(v_dovada, true) THEN
      RETURN 'CF_CURS_INGHETAT: cursul si moneda comenzii nu se mai schimba dupa prima receptie';
    END IF;
  END IF;
  -- 4. emiterea in alta moneda cere cursul
  IF v_emisa AND NOT v_lei AND p_new.curs_ron IS NULL AND NOT v_mostenire THEN
    RETURN 'CF_CURS_LIPSA: comanda in ' || coalesce(nullif(btrim(p_new.moneda), ''), 'moneda necunoscuta') || ' se emite doar cu cursul in lei completat';
  END IF;
  -- 5. pragul de aprobare (decizia owner-ului 12.06.2026: de la 2.500 lei comanda trece prin aprobare) se tine pe SERVER, pe datele din baza
  --    (liniile comenzii x cursul randului nou), nu pe ce stie ecranul: trecerea in emisa (din draft / in_aprobare) si schimbarea cursului sau
  --    a monedei pe o comanda deja emisa nu pot duce comanda la / peste prag fara aprobare completa (exista aprobatori si toti au aprobat).
  --    Scutite: comenzile telefonice (fara_formular: nu au formular de aprobare, ca azi) si completarea unui curs LIPSA pe o comanda veche emisa
  --    fara curs (altfel n-ar mai intra niciodata in stoc; se spune in raport). La INSERT liniile nu exista inca (comanda se naste draft).
  --    Pe o comanda deja emisa se refuza doar CRESTEREA valorii in lei (cursul / moneda noua fata de cele vechi): coborarea nu cere aprobare.
  --    Liniile comenzii emise (cantitate / pret / linie noua) au aceeasi regula in trigger-ul lor (fn_cfl_prag_aprobare, 2c).
  --    Trecerea unei comenzi emise din telefonica (fara_formular) in formala (review r5, runda 3) se judeca ca o emitere: cat e telefonica,
  --    liniile ei cresc liber (ca azi), deci la intoarcerea in formala totalul intreg se compara cu pragul (fara "valoare veche").
  v_emitere := v_update AND p_old.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc');
  v_formalizare := v_update AND coalesce(p_old.fara_formular, false) AND NOT coalesce(p_new.fara_formular, false);
  IF v_update AND v_emisa AND NOT coalesce(p_new.fara_formular, false)
     AND (v_emitere OR v_formalizare OR v_moneda_schimbata OR (p_old.curs_ron IS NOT NULL AND v_curs_schimbat)) THEN
    v_suma := (SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_new.id);
    v_lei_total := v_suma * (CASE WHEN v_lei THEN 1 ELSE p_new.curs_ron END);
    v_lei_vechi := CASE WHEN v_emitere OR v_formalizare THEN NULL
                        ELSE v_suma * (CASE WHEN upper(btrim(coalesce(p_old.moneda, ''))) IN ('RON', 'LEI') THEN 1 ELSE p_old.curs_ron END) END;
    IF v_lei_total >= 2500 AND (v_lei_vechi IS NULL OR v_lei_total > v_lei_vechi)
       AND NOT (EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = p_new.id)
                AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = p_new.id AND a.status IS DISTINCT FROM 'aprobat')) THEN
      RETURN 'CF_PRAG_APROBARE: comanda ' || coalesce(p_new.numar_comanda, '?') || ' ajunge la ' || trim_scale(round(v_lei_total, 2))::text
             || ' lei, peste pragul de 2500 lei, fara aprobare; retrageti comanda in draft sau trimiteti-o la aprobare';
    END IF;
  END IF;
  RETURN NULL;
END $f$;
-- trigger INVOKER: clientul (orice rol in afara listei serverului) are nevoie de JWT; serverul (service_role / postgres) trece de dreptul
-- cursului, dar regulile de date (0, 2-5) se aplica tuturor; dupa regula, prima dovada de receptie vazuta pe rand pune marcajul permanent
CREATE FUNCTION public.fn_cf_curs_valuta() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_client boolean := current_user NOT IN ('service_role', 'postgres'); v_err text;
BEGIN
  IF v_client AND v_uid IS NULL THEN
    RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501';
  END IF;
  v_err := public.fn_cf_curs_regula_intern(TG_OP, OLD, NEW, v_uid, v_client);
  IF v_err IS NOT NULL THEN
    IF left(v_err, 9) = 'CF_DREPT:' THEN
      RAISE EXCEPTION '%', v_err USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION '%', v_err USING ERRCODE = 'P0001';
  END IF;
  -- marcajul: la prima scriere care VEDE dovada - pe randul nou SAU pe cel vechi (o comanda veche receptionata inaintea migrarii isi pastreaza
  -- inghetarea si cand prima scriere ii intoarce statusul / ii goleste campul de receptie)
  IF NEW.curs_inghetat_la IS NULL AND (public.fn_cf_curs_dovada_intern(NEW) OR (TG_OP = 'UPDATE' AND public.fn_cf_curs_dovada_intern(OLD))) THEN
    NEW.curs_inghetat_la := now();
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor),
  public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean), public.fn_cf_curs_valuta()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor),
  public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean) TO authenticated, service_role;
-- pe TOATE coloanele: dovada poate veni din campurile de receptie, iar marcajul trebuie pus la prima scriere care o vede
CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON public.comenzi_furnizor
  FOR EACH ROW EXECUTE FUNCTION public.fn_cf_curs_valuta();

-- --- 2b. Protectia liniilor receptionate -------------------------------------------------------------------------------------------------------
-- o linie cu dovada de receptie PE EA (cantitate primita, intrata in stoc, jurnalul receptiilor) poate fi singura dovada a receptiei unei comenzi
-- al carei antet nu o poarta si al carei marcaj nu e inca pus (comanda veche); stergerea ei (DELETE, care nu trece prin trigger-ul comenzii) ar
-- dezgheta cursul. Se refuza, pentru toti (client si server), cu CF_LINIE_RECEPTIONATA. DEFINER: citeste jurnalul fara RLS, ca dovada sa nu
-- depinda de ce vede apelantul; nu scrie nimic. Liniile fara receptie (ciorne, repere anulate de furnizor) se sterg ca azi.
CREATE FUNCTION public.fn_cfl_receptionata_protejata() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF OLD.cantitate_primita IS NOT NULL OR OLD.cantitate_intrata_stoc > 0
     OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_receptii r WHERE r.linie_id = OLD.id) THEN
    RAISE EXCEPTION 'CF_LINIE_RECEPTIONATA: reperul % al comenzii % are receptie / intrare in stoc si nu se sterge', OLD.id, OLD.comanda_furnizor_id USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $f$;
REVOKE ALL ON FUNCTION public.fn_cfl_receptionata_protejata() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON public.comenzi_furnizor_linii
  FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_receptionata_protejata();

-- --- 2c. Pragul de aprobare si pe liniile comenzii emise (review r5, runda 2) ------------------------------------------------------------
-- Regula 5 judeca antetul (emitere, curs, moneda); liniile unei comenzi EMISE se pot schimba direct (cantitate / pret, linie noua, linie mutata
-- in comanda - din ecran "repere" pe comanda emisa, sau orice client cu dreptul de scriere) si ar duce comanda peste prag fara aprobare.
-- Aici: doar schimbarile COMERCIALE (UPDATE OF cantitate, pret_unitar, comanda_furnizor_id; INSERT), doar pe comenzi emise, nu telefonice;
-- doar randurile care CRESC valoarea (scaderea = furnizorul livreaza mai putin, trece); in valuta fara curs cresterea e refuzata (CF_CURS_LIPSA):
-- fara curs nu se poate judeca pragul. Trigger AFTER ROW: ruleaza dupa ce TOATE randurile instructiunii sunt in tabel, deci totalul judecat e
-- cel de dupa intreaga scriere (doua linii sub prag inserate impreuna nu trec pe rand). Comanda se blocheaza FOR NO KEY UPDATE NOWAIT (dupa
-- randul liniei, ca in fn_cfl_protectie; ocupata = 55P03, nimic scris), deci judecata e serializata cu emiterea ei (regula 5 tine randul
-- comenzii prin UPDATE). DEFINER (citeste comanda / liniile / aprobarile fara RLS); nu scrie nimic.
CREATE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_cf public.comenzi_furnizor; v_lei boolean; v_delta numeric; v_total numeric; v_lei_total numeric;
BEGIN
  -- cat adauga ACEST rand la totalul comenzii lui (in moneda ei): linie noua / mutata aici = tot randul; altfel diferenta fata de randul vechi
  v_delta := coalesce(NEW.cantitate, 0) * coalesce(NEW.pret_unitar, 0)
             - (CASE WHEN TG_OP = 'UPDATE' AND OLD.comanda_furnizor_id = NEW.comanda_furnizor_id THEN coalesce(OLD.cantitate, 0) * coalesce(OLD.pret_unitar, 0) ELSE 0 END);
  IF v_delta <= 0 THEN
    RETURN NULL;
  END IF;
  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;
  IF NOT FOUND OR v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false) THEN
    RETURN NULL;
  END IF;
  -- totalul comenzii (in moneda ei) DUPA intreaga scriere: toate randurile instructiunii sunt deja in tabel (AFTER)
  v_total := coalesce((SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id), 0);
  v_lei := upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI');
  IF NOT v_lei AND v_cf.curs_ron IS NULL THEN
    RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % e emisa in % fara curs; completati cursul pe comanda inainte de a mari reperele',
      coalesce(v_cf.numar_comanda, '?'), coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';
  END IF;
  v_lei_total := v_total * (CASE WHEN v_lei THEN 1 ELSE v_cf.curs_ron END);
  IF v_lei_total >= 2500
     AND NOT (EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id)
              AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.status IS DISTINCT FROM 'aprobat')) THEN
    RAISE EXCEPTION 'CF_PRAG_APROBARE: comanda % ajunge la % lei prin repere, peste pragul de 2500 lei, fara aprobare; retrageti comanda in draft sau trimiteti-o la aprobare',
      coalesce(v_cf.numar_comanda, '?'), trim_scale(round(v_lei_total, 2))::text USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_cfl_prag_aprobare() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON public.comenzi_furnizor_linii
  FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_prag_aprobare();

-- --- 3. Intrarea in stoc: pretul in valuta intra in lei prin cursul comenzii; fara curs = refuz ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_transfer boolean := coalesce(p_transfer_proiect, false); v_loc_tip text; v_loc_id bigint; v_loc_err text; v_mid bigint; v_tr bigint; k record;
  -- 20270325a: pretul in LEI al miscarii (NULL = fara pret) si marcajul din motiv cand pretul liniei e convertit cu cursul comenzii
  v_pret_lei numeric; v_marcaj text := '';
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
  -- 20270325a: stocul tine costul in LEI, pretul liniei e in moneda comenzii. RON / LEI = pretul liniei (0 / NULL raman 0 / NULL). Alta moneda
  -- FARA curs = refuz CF_CURS_LIPSA inaintea oricarei scrieri, oricare ar fi pretul liniei (si 0, si NULL: o comanda veche in valuta nu intra
  -- tacit in stoc; se completeaza cursul pe comanda, apoi se reia). Cu curs: fara pret = fara cost (NULL, costul mediu nu se schimba); pretul
  -- explicit 0 (reper gratuit) ramane 0 (intra in costul mediu ca zero lei); altfel pretul x cursul scris pe comanda (curs_ron = lei pentru o
  -- unitate), rotunjit O SINGURA DATA aici, la 4 zecimale, pe pretul unitar al miscarii (costul mediu il calculeaza trigger-ul de stoc din
  -- acest pret). Niciodata un pret in valuta trecut drept lei.
  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN
    v_pret_lei := v_l.pret_unitar;
  ELSIF v_cf.curs_ron IS NULL THEN
    RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % in % nu are cursul in lei; completati cursul pe comanda inainte de intrarea in stoc',
      v_cf.numar_comanda, coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';
  ELSIF v_l.pret_unitar IS NULL THEN
    v_pret_lei := NULL;
  ELSIF v_l.pret_unitar = 0 THEN
    v_pret_lei := 0;
  ELSE
    v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);
    v_marcaj := ' - ' || trim_scale(v_l.pret_unitar)::text || ' ' || btrim(v_cf.moneda) || ' x curs ' || trim_scale(v_cf.curs_ron)::text
                || ' = ' || trim_scale(v_pret_lei)::text || ' lei';
  END IF;
  SET LOCAL app.cf_cantitati = '1';
  INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
  VALUES (v_loc_tip, v_loc_id, v_l.denumire, v_l.um, p_cantitate, 'intrare_achizitie', 'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,
          'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)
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
END $f$;

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpurilor de mai sus; scripts/achizitii/20270325a_corpuri.mjs)
  c_stoc_nou CONSTANT text := '6f873b96f17e15219ea2171a9ed81621';
  c_dovada_nou CONSTANT text := '2668a484927efa08f716180701317422';
  c_regula CONSTANT text := 'b462aa23431f9694df6e8a73a05ba62c';
  c_trigger CONSTANT text := '90665117ef929c062df26142c7596f9a';
  c_protejata CONSTANT text := 'ce11d70238bb442f9b183954700fdc92';
  c_prag CONSTANT text := '08d6c52eff15a1e659bf248ad9cf63ba';
  -- C_POST sfarsit
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  c_trg_curs CONSTANT text := 'CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_curs_valuta()';
  c_trg_protejata CONSTANT text := 'CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_receptionata_protejata()';
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
  v_dovada oid := to_regprocedure('public.fn_cf_curs_dovada_intern(public.comenzi_furnizor)');
  v_regula oid := to_regprocedure('public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean)');
  v_trigger oid := to_regprocedure('public.fn_cf_curs_valuta()');
  v_protejata oid := to_regprocedure('public.fn_cfl_receptionata_protejata()');
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
  v text;
BEGIN
  -- fn_cf_intra_stoc: acelasi oid, corpul livrat, aceleasi atribute si drepturi
  IF v_stoc IS NULL OR v_stoc::text IS DISTINCT FROM current_setting('gazpet.f325_stoc_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc) THEN
    RAISE EXCEPTION '20270325a post: fn_cf_intra_stoc nu are corpul / atributele livrate sau a fost recreata';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q)
     IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270325a post: drepturile pe fn_cf_intra_stoc s-au schimbat';
  END IF;
  -- functiile noi: corp, DEFINER / INVOKER, STABLE / VOLATILE, proprietar, search_path, drepturi exacte
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
                          || ':' || coalesce(p.proconfig::text, '-') || ':' || (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (v_dovada, v_regula, v_trigger, v_protejata, v_prag));
  IF v_dovada IS NULL OR v_regula IS NULL OR v_trigger IS NULL OR v_protejata IS NULL OR v_prag IS NULL
     OR v IS DISTINCT FROM 'fn_cf_curs_dovada_intern=' || c_dovada_nou || ':true:s:postgres:{"search_path=public, pg_temp"}:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                        || ' fn_cf_curs_regula_intern=' || c_regula || ':true:s:postgres:{"search_path=public, pg_temp"}:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                        || ' fn_cf_curs_valuta=' || c_trigger || ':false:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                        || ' fn_cfl_prag_aprobare=' || c_prag || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                        || ' fn_cfl_receptionata_protejata=' || c_protejata || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_cf_curs_valuta', 'fn_cf_curs_regula_intern', 'fn_cf_curs_dovada_intern', 'fn_cfl_receptionata_protejata', 'fn_cfl_prag_aprobare')) <> 5 THEN
    RAISE EXCEPTION '20270325a post: functiile cursului nu sunt cele livrate: %', coalesce(v, 'NULL');
  END IF;
  -- trigger-ul: BEFORE INSERT OR UPDATE pe toate coloanele, FOR EACH ROW, fara WHEN, fara argumente, activ (definitia exacta);
  -- protectia liniilor: BEFORE DELETE, FOR EACH ROW, fara WHEN / argumente, activa (definitia exacta);
  -- pragul liniilor: AFTER INSERT OR UPDATE OF exact cele 3 coloane comerciale, FOR EACH ROW, fara WHEN / argumente, activ (definitia exacta)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_cf_curs_valuta' AND NOT t.tgisinternal AND t.tgfoid = v_trigger
                   AND t.tgtype = 23 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                   AND (SELECT count(*) FROM unnest(t.tgattr)) = 0
                   AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_curs)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_receptionata_protejata' AND NOT t.tgisinternal AND t.tgfoid = v_protejata
                   AND t.tgtype = 11 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                   AND (SELECT count(*) FROM unnest(t.tgattr)) = 0
                   AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_protejata)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                   AND t.tgtype = 21 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                   AND (SELECT count(*) FROM unnest(t.tgattr)) = 3
                   AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag) THEN
    RAISE EXCEPTION '20270325a post: trigger-ele trg_cf_curs_valuta / trg_cfl_receptionata_protejata / trg_cfl_prag_aprobare nu sunt cele livrate';
  END IF;
  -- coloanele (cursul cu CHECK-ul lui, marcajul fara CHECK / implicit), comentariile
  IF (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_cf AND a.attname = 'curs_ron' AND NOT a.attisdropped) IS DISTINCT FROM 'numeric:false:-'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_curs_ron_check')
        IS DISTINCT FROM 'CHECK (((curs_ron IS NULL) OR ((curs_ron > (0)::numeric) AND (curs_ron < (1000)::numeric) AND (curs_ron = round(curs_ron, 4)))))'
     OR col_description(v_cf, (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_ron')) NOT LIKE '20270325a: cursul comenzii%'
     OR (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la' AND NOT a.attisdropped) IS DISTINCT FROM 'timestamp with time zone:false:-'
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = v_cf AND (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la') = ANY (k.conkey))
     OR col_description(v_cf, (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la')) NOT LIKE '20270325a: momentul primei dovezi%' THEN
    RAISE EXCEPTION '20270325a post: coloanele curs_ron / curs_inghetat_la, CHECK-ul sau comentariile nu sunt cele livrate';
  END IF;
  -- restul functiilor din public, politicile, drepturile si celelalte trigger-e ale comenzii: neschimbate
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_stoc, v_dovada, v_regula, v_trigger, v_protejata, v_prag)) IS DISTINCT FROM current_setting('gazpet.f325_alte', true) THEN
    RAISE EXCEPTION '20270325a post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
        || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
        ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = v_cf)
      || ' ' || (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cf AND NOT t.tgisinternal AND t.tgname <> 'trg_cf_curs_valuta')
      || ' ' || (SELECT 'r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text FROM pg_class c WHERE c.oid = v_cf)
      || ' ' || (SELECT 'tl' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cfl AND NOT t.tgisinternal AND t.tgname NOT IN ('trg_cfl_receptionata_protejata', 'trg_cfl_prag_aprobare'))
     IS DISTINCT FROM current_setting('gazpet.f325_cf', true) THEN
    RAISE EXCEPTION '20270325a post: politicile / drepturile / celelalte trigger-e ale comenzii sau ale liniilor s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325a_achizitii_curs_valuta:' || txid_current() THEN
    RAISE EXCEPTION '20270325a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f325_stoc_oid', '', true);
  PERFORM set_config('gazpet.f325_alte', '', true);
  PERFORM set_config('gazpet.f325_cf', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
