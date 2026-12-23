-- Proba 20270311a (E3c) — R5 pe documente CONFIRMATE cu hash-ul PERSISTAT de codul vechi, comparat după migrare. Clona refăcută pe 21.12.2026 are
-- doar schema producției + date sintetice (0 documente), deci documentele se creează aici cu codul VECHI (înainte de migrare): aviz_teava confirmat
-- + PV, lista_ambalare_curbe confirmată (un rând în carantină), un draft cu blocante. Apoi, în ACEEAȘI tranzacție, migrarea rulează cu contextul
-- runner-ului simulat (marcajul, plafonul 15000 / session, tabela ag_ina_…; ca proba PG17 a 20270308a) — postcondiția ei R5 compară toate
-- documentele — și proba compară câmp cu câmp: hash-ul persistat, instantaneul, blocantele, avertismentele, bucățile așteptate, evenimentele
-- așteptate. Totul se ANULEAZĂ (ROLLBACK). Rulare: psql ca superuserul clonei (doar pentru comutarea identității), -v MIG=<migrarea>.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
SET transaction_timeout = 15000;
\set CA_G 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator; SELECT set_config(''request.jwt.claims'', ''{"sub":"90030000-0000-4000-8000-000000000001","role":"authenticated"}'', false) IS NOT NULL AS jwt; SET ROLE authenticated;'
\set CA_PG 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION postgres;'
\set CTX0 'SELECT set_config(''izo.receptie_ctx'', '''', true) IS NOT NULL AS c1, set_config(''izo.registru_tx'', '''', true) IS NOT NULL AS c2, set_config(''izo.montaj_ctx'', '''', true) IS NOT NULL AS c3;'
BEGIN;
\ir 20270311a_e3c_fixtura.sql
-- starea de pornire: corpul VECHI al hash-ului (proba rulează înainte de migrare)
DO $t$ BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_izo_doc_hash(bigint)'::regprocedure) IS DISTINCT FROM '9a63b53de19b7205e62508fea86c1517' THEN
    RAISE EXCEPTION 'REZ R5 pornire: fn_izo_doc_hash nu e corpul vechi';
  END IF;
END $t$;
-- ═══ codul VECHI: documentele, ca gestionarul, prin API ═══
:CA_G
:CTX0
-- (versiunea și hash-ul vin din răspunsul salvării: fără verificări / PV intermediare, fiecare apel E3 rulează porțile, iar totul încape în
-- plafonul de 15 s al runner-ului simulat; PV-ul nu intră în proiecția hash-ului)
SELECT set_config('p.doc_t', (r ->> 'document_id'), false) IS NOT NULL AS t, set_config('p.ver_t', r ->> 'versiune', false) IS NOT NULL AS v,
       set_config('p.hash_t', r ->> 'hash', false) IS NOT NULL AS h FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_teava","furnizor":"Furnizor Proba R5","nr_document":"AV-R5-1","data_document":"2026-12-20","total_m":24.2,"total_kg":3000.0}',
  '[{"nr_crt":1,"serie":"301AA90001","sarja":"S1","lungime_doc_mm":12100,"perete_mm":7.1,"diametru_mm":610,"greutate_kg":1500.0},{"nr_crt":2,"serie":"301AA90002","sarja":"S1","lungime_doc_mm":12100,"lungime_masurata_mm":12080,"perete_mm":7.1,"diametru_mm":610,"greutate_kg":1500.0,"decizie":"refuzat_la_receptie","motiv":"lovita la descarcare"}]', NULL) r;
SELECT public.fn_izo_doc_confirma(current_setting('p.doc_t')::bigint, current_setting('p.ver_t')::bigint, current_setting('p.hash_t')) ->> 'idempotent' AS conf_t;
:CTX0
SELECT set_config('p.doc_c', (r ->> 'document_id'), false) IS NOT NULL AS t, set_config('p.ver_c', r ->> 'versiune', false) IS NOT NULL AS v,
       set_config('p.hash_c', r ->> 'hash', false) IS NOT NULL AS h FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"lista_ambalare_curbe","furnizor":"Furnizor Curbe R5","nr_document":"PL-R5-1","data_document":"2026-12-19","total_bucati":2}',
  '[{"nr_crt":1,"serie":"9006","sarja":"H1","perete_mm":8,"diametru_mm":610,"unghi_doc":45,"cantitate":1,"pachet_nr":"P1","net_kg":80},{"nr_crt":2,"serie":"9007","sarja":"H1","perete_mm":8,"diametru_mm":610,"unghi_doc":45,"unghi_masurat":30,"decizie":"primit_neconform","motiv":"unghi 30 in loc de 45"}]', NULL) r;
SELECT public.fn_izo_doc_confirma(current_setting('p.doc_c')::bigint, current_setting('p.ver_c')::bigint, current_setting('p.hash_c')) ->> 'idempotent' AS conf_c;
:CTX0
-- un draft cu blocante (perete lipsă, total de metri greșit), ca blocantele / avertismentele să aibă conținut de comparat
SELECT set_config('p.doc_d', (r ->> 'document_id'), false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_teava","furnizor":"Furnizor Proba R5","nr_document":"AV-R5-2","data_document":"2026-12-20","total_m":99}',
  '[{"nr_crt":1,"serie":"301AA90003","lungime_doc_mm":12100,"lungime_masurata_mm":12150},{"nr_crt":2,"serie":"301AA90003","lungime_doc_mm":12000,"perete_mm":7.1}]', NULL) r;
:CTX0
-- ═══ fotografia ÎNAINTE (corpurile vechi), ca postgres; JWT-ul gestionarului rămâne (created_by / aplicat_de identice înainte / după) ═══
:CA_PG
CREATE TEMP TABLE e3c_inainte AS
SELECT d.id, d.sablon, d.stare, d.hash_confirmat, public.fn_izo_doc_hash(d.id) AS h, public.fn_izo_doc_instantaneu(d.id)::text AS inst,
       public.fn_izo_doc_blocante(d.id)::text AS bloc, public.fn_izo_doc_avertismente(d.id)::text AS avert,
       (SELECT jsonb_agg(public.fn_izo_doc_bucata_asteptata(d.id, r.nr_crt) ORDER BY r.nr_crt) FROM public.izo_documente_intrare_randuri r WHERE r.document_id = d.id)::text AS buc,
       (SELECT jsonb_agg(public.fn_izo_eveniment_asteptat(op, d.id, NULL, 'arg|2026-12-21') ORDER BY op) FROM unnest(ARRAY['confirma', 'pv', 'anulare']) op)::text AS ev
  FROM public.izo_documente_intrare d WHERE d.proiect_id = 900300;
DO $t$ BEGIN
  IF (SELECT count(*) FROM e3c_inainte) <> 3 OR (SELECT count(*) FROM e3c_inainte WHERE hash_confirmat IS NOT NULL AND hash_confirmat = h) <> 2
     OR (SELECT count(*) FROM e3c_inainte WHERE bloc <> '[]') < 1 THEN
    RAISE EXCEPTION 'REZ R5 inainte: % documente, % confirmate cu hash-ul persistat egal cu cel recalculat', (SELECT count(*) FROM e3c_inainte),
      (SELECT count(*) FROM e3c_inainte WHERE hash_confirmat = h);
  END IF;
END $t$;
-- ═══ migrarea, cu contextul runner-ului simulat (marcajul legat de txid, plafonul 15000 / session, amprenta ag_ina_…) ═══
:CTX0
SELECT set_config('gazpet.livrare_migrare', '20270311a_izometrie_e3c_armaturi:' || txid_current(), true) IS NOT NULL AS m,
       set_config('gazpet.plafon_tranzactie', '15000:' || txid_current(), true) IS NOT NULL AS p;
CREATE TEMP TABLE ag_ina_e3c0000000000001 (x int);
\i :MIG
-- ═══ DUPĂ (corpurile noi): câmp cu câmp, același document ═══
DO $t$ DECLARE r record; v_n int := 0; BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_izo_doc_hash(bigint)'::regprocedure) = '9a63b53de19b7205e62508fea86c1517' THEN
    RAISE EXCEPTION 'REZ R5: migrarea nu a schimbat fn_izo_doc_hash';
  END IF;
  FOR r IN SELECT * FROM e3c_inainte ORDER BY id LOOP
    IF public.fn_izo_doc_hash(r.id) IS DISTINCT FROM r.h THEN RAISE EXCEPTION 'REZ R5 hash: documentul % (%)', r.id, r.sablon; END IF;
    IF r.hash_confirmat IS NOT NULL AND public.fn_izo_doc_hash(r.id) IS DISTINCT FROM r.hash_confirmat THEN
      RAISE EXCEPTION 'REZ R5 hash persistat: documentul % (%)', r.id, r.sablon;
    END IF;
    IF public.fn_izo_doc_instantaneu(r.id)::text IS DISTINCT FROM r.inst THEN RAISE EXCEPTION 'REZ R5 instantaneu: documentul %', r.id; END IF;
    IF public.fn_izo_doc_blocante(r.id)::text IS DISTINCT FROM r.bloc THEN RAISE EXCEPTION 'REZ R5 blocante: documentul % (% / %)', r.id, public.fn_izo_doc_blocante(r.id), r.bloc; END IF;
    IF public.fn_izo_doc_avertismente(r.id)::text IS DISTINCT FROM r.avert THEN RAISE EXCEPTION 'REZ R5 avertismente: documentul %', r.id; END IF;
    IF (SELECT jsonb_agg(public.fn_izo_doc_bucata_asteptata(r.id, x.nr_crt) ORDER BY x.nr_crt) FROM public.izo_documente_intrare_randuri x WHERE x.document_id = r.id)::text
       IS DISTINCT FROM r.buc THEN RAISE EXCEPTION 'REZ R5 bucata asteptata: documentul %', r.id; END IF;
    IF (SELECT jsonb_agg(public.fn_izo_eveniment_asteptat(op, r.id, NULL, 'arg|2026-12-21') ORDER BY op) FROM unnest(ARRAY['confirma', 'pv', 'anulare']) op)::text
       IS DISTINCT FROM r.ev THEN RAISE EXCEPTION 'REZ R5 eveniment asteptat: documentul %', r.id; END IF;
    v_n := v_n + 1;
  END LOOP;
  IF v_n <> 3 THEN RAISE EXCEPTION 'REZ R5: % documente comparate', v_n; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'REZ R5 porti: %', public.fn_izo_porti_lipsa(); END IF;
END $t$;
SELECT 'R5_OK' AS rezultat, (SELECT string_agg(sablon || '/' || stare || '/' || left(coalesce(hash_confirmat, '-'), 22), ', ' ORDER BY id) FROM e3c_inainte) AS documente,
       'tranzactia ' || round(extract(epoch FROM clock_timestamp() - transaction_timestamp())::numeric, 2) || ' s din plafonul de 15' AS durata;
ROLLBACK;
