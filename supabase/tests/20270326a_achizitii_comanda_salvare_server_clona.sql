-- Proba pe CLONA pentru 20270326a (salvarea comenzii furnizor pe server, atomic). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA
-- aplicarea migrarii prin runner (apply -> revenire -> re-apply). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270326a_achizitii_comanda_salvare_server_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Datele probei sunt CREATE DE EA prin functia noua (comenzi cu persoana de contact 'Proba 20270326a', repere PROBA326_R<n>_<txid>), ca utilizator
-- logat (rol authenticated + JWT de owner), exact ca ecranul: fn_cf_salveaza(p_cheie, p_comanda_id, p_versiune, p_antet, p_linii, p_mod).
-- Ce dovedeste (orice abatere = EXCEPTION, ON_ERROR_STOP, ROLLBACK) - scenariile P1 din review-urile r63 (#1527 r4, #1540 r5, Acces r4 / r5):
--   S1 creare (draft, 3 repere 8 x 100 lei = 2.400): antet + repere intr-un apel; aceeasi cheie = acelasi raspuns (reluat), fara a doua comanda;
--      aceeasi cheie cu alta incarcatura = CF_CHEIE_ALTI_PARAMETRI; fara JWT / cont fara drept = 42501, nimic scris.
--   S2 emitere: cu versiunea citita = emisa (PDF-ul comenzii, data); PDF-ul altei comenzi = CF_PDF_INVALID; comanda de 2.600 lei fara aprobare =
--      CF_PRAG_APROBARE (ramane draft); cu aprobarea completa = emisa; emiterea a doua oara (versiune veche, deja emisa) = CF_COMANDA_INVALIDA.
--   S3 "Modifica repere" pe comanda EMISA: 8/8/8 -> 7/11/6 TRECE (totalul final e acelasi 2.400; starea intermediara 7/11/8 = 2.600 nu conteaza);
--      7/11/6 -> 7/11/8 (2.600) = CF_PRAG_APROBARE, nimic scris (nici versiunea); 2.499,996 lei = CF_PRAG_APROBARE cu mesajul FUNCTIEI
--      ("la / peste pragul": rotunjit la bani e 2.500; plasa pe linii, nerotunjita, l-ar fi lasat) - dovada ca pragul il judeca functia, pe
--      totalul final; scaderea (7/11/5) trece.
--   S4 pragul pe NUMERIC, rotunjit la bani: (15 x 32,80 + 8) x 5 = exact 2.500 lei -> emiterea fara aprobare = refuz (pe float ar fi 2.499,99...);
--      (15 x 32,79 + 8) x 5 = 2.499,25 -> trece.
--   S5 versiunea: clientul vechi (versiunea citita cu o secunda inaintea celei din baza) -> raspuns {ok:false, conflict:true, versiune, linii} FARA
--      scriere si FARA inchiderea intentiei (aceeasi cheie merge apoi cu versiunea curenta); valorile citite pe reper diferite = conflict; reper
--      lipsa din lista = conflict; reper fara valorile citite = CF_LINIE_CITIT_LIPSA. (Intr-o singura tranzactie now() e constant, deci
--      versiunea nu se poate misca AICI printr-o scriere; mutarea ei reala o dovedesc proba locala PGlite - tranzactii separate - si proba de
--      concurenta, C4.)
--   S6 legatura cu cererea interna (pe primul proiect de pe clona; fara proiect = NEACOPERIT): reper legat -> cantitate sub cea ceruta =
--      CF_LEGATURA_CANTITATE; alt material = CF_LEGATURA_MATERIAL; comanda mutata pe alt proiect = CF_LEGATURA_PROIECT; felul schimbat =
--      CF_LEGATURA_SERVICII; desprinderea explicita trece (legatura NULL); legarea de o cerere anulata / inexistenta = CF_LEGATURA_INVALIDA.
--   S7 scrierea DIRECTA pe repere (client vechi) ramane judecata de plasa pe linii (CF_PRAG_APROBARE "prin repere").
--   S8 comanda telefonica (fara_formular): se naste emisa fara judecata pragului (3.000 lei); trecerea in formala = CF_PRAG_APROBARE.
--   S9 calea functiei, EXACT ca din PostgREST (apel direct, la nivelul de sus al tranzactiei, fara functie intermediara): pe o comanda emisa in
--      EUR la curs 5 cu 4 x 100 EUR (2.000 lei), o salvare cu cursul corectat la 4,9 SI cantitatea 5 trece (5 x 100 x 4,9 = 2.450 lei: judecata
--      pe antetul si reperele FINALE); aceeasi salvare printr-o functie intermediara (pg_temp.p_s, ca restul probei) = CF_PRAG_APROBARE "prin
--      repere" (plasa pe linii ramane activa cand stiva nu e exact cea a apelului direct: ancora e stricta).
--   Runda 4 (review r63 pe #1541):
--   S10 lista goala: o salvare care ar lasa fara repere o comanda cu repere = CF_FARA_LINII (formularul, modul linii fara confirmare, confirmarea
--      ca text, lista [] = conflict), nimic scris; doar modul linii cu goleste_confirmat = true (boolean) sterge ultimul reper.
--   S11 emiterea comenzii aprobate de catre ultimul aprobator FARA dreptul general: modul emite_aprobare (aprobare incompleta = refuz; alt mod
--      = 42501; alta comanda, fara randul lui de aprobare = 42501); cu aprobarea completa = emisa, emisa_de = el, intentia inchisa pe el, reluarea
--      cu aceeasi cheie = acelasi raspuns.
--   S12 confirmarea juridica: identitatea si data din sesiune la reconfirmarea explicita si la orice schimbare de furnizor; furnizorul schimbat
--      fara confirmare = confirmarea cade; bifa pastrata fara reconfirmare = confirmarea veche ramane (a altcuiva, alta data).
--   S13 reper legat de o linie de cerere care azi nu respecta regulile (UM diferit, cantitate sub cea ceruta - legatura veche): termenul si
--      observatiile se schimba; UM-ul schimbat / cantitatea scazuta = refuz; cantitatea crescuta trece.
--   Runda 5 (review r63 pe #1541 r4): S12 isi creeaza singura cei doi furnizori si al doilea cont (in tranzactia anulata).
--   S14 reper primit partial (10 comandate, 4 primite prin fn_cf_receptie_adauga): 8 trece; exact 4 trece; 3 = CF_CANTITATE_SUB_PRIMIT;
--      materialul = CF_MATERIAL_RECEPTIONAT.
--   S15 comanda telefonica dubla: linia cererii deja pe o comanda activa = CF_LEGATURA_REPARTIZATA cu numarul ei (telefonica si draft), nicio
--      comanda noua; dupa anularea comenzii care o tinea, linia se comanda din nou. r7: la EMITERE nimic refuzat - doua ciorne legitime pe
--      aceeasi linie de cerere (DN50 / DN80 in specificatii, a doua legata pe o cale directa) se emit amandoua.
--   Runda 6 (review r63 pe #1541 r5):
--   S16 pe comanda EMISA legata, reducerea sub cererea interna (10 -> 8 dupa 4 primite) pastreaza legatura, iar o noua telefonica pe aceeasi linie
--      = CF_LEGATURA_REPARTIZATA; r7: o ciorna din formular legata automat de aceeasi linie se emite; cererea 10 m cu doua comenzi (10 m si
--      10 buc) legate de potrivirea automata: ambele se emit.
--   Runda 7 (review r63 pe #1541 r6):
--   S17 formularul deschis pe ciorna, comanda emisa si receptionata intre timp: salvarea veche (pret 100 -> 150; desprindere + 8) =
--      CF_EMISA_INTRE_TIMP si dupa reluarea cu versiunea noua, nimic scris; fara starea citita = CF_STATUS_CITIT_LIPSA; la creare = CF_ANTET_INVALID.
--   (Formularul trimite starea citita la deschidere; pg_temp.p_s o pune pe cea de ACUM cand apelul nu o da explicit.)
-- Iesirea: NOTICE "OK S1".."OK S17" / "NEACOPERIT S<n>" si, la final, "PROBA_20270326a_GATA neacoperite=<n>".
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_temp;

DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)')) IS DISTINCT FROM '55e50b70fb567fe1827eab88fd075e2c'
     OR (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_cfl_prag_aprobare()')) IS DISTINCT FROM '58db3d231962c50b4b4823df355bf839'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.comenzi_furnizor_intentii'::regclass AND k.conname = 'comenzi_furnizor_intentii_rpc_check') NOT LIKE '%''fn_cf_salveaza''::text%' THEN
    RAISE EXCEPTION 'PROBA: 20270326a nu e aplicata pe clona (corpurile livrate / CHECK-ul jurnalului lipsesc)';
  END IF;
  IF has_function_privilege('anon', 'public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: drepturile pe fn_cf_salveaza nu sunt cele livrate (doar authenticated)';
  END IF;
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA: niciun owner pe clona'; END IF;
  PERFORM set_config('proba.sufix', txid_current()::text, true);
  PERFORM set_config('proba.neacoperit', '0', true);
  IF EXISTS (SELECT 1 FROM public.comenzi_furnizor c WHERE c.persoana_contact = 'Proba 20270326a') THEN
    RAISE EXCEPTION 'PROBA: au ramas comenzi de proba de la o rulare anterioara';
  END IF;
  RAISE NOTICE 'OK migrarea 20270326a aplicata; drepturile functiei = doar authenticated';
END $pre$;

-- rolul + JWT-ul unui cont ('' = logat fara JWT valid: claim gol; 'postgres' = inapoi la operator)
CREATE FUNCTION pg_temp.p_ca(p_sub text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF p_sub = 'postgres' THEN EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.jwt.claim.sub', '', true); RETURN; END IF;
  PERFORM set_config('request.jwt.claim.sub', p_sub, true);
  PERFORM set_config('request.jwt.claims', CASE WHEN p_sub = '' THEN jsonb_build_object('role', 'authenticated')::text ELSE jsonb_build_object('sub', p_sub, 'role', 'authenticated')::text END, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $h$;
-- apelul functiei ca un cont; intoarce jsonb-ul ei sau {"sqlstate", "cod", "mesaj"} la refuz (codul CF_* din mesaj)
-- r7: formularul (modul salveaza, comanda existenta) trimite starea citita la deschidere; daca apelul nu o da explicit, proba pune starea de
-- ACUM (ca un ecran deschis chiar inainte); cheia _fara_status = apel fara stare (refuzul CF_STATUS_CITIT_LIPSA, S17)
CREATE FUNCTION pg_temp.p_s(p_sub text, p_cheie uuid, p_id bigint, p_ver timestamptz, p_antet jsonb, p_linii jsonb, p_mod text) RETURNS jsonb LANGUAGE plpgsql AS $h$
DECLARE r jsonb; a jsonb := p_antet;
BEGIN
  IF p_mod = 'salveaza' AND p_id IS NOT NULL AND jsonb_typeof(a) = 'object' THEN
    IF a ? '_fara_status' THEN
      a := a - '_fara_status';
    ELSIF NOT (a ? 'status_citit') THEN
      a := a || jsonb_build_object('status_citit', coalesce((SELECT c.status FROM public.comenzi_furnizor c WHERE c.id = p_id), 'draft'));
    END IF;
  END IF;
  PERFORM pg_temp.p_ca(p_sub);
  BEGIN
    r := public.fn_cf_salveaza(p_cheie, p_id, p_ver, a, p_linii, p_mod);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.p_ca('postgres');
    RETURN jsonb_build_object('sqlstate', SQLSTATE, 'cod', substring(SQLERRM FROM '^(CF_[A-Z_]+):'), 'mesaj', left(SQLERRM, 300));
  END;
  PERFORM pg_temp.p_ca('postgres');
  RETURN r;
END $h$;
-- versiunea comenzii; starea ei (status + reperele, fara versiune) pentru "nimic scris"
CREATE FUNCTION pg_temp.p_ver(p_cf bigint) RETURNS timestamptz LANGUAGE sql AS $h$ SELECT c.updated_at FROM public.comenzi_furnizor c WHERE c.id = p_cf $h$;
CREATE FUNCTION pg_temp.p_stare(p_cf bigint) RETURNS text LANGUAGE sql AS $h$
  SELECT c.status || ':' || coalesce(c.proiect_id::text, '-') || ':' || c.fara_formular::text || ':' || c.este_servicii::text || '/'
         || coalesce((SELECT string_agg(l.id::text || '=' || l.cantitate::text || 'x' || coalesce(l.pret_unitar::text, '-') || ':' || l.denumire || ':' || coalesce(l.comanda_linie_id::text, '-'), ',' ORDER BY l.id)
                        FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_cf), '')
    FROM public.comenzi_furnizor c WHERE c.id = p_cf $h$;
-- reperele asa cum le-ar trimite ecranul in modul "linii": fiecare rand existent cu valorile CITITE (citit) si cantitatea noua din lista
CREATE FUNCTION pg_temp.p_trimise(p_cf bigint, p_cant numeric[]) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'denumire', x.denumire, 'um', x.um, 'cantitate', p_cant[x.n], 'pret_unitar', x.pret_unitar,
                    'termen_livrare', x.termen_livrare, 'observatii', x.observatii, 'display_order', x.display_order,
                    'citit', jsonb_build_object('denumire', x.denumire, 'um', x.um, 'cantitate', x.cantitate, 'pret_unitar', x.pret_unitar, 'termen_livrare', x.termen_livrare,
                                                'observatii', x.observatii, 'comanda_linie_id', x.comanda_linie_id)) ORDER BY x.n), '[]'::jsonb)
    FROM (SELECT l.*, row_number() OVER (ORDER BY l.id) AS n FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_cf) x $h$;
CREATE FUNCTION pg_temp.p_g(p text) RETURNS text LANGUAGE sql STABLE AS $h$ SELECT nullif(current_setting('proba.' || p, true), '') $h$;
GRANT EXECUTE ON FUNCTION pg_temp.p_ca(text), pg_temp.p_s(text, uuid, bigint, timestamptz, jsonb, jsonb, text), pg_temp.p_ver(bigint), pg_temp.p_stare(bigint),
  pg_temp.p_trimise(bigint, numeric[]), pg_temp.p_g(text) TO authenticated;

-- S1: crearea (draft) intr-un apel; reluarea; alta incarcatura; identitatea
DO $s1$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); k uuid := gen_random_uuid(); r jsonb; r2 jsonb; cf bigint; antet jsonb; lin jsonb; n int;
BEGIN
  antet := jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a');
  lin := jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R1_' || s, 'um', 'buc', 'cantitate', 8, 'pret_unitar', 100),
                           jsonb_build_object('denumire', 'PROBA326_R2_' || s, 'um', 'buc', 'cantitate', 8, 'pret_unitar', 100),
                           jsonb_build_object('denumire', 'PROBA326_R3_' || s, 'um', 'buc', 'cantitate', 8, 'pret_unitar', 100));
  -- fara JWT / cont necunoscut: 42501, nimic scris
  r := pg_temp.p_s('', k, NULL, NULL, antet, lin, 'salveaza');
  IF r ->> 'sqlstate' IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'PROBA S1: fara JWT trebuia 42501, a dat %', r; END IF;
  r := pg_temp.p_s('00000000-0000-4000-8000-0000000000aa', k, NULL, NULL, antet, lin, 'salveaza');
  IF r ->> 'sqlstate' IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'PROBA S1: contul fara drept trebuia 42501, a dat %', r; END IF;
  IF EXISTS (SELECT 1 FROM public.comenzi_furnizor c WHERE c.persoana_contact = 'Proba 20270326a') THEN RAISE EXCEPTION 'PROBA S1: refuzul de drept a scris comanda'; END IF;
  -- crearea
  r := pg_temp.p_s(own, k, NULL, NULL, antet, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S1: crearea a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint;
  SELECT count(*) INTO n FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf;
  IF n <> 3 OR (r ->> 'status') IS DISTINCT FROM 'draft' OR (r ->> 'total_lei')::numeric IS DISTINCT FROM 2400 OR jsonb_array_length(r -> 'linii') <> 3
     OR (SELECT c.numar_comanda IS NULL OR c.status <> 'draft' OR c.persoana_contact <> 'Proba 20270326a' FROM public.comenzi_furnizor c WHERE c.id = cf) THEN
    RAISE EXCEPTION 'PROBA S1: comanda creata nu e cea asteptata (3 repere, draft, 2400 lei): % / % repere', r, n;
  END IF;
  -- reluarea: acelasi raspuns, fara a doua comanda
  r2 := pg_temp.p_s(own, k, NULL, NULL, antet, lin, 'salveaza');
  IF (r2 ->> 'reluat')::boolean IS NOT TRUE OR (r2 ->> 'comanda_id')::bigint IS DISTINCT FROM cf
     OR (SELECT count(*) FROM public.comenzi_furnizor c WHERE c.persoana_contact = 'Proba 20270326a') <> 1 THEN
    RAISE EXCEPTION 'PROBA S1: reluarea cu aceeasi cheie trebuia sa intoarca acelasi rezultat (reluat), fara a doua comanda: %', r2;
  END IF;
  -- aceeasi cheie, alta incarcatura
  r2 := pg_temp.p_s(own, k, NULL, NULL, antet || jsonb_build_object('observatii', 'altceva'), lin, 'salveaza');
  IF r2 ->> 'cod' IS DISTINCT FROM 'CF_CHEIE_ALTI_PARAMETRI' THEN RAISE EXCEPTION 'PROBA S1: aceeasi cheie cu alta incarcatura trebuia CF_CHEIE_ALTI_PARAMETRI, a dat %', r2; END IF;
  -- forma: creare fara repere, mod necunoscut, camp nepermis
  r2 := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, antet, '[]'::jsonb, 'salveaza');
  IF r2 ->> 'cod' IS DISTINCT FROM 'CF_FARA_LINII' THEN RAISE EXCEPTION 'PROBA S1: crearea fara repere trebuia CF_FARA_LINII, a dat %', r2; END IF;
  r2 := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), antet, NULL, 'altceva');
  IF r2 ->> 'cod' IS DISTINCT FROM 'CF_MOD_INVALID' THEN RAISE EXCEPTION 'PROBA S1: modul necunoscut trebuia CF_MOD_INVALID, a dat %', r2; END IF;
  r2 := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('emisa_de', own), NULL, 'salveaza');
  IF r2 ->> 'cod' IS DISTINCT FROM 'CF_ANTET_INVALID' THEN RAISE EXCEPTION 'PROBA S1: identitatea din incarcatura (emisa_de) trebuia CF_ANTET_INVALID, a dat %', r2; END IF;
  PERFORM set_config('proba.cf1', cf::text, true);
  RAISE NOTICE 'OK S1: creare draft 3 x (8 x 100) = 2400 lei intr-un apel (%); reluat cu aceeasi cheie; alta incarcatura CF_CHEIE_ALTI_PARAMETRI; fara JWT / fara drept 42501', r ->> 'numar_comanda';
END $s1$;

-- S2: emiterea (versiune + PDF + prag)
DO $s2$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); cf bigint := pg_temp.p_g('cf1')::bigint; r jsonb; v timestamptz; cf2 bigint; st text;
BEGIN
  v := pg_temp.p_ver(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, jsonb_build_object('data_emitere', current_date, 'pdf_comanda_path', '999999999/comanda.pdf'), NULL, 'emite');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PDF_INVALID' THEN RAISE EXCEPTION 'PROBA S2: PDF-ul altei comenzi trebuia CF_PDF_INVALID, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, NULL, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_VERSIUNE_LIPSA' THEN RAISE EXCEPTION 'PROBA S2: emiterea fara versiune trebuia CF_VERSIUNE_LIPSA, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, jsonb_build_object('data_emitere', current_date, 'pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' OR (r ->> 'versiune')::timestamptz IS DISTINCT FROM pg_temp.p_ver(cf)
     OR (SELECT c.status <> 'emisa' OR c.emisa_de::text IS DISTINCT FROM own OR c.pdf_comanda_path IS DISTINCT FROM cf::text || '/comanda.pdf' FROM public.comenzi_furnizor c WHERE c.id = cf) THEN
    RAISE EXCEPTION 'PROBA S2: emiterea cu versiunea citita a esuat: %', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_COMANDA_INVALIDA' THEN RAISE EXCEPTION 'PROBA S2: a doua emitere (versiune veche, deja emisa) trebuia CF_COMANDA_INVALIDA, a dat %', r; END IF;
  -- comanda de 2.600 lei: emiterea fara aprobare = refuz, ramane draft; cu aprobarea completa = emisa
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R4_' || s, 'um', 'buc', 'cantitate', 26, 'pret_unitar', 100)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S2: crearea comenzii de 2600 lei a esuat: %', r; END IF;
  cf2 := (r ->> 'comanda_id')::bigint;
  st := pg_temp.p_stare(cf2); v := pg_temp.p_ver(cf2);
  r := pg_temp.p_s(own, gen_random_uuid(), cf2, v, jsonb_build_object('pdf_comanda_path', cf2::text || '/comanda.pdf'), NULL, 'emite');
  -- refuzul FUNCTIEI (mesajul ei: "la / peste pragul"), dat inaintea scrierilor; trigger-ul antetului 20270325a ramane plasa (alt mesaj)
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%ajunge la 2600 lei, la / peste pragul%' OR pg_temp.p_stare(cf2) <> st OR pg_temp.p_ver(cf2) <> v THEN
    RAISE EXCEPTION 'PROBA S2: emiterea comenzii de 2600 lei fara aprobare trebuia CF_PRAG_APROBARE din functie (la / peste pragul), nimic scris, a dat %', r;
  END IF;
  INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) VALUES (cf2, own::uuid, 'aprobat', now());
  r := pg_temp.p_s(own, gen_random_uuid(), cf2, v, jsonb_build_object('pdf_comanda_path', cf2::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' THEN RAISE EXCEPTION 'PROBA S2: emiterea cu aprobarea completa a fost refuzata: %', r; END IF;
  PERFORM set_config('proba.cf2', cf2::text, true);
  RAISE NOTICE 'OK S2: emitere cu versiune + PDF; PDF strain CF_PDF_INVALID; fara versiune CF_VERSIUNE_LIPSA; 2600 lei fara aprobare CF_PRAG_APROBARE (nimic scris), cu aprobare emisa; a doua emitere CF_COMANDA_INVALIDA';
END $s2$;

-- S3: "Modifica repere" pe comanda emisa: 8/8/8 -> 7/11/6 trece; 7/11/8 refuz fara scriere; scaderea trece
DO $s3$
DECLARE own text := pg_temp.p_g('owner'); cf bigint := pg_temp.p_g('cf1')::bigint; r jsonb; st text; v timestamptz; cant text; lin jsonb;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]), 'linii');
  SELECT string_agg(l.cantitate::text, '/' ORDER BY l.id) INTO cant FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR cant <> '7/11/6' OR (r ->> 'total_lei')::numeric <> 2400 THEN
    RAISE EXCEPTION 'PROBA S3: 8/8/8 -> 7/11/6 pe comanda emisa trebuia sa treaca (total 2400), a dat % (cantitati %)', r, cant;
  END IF;
  st := pg_temp.p_stare(cf); v := pg_temp.p_ver(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 8]::numeric[]), 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%ajunge la 2600 lei%' OR pg_temp.p_stare(cf) <> st OR pg_temp.p_ver(cf) <> v THEN
    RAISE EXCEPTION 'PROBA S3: 7/11/6 -> 7/11/8 (2600 lei) trebuia CF_PRAG_APROBARE fara nicio scriere, a dat % (stare %)', r, pg_temp.p_stare(cf);
  END IF;
  -- 2499.996 lei (700 + 1100 + 6 x 116.666): rotunjit la bani = 2500 -> refuzul FUNCTIEI (mesajul ei: "la / peste pragul"); plasa pe linii,
  -- nerotunjita (2499.996 < 2500), l-ar fi lasat sa treaca - deci pragul il judeca functia, pe totalul final
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]), '{2,pret_unitar}', to_jsonb(116.666::numeric));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%ajunge la 2500 lei, la / peste pragul%' OR pg_temp.p_stare(cf) <> st OR pg_temp.p_ver(cf) <> v THEN
    RAISE EXCEPTION 'PROBA S3: 2499.996 lei (rotunjit 2500) trebuia CF_PRAG_APROBARE din functie (la / peste pragul), fara scriere, a dat %', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 5]::numeric[]), 'linii');
  SELECT string_agg(l.cantitate::text, '/' ORDER BY l.id) INTO cant FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR cant <> '7/11/5' THEN RAISE EXCEPTION 'PROBA S3: scaderea 7/11/6 -> 7/11/5 trebuia sa treaca, a dat % (%)', r, cant; END IF;
  -- inapoi la 7/11/6 pentru S5 / S7
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S3: readucerea la 7/11/6 a esuat: %', r; END IF;
  RAISE NOTICE 'OK S3: pe comanda emisa 8/8/8 -> 7/11/6 trece (2400); 7/11/8 = CF_PRAG_APROBARE 2600 fara scriere; 2499.996 = refuzul functiei (rotunjit 2500); scaderea trece';
END $s3$;

-- S4: pragul pe numeric, rotunjit la bani: (15 x 32.80 + 8) x 5 = exact 2500 -> refuz; 2499.25 -> trece
DO $s4$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); r jsonb; cf bigint; v timestamptz; lin jsonb;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'EUR', 'curs_ron', 5, 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R5_' || s, 'um', 'buc', 'cantitate', 15, 'pret_unitar', 32.80),
                           jsonb_build_object('denumire', 'PROBA326_R6_' || s, 'um', 'buc', 'cantitate', 1, 'pret_unitar', 8)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'total_lei')::numeric <> 2500 THEN RAISE EXCEPTION 'PROBA S4: crearea comenzii EUR (500 EUR x 5 = 2500) a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint; v := pg_temp.p_ver(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%ajunge la 2500 lei%' THEN
    RAISE EXCEPTION 'PROBA S4: emiterea la exact 2500 lei ((15 x 32.80 + 8) x 5, pe numeric) trebuia CF_PRAG_APROBARE, a dat %', r;
  END IF;
  lin := pg_temp.p_trimise(cf, ARRAY[15, 1]::numeric[]);
  lin := jsonb_set(lin, '{0,pret_unitar}', to_jsonb(32.79::numeric));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'total_lei')::numeric <> 2499.25 THEN RAISE EXCEPTION 'PROBA S4: pretul 32.79 (2499.25 lei) pe draft trebuia sa treaca: %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' THEN RAISE EXCEPTION 'PROBA S4: emiterea la 2499.25 lei trebuia sa treaca: %', r; END IF;
  RAISE NOTICE 'OK S4: (15 x 32.80 + 8) x 5 = exact 2500 lei pe numeric -> CF_PRAG_APROBARE la emitere; 2499.25 trece';
END $s4$;

-- S5: versiunea (antet / repere / multime) -> conflict fara scriere, intentia ramane deschisa; reper fara "citit"
DO $s5$
DECLARE own text := pg_temp.p_g('owner'); cf bigint := pg_temp.p_g('cf1')::bigint; k uuid := gen_random_uuid(); r jsonb; v_veche timestamptz; st text; lin jsonb;
BEGIN
  st := pg_temp.p_stare(cf);
  -- clientul vechi: a citit comanda cu o secunda inainte ca altcineva sa o salveze (intr-o singura tranzactie now() e constant, deci versiunea
  -- nu se poate misca AICI printr-o scriere; mutarea ei reala o dovedesc proba locala PGlite si proba de concurenta C4)
  v_veche := pg_temp.p_ver(cf) - interval '1 second';
  r := pg_temp.p_s(own, k, cf, v_veche, '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 5]::numeric[]), 'linii');
  IF (r ->> 'conflict')::boolean IS NOT TRUE OR (r ->> 'ok')::boolean IS NOT FALSE OR jsonb_array_length(r -> 'linii') <> 3 OR (r ->> 'versiune')::timestamptz IS DISTINCT FROM pg_temp.p_ver(cf)
     OR pg_temp.p_stare(cf) <> st OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_intentii i WHERE i.cheie = k) THEN
    RAISE EXCEPTION 'PROBA S5: versiunea veche trebuia raspuns conflict cu starea curenta, nimic scris, intentia deschisa; a dat % (stare %)', r, pg_temp.p_stare(cf);
  END IF;
  -- aceeasi cheie, cu versiunea curenta: trece (intentia nu fusese inchisa)
  r := pg_temp.p_s(own, k, cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 5]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_intentii i WHERE i.cheie = k AND i.rpc = 'fn_cf_salveaza') THEN
    RAISE EXCEPTION 'PROBA S5: aceeasi cheie cu versiunea noua trebuia sa treaca si sa inchida intentia: %', r;
  END IF;
  st := pg_temp.p_stare(cf);
  -- valorile citite pe reper diferite de baza: conflict
  lin := pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]);
  lin := jsonb_set(lin, '{0,citit,cantitate}', to_jsonb(99::numeric));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'linii');
  IF (r ->> 'conflict')::boolean IS NOT TRUE OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S5: valorile citite diferite trebuiau conflict fara scriere, a dat %', r; END IF;
  -- un reper lipsa din lista (necunoscut ecranului): conflict
  lin := pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin - 2, 'linii');
  IF (r ->> 'conflict')::boolean IS NOT TRUE OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S5: reperul lipsa din lista trebuia conflict fara scriere, a dat %', r; END IF;
  -- reper fara valorile citite: refuz
  lin := pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]);
  lin := jsonb_set(lin, '{0}', (lin -> 0) - 'citit');
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LINIE_CITIT_LIPSA' THEN RAISE EXCEPTION 'PROBA S5: reperul fara citit trebuia CF_LINIE_CITIT_LIPSA, a dat %', r; END IF;
  -- inapoi la 7/11/6 pentru S7
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[7, 11, 6]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S5: readucerea la 7/11/6 a esuat: %', r; END IF;
  RAISE NOTICE 'OK S5: versiune veche / citit diferit / reper lipsa = conflict cu starea curenta, nimic scris, intentia deschisa (aceeasi cheie trece apoi); fara citit = CF_LINIE_CITIT_LIPSA';
END $s5$;

-- S6: legatura cu cererea interna (pe primul proiect de pe clona)
DO $s6$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); p bigint; ci bigint; cl bigint; r jsonb; cf bigint; lin jsonb; st text; den text := 'PROBA326_R7_' || pg_temp.p_g('sufix');
BEGIN
  SELECT min(x.id) INTO p FROM public.executie_proiecte x;
  IF p IS NULL THEN
    PERFORM set_config('proba.neacoperit', '1', true);
    RAISE NOTICE 'NEACOPERIT S6: pe clona nu exista niciun proiect (executie_proiecte); legatura cu cererea interna nu se poate proba';
    RETURN;
  END IF;
  INSERT INTO public.comenzi (numar_comanda, status, proiect_id) VALUES ('PROBA326_CI_' || s, 'in_lucru', p) RETURNING id INTO ci;
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den, 'buc', 10) RETURNING id INTO cl;
  -- legatura la o linie inexistenta = refuz
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 1, 'comanda_linie_id', 0)), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_INVALIDA' THEN RAISE EXCEPTION 'PROBA S6: legatura la o linie de cerere inexistenta trebuia CF_LEGATURA_INVALIDA, a dat %', r; END IF;
  -- crearea cu legatura explicita
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r -> 'linii' -> 0 ->> 'comanda_linie_id')::bigint IS DISTINCT FROM cl THEN RAISE EXCEPTION 'PROBA S6: crearea cu reperul legat a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint; st := pg_temp.p_stare(cf);
  -- cantitatea sub cea ceruta (5 < 10), legat
  lin := pg_temp.p_trimise(cf, ARRAY[5]::numeric[]);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_CANTITATE' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S6: cantitatea sub cea ceruta pe reper legat trebuia CF_LEGATURA_CANTITATE, a dat %', r; END IF;
  -- alt material, legat
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,denumire}', to_jsonb(den || '_ALT'));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_MATERIAL' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S6: alt material pe reper legat trebuia CF_LEGATURA_MATERIAL, a dat %', r; END IF;
  -- comanda mutata de pe proiect (NULL), cu reper legat
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('proiect_id', NULL), pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_PROIECT' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S6: mutarea comenzii cu reper legat trebuia CF_LEGATURA_PROIECT, a dat %', r; END IF;
  -- felul schimbat (servicii), cu reper legat
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('este_servicii', true), pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_SERVICII' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S6: schimbarea felului cu reper legat trebuia CF_LEGATURA_SERVICII, a dat %', r; END IF;
  -- legatura schimbata fara desprindere explicita
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,comanda_linie_id}', 'null'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_DESPRINDERE' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S6: ruperea legaturii fara desprinde trebuia CF_LEGATURA_DESPRINDERE, a dat %', r; END IF;
  -- desprinderea explicita + cantitatea 5: trece, legatura NULL
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[5]::numeric[]), '{0,desprinde}', 'true'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l.comanda_linie_id IS NOT NULL OR l.cantitate <> 5 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf) THEN
    RAISE EXCEPTION 'PROBA S6: desprinderea explicita cu cantitatea 5 trebuia sa treaca (legatura NULL): %', r;
  END IF;
  -- legarea la loc (explicita, cantitatea 10): trece; apoi cererea anulata -> legarea din nou = refuz
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,comanda_linie_id}', to_jsonb(cl));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l.comanda_linie_id FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf) IS DISTINCT FROM cl THEN
    RAISE EXCEPTION 'PROBA S6: legarea explicita la loc trebuia sa treaca: %', r;
  END IF;
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,desprinde}', 'true'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S6: desprinderea a doua a esuat: %', r; END IF;
  UPDATE public.comenzi SET status = 'anulata' WHERE id = ci;
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,comanda_linie_id}', to_jsonb(cl));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_INVALIDA' THEN RAISE EXCEPTION 'PROBA S6: legarea de o cerere anulata trebuia CF_LEGATURA_INVALIDA, a dat %', r; END IF;
  RAISE NOTICE 'OK S6: reper legat de cererea interna: cantitate sub cerere / alt material / alt proiect / alt fel / rupere fara confirmare = refuz; desprinderea explicita trece; legarea de cerere inexistenta sau anulata = refuz';
END $s6$;

-- S7: scrierea directa pe repere (client vechi) ramane judecata de plasa pe linii
DO $s7$
DECLARE own text := pg_temp.p_g('owner'); cf bigint := pg_temp.p_g('cf1')::bigint; l3 bigint; st text;
BEGIN
  SELECT max(l.id) INTO l3 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf;
  st := pg_temp.p_stare(cf);
  PERFORM pg_temp.p_ca(own);
  BEGIN
    UPDATE public.comenzi_furnizor_linii SET cantitate = 8 WHERE id = l3;
    RAISE EXCEPTION 'PROBA S7: scrierea directa 7/11/6 -> 7/11/8 (2600 lei) pe comanda emisa a trecut de plasa pe linii';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'CF_PRAG_APROBARE:%prin repere%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.p_ca('postgres');
  IF pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S7: refuzul plasei a lasat ceva scris'; END IF;
  RAISE NOTICE 'OK S7: scrierea directa pe reper peste prag = CF_PRAG_APROBARE (plasa pe linii, in afara functiei)';
END $s7$;

-- S8: comanda telefonica (fara formular): emisa fara judecata; trecerea in formala = judecata ca o emitere
DO $s8$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); r jsonb; cf bigint; st text;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'fara_formular', true, 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R8_' || s, 'um', 'buc', 'cantitate', 30, 'pret_unitar', 100)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' OR (r ->> 'total_lei')::numeric <> 3000
     OR (SELECT c.emisa_de::text IS DISTINCT FROM own OR c.data_emitere IS NULL FROM public.comenzi_furnizor c WHERE c.id = (r ->> 'comanda_id')::bigint) THEN
    RAISE EXCEPTION 'PROBA S8: comanda telefonica de 3000 lei trebuia sa se nasca emisa, fara judecata pragului: %', r;
  END IF;
  cf := (r ->> 'comanda_id')::bigint; st := pg_temp.p_stare(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('fara_formular', false), pg_temp.p_trimise(cf, ARRAY[30]::numeric[]), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%ajunge la 3000 lei, la / peste pragul%' OR pg_temp.p_stare(cf) <> st THEN
    RAISE EXCEPTION 'PROBA S8: trecerea telefonica -> formala la 3000 lei trebuia CF_PRAG_APROBARE din functie (la / peste pragul), a dat %', r;
  END IF;
  RAISE NOTICE 'OK S8: telefonica de 3000 lei emisa fara judecata; trecerea in formala = CF_PRAG_APROBARE';
END $s8$;

-- S9: calea functiei, exact ca din PostgREST (apel direct la nivelul de sus): cursul corectat + cantitatea marita in aceeasi salvare
DO $s9a$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); r jsonb; cf bigint;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'EUR', 'curs_ron', 5, 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R9_' || s, 'um', 'buc', 'cantitate', 4, 'pret_unitar', 100)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'total_lei')::numeric <> 2000 THEN RAISE EXCEPTION 'PROBA S9: crearea comenzii EUR 4 x 100 la curs 5 a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S9: emiterea comenzii de 2000 lei a esuat: %', r; END IF;
  PERFORM set_config('proba.cf9', cf::text, true);
  PERFORM set_config('proba.v9', pg_temp.p_ver(cf)::text, true);
  PERFORM set_config('proba.l9', pg_temp.p_trimise(cf, ARRAY[5]::numeric[])::text, true);
END $s9a$;
-- apelul DIRECT (nicio functie intermediara in stiva, ca o cerere PostgREST): ca owner-ul, cursul 4.9 si cantitatea 5 -> 2450 lei
SELECT pg_temp.p_ca(pg_temp.p_g('owner'));
SELECT set_config('proba.r9', public.fn_cf_salveaza(gen_random_uuid(), pg_temp.p_g('cf9')::bigint, pg_temp.p_g('v9')::timestamptz,
                                                    '{"curs_ron": 4.9, "status_citit": "emisa"}'::jsonb, pg_temp.p_g('l9')::jsonb, 'salveaza')::text, true);
SELECT pg_temp.p_ca('postgres');
DO $s9b$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); cf bigint := pg_temp.p_g('cf9')::bigint; r jsonb := pg_temp.p_g('r9')::jsonb; cf2 bigint; st text;
BEGIN
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'total_lei')::numeric <> 2450 OR (r ->> 'status') IS DISTINCT FROM 'emisa'
     OR (SELECT c.curs_ron <> 4.9 OR c.status <> 'emisa' FROM public.comenzi_furnizor c WHERE c.id = cf)
     OR (SELECT l.cantitate <> 5 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf) THEN
    RAISE EXCEPTION 'PROBA S9: apelul direct cu cursul 4.9 + cantitatea 5 (2450 lei) trebuia sa treaca, a dat %', r;
  END IF;
  -- aceeasi salvare printr-o functie intermediara (stiva nu mai e cea a apelului direct): plasa pe linii judeca starea de dupa repere, cu
  -- cursul VECHI (5 x 100 x 5 = 2500) -> CF_PRAG_APROBARE "prin repere"; nimic scris
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'EUR', 'curs_ron', 5, 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R10_' || s, 'um', 'buc', 'cantitate', 4, 'pret_unitar', 100)), 'salveaza');
  cf2 := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), cf2, pg_temp.p_ver(cf2), jsonb_build_object('pdf_comanda_path', cf2::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S9: emiterea celei de-a doua comenzi a esuat: %', r; END IF;
  st := pg_temp.p_stare(cf2);
  r := pg_temp.p_s(own, gen_random_uuid(), cf2, pg_temp.p_ver(cf2), '{"curs_ron": 4.9}'::jsonb, pg_temp.p_trimise(cf2, ARRAY[5]::numeric[]), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_PRAG_APROBARE' OR r ->> 'mesaj' NOT LIKE '%prin repere%' OR pg_temp.p_stare(cf2) <> st THEN
    RAISE EXCEPTION 'PROBA S9: printr-o functie intermediara plasa pe linii trebuia sa refuze (CF_PRAG_APROBARE prin repere), a dat %', r;
  END IF;
  RAISE NOTICE 'OK S9: apel direct (ca PostgREST): curs 4.9 + cantitate 5 trece (2450 lei, judecata pe starea finala); printr-o functie intermediara plasa pe linii refuza (ancora stricta)';
END $s9b$;

-- S10 (r4): lista goala nu sterge reperele; doar stergerea explicita a ultimului reper (modul linii, goleste_confirmat = true)
DO $s10$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); r jsonb; cf bigint; st text; v timestamptz; toate jsonb;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R11_' || s, 'um', 'buc', 'cantitate', 2, 'pret_unitar', 10),
                           jsonb_build_object('denumire', 'PROBA326_R12_' || s, 'um', 'buc', 'cantitate', 3, 'pret_unitar', 10)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S10: crearea comenzii cu 2 repere a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint; st := pg_temp.p_stare(cf); v := pg_temp.p_ver(cf);
  SELECT jsonb_agg(e.value || '{"sterge": true}'::jsonb ORDER BY e.ordinality) INTO toate FROM jsonb_array_elements(pg_temp.p_trimise(cf, ARRAY[2, 3]::numeric[])) WITH ORDINALITY e;
  -- formularul (salveaza) cu toate reperele sterse: refuz
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, toate, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_FARA_LINII' OR pg_temp.p_stare(cf) <> st OR pg_temp.p_ver(cf) <> v THEN
    RAISE EXCEPTION 'PROBA S10: formularul care ar goli comanda trebuia CF_FARA_LINII, nimic scris, a dat %', r;
  END IF;
  -- modul linii, fara confirmare / confirmarea ca text: refuz
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, toate, 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_FARA_LINII' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S10: modul linii fara confirmare trebuia CF_FARA_LINII, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{"goleste_confirmat": "true"}'::jsonb, toate, 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_FARA_LINII' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S10: confirmarea ca text trebuia CF_FARA_LINII, a dat %', r; END IF;
  -- confirmarea nu e un camp al formularului
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{"goleste_confirmat": true}'::jsonb, toate, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_ANTET_INVALID' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S10: goleste_confirmat in formular trebuia CF_ANTET_INVALID, a dat %', r; END IF;
  -- lista goala (tab care nu stie de repere): conflict, nimic scris
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{}'::jsonb, '[]'::jsonb, 'salveaza');
  IF (r ->> 'conflict')::boolean IS NOT TRUE OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S10: lista goala trebuia conflict fara scriere, a dat %', r; END IF;
  -- stergerea explicita, confirmata: trece, comanda ramane fara repere
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v, '{"goleste_confirmat": true}'::jsonb, toate, 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf) THEN
    RAISE EXCEPTION 'PROBA S10: stergerea confirmata a ultimelor repere trebuia sa treaca: %', r;
  END IF;
  RAISE NOTICE 'OK S10: golirea comenzii fara confirmare (formular / linii / confirmare text / lista goala) = refuz sau conflict, nimic scris; doar linii + goleste_confirmat = true sterge';
END $s10$;

-- S11 (r4): ultimul aprobator, fara dreptul general, emite comanda aprobata (modul emite_aprobare)
DO $s11$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); x text; r jsonb; r2 jsonb; cf bigint; cf_alta bigint; k uuid := gen_random_uuid(); st text; v timestamptz;
BEGIN
  SELECT p.id::text INTO x FROM public.profiles p WHERE p.id::text <> own AND NOT coalesce(public.fn_cf_drept_achizitii_intern(p.id), false) ORDER BY p.id LIMIT 1;
  IF x IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S11: pe clona nu exista niciun cont fara dreptul general pe Achizitii';
    RETURN;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R13_' || s, 'um', 'buc', 'cantitate', 26, 'pret_unitar', 100)), 'salveaza');
  cf := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R14_' || s, 'um', 'buc', 'cantitate', 26, 'pret_unitar', 100)), 'salveaza');
  cf_alta := (r ->> 'comanda_id')::bigint;
  IF cf IS NULL OR cf_alta IS NULL THEN RAISE EXCEPTION 'PROBA S11: crearea comenzilor de 2600 lei a esuat: %', r; END IF;
  -- trimise la aprobare (ca ecranul de azi); aprobatori: x (aprobat) si owner-ul (inca in asteptare); pe cealalta comanda x nu e aprobator
  UPDATE public.comenzi_furnizor SET status = 'in_aprobare' WHERE id IN (cf, cf_alta);
  INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) VALUES (cf, x::uuid, 'aprobat', now()), (cf, own::uuid, 'in_asteptare', NULL),
         (cf_alta, own::uuid, 'aprobat', now());
  st := pg_temp.p_stare(cf); v := pg_temp.p_ver(cf);
  -- aprobarea incompleta: refuz, nimic scris
  r := pg_temp.p_s(x, gen_random_uuid(), cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite_aprobare');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_APROBARE_INCOMPLETA' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S11: aprobarea incompleta trebuia CF_APROBARE_INCOMPLETA, a dat %', r; END IF;
  UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = cf AND profile_id = own::uuid;
  v := pg_temp.p_ver(cf);
  -- fara dreptul general: celelalte moduri = 42501; comanda unde nu e aprobator = 42501
  r := pg_temp.p_s(x, gen_random_uuid(), cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF r ->> 'sqlstate' IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'PROBA S11: modul emite fara drept trebuia 42501, a dat %', r; END IF;
  r := pg_temp.p_s(x, gen_random_uuid(), cf, v, '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[26]::numeric[]), 'salveaza');
  IF r ->> 'sqlstate' IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'PROBA S11: salvarea fara drept trebuia 42501, a dat %', r; END IF;
  r := pg_temp.p_s(x, gen_random_uuid(), cf_alta, pg_temp.p_ver(cf_alta), jsonb_build_object('pdf_comanda_path', cf_alta::text || '/comanda.pdf'), NULL, 'emite_aprobare');
  IF r ->> 'sqlstate' IS DISTINCT FROM '42501' OR (SELECT c.status FROM public.comenzi_furnizor c WHERE c.id = cf_alta) <> 'in_aprobare' THEN
    RAISE EXCEPTION 'PROBA S11: emite_aprobare pe o comanda unde nu e aprobator trebuia 42501, a dat %', r;
  END IF;
  -- emiterea de catre aprobator
  r := pg_temp.p_s(x, k, cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite_aprobare');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa'
     OR (SELECT c.status <> 'emisa' OR c.emisa_de::text IS DISTINCT FROM x FROM public.comenzi_furnizor c WHERE c.id = cf)
     OR NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_intentii i WHERE i.cheie = k AND i.autor::text = x AND i.rpc = 'fn_cf_salveaza') THEN
    RAISE EXCEPTION 'PROBA S11: ultimul aprobator trebuia sa emita comanda aprobata (emisa_de = el, intentia lui): %', r;
  END IF;
  r2 := pg_temp.p_s(x, k, cf, v, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite_aprobare');
  IF (r2 ->> 'reluat')::boolean IS NOT TRUE OR (r2 ->> 'versiune') IS DISTINCT FROM (r ->> 'versiune') THEN RAISE EXCEPTION 'PROBA S11: reluarea cu aceeasi cheie trebuia acelasi raspuns: %', r2; END IF;
  -- modul emite_aprobare nu emite din draft (nici pentru cine are dreptul general)
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R15_' || s, 'um', 'buc', 'cantitate', 1, 'pret_unitar', 1)), 'salveaza');
  r := pg_temp.p_s(own, gen_random_uuid(), (r ->> 'comanda_id')::bigint, pg_temp.p_ver((r ->> 'comanda_id')::bigint),
         jsonb_build_object('pdf_comanda_path', (r ->> 'comanda_id') || '/comanda.pdf'), NULL, 'emite_aprobare');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_COMANDA_INVALIDA' THEN RAISE EXCEPTION 'PROBA S11: emite_aprobare din draft trebuia CF_COMANDA_INVALIDA, a dat %', r; END IF;
  RAISE NOTICE 'OK S11: ultimul aprobator fara drept general emite comanda aprobata (emite_aprobare, emisa_de = el); incompleta / alt mod / alta comanda / din draft = refuz';
END $s11$;

-- S12 (r4): confirmarea juridica - identitatea si data din sesiune la reconfirmare si la schimbarea furnizorului
DO $s12$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); x text; fa bigint; fb bigint; r jsonb; cf bigint; c record;
BEGIN
  -- r5: proba isi creeaza SINGURA cei doi furnizori si al doilea cont (in tranzactia anulata la final, nimic nu ramane pe clona); doar daca
  -- schema clonei refuza crearea (alte coloane obligatorii), cade pe datele existente si spune asta
  BEGIN
    WITH f AS (INSERT INTO public.logistica_furnizori (nume) VALUES ('PROBA326_F1_' || s), ('PROBA326_F2_' || s) RETURNING id) SELECT min(f.id), max(f.id) INTO fa, fb FROM f;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'S12: furnizorii probei nu s-au putut crea (%); se folosesc doi existenti', left(SQLERRM, 200);
    SELECT min(f.id), max(f.id) INTO fa, fb FROM public.logistica_furnizori f;
  END;
  BEGIN
    x := gen_random_uuid()::text;
    INSERT INTO auth.users (id, email) VALUES (x::uuid, 'proba326-' || s || '@example.invalid');
    INSERT INTO public.profiles (id, email, name) VALUES (x::uuid, 'proba326-' || s || '@example.invalid', 'PROBA326 CONT DOI') ON CONFLICT (id) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = x::uuid) THEN RAISE EXCEPTION 'profilul contului de proba lipseste'; END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'S12: contul probei nu s-a putut crea (%); se foloseste un cont existent', left(SQLERRM, 200);
    x := NULL;
    SELECT p.id::text INTO x FROM public.profiles p WHERE p.id::text <> own ORDER BY p.id LIMIT 1;
  END;
  IF fa IS NULL OR fa = fb OR x IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S12: pe clona trebuie doi furnizori si doua conturi';
    RETURN;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a', 'furnizor_id', fa, 'confirmare_juridica', true),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R16_' || s, 'um', 'buc', 'cantitate', 1, 'pret_unitar', 10)), 'salveaza');
  cf := (r ->> 'comanda_id')::bigint;
  IF (SELECT c2.confirmare_juridica_de::text IS DISTINCT FROM own OR c2.confirmare_juridica_la IS NULL FROM public.comenzi_furnizor c2 WHERE c2.id = cf) THEN
    RAISE EXCEPTION 'PROBA S12: crearea confirmata trebuia confirmare_juridica_de = contul sesiunii: %', r;
  END IF;
  -- confirmarea veche a altcuiva (x, acum 10 zile); bifa pastrata fara reconfirmare: ramane a lui x
  UPDATE public.comenzi_furnizor SET confirmare_juridica_de = x::uuid, confirmare_juridica_la = now() - interval '10 days' WHERE id = cf;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('confirmare_juridica', true, 'observatii', 'S12 a'), pg_temp.p_trimise(cf, ARRAY[1]::numeric[]), 'salveaza');
  SELECT c2.* INTO c FROM public.comenzi_furnizor c2 WHERE c2.id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR c.confirmare_juridica_de::text IS DISTINCT FROM x OR c.confirmare_juridica_la > now() - interval '9 days' THEN
    RAISE EXCEPTION 'PROBA S12: bifa pastrata fara reconfirmare trebuia sa lase confirmarea veche: % (de %)', r, c.confirmare_juridica_de;
  END IF;
  -- reconfirmarea explicita: identitatea si data din sesiune
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('confirmare_juridica', true, 'confirmare_juridica_reconfirmata', true), pg_temp.p_trimise(cf, ARRAY[1]::numeric[]), 'salveaza');
  SELECT c2.* INTO c FROM public.comenzi_furnizor c2 WHERE c2.id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR c.confirmare_juridica_de::text IS DISTINCT FROM own OR c.confirmare_juridica_la IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'PROBA S12: reconfirmarea trebuia confirmare_juridica_de = contul sesiunii, la = acum: % (de %)', r, c.confirmare_juridica_de;
  END IF;
  -- furnizorul schimbat cu bifa (fara reconfirmare explicita): confirmarea e a sesiunii, pentru furnizorul nou
  UPDATE public.comenzi_furnizor SET confirmare_juridica_de = x::uuid, confirmare_juridica_la = now() - interval '10 days' WHERE id = cf;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('furnizor_id', fb, 'confirmare_juridica', true), pg_temp.p_trimise(cf, ARRAY[1]::numeric[]), 'salveaza');
  SELECT c2.* INTO c FROM public.comenzi_furnizor c2 WHERE c2.id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR c.furnizor_id IS DISTINCT FROM fb OR c.confirmare_juridica_de::text IS DISTINCT FROM own OR c.confirmare_juridica_la IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'PROBA S12: furnizorul schimbat + bifa trebuia confirmarea sesiunii: % (de %)', r, c.confirmare_juridica_de;
  END IF;
  -- furnizorul schimbat fara bifa in incarcatura: confirmarea cade
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('furnizor_id', fa), pg_temp.p_trimise(cf, ARRAY[1]::numeric[]), 'salveaza');
  SELECT c2.* INTO c FROM public.comenzi_furnizor c2 WHERE c2.id = cf;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR c.confirmare_juridica OR c.confirmare_juridica_de IS NOT NULL OR c.confirmare_juridica_la IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S12: furnizorul schimbat fara confirmare trebuia sa stearga confirmarea: %', r;
  END IF;
  RAISE NOTICE 'OK S12: confirmarea juridica = sesiunea, la reconfirmare si la schimbarea furnizorului; fara bifa la furnizor nou confirmarea cade';
END $s12$;

-- S13 (r4): termenul / observatiile pe un reper legat de o linie de cerere care azi nu mai respecta regulile (UM diferit, cantitate peste)
DO $s13$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); p bigint; ci bigint; cl bigint; r jsonb; cf bigint; lin jsonb; st text; den text := 'PROBA326_R17_' || pg_temp.p_g('sufix');
BEGIN
  SELECT min(x.id) INTO p FROM public.executie_proiecte x;
  IF p IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S13: pe clona nu exista niciun proiect';
    RETURN;
  END IF;
  INSERT INTO public.comenzi (numar_comanda, status, proiect_id) VALUES ('PROBA326_CI13_' || s, 'in_lucru', p) RETURNING id INTO ci;
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den, 'buc', 10) RETURNING id INTO cl;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S13: crearea cu reperul legat a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint;
  -- legatura veche care azi nu respecta regulile (ca potrivirea automata 10 m <-> 10 buc): cererea are alt UM si cere mai mult
  UPDATE public.comanda_linii SET um = 'm', cantitate = 12 WHERE id = cl;
  -- termenul si observatiile: trec (formular si modul linii)
  lin := jsonb_set(jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,termen_livrare}', to_jsonb((current_date + 7)::text)), '{0,observatii}', '"S13 termen"'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l.termen_livrare IS DISTINCT FROM current_date + 7 OR l.comanda_linie_id IS DISTINCT FROM cl FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = cf) THEN
    RAISE EXCEPTION 'PROBA S13: termenul pe reperul legat (UM diferit de cerere) trebuia sa treaca, legatura pastrata: %', r;
  END IF;
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,termen_livrare}', to_jsonb((current_date + 9)::text));
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S13: termenul din formular pe reperul legat trebuia sa treaca: %', r; END IF;
  st := pg_temp.p_stare(cf);
  -- UM-ul schimbat (inca diferit de cerere) = refuz; cantitatea scazuta sub cerere = refuz; crescuta = trece
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,um}', '"kg"'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_MATERIAL' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S13: UM-ul schimbat pe reperul legat trebuia CF_LEGATURA_MATERIAL, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[9]::numeric[]), 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_CANTITATE' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S13: cantitatea scazuta sub cerere trebuia CF_LEGATURA_CANTITATE, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[11]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S13: cantitatea crescuta pe reperul legat trebuia sa treaca: %', r; END IF;
  RAISE NOTICE 'OK S13: pe reperul legat cu legatura veche (UM / cantitate diferite de cerere) termenul / observatiile / cresterea trec; UM schimbat / cantitate scazuta = refuz';
END $s13$;

-- S14 (r5): reper primit partial pe comanda emisa (10 comandate, 4 primite prin RPC-ul de receptie 20270110a): 8 trece; sub 4 = refuz; materialul = refuz
DO $s14$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); r jsonb; cf bigint; l bigint; st text;
BEGIN
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R18_' || s, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 10)), 'salveaza');
  cf := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S14: crearea / emiterea comenzii de 100 lei a esuat: %', r; END IF;
  SELECT l2.id INTO l FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = cf;
  PERFORM pg_temp.p_ca(own);
  PERFORM public.fn_cf_receptie_adauga(gen_random_uuid(), l, 4, NULL);
  PERFORM pg_temp.p_ca('postgres');
  IF (SELECT l2.cantitate_primita FROM public.comenzi_furnizor_linii l2 WHERE l2.id = l) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'PROBA S14: receptia partiala (4) nu s-a scris'; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[8]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l2.cantitate FROM public.comenzi_furnizor_linii l2 WHERE l2.id = l) <> 8 THEN
    RAISE EXCEPTION 'PROBA S14: 10 comandate, 4 primite -> 8 trebuia sa treaca: %', r;
  END IF;
  st := pg_temp.p_stare(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[3]::numeric[]), 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_CANTITATE_SUB_PRIMIT' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S14: 3 sub cele 4 primite trebuia CF_CANTITATE_SUB_PRIMIT, nimic scris, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, jsonb_set(pg_temp.p_trimise(cf, ARRAY[8]::numeric[]), '{0,denumire}', to_jsonb('PROBA326_R18_ALT_' || s)), 'linii');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_MATERIAL_RECEPTIONAT' OR pg_temp.p_stare(cf) <> st THEN RAISE EXCEPTION 'PROBA S14: materialul reperului primit trebuia CF_MATERIAL_RECEPTIONAT, a dat %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[4]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S14: exact cantitatea primita (4) trebuia sa treaca: %', r; END IF;
  RAISE NOTICE 'OK S14: reper primit partial: 10 -> 8 trece, 4 (exact primit) trece; 3 = CF_CANTITATE_SUB_PRIMIT; materialul = CF_MATERIAL_RECEPTIONAT';
END $s14$;

-- S15 (r5): comanda telefonica dubla - linia cererii deja repartizata altei comenzi active = CF_LEGATURA_REPARTIZATA cu numarul ei
DO $s15$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); p bigint; ci bigint; cl bigint; r jsonb; r1 jsonb; n bigint; den text := 'PROBA326_R19_' || pg_temp.p_g('sufix'); tel jsonb;
  cl2 bigint; d1 bigint; d2 bigint;
BEGIN
  SELECT min(x.id) INTO p FROM public.executie_proiecte x;
  IF p IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S15: pe clona nu exista niciun proiect';
    RETURN;
  END IF;
  INSERT INTO public.comenzi (numar_comanda, status, proiect_id) VALUES ('PROBA326_CI15_' || s, 'in_lucru', p) RETURNING id INTO ci;
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den, 'buc', 5) RETURNING id INTO cl;
  tel := jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'fara_formular', true, 'persoana_contact', 'Proba 20270326a');
  r1 := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 5, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF (r1 ->> 'ok')::boolean IS NOT TRUE OR (r1 ->> 'status') IS DISTINCT FROM 'emisa' THEN RAISE EXCEPTION 'PROBA S15: prima comanda telefonica a esuat: %', r1; END IF;
  SELECT count(*) INTO n FROM public.comenzi_furnizor c WHERE c.persoana_contact = 'Proba 20270326a';
  -- reluarea (cheie noua) pentru aceeasi linie de cerere: refuz cu numarul comenzii care o tine; draftul la fel
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 5, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_REPARTIZATA' OR position((r1 ->> 'numar_comanda') IN (r ->> 'mesaj')) = 0 THEN
    RAISE EXCEPTION 'PROBA S15: a doua comanda telefonica pe linia repartizata trebuia CF_LEGATURA_REPARTIZATA cu numarul %, a dat %', r1 ->> 'numar_comanda', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel || '{"fara_formular": false}'::jsonb, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 5, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_REPARTIZATA' OR (SELECT count(*) FROM public.comenzi_furnizor c WHERE c.persoana_contact = 'Proba 20270326a') <> n THEN
    RAISE EXCEPTION 'PROBA S15: draftul pe linia repartizata trebuia CF_LEGATURA_REPARTIZATA, nicio comanda noua, a dat %', r;
  END IF;
  -- anularea comenzii care tinea linia o elibereaza
  UPDATE public.comenzi_furnizor SET status = 'anulata' WHERE id = (r1 ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 5, 'pret_unitar', 1, 'comanda_linie_id', cl)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S15: dupa anulare linia cererii trebuia sa se poata comanda din nou: %', r; END IF;
  -- r7 (review r63 #1541 r6, P1): EMITEREA nu mai judeca legaturile existente. Doua ciorne legitime de 2 buc pe aceeasi linie de cerere, cu
  -- specificatii diferite (DN50 / DN80; potrivirea automata ignora specificatiile): d1 legata explicit, d2 legata pe o cale directa
  -- (potrivirea automata / fila veche) -> ambele se emit, nimic refuzat
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den || '_E', 'buc', 2) RETURNING id INTO cl2;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel || '{"fara_formular": false}'::jsonb, jsonb_build_array(jsonb_build_object('denumire', den || '_E', 'um', 'buc', 'cantitate', 2, 'pret_unitar', 1, 'observatii', 'DN50', 'comanda_linie_id', cl2)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S15: ciorna d1 legata a esuat: %', r; END IF;
  d1 := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, tel || '{"fara_formular": false}'::jsonb, jsonb_build_array(jsonb_build_object('denumire', den || '_E', 'um', 'buc', 'cantitate', 2, 'pret_unitar', 1, 'observatii', 'DN80')), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S15: ciorna d2 a esuat: %', r; END IF;
  d2 := (r ->> 'comanda_id')::bigint;
  UPDATE public.comenzi_furnizor_linii SET comanda_linie_id = cl2 WHERE comanda_furnizor_id = d2;
  r := pg_temp.p_s(own, gen_random_uuid(), d1, pg_temp.p_ver(d1), jsonb_build_object('pdf_comanda_path', d1::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' THEN
    RAISE EXCEPTION 'PROBA S15: ciorna d1 (DN50) trebuia sa se emita, desi aceeasi linie de cerere e si pe d2 (DN80): %', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), d2, pg_temp.p_ver(d2), jsonb_build_object('pdf_comanda_path', d2::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' THEN
    RAISE EXCEPTION 'PROBA S15: ciorna d2 (DN80) trebuia sa se emita langa d1 emisa: %', r;
  END IF;
  RAISE NOTICE 'OK S15: legatura NOUA pe o linie deja pe o comanda activa = CF_LEGATURA_REPARTIZATA cu numarul ei (telefonica, draft), nimic scris; dupa anulare se comanda; la emitere nimic refuzat (DN50 / DN80 se emit amandoua)';
END $s15$;

-- S16 (r6): (a) supracomandare - pe comanda EMISA legata, reducerea sub cererea interna (10 -> 8 dupa 4 primite) pastreaza legatura; o noua
-- telefonica pe aceeasi linie = CF_LEGATURA_REPARTIZATA. (b) cererea 10 m; doua comenzi 10 m si 10 buc legate de potrivirea automata: ambele se emit
DO $s16$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); p bigint; ci bigint; cl bigint; r jsonb; cf bigint; l bigint; cm bigint; cb bigint;
  den text := 'PROBA326_R20_' || pg_temp.p_g('sufix'); ant jsonb;
BEGIN
  SELECT min(x.id) INTO p FROM public.executie_proiecte x;
  IF p IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S16: pe clona nu exista niciun proiect';
    RETURN;
  END IF;
  ant := jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a');
  -- (a) supracomandare
  INSERT INTO public.comenzi (numar_comanda, status, proiect_id) VALUES ('PROBA326_CI16_' || s, 'in_lucru', p) RETURNING id INTO ci;
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den, 'buc', 10) RETURNING id INTO cl;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, ant, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 10, 'comanda_linie_id', cl)), 'salveaza');
  cf := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S16: crearea / emiterea comenzii legate (100 lei) a esuat: %', r; END IF;
  SELECT l2.id INTO l FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = cf;
  PERFORM pg_temp.p_ca(own);
  PERFORM public.fn_cf_receptie_adauga(gen_random_uuid(), l, 4, NULL);
  PERFORM pg_temp.p_ca('postgres');
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{}'::jsonb, pg_temp.p_trimise(cf, ARRAY[8]::numeric[]), 'linii');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l2.cantitate <> 8 OR l2.comanda_linie_id IS DISTINCT FROM cl FROM public.comenzi_furnizor_linii l2 WHERE l2.id = l) THEN
    RAISE EXCEPTION 'PROBA S16: comanda emisa 10 -> 8 (4 primite) trebuia sa treaca si sa pastreze legatura: %', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, ant || '{"fara_formular": true}'::jsonb,
         jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 10, 'comanda_linie_id', cl)), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_LEGATURA_REPARTIZATA' THEN RAISE EXCEPTION 'PROBA S16: telefonica pe linia pastrata trebuia CF_LEGATURA_REPARTIZATA, a dat %', r; END IF;
  -- r7: o ciorna de 10 buc din formular (fara legatura explicita: alt diametru in specificatii), legata de potrivirea automata de aceeasi
  -- linie de cerere (acelasi material si UM), se EMITE: emiterea nu mai refuza pe legaturile existente
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, ant, jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 10, 'observatii', 'DN80')), 'salveaza');
  cm := (r ->> 'comanda_id')::bigint;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT l2.comanda_linie_id IS DISTINCT FROM cl FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = cm) THEN
    RAISE EXCEPTION 'PROBA S16: ciorna DN80 trebuia creata si legata de potrivirea automata de aceeasi linie: %', r;
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cm, pg_temp.p_ver(cm), jsonb_build_object('pdf_comanda_path', cm::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'status') IS DISTINCT FROM 'emisa' THEN
    RAISE EXCEPTION 'PROBA S16: ciorna legata automat de linia tinuta de comanda emisa trebuia sa se emita (fara refuz la emitere): %', r;
  END IF;
  -- (b) aceeasi denumire, 10 m si 10 buc, legate amandoua de potrivirea automata de cererea de 10 m
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den || '_UM', 'm', 10) RETURNING id INTO cl;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, ant, jsonb_build_array(jsonb_build_object('denumire', den || '_UM', 'um', 'm', 'cantitate', 10, 'pret_unitar', 1)), 'salveaza');
  cm := (r ->> 'comanda_id')::bigint;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, ant, jsonb_build_array(jsonb_build_object('denumire', den || '_UM', 'um', 'buc', 'cantitate', 10, 'pret_unitar', 1)), 'salveaza');
  cb := (r ->> 'comanda_id')::bigint;
  IF (SELECT count(*) FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id IN (cm, cb) AND l2.comanda_linie_id = cl) <> 2 THEN
    RAISE EXCEPTION 'PROBA S16: potrivirea automata trebuia sa lege ambele comenzi (10 m si 10 buc) de cererea de 10 m';
  END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cb, pg_temp.p_ver(cb), jsonb_build_object('pdf_comanda_path', cb::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S16: comanda de 10 buc (alt UM decat cererea) trebuia sa se emita: %', r; END IF;
  r := pg_temp.p_s(own, gen_random_uuid(), cm, pg_temp.p_ver(cm), jsonb_build_object('pdf_comanda_path', cm::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S16: comanda de 10 m (acelasi UM) trebuia sa se emita langa cea de 10 buc: %', r; END IF;
  RAISE NOTICE 'OK S16: comanda emisa redusa sub cerere pastreaza legatura (telefonica noua = refuz; ciorna legata automat se emite); 10 m si 10 buc legate automat de aceeasi cerere se emit amandoua';
END $s16$;

-- S17 (r7): formularul deschis pe CIORNA, comanda emisa si receptionata intre timp -> salvarea veche e refuzata MEREU (CF_EMISA_INTRE_TIMP),
-- si cu versiunea veche si dupa reluarea cu versiunea noua (reconcilierea conflictului): (a) pretul schimbat 100 -> 150; (b) desprinderea
-- reperului legat + 8 (supracomandare). Nimic scris. Fara starea citita = CF_STATUS_CITIT_LIPSA; la creare starea citita = CF_ANTET_INVALID.
-- (In tranzactia probei now() e constant, deci versiunea "veche" si cea "noua" coincid aici; mutarea reala, cu conflictul si reluarea pe
-- versiunea noua, o dovedeste proba locala PGlite, t10.)
DO $s17$
DECLARE own text := pg_temp.p_g('owner'); s text := pg_temp.p_g('sufix'); p bigint; ci bigint; cl bigint; r jsonb; cf bigint; l bigint; v0 timestamptz; lin0 jsonb; lin jsonb; st text;
  den text := 'PROBA326_R21_' || pg_temp.p_g('sufix');
BEGIN
  -- la creare: campul nu se trimite
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a', 'status_citit', 'draft'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R21X_' || s, 'um', 'buc', 'cantitate', 1, 'pret_unitar', 1)), 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_ANTET_INVALID' THEN RAISE EXCEPTION 'PROBA S17: starea citita la creare trebuia CF_ANTET_INVALID, a dat %', r; END IF;
  -- (a) ciorna 10 x 100 = 1.000 lei (fara proiect); A deschide formularul (versiunea v0, reperele citite, starea draft)
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('livrare_tip', 'sediu', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', 'PROBA326_R21A_' || s, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 100)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S17: ciorna (a) a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint;
  v0 := pg_temp.p_ver(cf); lin0 := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,pret_unitar}', '150'::jsonb);
  -- fara starea citita = refuz inainte de orice
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v0, '{"_fara_status": true}'::jsonb, lin0, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_STATUS_CITIT_LIPSA' THEN RAISE EXCEPTION 'PROBA S17: formularul fara starea citita trebuia CF_STATUS_CITIT_LIPSA, a dat %', r; END IF;
  -- B emite si receptioneaza 4
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v0, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S17: emiterea (a) a esuat: %', r; END IF;
  SELECT l2.id INTO l FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = cf;
  PERFORM pg_temp.p_ca(own);
  PERFORM public.fn_cf_receptie_adauga(gen_random_uuid(), l, 4, NULL);
  PERFORM pg_temp.p_ca('postgres');
  st := pg_temp.p_stare(cf);
  -- A salveaza pretul 150 cu versiunea veche, apoi (dupa conflict) cu versiunea si reperele de acum: refuz de fiecare data, nimic scris
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v0, '{"status_citit": "draft"}'::jsonb, lin0, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_EMISA_INTRE_TIMP' OR pg_temp.p_stare(cf) <> st THEN
    RAISE EXCEPTION 'PROBA S17: formularul ciornei, cu versiunea veche, pe comanda emisa trebuia CF_EMISA_INTRE_TIMP (nu conflict), nimic scris, a dat %', r;
  END IF;
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[10]::numeric[]), '{0,pret_unitar}', '150'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{"status_citit": "draft"}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_EMISA_INTRE_TIMP' OR pg_temp.p_stare(cf) <> st
     OR (SELECT l2.pret_unitar <> 100 FROM public.comenzi_furnizor_linii l2 WHERE l2.id = l) THEN
    RAISE EXCEPTION 'PROBA S17: formularul ciornei reluat cu versiunea noua (pretul 150 pe marfa receptionata) trebuia CF_EMISA_INTRE_TIMP, pretul 100, a dat %', r;
  END IF;
  -- (b) supracomandare: ciorna legata de cererea de 10 (pe proiect)
  SELECT min(x.id) INTO p FROM public.executie_proiecte x;
  IF p IS NULL THEN
    PERFORM set_config('proba.neacoperit', (pg_temp.p_g('neacoperit')::int + 1)::text, true);
    RAISE NOTICE 'NEACOPERIT S17: pe clona nu exista niciun proiect - partea (b) neacoperita, partea (a) trecuta';
    RETURN;
  END IF;
  INSERT INTO public.comenzi (numar_comanda, status, proiect_id) VALUES ('PROBA326_CI17_' || s, 'in_lucru', p) RETURNING id INTO ci;
  INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (ci, den, 'buc', 10) RETURNING id INTO cl;
  r := pg_temp.p_s(own, gen_random_uuid(), NULL, NULL, jsonb_build_object('proiect_id', p, 'livrare_tip', 'santier', 'moneda', 'RON', 'persoana_contact', 'Proba 20270326a'),
         jsonb_build_array(jsonb_build_object('denumire', den, 'um', 'buc', 'cantitate', 10, 'pret_unitar', 10, 'comanda_linie_id', cl)), 'salveaza');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S17: ciorna legata (b) a esuat: %', r; END IF;
  cf := (r ->> 'comanda_id')::bigint;
  v0 := pg_temp.p_ver(cf);
  lin0 := jsonb_set(pg_temp.p_trimise(cf, ARRAY[8]::numeric[]), '{0,desprinde}', 'true'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v0, jsonb_build_object('pdf_comanda_path', cf::text || '/comanda.pdf'), NULL, 'emite');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'PROBA S17: emiterea (b) a esuat: %', r; END IF;
  SELECT l2.id INTO l FROM public.comenzi_furnizor_linii l2 WHERE l2.comanda_furnizor_id = cf;
  PERFORM pg_temp.p_ca(own);
  PERFORM public.fn_cf_receptie_adauga(gen_random_uuid(), l, 4, NULL);
  PERFORM pg_temp.p_ca('postgres');
  st := pg_temp.p_stare(cf);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, v0, '{"status_citit": "draft"}'::jsonb, lin0, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_EMISA_INTRE_TIMP' OR pg_temp.p_stare(cf) <> st THEN
    RAISE EXCEPTION 'PROBA S17: desprinderea + 8 din formularul ciornei, cu versiunea veche, trebuia CF_EMISA_INTRE_TIMP, nimic scris, a dat %', r;
  END IF;
  lin := jsonb_set(pg_temp.p_trimise(cf, ARRAY[8]::numeric[]), '{0,desprinde}', 'true'::jsonb);
  r := pg_temp.p_s(own, gen_random_uuid(), cf, pg_temp.p_ver(cf), '{"status_citit": "draft"}'::jsonb, lin, 'salveaza');
  IF r ->> 'cod' IS DISTINCT FROM 'CF_EMISA_INTRE_TIMP' OR pg_temp.p_stare(cf) <> st
     OR (SELECT l2.comanda_linie_id IS DISTINCT FROM cl OR l2.cantitate <> 10 FROM public.comenzi_furnizor_linii l2 WHERE l2.id = l) THEN
    RAISE EXCEPTION 'PROBA S17: desprinderea + 8 reluata cu versiunea noua trebuia CF_EMISA_INTRE_TIMP, legatura si 10 pastrate, a dat %', r;
  END IF;
  RAISE NOTICE 'OK S17: formularul ciornei pe comanda emisa + receptionata intre timp = CF_EMISA_INTRE_TIMP (versiunea veche si dupa reluare; pret si desprindere), nimic scris; fara stare = CF_STATUS_CITIT_LIPSA; la creare = CF_ANTET_INVALID';
END $s17$;

SELECT 'PROBA_20270326a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
