-- Version 20270302100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270302a — Logistică: integrarea Atlas Copco FleetLink (API AEMP 2.0 / ISO 15143-3), FAZA 1 = orele de funcționare (aprobarea owner-ului 18.12.2026).
--   FleetLink se CITEȘTE (funcția edge fleetlink-sync); aici se scrie doar în ERP. Orele intră prin ACELAȘI mecanism ca orele EvoGPS:
--   logistica_telemetrie_zilnica (un rând pe activ + zi + sursă, sursa nouă 'fleetlink', ore_motor_secunde) → trigger-ul existent
--   fn_update_km_actuali_din_telemetrie (ore_actuale_evogps, doar în sus) și v_active_km_ore.ore_live (maximul surselor) → alertele de revizie la ore.
--   Specificația: docs/logistica/FLEETLINK.md.
-- Ce face (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * CHECK-ul pe logistica_telemetrie_zilnica.sursa primește 'fleetlink' (același nume de constrângere);
--   * trigger nou BEFORE INSERT / UPDATE pe telemetrie (fn_telemetrie_fleetlink_garda, SECURITY INVOKER): rândurile 'fleetlink' le scrie DOAR
--     RPC-ul de mai jos (current_user = postgres, proprietarul RPC-ului DEFINER); din aplicație (authenticated / service_role) = 42501 (L07, L08);
--   * public.logistica_fleetlink_rulari (jurnalul rulărilor) și public.logistica_fleetlink_citiri (fiecare citire: serie + moment FleetLink +
--     ore, legată sau nu de un activ, validă / suspectă / nelegată / ambiguă). RLS: citire pentru conturile logate; NICIO scriere directă;
--   * public.fn_fleetlink_serie_canonica(text) (forma canonică a seriei: fără spații, majuscule, ASCII; aceeași regulă ca
--     supabase/functions/_shared/fleetlink.mjs serieCanonica — paritate testată), public.fn_fleetlink_drept(uuid) (owner sau admin
--     pe logistica / logistica.active), public.fn_fleetlink_poate_porni() (pentru ecran, cu auth.uid()),
--     public.fn_fleetlink_rulare_porneste(text, uuid) și public.fn_fleetlink_rulare_inchide(bigint, jsonb): DEFINER, EXECUTE DOAR service_role
--     (funcția edge); clientul nu poate trimite citiri inventate;
--   * v_logistica_alerte_globale: CTE-ul „telemetrie_veche” („Ultima telemetrie EvoGPS: acum N zile”) numără DOAR rândurile 'evogps'
--     (altfel citirile FleetLink zilnice ar ascunde alerta de import EvoGPS întârziat). Restul view-ului e neschimbat (înlocuire exactă a unui
--     singur fragment, după md5 al definiției întregi).
-- Ordinea lock-urilor în migrare (L06): v_logistica_alerte_globale (ACCESS EXCLUSIVE doar pe view, prin ALTER VIEW … OWNER) → telemetria
--   (ACCESS EXCLUSIVE, pentru CHECK + trigger) → logistica_active (SHARE ROW EXCLUSIVE, de la FK-ul citirilor). Aplicația ia telemetria înaintea
--   activului (upsert EvoGPS → trigger-ul de ore), deci aceeași ordine.
-- Ordinea lock-urilor în RPC-uri: advisory global „logistica_fleetlink” → rândul rulării FOR UPDATE → activele candidate, TOATE odată, în ordinea
--   id-ului, FOR NO KEY UPDATE → pe fiecare citire: rândul de telemetrie 'fleetlink' (INSERT … ON CONFLICT; nicio altă cale nu-l ia) → activul
--   (trigger-ul existent, deja blocat). Importul EvoGPS își sortează rândurile după activ (crescător), deci ia activele în aceeași ordine.
-- Refuzurile sunt RAISE cu SQLSTATE PT400 / PT404 / 42501 (PostgREST: 400 / 404 / 403); erorile de business ale rulării (rezultat invalid,
--   scriere eșuată) se scriu pe rândul rulării și se întorc, nu se aruncă.
-- Fișa de securitate a–e: docs/logistica/FLEETLINK.md (secțiunea „Fișa de securitate”).
-- Preflight (sub lock): CHECK-ul sursei, UNIQUE (asset_id, data, sursa), FK-ul spre logistica_active, exact cele 2 trigger-e existente,
--   corpul fn_update_km_actuali_din_telemetrie (md5 4dd19f90f3117ab5898dd0f9acaa74b5), definiția v_logistica_alerte_globale
--   (md5 f4abd58fbf7db4c9da09eb17300e5a78 pe PG17, din dump-ul clonei 177 — se reverifică în proba pe clonă), obiectele noi lipsesc.
--   Definiția nouă a view-ului: md5 23e99915a1f99c1356e70260d041d10a (PG 17.5 local; constanta din revenire și din proba pe clonă).
-- Revenire: supabase/revenire/20270302a_logistica_fleetlink_ROLLBACK.sql (refuză dacă există vreo rulare sau vreun rând de telemetrie 'fleetlink').
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_fleetlink:' || txid_current() THEN
    RAISE EXCEPTION '20270302a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270302a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302a: necesita READ COMMITTED';
  END IF;
  -- lock-urile de mai jos nu stau la coadă în spatele unor tranzacții lungi (o coadă în spatele lor ar bloca importurile / alimentările)
  PERFORM set_config('lock_timeout', '2000ms', true);
  -- deparsarea view-ului (pg_get_viewdef) depinde de search_path: fix, ca textul comparat să fie cel calculat
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $garda$;

DO $stare$
BEGIN
  IF to_regclass('public.logistica_fleetlink_rulari') IS NOT NULL OR to_regclass('public.logistica_fleetlink_citiri') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_fleetlink%' OR p.proname = 'fn_telemetrie_fleetlink_garda')) THEN
    RAISE EXCEPTION '20270302a: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.logistica_telemetrie_zilnica') IS NULL OR to_regclass('public.logistica_active') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.user_module_access') IS NULL OR to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.v_logistica_alerte_globale') IS NULL
     OR to_regclass('public.v_active_km_ore') IS NULL OR to_regprocedure('public.fn_update_km_actuali_din_telemetrie()') IS NULL THEN
    RAISE EXCEPTION '20270302a: lipsesc obiectele de baza';
  END IF;
  -- coloanele citite / scrise: forma așteptată (dump-ul clonei 177)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT a.attisdropped
         AND a.attname IN ('asset_id', 'data', 'ore_motor_secunde', 'sursa', 'raw_data'))
       IS DISTINCT FROM 'asset_id:integer:true,data:date:true,ore_motor_secunde:integer:false,raw_data:jsonb:false,sursa:text:true'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.logistica_active'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'serie_sasiu', 'vandut', 'ore_actuale_evogps', 'cod_intern', 'marca', 'model'))
       IS DISTINCT FROM 'cod_intern:text,id:integer,marca:text,model:text,ore_actuale_evogps:integer,serie_sasiu:text,vandut:boolean'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_active'::regclass AND k.contype = 'p' AND pg_get_constraintdef(k.oid) = 'PRIMARY KEY (id)')
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.user_module_access'::regclass AND NOT a.attisdropped AND a.attname IN ('profile_id', 'module', 'access_level'))
       IS DISTINCT FROM 'access_level:text,module:text,profile_id:uuid'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'is_owner'))
       IS DISTINCT FROM 'id:uuid,is_owner:boolean' THEN
    RAISE EXCEPTION '20270302a: coloanele logistica_telemetrie_zilnica / logistica_active / profiles / user_module_access nu au forma asteptata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres')
     OR pg_get_userbyid((SELECT c.relowner FROM pg_class c WHERE c.oid = 'public.logistica_telemetrie_zilnica'::regclass)) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270302a: v_logistica_alerte_globale / logistica_telemetrie_zilnica nu sunt ale lui postgres';
  END IF;
END $stare$;

-- lock pe view ÎNAINTEA verificării definiției (L14): ALTER … OWNER TO proprietarul actual (verificat: postgres) nu schimbă nimic, dar ia
-- ACCESS EXCLUSIVE DOAR pe view (LOCK TABLE pe un view ar bloca recursiv și tabelele lui). Apoi telemetria (CHECK + trigger).
ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;
LOCK TABLE public.logistica_telemetrie_zilnica IN ACCESS EXCLUSIVE MODE;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'f4abd58fbf7db4c9da09eb17300e5a78' THEN
    RAISE EXCEPTION '20270302a: definitia v_logistica_alerte_globale nu e cea revizuita (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                   AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270302a: v_logistica_alerte_globale nu are exact optiunea security_invoker = on — nimic schimbat';
  END IF;
  IF (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint k
        WHERE k.conrelid = 'public.logistica_telemetrie_zilnica'::regclass AND k.contype IN ('c', 'u', 'f'))
     IS DISTINCT FROM 'logistica_telemetrie_zilnica_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES logistica_active(id) ON DELETE CASCADE'
       || ' | logistica_telemetrie_zilnica_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id)'
       || ' | logistica_telemetrie_zilnica_sursa_check CHECK ((sursa = ANY (ARRAY[''evogps''::text, ''manual''::text, ''rompetrol''::text, ''altele''::text])))'
       || ' | uq_telemetrie_asset_data_sursa UNIQUE (asset_id, data, sursa)' THEN
    RAISE EXCEPTION '20270302a: constrangerile logistica_telemetrie_zilnica nu sunt cele revizuite — nimic schimbat';
  END IF;
  -- exact cele două trigger-e existente (lock-uri ascunse / căi de scriere nerevizuite = refuz)
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ' ORDER BY t.tgname) FROM pg_trigger t
        WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'CREATE TRIGGER trg_telemetrie_update_km_actuali AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
       || ' | CREATE TRIGGER trg_update_km_actuali_din_telemetrie AFTER INSERT OR UPDATE OF km_sfarsit_zi, ore_motor_secunde ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal AND t.tgenabled <> 'O') THEN
    RAISE EXCEPTION '20270302a: trigger-ele de pe logistica_telemetrie_zilnica nu sunt cele revizuite — nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND md5(replace(p.prosrc, chr(13), '')) = '4dd19f90f3117ab5898dd0f9acaa74b5') THEN
    RAISE EXCEPTION '20270302a: fn_update_km_actuali_din_telemetrie nu e cea revizuita — nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_telemetrie_zilnica t WHERE t.sursa = 'fleetlink') THEN
    RAISE EXCEPTION '20270302a: exista deja randuri de telemetrie fleetlink — nimic schimbat';
  END IF;
END $pre$;

-- ─── 1. Telemetria: sursa 'fleetlink' + garda de proveniență ─────────────────────────────────────────────────────────────
ALTER TABLE public.logistica_telemetrie_zilnica DROP CONSTRAINT logistica_telemetrie_zilnica_sursa_check;
ALTER TABLE public.logistica_telemetrie_zilnica ADD CONSTRAINT logistica_telemetrie_zilnica_sursa_check
  CHECK (sursa = ANY (ARRAY['evogps'::text, 'manual'::text, 'rompetrol'::text, 'altele'::text, 'fleetlink'::text]));

-- SECURITY INVOKER (fără DEFINER): current_user = rolul care scrie. În RPC-ul DEFINER de mai jos = postgres (proprietarul lui); din PostgREST =
-- authenticated / service_role → refuz. Ștergerea (politica existentă: doar owner) rămâne posibilă.
CREATE FUNCTION public.fn_telemetrie_fleetlink_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (NEW.sursa = 'fleetlink' OR (TG_OP = 'UPDATE' AND OLD.sursa = 'fleetlink')) AND current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'TELEMETRIE_FLEETLINK_DOAR_PRIN_SINCRONIZARE' USING ERRCODE = '42501',
      HINT = 'Orele FleetLink se scriu doar de sincronizarea automată, nu din aplicație.';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_telemetrie_fleetlink_garda() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_telemetrie_fleetlink_garda BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica
  FOR EACH ROW EXECUTE FUNCTION public.fn_telemetrie_fleetlink_garda();

-- ─── 2. Jurnalul rulărilor + citirile ────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.logistica_fleetlink_rulari (
  id bigint GENERATED ALWAYS AS IDENTITY,
  apelant text NOT NULL,                       -- 'cron' (pg_cron, secret intern) | 'buton' (owner / admin logistică, JWT verificat)
  pornit_de uuid,                              -- contul care a apăsat butonul (NULL la cron); pus de funcția edge după auth.getUser + dreptul din BD
  pornit_la timestamptz NOT NULL DEFAULT now(),
  terminat_la timestamptz,
  stare text NOT NULL DEFAULT 'in_curs',
  eroare text,                                 -- COD din lista albă (fără text liber, fără răspunsul FleetLink)
  eroare_sqlstate text,                        -- la 'scriere_bd': SQLSTATE-ul (5 caractere), fără mesaj
  http_status integer,                         -- statusul HTTP al FleetLink la eroare (token / flotă), dacă există
  pagini integer,
  utilaje_citite integer,
  fara_ore integer,                            -- utilaje fără CumulativeOperatingHours
  invalide integer,                            -- elemente pe care funcția edge nu le-a putut citi (serie / dată / ore invalide)
  legate integer,
  nelegate integer,
  ambigue integer,
  noi_valide integer,                          -- citiri noi scrise în telemetrie
  suspecte integer,                            -- citiri noi NEscrise (scad, plafon, ritm, viitor, veche)
  repetate integer,                            -- aceeași serie + același moment, deja înregistrată, aceleași ore
  conflicte integer,                           -- aceeași serie + același moment, deja înregistrată, ALTE ore (nu se suprascrie)
  campuri text[],                              -- numele câmpurilor văzute în răspuns (doar nume, pentru faza 2: alarme / mentenanță)
  CONSTRAINT logistica_fleetlink_rulari_pkey PRIMARY KEY (id),
  CONSTRAINT ck_lfr_apelant CHECK (apelant IN ('cron', 'buton') AND ((apelant = 'buton') = (pornit_de IS NOT NULL))),
  CONSTRAINT ck_lfr_stare CHECK (stare IN ('in_curs', 'ok', 'eroare', 'abandonata')),
  CONSTRAINT ck_lfr_terminat CHECK ((stare = 'in_curs') = (terminat_la IS NULL) AND (terminat_la IS NULL OR terminat_la >= pornit_la)),
  CONSTRAINT ck_lfr_eroare CHECK (
    (stare = 'eroare' AND eroare IN ('configurare_lipsa', 'configurare_invalida', 'token_refuzat', 'token_indisponibil', 'token_invalid',
                                     'flota_refuzata', 'flota_indisponibila', 'raspuns_invalid', 'paginare_invalida', 'paginare_prea_lunga',
                                     'prea_multe_utilaje', 'timp_depasit', 'eroare_interna', 'rezultat_invalid', 'scriere_bd'))
    OR (stare <> 'eroare' AND eroare IS NULL)),
  CONSTRAINT ck_lfr_sqlstate CHECK (eroare_sqlstate IS NULL OR (eroare = 'scriere_bd' AND eroare_sqlstate ~ '^[0-9A-Z]{5}$')),
  CONSTRAINT ck_lfr_http CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  CONSTRAINT ck_lfr_contoare CHECK (
    coalesce(pagini, 0) >= 0 AND coalesce(utilaje_citite, 0) >= 0 AND coalesce(fara_ore, 0) >= 0 AND coalesce(invalide, 0) >= 0
    AND coalesce(legate, 0) >= 0 AND coalesce(nelegate, 0) >= 0 AND coalesce(ambigue, 0) >= 0 AND coalesce(noi_valide, 0) >= 0
    AND coalesce(suspecte, 0) >= 0 AND coalesce(repetate, 0) >= 0 AND coalesce(conflicte, 0) >= 0),
  CONSTRAINT ck_lfr_campuri CHECK (campuri IS NULL OR cardinality(campuri) <= 200)
);
CREATE INDEX ix_lfr_in_curs ON public.logistica_fleetlink_rulari (pornit_la) WHERE stare = 'in_curs';

CREATE TABLE public.logistica_fleetlink_citiri (
  id bigint GENERATED ALWAYS AS IDENTITY,
  rulare_id bigint NOT NULL,
  serie text NOT NULL,                         -- forma canonică (fn_fleetlink_serie_canonica)
  citit_la timestamptz NOT NULL,               -- momentul transmis de FleetLink pentru ore (CumulativeOperatingHours.datetime), nu momentul rulării
  ore numeric(10,2) NOT NULL,
  activ_id integer,                            -- NULL = nelegată / ambiguă
  stare text NOT NULL,
  motiv text,                                  -- doar la 'suspecta'
  ref_ore numeric(10,2),                       -- ultima citire validă a activului (referința judecății), dacă există
  ref_citit_la timestamptz,
  telemetrie_zi date,                          -- ziua (Europe/Bucharest) rândului de telemetrie scris, doar la 'valida'
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_fleetlink_citiri_pkey PRIMARY KEY (id),
  CONSTRAINT fk_lfc_rulare FOREIGN KEY (rulare_id) REFERENCES public.logistica_fleetlink_rulari(id),
  CONSTRAINT fk_lfc_activ FOREIGN KEY (activ_id) REFERENCES public.logistica_active(id) ON DELETE CASCADE,
  CONSTRAINT ck_lfc_serie CHECK (serie ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'),
  CONSTRAINT ck_lfc_citit_la CHECK (citit_la >= TIMESTAMPTZ '2000-01-01 00:00:00+00'),
  CONSTRAINT ck_lfc_ore CHECK (ore >= 0 AND ore < 1000000),
  CONSTRAINT ck_lfc_stare CHECK (stare IN ('valida', 'suspecta', 'nelegata', 'ambigua')),
  CONSTRAINT ck_lfc_activ CHECK ((stare IN ('valida', 'suspecta')) = (activ_id IS NOT NULL)),
  CONSTRAINT ck_lfc_motiv CHECK ((stare = 'suspecta' AND motiv IN ('scade', 'plafon', 'ritm', 'viitor', 'veche')) OR (stare <> 'suspecta' AND motiv IS NULL)),
  CONSTRAINT ck_lfc_ref CHECK ((ref_ore IS NULL) = (ref_citit_la IS NULL)),
  CONSTRAINT ck_lfc_zi CHECK ((stare = 'valida') = (telemetrie_zi IS NOT NULL))
);
-- idempotența (L04 / L16): aceeași serie + același moment FleetLink = o singură citire, oricâte rulări o aduc
CREATE UNIQUE INDEX ux_lfc_serie_moment ON public.logistica_fleetlink_citiri (serie, citit_la);
CREATE INDEX ix_lfc_activ_valide ON public.logistica_fleetlink_citiri (activ_id, citit_la DESC) WHERE stare = 'valida';
CREATE INDEX ix_lfc_rulare ON public.logistica_fleetlink_citiri (rulare_id);

-- drepturi: citire pentru conturile logate (ca telemetria); scrierea DOAR prin RPC-urile de mai jos (nicio cale directă PostgREST, L07)
ALTER TABLE public.logistica_fleetlink_rulari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_fleetlink_citiri ENABLE ROW LEVEL SECURITY;
CREATE POLICY lfr_select_authenticated ON public.logistica_fleetlink_rulari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY lfc_select_authenticated ON public.logistica_fleetlink_citiri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE ALL ON TABLE public.logistica_fleetlink_rulari, public.logistica_fleetlink_citiri FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.logistica_fleetlink_rulari_id_seq, public.logistica_fleetlink_citiri_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.logistica_fleetlink_rulari, public.logistica_fleetlink_citiri TO authenticated;

-- ─── 3. Funcțiile ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Forma canonică a seriei: se scot spațiile ASCII (spațiu, tab, CR, LF, VT, FF), se verifică ASCII [A-Za-z0-9._/-] (1–64, începe cu literă / cifră),
-- apoi majuscule. Orice altceva = NULL (nelegabil). Verificarea ÎNAINTEA majusculelor: upper() / toUpperCase() diferă pe litere non-ASCII.
CREATE FUNCTION public.fn_fleetlink_serie_canonica(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN x ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$' THEN upper(x) END
    FROM (SELECT regexp_replace(p, '[' || chr(32) || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ']+', '', 'g') AS x) s
$fn$;

-- Dreptul de a porni sincronizarea: owner sau admin pe logistica / logistica.active (intrare EXPLICITĂ, rolul singur nu ajunge).
CREATE FUNCTION public.fn_fleetlink_drept(p_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_uid AND pr.is_owner IS TRUE)
    OR EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p_uid AND u.module IN ('logistica', 'logistica.active') AND u.access_level = 'admin'))
$fn$;

-- Pentru ecran (afișarea butonului) și pentru poarta funcției edge (chemată CU JWT-ul utilizatorului): identitatea = auth.uid() (L08).
CREATE FUNCTION public.fn_fleetlink_poate_porni() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT public.fn_fleetlink_drept(auth.uid())
$fn$;

-- Pornirea unei rulări. DOAR service_role (funcția edge, după poartă). Cronul: p_user NULL; butonul: p_user = contul verificat de edge cu
-- auth.getUser, iar dreptul se reverifică AICI (L09). O singură rulare în curs; una rămasă „în curs” peste 15 minute = abandonată.
-- Butonul: cel mult o pornire la 2 minute (orice apelant), ca apăsările repetate să nu bată FleetLink.
-- Ordinea lock-urilor: advisory global → rândurile rulărilor în curs (UPDATE).
CREATE FUNCTION public.fn_fleetlink_rulare_porneste(p_apelant text, p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_id bigint;
BEGIN
  IF p_apelant IS NULL OR p_apelant NOT IN ('cron', 'buton') OR (p_apelant = 'cron') <> (p_user IS NULL) THEN
    RAISE EXCEPTION 'APELANT_INVALID' USING ERRCODE = 'PT400';
  END IF;
  IF p_apelant = 'buton' AND public.fn_fleetlink_drept(p_user) IS NOT TRUE THEN
    RAISE EXCEPTION 'FARA_DREPT' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_fleetlink', 0));
  UPDATE public.logistica_fleetlink_rulari r SET stare = 'abandonata', terminat_la = now()
   WHERE r.stare = 'in_curs' AND r.pornit_la < now() - interval '15 minutes';
  SELECT r.id INTO v_id FROM public.logistica_fleetlink_rulari r WHERE r.stare = 'in_curs' ORDER BY r.id LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('ok', false, 'motiv', 'ocupat', 'rulare', v_id); END IF;
  IF p_apelant = 'buton' AND EXISTS (SELECT 1 FROM public.logistica_fleetlink_rulari r WHERE r.pornit_la > now() - interval '2 minutes') THEN
    RETURN jsonb_build_object('ok', false, 'motiv', 'prea_des');
  END IF;
  INSERT INTO public.logistica_fleetlink_rulari (apelant, pornit_de) VALUES (p_apelant, p_user) RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'rulare', v_id);
END $fn$;

-- Închiderea unei rulări: validează rezultatul trimis de funcția edge, înregistrează citirile, scrie orele valide în telemetrie, închide
-- rularea — totul ATOMIC (L02). DOAR service_role. Idempotentă pe rulare (CAS pe stare = 'in_curs'): a doua închidere = {deja}.
-- p_rezultat (obiect; cheile necunoscute = rezultat invalid):
--   { eroare: cod | null, http_status, pagini, utilaje_citite, fara_ore, invalide, campuri: [nume], citiri: [{ serie, citit_la, ore }] }
--   cu eroare: citiri lipsă sau []. Fără eroare: pagini, utilaje_citite, fara_ore, invalide, campuri, citiri obligatorii.
--   serie = forma canonică; citit_la = 'AAAA-LL-ZZTHH:MM:SS(.fff)Z' (UTC); ore = număr 0 ≤ ore < 1.000.000, cel mult 2 zecimale (altfel s-ar
--   rotunji în tăcere în numeric(10,2) → refuz).
-- Judecata unei citiri NOI a unui activ legat, față de ULTIMA citire VALIDĂ a activului (aceleași reguli ca citireNeverosimila din
-- src/lib/service.js: plafon 50.000 h, creștere de cel mult 24 h pe zi calendaristică, zile + 1):
--   viitor (moment > acum + 10 min) → plafon (> 50.000 h) → veche (moment ≤ momentul referinței) → scade (ore < referință) → ritm
--   (ore − referință > (zile + 1) × 24) → altfel VALIDĂ (scrisă în telemetrie). Suspectele NU se scriu și nu devin referință.
-- Ordinea lock-urilor: advisory global → rularea FOR UPDATE → activele candidate în ordinea id-ului FOR NO KEY UPDATE → (activ_id, serie,
-- citit_la): telemetria 'fleetlink' (upsert) → activul (trigger-ul existent, deja blocat de noi).
CREATE FUNCTION public.fn_fleetlink_rulare_inchide(p_rulare bigint, p_rezultat jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_r public.logistica_fleetlink_rulari%ROWTYPE;
  v_err text; v_sqlstate text; v_k text; v_v jsonb; v_n integer;
  v_http integer; v_pagini integer; v_citite integer; v_fara_ore integer; v_invalide integer;
  v_campuri text[]; v_eroare_edge text; v_blocate integer[]; v_acum integer[];
  c record; v_ex_ore numeric; v_ref_ore numeric; v_ref_la timestamptz;
  v_motiv text; v_stare text; v_zi date; v_cid bigint;
  n_leg integer := 0; n_nel integer := 0; n_amb integer := 0; n_noi integer := 0; n_susp integer := 0; n_rep integer := 0; n_conf integer := 0;
  v_int_chei constant text[] := ARRAY['http_status', 'pagini', 'utilaje_citite', 'fara_ore', 'invalide'];
BEGIN
  IF p_rulare IS NULL THEN RAISE EXCEPTION 'RULARE_LIPSA' USING ERRCODE = 'PT400'; END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_fleetlink', 0));
  SELECT * INTO v_r FROM public.logistica_fleetlink_rulari r WHERE r.id = p_rulare FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RULARE_INEXISTENTA' USING ERRCODE = 'PT404'; END IF;
  IF v_r.stare <> 'in_curs' THEN RETURN jsonb_build_object('ok', false, 'deja', true, 'rulare', v_r.id, 'stare', v_r.stare); END IF;

  -- ── forma rezultatului (orice abatere = 'rezultat_invalid', nimic din citiri înregistrat) ──
  -- r2 (Jakarinos r1 P2-3): TOATĂ validarea e într-o subtranzacție: o conversie care aruncă (ex. citit_la '2026-02-30T00:00:00Z' trece
  -- regex-ul dar nu e o dată; ordinea de evaluare a unui OR din SQL nu e garantată, deci un cast poate rula înaintea verificării tipului) =
  -- 'rezultat_invalid' și rularea se ÎNCHIDE, nu rămâne „în curs” cu o excepție aruncată spre apelant.
  BEGIN
  IF p_rezultat IS NULL OR jsonb_typeof(p_rezultat) <> 'object' THEN v_err := 'rezultat_invalid'; END IF;
  IF v_err IS NULL AND EXISTS (SELECT 1 FROM jsonb_object_keys(p_rezultat) k
                                WHERE k NOT IN ('eroare', 'http_status', 'pagini', 'utilaje_citite', 'fara_ore', 'invalide', 'campuri', 'citiri')) THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL THEN
    FOREACH v_k IN ARRAY v_int_chei LOOP
      v_v := p_rezultat -> v_k;
      CONTINUE WHEN v_v IS NULL OR jsonb_typeof(v_v) = 'null';
      IF jsonb_typeof(v_v) <> 'number' OR (v_v #>> '{}')::numeric <> trunc((v_v #>> '{}')::numeric)
         OR (v_v #>> '{}')::numeric < 0 OR (v_v #>> '{}')::numeric > 1000000 THEN
        v_err := 'rezultat_invalid'; EXIT;
      END IF;
    END LOOP;
  END IF;
  IF v_err IS NULL THEN
    v_http := (p_rezultat ->> 'http_status')::integer; v_pagini := (p_rezultat ->> 'pagini')::integer;
    v_citite := (p_rezultat ->> 'utilaje_citite')::integer; v_fara_ore := (p_rezultat ->> 'fara_ore')::integer; v_invalide := (p_rezultat ->> 'invalide')::integer;
    IF v_http IS NOT NULL AND (v_http < 100 OR v_http > 599) THEN v_err := 'rezultat_invalid'; END IF;
  END IF;
  -- eroarea raportată de funcția edge: un cod din lista albă (cele de BD — rezultat_invalid, scriere_bd — le pune doar BD-ul)
  IF v_err IS NULL AND jsonb_typeof(p_rezultat -> 'eroare') IS DISTINCT FROM 'null' AND p_rezultat ? 'eroare' THEN
    IF jsonb_typeof(p_rezultat -> 'eroare') <> 'string'
       OR (p_rezultat ->> 'eroare') NOT IN ('configurare_lipsa', 'configurare_invalida', 'token_refuzat', 'token_indisponibil', 'token_invalid',
                                            'flota_refuzata', 'flota_indisponibila', 'raspuns_invalid', 'paginare_invalida', 'paginare_prea_lunga',
                                            'prea_multe_utilaje', 'timp_depasit', 'eroare_interna')
       OR (p_rezultat ? 'citiri' AND p_rezultat -> 'citiri' <> '[]'::jsonb) THEN
      v_err := 'rezultat_invalid';
    ELSE
      v_eroare_edge := p_rezultat ->> 'eroare';
    END IF;
  END IF;
  -- fără eroare: toate contoarele + campuri + citiri obligatorii
  IF v_err IS NULL AND v_eroare_edge IS NULL AND (v_pagini IS NULL OR v_citite IS NULL OR v_fara_ore IS NULL OR v_invalide IS NULL
                        OR jsonb_typeof(p_rezultat -> 'campuri') IS DISTINCT FROM 'array' OR jsonb_typeof(p_rezultat -> 'citiri') IS DISTINCT FROM 'array') THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    IF jsonb_array_length(p_rezultat -> 'campuri') > 200
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'campuri') e
                   WHERE jsonb_typeof(e) <> 'string' OR NOT ((e #>> '{}') ~ '^[A-Za-z][A-Za-z0-9_]{0,63}$'))
       OR (SELECT count(*) <> count(DISTINCT e #>> '{}') FROM jsonb_array_elements(p_rezultat -> 'campuri') e) THEN
      v_err := 'rezultat_invalid';
    END IF;
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    IF jsonb_array_length(p_rezultat -> 'citiri') > 2000
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'citiri') e
                   WHERE jsonb_typeof(e) <> 'object'
                      OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(e) k) IS DISTINCT FROM ARRAY['citit_la', 'ore', 'serie']
                      OR jsonb_typeof(e -> 'serie') <> 'string' OR public.fn_fleetlink_serie_canonica(e ->> 'serie') IS DISTINCT FROM (e ->> 'serie')
                      OR jsonb_typeof(e -> 'citit_la') <> 'string'
                      OR NOT ((e ->> 'citit_la') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$')
                      OR jsonb_typeof(e -> 'ore') <> 'number'
                      OR (e ->> 'ore')::numeric < 0 OR (e ->> 'ore')::numeric >= 1000000 OR (e ->> 'ore')::numeric <> round((e ->> 'ore')::numeric, 2)) THEN
      v_err := 'rezultat_invalid';
    END IF;
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_rezultat -> 'citiri') e
                                WHERE (e ->> 'citit_la')::timestamptz < TIMESTAMPTZ '2000-01-01 00:00:00+00') THEN
    v_err := 'rezultat_invalid';
  END IF;
  IF v_err IS NULL AND v_eroare_edge IS NULL THEN
    SELECT coalesce(array_agg(e #>> '{}' ORDER BY e #>> '{}'), ARRAY[]::text[]) INTO v_campuri FROM jsonb_array_elements(p_rezultat -> 'campuri') e;
  END IF;
  EXCEPTION WHEN OTHERS THEN
    v_err := 'rezultat_invalid'; v_eroare_edge := NULL;
    v_http := NULL; v_pagini := NULL; v_citite := NULL; v_fara_ore := NULL; v_invalide := NULL; v_campuri := NULL;
  END;
  -- eroarea raportată de funcția edge (validă): rularea se închide cu ea, fără citiri
  IF v_err IS NULL AND v_eroare_edge IS NOT NULL THEN
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'eroare', terminat_la = now(), eroare = v_eroare_edge, http_status = v_http,
           pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore, invalide = v_invalide
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'rularea nu s-a putut inchide'; END IF;
    RETURN jsonb_build_object('ok', false, 'rulare', p_rulare, 'stare', 'eroare', 'eroare', v_eroare_edge);
  END IF;

  -- ── citirile (subtranzacție: orice eroare de scriere anulează DOAR citirile, rularea se închide cu 'scriere_bd') ──
  IF v_err IS NULL THEN
    BEGIN
      -- r2 (Jakarinos r1 P2-1 / P2-2): activele CANDIDATE (seria canonică printre seriile primite, vândute sau nu) se blochează O dată,
      -- în ordinea id-ului, FOR NO KEY UPDATE (blocarea pe care o iau și editarea activului și trigger-ul de ore), ÎNAINTEA oricărei scrieri:
      --  * deadlock: toate căile care ating mai multe active le iau crescător (aici; importul EvoGPS își sortează rândurile după activ și zi;
      --    RPC-urile de alocare: ordinea id-ului), iar rândurile de telemetrie 'fleetlink' nu le ia nimeni altcineva;
      --  * asociere depășită: o editare concurentă a seriei / a stării „vândut” pe un candidat e așteptată și apoi văzută (rândul se reevaluează
      --    după lock); un activ care a primit ÎNTRE TIMP una din serii (necandidat la blocare) = asociere schimbată → toată rularea 'scriere_bd'
      --    (40001), nimic scris; rularea următoare o reia. Legarea de mai jos citește DOAR activele blocate.
      SELECT coalesce(array_agg(x.id ORDER BY x.id), ARRAY[]::integer[]) INTO v_blocate FROM (
        SELECT la.id FROM public.logistica_active la
         WHERE public.fn_fleetlink_serie_canonica(la.serie_sasiu) IN (SELECT DISTINCT e ->> 'serie' FROM jsonb_array_elements(p_rezultat -> 'citiri') e)
         ORDER BY la.id FOR NO KEY UPDATE) x;
      SELECT coalesce(array_agg(la.id ORDER BY la.id), ARRAY[]::integer[]) INTO v_acum FROM public.logistica_active la
       WHERE public.fn_fleetlink_serie_canonica(la.serie_sasiu) IN (SELECT DISTINCT e ->> 'serie' FROM jsonb_array_elements(p_rezultat -> 'citiri') e);
      IF v_acum IS DISTINCT FROM v_blocate THEN
        RAISE EXCEPTION 'asocierea serie - activ s-a schimbat in timpul sincronizarii' USING ERRCODE = '40001';
      END IF;
      -- legarea: forma canonică a seriei se calculează O dată pe activ (nu pe fiecare citire), doar pe activele blocate
      FOR c IN
        WITH x AS (SELECT DISTINCT e ->> 'serie' AS serie, (e ->> 'citit_la')::timestamptz AS citit_la, (e ->> 'ore')::numeric AS ore
                     FROM jsonb_array_elements(p_rezultat -> 'citiri') e),
             a AS (SELECT public.fn_fleetlink_serie_canonica(la.serie_sasiu) AS serie, la.id FROM public.logistica_active la
                    WHERE la.id = ANY (v_blocate) AND la.vandut IS NOT TRUE),
             g AS (SELECT a.serie, count(*) AS n, min(a.id) AS id FROM a WHERE a.serie IN (SELECT x.serie FROM x) GROUP BY a.serie)
        SELECT x.serie, x.citit_la, x.ore, coalesce(g.n, 0) AS n_cand, CASE WHEN g.n = 1 THEN g.id END AS activ_id
          FROM x LEFT JOIN g ON g.serie = x.serie
         ORDER BY CASE WHEN g.n = 1 THEN g.id END NULLS LAST, x.serie, x.citit_la, x.ore
      LOOP
        -- deja înregistrată (aceeași serie + același moment): aceleași ore = repetată, altele = conflict; nu se suprascrie nimic
        SELECT f.ore INTO v_ex_ore FROM public.logistica_fleetlink_citiri f WHERE f.serie = c.serie AND f.citit_la = c.citit_la;
        IF FOUND THEN
          IF v_ex_ore = c.ore THEN n_rep := n_rep + 1; ELSE n_conf := n_conf + 1; END IF;
          CONTINUE;
        END IF;
        v_motiv := NULL; v_zi := NULL; v_ref_ore := NULL; v_ref_la := NULL;
        IF c.n_cand = 0 THEN
          v_stare := 'nelegata'; n_nel := n_nel + 1;
        ELSIF c.n_cand > 1 THEN
          v_stare := 'ambigua'; n_amb := n_amb + 1;
        ELSE
          n_leg := n_leg + 1;
          SELECT f.ore, f.citit_la INTO v_ref_ore, v_ref_la FROM public.logistica_fleetlink_citiri f
           WHERE f.activ_id = c.activ_id AND f.stare = 'valida' ORDER BY f.citit_la DESC, f.id DESC LIMIT 1;
          v_motiv := CASE
            WHEN c.citit_la > now() + interval '10 minutes' THEN 'viitor'
            WHEN c.ore > 50000 THEN 'plafon'
            WHEN v_ref_la IS NOT NULL AND c.citit_la <= v_ref_la THEN 'veche'
            WHEN v_ref_la IS NOT NULL AND c.ore < v_ref_ore THEN 'scade'
            WHEN v_ref_la IS NOT NULL AND c.ore - v_ref_ore >
                 (((c.citit_la AT TIME ZONE 'Europe/Bucharest')::date - (v_ref_la AT TIME ZONE 'Europe/Bucharest')::date) + 1) * 24 THEN 'ritm'
          END;
          IF v_motiv IS NULL THEN
            v_stare := 'valida'; v_zi := (c.citit_la AT TIME ZONE 'Europe/Bucharest')::date; n_noi := n_noi + 1;
          ELSE
            v_stare := 'suspecta'; n_susp := n_susp + 1;
          END IF;
        END IF;
        INSERT INTO public.logistica_fleetlink_citiri (rulare_id, serie, citit_la, ore, activ_id, stare, motiv, ref_ore, ref_citit_la, telemetrie_zi)
          VALUES (p_rulare, c.serie, c.citit_la, c.ore, CASE WHEN v_stare IN ('valida', 'suspecta') THEN c.activ_id END, v_stare, v_motiv,
                  v_ref_ore, v_ref_la, v_zi)
          RETURNING id INTO v_cid;
        IF v_stare = 'valida' THEN
          -- același mecanism ca EvoGPS: rândul zilei (asset_id, data, sursa); o citire validă e ≥ orice citire validă anterioară, deci ≥ rândul
          -- zilei scris de noi; WHERE-ul e plasa (un rând mai mare scris pe altă cale = eroare, nu se coboară)
          INSERT INTO public.logistica_telemetrie_zilnica AS t (asset_id, data, ore_motor_secunde, sursa, raw_data)
            VALUES (c.activ_id, v_zi, round(c.ore * 3600)::integer, 'fleetlink',
                    jsonb_build_object('fleetlink_citire', v_cid, 'serie', c.serie, 'citit_la', c.citit_la, 'ore', c.ore))
            ON CONFLICT (asset_id, data, sursa) DO UPDATE SET ore_motor_secunde = EXCLUDED.ore_motor_secunde, raw_data = EXCLUDED.raw_data
            WHERE t.ore_motor_secunde IS NULL OR t.ore_motor_secunde <= EXCLUDED.ore_motor_secunde;
          GET DIAGNOSTICS v_n = ROW_COUNT;
          IF v_n <> 1 THEN RAISE EXCEPTION 'telemetria zilei are ore mai mari scrise pe alta cale' USING ERRCODE = 'P0001'; END IF;
        END IF;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      v_err := 'scriere_bd'; v_sqlstate := SQLSTATE;
      n_leg := 0; n_nel := 0; n_amb := 0; n_noi := 0; n_susp := 0; n_rep := 0; n_conf := 0;
    END;
  END IF;

  IF v_err IS NULL THEN
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'ok', terminat_la = now(), pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore,
           invalide = v_invalide, legate = n_leg, nelegate = n_nel, ambigue = n_amb, noi_valide = n_noi, suspecte = n_susp, repetate = n_rep,
           conflicte = n_conf, campuri = v_campuri
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
  ELSE
    UPDATE public.logistica_fleetlink_rulari r SET stare = 'eroare', terminat_la = now(), eroare = v_err, eroare_sqlstate = v_sqlstate,
           pagini = v_pagini, utilaje_citite = v_citite, fara_ore = v_fara_ore, invalide = v_invalide
     WHERE r.id = p_rulare AND r.stare = 'in_curs';
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'rularea nu s-a putut inchide'; END IF;
  RETURN jsonb_build_object('ok', v_err IS NULL, 'rulare', p_rulare, 'stare', CASE WHEN v_err IS NULL THEN 'ok' ELSE 'eroare' END, 'eroare', v_err,
    'legate', n_leg, 'nelegate', n_nel, 'ambigue', n_amb, 'noi_valide', n_noi, 'suspecte', n_susp, 'repetate', n_rep, 'conflicte', n_conf);
END $fn$;

REVOKE ALL ON FUNCTION public.fn_fleetlink_serie_canonica(text), public.fn_fleetlink_drept(uuid), public.fn_fleetlink_poate_porni(),
  public.fn_fleetlink_rulare_porneste(text, uuid), public.fn_fleetlink_rulare_inchide(bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_fleetlink_poate_porni() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_fleetlink_rulare_porneste(text, uuid), public.fn_fleetlink_rulare_inchide(bigint, jsonb) TO service_role;

-- ─── 4. v_logistica_alerte_globale: „telemetrie_veche” numără doar EvoGPS ─────────────────────────────────────────────────
-- Înlocuirea EXACTĂ a unui singur fragment din definiția revizuită (md5 verificat sub lock mai sus); proprietarul, drepturile (ACL),
-- security_invoker, coloanele (nume + tip) și view-urile dependente rămân (CREATE OR REPLACE, verificat în același bloc).
DO $alerte$
DECLARE
  v_def text := pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true);
  v_vechi constant text := '           FROM logistica_telemetrie_zilnica' || chr(10) || '         HAVING (CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7' || chr(10);
  v_nou constant text := '           FROM logistica_telemetrie_zilnica' || chr(10) || '          WHERE logistica_telemetrie_zilnica.sursa = ''evogps''::text' || chr(10)
                          || '         HAVING (CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7' || chr(10);
  v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_vechi, ''))) / length(v_vechi) <> 1 THEN
    RAISE EXCEPTION '20270302a: fragmentul telemetrie_veche nu apare exact o data in v_logistica_alerte_globale — nimic schimbat';
  END IF;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  EXECUTE 'CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ' || replace(v_def, v_vechi, v_nou);
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep
     OR v_col IS DISTINCT FROM 'tip:text,asset_id:integer,nr_inmatriculare:text,marca:text,model:text,km_ramase:numeric,nivel:text,mesaj:text' THEN
    RAISE EXCEPTION '20270302a: v_logistica_alerte_globale — drepturile / coloanele / dependentele s-au schimbat (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $alerte$;

-- ─── 5. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE
  v_r regclass := 'public.logistica_fleetlink_rulari'::regclass;
  v_c regclass := 'public.logistica_fleetlink_citiri'::regclass;
  v_t regclass := 'public.logistica_telemetrie_zilnica'::regclass;
  v_fn regprocedure[] := ARRAY['public.fn_fleetlink_serie_canonica(text)'::regprocedure, 'public.fn_fleetlink_drept(uuid)'::regprocedure,
    'public.fn_fleetlink_poate_porni()'::regprocedure, 'public.fn_fleetlink_rulare_porneste(text,uuid)'::regprocedure,
    'public.fn_fleetlink_rulare_inchide(bigint,jsonb)'::regprocedure, 'public.fn_telemetrie_fleetlink_garda()'::regprocedure];
  v_p regprocedure; v_rol text; v_dr text; v_def text;
BEGIN
  -- tabelele noi: RLS, exact o politică SELECT (authenticated, auth.uid() IS NOT NULL), nicio scriere directă pentru nimeni
  FOREACH v_dr IN ARRAY ARRAY['logistica_fleetlink_rulari', 'logistica_fleetlink_citiri'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = ('public.' || v_dr)::regclass)
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = ('public.' || v_dr)::regclass) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = ('public.' || v_dr)::regclass AND p.polcmd = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND pg_get_expr(p.polqual, p.polrelid) = '(auth.uid() IS NOT NULL)') THEN
      RAISE EXCEPTION '20270302a post: RLS / politica tabelului %', v_dr;
    END IF;
  END LOOP;
  FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    -- has_table_privilege(rol, t, 'A,B') = adevărat dacă e ORICARE: fiecare drept se verifică separat
    FOREACH v_dr IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(v_rol, v_r, v_dr) OR has_table_privilege(v_rol, v_c, v_dr) THEN
        RAISE EXCEPTION '20270302a post: % are % pe tabelele noi', v_rol, v_dr;
      END IF;
    END LOOP;
    FOREACH v_dr IN ARRAY ARRAY['USAGE', 'SELECT', 'UPDATE'] LOOP
      IF has_sequence_privilege(v_rol, 'public.logistica_fleetlink_rulari_id_seq', v_dr) OR has_sequence_privilege(v_rol, 'public.logistica_fleetlink_citiri_id_seq', v_dr) THEN
        RAISE EXCEPTION '20270302a post: % are % pe secventele noi', v_rol, v_dr;
      END IF;
    END LOOP;
  END LOOP;
  IF has_table_privilege('anon', v_r, 'SELECT') OR has_table_privilege('anon', v_c, 'SELECT')
     OR has_table_privilege('service_role', v_r, 'SELECT') OR has_table_privilege('service_role', v_c, 'SELECT')
     OR NOT has_table_privilege('authenticated', v_r, 'SELECT') OR NOT has_table_privilege('authenticated', v_c, 'SELECT')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid IN (v_r, v_c) AND a.attnum > 0 AND a.attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid IN (v_r, v_c) AND x.grantee = 0) THEN
    RAISE EXCEPTION '20270302a post: drepturile de citire pe tabelele noi (doar authenticated, nu anon / service_role / PUBLIC, nimic pe coloane)';
  END IF;
  IF (SELECT count(*) FROM pg_index i WHERE i.indrelid = v_c AND i.indisunique AND i.indisvalid) <> 2 THEN
    RAISE EXCEPTION '20270302a post: indexurile unice ale citirilor (pk, serie + moment)';
  END IF;
  -- funcțiile: proprietar postgres, search_path fix; DEFINER toate în afară de garda trigger-ului (INVOKER); EXECUTE exact cum e declarat
  FOREACH v_p IN ARRAY v_fn LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                     AND p.prosecdef = (v_p NOT IN ('public.fn_telemetrie_fleetlink_garda()'::regprocedure, 'public.fn_fleetlink_serie_canonica(text)'::regprocedure)))
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0)
       OR has_function_privilege('anon', v_p, 'EXECUTE')
       OR has_function_privilege('authenticated', v_p, 'EXECUTE') IS DISTINCT FROM (v_p = 'public.fn_fleetlink_poate_porni()'::regprocedure)
       OR has_function_privilege('service_role', v_p, 'EXECUTE') IS DISTINCT FROM (v_p IN ('public.fn_fleetlink_rulare_porneste(text,uuid)'::regprocedure,
                                                                                         'public.fn_fleetlink_rulare_inchide(bigint,jsonb)'::regprocedure)) THEN
      RAISE EXCEPTION '20270302a post: functia % (owner / search_path / DEFINER / EXECUTE)', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_fleetlink%') <> 5 THEN
    RAISE EXCEPTION '20270302a post: exact 5 functii fn_fleetlink*';
  END IF;
  -- telemetria: CHECK-ul nou, aceleași constrângeri în rest, cele 2 trigger-e vechi + garda
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_t AND k.conname = 'logistica_telemetrie_zilnica_sursa_check')
       IS DISTINCT FROM 'CHECK ((sursa = ANY (ARRAY[''evogps''::text, ''manual''::text, ''rompetrol''::text, ''altele''::text, ''fleetlink''::text])))'
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = v_t AND k.contype IN ('c', 'u', 'f')) <> 4 THEN
    RAISE EXCEPTION '20270302a post: CHECK-ul sursei / constrangerile telemetriei';
  END IF;
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = v_t AND NOT t.tgisinternal)
     IS DISTINCT FROM 'CREATE TRIGGER trg_telemetrie_fleetlink_garda BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_fleetlink_garda()'
       || ' | CREATE TRIGGER trg_telemetrie_update_km_actuali AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
       || ' | CREATE TRIGGER trg_update_km_actuali_din_telemetrie AFTER INSERT OR UPDATE OF km_sfarsit_zi, ore_motor_secunde ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()' THEN
    RAISE EXCEPTION '20270302a post: trigger-ele telemetriei';
  END IF;
  -- view-ul de alerte: definiția nouă (md5 calculat pe PG17 local, reverificat în proba pe clonă), security_invoker, proprietarul
  v_def := pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true);
  IF md5(v_def) IS DISTINCT FROM '23e99915a1f99c1356e70260d041d10a'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270302a post: v_logistica_alerte_globale (md5 % / proprietar / security_invoker)', md5(v_def);
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_fleetlink:' || txid_current() THEN
    RAISE EXCEPTION '20270302a: garda finala invalida';
  END IF;
END $post$;
