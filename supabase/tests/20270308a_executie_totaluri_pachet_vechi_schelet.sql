-- 20270308a: scheletul probei LOCALE pe PostgreSQL 17 (scripts/probe/proba_20270308a_pg17_local.sh). DOAR pe clusterul efemer al probei.
-- Ce contine:
--   * rolurile Supabase (anon / authenticated / service_role) + privilegiile implicite pe functii si tabele (ca pe platforma);
--   * executie_proiecte / executie_tronsoane / executie_pachete_lansare / executie_tevi reduse la coloanele atinse de proba, cu tipurile din
--     dumpul clonei (lungime_m numeric(8,3), total_lungime_m numeric(10,2), CHECK-ul tip_rand) si FK-ul real executie_tevi.pachet_id
--     -> executie_pachete_lansare ON DELETE CASCADE (verificarea FK pune KEY SHARE pe antet: cazul K al probei);
--   * functia de azi fn_executie_update_pachet_totaluri() OCTET CU OCTET (corpul din commitul 52f1015a, cu spatiile de final de rand; proba
--     verifica md5(pg_get_functiondef) = b49f7c1c41f8850904457663b0ad9376, valoarea citita pe productie 14.12.2026) + triggerul pe RAND de azi;
--   * doua triggere vecine ca pe productie: BEFORE UPDATE (updated_at) si un trigger pe INSTRUCTIUNE dupa INSERT care rescrie o coloana
--     irelevanta (poz_km_m, ca recalcularea km de pe productie) - UPDATE imbricat pe executie_tevi, filtrat de functia noua;
--   * portile Izometrie SIMULATE: fn_izo_porti_lipsa() = lista stampilelor (COMMENT pe cele 5 functii de definitii) diferite de definitia
--     calculata; definitia E4 = triggerele de pe executie_tevi + md5 al functiilor lor (ca poarta E4 reala, care amprenteaza triggerele
--     tabelului si functiile lor). Fara stampilele recalculate, orice schimbare de trigger face poarta rosie.
SET client_min_messages = warning;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

CREATE TABLE public.executie_proiecte (id bigint PRIMARY KEY, nume text NOT NULL, cod_intern text);
CREATE TABLE public.executie_tronsoane (id bigint PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id), cod text);
CREATE TABLE public.executie_pachete_lansare (
  id bigint PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  tronson_id bigint NOT NULL REFERENCES public.executie_tronsoane(id),
  nr_tevi integer NOT NULL DEFAULT 0,
  total_lungime_m numeric(10,2) NOT NULL DEFAULT 0,
  nr_pending_sant integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.executie_tevi (
  id bigint PRIMARY KEY,
  pachet_id bigint NOT NULL,
  poz_in_pachet integer NOT NULL,
  tip_rand text NOT NULL,
  lungime_m numeric(8,3),
  poz_km_m integer,
  sudura_sant_pending boolean DEFAULT false NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT executie_tevi_tip_rand_check CHECK ((tip_rand = ANY (ARRAY['teava'::text, 'legare'::text, 'separator'::text, 'curba'::text]))));
ALTER TABLE public.executie_tevi ADD CONSTRAINT executie_tevi_pachet_id_fkey FOREIGN KEY (pachet_id) REFERENCES public.executie_pachete_lansare(id) ON DELETE CASCADE;

-- triggerele vecine (forma, nu corpurile productiei)
CREATE FUNCTION public.fn_executie_touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp'
AS $f$ BEGIN NEW.updated_at := now(); RETURN NEW; END $f$;
CREATE TRIGGER tg_executie_tevi_touch BEFORE UPDATE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION public.fn_executie_touch_updated_at();
CREATE FUNCTION public.fn_executie_tevi_trg_insert_recalc() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $f$ BEGIN
  UPDATE public.executie_tevi t SET poz_km_m = t.poz_in_pachet * 10
   WHERE t.pachet_id IN (SELECT DISTINCT n.pachet_id FROM new_table n) AND t.poz_km_m IS DISTINCT FROM t.poz_in_pachet * 10;
  RETURN NULL;
END $f$;
CREATE TRIGGER trg_executie_tevi_insert_recalc AFTER INSERT ON public.executie_tevi REFERENCING NEW TABLE AS new_table
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_tevi_trg_insert_recalc();

-- functia de azi, octet cu octet
CREATE OR REPLACE FUNCTION public.fn_executie_update_pachet_totaluri()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pachet_id BIGINT;
BEGIN
  v_pachet_id := COALESCE(NEW.pachet_id, OLD.pachet_id);
  
  UPDATE public.executie_pachete_lansare p
  SET nr_tevi = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND tip_rand != 'separator'),
      total_lungime_m = (SELECT COALESCE(SUM(lungime_m), 0) FROM public.executie_tevi WHERE pachet_id = v_pachet_id),
      nr_pending_sant = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND sudura_sant_pending = true)
  WHERE p.id = v_pachet_id;
  
  RETURN COALESCE(NEW, OLD);
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_executie_update_pachet_totaluri() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_executie_update_pachet_totaluri() TO service_role;
CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION public.fn_executie_update_pachet_totaluri();

-- portile Izometrie SIMULATE (vezi antetul)
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e2-simulat'::text $f$;
CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e3-simulat'::text $f$;
CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e3b-simulat'::text $f$;
CREATE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e4b-simulat'::text $f$;
CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT md5(coalesce(string_agg(pg_get_triggerdef(g.oid) || '|' || g.tgenabled::text || '|' || md5(pg_get_functiondef(g.tgfoid)), E'\n' ORDER BY g.tgname), ''))
    FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal
$f$;
CREATE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE plpgsql STABLE AS $f$
DECLARE v text[] := '{}'::text[];
BEGIN
  IF obj_description('public.fn_izo_porti_definitii()'::regprocedure, 'pg_proc') IS DISTINCT FROM 'porti=' || public.fn_izo_porti_definitii() THEN v := v || 'stampila porti'::text; END IF;
  IF obj_description('public.fn_izo_porti_e3_definitii()'::regprocedure, 'pg_proc') IS DISTINCT FROM 'porti_e3=' || public.fn_izo_porti_e3_definitii() THEN v := v || 'stampila porti_e3'::text; END IF;
  IF obj_description('public.fn_izo_porti_e3b_definitii()'::regprocedure, 'pg_proc') IS DISTINCT FROM 'porti_e3b=' || public.fn_izo_porti_e3b_definitii() THEN v := v || 'stampila porti_e3b'::text; END IF;
  IF obj_description('public.fn_izo_porti_e4_definitii()'::regprocedure, 'pg_proc') IS DISTINCT FROM 'porti_e4=' || public.fn_izo_porti_e4_definitii() THEN v := v || 'stampila porti_e4'::text; END IF;
  IF obj_description('public.fn_izo_porti_e4b_definitii()'::regprocedure, 'pg_proc') IS DISTINCT FROM 'porti_e4b=' || public.fn_izo_porti_e4b_definitii() THEN v := v || 'stampila porti_e4b'::text; END IF;
  RETURN v;
END $f$;
-- stampilele de pornire (poarta verde)
DO $s$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $s$;
