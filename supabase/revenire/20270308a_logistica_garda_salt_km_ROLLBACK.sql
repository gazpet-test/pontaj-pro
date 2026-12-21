-- REVENIRE 20270308a_logistica_garda_salt_km. Versiunea 20270308100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi corpul vechi al fn_sync_alimentari_to_active_km_ore (md5 d73449cd5e3666a408531ae3e815cf03, EXACT din dump-ul clonei 177, cu comentariul vechi),
-- apoi scoate trigger-ul trg_alimentari_garda_citire, funcțiile fn_alimentari_garda_citire / fn_km_ore_citire_suspecta / fn_km_ore_garda_praguri,
-- CHECK-ul logistica_alimentari_citire_bord_ck și cele 4 coloane citire_bord_*.
-- Date (L14): REFUZĂ dacă vreo alimentare are deja un marcaj (citire_bord_* nenul): ștergerea coloanelor ar pierde în tăcere lista citirilor
--   de verificat și cine a confirmat ce. În acel caz coordonatoarea exportă lista și decide separat (cu „da”-ul owner-ului) ce face cu ea.
--   De reținut: km_actuali / ore_functionare_actuale NU se reurcă retroactiv din citirile care au stat „de verificat” cât migrarea a fost activă.
-- Ordinea lock-urilor (L06), aceeași ca la aplicare: logistica_alimentari ACCESS EXCLUSIVE → funcția de sincronizare → funcțiile noi.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_logistica_garda_salt_km_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270308a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270308a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '1000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.fn_sync_alimentari_to_active_km_ore()') IS NULL OR to_regprocedure('public.fn_alimentari_garda_citire()') IS NULL
     OR to_regprocedure('public.fn_km_ore_citire_suspecta(integer, integer, integer)') IS NULL OR to_regprocedure('public.fn_km_ore_garda_praguri()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND a.attname = 'citire_bord_stare' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270308a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;

LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE;
ALTER FUNCTION public.fn_sync_alimentari_to_active_km_ore() OWNER TO postgres;   -- proprietarul actual (verificat mai jos): ia lock-ul DOAR pe funcție
ALTER FUNCTION public.fn_alimentari_garda_citire() OWNER TO postgres;
ALTER FUNCTION public.fn_km_ore_citire_suspecta(integer, integer, integer) OWNER TO postgres;
ALTER FUNCTION public.fn_km_ore_garda_praguri() OWNER TO postgres;

DO $pre$
DECLARE v_n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND md5(replace(p.prosrc, chr(13), '')) = '2674c5640f2ecec3c5754766e06b2c75')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_alimentari_garda_citire()'::regprocedure AND md5(replace(p.prosrc, chr(13), '')) = '046d56797eed234881c76d77255cc525')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_citire_suspecta(integer, integer, integer)'::regprocedure AND md5(replace(p.prosrc, chr(13), '')) = '67c1cc4e46845418b3c07e45401646d3')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_garda_praguri()'::regprocedure AND md5(replace(p.prosrc, chr(13), '')) = 'dafeb12b2805155b180045860efc6e03') THEN
    RAISE EXCEPTION '20270308a revenire: functiile nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  -- trigger-ul gărzii: exact cel pus de migrare, singurul care folosește funcția
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ') FROM pg_trigger t WHERE t.tgfoid = 'public.fn_alimentari_garda_citire()'::regprocedure)
       IS DISTINCT FROM 'CREATE TRIGGER trg_alimentari_garda_citire BEFORE INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION fn_alimentari_garda_citire()' THEN
    RAISE EXCEPTION '20270308a revenire: trigger-ul garzii nu e cel pus de migrare; nimic schimbat';
  END IF;
  -- nimic altceva (view, funcție SQL, index, constrângere) nu depinde de coloanele noi sau de funcțiile noi
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.logistica_alimentari'::regclass AND a.attname LIKE 'citire_bord_%'
                AND NOT (d.classid = 'pg_constraint'::regclass
                         AND d.objid = (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_citire_bord_ck')))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
                  AND d.refobjid IN ('public.fn_alimentari_garda_citire()'::regprocedure, 'public.fn_km_ore_citire_suspecta(integer, integer, integer)'::regprocedure,
                                     'public.fn_km_ore_garda_praguri()'::regprocedure)
                  AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid = (SELECT t.oid FROM pg_trigger t WHERE t.tgname = 'trg_alimentari_garda_citire'
                                                                              AND t.tgrelid = 'public.logistica_alimentari'::regclass))) THEN
    RAISE EXCEPTION '20270308a revenire: alte obiecte depind de coloanele / functiile noi; nimic schimbat';
  END IF;
  -- L14: marcajele nu se pierd în tăcere (sub lock-ul ACCESS EXCLUSIVE: nimic nou nu se poate scrie până la COMMIT)
  SELECT count(*) INTO v_n FROM public.logistica_alimentari
   WHERE citire_bord_stare IS NOT NULL OR citire_bord_motiv IS NOT NULL OR citire_bord_confirmata_de IS NOT NULL OR citire_bord_confirmata_la IS NOT NULL;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270308a revenire: MARCAJE_EXISTENTE: % alimentari au citire_bord_* completat; exporta lista si decide separat; nimic schimbat', v_n;
  END IF;
END $pre$;

-- corpul vechi, EXACT din dump-ul clonei 177 (md5 d73449cd5e3666a408531ae3e815cf03)
CREATE OR REPLACE FUNCTION public.fn_sync_alimentari_to_active_km_ore() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- KM la alimentare (vehicule rutiere)
  IF NEW.km_la_alimentare IS NOT NULL AND NEW.km_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET km_actuali = NEW.km_la_alimentare
    WHERE id = NEW.active_id
      AND (km_actuali IS NULL OR km_actuali < NEW.km_la_alimentare);
  END IF;

  -- Ore la alimentare (utilaje)
  IF NEW.ore_la_alimentare IS NOT NULL AND NEW.ore_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET ore_functionare_actuale = NEW.ore_la_alimentare
    WHERE id = NEW.active_id
      AND (ore_functionare_actuale IS NULL OR ore_functionare_actuale < NEW.ore_la_alimentare);
  END IF;

  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() IS 'Sincronizează KM/Ore din logistica_alimentari → logistica_active. Anti-rollback (doar valori mai mari). Razvan 22.05.2026.';

DROP TRIGGER trg_alimentari_garda_citire ON public.logistica_alimentari;
DROP FUNCTION public.fn_alimentari_garda_citire();
ALTER TABLE public.logistica_alimentari DROP CONSTRAINT logistica_alimentari_citire_bord_ck;
ALTER TABLE public.logistica_alimentari DROP COLUMN citire_bord_confirmata_la;
ALTER TABLE public.logistica_alimentari DROP COLUMN citire_bord_confirmata_de;
ALTER TABLE public.logistica_alimentari DROP COLUMN citire_bord_motiv;
ALTER TABLE public.logistica_alimentari DROP COLUMN citire_bord_stare;
DROP FUNCTION public.fn_km_ore_citire_suspecta(integer, integer, integer);
DROP FUNCTION public.fn_km_ore_garda_praguri();

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = 'd73449cd5e3666a408531ae3e815cf03')
     OR to_regprocedure('public.fn_alimentari_garda_citire()') IS NOT NULL
     OR to_regprocedure('public.fn_km_ore_citire_suspecta(integer, integer, integer)') IS NOT NULL
     OR to_regprocedure('public.fn_km_ore_garda_praguri()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_garda_citire')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND NOT a.attisdropped AND a.attname LIKE 'citire_bord_%')
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_citire_bord_ck') THEN
    RAISE EXCEPTION '20270308a revenire: starea dupa revenire nu e cea veche';
  END IF;
END $post$;
