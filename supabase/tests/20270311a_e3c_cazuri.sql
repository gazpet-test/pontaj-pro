-- Proba 20270311a (E3c) — cazurile de după aplicarea migrării (prin runner), pe fixtura inventată, într-o tranzacție ANULATĂ. API-ul = gestionarul
-- (authenticator + authenticated + JWT), ca PostgREST; verificările de stare ca postgres. Valorile (id-uri, versiuni, hash-uri) trec între pași prin
-- GUC-uri p.* (psql nu substituie variabile în blocurile DO). Fiecare abatere ridică „REZ <caz>: …”; la final „PROBA_CAZURI_OK”.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
\set CA_G 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator; SELECT set_config(''request.jwt.claims'', ''{"sub":"90030000-0000-4000-8000-000000000001","role":"authenticated"}'', false) IS NOT NULL AS jwt; SET ROLE authenticated;'
\set CA_PG 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION postgres;'
\set CTX0 'SELECT set_config(''izo.receptie_ctx'', '''', true) IS NOT NULL AS c1, set_config(''izo.registru_tx'', '''', true) IS NOT NULL AS c2, set_config(''izo.montaj_ctx'', '''', true) IS NOT NULL AS c3;'
-- modul de depanare (opțional, -v MIG_SIMULAT=<migrarea>): migrarea se aplică în ACEEAȘI tranzacție, cu contextul runner-ului simulat (ca proba R5);
-- proba oficială rulează fără el, după aplicarea prin runner
\if :{?MIG_SIMULAT}
SET transaction_timeout = 15000;
\endif
BEGIN;
\ir 20270311a_e3c_fixtura.sql
\if :{?MIG_SIMULAT}
SELECT set_config('gazpet.livrare_migrare', '20270311a_izometrie_e3c_armaturi:' || txid_current(), true) IS NOT NULL AS m,
       set_config('gazpet.plafon_tranzactie', '15000:' || txid_current(), true) IS NOT NULL AS p, set_config('izo.registru_tx', '', true) IS NOT NULL AS r;
CREATE TEMP TABLE ag_ina_e3c0000000000002 (x int);
\i :MIG_SIMULAT
\endif
-- ═══ C0: migrarea aplicată; tipurile permise (fn_izo_tip_armatura = singura definiție) ═══
DO $t$ BEGIN
  IF to_regprocedure('public.fn_izo_tip_armatura(integer)') IS NULL OR to_regclass('public.ux_magbuc_izo_alt') IS NULL THEN RAISE EXCEPTION 'REZ C0: migrarea nu e aplicata'; END IF;
  IF (SELECT string_agg(t.id || '=' || coalesce(public.fn_izo_tip_armatura(t.id) ->> 'serie_obligatorie', 'nepermis'), ',' ORDER BY t.id) FROM public.magazie_tipuri_material t WHERE t.id BETWEEN 900301 AND 900310)
     IS DISTINCT FROM '900301=nepermis,900302=nepermis,900303=true,900304=true,900305=false,900306=false,900307=false,900308=nepermis,900309=nepermis,900310=nepermis' THEN
    RAISE EXCEPTION 'REZ C0 tipuri: %', (SELECT string_agg(t.id || '=' || coalesce(public.fn_izo_tip_armatura(t.id) ->> 'serie_obligatorie', 'nepermis'), ',' ORDER BY t.id) FROM public.magazie_tipuri_material t WHERE t.id BETWEEN 900301 AND 900310);
  END IF;
END $t$;

-- ═══ C1: aviz_armaturi — salvare, verificare, confirmare (R1': rânduri = bucăți = mișcări; Σ cantități), reapel idempotent ═══
:CA_G
:CTX0
SELECT set_config('p.doc_aa', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Armaturi Proba","nr_document":"AA-E3C-1","data_document":"2026-12-20"}',
  '[{"nr_crt":1,"tip_material_id":900303,"serie":"RB-001","cantitate":1,"dn":100,"clasa":"ANSI 300","actionare":"manuala"},
    {"nr_crt":2,"tip_material_id":900305,"cantitate":48,"dn":100,"clasa":"ANSI 300","specificatie":"M24x160"},
    {"nr_crt":3,"tip_material_id":900306,"serie":"FL 77","cantitate":1,"dn":100,"clasa":"PN 100"},
    {"nr_crt":4,"tip_material_id":900307,"cantitate":10,"decizie":"primit_neconform","motiv":"garnituri deteriorate"},
    {"nr_crt":5,"tip_material_id":900304,"serie":"IE-5","cantitate":1,"decizie":"refuzat_la_receptie","motiv":"lipsa certificat"}]', NULL) r;
SELECT set_config('p.ver_aa', v ->> 'versiune', false) IS NOT NULL AS a, set_config('p.hash_aa', v ->> 'hash', false) IS NOT NULL AS b,
       set_config('p.verif_aa', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_aa')::bigint) v;
SELECT set_config('p.conf_aa', c::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_confirma(current_setting('p.doc_aa')::bigint, current_setting('p.ver_aa')::bigint, current_setting('p.hash_aa')) c;
:CTX0
SELECT set_config('p.conf_aa2', c::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_confirma(current_setting('p.doc_aa')::bigint, current_setting('p.ver_aa')::bigint, current_setting('p.hash_aa')) c;
:CTX0
:CA_PG
DO $t$ DECLARE v_doc bigint := current_setting('p.doc_aa')::bigint; v jsonb := current_setting('p.verif_aa')::jsonb; c jsonb := current_setting('p.conf_aa')::jsonb; v_ev bigint;
BEGIN
  IF (v ->> 'ok')::boolean IS NOT TRUE OR jsonb_array_length(v -> 'blocante') <> 0 THEN RAISE EXCEPTION 'REZ C1 verificare: %', v; END IF;
  IF (c ->> 'idempotent')::boolean OR jsonb_array_length(c -> 'bucati') <> 4 THEN RAISE EXCEPTION 'REZ C1 confirmare: %', c; END IF;
  IF NOT (current_setting('p.conf_aa2')::jsonb ->> 'idempotent')::boolean THEN RAISE EXCEPTION 'REZ C1 reapel neidempotent'; END IF;
  IF (SELECT string_agg(b.nr_crt_aviz || ':' || b.tip_cod || ':' || b.tip_material_id || ':' || b.cantitate || ':' || b.um || ':' || b.stare || ':' || coalesce(b.serie, '-')
        || ':' || coalesce(b.atribute ->> 'dn', '-') || ':' || coalesce(b.atribute ->> 'clasa', '-') || ':' || coalesce(b.atribute ->> 'actionare', '-')
        || ':' || b.cod_bucata || ':' || (b.perete_mm IS NULL AND b.lungime_mm IS NULL AND b.unghi_curba IS NULL)::text, ',' ORDER BY b.nr_crt_aviz)
        FROM public.magazie_bucati b WHERE b.aviz_intrare_id = v_doc)
     IS DISTINCT FROM '1:alt:900303:1:buc:sosit:RB-001:100:ANSI 300:manuala:AB:true,2:alt:900305:48:buc:sosit:-:100:ANSI 300:-:AB:true,3:alt:900306:1:buc:sosit:FL 77:100:PN 100:-:AB:true,4:alt:900307:10:buc:carantina:-:-:-:-:AB:true' THEN
    RAISE EXCEPTION 'REZ C1 bucati: %', (SELECT string_agg(b.nr_crt_aviz || ':' || b.tip_cod || ':' || b.cantitate || ':' || b.stare, ',' ORDER BY b.nr_crt_aviz) FROM public.magazie_bucati b WHERE b.aviz_intrare_id = v_doc);
  END IF;
  SELECT d.eveniment_intrare_id INTO v_ev FROM public.izo_documente_intrare d WHERE d.id = v_doc AND d.stare = 'confirmat' AND d.hash_confirmat = public.fn_izo_doc_hash(d.id);
  IF v_ev IS NULL OR (SELECT tip FROM public.magazie_bucati_evenimente WHERE id = v_ev) IS DISTINCT FROM 'intrare_aviz_armaturi'
     OR (SELECT count(*) FROM public.magazie_bucati_miscari WHERE eveniment_id = v_ev AND rol = 'nascut') <> 4
     OR EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri WHERE document_id = v_doc AND nr_crt = 5 AND bucata_id IS NOT NULL)
     OR (SELECT sum(coalesce(r.cantitate, 1)) FROM public.izo_documente_intrare_randuri r WHERE r.document_id = v_doc AND r.decizie <> 'refuzat_la_receptie')
        IS DISTINCT FROM (SELECT sum(b.cantitate) FROM public.magazie_bucati b WHERE b.aviz_intrare_id = v_doc) THEN
    RAISE EXCEPTION 'REZ C1 eveniment / miscari / cantitati';
  END IF;
  PERFORM set_config('p.ver_aa', (c ->> 'versiune'), false);
END $t$;

-- ═══ C2: PV (R3 / R3'' / R8'): rânduri și cantitate separat; carantina nu intră; reapel = aceleași trei valori ═══
:CA_G
SELECT set_config('p.pv_aa', public.fn_izo_doc_pv(current_setting('p.doc_aa')::bigint, current_setting('p.ver_aa')::bigint, 'PV E3C 1', DATE '2026-12-21')::text, false) IS NOT NULL AS pv;
:CTX0
SELECT set_config('p.pv_aa2', public.fn_izo_doc_pv(current_setting('p.doc_aa')::bigint, 0, 'pv  e3c 1', DATE '2026-12-21')::text, false) IS NOT NULL AS pv2;
:CTX0
:CA_PG
DO $t$ DECLARE p jsonb := current_setting('p.pv_aa')::jsonb; p2 jsonb := current_setting('p.pv_aa2')::jsonb; v_doc bigint := current_setting('p.doc_aa')::bigint;
BEGIN
  IF (p ->> 'randuri_receptionate')::int <> 3 OR (p ->> 'cantitate_receptionata')::numeric <> 50 OR (p ->> 'bucati_receptionate')::int <> 3
     OR (p ->> 'idempotent')::boolean THEN RAISE EXCEPTION 'REZ C2 PV: %', p; END IF;
  IF (p2 ->> 'randuri_receptionate', p2 ->> 'cantitate_receptionata', p2 ->> 'bucati_receptionate') IS DISTINCT FROM (p ->> 'randuri_receptionate', p ->> 'cantitate_receptionata', p ->> 'bucati_receptionate')
     OR NOT (p2 ->> 'idempotent')::boolean OR p2 -> 'avertismente' <> '[]'::jsonb THEN RAISE EXCEPTION 'REZ C2 reapel: % vs %', p2, p; END IF;
  IF (SELECT string_agg(b.nr_crt_aviz || ':' || b.stare, ',' ORDER BY b.nr_crt_aviz) FROM public.magazie_bucati b WHERE b.aviz_intrare_id = v_doc)
     IS DISTINCT FROM '1:receptionat,2:receptionat,3:receptionat,4:carantina' THEN RAISE EXCEPTION 'REZ C2 stari (carantina nu iese prin PV)'; END IF;
END $t$;

-- ═══ C3: hash-ul aviz_armaturi acoperă tipul, cantitatea, seria, DN, clasa, acționarea și decizia (R1' (1)); determinist ═══
:CA_G
DO $t$ DECLARE r jsonb; v bigint; h0 text; x jsonb;
  a jsonb := '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Hash Proba","nr_document":"AH-E3C-1","data_document":"2026-12-20"}';
  baza jsonb := '[{"nr_crt":1,"tip_material_id":900305,"cantitate":20,"dn":80,"clasa":"PN 40","actionare":"-"}]';
BEGIN
  r := public.fn_izo_doc_salveaza(NULL, NULL, a, baza, NULL); v := (r ->> 'versiune')::bigint; h0 := r ->> 'hash';
  FOR x IN SELECT jsonb_array_elements(jsonb_build_array(
      jsonb_build_array(baza -> 0 || '{"tip_material_id":900306}'), jsonb_build_array(baza -> 0 || '{"cantitate":21}'),
      jsonb_build_array(baza -> 0 || '{"cantitate":1,"serie":"S-1"}'), jsonb_build_array(baza -> 0 || '{"dn":100}'), jsonb_build_array(baza -> 0 || '{"clasa":"PN 63"}'),
      jsonb_build_array(baza -> 0 || '{"actionare":"electrica"}'), jsonb_build_array(baza -> 0 || '{"decizie":"primit_neconform","motiv":"proba hash"}'))) LOOP
    r := public.fn_izo_doc_salveaza((r ->> 'document_id')::bigint, v, a, x, NULL); v := (r ->> 'versiune')::bigint;
    IF r ->> 'hash' = h0 THEN RAISE EXCEPTION 'REZ C3: hash-ul nu acopera varianta %', x; END IF;
  END LOOP;
  r := public.fn_izo_doc_salveaza((r ->> 'document_id')::bigint, v, a, baza, NULL);
  IF r ->> 'hash' IS DISTINCT FROM h0 THEN RAISE EXCEPTION 'REZ C3: hash-ul nu e determinist'; END IF;
END $t$;

-- ═══ C4: R7 fără serie = AVERTISMENT (nu refuz): același tip + DN + clasă pe proiect, de pe alt document ═══
SELECT set_config('p.doc_ab', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Armaturi Proba","nr_document":"AA-E3C-2","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900305,"cantitate":10,"dn":100,"clasa":"ansi300"},{"nr_crt":2,"tip_material_id":900305,"cantitate":5,"dn":50,"clasa":"ANSI 300"}]', NULL) r;
SELECT set_config('p.verif_ab', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_ab')::bigint) v;
SELECT public.fn_izo_doc_confirma(current_setting('p.doc_ab')::bigint, (current_setting('p.verif_ab')::jsonb ->> 'versiune')::bigint, current_setting('p.verif_ab')::jsonb ->> 'hash') ->> 'idempotent' AS conf_ab;
:CTX0
DO $t$ DECLARE v jsonb := current_setting('p.verif_ab')::jsonb; BEGIN
  IF (v ->> 'ok')::boolean IS NOT TRUE
     OR (SELECT string_agg((a ->> 'nr_crt') || ':' || (a ->> 'cod'), ',') FROM jsonb_array_elements(v -> 'avertismente') a WHERE a ->> 'cod' = 'posibila_dubla_receptie') IS DISTINCT FROM '1:posibila_dubla_receptie' THEN
    RAISE EXCEPTION 'REZ C4: %', v;
  END IF;
END $t$;

-- ═══ C5: R7 cu serie = refuz GLOBAL (alt proiect), cheia = serie canonică + tip; dublura în document ═══
SELECT set_config('p.doc_ac', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900302,"depozit_id":900303,"sablon":"aviz_armaturi","furnizor":"Alt Furnizor Proba","nr_document":"AC-E3C-1","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900303,"serie":"rb 001","cantitate":1},{"nr_crt":2,"tip_material_id":900306,"serie":"RB-001","cantitate":1},{"nr_crt":3,"tip_material_id":900303,"serie":"RB-002","cantitate":1}]', NULL) r;
SELECT set_config('p.verif_ac', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_ac')::bigint) v;
SELECT set_config('p.doc_ad', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Armaturi Proba","nr_document":"AD-E3C-1","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900306,"serie":"X-1","cantitate":1},{"nr_crt":2,"tip_material_id":900306,"serie":"x 1","cantitate":1},{"nr_crt":3,"tip_material_id":900305,"serie":"..","cantitate":1}]', NULL) r;
SELECT set_config('p.verif_ad', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_ad')::bigint) v;
DO $t$ DECLARE c jsonb := current_setting('p.verif_ac')::jsonb; d jsonb := current_setting('p.verif_ad')::jsonb; BEGIN
  IF (SELECT string_agg((a ->> 'nr_crt') || ':' || (a ->> 'cod'), ',' ORDER BY a ->> 'nr_crt') FROM jsonb_array_elements(c -> 'blocante') a) IS DISTINCT FROM '1:serie_in_registru' THEN
    RAISE EXCEPTION 'REZ C5 global: %', c -> 'blocante';
  END IF;
  IF (SELECT string_agg((a ->> 'nr_crt') || ':' || (a ->> 'cod'), ',' ORDER BY a ->> 'nr_crt', a ->> 'cod') FROM jsonb_array_elements(d -> 'blocante') a)
     IS DISTINCT FROM '1:serie_dublura,2:serie_dublura,3:serie_invalida' THEN RAISE EXCEPTION 'REZ C5 dublura / serie goala: %', d -> 'blocante'; END IF;
  BEGIN
    PERFORM public.fn_izo_doc_confirma(current_setting('p.doc_ac')::bigint, (c ->> 'versiune')::bigint, c ->> 'hash'); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%blocante%serie_in_registru%' THEN RAISE EXCEPTION 'REZ C5 confirmare: %', SQLERRM; END IF; END;
END $t$;

-- ═══ C6: D1 = a — seria obligatorie la robinet / îmbinare electroizolantă (rândurile ne-refuzate); C8: tipuri nepermise ═══
SELECT set_config('p.doc_ae', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Armaturi Proba","nr_document":"AE-E3C-1","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900303,"cantitate":1},{"nr_crt":2,"tip_material_id":900304,"cantitate":1},{"nr_crt":3,"tip_material_id":900305,"cantitate":30},
    {"nr_crt":4,"tip_material_id":900303,"cantitate":1,"decizie":"refuzat_la_receptie","motiv":"fara serie, refuzat"},
    {"nr_crt":5,"tip_material_id":900301,"cantitate":1},{"nr_crt":6,"tip_material_id":900309,"cantitate":1},{"nr_crt":7,"tip_material_id":900308,"cantitate":1},
    {"nr_crt":8,"tip_material_id":900310,"cantitate":1}]', NULL) r;
SELECT set_config('p.verif_ae', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_ae')::bigint) v;
DO $t$ DECLARE e jsonb := current_setting('p.verif_ae')::jsonb; BEGIN
  IF (SELECT string_agg((a ->> 'nr_crt') || ':' || (a ->> 'cod'), ',' ORDER BY (a ->> 'nr_crt')::int, a ->> 'cod') FROM jsonb_array_elements(e -> 'blocante') a)
     IS DISTINCT FROM '1:serie_lipsa,2:serie_lipsa,5:tip_nepermis,6:tip_nepermis,7:tip_nepermis,8:tip_nepermis' THEN RAISE EXCEPTION 'REZ C6 / C8: %', e -> 'blocante'; END IF;
END $t$;

-- ═══ C7 / C9 / C10: cantitate, câmpuri nepermise, coloanele noi pe șabloanele vechi — refuz la salvare (RPC + garda rândului) ═══
DO $t$
DECLARE a jsonb := '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Refuz Proba","nr_document":"AR-E3C-1","data_document":"2026-12-21"}';
  t jsonb := '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_teava","furnizor":"Furnizor Refuz Proba","nr_document":"AV-E3C-R","data_document":"2026-12-21","total_m":12.1}';
  k jsonb := '{"proiect_id":900300,"depozit_id":900301,"sablon":"lista_ambalare_curbe","furnizor":"Furnizor Refuz Proba","nr_document":"PL-E3C-R","data_document":"2026-12-21","total_bucati":1}';
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
      ('C7 cantitate cu serie', a, '[{"nr_crt":1,"tip_material_id":900303,"serie":"RB-9","cantitate":2}]', '%cu serie%'),
      ('C7 cantitate lipsa', a, '[{"nr_crt":1,"tip_material_id":900305}]', '%cantitatea e obligatorie%'),
      ('C7 cantitate 0', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":0}]', '%cantitatea e obligatorie%'),
      ('C7 cantitate zecimala', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":2.5}]', '%cantitatea e obligatorie%'),
      ('C7 tip lipsa', a, '[{"nr_crt":1,"cantitate":3}]', '%tipul materialului e obligatoriu%'),
      ('C9 perete', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":3,"perete_mm":7.1}]', '%perete / lungime / unghi%'),
      ('C9 lungime', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":3,"lungime_doc_mm":1000}]', '%perete / lungime / unghi%'),
      ('C9 unghi', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":3,"unghi_doc":45}]', '%perete / lungime / unghi%'),
      ('C9 dn', a, '[{"nr_crt":1,"tip_material_id":900305,"cantitate":3,"dn":5}]', '%izo_doc_rand_dn_check%'),
      ('C10 teava cu dn', t, '[{"nr_crt":1,"serie":"301AA90101","lungime_doc_mm":12100,"perete_mm":7.1,"dn":100}]', '%doar pe avizul de armaturi%'),
      ('C10 teava cu tip', t, '[{"nr_crt":1,"serie":"301AA90102","lungime_doc_mm":12100,"perete_mm":7.1,"tip_material_id":900301}]', '%doar pe avizul de armaturi%'),
      ('C10 teava fara serie', t, '[{"nr_crt":1,"lungime_doc_mm":12100,"perete_mm":7.1}]', '%seria e obligatorie%'),
      ('C10 teava cantitate 2', t, '[{"nr_crt":1,"serie":"301AA90103","lungime_doc_mm":12100,"perete_mm":7.1,"cantitate":2}]', '%un rând = o bucată%'),
      ('C10 curba cu clasa', k, '[{"nr_crt":1,"serie":"9010","sarja":"H2","perete_mm":8,"unghi_doc":45,"clasa":"PN 40"}]', '%doar pe avizul de armaturi%')
    ) x(et, antet, randuri, asteptat) LOOP
    BEGIN
      PERFORM public.fn_izo_doc_salveaza(NULL, NULL, c.antet, c.randuri::jsonb, NULL); RAISE EXCEPTION 'NEREFUZAT';
    EXCEPTION WHEN OTHERS THEN
      IF translate(SQLERRM, 'ăâîșțĂÂÎȘȚ', 'aaistAAIST') NOT LIKE translate(c.asteptat, 'ăâîșțĂÂÎȘȚ', 'aaistAAIST') THEN RAISE EXCEPTION 'REZ %: %', c.et, SQLERRM; END IF;
    END;
  END LOOP;
END $t$;
:CA_PG
-- garda rândului pe calea directă (fără RPC): editorul draftului inserează un rând cu serie și cantitate 2 → refuz
DO $t$ BEGIN
  BEGIN
    SET LOCAL ROLE izo_doc_editor;
    INSERT INTO public.izo_documente_intrare_randuri (document_id, nr_crt, serie, cantitate, tip_material_id) VALUES (current_setting('p.doc_ad')::bigint, 99, 'RB-99', 2, 900303);
    RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%cu serie = o bucat%' THEN RAISE EXCEPTION 'REZ C7 garda directa: %', SQLERRM; END IF; END;
END $t$;
RESET ROLE;

-- ═══ C11 / C12: șabloanele vechi după migrare (confirmare + PV); R3'' reapel după o tranziție legitimă ulterioară (țeava iese pe tronson) ═══
:CA_G
:CTX0
SELECT set_config('p.doc_tt', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_teava","furnizor":"Furnizor Teava Proba","nr_document":"AV-E3C-2","data_document":"2026-12-21","total_m":12.1}',
  '[{"nr_crt":1,"serie":"301AA90201","lungime_doc_mm":12100,"perete_mm":7.1,"diametru_mm":610,"greutate_kg":1500.0}]', NULL) r;
SELECT set_config('p.verif_tt', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_tt')::bigint) v;
SELECT set_config('p.conf_tt', public.fn_izo_doc_confirma(current_setting('p.doc_tt')::bigint, (current_setting('p.verif_tt')::jsonb ->> 'versiune')::bigint,
  current_setting('p.verif_tt')::jsonb ->> 'hash')::text, false) IS NOT NULL AS c;
:CTX0
SELECT set_config('p.pv_tt', public.fn_izo_doc_pv(current_setting('p.doc_tt')::bigint, (current_setting('p.conf_tt')::jsonb ->> 'versiune')::bigint, 'PV E3C 2', DATE '2026-12-21')::text, false) IS NOT NULL AS pv;
:CTX0
SELECT public.fn_izo_iesire_tronson(gen_random_uuid(), 900301, 900301, ARRAY[(current_setting('p.conf_tt')::jsonb -> 'bucati' ->> 0)::bigint], 'AV-E3C-IES-1', DATE '2026-12-21') ->> 'cod' AS iesire_tt;
:CTX0
SELECT set_config('p.pv_tt2', public.fn_izo_doc_pv(current_setting('p.doc_tt')::bigint, 0, 'PV E3C 2', DATE '2026-12-21')::text, false) IS NOT NULL AS pv2;
:CTX0
SELECT set_config('p.doc_cc', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"lista_ambalare_curbe","furnizor":"Furnizor Curbe Proba","nr_document":"PL-E3C-2","data_document":"2026-12-21","total_bucati":1}',
  '[{"nr_crt":1,"serie":"9020","sarja":"H9","perete_mm":8,"diametru_mm":610,"unghi_doc":22.5,"cantitate":1}]', NULL) r;
SELECT set_config('p.verif_cc', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_cc')::bigint) v;
SELECT public.fn_izo_doc_confirma(current_setting('p.doc_cc')::bigint, (current_setting('p.verif_cc')::jsonb ->> 'versiune')::bigint, current_setting('p.verif_cc')::jsonb ->> 'hash') ->> 'idempotent' AS conf_cc;
:CTX0
:CA_PG
DO $t$ DECLARE p jsonb := current_setting('p.pv_tt')::jsonb; p2 jsonb := current_setting('p.pv_tt2')::jsonb; v_b bigint := (current_setting('p.conf_tt')::jsonb -> 'bucati' ->> 0)::bigint;
BEGIN
  IF (SELECT tip_cod || ':' || stare || ':' || cantitate FROM public.magazie_bucati WHERE id = v_b) IS DISTINCT FROM 'teava:pe_tronson:1' THEN RAISE EXCEPTION 'REZ C11 teava dupa iesire'; END IF;
  IF (p ->> 'randuri_receptionate', p ->> 'cantitate_receptionata', p ->> 'bucati_receptionate') IS DISTINCT FROM ('1', '1', '1')
     OR (p2 ->> 'randuri_receptionate', p2 ->> 'cantitate_receptionata', p2 ->> 'bucati_receptionate') IS DISTINCT FROM ('1', '1', '1') OR NOT (p2 ->> 'idempotent')::boolean THEN
    RAISE EXCEPTION 'REZ C12 PV teava inainte / dupa iesire: % / %', p, p2;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente e JOIN public.izo_documente_intrare d ON d.eveniment_intrare_id = e.id
                  WHERE d.id = current_setting('p.doc_cc')::bigint AND e.tip = 'intrare_lista_ambalare')
     OR NOT EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente e JOIN public.izo_documente_intrare d ON d.eveniment_intrare_id = e.id
                  WHERE d.id = current_setting('p.doc_tt')::bigint AND e.tip = 'intrare_aviz') THEN
    RAISE EXCEPTION 'REZ C11 evenimentele sabloanelor vechi';
  END IF;
END $t$;

-- ═══ C13: PV fără rânduri conforme (doar carantină): 0 / 0 / 0 + pv_fara_bucati; reapel 0 / 0 / 0, avertismente [] ═══
:CA_G
SELECT set_config('p.doc_an', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Armaturi Proba","nr_document":"AN-E3C-1","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900307,"cantitate":4,"decizie":"primit_neconform","motiv":"ambalaj rupt"}]', NULL) r;
SELECT set_config('p.verif_an', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_an')::bigint) v;
SELECT set_config('p.conf_an', public.fn_izo_doc_confirma(current_setting('p.doc_an')::bigint, (current_setting('p.verif_an')::jsonb ->> 'versiune')::bigint,
  current_setting('p.verif_an')::jsonb ->> 'hash')::text, false) IS NOT NULL AS c;
:CTX0
SELECT set_config('p.pv_an', public.fn_izo_doc_pv(current_setting('p.doc_an')::bigint, (current_setting('p.conf_an')::jsonb ->> 'versiune')::bigint, 'PV E3C 3', DATE '2026-12-21')::text, false) IS NOT NULL AS pv;
:CTX0
SELECT set_config('p.pv_an2', public.fn_izo_doc_pv(current_setting('p.doc_an')::bigint, 0, 'PV E3C 3', DATE '2026-12-21')::text, false) IS NOT NULL AS pv2;
:CTX0
DO $t$ DECLARE p jsonb := current_setting('p.pv_an')::jsonb; p2 jsonb := current_setting('p.pv_an2')::jsonb; BEGIN
  IF (p ->> 'randuri_receptionate', p ->> 'cantitate_receptionata', p ->> 'bucati_receptionate') IS DISTINCT FROM ('0', '0', '0')
     OR (SELECT string_agg(a ->> 'cod', ',') FROM jsonb_array_elements(p -> 'avertismente') a) IS DISTINCT FROM 'pv_fara_bucati'
     OR (p2 ->> 'randuri_receptionate', p2 ->> 'cantitate_receptionata', p2 ->> 'bucati_receptionate') IS DISTINCT FROM ('0', '0', '0')
     OR p2 -> 'avertismente' <> '[]'::jsonb OR NOT (p2 ->> 'idempotent')::boolean THEN RAISE EXCEPTION 'REZ C13: % / %', p, p2; END IF;
END $t$;

-- ═══ C14: R4 — refuzul EXPLICIT pe o bucată alt reală (robinetul recepționat): ieșire manuală, ieșire cu aviz, fapt de birou, tăiere ═══
DO $t$ DECLARE v_b bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; BEGIN
  BEGIN PERFORM public.fn_izo_iesire_tronson(gen_random_uuid(), 900301, 900301, ARRAY[v_b], 'AV-E3C-IES-2', DATE '2026-12-21'); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C14 iesire manuala: %', SQLERRM; END IF; END;
  BEGIN PERFORM public.fn_izo_iesire_cu_aviz(gen_random_uuid(), 900301, 900301, ARRAY[v_b], DATE '2026-12-21', NULL, 'Sofer Proba', false, NULL, 'PH 01 PRB', '{"tip":"intern"}'); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C14 iesire cu aviz: %', SQLERRM; END IF; END;
END $t$;
:CTX0
:CA_PG
INSERT INTO public.izo_preverificari (id, uid, proiect_id, tronson_id, autor_profile_id, dispozitiv_id) OVERRIDING SYSTEM VALUE
  VALUES (900301, gen_random_uuid(), 900300, 900301, '90030000-0000-4000-8000-000000000001', gen_random_uuid());
INSERT INTO public.izo_declaratii (id, uid, preverificare_id, proiect_id, tronson_id, tip, versiune, declarat_de, declarat_de_angajat, dispozitiv_id, ultimul_op_id,
  stare, payload, data_montaj, sursa_bucata_id) OVERRIDING SYSTEM VALUE
  VALUES (900301, gen_random_uuid(), 900301, 900300, 900301, 'taiere', 1, '90030000-0000-4000-8000-000000000001', 900301, gen_random_uuid(), gen_random_uuid(),
          'trimisa', '{}', DATE '2026-12-21', (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint);
DO $t$ DECLARE v_b bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; BEGIN
  BEGIN PERFORM public.fn_izo_birou_fapt(v_b, 'iesire', 'proba', 900301, 900301, '90030000-0000-4000-8000-000000000001', NULL, now(), 'proba E3c'); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C14 birou iesire: %', SQLERRM; END IF; END;
  BEGIN PERFORM public.fn_izo_birou_fapt(v_b, 'aproba', 'proba', 900301, 900301, '90030000-0000-4000-8000-000000000001', NULL, now(), 'proba E3c'); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C14 birou montaj: %', SQLERRM; END IF; END;
  BEGIN PERFORM public.fn_izo_taiere_fapt(900301); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C14 taiere: %', SQLERRM; END IF; END;
  IF (SELECT stare || ':' || locatie_tip FROM public.magazie_bucati WHERE id = v_b) IS DISTINCT FROM 'receptionat:depozit' THEN RAISE EXCEPTION 'REZ C14: bucata s-a miscat'; END IF;
END $t$;

-- ═══ C17 (r2, Jakarinos r1 P1): R4 pe traseul REAL din teren. Utilizatorul de teren (03, inginer_izometrie, prin API: authenticator + authenticated +
-- JWT) pregătește frontul, deschide sesiunea și trimite prin fn_izo_sync_push declarații de montaj, de tăiere și o cuplare (capăt de sudură) pe
-- robinetul recepționat → fiecare operație e respinsă cu motivul explicit (IZ001 → rezultat „eroare”, motivul în răspunsul lotului și în jurnal),
-- nicio declarație / rezervare / sudură scrisă, bucata neatinsă.
-- C18: R4 pe traseul REAL de aprobare. O declarație de montaj trimisă pe același robinet (fixtură directă, ca o declarație de dinaintea migrării):
-- previzualizarea MP (02, fn_izo_aprobare_lot) arată refuzul explicit în simulare, iar fn_izo_aproba îl ridică; nimic scris.
-- Ambele într-un SAVEPOINT anulat: C15 / C16 pornesc din aceeași stare ca înainte. ═══
\set CA_T 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator; SELECT set_config(''request.jwt.claims'', ''{"sub":"90030000-0000-4000-8000-000000000003","role":"authenticated"}'', false) IS NOT NULL AS jwt; SET ROLE authenticated;'
\set CA_MP 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator; SELECT set_config(''request.jwt.claims'', ''{"sub":"90030000-0000-4000-8000-000000000002","role":"authenticated"}'', false) IS NOT NULL AS jwt; SET ROLE authenticated;'
:CA_PG
:CTX0
SAVEPOINT c17_c18;
:CA_T
DO $t$ DECLARE v_r jsonb; v_dev uuid := '90030000-0000-4000-8000-00000000d017'; v_ses uuid := '90030000-0000-4000-8000-00000000c017';
  v_rob bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; v_tt bigint := (current_setting('p.conf_tt')::jsonb -> 'bucati' ->> 0)::bigint;
  v_zi date := (now() AT TIME ZONE 'Europe/Bucharest')::date; v_seq integer := 1; v_uids uuid[] := '{}'; v_u uuid; c record;
BEGIN
  v_r := public.fn_izo_teren_pregateste(900300, 900301, v_dev);
  IF NOT v_r ? 'checksum' THEN RAISE EXCEPTION 'REZ C17 pregatire: %', v_r; END IF;
  v_r := public.fn_izo_sync_push(v_dev, jsonb_build_array(jsonb_build_object('op_id', gen_random_uuid(), 'seq', v_seq, 'versiune_format', 1,
    'tip_op', 'sesiune_deschide', 'payload', jsonb_build_object('proiect_id', 900300, 'tronson_id', 900301, 'uid', v_ses, 'zi', v_zi))));
  IF v_r #>> '{rezultate,0,cod}' IS DISTINCT FROM 'acceptat' THEN RAISE EXCEPTION 'REZ C17 sesiune: %', v_r; END IF;
  FOR c IN SELECT * FROM (VALUES
      ('montaj', jsonb_build_object('tip', 'montaj', 'bucata', jsonb_build_object('bucata_id', v_rob), 'lungime_montata_mm', 500,
         'confirmare', jsonb_build_object('mod', 'masurat'))),
      ('taiere', jsonb_build_object('tip', 'taiere', 'sursa', jsonb_build_object('bucata_id', v_rob), 'baza_mm', 500, 'puncte_mm', jsonb_build_array(200),
         'copii', jsonb_build_array(jsonb_build_object('uid', gen_random_uuid(), 'lungime_mm', 200, 'destinatie', 'montaj'),
                                    jsonb_build_object('uid', gen_random_uuid(), 'lungime_mm', 300, 'destinatie', 'depozit')),
         'confirmare', jsonb_build_object('mod', 'masurat'))),
      ('cuplare', jsonb_build_object('tip', 'cuplare', 'sudura', jsonb_build_object('nr', 9017),
         'capat1', jsonb_build_object('bucata_id', v_rob, 'capat', 'A'), 'capat2', jsonb_build_object('bucata_id', v_tt, 'capat', 'B')))
    ) x(et, p) LOOP
    v_seq := v_seq + 1; v_u := gen_random_uuid(); v_uids := v_uids || v_u;
    v_r := public.fn_izo_sync_push(v_dev, jsonb_build_array(jsonb_build_object('op_id', gen_random_uuid(), 'seq', v_seq, 'versiune_format', 1,
      'tip_op', 'decl_salveaza', 'payload', c.p || jsonb_build_object('proiect_id', 900300, 'tronson_id', 900301, 'uid', v_u,
        'preverificare_uid', v_ses, 'versiune_baza', 0))));
    IF v_r #>> '{rezultate,0,cod}' IS DISTINCT FROM 'eroare' OR coalesce(v_r #>> '{rezultate,0,motiv}', '') NOT LIKE 'armatura_fara_iesire:%' THEN
      RAISE EXCEPTION 'REZ C17 %: %', c.et, v_r;
    END IF;
  END LOOP;
  PERFORM set_config('p.c17_uids', array_to_string(v_uids, ','), false);
END $t$;
:CA_PG
DO $t$ DECLARE v_rob bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; BEGIN
  IF EXISTS (SELECT 1 FROM public.izo_declaratii d WHERE d.uid = ANY (string_to_array(current_setting('p.c17_uids'), ',')::uuid[]))
     OR EXISTS (SELECT 1 FROM public.izo_suduri w WHERE w.proiect_id = 900300 AND w.nr = 9017)
     OR EXISTS (SELECT 1 FROM public.izo_rezervari r WHERE r.bucata_id = v_rob)
     OR (SELECT stare || ':' || locatie_tip FROM public.magazie_bucati WHERE id = v_rob) IS DISTINCT FROM 'receptionat:depozit'
     OR (SELECT count(*) FROM public.izo_operatii o WHERE o.autor_profile_id = '90030000-0000-4000-8000-000000000003' AND o.rezultat = 'eroare'
           AND o.cod LIKE 'armatura_fara_iesire:%') <> 3 THEN
    RAISE EXCEPTION 'REZ C17: urme ale operatiilor respinse sau bucata schimbata';
  END IF;
END $t$;
DO $t$ DECLARE v_s public.izo_preverificari; v_d public.izo_declaratii; v_rob bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; BEGIN
  INSERT INTO public.izo_preverificari (uid, proiect_id, tronson_id, autor_profile_id, dispozitiv_id, stare, trimisa_la, trimisa_op_id)
    VALUES (gen_random_uuid(), 900300, 900301, '90030000-0000-4000-8000-000000000003', gen_random_uuid(), 'trimisa', now(), gen_random_uuid()) RETURNING * INTO v_s;
  INSERT INTO public.izo_declaratii (uid, preverificare_id, proiect_id, tronson_id, tip, versiune, declarat_de, declarat_de_angajat, dispozitiv_id, ultimul_op_id,
      stare, identificare, bucata_id, payload, data_montaj)
    VALUES (gen_random_uuid(), v_s.id, 900300, 900301, 'montaj', 1, '90030000-0000-4000-8000-000000000003', 900303, v_s.dispozitiv_id, gen_random_uuid(),
      'trimisa', 'bucata', v_rob, jsonb_build_object('lungime_montata_mm', 500, 'confirmare', jsonb_build_object('mod', 'masurat')),
      (now() AT TIME ZONE 'Europe/Bucharest')::date)
    RETURNING * INTO v_d;
  PERFORM set_config('p.c18', jsonb_build_object('prev', v_s.id, 'id', v_d.id, 'versiune', v_d.versiune, 'updated_at', v_d.updated_at)::text, false);
END $t$;
:CTX0
:CA_MP
DO $t$ DECLARE c jsonb := current_setting('p.c18')::jsonb; v_p jsonb; BEGIN
  v_p := public.fn_izo_aprobare_lot((c ->> 'prev')::bigint);
  IF coalesce(v_p #>> '{simulare,refuz}', '') NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C18 previzualizare: %', v_p -> 'simulare'; END IF;
  BEGIN
    PERFORM public.fn_izo_aproba(gen_random_uuid(), (c ->> 'prev')::bigint,
      jsonb_build_array(jsonb_build_object('declaratie_id', (c ->> 'id')::bigint, 'versiune', (c ->> 'versiune')::integer, 'updated_at', c ->> 'updated_at')),
      v_p ->> 'amprenta', '{}');
    RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C18 aprobare: %', SQLERRM; END IF; END;
END $t$;
:CA_PG
DO $t$ DECLARE c jsonb := current_setting('p.c18')::jsonb; v_rob bigint := (current_setting('p.conf_aa')::jsonb -> 'bucati' ->> 0)::bigint; BEGIN
  IF (SELECT stare FROM public.izo_declaratii WHERE id = (c ->> 'id')::bigint) IS DISTINCT FROM 'trimisa'
     OR (SELECT stare || ':' || locatie_tip FROM public.magazie_bucati WHERE id = v_rob) IS DISTINCT FROM 'receptionat:depozit'
     OR EXISTS (SELECT 1 FROM public.izo_operatii o WHERE o.autor_profile_id = '90030000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'REZ C18: aprobarea a lasat urme sau bucata s-a schimbat';
  END IF;
END $t$;
ROLLBACK TO SAVEPOINT c17_c18;
RELEASE SAVEPOINT c17_c18;
:CA_PG
:CTX0

-- ═══ C15: R1'' — garda CENTRALĂ pe bucățile alt, izolată: scriitorul registrului E2a, cu marcajul lui valid (trece de celelalte gărzi), și o
-- emulare a ieșirii scriitorului de montaj FĂRĂ refuzul explicit (marcajul montajului corect) → refuzate de fn_izo_garda_bucati ═══
DO $t$ DECLARE v_aa bigint := current_setting('p.doc_aa')::bigint; v_rob bigint; v_prez bigint; v_car bigint; c record; BEGIN
  SELECT id INTO v_rob FROM public.magazie_bucati WHERE aviz_intrare_id = v_aa AND nr_crt_aviz = 1;
  SELECT id INTO v_prez FROM public.magazie_bucati WHERE aviz_intrare_id = v_aa AND nr_crt_aviz = 2;
  SELECT id INTO v_car FROM public.magazie_bucati WHERE aviz_intrare_id = v_aa AND nr_crt_aviz = 4;
  FOR c IN SELECT * FROM (VALUES
      ('cantitate', format('UPDATE public.magazie_bucati SET cantitate = 47 WHERE id = %s', v_prez), 'izo E3c: identitatea%'),
      ('um', format('UPDATE public.magazie_bucati SET um = %L WHERE id = %s', 'kg', v_prez), 'izo E3c: identitatea%'),
      ('tip', format('UPDATE public.magazie_bucati SET tip_material_id = 900306 WHERE id = %s', v_rob), 'izo E3c: identitatea%'),
      ('serie', format('UPDATE public.magazie_bucati SET serie = %L WHERE id = %s', 'RB-777', v_rob), 'izo E3c: identitatea%'),
      ('dn', format('UPDATE public.magazie_bucati SET atribute = atribute || %L WHERE id = %s', '{"dn":50}', v_rob), 'izo E3c: identitatea%'),
      ('clasa', format('UPDATE public.magazie_bucati SET atribute = atribute - %L WHERE id = %s', 'clasa', v_rob), 'izo E3c: identitatea%'),
      ('proiect', format('UPDATE public.magazie_bucati SET proiect_id = 900302 WHERE id = %s', v_rob), 'izo E3c: identitatea%'),
      ('rand aviz', format('UPDATE public.magazie_bucati SET nr_crt_aviz = 9 WHERE id = %s', v_rob), 'izo E3c: identitatea%'),
      ('pierduta', format('UPDATE public.magazie_bucati SET stare = %L WHERE id = %s', 'pierduta', v_rob), 'armatura_fara_iesire:%'),
      ('montata', format('UPDATE public.magazie_bucati SET stare = %L WHERE id = %s', 'montata', v_rob), 'armatura_fara_iesire:%'),
      ('carantina iesire', format('UPDATE public.magazie_bucati SET stare = %L WHERE id = %s', 'receptionat', v_car), 'armatura_fara_iesire:%'),
      ('anulata fara storno', format('UPDATE public.magazie_bucati SET stare = %L WHERE id = %s', 'anulata', v_car), 'armatura_fara_iesire:%'),
      ('pe tronson', format('UPDATE public.magazie_bucati SET stare = %L, locatie_tip = %L, tronson_id = 900301, depozit_id = NULL WHERE id = %s', 'pe_tronson', 'tronson', v_rob), 'armatura_fara_iesire:%'),
      ('alt depozit', format('UPDATE public.magazie_bucati SET depozit_id = 900303 WHERE id = %s', v_rob), 'armatura_fara_iesire:%')
    ) x(et, sql, asteptat) LOOP
    BEGIN
      SET LOCAL ROLE izo_registru_writer;
      PERFORM set_config('izo.registru_tx', txid_current()::text, true);
      EXECUTE c.sql;
      RAISE EXCEPTION 'NEREFUZAT';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE c.asteptat THEN RAISE EXCEPTION 'REZ C15 % : %', c.et, SQLERRM; END IF;
    END;
  END LOOP;
  -- câmpurile din afara identității rămân editabile de scriitorii legitimi (R1'' e restrâns la identitate + cantitate + loc + stare)
  SET LOCAL ROLE izo_registru_writer;
  PERFORM set_config('izo.registru_tx', txid_current()::text, true);
  UPDATE public.magazie_bucati SET observatii = 'nota proba E3c' WHERE id = v_rob;
  RESET ROLE;
  PERFORM set_config('izo.registru_tx', '', true);
END $t$;
RESET ROLE;
:CTX0
-- emularea scriitorului de montaj (corpul fn_izo_birou_fapt 'iesire' fără refuzul explicit), cu marcajul exact → garda centrală refuză
DO $t$ DECLARE v_b public.magazie_bucati; v_dupa public.magazie_bucati; v_ctx text; v_now timestamptz := clock_timestamp(); BEGIN
  BEGIN
    SET LOCAL ROLE izo_montaj_writer;
    SELECT * INTO STRICT v_b FROM public.magazie_bucati WHERE aviz_intrare_id = current_setting('p.doc_aa')::bigint AND nr_crt_aviz = 3 FOR UPDATE;
    v_dupa := v_b; v_dupa.updated_at := v_now; v_dupa.server_ver := nextval('public.izo_server_ver_seq');
    v_dupa.stare := 'pe_tronson'; v_dupa.locatie_tip := 'tronson'; v_dupa.tronson_id := 900301; v_dupa.depozit_id := NULL;
    v_dupa.atribute := coalesce(v_b.atribute, '{}'::jsonb) || jsonb_build_object('depozit_origine_id', 900301);
    v_ctx := concat_ws('|', txid_current()::text, 'iesire', 'emulare', v_b.proiect_id, 900301, v_dupa.server_ver, v_b.id);
    PERFORM public.fn_izo_montaj_marcheaza(v_ctx, to_jsonb(v_b), to_jsonb(v_dupa), NULL);
    UPDATE public.magazie_bucati SET stare = v_dupa.stare, locatie_tip = v_dupa.locatie_tip, depozit_id = v_dupa.depozit_id, tronson_id = v_dupa.tronson_id,
      atribute = v_dupa.atribute, server_ver = v_dupa.server_ver, updated_at = v_now WHERE id = v_b.id;
    RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'armatura_fara_iesire:%' THEN RAISE EXCEPTION 'REZ C15 emulare montaj: %', SQLERRM; END IF; END;
END $t$;
RESET ROLE;
:CTX0

-- ═══ C16: storno INTEGRAL (anularea E3b, administrativă): toate bucățile anulata, cantitățile neschimbate, câte o mișcare de storno pe bucată;
-- seria se eliberează (indexul pe rândurile vii) ═══
SELECT public.fn_izo_doc_anuleaza(current_setting('p.doc_aa')::bigint, 'proba storno integral E3c', '90030000-0000-4000-8000-000000000002')::text AS anulare_aa \gset
:CTX0
DO $t$ DECLARE v_aa bigint := current_setting('p.doc_aa')::bigint; d public.izo_documente_intrare; BEGIN
  SELECT * INTO d FROM public.izo_documente_intrare WHERE id = v_aa;
  IF d.stare <> 'anulat' OR d.eveniment_storno_intrare_id IS NULL OR d.eveniment_storno_pv_id IS NULL THEN RAISE EXCEPTION 'REZ C16 antet'; END IF;
  IF (SELECT string_agg(b.nr_crt_aviz || ':' || b.stare || ':' || b.cantitate, ',' ORDER BY b.nr_crt_aviz) FROM public.magazie_bucati b WHERE b.aviz_intrare_id = v_aa)
     IS DISTINCT FROM '1:anulata:1,2:anulata:48,3:anulata:1,4:anulata:10' THEN RAISE EXCEPTION 'REZ C16 bucati'; END IF;
  IF (SELECT count(*) FROM public.magazie_bucati_miscari m WHERE m.eveniment_id = d.eveniment_storno_intrare_id AND m.rol = 'anulat' AND m.stare_dupa = 'anulata') <> 4
     OR (SELECT count(DISTINCT m.bucata_id) FROM public.magazie_bucati_miscari m WHERE m.eveniment_id = d.eveniment_storno_intrare_id) <> 4
     OR (SELECT count(*) FROM public.magazie_bucati_miscari m WHERE m.eveniment_id = d.eveniment_storno_pv_id AND m.stare_inainte = 'receptionat' AND m.stare_dupa = 'sosit') <> 3 THEN
    RAISE EXCEPTION 'REZ C16 miscari de storno';
  END IF;
END $t$;
:CA_G
SELECT set_config('p.verif_ac2', v::text, false) IS NOT NULL AS c FROM public.fn_izo_doc_verifica(current_setting('p.doc_ac')::bigint) v;
DO $t$ BEGIN
  IF (current_setting('p.verif_ac2')::jsonb ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'REZ C16 seria nu s-a eliberat: %', current_setting('p.verif_ac2')::jsonb -> 'blocante'; END IF;
END $t$;
:CA_PG
DO $t$ BEGIN
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'REZ porti la final: %', public.fn_izo_porti_lipsa(); END IF;
END $t$;
SELECT 'PROBA_CAZURI_OK' AS rezultat;
ROLLBACK;
