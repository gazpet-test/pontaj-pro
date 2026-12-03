-- Version 20270133120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași clasă de migrare Izometrie ca 20270117a
--   (amprenta globală L15 v2 a acestei clase a depășit plafonul standard la proba cu ROLLBACK pe producție); coordonatorul măsoară pe clonă.
--   supabase/migrations/20270133a_izometrie_dosar_relega.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270130a / 20270130b / 20270131a (CTC) și 20270132a (normalizatorul v3.2) sunt ocupate pe branch-urile origin → 20270133a (liber pe toate, 03.12.2026).
-- ORDINEA: DUPĂ 20270117a (o cere exact: cele 5 funcții fn_izo_dosar_ cu corpurile lor, tabelele izo_dosar_). Față de 20270132a (v3.2) ordinea NU e impusă:
--   normalizatorul e acceptat în varianta v3.1 (20270125a, producția din 03.12.2026) SAU v3.2 (20270132a), cu atributele lui; 20270132a nu numește fn_izo_dosar_*.
-- 20270133a_izometrie_dosar_relega — CTC S1: RE-LEGAREA sudurilor din dosar la țevile din pachetele de lansare încărcate DUPĂ import
--   (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §7). Cazul: pe Lot 1 importurile din dosar ale tronsoanelor T5 / T6 / T9 au intrat înaintea pachetelor de lansare,
--   deci izo_dosar_suduri.legatura = 'nerezolvata' pe 405 / 419 / 439 de suduri. Pachetele există acum, dar reimportul aceleiași foi e refuzat corect
--   de garda sursei (sursa_deja_importata, 23505). Proprietarul a aprobat refacerea legăturii; garda sursei NU se ocolește.
-- Ce face:
--   * fn_izo_dosar_reconciliaza(proiect, tronson, tronson_nr, cheie, serie, km) — funcție NOUĂ, O SINGURĂ definiție a reconcilierii (L19): seria față de
--     executie_tevi (pachetele proiectului; același tronson are prioritate) și magazie_bucati (rădăcini active) → legătura (teava / bucata / nerezolvata /
--     ambigua / fara_serie), teava_id, bucata_id, cod_pachet, poz_km_m + avertismentele (cod_diferit_pachet, km_diferit_pachet, serie_ambigua_pachete,
--     serie_ambigua_stoc). Corpul = EXACT regula din fn_izo_dosar_plan (20270117a), mutată (interogările verbatim, toleranța km 1,00 m mutată cu ea).
--     INVOKER, owner postgres, FĂRĂ EXECUTE pentru clienți: o cheamă doar funcțiile DEFINER de mai jos (ca postgres).
--     DEPARTAJAREA seriei pe mai multe poziții (r5, cerința 03.12.2026: țevi tăiate, 73 de suduri 'ambigua' pe Lot 1): codul sudurii din pachet (cheie
--     normalizată) sau, altfel, lungimea (|Δ| ≤ 0,01 m) aleg O poziție; criterii în conflict sau poziții identice = tot 'ambigua'. Avertismente
--     departajat_sudura / departajat_lungime / departajare_conflict. Schimbă rezultatul DOAR pe rândurile care ieșeau 'ambigua'; pe rest planul de import
--     e neschimbat, octet cu octet (proba de paritate). Parametrul nou p_lung = lungimea din schemă (planul: din fișier; re-legarea: cea stocată la import).
--   * fn_izo_dosar_plan — CREATE OR REPLACE, aceeași semnătură / DEFINER / STABLE / ACL / proprietar: singura schimbare = blocul de reconciliere înlocuit cu
--     apelul funcției comune (avertismentele primesc rândul din fișier, în aceeași ordine). Rezultatul planului de import e NESCHIMBAT, octet cu octet,
--     inclusiv amprenta, pe orice payload fără serii 'ambigua' departajabile (proba de paritate: scripts/pglite/test_izometrie_dosar_relega_local.mjs,
--     aceleași payload-uri înainte / după migrare); pe rândurile 'ambigua' departajate se schimbă doar rândul, avertismentele lui și nerezolvate / amprenta.
--   * fn_izo_dosar_relega_plan(proiect, tronson) — previzualizarea re-legării (DEFINER, STABLE, nu scrie): pentru rândurile izo_dosar_suduri ACTIVE ale
--     tronsonului (sudura 'dosar' neanulată) recalculează legătura cu funcția comună, din seria stocată la import; întoarce numărătorile înainte / după
--     pe tip de legătură, tranzițiile, rândurile care se schimbă (din / în), avertismentele și AMPRENTA stării previzualizate.
--     Km-ul din schemă NU e stocat (decizia owner-ului 28.11.2026, 20270117a), deci re-legarea NU poate compara km-ul: comparația km rămâne a importului.
--   * fn_izo_dosar_relega(proiect, tronson, motiv, amprenta) — aplicarea (DEFINER): totul-sau-nimic; scrie DOAR coloanele reconcilierii din
--     izo_dosar_suduri (legatura, teava_id, bucata_id, cod_pachet, actualizat_la). NU atinge izo_suduri (identitatea, poansonul, data, server_ver),
--     nici izo_dosar_importuri / sursa importului, nici izo_dosar_istoric (care e al importurilor). Amprenta confirmată = CAS (L03): orice scriere pe
--     tronson sau în pachete care schimbă rezultatul între previzualizare și aplicare = PT412 (HTTP 412), nimic scris. Idempotentă: a doua rulare = 0 schimbări,
--     nimic scris (nici rând de urmă). Fără cheie per intenție (nu e cantitate / bani / mail, L04): o reîncercare după un răspuns pierdut primește PT412
--     (starea s-a schimbat, dacă prima a trecut) sau se aplică (dacă n-a trecut) — ecranul cere o previzualizare nouă (L05).
--   * izo_dosar_relegari — tabel NOU, minimal, append-only: urma fiecărei re-legări cu schimbări (cine = creat_de din auth.uid(), când, motivul, amprenta
--     confirmată, câte rânduri, numărătorile pe legătură înainte / după + tranzițiile, imaginile COMPLETE înainte / după ale rândurilor schimbate).
--     Fără tabel de istoric existent potrivit: izo_dosar_istoric cere import_id (NOT NULL, FK) și operatie ∈ (adaugata, modificata, disparuta) — o re-legare
--     nu e un import. RLS: citire ca izo_dosar_importuri (fn_izo_citire); nicio scriere pentru clienți; UPDATE / DELETE / TRUNCATE refuzate de trigger
--     (fn_izo_dosar_imuabil, refolosită neschimbată).
--   * Dreptul (O SINGURĂ definiție, aceeași cu importul): fn_sud_drept(proiect, 'scriere') = owner sau managerul proiectului (20270114a). Responsabilul CTC NU
--     îl are: 20270121a i-a dat dreptul DOAR pe buletinele NDT (fn_sud_drept_buletine) și a lăsat explicit importul din dosar (fn_izo_dosar_*) pe 'scriere'.
-- Identitate (L08): auth.uid() (NULL = 42501), niciun parametru de identitate; creat_de îl pune serverul.
-- Concurență / lock-uri (L01, L06), în fn_izo_dosar_relega, după verificarea ieftină a dreptului și ÎNAINTEA celorlalte verificări, rândurile întâi, apoi
--   tabelele, apoi lock-ul consultativ (protocolul 20261102a, ca importul de stoc): pg_advisory_xact_lock_shared('gazpet.livrare_migrare') →
--   executie_proiecte FOR SHARE → executie_tronsoane FOR SHARE → izo_dosar_suduri ale tronsonului ORDER BY id FOR UPDATE →
--   fn_izo_lock_proiect(proiect, true) (ACCESS SHARE pe executie_pachete_lansare / executie_tevi / executie_tronsoane / magazie_bucati, apoi lock-ul
--   consultativ EXCLUSIV (73010, proiect)) → planul recalculat + amprenta → scrieri.
--   * Cu importul din dosar: tronsonul FOR UPDATE al importului ⟂ FOR SHARE-ul re-legării → serializare pe rândul tronsonului (importul nu ia 73010).
--   * Cu SURSELE reconcilierii (Jakarinos r1 P1): scriitorii pachetelor / țevilor (gărzile fn_izo_flux_garda, trg_pachete_izo_mutare …), ai bucăților
--     beneficiar și ai registrului țin (73010, proiect) PARTAJAT → nicio scriere în surse între recalculare și COMMIT; amprenta prinde ce s-a comis înainte.
--   * Tronsonul e FOR SHARE (nu FOR UPDATE) tocmai pentru protocol: inserarea unui pachet ia lock-ul partajat și APOI KEY SHARE pe tronson (FK), intrările
--     E4b iau tronsonul FOR SHARE și apoi lock-ul partajat — ambele compatibile cu FOR SHARE; un FOR UPDATE ținut în așteptarea lock-ului exclusiv ar face ciclu.
--   * Scriitorul cu asocierea VECHE pachet → proiect (pachet mutat între timp; Jakarinos r2 P1): după lock-ul exclusiv, pachetele proiectului FOR UPDATE
--     NOWAIT + țevile lor FOR SHARE NOWAIT; un rând ținut de o scriere necomisă = refuz PT409 (HTTP 409; nimic scris, se reîncearcă), fără așteptare
--     deci fără ciclu.
--   * izo_suduri NU se blochează: re-legarea nu le scrie și nu depinde de ele decât prin rândurile dosar (blocate) și starea lor, pe care o schimbă doar
--     importul (exclus prin tronson); garda a1 rezervă scrierile sudurilor dosar importului. Scrierile de teren nu ating rezultatul.
-- Plafon: extins (antetul), ca 20270117a. Revenire: supabase/revenire/20270133a_izometrie_dosar_relega_ROLLBACK.sql (refuză dacă există re-legări în
--   izo_dosar_relegari; repune corpul 20270117a al planului VERBATIM). Probe: scripts/pglite/test_izometrie_dosar_relega_local.mjs
--   (+ supabase/tests/20270133a_izometrie_dosar_relega_dryrun.sql pentru clonă, + lista L15 supabase/tests/20270133a_izometrie_dosar_relega.l15.obiecte.tsv,
--   + proba cu două sesiuni reale supabase/tests/20270133a_izometrie_dosar_relega_concurenta.sh, pe un cluster dispensabil).
-- Conținut extern: niciunul nou (seria a fost citită din Excel la import și e DATĂ stocată; aici doar se compară cu pachetele).
DO $pre$
DECLARE v_plafon text; v_norm text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270133a_izometrie_dosar_relega:' || txid_current() THEN
    RAISE EXCEPTION '20270133a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270133a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270133a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270133a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270133a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270133a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- porțile Izometrie verzi ÎNAINTEA oricărei verificări care numește obiecte izo (docs/izometrie/PORTI_REGULA.md, PRE)
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270133a: dependente lipsa (portile Izometrie fn_izo_porti_lipsa)'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270133a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- reaplicare / coliziune de nume
  IF to_regclass('public.izo_dosar_relegari') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_izo_dosar_reconciliaza', 'fn_izo_dosar_relega_plan', 'fn_izo_dosar_relega'))
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_relegari%') THEN
    RAISE EXCEPTION '20270133a: obiectele re-legarii exista deja (reaplicare)';
  END IF;
  -- starea EXACTĂ lăsată de 20270117a: 3 tabele izo_dosar_, 5 funcții fn_izo_dosar_ (corp md5 fără CR, proprietar, DEFINER, cale, volatilitate) + fn_izo_sudura_sursa
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind IN ('r', 'v', 'm', 'p', 'f')) <> 3
     OR to_regclass('public.izo_dosar_importuri') IS NULL OR to_regclass('public.izo_dosar_suduri') IS NULL OR to_regclass('public.izo_dosar_istoric') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_dosar\_%') <> 5 THEN
    RAISE EXCEPTION '20270133a: starea 20270117a lipseste sau difera (3 tabele izo_dosar_, 5 functii fn_izo_dosar_)';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_izo_dosar_plan(bigint, bigint, jsonb)', '07613c64f044029314feaf9a54919dac', 'postgres', true, 's', true, true),
          ('public.fn_izo_dosar_blocheaza(bigint, bigint)', '41acf1c1455a9ae1d4cbccf5f004e59c', 'postgres', true, 'v', false, true),
          ('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)', 'd13665e554485daa7393c4ca3ac609bf', 'izo_montaj_writer', true, 'v', true, true),
          ('public.fn_izo_dosar_garda()', '33e8b00fd280b28cea37ebdf92620b31', 'postgres', false, 'v', false, false),
          ('public.fn_izo_dosar_imuabil()', 'bcd93862f4aeae17151af9fe3f77d0a9', 'postgres', false, 'v', false, false),
          ('public.fn_izo_sudura_sursa(text)', '8a3d0ed93e4c25bfcf7711ebb26bd5ac', 'postgres', false, 'i', true, true)) a(semnatura, amprenta, proprietar, definer, volatil, cu_auth, cu_writer)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM a.proprietar OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.provolatile IS DISTINCT FROM a.volatil OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
           OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee = 0)
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
           OR has_function_privilege('izo_montaj_writer', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_writer) THEN
    RAISE EXCEPTION '20270133a: functiile 20270117a (fn_izo_dosar_plan / _blocheaza / _aplica / _garda / _imuabil, fn_izo_sudura_sursa) nu sunt cele revizuite';
  END IF;
  -- izo_dosar_suduri: coloanele citite / scrise, cu tipurile și CHECK-ul coerenței legăturii (20270117a), proprietar postgres, RLS activ nefortat
  IF EXISTS (SELECT 1 FROM (VALUES
          ('izo_dosar_suduri', 'id', 'bigint', 'NO'), ('izo_dosar_suduri', 'sudura_id', 'bigint', 'NO'), ('izo_dosar_suduri', 'import_id', 'bigint', 'NO'),
          ('izo_dosar_suduri', 'rand', 'integer', 'NO'), ('izo_dosar_suduri', 'serie_teava', 'text', 'YES'), ('izo_dosar_suduri', 'legatura', 'text', 'NO'),
          ('izo_dosar_suduri', 'teava_id', 'bigint', 'YES'), ('izo_dosar_suduri', 'bucata_id', 'bigint', 'YES'), ('izo_dosar_suduri', 'cod_pachet', 'text', 'YES'),
          ('izo_dosar_suduri', 'actualizat_la', 'timestamp with time zone', 'NO'),
          ('izo_suduri', 'id', 'bigint', 'NO'), ('izo_suduri', 'proiect_id', 'bigint', 'NO'), ('izo_suduri', 'tronson_id', 'bigint', 'NO'),
          ('izo_suduri', 'nr', 'integer', 'NO'), ('izo_suduri', 'sufix', 'text', 'NO'), ('izo_suduri', 'stare', 'text', 'NO'), ('izo_suduri', 'sursa', 'text', 'YES'),
          ('izo_suduri', 'server_ver', 'bigint', 'NO'),
          ('executie_tevi', 'id', 'bigint', 'NO'), ('executie_tevi', 'pachet_id', 'bigint', 'NO'), ('executie_tevi', 'serie_unica', 'text', 'YES'),
          ('executie_tevi', 'sudura_cod', 'text', 'YES'), ('executie_tevi', 'poz_km_m', 'integer', 'YES'),
          -- departajarea (r5): lungimea și poziția țevii, codul pachetului (în avertisment), lungimea stocată la import (re-legarea)
          ('executie_tevi', 'lungime_m', 'numeric', 'YES'), ('executie_tevi', 'poz_in_pachet', 'integer', NULL),
          ('executie_pachete_lansare', 'cod_document_full', 'text', NULL), ('izo_dosar_suduri', 'lungime_m', 'numeric', 'YES'),
          ('executie_pachete_lansare', 'id', 'bigint', 'NO'), ('executie_pachete_lansare', 'proiect_id', 'bigint', 'NO'), ('executie_pachete_lansare', 'tronson_id', 'bigint', 'NO'),
          ('executie_tronsoane', 'id', 'bigint', 'NO'), ('executie_tronsoane', 'proiect_id', 'bigint', 'NO'), ('executie_tronsoane', 'cod', 'text', 'NO'),
          ('executie_proiecte', 'id', 'bigint', 'NO'),
          ('magazie_bucati', 'id', 'bigint', NULL), ('magazie_bucati', 'proiect_id', 'bigint', NULL), ('magazie_bucati', 'serie_canon', 'text', NULL),
          ('magazie_bucati', 'tip_cod', 'text', NULL), ('magazie_bucati', 'stare', 'text', NULL), ('magazie_bucati', 'parinte_id', 'bigint', NULL)) c(t, col, tip, nul)
        WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t
                            AND i.column_name = c.col AND i.data_type = c.tip AND (c.nul IS NULL OR i.is_nullable = c.nul)))
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.izo_dosar_suduri'::regclass AND k.conname = 'izo_dosar_suduri_coerenta_ck' AND k.contype = 'c' AND k.convalidated)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.izo_dosar_suduri'::regclass AND k.conname = 'izo_dosar_suduri_sudura_uq' AND k.contype = 'u') THEN
    RAISE EXCEPTION '20270133a: coloanele / constrangerile citite sau scrise nu sunt cele asteptate (izo_dosar_suduri, izo_suduri, executie_*, magazie_bucati)';
  END IF;
  -- tabelele citite / scrise ca proprietar de funcțiile DEFINER (owner postgres): RLS nefortat, proprietar postgres (altfel planul ar vedea 0 rânduri)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
               AND c.relname IN ('izo_suduri', 'izo_dosar_suduri', 'executie_tevi', 'executie_pachete_lansare', 'executie_tronsoane', 'executie_proiecte', 'magazie_bucati')
               AND (c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'postgres')) THEN
    RAISE EXCEPTION '20270133a: tabelele citite au FORCE ROW LEVEL SECURITY sau alt proprietar decat postgres';
  END IF;
  -- dreptul, citirea, identitatea, numărul tronsonului: corpurile revizuite (20270114a / 20261102a), cu atributele lor; fără EXECUTE pentru anon
  IF to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.fn_izo_citire(bigint)') IS NULL
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', true, 'sql'),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', false, 'sql')) a(semnatura, amprenta, definer, limbaj)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM a.definer
           OR l.lanname IS DISTINCT FROM a.limbaj OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR has_function_privilege('anon', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270133a: fn_sud_drept / fn_sud_tronson_nr (20270114a) lipsesc sau nu sunt cele revizuite';
  END IF;
  -- lanțul TRANZITIV al dreptului (L15): fn_sud_drept → fn_executie_proiect_permis → callee-urile 20261209a și fn_executie_pachete_acces (20261029a);
  -- aceleași constante ca 20270114a / 20270117a (aplicate pe producție)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', false, false, 'boolean'),
          ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', true, false, 'bigint[]'),
          ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', false, false, 'bigint[]'),
          ('public.fn_executie_pachete_acces(boolean)', 'c7ea33f39d888cb40d065ff4d02dd7b1', true, true, 'boolean')) a(semnatura, amprenta, definer, cu_auth, tip)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prolang IS DISTINCT FROM (SELECT l.oid FROM pg_language l WHERE l.lanname = 'sql')
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR p.provolatile IS DISTINCT FROM 's' OR p.prorettype IS DISTINCT FROM to_regtype(a.tip)::oid
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth) THEN
    RAISE EXCEPTION '20270133a: lantul de drept (fn_executie_proiect_permis + callee 20261209a, fn_executie_pachete_acces 20261029a) lipseste sau nu e cel revizuit';
  END IF;
  -- protocolul lock-ului pe proiect (20261102a, singura definiție): fn_izo_lock_proiect (chemată de re-legare), fn_izo_blocheaza_tabele (callee-ul ei) și
  -- fn_izo_lock_partajat (partea scriitorilor surselor: aceeași cheie 73010) — corpurile revizuite, proprietar postgres, DEFINER, cale
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_izo_lock_proiect(bigint, boolean)', 'bf540238a139f50a1e6774b1fcc8a43a', false),
          ('public.fn_izo_blocheaza_tabele()', '9d2fcf1af2af8666a2fac892ebfef203', true),
          ('public.fn_izo_lock_partajat(bigint[])', 'fdfe30011238e3c9b31c8c1fac3b4f7e', false)) a(semnatura, amprenta, definer)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR has_function_privilege('anon', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270133a: protocolul lock-ului pe proiect (fn_izo_lock_proiect / fn_izo_blocheaza_tabele / fn_izo_lock_partajat, 20261102a) lipseste sau nu e cel revizuit';
  END IF;
  -- normalizatorul (callee al reconcilierii, pentru cod_diferit_pachet): v3.1 (20270125a, producția azi) sau v3.2 (20270132a), cu atributele lor; altfel refuz
  SELECT CASE md5(replace(p.prosrc, chr(13), '')) WHEN 'ee4d7801465449621adc859a79071fd5' THEN 'v3.1 (20270125a)'
                                                     WHEN '528957e2e34eab5aa80dc5fe3a716a74' THEN 'v3.2 (20270132a)' END
    INTO v_norm
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')
     AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql'
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND NOT has_function_privilege('anon', p.oid, 'EXECUTE');
  IF v_norm IS NULL THEN
    RAISE EXCEPTION '20270133a: fn_sud_cod_normalizeaza nu e niciunul dintre corpurile revizuite (v3.1 20270125a / v3.2 20270132a) sau are alte atribute';
  END IF;
  RAISE NOTICE '20270133a: normalizatorul fn_sud_cod_normalizeaza = %', v_norm;
  RAISE NOTICE '20270133a: izo_dosar_suduri are % randuri active (dosar, neanulate); dintre ele % nerezolvate',
    (SELECT count(*) FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.stare <> 'anulata'),
    (SELECT count(*) FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.stare <> 'anulata' AND d.legatura = 'nerezolvata');
END $pre$;

-- ─────────── O SINGURĂ definiție a reconcilierii (L19): serie → țeavă din pachete / bucată din stoc ───────────
-- Corpul = regula din fn_izo_dosar_plan (20270117a), mutată: interogările verbatim, toleranța km cu ea. INVOKER, owner postgres, fără EXECUTE pentru clienți
-- (o cheamă fn_izo_dosar_plan și fn_izo_dosar_relega_plan, DEFINER postgres). p_km NULL = fără comparație km (re-legarea: km-ul din schemă nu e stocat).
-- Avertismentele NU au rândul din fișier: îl adaugă apelantul. Întoarce {legatura, teava_id, bucata_id, cod_pachet, poz_km_m, avertismente: [{cod, detaliu}]}.
-- DEPARTAJAREA (r5, cerința 03.12.2026; date reale Lot 1: 73 de suduri 'ambigua' = țevi tăiate, aceeași serie pe mai multe poziții): când seria e pe MAI
-- MULTE poziții candidate (exact cele numărate de regula de mai sus: același tronson are prioritate), în locul lui 'ambigua' direct:
--   (1) exact O poziție are sudura_cod cu aceeași cheie normalizată (fn_sud_cod_normalizeaza(cod, tronson)->>'cheie' = p_cheie) → acea poziție;
--   (2) altfel, exact O poziție are |lungime_m − p_lung| ≤ c_lung_toleranta_m (0,01 m) → acea poziție; fără lungime în schemă (p_lung NULL) sau pe poziție =
--       criteriul nu se aplică pe ea; cu codul pe mai multe poziții, poziția aleasă de lungime trebuie să fie una DINTRE ele;
--   (3) criteriile arată poziții DIFERITE → 'ambigua' (conflict, avertisment departajare_conflict); (4) altfel 'ambigua' (ex. două poziții identice,
--       aceeași lungime, fără cod: nu se alege la întâmplare).
--   Poziția aleasă se tratează EXACT ca o serie unică (bucata din stoc, cod_diferit_pachet, km_diferit_pachet) + avertismentul departajat_sudura /
--   departajat_lungime (seria, numărul pozițiilor, pachetul + poziția aleasă), ca omul să vadă că nu e potrivire directă. Rezultatul se schimbă DOAR
--   pe rândurile care înainte ieșeau 'ambigua' (proba: scripts/pglite/test_izometrie_dosar_relega_local.mjs, paritatea pe restul).
CREATE FUNCTION public.fn_izo_dosar_reconciliaza(p_proiect bigint, p_tronson bigint, p_tnr integer, p_cheie text, p_serie text, p_km numeric, p_lung numeric) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
DECLARE
  -- toleranța km schemă ↔ pachet (metri): poz_km_m e întreg, documentele au centimetri; 1,00 m = ok, 1,01 m = avertisment
  c_km_toleranta_m CONSTANT numeric := 1.00;
  v_serie text := nullif(btrim(coalesce(p_serie, '')), '');
  v_canon text; v_teava bigint; v_tn integer; v_tcod_pachet text; v_poz_km integer; v_bucata bigint; v_bn integer; v_leg text; v_cod_pachet text;
  v_avert jsonb := '[]';
  -- departajarea: toleranța lungime schemă ↔ poziție (metri): 0,010 m = aceeași bucată, 0,011 m = alta
  c_lung_toleranta_m CONSTANT numeric := 0.01;
  v_n_cod integer; v_t_cod bigint; v_n_lung integer; v_t_lung bigint; v_n_cod_lung integer; v_ales bigint; v_crit text; v_conflict text;
  v_lung_poz numeric; v_doc text; v_poz integer;
BEGIN
  IF v_serie IS NULL THEN
    RETURN jsonb_build_object('legatura', 'fara_serie', 'teava_id', NULL, 'bucata_id', NULL, 'cod_pachet', NULL, 'poz_km_m', NULL, 'avertismente', '[]'::jsonb);
  END IF;
  v_canon := upper(regexp_replace(v_serie, '[[:space:]._/-]', '', 'g'));
  SELECT count(*), min(t.id), min(t.sudura_cod), min(t.poz_km_m) INTO v_tn, v_teava, v_tcod_pachet, v_poz_km
    FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id
   WHERE k.proiect_id = p_proiect AND t.serie_unica IS NOT NULL AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon
     AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2 JOIN public.executie_pachete_lansare k2 ON k2.id = t2.pachet_id
                                                    WHERE k2.proiect_id = p_proiect AND k2.tronson_id = p_tronson AND t2.serie_unica IS NOT NULL
                                                      AND upper(regexp_replace(t2.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon));
  SELECT count(*), min(b.id) INTO v_bn, v_bucata FROM public.magazie_bucati b
   WHERE b.proiect_id = p_proiect AND b.serie_canon = v_canon AND b.tip_cod IN ('teava', 'curba') AND b.parinte_id IS NULL AND b.stare <> 'anulata';
  -- departajarea (antetul funcției): candidații = EXACT pozițiile numărate mai sus (aceeași condiție, inclusiv prioritatea tronsonului)
  IF v_tn > 1 THEN
    SELECT count(*) FILTER (WHERE c.cod), min(c.id) FILTER (WHERE c.cod), count(*) FILTER (WHERE c.lung), min(c.id) FILTER (WHERE c.lung),
           count(*) FILTER (WHERE c.cod AND c.lung)
      INTO v_n_cod, v_t_cod, v_n_lung, v_t_lung, v_n_cod_lung
      FROM (SELECT t.id,
                   CASE WHEN t.sudura_cod IS NULL THEN false ELSE coalesce((public.fn_sud_cod_normalizeaza(t.sudura_cod, p_tnr)->>'cheie') = p_cheie, false) END AS cod,
                   CASE WHEN p_lung IS NULL OR t.lungime_m IS NULL THEN false ELSE abs(t.lungime_m - p_lung) <= c_lung_toleranta_m END AS lung
              FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id
             WHERE k.proiect_id = p_proiect AND t.serie_unica IS NOT NULL AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon
               AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2 JOIN public.executie_pachete_lansare k2 ON k2.id = t2.pachet_id
                                                              WHERE k2.proiect_id = p_proiect AND k2.tronson_id = p_tronson AND t2.serie_unica IS NOT NULL
                                                                AND upper(regexp_replace(t2.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon))) c;
    IF v_n_cod = 1 AND v_n_lung = 1 AND v_t_lung <> v_t_cod THEN v_crit := 'conflict';           -- (3) codul și lungimea arată poziții diferite
    ELSIF v_n_cod = 1 THEN v_ales := v_t_cod; v_crit := 'sudura';                                -- (1)
    ELSIF v_n_lung = 1 AND v_n_cod = 0 THEN v_ales := v_t_lung; v_crit := 'lungime';             -- (2)
    ELSIF v_n_lung = 1 AND v_n_cod_lung = 1 THEN v_ales := v_t_lung; v_crit := 'lungime';        -- (2) codul pe mai multe poziții, lungimea alege una dintre ele
    ELSIF v_n_lung = 1 THEN v_crit := 'conflict';                                                -- (3) codul pe mai multe poziții, lungimea pe alta
    END IF;                                                                                       -- (4) altfel: 'ambigua'
    IF v_crit = 'conflict' THEN
      v_conflict := format('%s: seria %s pe %s pozitii; codul sudurii din pachet arata %s pozitie(i) (teava %s), lungimea %s m alta (teava %s); nu se alege',
                           p_cheie, v_serie, v_tn, v_n_cod, v_t_cod, p_lung, v_t_lung);
    END IF;
    IF v_ales IS NOT NULL THEN
      SELECT t.sudura_cod, t.poz_km_m, t.lungime_m, coalesce(k.cod_document_full, 'pachetul ' || k.id), t.poz_in_pachet
        INTO v_tcod_pachet, v_poz_km, v_lung_poz, v_doc, v_poz
        FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id WHERE t.id = v_ales;
      v_teava := v_ales;
      v_avert := v_avert || jsonb_build_object('cod', 'departajat_' || v_crit, 'detaliu',
        format('%s: seria %s pe %s pozitii; aleasa %s pozitia %s (teava %s) dupa ', p_cheie, v_serie, v_tn, v_doc, v_poz, v_ales)
        || CASE v_crit WHEN 'sudura' THEN format('codul sudurii din pachet %s', v_tcod_pachet)
                       ELSE format('lungime: schema %s m / pozitia %s m (toleranta %s m)', p_lung, v_lung_poz, c_lung_toleranta_m) END);
    END IF;
  END IF;
  IF v_tn = 1 OR v_ales IS NOT NULL THEN
    v_leg := 'teava';
    IF v_bn <> 1 THEN v_bucata := NULL; END IF;
    v_cod_pachet := v_tcod_pachet;
    -- validarea 7: codul sudurii din pachetul de lansare ≠ indicativul din schemă = raport (schema la zi câștigă, D12)
    IF v_tcod_pachet IS NOT NULL AND coalesce(public.fn_sud_cod_normalizeaza(v_tcod_pachet, p_tnr)->>'cheie', '') IS DISTINCT FROM p_cheie THEN
      v_avert := v_avert || jsonb_build_object('cod', 'cod_diferit_pachet', 'detaliu', p_cheie || ' / pachet: ' || v_tcod_pachet);
    END IF;
    -- un singur km pe sudură (poz_km_m al țevii): km-ul din schemă se compară cu toleranța c_km_toleranta_m, nu se stochează; fără poz_km_m = fără comparație
    IF p_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(p_km - v_poz_km) > c_km_toleranta_m THEN
      v_avert := v_avert || jsonb_build_object('cod', 'km_diferit_pachet',
        'detaliu', format('%s: km schema %s m / pachet %s m (toleranta %s m)', p_cheie, p_km, v_poz_km, c_km_toleranta_m));
    END IF;
  ELSIF v_tn > 1 THEN
    v_leg := 'ambigua'; v_teava := NULL; v_bucata := NULL; v_poz_km := NULL;
    v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_pachete', 'detaliu', v_serie);
    IF v_conflict IS NOT NULL THEN v_avert := v_avert || jsonb_build_object('cod', 'departajare_conflict', 'detaliu', v_conflict); END IF;
  ELSIF v_bn = 1 THEN
    v_leg := 'bucata'; v_teava := NULL;
  ELSE
    v_leg := 'nerezolvata'; v_teava := NULL; v_bucata := NULL;
    IF v_bn > 1 THEN v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_stoc', 'detaliu', v_serie); END IF;
  END IF;
  RETURN jsonb_build_object('legatura', v_leg, 'teava_id', v_teava, 'bucata_id', v_bucata, 'cod_pachet', v_cod_pachet, 'poz_km_m', v_poz_km, 'avertismente', v_avert);
END $f$;

-- ─────────── previzualizarea importului: corpul 20270117a cu reconcilierea delegată funcției comune (rezultat neschimbat, octet cu octet) ───────────
CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(p_proiect bigint, p_tronson bigint, p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  -- (toleranța km schemă ↔ pachet, c_km_toleranta_m = 1,00 m, stă de la 20270133a în fn_izo_dosar_reconciliaza, cu reconcilierea)
  v_tnr integer; v_tcod text; v_ttext integer; v_bloc jsonb := '[]'; v_avert jsonb := '[]'; v_rand jsonb := '[]';
  r jsonb; v_i integer := 0; v_n jsonb; v_cheie text; v_nr integer; v_suf text; v_ref boolean; v_rem integer; v_rac integer := 0;
  v_serie text; v_teava bigint; v_poz_km integer; v_bucata bigint; v_leg text; v_rec jsonb;
  v_km numeric; v_lung numeric; v_data date; v_poanson text; v_sarja text; v_cod_pachet text;
  v_existent record; v_op text; v_schimbari text[]; v_dup text;
  v_chei text[] := '{}'; v_disp jsonb := '[]'; v_ad integer := 0; v_mod integer := 0; v_nes integer := 0; v_ner integer := 0;
  v_rez jsonb; v_stare jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT t.cod INTO v_tcod FROM public.executie_tronsoane t WHERE t.id = p_tronson AND t.proiect_id = p_proiect;
  IF v_tcod IS NULL THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'izo_dosar: doar managerul de proiect importa suduri din dosar' USING ERRCODE = '42501'; END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 4000000
     OR jsonb_typeof(p_payload->'format') IS DISTINCT FROM 'string' OR p_payload->>'format' NOT IN ('centralizator_intern', 'centralizator_dwg')
     OR jsonb_typeof(p_payload->'fisier') IS DISTINCT FROM 'string' OR btrim(p_payload->>'fisier') = '' OR length(p_payload->>'fisier') > 300
     OR jsonb_typeof(p_payload->'foaie') IS DISTINCT FROM 'string' OR btrim(p_payload->>'foaie') = '' OR length(p_payload->>'foaie') > 200
     OR jsonb_typeof(p_payload->'fisier_sha256') IS DISTINCT FROM 'string' OR (p_payload->>'fisier_sha256') !~ '^[0-9a-f]{64}$'
     OR coalesce(jsonb_typeof(p_payload->'tronson_text'), 'null') NOT IN ('string', 'null') OR length(p_payload->>'tronson_text') > 40
     OR jsonb_typeof(p_payload->'randuri') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'randuri') NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'izo_dosar: payload invalid (format, fisier, foaie, fisier_sha256 hex, tronson_text, randuri 1..5000)' USING ERRCODE = '22023';
  END IF;
  v_tnr := public.fn_sud_tronson_nr(v_tcod);
  IF v_tnr IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fara_numar', 'detaliu', 'codul tronsonului din ERP nu are numar: ' || v_tcod);
  END IF;
  -- validarea 1 (spec §5): tronsonul scris în fișier = tronsonul ales (prinde foaia copiată de la alt tronson)
  v_ttext := public.fn_sud_tronson_nr(p_payload->>'tronson_text');
  IF v_ttext IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_lipsa', 'detaliu', 'fisierul nu spune carui tronson ii apartine');
  ELSIF v_tnr IS NOT NULL AND v_ttext <> v_tnr THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_diferit', 'detaliu', format('fisierul este al tronsonului %s, ales %s', v_ttext, v_tnr));
  END IF;
  FOR r IN SELECT x FROM jsonb_array_elements(p_payload->'randuri') x LOOP
    v_i := v_i + 1;
    -- rand: întreg 1..1000000 (același interval ca CHECK-ul izo_dosar_suduri_rand_ck; refuz aici, nu la scriere)
    IF jsonb_typeof(r) <> 'object' OR jsonb_typeof(r->'rand') IS DISTINCT FROM 'number' OR (r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'
       OR jsonb_typeof(r->'indicativ') IS DISTINCT FROM 'string' OR btrim(r->>'indicativ') = '' OR length(r->>'indicativ') > 80
       OR coalesce(jsonb_typeof(r->'serie'), 'null') NOT IN ('string', 'null') OR length(r->>'serie') > 60
       OR coalesce(jsonb_typeof(r->'sarja'), 'null') NOT IN ('string', 'null') OR length(r->>'sarja') > 60
       OR coalesce(jsonb_typeof(r->'lungime_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'poanson'), 'null') NOT IN ('string', 'null') OR length(r->>'poanson') > 200
       OR coalesce(jsonb_typeof(r->'km_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'data_sudura'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_sudura') = 'string' AND (r->>'data_sudura') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
      RAISE EXCEPTION 'izo_dosar: randul % are campuri de alt tip sau prea lungi (rand intreg 1..1000000, indicativ text <= 80, serie / sarja <= 60, lungime_m / km_m numere, poanson <= 200, data AAAA-LL-ZZ)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_km := (r->>'km_m')::numeric; v_lung := (r->>'lungime_m')::numeric;
    IF v_km IS NOT NULL AND (v_km < 0 OR v_km > 10000000 OR v_km <> round(v_km, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: km_m nereprezentabil (0..10000000, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    IF v_lung IS NOT NULL AND (v_lung < 0 OR v_lung > 100 OR v_lung <> round(v_lung, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: lungime_m nereprezentabila (0..100 m, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    v_data := (r->>'data_sudura')::date;
    -- „azi” în fusul șantierului (Europe/Bucharest), nu al serverului (UTC): o sudură datată azi după ora 02:00 nu e „în viitor”
    IF v_data IS NOT NULL AND (v_data > (now() AT TIME ZONE 'Europe/Bucharest')::date + 1 OR v_data < date '2000-01-01') THEN
      RAISE EXCEPTION 'izo_dosar: randul %: data sudurii in afara perioadei', v_i USING ERRCODE = '22023';
    END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'indicativ', v_tnr);
    IF v_n->>'stare' <> 'ok' THEN
      IF v_n->>'motiv' = 'alt_tronson' THEN
        -- racordul dintre tronsoane aparține tronsonului următor (spec §5.7): se raportează și se sare; mai mult de 2 = foaia altui tronson
        v_rac := v_rac + 1;
        v_avert := v_avert || jsonb_build_object('cod', 'racord_alt_tronson', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ');
        CONTINUE;
      END IF;
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_necitit', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ' || ' (' || coalesce(v_n->>'motiv', '?') || ')');
      CONTINUE;
    END IF;
    v_nr := (v_n->>'nr')::integer; v_suf := coalesce(v_n->>'sufix', ''); v_ref := coalesce((v_n->>'refacuta')::boolean, false); v_cheie := v_n->>'cheie';
    -- remedierea numerotată (spec v1.3 D1): numărul vine DOAR din normalizator (cheia 'remediere', din 20270120a). Cu normalizatorul vechi (fără cheie)
    -- un sufix terminat în „R<cifră>” ar fi o identitate fantomă („T9S438R2” ≠ T9S438) → blocant vizibil, nu sudură nouă (ca S2 în #1237)
    IF NOT (v_n ? 'remediere') AND v_suf ~ 'R[0-9]$' THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'remediere_numerotata', 'rand', (r->>'rand')::integer,
        'detaliu', r->>'indicativ' || ': remediere numerotata (R2, R3...); serverul nu cunoaste inca regula „a n-a remediere a aceleiasi suduri” si ar inregistra codul ca alta sudura; se importa dupa migrarea normalizatorului (20270120a)');
      CONTINUE;
    END IF;
    v_rem := CASE WHEN v_n ? 'remediere' THEN (v_n->>'remediere')::integer ELSE CASE WHEN v_ref THEN 1 ELSE 0 END END;
    IF v_cheie = ANY (v_chei) THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_dublat', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    v_chei := v_chei || v_cheie;
    -- identitatea e deja ocupată de o sudură de TEREN activă = conflict (dosarul nu suprascrie terenul)
    IF EXISTS (SELECT 1 FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf
                 AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'teren') THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'exista_din_teren', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    -- reconcilierea cu executie_tevi (serie în pachetele proiectului; același tronson are prioritate) și cu magazie_bucati (rădăcini active):
    -- O SINGURĂ definiție, fn_izo_dosar_reconciliaza (20270133a, L19), chemată identic și de re-legare (fn_izo_dosar_relega_plan); avertismentele ei
    -- (cod_diferit_pachet, km_diferit_pachet, serie_ambigua_pachete, serie_ambigua_stoc) primesc aici rândul din fișier, în aceeași ordine
    v_serie := nullif(btrim(coalesce(r->>'serie', '')), ''); v_sarja := nullif(btrim(coalesce(r->>'sarja', '')), '');
    v_poanson := nullif(btrim(coalesce(r->>'poanson', '')), '');
    v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, v_serie, v_km, v_lung);
    v_leg := v_rec->>'legatura'; v_teava := (v_rec->>'teava_id')::bigint; v_bucata := (v_rec->>'bucata_id')::bigint;
    v_cod_pachet := v_rec->>'cod_pachet'; v_poz_km := (v_rec->>'poz_km_m')::integer;
    SELECT v_avert || coalesce(jsonb_agg(a.x || jsonb_build_object('rand', (r->>'rand')::integer) ORDER BY a.i), '[]'::jsonb) INTO v_avert
      FROM jsonb_array_elements(v_rec->'avertismente') WITH ORDINALITY a(x, i);
    IF v_leg IN ('nerezolvata', 'ambigua', 'fara_serie') THEN v_ner := v_ner + 1; END IF;
    -- diff față de sudura dosar existentă (același tronson, aceeași identitate)
    SELECT s.id, s.poanson, s.data_sudura, d.serie_teava, d.sarja, d.lungime_m, d.refacuta, d.remediere, d.legatura, d.teava_id, d.bucata_id, d.cod_pachet
      INTO v_existent
      FROM public.izo_suduri s LEFT JOIN public.izo_dosar_suduri d ON d.sudura_id = s.id
     WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf AND s.stare <> 'anulata'
       AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar';
    IF v_existent.id IS NULL THEN
      v_op := 'adaugata'; v_ad := v_ad + 1; v_schimbari := '{}';
    ELSE
      v_schimbari := ARRAY(SELECT c FROM unnest(ARRAY[
        CASE WHEN v_existent.poanson IS DISTINCT FROM v_poanson THEN 'poanson' END,
        -- (km-ul din schemă nu e stocat, deci nu intră în diff: diferența față de pachet e avertisment la fiecare previzualizare)
        CASE WHEN v_existent.data_sudura IS DISTINCT FROM v_data THEN 'data_sudura' END,
        CASE WHEN v_existent.serie_teava IS DISTINCT FROM v_serie THEN 'serie' END,
        CASE WHEN v_existent.sarja IS DISTINCT FROM v_sarja THEN 'sarja' END,
        CASE WHEN v_existent.lungime_m IS DISTINCT FROM v_lung THEN 'lungime_m' END,
        CASE WHEN v_existent.refacuta IS DISTINCT FROM v_ref THEN 'refacuta' END,
        -- numărul remedierii (R → R2 pe aceeași sudură = execuție nouă, cu numărul schimbat; refacuta rămâne true)
        CASE WHEN v_existent.remediere IS DISTINCT FROM v_rem THEN 'remediere' END,
        CASE WHEN v_existent.legatura IS DISTINCT FROM v_leg OR v_existent.teava_id IS DISTINCT FROM v_teava OR v_existent.bucata_id IS DISTINCT FROM v_bucata THEN 'legatura' END,
        -- reconcilierea persistată = cea afișată: și codul sudurii din pachet (executie_tevi.sudura_cod corectat între importuri) intră în diff (Jakarinos r2)
        CASE WHEN v_existent.cod_pachet IS DISTINCT FROM v_cod_pachet THEN 'cod_pachet' END]) c WHERE c IS NOT NULL);
      IF cardinality(v_schimbari) = 0 THEN v_op := 'neschimbata'; v_nes := v_nes + 1; ELSE v_op := 'modificata'; v_mod := v_mod + 1; END IF;
    END IF;
    v_rand := v_rand || jsonb_build_object('rand', (r->>'rand')::integer, 'indicativ', r->>'indicativ', 'cheie', v_cheie, 'nr', v_nr, 'sufix', v_suf,
      'refacuta', v_ref, 'remediere', v_rem, 'serie', v_serie, 'sarja', v_sarja, 'lungime_m', v_lung, 'poanson', v_poanson, 'km_m', v_km, 'poz_km_m', v_poz_km, 'data_sudura', v_data,
      'legatura', v_leg, 'teava_id', v_teava, 'bucata_id', v_bucata, 'cod_pachet', v_cod_pachet, 'operatie', v_op, 'sudura_id', v_existent.id,
      'schimbari', to_jsonb(v_schimbari));
  END LOOP;
  IF v_rac > 2 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'foaie_alt_tronson', 'detaliu', format('%s indicative ale altui tronson (cel mult 2 racorduri)', v_rac));
  END IF;
  IF jsonb_array_length(v_rand) = 0 AND jsonb_array_length(v_bloc) = 0 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'fara_randuri', 'detaliu', 'niciun indicativ al tronsonului');
  END IF;
  -- dispărute: sudurile dosar active ale tronsonului care nu mai sunt în sursa nouă
  SELECT coalesce(jsonb_agg(jsonb_build_object('sudura_id', s.id, 'cheie', 'T' || v_tnr || 'S' || s.nr || s.sufix, 'nr', s.nr, 'sufix', s.sufix) ORDER BY s.nr, s.sufix), '[]')
    INTO v_disp
    FROM public.izo_suduri s
   WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'
     AND NOT (('T' || v_tnr || 'S' || s.nr || s.sufix) = ANY (v_chei));
  v_rez := jsonb_build_object(
    'aplicabil', jsonb_array_length(v_bloc) = 0, 'tronson_nr', v_tnr, 'blocante', v_bloc, 'avertismente', v_avert,
    'numar', jsonb_build_object('total', jsonb_array_length(v_rand), 'adaugate', v_ad, 'modificate', v_mod, 'neschimbate', v_nes,
                                'disparute', jsonb_array_length(v_disp), 'nerezolvate', v_ner, 'racorduri', v_rac, 'blocante', jsonb_array_length(v_bloc)),
    'randuri', v_rand, 'disparute', v_disp);
  -- amprenta stării previzualizate: planul + (id, server_ver) ale TUTUROR sudurilor tronsonului (teren și dosar, anulate inclusiv; orice scriere
  -- E4b / import schimbă server_ver). fn_izo_dosar_aplica o recalculează sub lock și o compară cu cea confirmată de utilizator (40001 la diferență).
  SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.server_ver) ORDER BY s.id), '[]'::jsonb) INTO v_stare
    FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson;
  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to(v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));
END $f$;

-- ─────────── urma re-legărilor (append-only) ───────────
CREATE TABLE public.izo_dosar_relegari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  tronson_id bigint NOT NULL REFERENCES public.executie_tronsoane(id),
  motiv text NOT NULL CONSTRAINT izo_dosar_relegari_motiv_ck CHECK (length(btrim(motiv)) BETWEEN 3 AND 500),
  -- amprenta stării previzualizate și confirmate (fn_izo_dosar_relega_plan → 'amprenta')
  amprenta_plan text NOT NULL CONSTRAINT izo_dosar_relegari_amprenta_ck CHECK (amprenta_plan ~ '^[0-9a-f]{64}$'),
  n_schimbate integer NOT NULL CONSTRAINT izo_dosar_relegari_n_ck CHECK (n_schimbate >= 1),
  -- {total, schimbate, neschimbate, inainte: {legatura: n}, dupa: {legatura: n}, tranzitii: {"din>in": n}}
  numar jsonb NOT NULL CONSTRAINT izo_dosar_relegari_numar_ck CHECK (jsonb_typeof(numar) = 'object'),
  -- [{dosar_id, sudura_id, inainte: rândul izo_dosar_suduri, dupa: rândul izo_dosar_suduri}], exact n_schimbate elemente
  schimbari jsonb NOT NULL CONSTRAINT izo_dosar_relegari_schimbari_ck CHECK (jsonb_typeof(schimbari) = 'array' AND jsonb_array_length(schimbari) = n_schimbate),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX izo_dosar_relegari_tronson_ix ON public.izo_dosar_relegari (tronson_id, creat_la DESC);
CREATE TRIGGER a0_izo_dosar_imuabil BEFORE UPDATE OR DELETE ON public.izo_dosar_relegari FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_truncate BEFORE TRUNCATE ON public.izo_dosar_relegari FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
ALTER TABLE public.izo_dosar_relegari ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;
ALTER TABLE public.izo_dosar_relegari ENABLE ALWAYS TRIGGER a0_izo_dosar_truncate;

-- ─────────── previzualizarea re-legării (DEFINER owner postgres; citește ca proprietar, nu scrie nimic) ───────────
-- Rândurile: izo_dosar_suduri ale sudurilor 'dosar' NEANULATE ale tronsonului (cele anulate de un reimport rămân cum sunt: istoric). Cheia = aceeași formă
-- ca „dispărutele” din fn_izo_dosar_plan ('T' || tronson_nr || 'S' || nr || sufix). Seria = cea stocată la import (serie_teava). Km: niciunul (nestocat).
-- Întoarce: {tronson_nr, numar: {total, schimbate, neschimbate}, inainte: {legatura: n}, dupa: {legatura: n}, tranzitii: {"din>in": n},
--   randuri: [{dosar_id, sudura_id, cheie, rand, serie, din: {legatura, teava_id, bucata_id, cod_pachet}, in: {…}}] (doar cele care se schimbă),
--   avertismente: [{cod, detaliu, rand, cheie, sudura_id}], amprenta}.
-- Amprenta = sha256(planul + (id, server_ver) ale TUTUROR sudurilor tronsonului + (id, import, legătură, referințe, serie, lungime) ale rândurilor dosar ale
-- tronsonului). Lungimea stocată la import intră în departajare (r5), deci și în amprentă (L03).
CREATE FUNCTION public.fn_izo_dosar_relega_plan(p_proiect bigint, p_tronson bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  c_zero CONSTANT jsonb := '{"teava": 0, "bucata": 0, "nerezolvata": 0, "ambigua": 0, "fara_serie": 0}';
  v_tcod text; v_tnr integer; d record; v_rec jsonb; v_cheie text; v_leg text; v_teava bigint; v_bucata bigint; v_cod_pachet text; v_tr text;
  v_n integer := 0; v_sch integer := 0; v_ina jsonb := c_zero; v_dupa jsonb := c_zero; v_tranz jsonb := '{}';
  v_rand jsonb := '[]'; v_avert jsonb := '[]'; v_rez jsonb; v_stare jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT t.cod INTO v_tcod FROM public.executie_tronsoane t WHERE t.id = p_tronson AND t.proiect_id = p_proiect;
  IF v_tcod IS NULL THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN
    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';
  END IF;
  v_tnr := public.fn_sud_tronson_nr(v_tcod);
  IF v_tnr IS NULL THEN RAISE EXCEPTION 'izo_dosar: codul tronsonului din ERP nu are numar: %', v_tcod USING ERRCODE = '22023'; END IF;
  FOR d IN SELECT x.id, x.sudura_id, x.rand, x.serie_teava, x.lungime_m, x.legatura, x.teava_id, x.bucata_id, x.cod_pachet, s.nr, s.sufix
             FROM public.izo_dosar_suduri x JOIN public.izo_suduri s ON s.id = x.sudura_id
            WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'
            ORDER BY x.id LOOP
    v_n := v_n + 1;
    v_cheie := 'T' || v_tnr || 'S' || d.nr || d.sufix;
    -- lungimea din schemă E stocată la import (izo_dosar_suduri.lungime_m) → departajarea pe lungime se aplică și aici, ca în planul de import
    v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, d.serie_teava, NULL, d.lungime_m);
    v_leg := v_rec->>'legatura'; v_teava := (v_rec->>'teava_id')::bigint; v_bucata := (v_rec->>'bucata_id')::bigint; v_cod_pachet := v_rec->>'cod_pachet';
    v_ina := jsonb_set(v_ina, ARRAY[d.legatura], to_jsonb((v_ina->>d.legatura)::integer + 1));
    v_dupa := jsonb_set(v_dupa, ARRAY[v_leg], to_jsonb((v_dupa->>v_leg)::integer + 1));
    -- aceleași câmpuri ca diff-ul 'legatura' + 'cod_pachet' al planului de import
    IF d.legatura IS DISTINCT FROM v_leg OR d.teava_id IS DISTINCT FROM v_teava OR d.bucata_id IS DISTINCT FROM v_bucata OR d.cod_pachet IS DISTINCT FROM v_cod_pachet THEN
      v_sch := v_sch + 1;
      v_tr := d.legatura || '>' || v_leg;
      v_tranz := jsonb_set(v_tranz, ARRAY[v_tr], to_jsonb(coalesce((v_tranz->>v_tr)::integer, 0) + 1));
      v_rand := v_rand || jsonb_build_object('dosar_id', d.id, 'sudura_id', d.sudura_id, 'cheie', v_cheie, 'rand', d.rand, 'serie', d.serie_teava,
        'din', jsonb_build_object('legatura', d.legatura, 'teava_id', d.teava_id, 'bucata_id', d.bucata_id, 'cod_pachet', d.cod_pachet),
        'in', jsonb_build_object('legatura', v_leg, 'teava_id', v_teava, 'bucata_id', v_bucata, 'cod_pachet', v_cod_pachet));
    END IF;
    SELECT v_avert || coalesce(jsonb_agg(a.x || jsonb_build_object('rand', d.rand, 'cheie', v_cheie, 'sudura_id', d.sudura_id) ORDER BY a.i), '[]'::jsonb) INTO v_avert
      FROM jsonb_array_elements(v_rec->'avertismente') WITH ORDINALITY a(x, i);
  END LOOP;
  v_rez := jsonb_build_object('tronson_nr', v_tnr, 'numar', jsonb_build_object('total', v_n, 'schimbate', v_sch, 'neschimbate', v_n - v_sch),
    'inainte', v_ina, 'dupa', v_dupa, 'tranzitii', v_tranz, 'randuri', v_rand, 'avertismente', v_avert);
  SELECT jsonb_build_array(
           (SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.server_ver) ORDER BY s.id), '[]'::jsonb)
              FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson),
           (SELECT coalesce(jsonb_agg(jsonb_build_array(x.id, x.import_id, x.legatura, x.teava_id, x.bucata_id, x.cod_pachet, x.serie_teava, x.lungime_m) ORDER BY x.id), '[]'::jsonb)
              FROM public.izo_dosar_suduri x JOIN public.izo_suduri s ON s.id = x.sudura_id WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson))
    INTO v_stare;
  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to('relega|' || v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));
END $f$;

-- ─────────── aplicarea re-legării (DEFINER owner postgres) ───────────
-- Totul-sau-nimic. Ordinea: lock-uri (antetul) → planul recalculat sub lock (identitatea, dreptul, tronsonul, reconcilierea) → amprenta confirmată
-- (≠ = PT412) → 0 schimbări = rezultat fără scriere → scrierea fiecărui rând (verificat din nou față de „din”) → rândul de urmă cu imaginile complete.
CREATE FUNCTION public.fn_izo_dosar_relega(p_proiect bigint, p_tronson bigint, p_motiv text, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid; v_plan jsonb; r jsonb; v_d public.izo_dosar_suduri; v_d2 public.izo_dosar_suduri; v_sch jsonb := '[]'; v_id bigint; v_numar jsonb;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'izo_dosar: cere READ COMMITTED' USING ERRCODE = '25001'; END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare'));
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_motiv, ''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'izo_dosar: motivul re-legarii e obligatoriu (3..500)' USING ERRCODE = '22023'; END IF;
  IF p_amprenta IS NULL OR p_amprenta !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'izo_dosar: amprenta previzualizarii lipseste (fn_izo_dosar_relega_plan -> amprenta)' USING ERRCODE = '22023';
  END IF;
  -- dreptul și ÎNAINTEA lock-urilor: un cont fără drept nu ține nici o clipă lock-urile pe proiect (lock-ul exclusiv oprește scrierile pachetelor);
  -- planul îl verifică din nou sub lock
  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN
    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';
  END IF;
  -- lock-urile ÎNAINTEA verificărilor (L01, L06), întâi rândurile, apoi tabelele, apoi lock-ul consultativ (protocolul 20261102a):
  --   (1) proiect FOR SHARE → tronson FOR SHARE: se exclude cu importul din dosar (fn_izo_dosar_blocheaza ia tronsonul FOR UPDATE) și cu schimbările
  --       tronsonului; NU cu KEY SHARE-ul unei inserări de pachet (FK) sau cu FOR SHARE-ul intrărilor E4b (fn_izo_blocheaza_locuri) — acelea țin lock-ul
  --       partajat pe proiect și cer apoi tronsonul: un FOR UPDATE aici + lock-ul exclusiv de mai jos ar face ciclu;
  --   (2) rândurile dosar ale tronsonului ORDER BY id FOR UPDATE (două re-legări pe același tronson se serializează aici);
  --   (3) fn_izo_lock_proiect(proiect, true) = ACCESS SHARE pe pachete / țevi / tronsoane / bucăți (ordinea „tabel → advisory”, ca TRUNCATE-ul), apoi lock-ul
  --       consultativ EXCLUSIV (73010, proiect). Scriitorii SURSELOR reconcilierii țin același lock PARTAJAT (fn_izo_lock_partajat: gărzile pachetelor /
  --       țevilor / bucăților beneficiar, intrările registrului): unul în curs e așteptat (și văzut comis), unul nou așteaptă re-legarea. Între
  --       recalcularea de mai jos și COMMIT sursele nu se mai schimbă (Jakarinos r1 P1). Același lock îl iau importul de stoc și storno-ul.
  PERFORM 1 FROM public.executie_proiecte WHERE id = p_proiect FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'izo_dosar: proiect inexistent' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.executie_tronsoane WHERE id = p_tronson AND proiect_id = p_proiect FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.izo_dosar_suduri x
   WHERE x.sudura_id IN (SELECT s.id FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson)
   ORDER BY x.id FOR UPDATE;
  PERFORM public.fn_izo_lock_proiect(p_proiect, true);
  --   (4) asocierea pachet → proiect (Jakarinos r2 P1): un scriitor care a citit proiectul VECHI al unui pachet mutat între timp ține lock-ul partajat pe ALT
  --       proiect, deci (3) nu-l așteaptă; rândurile lui se văd însă pe pachetele / țevile de AZI ale proiectului (UPDATE / DELETE pe țeavă = rândul țevii;
  --       inserarea unei țevi = KEY SHARE pe pachet, prin FK). După lock-ul exclusiv (scriitorii corecți ai proiectului au terminat sau îl așteaptă):
  --       pachetele proiectului FOR UPDATE NOWAIT (FOR UPDATE, nu FOR NO KEY UPDATE: doar el se exclude cu KEY SHARE) și țevile lor FOR SHARE NOWAIT.
  --       Un rând ținut = scriere în curs → refuz, nimic scris (ecranul: „reîncearcă”). NOWAIT nu așteaptă niciodată → niciun ciclu cu ordinea
  --       „rând → lock pe proiect” a scriitorilor. Ținute până la COMMIT, opresc și scrierile ulterioare pe ele (corectare, inserare, mutarea pachetului).
  --       Codul refuzului = PT409 (Jakarinos r3 P2): PostgREST trimite clasa 55 (55P03) ca HTTP 500, pe care ecranul o tratează, prudent, ca răspuns pierdut;
  --       PT409 = HTTP 409, refuz cert. Doar cele două instrucțiuni NOWAIT sunt în sub-bloc (ele nu așteaptă, deci aici lock_not_available = rând ocupat,
  --       nu expirarea lock_timeout); lock-urile luate în el rămân până la COMMIT.
  BEGIN
    PERFORM 1 FROM public.executie_pachete_lansare k WHERE k.proiect_id = p_proiect ORDER BY k.id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id WHERE k.proiect_id = p_proiect ORDER BY t.id FOR SHARE OF t NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'izo_dosar: ocupat: pachetele proiectului au o modificare in curs; nimic scris, reincearca' USING ERRCODE = 'PT409';
  END;
  -- planul verifică identitatea, dreptul (fn_sud_drept 'scriere'), tronsonul și reconcilierea, sub lock (instrucțiune nouă = instantaneu după așteptări)
  v_plan := public.fn_izo_dosar_relega_plan(p_proiect, p_tronson);
  -- confirmarea veche (L03): starea tronsonului sau a pachetelor s-a schimbat de la previzualizare = nimic scris, previzualizare nouă
  IF v_plan->>'amprenta' IS DISTINCT FROM p_amprenta THEN
    -- PT412 (HTTP 412 prin PostgREST = refuz cert), nu 40001: clasa 40 ajunge ca HTTP 500, pe care ecranul o tratează ca răspuns pierdut (review r3)
    RAISE EXCEPTION 'izo_dosar: starea tronsonului sau a pachetelor s-a schimbat de la previzualizare; previzualizeaza si confirma din nou' USING ERRCODE = 'PT412';
  END IF;
  v_numar := (v_plan->'numar') || jsonb_build_object('inainte', v_plan->'inainte', 'dupa', v_plan->'dupa', 'tranzitii', v_plan->'tranzitii');
  -- idempotența: nimic de schimbat = nimic scris (nici rând de urmă)
  IF (v_plan->'numar'->>'schimbate')::integer = 0 THEN
    RETURN jsonb_build_object('relegare_id', NULL, 'schimbate', 0, 'numar', v_numar);
  END IF;
  FOR r IN SELECT x FROM jsonb_array_elements(v_plan->'randuri') x LOOP
    SELECT * INTO STRICT v_d FROM public.izo_dosar_suduri WHERE id = (r->>'dosar_id')::bigint;
    IF v_d.legatura IS DISTINCT FROM r->'din'->>'legatura' OR v_d.teava_id IS DISTINCT FROM (r->'din'->>'teava_id')::bigint
       OR v_d.bucata_id IS DISTINCT FROM (r->'din'->>'bucata_id')::bigint OR v_d.cod_pachet IS DISTINCT FROM r->'din'->>'cod_pachet' THEN
      RAISE EXCEPTION 'izo_dosar: randul dosar % s-a schimbat intre previzualizare si aplicare', v_d.id USING ERRCODE = 'PT412';
    END IF;
    UPDATE public.izo_dosar_suduri SET legatura = r->'in'->>'legatura', teava_id = (r->'in'->>'teava_id')::bigint, bucata_id = (r->'in'->>'bucata_id')::bigint,
           cod_pachet = r->'in'->>'cod_pachet', actualizat_la = now()
     WHERE id = v_d.id RETURNING * INTO STRICT v_d2;
    v_sch := v_sch || jsonb_build_object('dosar_id', v_d.id, 'sudura_id', v_d.sudura_id, 'inainte', to_jsonb(v_d), 'dupa', to_jsonb(v_d2));
  END LOOP;
  INSERT INTO public.izo_dosar_relegari (proiect_id, tronson_id, motiv, amprenta_plan, n_schimbate, numar, schimbari, creat_de)
  VALUES (p_proiect, p_tronson, btrim(p_motiv), p_amprenta, jsonb_array_length(v_sch), v_numar, v_sch, v_uid)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('relegare_id', v_id, 'schimbate', jsonb_array_length(v_sch), 'numar', v_numar);
END $f$;

-- ─────────── drepturi pe obiecte ───────────
ALTER TABLE public.izo_dosar_relegari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.izo_dosar_relegari FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.izo_dosar_relegari_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.izo_dosar_relegari TO authenticated;
-- citirea = ca izo_dosar_importuri (owner sau atribuire activă pe proiect); nicio politică de scriere (scrie doar fn_izo_dosar_relega, ca proprietar)
CREATE POLICY izo_dosar_relegari_api_sel ON public.izo_dosar_relegari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_izo_citire(proiect_id));
REVOKE ALL ON FUNCTION public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric), public.fn_izo_dosar_relega_plan(bigint, bigint),
  public.fn_izo_dosar_relega(bigint, bigint, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint), public.fn_izo_dosar_relega(bigint, bigint, text, text) TO authenticated;

COMMENT ON TABLE public.izo_dosar_relegari IS 'CTC S1 (20270133a): urma re-legarilor sudurilor din dosar la pachetele de lansare incarcate dupa import (cine, cand, motiv, cate randuri, numaratorile pe legatura, imaginile inainte / dupa). Append-only.';
COMMENT ON FUNCTION public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric) IS 'CTC S1 (20270133a): O SINGURA definitie a reconcilierii serie -> teava din pachete / bucata din stoc; chemata de fn_izo_dosar_plan si fn_izo_dosar_relega_plan.';

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text;
BEGIN
  -- funcțiile fn_izo_dosar_: EXACT 8; corpurile (md5 fără CR): cele 3 noi + planul nou din acest fișier, cele 4 neatinse (20270117a); proprietar, DEFINER,
  -- volatilitate, cale, EXECUTE exact (authenticated / izo_montaj_writer; nimic pentru anon / service_role / PUBLIC)
  SELECT string_agg(coalesce(a.semnatura, p.oid::regprocedure::text), ', ') INTO v_rau
    FROM (VALUES
          ('public.fn_izo_dosar_plan(bigint, bigint, jsonb)', 'bb8002b831a3a252b61fcfe59a884e15', 'postgres', true, 's', true, true),
          ('public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric)', '23d322074b624a58dd278cfb0e3d2057', 'postgres', false, 's', false, false),
          ('public.fn_izo_dosar_relega_plan(bigint, bigint)', '5fb0864d6803131ace7670ecd69768a0', 'postgres', true, 's', true, false),
          ('public.fn_izo_dosar_relega(bigint, bigint, text, text)', '210e81cdabc76793d5c9623d45757dc3', 'postgres', true, 'v', true, false),
          ('public.fn_izo_dosar_blocheaza(bigint, bigint)', '41acf1c1455a9ae1d4cbccf5f004e59c', 'postgres', true, 'v', false, true),
          ('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)', 'd13665e554485daa7393c4ca3ac609bf', 'izo_montaj_writer', true, 'v', true, true),
          ('public.fn_izo_dosar_garda()', '33e8b00fd280b28cea37ebdf92620b31', 'postgres', false, 'v', false, false),
          ('public.fn_izo_dosar_imuabil()', 'bcd93862f4aeae17151af9fe3f77d0a9', 'postgres', false, 'v', false, false)) a(semnatura, amprenta, proprietar, definer, volatil, cu_auth, cu_writer)
    FULL JOIN (SELECT * FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_dosar\_%') p ON p.oid = to_regprocedure(a.semnatura)
   WHERE a.semnatura IS NULL OR p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM a.proprietar OR p.prosecdef IS DISTINCT FROM a.definer
      OR p.provolatile IS DISTINCT FROM a.volatil OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
      OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
      OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee = 0)
      OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
      OR has_function_privilege('izo_montaj_writer', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_writer
      OR has_function_privilege('izo_teren_editor', p.oid, 'EXECUTE');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270133a post: functiile fn_izo_dosar_ nu sunt exact cele asteptate: %', v_rau; END IF;
  -- tabelul nou: RLS activ nefortat, proprietar postgres, drepturi EXACTE (authenticated SELECT; nimic altceva), secvența fără niciun drept (nici USAGE
  -- pentru izo_montaj_writer: poarta E4 „ACL schema/secvente” ține lista exactă), politica EXACTĂ, trigger-ele de imuabilitate active mereu
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.izo_dosar_relegari'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity
                   AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
                            FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) = 'authenticated=SELECT')
     OR EXISTS (SELECT 1 FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_dosar_relegari'
                  AND NOT (g.grantee = 'authenticated' AND g.privilege_type = 'SELECT') AND g.grantee <> 'postgres')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.izo_dosar_relegari_id_seq'::regclass
                  AND (pg_get_userbyid(c.relowner) <> 'postgres' OR EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) e WHERE e.grantee <> c.relowner)))
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind = 'r') <> 4
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind = 'S') <> 4 THEN
    RAISE EXCEPTION '20270133a post: tabelul izo_dosar_relegari (RLS, proprietar, drepturi, secventa) sau numarul tabelelor izo_dosar_';
  END IF;
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.izo_dosar_relegari'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.izo_dosar_relegari'::regclass AND p.polname = 'izo_dosar_relegari_api_sel' AND p.polcmd = 'r'
                      AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                      AND replace(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDfn_izo_citireproiect_id')
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.izo_dosar_relegari'::regclass AND NOT g.tgisinternal) <> 2
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.izo_dosar_relegari'::regclass AND g.tgenabled = 'A' AND g.tgqual IS NULL
           AND g.tgfoid = to_regprocedure('public.fn_izo_dosar_imuabil()')
           AND ((g.tgname = 'a0_izo_dosar_imuabil' AND g.tgtype = 27) OR (g.tgname = 'a0_izo_dosar_truncate' AND g.tgtype = 34))) <> 2 THEN
    RAISE EXCEPTION '20270133a post: politica sau trigger-ele de imuabilitate ale izo_dosar_relegari';
  END IF;
  -- tabelele 20270117a neatinse ca drepturi: clienții tot fără nicio scriere pe izo_dosar_suduri / izo_suduri
  IF EXISTS (SELECT 1 FROM information_schema.table_privileges g WHERE g.table_schema = 'public' AND g.table_name IN ('izo_dosar_suduri', 'izo_suduri', 'izo_dosar_relegari')
               AND g.grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC') AND g.privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')) THEN
    RAISE EXCEPTION '20270133a post: un client are drept de scriere pe izo_dosar_suduri / izo_suduri / izo_dosar_relegari';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270133a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270133a_izometrie_dosar_relega:' || txid_current() THEN
    RAISE EXCEPTION '20270133a: garda final invalida';
  END IF;
  RAISE NOTICE '20270133a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
