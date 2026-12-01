-- Regresie (PG real, BEGIN / ROLLBACK, nimic scris): potrivirea apelurilor din postconditia 20270123a tine cont de schema.
-- Asteptat: zzt_a = extensions.gen_random_uuid() prins; zzt_b = gol; zzt_c = public.lower(uuid) prins; zzt_d = zzt_ext.lower(text) prins;
-- zzt_e = gol (auth.uid permis); zzt_f = public.lower(uuid) prins (conservator: orice suprasarcina din public cu acelasi nume).
BEGIN;
CREATE FUNCTION public.fn_ctc_zzt_a() RETURNS uuid LANGUAGE sql AS $f$ SELECT extensions.gen_random_uuid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_b() RETURNS uuid LANGUAGE sql AS $f$ SELECT gen_random_uuid() $f$;
CREATE FUNCTION public.lower(uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'x' $f$;
CREATE FUNCTION public.fn_ctc_zzt_c() RETURNS text LANGUAGE sql AS $f$ SELECT lower('00000000-0000-0000-0000-000000000000'::uuid) $f$;
CREATE SCHEMA zzt_ext; CREATE FUNCTION zzt_ext.lower(text) RETURNS text LANGUAGE sql AS $f$ SELECT 'y' $f$;
CREATE FUNCTION public.fn_ctc_zzt_d() RETURNS text LANGUAGE sql AS $f$ SELECT "zzt_ext"."lower"('X'::text) $f$;
CREATE FUNCTION public.fn_ctc_zzt_e() RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
CREATE FUNCTION public.fn_ctc_zzt_f() RETURNS text LANGUAGE sql AS $f$ SELECT lower('ABC') $f$;
SELECT p.proname, string_agg(DISTINCT p2.oid::regprocedure::text, ', ') AS prins
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc,
           '(?:([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[.][[:space:]]*"?)?([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    LEFT JOIN pg_proc p2 ON lower(p2.proname) = lower(w[2]) AND p2.oid <> p.oid
                   AND p2.pronamespace = CASE WHEN w[1] IS NULL THEN 'public'::regnamespace
                                              ELSE coalesce(to_regnamespace(lower(w[1])), to_regnamespace(w[1])) END
                   AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
                   AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_zzt%'
   GROUP BY 1 ORDER BY 1;
SELECT 'runtime_c', public.fn_ctc_zzt_c(), 'runtime_b', public.fn_ctc_zzt_b() IS NOT NULL;
ROLLBACK;
