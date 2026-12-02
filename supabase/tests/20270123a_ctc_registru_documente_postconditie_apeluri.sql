-- Regresie (Postgres real, BEGIN / ROLLBACK, nimic scris): potrivirea apelurilor din postconditia 20270123a (aceeasi expresie ca in $post$).
-- Asteptat: doar zzt_e (auth.uid()) trece; toate celelalte sunt prinse, inclusiv gen_random_uuid() necalificat (zzt_b: copia din extensions;
-- de aceea document_uid ia valoarea implicita a coloanei) si identificatorul Unicode (zzt_k).
-- zzt_l = RISC REZIDUAL DECLARAT (comentariu intre nume si paranteza): NU e prins; testul il fixeaza ca limita cunoscuta. Iese cu eroare la orice abatere.
BEGIN;
CREATE SCHEMA zzt_ext; CREATE SCHEMA "Zzt_Ext";
CREATE FUNCTION zzt_ext.lower(text) RETURNS text LANGUAGE sql AS $f$ SELECT 'y' $f$;
CREATE FUNCTION "Zzt_Ext".lower(text) RETURNS text LANGUAGE sql AS $f$ SELECT 'z' $f$;
CREATE FUNCTION public.lower(uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'x' $f$;
CREATE FUNCTION public.fn_ctc_zzt_a() RETURNS uuid LANGUAGE sql AS $f$ SELECT extensions.gen_random_uuid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_b() RETURNS uuid LANGUAGE sql AS $f$ SELECT gen_random_uuid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_c() RETURNS text LANGUAGE sql AS $f$ SELECT lower('00000000-0000-0000-0000-000000000000'::uuid) $f$;
CREATE FUNCTION public.fn_ctc_zzt_d() RETURNS text LANGUAGE sql AS $f$ SELECT "zzt_ext"."lower"('X'::text) $f$;
CREATE FUNCTION public.fn_ctc_zzt_e() RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_g() RETURNS text LANGUAGE sql AS $f$ SELECT -- no_such_schema.
  lower('00000000-0000-0000-0000-000000000000'::uuid) $f$;
CREATE FUNCTION public.fn_ctc_zzt_h() RETURNS uuid LANGUAGE sql AS $f$ SELECT extensions./* gap */gen_random_uuid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_i() RETURNS text LANGUAGE sql AS $f$ SELECT "Zzt_Ext".lower('X'::text) $f$;
CREATE FUNCTION public.fn_ctc_zzt_k() RETURNS uuid LANGUAGE sql AS $f$ SELECT U&"extens\0069ons".gen_random_uuid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_l() RETURNS uuid LANGUAGE sql AS $f$ SELECT extensions.gen_random_uuid/**/() $f$;
CREATE FUNCTION public.fn_ctc_zzt_j() RETURNS uuid LANGUAGE sql AS $f$ SELECT "extensions"."gen_random_uuid"() $f$;
CREATE TEMP TABLE zzt_rez AS
SELECT p.proname::text AS fn, string_agg(DISTINCT p2.oid::regprocedure::text, ', ') AS prins
  FROM pg_proc p LEFT JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w ON true  -- LEFT: si corpurile fara nicio potrivire apar
  LEFT JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
       AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
       AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
 WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_zzt%'
 GROUP BY 1;
SELECT fn, coalesce(prins, '-') AS prins FROM zzt_rez ORDER BY 1;
DO $t$
DECLARE v text;
BEGIN
  SELECT string_agg(fn, ',' ORDER BY fn) INTO v FROM zzt_rez WHERE (prins IS NULL) <> (fn IN ('fn_ctc_zzt_e', 'fn_ctc_zzt_l'));
  IF (SELECT count(*) FROM zzt_rez) <> 11 THEN RAISE EXCEPTION 'REGRESIE postconditie apeluri: % functii in loc de 11', (SELECT count(*) FROM zzt_rez); END IF;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'REGRESIE postconditie apeluri: abatere la %', v; END IF;
  RAISE NOTICE 'REGRESIE postconditie apeluri: TOTUL OK';
END $t$;
ROLLBACK;
