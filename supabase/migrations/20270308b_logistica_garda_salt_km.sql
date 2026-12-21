-- Version 20270308110000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270308b — Logistică: garda la saltul de km / ore la alimentare (TKT-2026-0413).
--   Cazul: o alimentare scrisă de mână (18.12.2026) a avut 335.298 km în loc de ~226.000; trigger-ul trg_alimentari_sync_active_km_ore a urcat
--   imediat logistica_active.km_actuali la 335.298 (urcă orice valoare mai mare, pe orice cale: ecranul din birou, importuri, QR, RPC-ul de
--   rezervor). Varianta aleasă de owner: avertizare + confirmare, nu blocare. Specificația: docs/logistica/GARDA_SALT_KM.md.
-- Ce face (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * logistica_alimentari: 4 coloane noi, toate NULL pe rândurile existente (nimic nu se completează retroactiv):
--       citire_bord_stare            NULL = citire obișnuită | 'de_verificat' = citire suspectă, neconfirmată | 'confirmata' = suspectă, confirmată
--                                    explicit de un utilizator logat;
--       citire_bord_motiv            de ce e suspectă (km / ore față de valoarea de pe utilaj);
--       citire_bord_confirmata_de    auth.uid() al celui care a confirmat (pus de BD, niciodată din cerere, L08);
--       citire_bord_confirmata_la    momentul confirmării (pus de BD).
--     CHECK-ul logistica_alimentari_citire_bord_ck ține forma: starea din listă; motivul există exact când există o stare; confirmarea (cine + când)
--     există exact la 'confirmata'.
--   * fn_km_ore_garda_praguri(): pragurile (o singură definiție în BD, L19): km 3.000, ore 300 față de valoarea de pe utilaj; aceleași valori ca
--     GARDA_ACTIV din src/lib/citiriBord.js (paritate testată în scripts/pglite/test_logistica_garda_salt_km_local.mjs).
--   * fn_km_ore_citire_suspecta(nou, actual, salt): predicatul (L19, paritate testată cu citireSuspectaFataDeActiv din JS): citirea e suspectă
--     dacă utilajul are deja o valoare > 0 și citirea e MAI MICĂ decât ea sau o depășește cu MAI MULT decât pragul.
--   * trg_alimentari_garda_citire (BEFORE INSERT OR UPDATE, SECURITY DEFINER doar pentru citirea valorii de pe utilaj, fără RLS): pune starea pe
--     orice cale. Suspectă + cererea 'confirmata' + utilizator logat → 'confirmata' (cine / când din auth.uid() / now()); suspectă altfel
--     (QR, funcții edge, importuri automate cu service_role, ecran fără confirmare) → 'de_verificat'; nesuspectă → NULL. La UPDATE fără schimbarea
--     citirii (utilaj, km, ore) starea și proveniența rămân cele vechi (nu se pot scrie direct), cu o excepție: confirmarea unei citiri
--     'de_verificat' de către un utilizator logat (verificarea de la birou), rejudecată față de valoarea de ACUM a utilajului.
--   * fn_sync_alimentari_to_active_km_ore (trigger-ul existent AFTER INSERT OR UPDATE): o citire 'de_verificat' NU mai urcă km_actuali /
--     ore_functionare_actuale; în plus, sub lock-ul rândului utilajului (UPDATE), un salt peste prag urcă valoarea doar dacă e 'confirmata' (plasa
--     pentru o citire judecată pe o valoare veche, într-o fereastră de concurență). Restul neschimbat (urcă doar valori mai mari, > 0).
-- Ce NU face: nu corectează niciun rând (alimentarea din 18.12 și km_actuali al utilajului le corectează separat coordonatoarea, cu „da”-ul
--   owner-ului); nu atinge trigger-ul de anomalii (trg_alimentari_auto_flag, anomalie_confirmata / anomalie_motiv), politicile, drepturile
--   tabelului, funcțiile edge sau v_active_km_ore / 20270306a (citirile de bord marcate rămân citiri; regula „cel mai greu șir” le judecă oricum).
-- Ordinea lock-urilor (L06): la aplicare: logistica_alimentari ACCESS EXCLUSIVE (coloane, CHECK, trigger) → funcția de sincronizare (ALTER …
--   OWNER, proprietarul actual) → logistica_active ACCESS SHARE (forma coloanelor citite). La rulare: trigger-ul BEFORE doar CITEȘTE utilajul
--   (fără lock; un lock aici ar inversa ordinea existentă rezervor → utilaj a trigger-elor AFTER), apoi AFTER: stocul rezervorului → utilajul
--   (UPDATE, ca înainte).
-- Fișa de securitate: nu citește conținut extern, nu trimite mesaje, nu atinge bani / drepturi; trigger-ul nou scrie doar coloanele noi ale
--   rândului salvat; funcția de sincronizare scrie mai rar decât înainte. Funcțiile noi nu sunt expuse lui anon / authenticated.
-- Preflight (sub lock): fn_sync_alimentari_to_active_km_ore = corpul din dump-ul clonei 177 (md5 d73449cd5e3666a408531ae3e815cf03), DEFINER, proprietar postgres;
--   trigger-ul ei exact; coloanele citite au forma din dump; obiectele noi lipsesc.
-- Revenire: supabase/revenire/20270308b_logistica_garda_salt_km_ROLLBACK.sql (corpul vechi al funcției, verbatim; scoate trigger-ul, funcțiile,
--   CHECK-ul și coloanele; refuză dacă există deja citiri marcate — L14, nu pierde marcaje în tăcere).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308b_logistica_garda_salt_km:' || txid_current() THEN
    RAISE EXCEPTION '20270308b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270308b: necesita READ COMMITTED';
  END IF;
  -- ACCESS EXCLUSIVE pe alimentări: nu stă la coadă mult în spatele tranzacțiilor lungi (ar ține pe loc ecranele și QR-ul)
  PERFORM set_config('lock_timeout', '1000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $garda$;

DO $stare$ BEGIN
  IF to_regclass('public.logistica_alimentari') IS NULL OR to_regclass('public.logistica_active') IS NULL
     OR to_regprocedure('public.fn_sync_alimentari_to_active_km_ore()') IS NULL THEN
    RAISE EXCEPTION '20270308b: lipsesc obiectele de baza';
  END IF;
  IF to_regprocedure('public.fn_km_ore_garda_praguri()') IS NOT NULL OR to_regprocedure('public.fn_km_ore_citire_suspecta(integer, integer, integer)') IS NOT NULL
     OR to_regprocedure('public.fn_alimentari_garda_citire()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_km_ore_garda_praguri', 'fn_km_ore_citire_suspecta', 'fn_alimentari_garda_citire'))
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND NOT a.attisdropped
                  AND a.attname IN ('citire_bord_stare', 'citire_bord_motiv', 'citire_bord_confirmata_de', 'citire_bord_confirmata_la'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_citire_bord_ck')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_garda_citire') THEN
    RAISE EXCEPTION '20270308b: obiectele exista deja (aplicata?)';
  END IF;
END $stare$;

-- lock-urile ÎNAINTEA verificării stării (L14): tabelul alimentărilor (coloane, CHECK, trigger), funcția înlocuită (ALTER … OWNER TO proprietarul
-- actual nu schimbă nimic, ia lock-ul DOAR pe funcție), forma coloanelor utilajului
LOCK TABLE public.logistica_alimentari IN ACCESS EXCLUSIVE MODE;
ALTER FUNCTION public.fn_sync_alimentari_to_active_km_ore() OWNER TO postgres;
LOCK TABLE public.logistica_active IN ACCESS SHARE MODE;

DO $pre$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'trigger'::regtype
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = 'd73449cd5e3666a408531ae3e815cf03') THEN
    RAISE EXCEPTION '20270308b: fn_sync_alimentari_to_active_km_ore nu e cea revizuita — nimic schimbat';
  END IF;
  -- funcția e folosită EXACT de trigger-ul ei, cu definiția din dump (alt trigger pe ea = alt comportament de verificat)
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ' ORDER BY t.tgname) FROM pg_trigger t
        WHERE t.tgfoid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure)
     IS DISTINCT FROM 'CREATE TRIGGER trg_alimentari_sync_active_km_ore AFTER INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION fn_sync_alimentari_to_active_km_ore()'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND t.tgname = 'trg_alimentari_sync_active_km_ore'
                      AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION '20270308b: trigger-ul de sincronizare km / ore nu e cel revizuit — nimic schimbat';
  END IF;
  -- coloanele citite / scrise: forma din dump-ul clonei 177
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ':nn' ELSE '' END, ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'active_id', 'km_la_alimentare', 'ore_la_alimentare'))
       IS DISTINCT FROM 'active_id:integer:nn,id:integer:nn,km_la_alimentare:integer,ore_la_alimentare:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ':nn' ELSE '' END, ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.logistica_active'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'km_actuali', 'ore_functionare_actuale'))
       IS DISTINCT FROM 'id:integer:nn,km_actuali:integer,ore_functionare_actuale:integer' THEN
    RAISE EXCEPTION '20270308b: coloanele citite nu au forma revizuita — nimic schimbat';
  END IF;
END $pre$;

-- ─── 1. Coloanele noi (rândurile existente: toate NULL) ────────────────────────────────────────────────────────────────
ALTER TABLE public.logistica_alimentari ADD COLUMN citire_bord_stare text;
ALTER TABLE public.logistica_alimentari ADD COLUMN citire_bord_motiv text;
ALTER TABLE public.logistica_alimentari ADD COLUMN citire_bord_confirmata_de uuid;
ALTER TABLE public.logistica_alimentari ADD COLUMN citire_bord_confirmata_la timestamp with time zone;
ALTER TABLE public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_citire_bord_ck CHECK (
  (citire_bord_stare IS NULL OR citire_bord_stare = ANY (ARRAY['de_verificat'::text, 'confirmata'::text]))
  AND ((citire_bord_stare IS NULL) = (citire_bord_motiv IS NULL))
  AND (citire_bord_motiv IS NULL OR citire_bord_motiv ~ '[^[:space:]]')
  AND ((citire_bord_stare IS NOT DISTINCT FROM 'confirmata') = (citire_bord_confirmata_de IS NOT NULL))
  AND ((citire_bord_confirmata_de IS NULL) = (citire_bord_confirmata_la IS NULL)));
COMMENT ON COLUMN public.logistica_alimentari.citire_bord_stare IS '20270308b (TKT-2026-0413): NULL = citire obișnuită; de_verificat = km / ore sub valoarea de pe utilaj sau peste ea cu mai mult decât pragul (fn_km_ore_garda_praguri), neconfirmată: NU urcă km_actuali / ore_functionare_actuale; confirmata = aceeași situație, confirmată explicit de un utilizator logat. Pusă de trigger-ul trg_alimentari_garda_citire.';
COMMENT ON COLUMN public.logistica_alimentari.citire_bord_motiv IS '20270308b: de ce e suspectă citirea (km / ore față de valoarea de pe utilaj la momentul judecății). Pus de trigger.';
COMMENT ON COLUMN public.logistica_alimentari.citire_bord_confirmata_de IS '20270308b: auth.uid() al celui care a confirmat citirea suspectă. Pus de trigger, nu din cerere.';
COMMENT ON COLUMN public.logistica_alimentari.citire_bord_confirmata_la IS '20270308b: momentul confirmării citirii suspecte. Pus de trigger.';

-- ─── 2. Pragurile și predicatul: o singură definiție în BD (L19), aceleași ca GARDA_ACTIV / citireSuspectaFataDeActiv din src/lib/citiriBord.js
CREATE FUNCTION public.fn_km_ore_garda_praguri() RETURNS TABLE (tip text, salt integer)
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  VALUES ('km'::text, 3000), ('ore'::text, 300)
$fn$;
REVOKE ALL ON FUNCTION public.fn_km_ore_garda_praguri() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_km_ore_garda_praguri() IS '20270308b: pragurile gărzii la alimentare față de valoarea de pe utilaj (km 3.000, ore 300); = GARDA_ACTIV din src/lib/citiriBord.js.';

CREATE FUNCTION public.fn_km_ore_citire_suspecta(p_nou integer, p_actual integer, p_salt integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p_nou IS NOT NULL AND p_nou > 0 AND p_actual IS NOT NULL AND p_actual > 0 AND p_salt IS NOT NULL
     AND (p_nou < p_actual OR p_nou - p_actual > p_salt)
$fn$;
REVOKE ALL ON FUNCTION public.fn_km_ore_citire_suspecta(integer, integer, integer) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_km_ore_citire_suspecta(integer, integer, integer) IS '20270308b: citirea (km / ore la alimentare) e suspectă față de valoarea de pe utilaj: sub ea sau peste ea cu mai mult decât pragul; fără valoare pe utilaj (NULL / 0) nu se judecă. = citireSuspectaFataDeActiv din src/lib/citiriBord.js.';

-- ─── 3. Marcajul, pe orice cale (L07): trigger BEFORE pe alimentări ───────────────────────────────────────────────────
-- SECURITY DEFINER doar ca citirea valorii de pe utilaj să nu depindă de politicile celui care salvează (un rând invizibil ar lăsa citirea
-- nejudecată); scrie DOAR coloanele noi ale rândului salvat. Identitatea confirmării = auth.uid() (NULL = nu e confirmare, L08).
-- Fără lock pe utilaj (vezi ordinea din antet); plasa de concurență e în funcția de sincronizare.
CREATE FUNCTION public.fn_alimentari_garda_citire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_cerere text := NEW.citire_bord_stare;
  v_uid uuid := auth.uid();
  v_km integer;
  v_ore integer;
  v_salt_km integer;
  v_salt_ore integer;
  v_motive text[] := ARRAY[]::text[];
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.active_id IS NOT DISTINCT FROM OLD.active_id
     AND NEW.km_la_alimentare IS NOT DISTINCT FROM OLD.km_la_alimentare
     AND NEW.ore_la_alimentare IS NOT DISTINCT FROM OLD.ore_la_alimentare
     AND NOT (OLD.citire_bord_stare IS NOT DISTINCT FROM 'de_verificat' AND v_cerere IS NOT DISTINCT FROM 'confirmata' AND v_uid IS NOT NULL) THEN
    NEW.citire_bord_stare := OLD.citire_bord_stare;
    NEW.citire_bord_motiv := OLD.citire_bord_motiv;
    NEW.citire_bord_confirmata_de := OLD.citire_bord_confirmata_de;
    NEW.citire_bord_confirmata_la := OLD.citire_bord_confirmata_la;
    RETURN NEW;
  END IF;

  SELECT a.km_actuali, a.ore_functionare_actuale INTO v_km, v_ore FROM public.logistica_active a WHERE a.id = NEW.active_id;
  SELECT max(p.salt) FILTER (WHERE p.tip = 'km'), max(p.salt) FILTER (WHERE p.tip = 'ore') INTO v_salt_km, v_salt_ore
    FROM public.fn_km_ore_garda_praguri() p;

  IF public.fn_km_ore_citire_suspecta(NEW.km_la_alimentare, v_km, v_salt_km) THEN
    v_motive := v_motive || CASE WHEN NEW.km_la_alimentare < v_km
      THEN format('km %s sub %s de pe utilaj', NEW.km_la_alimentare, v_km)
      ELSE format('km %s peste %s de pe utilaj (+%s, prag %s)', NEW.km_la_alimentare, v_km, NEW.km_la_alimentare - v_km, v_salt_km) END;
  END IF;
  IF public.fn_km_ore_citire_suspecta(NEW.ore_la_alimentare, v_ore, v_salt_ore) THEN
    v_motive := v_motive || CASE WHEN NEW.ore_la_alimentare < v_ore
      THEN format('ore %s sub %s de pe utilaj', NEW.ore_la_alimentare, v_ore)
      ELSE format('ore %s peste %s de pe utilaj (+%s, prag %s)', NEW.ore_la_alimentare, v_ore, NEW.ore_la_alimentare - v_ore, v_salt_ore) END;
  END IF;

  IF cardinality(v_motive) = 0 THEN
    NEW.citire_bord_stare := NULL;
    NEW.citire_bord_motiv := NULL;
    NEW.citire_bord_confirmata_de := NULL;
    NEW.citire_bord_confirmata_la := NULL;
  ELSIF v_cerere IS NOT DISTINCT FROM 'confirmata' AND v_uid IS NOT NULL THEN
    NEW.citire_bord_stare := 'confirmata';
    NEW.citire_bord_motiv := array_to_string(v_motive, '; ');
    NEW.citire_bord_confirmata_de := v_uid;
    NEW.citire_bord_confirmata_la := now();
  ELSE
    NEW.citire_bord_stare := 'de_verificat';
    NEW.citire_bord_motiv := array_to_string(v_motive, '; ');
    NEW.citire_bord_confirmata_de := NULL;
    NEW.citire_bord_confirmata_la := NULL;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_alimentari_garda_citire() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_alimentari_garda_citire() IS '20270308b (TKT-2026-0413): marchează citirea de bord a alimentării (de_verificat / confirmata / NULL) față de valoarea de pe utilaj; confirmarea doar de un utilizator logat (auth.uid()).';
CREATE TRIGGER trg_alimentari_garda_citire BEFORE INSERT OR UPDATE ON public.logistica_alimentari
  FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_garda_citire();

-- ─── 4. Sincronizarea cu utilajul: o citire de verificat nu urcă km / orele ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_sync_alimentari_to_active_km_ore() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_salt_km integer;
  v_salt_ore integer;
BEGIN
  -- 20270308b (TKT-2026-0413): citirea marcată de_verificat (sub valoarea de pe utilaj sau peste ea cu mai mult decât pragul, neconfirmată)
  -- NU urcă km / orele utilajului. Plasa: sub lock-ul rândului utilajului (UPDATE) saltul peste prag se reverifică; urcă doar confirmat.
  IF NEW.citire_bord_stare IS NOT DISTINCT FROM 'de_verificat' THEN
    RETURN NEW;
  END IF;
  SELECT max(p.salt) FILTER (WHERE p.tip = 'km'), max(p.salt) FILTER (WHERE p.tip = 'ore') INTO v_salt_km, v_salt_ore
    FROM public.fn_km_ore_garda_praguri() p;

  -- KM la alimentare (vehicule rutiere)
  IF NEW.km_la_alimentare IS NOT NULL AND NEW.km_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET km_actuali = NEW.km_la_alimentare
    WHERE id = NEW.active_id
      AND (km_actuali IS NULL OR km_actuali < NEW.km_la_alimentare)
      AND (NEW.citire_bord_stare IS NOT DISTINCT FROM 'confirmata'
           OR NOT public.fn_km_ore_citire_suspecta(NEW.km_la_alimentare, km_actuali, v_salt_km));
  END IF;

  -- Ore la alimentare (utilaje)
  IF NEW.ore_la_alimentare IS NOT NULL AND NEW.ore_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET ore_functionare_actuale = NEW.ore_la_alimentare
    WHERE id = NEW.active_id
      AND (ore_functionare_actuale IS NULL OR ore_functionare_actuale < NEW.ore_la_alimentare)
      AND (NEW.citire_bord_stare IS NOT DISTINCT FROM 'confirmata'
           OR NOT public.fn_km_ore_citire_suspecta(NEW.ore_la_alimentare, ore_functionare_actuale, v_salt_ore));
  END IF;

  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() IS 'Sincronizează KM/Ore din logistica_alimentari → logistica_active. Anti-rollback (doar valori mai mari). 20270308b: citirea de_verificat nu urcă nimic; saltul peste prag urcă doar confirmat.';

-- ─── 5. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = 'b71529915ae5dfe6f07709dc48e40966')
     OR has_function_privilege('authenticated', 'public.fn_sync_alimentari_to_active_km_ore()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_sync_alimentari_to_active_km_ore()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270308b: fn_sync_alimentari_to_active_km_ore nu e cea noua / drepturile s-au schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_alimentari_garda_citire()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '046d56797eed234881c76d77255cc525')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_citire_suspecta(integer, integer, integer)'::regprocedure AND NOT p.prosecdef
                   AND p.provolatile = 'i' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '67c1cc4e46845418b3c07e45401646d3')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_garda_praguri()'::regprocedure AND NOT p.prosecdef
                   AND p.provolatile = 'i' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = 'dafeb12b2805155b180045860efc6e03')
     OR (SELECT string_agg(x.tip || '=' || x.salt, ',' ORDER BY x.tip) FROM public.fn_km_ore_garda_praguri() x) IS DISTINCT FROM 'km=3000,ore=300' THEN
    RAISE EXCEPTION '20270308b: functiile noi nu sunt cele asteptate';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r(rol),
               unnest(ARRAY['public.fn_alimentari_garda_citire()', 'public.fn_km_ore_citire_suspecta(integer, integer, integer)', 'public.fn_km_ore_garda_praguri()']) f(fn)
              WHERE has_function_privilege(r.rol, f.fn, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270308b: functiile noi sunt expuse clientilor';
  END IF;
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ') FROM pg_trigger t WHERE t.tgfoid = 'public.fn_alimentari_garda_citire()'::regprocedure)
       IS DISTINCT FROM 'CREATE TRIGGER trg_alimentari_garda_citire BEFORE INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION fn_alimentari_garda_citire()'
     OR (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ') FROM pg_trigger t WHERE t.tgfoid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure)
       IS DISTINCT FROM 'CREATE TRIGGER trg_alimentari_sync_active_km_ore AFTER INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION fn_sync_alimentari_to_active_km_ore()' THEN
    RAISE EXCEPTION '20270308b: trigger-ele nu sunt cele asteptate';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ':nn' ELSE '' END
                        || CASE WHEN a.atthasdef THEN ':def' ELSE '' END, ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND NOT a.attisdropped AND a.attname LIKE 'citire_bord_%')
       IS DISTINCT FROM 'citire_bord_confirmata_de:uuid,citire_bord_confirmata_la:timestamp with time zone,citire_bord_motiv:text,citire_bord_stare:text'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_alimentari'::regclass AND k.conname = 'logistica_alimentari_citire_bord_ck'
                      AND k.contype = 'c' AND k.convalidated)
     OR EXISTS (SELECT 1 FROM public.logistica_alimentari WHERE citire_bord_stare IS NOT NULL OR citire_bord_motiv IS NOT NULL
                  OR citire_bord_confirmata_de IS NOT NULL OR citire_bord_confirmata_la IS NOT NULL) THEN
    RAISE EXCEPTION '20270308b: coloanele noi nu au forma asteptata sau au date';
  END IF;
END $post$;
