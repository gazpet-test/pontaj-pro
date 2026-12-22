-- Proba 20270311a (E3c) — revenirea REFUZĂ cât există date E3c (L14). Cu migrarea aplicată (prin runner), într-o tranzacție ANULATĂ: fixtura + un
-- draft aviz_armaturi salvat de gestionar prin API, apoi revenirea rulată cu contextul runner-ului simulat (marcajul _ROLLBACK, plafonul, ag_ina_…).
-- Așteptat: excepția „20270311a revenire refuzata: 1 documente aviz_armaturi, 0 bucati alt, 0 evenimente …, 1 randuri …”, nimic schimbat.
-- Rulare: psql ca superuserul clonei (doar pentru comutarea identității), -v REV=<revenirea>. psql se oprește la excepție (ON_ERROR_STOP);
-- scriptul probei caută mesajul în ieșire.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
SET transaction_timeout = 15000;
\set CA_G 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator; SELECT set_config(''request.jwt.claims'', ''{"sub":"90030000-0000-4000-8000-000000000001","role":"authenticated"}'', false) IS NOT NULL AS jwt; SET ROLE authenticated;'
\set CA_PG 'RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION postgres;'
BEGIN;
\ir 20270311a_e3c_fixtura.sql
:CA_G
SELECT (r ->> 'document_id') IS NOT NULL AS draft FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":900300,"depozit_id":900301,"sablon":"aviz_armaturi","furnizor":"Furnizor Revenire Proba","nr_document":"AR-E3C-9","data_document":"2026-12-21"}',
  '[{"nr_crt":1,"tip_material_id":900305,"cantitate":12}]', NULL) r;
:CA_PG
SELECT set_config('gazpet.livrare_migrare', '20270311a_izometrie_e3c_armaturi_ROLLBACK:' || txid_current(), true) IS NOT NULL AS m,
       set_config('gazpet.plafon_tranzactie', '15000:' || txid_current(), true) IS NOT NULL AS p, set_config('izo.registru_tx', '', true) IS NOT NULL AS r;
CREATE TEMP TABLE ag_ina_e3c0000000000003 (x int);
\i :REV
SELECT 'REVENIRE_NEREFUZATA' AS rezultat;
ROLLBACK;
