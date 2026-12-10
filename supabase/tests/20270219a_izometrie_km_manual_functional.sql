-- Proba functionala pe clona (tranzactie anulata, fixturi proprii; clona nu are date de executie): km start 1000, randuri
-- 1 teava 12.0 | 2 teava fara lungime | 3 teava 12.5 | 4 separator | 5 legare | 6 curba 3.0 | 7 teava 12.0
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO executie_tronsoane (proiect_id, cod) VALUES (1, 'ZZ-KM-PROBA') RETURNING id AS tr \gset
INSERT INTO executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (1, :tr, 1000) RETURNING id AS pa \gset
INSERT INTO executie_tevi (pachet_id, poz_in_pachet, tip_rand, lungime_m) VALUES
 (:pa,1,'teava',12.0),(:pa,2,'teava',NULL),(:pa,3,'teava',12.5),(:pa,4,'separator',NULL),(:pa,5,'legare',NULL),(:pa,6,'curba',3.0),(:pa,7,'teava',12.0);
CREATE TEMP TABLE r AS SELECT poz_in_pachet p, id FROM executie_tevi WHERE pachet_id = :pa;
CREATE FUNCTION pg_temp.km() RETURNS text LANGUAGE sql AS $$ SELECT string_agg(coalesce(t.poz_km_m::text,'n'), ',' ORDER BY t.poz_in_pachet) FROM executie_tevi t JOIN r ON r.id = t.id $$;
-- automat (regula de azi): 1000,1000,1013 (1012.5 rotunjit),n,1013,1016 (1015.5),1028 (1027.5)
SELECT 'AUTOMAT ' || CASE WHEN pg_temp.km() = '1000,1000,1013,n,1013,1016,1028' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
UPDATE executie_tevi SET poz_km_manual_m = 1200 WHERE id = (SELECT id FROM r WHERE p = 2);
-- ancora pe 2: 1000,1200,1213 (1212.5),n,1213,1216 (1215.5),1228 (1227.5)
SELECT 'ANCORA ' || CASE WHEN pg_temp.km() = '1000,1200,1213,n,1213,1216,1228' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
UPDATE executie_tevi SET poz_km_manual_m = 5000 WHERE id = (SELECT id FROM r WHERE p = 4);
SELECT 'SEPARATOR ' || CASE WHEN pg_temp.km() = '1000,1200,1213,n,1213,1216,1228' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
UPDATE executie_tevi SET poz_km_manual_m = 900 WHERE id = (SELECT id FROM r WHERE p = 1);
-- primul rand manual castiga fata de km start; randul 2 ramane ancora 1200
SELECT 'PRIMUL ' || CASE WHEN pg_temp.km() = '900,1200,1213,n,1213,1216,1228' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
UPDATE executie_tevi SET poz_km_manual_m = NULL WHERE id IN (SELECT id FROM r);
SELECT 'REVENIT ' || CASE WHEN pg_temp.km() = '1000,1000,1013,n,1013,1016,1028' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
UPDATE executie_pachete_lansare SET km_start_m = NULL WHERE id = :pa;
SELECT 'KMSTART_NULL ' || CASE WHEN pg_temp.km() = 'n,n,n,n,n,n,n' THEN 'OK' ELSE 'GRESIT ' || pg_temp.km() END;
DO $$ BEGIN UPDATE executie_tevi SET poz_km_manual_m = -1 WHERE id = (SELECT id FROM r WHERE p = 1); RAISE NOTICE 'CHECK GRESIT'; EXCEPTION WHEN check_violation THEN RAISE NOTICE 'CHECK OK'; END $$;
ROLLBACK;
