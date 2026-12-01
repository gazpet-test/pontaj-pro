-- Version 20270121120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași amprentă globală L15 v2 ca la
--   20270114a / 20270115b / 20270116a / 20270120a, a cărei probă cu ROLLBACK pe producție a depășit plafonul standard de 5000 ms.
--   supabase/migrations/20270121a_izometrie_ndt_drept_ctc.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270120a (#1239) e ultima migrare pe toate branch-urile origin (git log --all, 01.12.2026) → 20270121a (20270122a = S0a, #1242).
--   Se aplică DUPĂ 20270120a (o cere exact: corpul 20270120a al confirmării, coloana remediere, normalizatorul v2). Ordinea față de 20270117a (S1)
--   NU e impusă: fn_sud_drept rămâne NEATINSĂ (amprenta ei b95f48de… e cerută de preflight-ul 20270117a), iar 20270117a nu numără funcțiile fn_sud_.
-- 20270121a_izometrie_ndt_drept_ctc — CTC S2b: dreptul responsabilului CTC pe buletinele NDT (spec docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md v1.3,
--   decizia S0-4 / felia S2b; decizia proprietarului 4A, 30.11.2026 + rubrica „Responsabili CTC” cerută de proprietar pe 01.12.2026:
--   „se emite automat pe toate proiectele pentru responsabilii CTC ai firmei”; docs/ctc/S2B_DREPT_CTC.md).
-- Ce face:
--   * ctc_responsabili — tabel NOU, RUBRICA responsabililor CTC ai firmei (valabilă pe TOATE proiectele): employee_id → employees, activ, de_la,
--       pana_la (NULL = în vigoare; = ziua retragerii după retragere), motiv, creat_de / creat_la, retras_de / retras_la / retras_motiv. Un singur
--       rând ACTIV pe angajat (index unic parțial); rândurile retrase rămân (istoric), nimic nu se șterge. RLS: citire pentru authenticated
--       (auth.uid() IS NOT NULL); NICIO politică de scriere — scrierea DOAR prin cele două RPC-uri de mai jos (L07). Migrarea NU adaugă pe nimeni
--       (rubrica pleacă GOALĂ; adăugarea responsabililor o face owner-ul din ecran, după „da”).
--   * fn_ctc_responsabil_adauga(angajat, de_la, motiv) / fn_ctc_responsabil_retrage(id, motiv) — RPC-uri SECURITY DEFINER, DOAR owner-ul
--       (profiles.is_owner), identitatea din auth.uid() (L08). Adăugarea: angajat existent, de_la (implicit ziua de business) la cel mult un an de
--       azi, motiv ≤ 500; duplicatul activ = refuz 23505 (unicitatea o impune indexul: INSERT … ON CONFLICT DO NOTHING RETURNING, L01 / L16).
--       Retragerea: rândul FOR UPDATE înaintea verificării stării (L01), motiv obligatoriu ≤ 500, deja retras = 55000; dreptul se pierde IMEDIAT.
--   * fn_sud_drept_buletine(proiect) — funcție NOUĂ, O SINGURĂ definiție a dreptului „încarcă / confirmă buletine NDT” (L19):
--       fn_sud_drept(proiect, 'scriere')                       -- owner sau managerul proiectului, EXACT ca azi
--       OR (fn_sud_drept(proiect, 'citire')                    -- are deja citirea datelor (modulul executie / ctc + proiectul permis de 20261209a)
--           AND contul (profiles.employee_id) are un rând ACTIV în ctc_responsabili cu de_la ≤ ziua de business Europe/Bucharest (_hr_azi(),
--               20261018a)). Nicio legătură cu registrul deciziilor HR (varianta din r1–r2 cu decizia CTC_QC pe proiect e înlocuită: preferința
--               proprietarului e rubrica). fn_sud_drept (citire / export / scriere) NU se schimbă: nimic din ce folosește azi 'scriere' nu se lărgește.
--   * Trec pe dreptul buletinelor DOAR: fn_sud_buletin_incarca (corpul 20270114a), fn_sud_buletin_confirma (corpul 20270120a), fn_sud_citire_rezerva
--     și fn_sud_citire_salveaza (corpurile 20270115b; citirea AI a buletinului are același drept) — CREATE OR REPLACE, aceleași semnături, singura
--     schimbare = condiția de drept + mesajul 42501 — și politicile de ÎNCĂRCARE în bucket-ul izo-ndt (sud_ndt_incarcare permisivă, sud_ndt_r_ins
--     restrictivă: ALTER POLICY … WITH CHECK, aceeași formă, fn_sud_drept → fn_sud_drept_buletine).
--   * Rămân la 'scriere' (owner / MP): anularea buletinului, metodele obligatorii, sudurile eliminate, deblocarea exportului, exportul incomplet,
--     coordonatele / clasele / subcontractorul (20270116a), importul schemelor din dosar (20270117a: fn_izo_dosar_*), scrierile de teren E4b.
--     Citirea rămâne 'citire' (nicio politică de SELECT nu se schimbă).
-- Identitate: auth.uid() în toate funcțiile; fn_sud_drept_buletine e SECURITY DEFINER (citește profiles / ctc_responsabili ca postgres), STABLE,
--   search_path fix, EXECUTE doar pentru authenticated (politicile de storage o cheamă TO authenticated; anon e oprit de sud_ndt_r_anon).
-- Concurență: nimic pe date existente; CREATE TABLE / CREATE OR REPLACE / ALTER POLICY iau lock-urile lor de catalog (lock_timeout 100 ms).
--   Nicio tabelă existentă nu e scrisă. Ordinea lock-urilor în RPC-uri (L06): doar rândul propriu din ctc_responsabili (FOR UPDATE), nimic altceva.
-- Jurnal: buletinul păstrează incarcat_de / confirmat_de (uuid-ul contului), ca azi; calitatea (MP sau CTC) rezultă din rubrică la data respectivă
--   (rândurile retrase rămân, cu de_la / pana_la) — nicio coloană nouă pe buletine.
-- Revenire: supabase/revenire/20270121a_izometrie_ndt_drept_ctc_ROLLBACK.sql (repune corpurile și politicile exact, șterge funcțiile noi și tabelul;
--   REFUZĂ dacă rubrica are rânduri — L14: golirea ei e decizie umană; buletinele încărcate / confirmate de responsabilul CTC rămân — sunt rânduri
--   valide și în modelul vechi; se anunță numărul lor).
-- Probe: scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs (pe 20270114a + 20270115b + 20270116a + 20270120a aplicate).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270121a_izometrie_ndt_drept_ctc:' || txid_current() THEN
    RAISE EXCEPTION '20270121a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270121a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270121a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270121a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270121a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270121a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.sud_citiri') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public._hr_azi()') IS NULL THEN
    RAISE EXCEPTION '20270121a: dependente lipsa (sud_buletine, sud_buletin_randuri, sud_citiri, profiles, employees, executie_*, storage.objects, auth.uid, _hr_azi)';
  END IF;
  -- starea 20270114a + 20270115b + 20270116a + 20270120a aplicate EXACT: 12 tabele sud_, 26 funcții fn_sud_, bucket-ul izo-sud-doc, coloana remediere
  -- cu CHECK-ul ei (20270120a), nimic în plus; reaplicare = funcția nouă / rubrica / RPC-urile ei există deja
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
        ('sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
         'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor')) <> 12
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-sud-doc') OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-ndt' AND public IS FALSE)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck') THEN
    RAISE EXCEPTION '20270121a: starea 20270114a + 20270115b + 20270116a + 20270120a lipseste sau are obiecte sud_ in plus (20270120a neaplicata? reaplicare?)';
  END IF;
  IF to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_sud_drept_buletine', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\_responsabili%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname IN ('ctc_responsabili', '_ctc_responsabili')) THEN
    RAISE EXCEPTION '20270121a: fn_sud_drept_buletine / rubrica ctc_responsabili / RPC-urile ei exista deja (reaplicare)';
  END IF;
  -- corpurile pe care se sprijină / pe care le înlocuiește (md5 pe prosrc fără CR), cu limbajul, DEFINER-ul, volatilitatea, calea, proprietarul și
  -- EXECUTE-ul clienților: fn_sud_drept (20270114a, NEATINSĂ aici), fn_sud_buletin_incarca (20270114a), fn_sud_buletin_confirma (20270120a),
  -- fn_sud_citire_rezerva / fn_sud_citire_salveaza (20270115b), fn_sud_export_inregistreaza (stratul 20270116a), fn_sud_cod_normalizeaza v2 (20270120a),
  -- _hr_azi (20261018a: ziua de business Europe/Bucharest, INVOKER, sql STABLE — chemată din fn_sud_drept_buletine și din RPC-urile rubricii)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's', true),
          ('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)', 'cc3783e692d3c827a185fbbc55e0d9a4', 'plpgsql', true, 'v', true),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', 'a066787a2333d60ce4188d03bcc8956d', 'plpgsql', true, 'v', true),
          ('public.fn_sud_citire_rezerva(bigint, text, text, uuid)', 'b02ca480e3272ec1f6b31cd3964e8ce1', 'plpgsql', true, 'v', true),
          ('public.fn_sud_citire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c899369a9f972c9bd96b0558dc580092', 'plpgsql', true, 'v', true),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', 'plpgsql', true, 'v', true),
          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql', false, 'i', true),
          ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04', 'sql', false, 's', true)) a(semnatura, amprenta, limbaj, definer, vol, cu_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR l.lanname IS DISTINCT FROM a.limbaj OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
           OR (a.semnatura <> 'public._hr_azi()' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')))) THEN
    RAISE EXCEPTION '20270121a: fn_sud_drept / incarca / confirma (20270120a) / citire_rezerva / citire_salveaza / exportul 20270116a / normalizatorul v2 / _hr_azi lipsesc sau nu sunt corpurile revizuite';
  END IF;
  -- lanțul TRANZITIV al dreptului (L15): fn_sud_drept cheamă fn_executie_proiect_permis → callee-urile 20261209a și fn_executie_pachete_acces (20261029a);
  -- aceleași constante ca 20270114a / 20270115b / 20270116a / 20270117a / 20270120a (aplicate pe producție)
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
    RAISE EXCEPTION '20270121a: lantul de drept (fn_executie_proiect_permis + callee 20261209a, fn_executie_pachete_acces 20261029a) lipseste sau nu e cel revizuit';
  END IF;
  -- coloanele citite de fn_sud_drept_buletine și de RPC-urile rubricii, cu tipurile din producție (employees.id integer → FK-ul rubricii; profiles.employee_id
  -- bigint — comparate prin ::bigint, ca în fn_sud_drept); profiles / employees citite ca postgres (DEFINER): proprietar postgres, fără FORCE ROW LEVEL SECURITY
  IF EXISTS (SELECT 1 FROM (VALUES ('employees', 'id', 'integer'), ('employees', 'name', 'text'),
                                   ('profiles', 'id', 'uuid'), ('profiles', 'employee_id', 'bigint'), ('profiles', 'is_owner', 'boolean'),
                                   ('executie_proiecte', 'id', 'bigint')) c(t, col, tip)
              WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t
                                  AND i.column_name = c.col AND i.data_type = c.tip)) THEN
    RAISE EXCEPTION '20270121a: coloanele citite (employees, profiles, executie_proiecte) nu au tipurile asteptate';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.employees'::regclass, 'public.profiles'::regclass)
              AND (c.relforcerowsecurity OR pg_get_userbyid(c.relowner) IS DISTINCT FROM 'postgres')) THEN
    RAISE EXCEPTION '20270121a: employees / profiles au FORCE ROW LEVEL SECURITY sau alt proprietar decat postgres (functiile DEFINER nu le-ar citi intreg)';
  END IF;
  -- cele două politici de încărcare = EXACT definițiile 20270114a (deparsate, cu spațiile albe reduse; parantezele păstrate), cu felul și rolurile lor
  IF (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare'
        AND p.polcmd = 'a' AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole]::oid[] AND p.polqual IS NULL)
     IS DISTINCT FROM '((bucket_id = ''izo-ndt''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept((split_part(objects.name, ''/''::text, 1))::bigint, ''scriere''::text) AS fn_sud_drept))'
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'
        AND p.polcmd = 'a' AND NOT p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole]::oid[] AND p.polqual IS NULL)
     IS DISTINCT FROM '((bucket_id IS DISTINCT FROM ''izo-ndt''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept((split_part(name, ''/''::text, 1))::bigint, ''scriere''::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))'
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\_ndt\_%') <> 8 THEN
    RAISE EXCEPTION '20270121a: politicile sud_ndt_incarcare / sud_ndt_r_ins nu au definitiile 20270114a (sau nu sunt 8 politici sud_ndt_)';
  END IF;
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270121a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270121a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─────────── 1. rubrica „Responsabili CTC” ai firmei (toate proiectele) ───────────
-- Un rând ACTIV pe angajat (indexul unic parțial); retragerea NU șterge (istoric): activ = false, pana_la = ziua retragerii, retras_de / la / motiv.
-- activ ⇔ pana_la IS NULL ⇔ retras_* IS NULL (CHECK-urile de mai jos, fără UNKNOWN: activ și motiv sunt NOT NULL).
CREATE TABLE public.ctc_responsabili (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  activ boolean NOT NULL DEFAULT true,
  de_la date NOT NULL,
  pana_la date,
  motiv text NOT NULL DEFAULT '',
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  retras_de uuid,
  retras_la timestamptz,
  retras_motiv text,
  CONSTRAINT ctc_responsabili_activ_ck CHECK (activ = (pana_la IS NULL) AND activ = (retras_la IS NULL) AND activ = (retras_de IS NULL) AND activ = (retras_motiv IS NULL)),
  CONSTRAINT ctc_responsabili_perioada_ck CHECK (pana_la IS NULL OR pana_la >= de_la),
  CONSTRAINT ctc_responsabili_motiv_ck CHECK (length(motiv) <= 500 AND (retras_motiv IS NULL OR (retras_motiv ~ '[^[:space:]]' AND length(retras_motiv) <= 500)))
);
CREATE UNIQUE INDEX ctc_responsabili_activ_uq ON public.ctc_responsabili (employee_id) WHERE activ;
ALTER TABLE public.ctc_responsabili ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_responsabili FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_responsabili_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_responsabili TO authenticated, service_role;
-- citire pentru orice cont logat (rubrica e vizibilă celor cu acces CTC; numele vin din employees, pe care ecranele le citesc deja); NICIO politică
-- de INSERT / UPDATE / DELETE: scrierea trece doar prin RPC-urile DEFINER de mai jos (un INSERT / UPDATE / DELETE direct = 42501)
CREATE POLICY ctc_responsabili_citire ON public.ctc_responsabili FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);

-- adăugarea (DOAR owner-ul): angajat existent; de_la implicit ziua de business, la cel mult un an de azi; motiv ≤ 500 (opțional);
-- un rând activ pe angajat = indexul unic (ON CONFLICT DO NOTHING RETURNING → NULL = refuz 23505, nimic scris; L01 / L04 / L16)
CREATE FUNCTION public.fn_ctc_responsabil_adauga(p_employee integer, p_de_la date, p_motiv text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_id bigint; v_azi date := public._hr_azi(); v_de_la date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'ctc: neautentificat' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE) THEN
    RAISE EXCEPTION 'ctc: doar owner-ul schimba rubrica responsabililor CTC' USING ERRCODE = '42501';
  END IF;
  IF p_employee IS NULL OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN
    RAISE EXCEPTION 'ctc: angajat inexistent' USING ERRCODE = '22023';
  END IF;
  v_de_la := coalesce(p_de_la, v_azi);
  IF v_de_la < v_azi - 366 OR v_de_la > v_azi + 366 THEN RAISE EXCEPTION 'ctc: data de inceput e la mai mult de un an de azi' USING ERRCODE = '22023'; END IF;
  IF length(p_motiv) > 500 THEN RAISE EXCEPTION 'ctc: motivul are peste 500 de caractere' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (p_employee, v_de_la, btrim(coalesce(p_motiv, '')), auth.uid())
  ON CONFLICT (employee_id) WHERE activ DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'ctc: responsabil_deja_activ' USING ERRCODE = '23505'; END IF;
  RETURN v_id;
END $f$;

-- retragerea (DOAR owner-ul): rândul FOR UPDATE înaintea verificării stării (L01); motiv obligatoriu; deja retras = 55000; dreptul se pierde imediat
-- (activ = false); pana_la = ziua retragerii (sau de_la, dacă rândul nu intrase încă în vigoare — CHECK-ul perioadei)
CREATE FUNCTION public.fn_ctc_responsabil_retrage(p_id bigint, p_motiv text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE r public.ctc_responsabili%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'ctc: neautentificat' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE) THEN
    RAISE EXCEPTION 'ctc: doar owner-ul schimba rubrica responsabililor CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR p_motiv !~ '[^[:space:]]' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii e obligatoriu (cel mult 500 de caractere)' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.ctc_responsabili WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: rand inexistent in rubrica' USING ERRCODE = '22023'; END IF;
  IF NOT r.activ THEN RAISE EXCEPTION 'ctc: responsabilul e deja retras' USING ERRCODE = '55000'; END IF;
  UPDATE public.ctc_responsabili
     SET activ = false, pana_la = greatest(public._hr_azi(), de_la), retras_de = auth.uid(), retras_la = now(), retras_motiv = btrim(p_motiv)
   WHERE id = r.id;
  RETURN r.id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_ctc_responsabil_retrage(bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_ctc_responsabil_retrage(bigint, text) TO authenticated;

-- ─────────── 2. dreptul buletinelor (O SINGURĂ definiție, S0-4) ───────────
-- owner / MP (fn_sud_drept 'scriere', neschimbat) SAU responsabilul CTC al firmei: are citirea proiectului (fn_sud_drept 'citire') ȘI un rând ACTIV
-- în rubrică, intrat în vigoare (de_la ≤ ziua de business). Retras, cu efect viitor, cont fără fișă, fără modul / proiect nepermis = fals;
-- auth.uid() NULL / proiect NULL = fals (niciodată NULL).
CREATE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_sud_drept(p_proiect, 'scriere')
    OR (public.fn_sud_drept(p_proiect, 'citire')
        AND EXISTS (SELECT 1 FROM public.profiles p JOIN public.ctc_responsabili r ON r.employee_id::bigint = p.employee_id::bigint
                     WHERE p.id = auth.uid() AND p.employee_id IS NOT NULL
                       AND r.activ AND r.de_la <= public._hr_azi())), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO authenticated;

-- ─────────── 3. încărcarea (corpul 20270114a; singura schimbare: dreptul buletinelor + mesajul 42501) ───────────
CREATE OR REPLACE FUNCTION public.fn_sud_buletin_incarca(p_tronson bigint, p_metoda text, p_numar text, p_data date, p_firma text,
  p_fisier_path text, p_fisier_nume text, p_sha256 text, p_citiri jsonb, p_forteaza_motiv text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_id bigint; v_cheie text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT proiect_id INTO v_proiect FROM public.executie_tronsoane WHERE id = p_tronson FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: tronson inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept_buletine(v_proiect) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF p_data IS NULL OR p_data > current_date + 1 OR p_data < date '2000-01-01' THEN RAISE EXCEPTION 'sud: data buletinului invalida' USING ERRCODE = '22023'; END IF;
  IF p_citiri IS NOT NULL AND (jsonb_typeof(p_citiri) <> 'object' OR octet_length(p_citiri::text) > 2000000) THEN
    RAISE EXCEPTION 'sud: citirile AI au alt format sau sunt prea mari' USING ERRCODE = '22023';
  END IF;
  -- fișierul: în bucket-ul izo-ndt, sub calea proiectului și a tronsonului, încărcat de același utilizator (owner_id = coloana pe care
  -- politicile de încărcare o impun = auth.uid(); aceeași în politica de ștergere a orfanului)
  IF p_fisier_path IS NULL OR p_fisier_path !~ ('^' || v_proiect || '/' || p_tronson || '/[^/]+$')
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'izo-ndt' AND o.name = p_fisier_path AND o.owner_id = auth.uid()::text
                      AND o.created_at > now() - interval '1 hour') THEN
    -- fereastra de timp (Jak r2 P1, cursa înregistrare ↔ ștergerea orfanului): un fișier se înregistrează doar în prima oră de la încărcare,
    -- iar ca orfan se poate șterge doar după 2 ore (politicile sud_ndt_sterge_orfan / sud_ndt_r_del) — cele două nu se pot suprapune
    RAISE EXCEPTION 'sud: fisierul nu e in arhiva tronsonului, nu e incarcat de tine sau e mai vechi de o ora (reincarca-l)' USING ERRCODE = '22023';
  END IF;
  -- valorile: refuz explicit (22023), nu CHECK-ul tabelului și nicio tăiere
  IF p_metoda IS NULL OR p_metoda NOT IN ('PM', 'PA-UT', 'UT', 'PT', 'RT', 'VT', 'ALTA') THEN RAISE EXCEPTION 'sud: metoda invalida' USING ERRCODE = '22023'; END IF;
  IF btrim(coalesce(p_numar, '')) = '' OR length(p_numar) > 60 OR length(p_firma) > 200 OR length(p_fisier_nume) > 300
     OR length(p_forteaza_motiv) > 500 OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'sud: numar / firma / nume fisier / motiv / amprenta invalide sau prea lungi' USING ERRCODE = '22023';
  END IF;
  v_cheie := upper(regexp_replace(btrim(coalesce(p_numar, '')), '\s+', '', 'g'));
  SELECT id INTO v_id FROM public.sud_buletine WHERE proiect_id = v_proiect AND fisier_sha256 = p_sha256 AND stare <> 'anulat' LIMIT 1;
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: fisier_deja_incarcat:%', v_id USING ERRCODE = '23505'; END IF;
  IF nullif(btrim(coalesce(p_forteaza_motiv, '')), '') IS NULL THEN
    -- aceeași regulă ca indexul sud_buletine_cheie_uq (§22): cheia o ocupă doar buletinele neanulate și NEFORȚATE
    SELECT id INTO v_id FROM public.sud_buletine WHERE tronson_id = p_tronson AND metoda = p_metoda AND numar_cheie = v_cheie
       AND data_buletin = p_data AND stare <> 'anulat' AND fortat_motiv IS NULL LIMIT 1;
    IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: buletin_deja_incarcat:%', v_id USING ERRCODE = '23505'; END IF;
  END IF;
  INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, firma_citita, fisier_path, fisier_nume,
                                   fisier_sha256, citiri, fortat_motiv, incarcat_de)
  VALUES (v_proiect, p_tronson, p_metoda, btrim(p_numar), v_cheie, p_data, nullif(btrim(p_firma), ''), p_fisier_path, p_fisier_nume,
          p_sha256, p_citiri, nullif(btrim(coalesce(p_forteaza_motiv, '')), ''), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $f$;

-- ─────────── 4. confirmarea (corpul 20270120a; singura schimbare: dreptul buletinelor + mesajul 42501) ───────────
CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE b public.sud_buletine%ROWTYPE; v_tnr integer; r jsonb; v_n jsonb; v_i integer := 0; v_rez text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sud: buletin inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept_buletine(b.proiect_id) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  IF p_versiune IS DISTINCT FROM b.versiune THEN RAISE EXCEPTION 'sud: buletinul s-a schimbat intre timp; reincarca' USING ERRCODE = '40001'; END IF;
  IF p_randuri IS NULL OR jsonb_typeof(p_randuri) <> 'array' OR jsonb_array_length(p_randuri) = 0 OR jsonb_array_length(p_randuri) > 2000 THEN
    RAISE EXCEPTION 'sud: randurile lipsesc sau sunt peste 2000' USING ERRCODE = '22023';
  END IF;
  SELECT public.fn_sud_tronson_nr(t.cod) INTO v_tnr FROM public.executie_tronsoane t WHERE t.id = b.tronson_id;
  FOR r IN SELECT x FROM jsonb_array_elements(p_randuri) x LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(r) <> 'object' THEN RAISE EXCEPTION 'sud: randul % nu e obiect', v_i USING ERRCODE = '22023'; END IF;
    -- tipurile câmpurilor (conținut extern: nicio coerciție tăcută, nicio trunchiere; peste limită = refuz, L21)
    IF jsonb_typeof(r->'cod_raw') IS DISTINCT FROM 'string' OR length(r->>'cod_raw') > 80
       OR jsonb_typeof(r->'rezultat') IS DISTINCT FROM 'string'
       OR coalesce(jsonb_typeof(r->'data_inspectie'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_inspectie') = 'string' AND r->>'data_inspectie' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       OR coalesce(jsonb_typeof(r->'observatii'), 'null') NOT IN ('string', 'null') OR length(r->>'observatii') > 500
       OR EXISTS (SELECT 1 FROM unnest(ARRAY['start_mm', 'end_mm', 'lungime_mm', 'inaltime_mm', 'adancime_mm']) k
                   WHERE coalesce(jsonb_typeof(r->k), 'null') NOT IN ('number', 'null')) THEN
      RAISE EXCEPTION 'sud: randul % are campuri de alt tip sau prea lungi (cod_raw text <= 80, data AAAA-LL-ZZ, indicatii numere, observatii <= 500)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_rez := lower(btrim(r->>'rezultat'));
    v_rez := CASE WHEN v_rez IN ('acceptat', 'accepted', 'admis') THEN 'acceptat' WHEN v_rez IN ('respins', 'rejected') THEN 'respins' END;
    IF v_rez IS NULL THEN RAISE EXCEPTION 'sud: randul % are rezultat necunoscut', v_i USING ERRCODE = '22023'; END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'cod_raw', v_tnr);
    INSERT INTO public.sud_buletin_randuri (buletin_id, ordine, cod_raw, stare_cod, motiv_cod, tronson_nr, nr, sufix, refacuta, remediere, cheie, rezultat,
                                            data_inspectie, ind_start, ind_end, ind_lungime, ind_inaltime, ind_adancime, observatii)
    VALUES (b.id, v_i, r->>'cod_raw', v_n->>'stare', v_n->>'motiv',
            CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'tronson')::integer END, CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'nr')::integer END,
            coalesce(v_n->>'sufix', ''), coalesce((v_n->>'refacuta')::boolean, false), coalesce((v_n->>'remediere')::integer, 0), v_n->>'cheie', v_rez,
            (r->>'data_inspectie')::date, (r->>'start_mm')::numeric, (r->>'end_mm')::numeric, (r->>'lungime_mm')::numeric,
            (r->>'inaltime_mm')::numeric, (r->>'adancime_mm')::numeric, r->>'observatii');
  END LOOP;
  UPDATE public.sud_buletine SET stare = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), versiune = versiune + 1 WHERE id = b.id;
  RETURN v_i;
END $f$;

-- ─────────── 5. citirea AI a buletinului (corpurile 20270115b; singura schimbare: dreptul buletinelor + mesajul 42501) ───────────
-- Rezervarea cererii, ÎNAINTEA rezervării de plafon și a apelului plătit (L04 / L22). Ordinea lock-urilor (L06): buletinul FOR UPDATE → rândul
-- cererii (INSERT / citire). Întoarce {rezultat: nou | gata | in_curs | necunoscut | esuat, id, ...}; „necunoscut” = cerere in_curs mai veche
-- de 5 minute (funcția edge se oprește la ~150 s): costul ei rămâne necunoscut, nu se reia automat (L05), o citire nouă cere o cheie nouă.
CREATE OR REPLACE FUNCTION public.fn_sud_citire_rezerva(p_buletin bigint, p_tip text, p_model text, p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE b public.sud_buletine%ROWTYPE; c public.sud_citiri%ROWTYPE; v_id bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = p_buletin FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sud: buletin inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept_buletine(b.proiect_id) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL OR p_tip IS NULL OR p_tip NOT IN ('principal', 'alternativ') OR p_model IS NULL OR p_model !~ '^claude-[a-z0-9.-]{1,60}$' THEN
    RAISE EXCEPTION 'sud: cerere de citire invalida (cheie, tip, model)' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO c FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie;
  IF FOUND THEN
    -- aceeași cheie = aceeași intenție: alt buletin / tip / model / autor = altă cerere cu cheia refolosită (L04: refuz, nu răspunsul altuia)
    IF c.buletin_id <> p_buletin OR c.tip <> p_tip OR c.model <> p_model OR c.creat_de <> auth.uid() THEN
      RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('rezultat', CASE WHEN c.stare <> 'in_curs' THEN c.stare
                                               WHEN c.creat_la < now() - interval '5 minutes' THEN 'necunoscut' ELSE 'in_curs' END,
      'id', c.id, 'tip', c.tip, 'model', c.model, 'citire', c.citire, 'nr_randuri', c.nr_randuri, 'cost_usd', c.cost_usd,
      'cost_cunoscut', c.cost_cunoscut, 'eroare_cod', c.eroare_cod, 'creat_la', c.creat_la);
  END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  -- o singură cerere în lucru pe buletin (două taburi / două click-uri cu chei diferite nu plătesc de două ori)
  IF EXISTS (SELECT 1 FROM public.sud_citiri WHERE buletin_id = p_buletin AND stare = 'in_curs' AND creat_la >= now() - interval '5 minutes') THEN
    RAISE EXCEPTION 'sud: alta citire a buletinului e in curs' USING ERRCODE = '55006';
  END IF;
  -- plafonul pe buletin: cererile care costă sau al căror cost e necunoscut (cele închise înaintea apelului, cu 0 cunoscut, nu se numără)
  IF (SELECT count(*) FROM public.sud_citiri WHERE buletin_id = p_buletin
        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 5 THEN
    RAISE EXCEPTION 'sud: limita de citiri AI pe buletin (5) e atinsa' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.sud_citiri (buletin_id, proiect_id, cheie_idempotenta, tip, model, creat_de)
  VALUES (b.id, b.proiect_id, p_cheie, p_tip, p_model, auth.uid())
  ON CONFLICT (cheie_idempotenta) DO NOTHING RETURNING id INTO v_id;
  -- conflict = aceeași cheie scrisă concurent pe ALT buletin (pe același buletin lock-ul serializează): refuz, nimic scris
  IF v_id IS NULL THEN RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('rezultat', 'nou', 'id', v_id);
END $f$;

-- Închiderea cererii proprii in_curs: gata (citirea validă, buletinul încă ciornă) sau esuat (cod de eroare). Costul: cunoscut (usage) sau
-- necunoscut (= rezerva). Repetarea identică după un răspuns pierdut = același id; altă închidere a unei cereri încheiate = 55000.
-- Ordinea lock-urilor (L06): buletinul FOR UPDATE → rândul cererii FOR UPDATE (ca la rezervare).
CREATE OR REPLACE FUNCTION public.fn_sud_citire_salveaza(p_cheie uuid, p_citire jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c public.sud_citiri%ROWTYPE; b public.sud_buletine%ROWTYPE; v_buletin bigint; v_rau text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT buletin_id INTO v_buletin FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie;
  IF v_buletin IS NULL THEN RAISE EXCEPTION 'sud: cerere de citire inexistenta' USING ERRCODE = '22023'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = v_buletin FOR UPDATE;
  SELECT * INTO c FROM public.sud_citiri WHERE cheie_idempotenta = p_cheie FOR UPDATE;
  IF c.creat_de <> auth.uid() OR public.fn_sud_drept_buletine(b.proiect_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: doar cel care a pornit citirea o poate inchide' USING ERRCODE = '42501';
  END IF;
  IF p_cost_cunoscut IS NULL OR p_cost_usd IS NULL OR p_cost_usd < 0 OR p_cost_usd > 1000 THEN
    RAISE EXCEPTION 'sud: costul citirii lipseste sau e invalid' USING ERRCODE = '22023';
  END IF;
  IF (p_citire IS NULL) = (p_eroare IS NULL) THEN RAISE EXCEPTION 'sud: fie citirea, fie codul de eroare' USING ERRCODE = '22023'; END IF;
  IF p_eroare IS NOT NULL AND p_eroare !~ '^[a-z_]{1,60}$' THEN RAISE EXCEPTION 'sud: cod de eroare invalid' USING ERRCODE = '22023'; END IF;
  IF c.stare <> 'in_curs' THEN
    IF (c.stare = 'gata' AND p_citire IS NOT NULL AND c.citire = p_citire AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut)
       OR (c.stare = 'esuat' AND p_eroare IS NOT NULL AND c.eroare_cod = p_eroare AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut) THEN
      RETURN c.id;
    END IF;
    RAISE EXCEPTION 'sud: cererea de citire e deja incheiata (%)', c.stare USING ERRCODE = '55000';
  END IF;
  IF p_eroare IS NOT NULL THEN
    UPDATE public.sud_citiri SET stare = 'esuat', eroare_cod = p_eroare, cost_usd = p_cost_usd, cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
     WHERE id = c.id;
    RETURN c.id;
  END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  v_rau := public.fn_sud_citire_valida(p_citire);
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: citirea are alta forma (%)', v_rau USING ERRCODE = '22023'; END IF;
  UPDATE public.sud_citiri SET stare = 'gata', citire = p_citire, nr_randuri = jsonb_array_length(p_citire->'randuri'), cost_usd = p_cost_usd,
         cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
   WHERE id = c.id;
  RETURN c.id;
END $f$;

-- ─────────── 6. încărcarea fișierului în bucket-ul izo-ndt: dreptul buletinelor (aceeași formă ca 20270114a) ───────────
ALTER POLICY sud_ndt_incarcare ON storage.objects
  WITH CHECK (bucket_id = 'izo-ndt' AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$' AND owner_id = (SELECT auth.uid())::text
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)
              AND (SELECT public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)));
ALTER POLICY sud_ndt_r_ins ON storage.objects
  WITH CHECK (bucket_id IS DISTINCT FROM 'izo-ndt' OR (auth.uid() IS NOT NULL AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$'
              AND owner_id = auth.uid()::text AND public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)));

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text;
BEGIN
  -- tabelele sud_ (12, neschimbate) + rubrica: RLS activ, nefortat, doar SELECT pentru authenticated / service_role
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND (c.relname LIKE 'sud\_%' OR c.relname = 'ctc_responsabili')
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR a.d IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT'
          OR pg_get_userbyid(c.relowner) <> 'postgres');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270121a post: drepturile tabelelor sud_ / ctc_responsabili: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12 THEN
    RAISE EXCEPTION '20270121a post: numarul tabelelor sud_';
  END IF;
  -- rubrica: forma EXACTĂ (coloane cu tipuri / NOT NULL, constrângerile deparsate, indexul unic parțial, o singură politică — de SELECT, pentru
  -- authenticated, cu auth.uid() IS NOT NULL — secvența fără drepturi pentru clienți) și GOALĂ (migrarea nu adaugă pe nimeni)
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum) INTO v_rau
    FROM pg_attribute a WHERE a.attrelid = 'public.ctc_responsabili'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_rau IS DISTINCT FROM 'id:bigint:true,employee_id:integer:true,activ:boolean:true,de_la:date:true,pana_la:date:false,motiv:text:true,creat_de:uuid:true,creat_la:timestamp with time zone:true,retras_de:uuid:false,retras_la:timestamp with time zone:false,retras_motiv:text:false' THEN
    RAISE EXCEPTION '20270121a post: coloanele rubricii: %', v_rau;
  END IF;
  -- (fără constrângerile NOT NULL din catalogul PG18 — contype 'n' —, ca verificarea să fie aceeași pe PG17 / producție și pe PGlite)
  SELECT string_agg(c.conname || '=' || pg_get_constraintdef(c.oid), '; ' ORDER BY c.conname) INTO v_rau FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass AND c.contype <> 'n';
  IF v_rau IS DISTINCT FROM 'ctc_responsabili_activ_ck=CHECK (((activ = (pana_la IS NULL)) AND (activ = (retras_la IS NULL)) AND (activ = (retras_de IS NULL)) AND (activ = (retras_motiv IS NULL)))); '
      || 'ctc_responsabili_employee_id_fkey=FOREIGN KEY (employee_id) REFERENCES employees(id); '
      || 'ctc_responsabili_motiv_ck=CHECK (((length(motiv) <= 500) AND ((retras_motiv IS NULL) OR ((retras_motiv ~ ''[^[:space:]]''::text) AND (length(retras_motiv) <= 500))))); '
      || 'ctc_responsabili_perioada_ck=CHECK (((pana_la IS NULL) OR (pana_la >= de_la))); '
      || 'ctc_responsabili_pkey=PRIMARY KEY (id)' THEN
    RAISE EXCEPTION '20270121a post: constrangerile rubricii: %', v_rau;
  END IF;
  SELECT string_agg(i.indexrelid::regclass::text || '=' || pg_get_indexdef(i.indexrelid), '; ' ORDER BY i.indexrelid::regclass::text) INTO v_rau FROM pg_index i WHERE i.indrelid = 'public.ctc_responsabili'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_responsabili_activ_uq=CREATE UNIQUE INDEX ctc_responsabili_activ_uq ON public.ctc_responsabili USING btree (employee_id) WHERE activ; '
      || 'ctc_responsabili_pkey=CREATE UNIQUE INDEX ctc_responsabili_pkey ON public.ctc_responsabili USING btree (id)' THEN
    RAISE EXCEPTION '20270121a post: indexurile rubricii: %', v_rau;
  END IF;
  SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
                    || ':' || (SELECT string_agg(pg_get_userbyid(r), ',') FROM unnest(p.polroles) r), '; ') INTO v_rau
    FROM pg_policy p WHERE p.polrelid = 'public.ctc_responsabili'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_responsabili_citire:r:true:(auth.uid() IS NOT NULL):-:authenticated' THEN
    RAISE EXCEPTION '20270121a post: politicile rubricii: %', coalesce(v_rau, 'niciuna');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('S', c.relowner))) e
              WHERE c.oid = 'public.ctc_responsabili_id_seq'::regclass AND e.grantee <> c.relowner)
     OR (SELECT count(*) FROM public.ctc_responsabili) <> 0 THEN
    RAISE EXCEPTION '20270121a post: secventa rubricii are drepturi pentru clienti sau rubrica nu e goala';
  END IF;
  -- funcțiile fn_sud_: 27 (26 + fn_sud_drept_buletine); DEFINER toate în afara celor pure / ajutătoare; cale sigură; proprietar postgres; fără EXECUTE
  -- pentru anon / PUBLIC / service_role; EXECUTE pentru authenticated pe toate, în afara celor 3 ajutătoare 20270116a (regula 20270120a + funcția nouă).
  -- Aceeași regulă pentru RPC-urile rubricii (fn_ctc_responsabil_*: DEFINER, EXECUTE doar authenticated).
  SELECT string_agg(p.proname, ', ') INTO v_rau FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_sud\_%' OR p.proname LIKE 'fn\_ctc\_responsabil\_%')
     AND (p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) <> 'postgres'
          OR p.prosecdef <> (p.proname NOT IN ('fn_sud_cod_normalizeaza', 'fn_sud_tronson_nr', 'fn_sud_citire_valida', 'fn_sud_doc_fisier_ok',
                                                'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
             <> (p.proname NOT IN ('fn_sud_doc_fisier_ok', 'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e
                      WHERE e.grantee = 0 OR e.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'service_role'))));
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270121a post: functiile fn_sud_ / fn_ctc_responsabil_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 27
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sud_drept_buletine') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_responsabil\_%') <> 2 THEN
    RAISE EXCEPTION '20270121a post: numarul functiilor fn_sud_ (asteptat 27, cu fn_sud_drept_buletine o singura data) / fn_ctc_responsabil_ (2)';
  END IF;
  -- funcția nouă: sql STABLE DEFINER boolean(bigint); RPC-urile rubricii: plpgsql VOLATILE DEFINER bigint
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_sud_drept_buletine(bigint)') AND l.lanname = 'sql' AND p.prosecdef AND p.provolatile = 's'
                    AND p.prorettype = 'boolean'::regtype AND p.proretset IS FALSE) THEN
    RAISE EXCEPTION '20270121a post: fn_sud_drept_buletine nu e sql STABLE SECURITY DEFINER RETURNS boolean';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
       WHERE p.oid IN (to_regprocedure('public.fn_ctc_responsabil_adauga(integer, date, text)'), to_regprocedure('public.fn_ctc_responsabil_retrage(bigint, text)'))
         AND l.lanname = 'plpgsql' AND p.prosecdef AND p.provolatile = 'v' AND p.prorettype = 'bigint'::regtype AND p.proretset IS FALSE) <> 2 THEN
    RAISE EXCEPTION '20270121a post: fn_ctc_responsabil_adauga / _retrage nu sunt plpgsql VOLATILE SECURITY DEFINER RETURNS bigint';
  END IF;
  -- corpurile: cele 7 noi (md5 din acest fișier) + cele NEATINSE (fn_sud_drept 20270114a și toți ceilalți apelanți ai nivelului 'scriere' — dovada că
  -- nimic din ce folosește azi 'scriere' nu s-a lărgit; exportul = 20270116a; normalizatorul = 20270120a)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's'),
          ('public.fn_ctc_responsabil_adauga(integer, date, text)', '404c499b3d3e0382ce23cde019f3d3af', 'plpgsql', 'v'),
          ('public.fn_ctc_responsabil_retrage(bigint, text)', 'fb04c221d35d4fbb693c4022a12b293f', 'plpgsql', 'v'),
          ('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)', '7bf3e77774e2bcea0b664f171fb40c68', 'plpgsql', 'v'),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', 'b1909f4f3b28c60578f1e65e3c32b35a', 'plpgsql', 'v'),
          ('public.fn_sud_citire_rezerva(bigint, text, text, uuid)', 'a8de7f10b5e9ae3fc8e6d4dade7d9f78', 'plpgsql', 'v'),
          ('public.fn_sud_citire_salveaza(uuid, jsonb, numeric, boolean, text)', '5e286d783881f9928893c3f27b69b274', 'plpgsql', 'v'),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', 's'),
          ('public.fn_sud_buletin_anuleaza(bigint, text)', 'ff29b2cb08bb1fecfd51efed31e5f153', 'plpgsql', 'v'),
          ('public.fn_sud_metode_seteaza(bigint, text[])', '3e702e5611f3b266cdfce511be9ab5f5', 'plpgsql', 'v'),
          ('public.fn_sud_sudura_elimina(bigint, text, text, text[])', 'f34081f489f84ab604edcfe710720f6e', 'plpgsql', 'v'),
          ('public.fn_sud_sudura_eliminare_retrage(bigint, text)', '33e42f1951bc81352b92e35987a89a1a', 'plpgsql', 'v'),
          ('public.fn_sud_export_deblocheaza(bigint, text, text, jsonb)', '200393e36cb62efef45efff41dae173f', 'plpgsql', 'v'),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', 'plpgsql', 'v'),
          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql', 'i')) a(semnatura, amprenta, limbaj, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile IS DISTINCT FROM a.vol) THEN
    RAISE EXCEPTION '20270121a post: corpurile noi nu sunt cele din aceasta migrare sau un corp neatins (fn_sud_drept, anulare, metode, eliminari, deblocare, export, normalizator) s-a schimbat';
  END IF;
  -- fără identitate: niciodată NULL, fals pe NULL / proiect inexistent (apelul ca postgres, fără JWT, = auth.uid() NULL)
  IF public.fn_sud_drept_buletine(NULL) IS DISTINCT FROM false OR public.fn_sud_drept_buletine(-1) IS DISTINCT FROM false THEN
    RAISE EXCEPTION '20270121a post: fn_sud_drept_buletine fara identitate nu intoarce fals';
  END IF;
  -- bucket-ul privat + EXACT cele 8 politici sud_ndt_ cu comanda, felul și rolurile lor (ca 20270114a); cele două de încărcare = definițiile noi
  -- (deparsate, cu spațiile albe reduse, parantezele păstrate); celelalte 6 nu numesc funcția nouă
  SELECT string_agg(coalesce(a.n, p.polname::text), ', ' ORDER BY coalesce(a.n, p.polname::text)) INTO v_rau
    FROM (VALUES ('sud_ndt_citire', 'r', true, '{authenticated}'), ('sud_ndt_incarcare', 'a', true, '{authenticated}'),
                 ('sud_ndt_sterge_orfan', 'd', true, '{authenticated}'), ('sud_ndt_r_sel', 'r', false, '{authenticated}'),
                 ('sud_ndt_r_ins', 'a', false, '{authenticated}'), ('sud_ndt_r_upd', 'w', false, '{public}'),
                 ('sud_ndt_r_del', 'd', false, '{authenticated}'), ('sud_ndt_r_anon', '*', false, '{anon}')) a(n, cmd, perm, roluri)
    FULL JOIN (SELECT * FROM pg_policy WHERE polrelid = 'storage.objects'::regclass AND polname LIKE 'sud\_ndt\_%') p ON p.polname = a.n
   WHERE a.n IS NULL OR p.polname IS NULL OR p.polcmd::text IS DISTINCT FROM a.cmd OR p.polpermissive IS DISTINCT FROM a.perm
      OR (SELECT array_agg(q.rol ORDER BY q.rol) FROM (SELECT CASE r WHEN 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS rol
                                                          FROM unnest(p.polroles) r) q)
         IS DISTINCT FROM a.roluri::text[];
  IF v_rau IS NOT NULL OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-ndt' AND public IS FALSE) THEN
    RAISE EXCEPTION '20270121a post: bucket izo-ndt / politicile lui: %', coalesce(v_rau, 'bucket');
  END IF;
  IF (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare' AND p.polqual IS NULL)
     IS DISTINCT FROM '((bucket_id = ''izo-ndt''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept_buletine((split_part(objects.name, ''/''::text, 1))::bigint) AS fn_sud_drept_buletine))'
     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins' AND p.polqual IS NULL)
     IS DISTINCT FROM '((bucket_id IS DISTINCT FROM ''izo-ndt''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept_buletine((split_part(name, ''/''::text, 1))::bigint) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))' THEN
    RAISE EXCEPTION '20270121a post: politicile sud_ndt_incarcare / sud_ndt_r_ins nu au definitiile acestei migrari';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\_ndt\_%'
              AND p.polname NOT IN ('sud_ndt_incarcare', 'sud_ndt_r_ins')
              AND (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) LIKE '%fn_sud_drept_buletine%') THEN
    RAISE EXCEPTION '20270121a post: o politica de citire / stergere numeste dreptul buletinelor (citirea si stergerea raman la nivelul citire)';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: politicile de pe storage.objects sunt în perimetru;
  -- amprentele porților nu se schimbă — nimic izo_ / executie_, rubrica e în afara perimetrului — deci ștampilele recalculate ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270121a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270121a_izometrie_ndt_drept_ctc:' || txid_current() THEN
    RAISE EXCEPTION '20270121a: garda final invalida';
  END IF;
  RAISE NOTICE '20270121a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
