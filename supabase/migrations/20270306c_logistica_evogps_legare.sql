-- Version 20270306300000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270306c — Logistică: legarea EXACTĂ a trackerelor EvoGPS de utilaje (felia 3 din km / ore din bord; vine DUPĂ 20270306a).
--   Până acum importul EvoGPS (funcția de mail import-evogps-gmail și ecranul ImportEvoGPSModal) alegea utilajul după numele trackerului,
--   aproximativ („prefix”, „fuzzy” pe nume tăiate la 25 de caractere): „EXCAVATOR HITACHI ZX210 /” a ajuns pe 5 utilaje, același nume
--   pe două utilaje în aceeași zi (două trackere cu același nume). Specificația: docs/logistica/EVOGPS_LEGARE.md.
-- Cheia trackerului = numele EXACT din fișierul EvoGPS (raw_data.evogps_name; exportul nu are alt identificator). Fără nicio normalizare:
--   „PWT LIEBHERR  LGP 714” (două spații) și „PWT LIEBHERR LGP 714” sunt două trackere.
-- Ce face (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * public.logistica_evogps_trackere: un rând pe nume de tracker (creat la prima primire sau la prima legare); completat la aplicare cu
--     numele din istoricul de telemetrie (doar numele, ca lista „de legat” să le arate cu zilele lor cu nume comun);
--   * public.logistica_evogps_legaturi: tracker → utilaj pe o perioadă [valabil_de_la, valabil_pana_la] (zile, capete incluse; pana_la NULL =
--     deschisă), cu dovada scrisă de om, cine / când; închidere și anulare (fără ștergere). Un tracker = un singur utilaj într-o zi și un
--     utilaj = un singur tracker într-o zi: EXCLUDE pe legăturile neanulate (L16);
--   * public.logistica_evogps_primiri: jurnalul primirilor (o primire = tracker + zi + conținut; amprenta = md5 pe conținutul zilei fără
--     id / activ / raw_data / created_*): stare legat (scrisă pe utilajul legăturii) / de_legat / inlocuita (o versiune mai nouă a zilei) /
--     nume_dublu (două conținute diferite ale aceleiași zile în același import = două trackere cu același nume) / fara_nume / nescrisa
--     (tracker legat, dar rândul nu s-a scris, ex. ON CONFLICT DO NOTHING: „legat” îl pune doar trigger-ul AFTER). Nimic nu dispare:
--     ce nu se scrie în telemetrie rămâne aici (L12);
--   * trigger-ul trg_telemetrie_evogps_legare (BEFORE INSERT / UPDATE pe logistica_telemetrie_zilnica, doar sursa 'evogps', SECURITY DEFINER
--     ca să scrie jurnalul pe care clienții nu-l pot scrie): utilajul rândului = utilajul legăturii trackerului în ziua rândului, ORICE ar fi
--     trimis importul (L07: aceeași regulă pentru funcția de mail, ecran și PATCH direct). Tracker nelegat → rândul NU se scrie în telemetrie,
--     rămâne „de legat” în jurnal. UPDATE pe un rând EvoGPS fără legătură = refuz; un UPDATE legat devine versiunea curentă a zilei în jurnal;
--     schimbarea sursei spre / dinspre 'evogps' = refuz. Înaintea ei, trg_telemetrie_evogps_drept (INVOKER) cere dreptul de import al
--     telemetriei (aceeași regulă ca politicile INSERT / UPDATE), ca nimeni fără drept să nu lase primiri; un advisory pe (tracker, zi)
--     serializează importurile concurente ale aceleiași zile (r2, review Jakarinos);
--   * public.fn_evogps_legatura_adauga / fn_evogps_legatura_inchide (DEFINER, doar authenticated, dreptul = public.fn_fleetlink_drept:
--     owner sau admin pe logistica / logistica.active, identitatea din auth.uid(), L08): legarea scrie și zilele „de legat” ale perioadei în
--     telemetrie (aceeași cale ca importul, prin trigger), atomic (L02); închiderea / anularea pune zilele scoase din perioadă înapoi „de legat”;
--   * public.fn_evogps_zile_ambigue(tracker): zilele în care numele a avut două conținute diferite (în jurnal sau în istoricul de telemetrie, pe
--     utilaje diferite) — legarea pe o perioadă cu asemenea zile se refuză (nume comun: se redenumește trackerul în EvoGPS);
--   * public.v_evogps_trackere (security_invoker): lista pentru ecran (legătura de azi, zilele de legat, zilele cu nume comun);
--   * v_active_km_ore_bord (20270306a): un rând EvoGPS e „sigur” DOAR dacă trackerul lui (numele exact) e legat de utilajul rândului în ziua
--     rândului și ziua nu e „nume_dublu” — în locul vechii reguli (alias evogps_alias / nume pe un singur utilaj / potrivire ne-„fuzzy”).
--     Aceleași coloane; v_active_km_ore citește automat noua valoare. evogps_alias rămâne neatins (îl citește încă funcția de mail).
-- Ce NU face: nicio legare și nicio corectură de date (propunerea de legare e o listă separată, pentru om); istoricul de telemetrie nu se
--   mută și nu se șterge (rândurile vechi puse pe ghicite rămân, dar nu mai contează la parcurs decât dacă o legare le confirmă).
-- Ordinea lock-urilor (L06), aceeași pe toate căile:
--   importul (trigger-ul):  primiri ROW EXCLUSIVE → tracker (citire / rând nou) → legătura (citire) → rândurile primirilor zilei → rândul de
--                           telemetrie → utilajul (trigger-ul AFTER existent, ore_actuale_evogps);
--   RPC-urile:              primiri SHARE ROW EXCLUSIVE (serializează cu importurile: nicio primire nu rămâne „de legat” lângă o legare
--                           nou-făcută) → tracker → legătura (FOR UPDATE / INSERT) → rândurile primirilor → telemetria → utilajul.
--   Migrarea:               v_active_km_ore_bord (ALTER VIEW … OWNER = ACCESS EXCLUSIVE doar pe view) → telemetria (SHARE ROW EXCLUSIVE, pentru
--                           trigger + index) → logistica_active (SHARE ROW EXCLUSIVE, FK-ul legăturilor). Importul ia telemetria înaintea activului.
-- Fișa de securitate: nu citește conținut extern în afara rândurilor pe care importurile le scriau deja; nu trimite nimic; nu atinge bani /
--   drepturi; trigger-ul scrie doar jurnalul primirilor și trackerele (nume); RPC-urile cer owner / admin logistică și scriu legături + aceleași
--   rânduri de telemetrie pe care le-ar fi scris importul.
-- Preflight (sub lock): 20270306a aplicată (md5 v_active_km_ore_bord d001fdd1996455b4993bc4a6fe606438, coloanele, dependentul
--   v_active_km_ore), 20270302a aplicată (fn_fleetlink_drept: md5 22e56d677d71de3d05526980dbd9dd20, DEFINER, postgres; trigger-ul gărzii
--   FleetLink), coloanele telemetriei (forma din dump-ul clonei 177), exact cele 3 trigger-e de pe telemetrie și corpurile funcțiilor lor
--   (garda FleetLink, funcția de ore de la 20270306a md5 5a1a01c4976c89ada70366501d94572d), politicile telemetriei (amprentă), UNIQUE
--   (asset_id, data, sursa), istoricul fără chei legatura_id / primire_id, obiectele noi lipsesc.
-- Revenire: supabase/revenire/20270306c_logistica_evogps_legare_ROLLBACK.sql (refuză dacă există vreo legătură sau vreo primire; numele de
--   trackere sunt doar o listă, refăcută la reaplicare).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306c_logistica_evogps_legare:' || txid_current() THEN
    RAISE EXCEPTION '20270306c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270306c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306c: necesita READ COMMITTED';
  END IF;
  -- lock-urile nu stau la coadă în spatele unor tranzacții lungi (ar bloca importurile / ecranele de service)
  PERFORM set_config('lock_timeout', '2000ms', true);
  -- deparsarea view-urilor / trigger-elor depinde de search_path: fix, ca textul comparat să fie cel calculat
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $garda$;

DO $stare$ BEGIN
  IF to_regclass('public.logistica_evogps_trackere') IS NOT NULL OR to_regclass('public.logistica_evogps_legaturi') IS NOT NULL
     OR to_regclass('public.logistica_evogps_primiri') IS NOT NULL OR to_regclass('public.v_evogps_trackere') IS NOT NULL
     OR to_regclass('public.idx_telemetrie_evogps_nume') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_evogps%' OR p.proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma'))) THEN
    RAISE EXCEPTION '20270306c: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.v_active_km_ore_bord') IS NULL OR to_regclass('public.v_active_km_ore') IS NULL OR to_regclass('public.logistica_active') IS NULL
     OR to_regclass('public.logistica_telemetrie_zilnica') IS NULL OR to_regprocedure('public.fn_km_ore_praguri()') IS NULL
     OR to_regprocedure('public.fn_fleetlink_drept(uuid)') IS NULL OR to_regprocedure('public.fn_telemetrie_fleetlink_garda()') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270306c: lipsesc obiectele de baza (20270306a / 20270302a aplicate?)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore_bord'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270306c: v_active_km_ore_bord nu e un view al lui postgres';
  END IF;
END $stare$;

-- lock-urile ÎNAINTEA verificărilor (L14): view-ul (ALTER … OWNER TO proprietarul actual, verificat: nu schimbă nimic, ia ACCESS EXCLUSIVE doar pe
-- view), telemetria (trigger + index nou), activul (FK nou spre el).
ALTER VIEW public.v_active_km_ore_bord OWNER TO postgres;
LOCK TABLE public.logistica_telemetrie_zilnica IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM 'd001fdd1996455b4993bc4a6fe606438' THEN
    RAISE EXCEPTION '20270306c: definitia v_active_km_ore_bord nu e cea pusa de 20270306a (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true));
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = 'public.v_active_km_ore_bord'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'activ_id:integer,tip:text,bord_val:numeric,bord_data:date,bord_sursa:text,bord_sursa_id:bigint,parcurs_evogps:numeric,'
       || 'zile_evogps:bigint,randuri_evogps_nesigure:bigint,citiri_respinse:bigint,valoare_curenta:numeric'
     OR (SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-')
           FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
          WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore_bord'::regclass AND r.ev_class <> 'public.v_active_km_ore_bord'::regclass)
        IS DISTINCT FROM 'v_active_km_ore' THEN
    RAISE EXCEPTION '20270306c: coloanele / dependentii v_active_km_ore_bord nu sunt cei pusi de 20270306a — nimic schimbat';
  END IF;
  -- dreptul folosit de RPC-uri: regula revizuită în 20270302a (owner sau admin pe logistica / logistica.active), neschimbată
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_fleetlink_drept(uuid)'::regprocedure AND p.prosecdef AND p.provolatile = 's'
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'boolean'::regtype AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '22e56d677d71de3d05526980dbd9dd20') THEN
    RAISE EXCEPTION '20270306c: fn_fleetlink_drept nu e cea revizuita — nimic schimbat';
  END IF;
  -- toate coloanele telemetriei (reluarea zilelor „de legat” le scrie pe toate): forma din dump-ul clonei 177
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_telemetrie_zilnica'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'asset_id:integer:true,consum_total_normat_l:numeric(8,2):false,created_at:timestamp with time zone:false,created_by:uuid:false,'
       || 'data:date:true,id:bigint:true,km_sfarsit_zi:numeric(12,2):false,ora_inceput:time without time zone:false,ora_sfarsit:time without time zone:false,'
       || 'ore_motor_secunde:integer:false,raw_data:jsonb:false,sursa:text:true,timp_miscare_secunde:integer:false,timp_stationare_secunde:integer:false,'
       || 'timp_total_secunde:integer:false,total_km_zi:numeric(10,2):false,viteza_maxima_kmh:integer:false' THEN
    RAISE EXCEPTION '20270306c: coloanele logistica_telemetrie_zilnica nu au forma asteptata — nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_telemetrie_zilnica'::regclass AND k.conname = 'uq_telemetrie_asset_data_sursa'
                   AND k.contype = 'u' AND pg_get_constraintdef(k.oid) = 'UNIQUE (asset_id, data, sursa)')
     OR (SELECT a.atttypid FROM pg_attribute a WHERE a.attrelid = 'public.logistica_active'::regclass AND a.attname = 'id') IS DISTINCT FROM 'integer'::regtype THEN
    RAISE EXCEPTION '20270306c: UNIQUE (asset_id, data, sursa) sau logistica_active.id nu au forma asteptata — nimic schimbat';
  END IF;
  -- trigger-ele de pe telemetrie: exact cele 3 de după 20270302a (garda FleetLink + cele două de ore), toate activate
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'CREATE TRIGGER trg_telemetrie_fleetlink_garda BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_fleetlink_garda()'
       || ' | CREATE TRIGGER trg_telemetrie_update_km_actuali AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
       || ' | CREATE TRIGGER trg_update_km_actuali_din_telemetrie AFTER INSERT OR UPDATE OF km_sfarsit_zi, ore_motor_secunde ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal AND t.tgenabled <> 'O') THEN
    RAISE EXCEPTION '20270306c: trigger-ele de pe logistica_telemetrie_zilnica nu sunt cele revizuite — nimic schimbat';
  END IF;
  -- corpurile funcțiilor acelor trigger-e (L15): garda FleetLink de la 20270302a (INVOKER) și funcția de ore de la 20270306a (DEFINER, nu mai scrie km)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_telemetrie_fleetlink_garda()'::regprocedure AND NOT p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '6867a8b98f79dd3a8c64b1aa7245a604')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '5a1a01c4976c89ada70366501d94572d') THEN
    RAISE EXCEPTION '20270306c: functiile trigger-elor de pe telemetrie nu sunt cele revizuite — nimic schimbat';
  END IF;
  -- politicile telemetriei (fn_telemetrie_evogps_drept reproduce EXACT regula INSERT / UPDATE): amprenta tuturor politicilor de pe tabel
  IF (SELECT md5(string_agg(p.policyname || ':' || p.cmd || ':' || p.permissive || ':' || array_to_string(p.roles, ';') || ':' || coalesce(p.qual, '-')
                            || ':' || coalesce(p.with_check, '-'), ' | ' ORDER BY p.policyname))
        FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'logistica_telemetrie_zilnica') IS DISTINCT FROM '3cf9566da5d160c126f7611c2166ca9e' THEN
    RAISE EXCEPTION '20270306c: politicile logistica_telemetrie_zilnica nu sunt cele revizuite — nimic schimbat';
  END IF;
  -- ștampilele serverului (legatura_id / primire_id) nu există în istoric: zilele ambigue deosebesc după ele rândurile scrise prin poartă
  IF EXISTS (SELECT 1 FROM public.logistica_telemetrie_zilnica t WHERE t.sursa = 'evogps' AND jsonb_typeof(t.raw_data) = 'object'
               AND (t.raw_data ? 'legatura_id' OR t.raw_data ? 'primire_id')) THEN
    RAISE EXCEPTION '20270306c: istoricul EvoGPS are deja chei legatura_id / primire_id — nimic schimbat';
  END IF;
END $pre$;

-- ─── 1. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.logistica_evogps_trackere (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nume text NOT NULL,                          -- numele EXACT din fișierul EvoGPS (fără nicio normalizare)
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_evogps_trackere_nume_uq UNIQUE (nume),
  CONSTRAINT logistica_evogps_trackere_nume_ck CHECK (nume ~ '[^[:space:]]' AND length(nume) <= 500)
);
COMMENT ON TABLE public.logistica_evogps_trackere IS '20270306c: trackerele EvoGPS, după numele EXACT din fișier (cheia legării). Scrise doar de trigger-ul de import și de RPC-ul de legare.';

CREATE TABLE public.logistica_evogps_legaturi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheie uuid NOT NULL,                         -- cheia intenției (ecranul o generează o dată și o refolosește la reîncercare, L04)
  amprenta_cerere text NOT NULL,               -- md5 pe cererea INIȚIALĂ (tracker, utilaj, de la, până la, dovadă, autor): neschimbat la închidere / anulare
  tracker_id bigint NOT NULL REFERENCES public.logistica_evogps_trackere(id),
  asset_id integer NOT NULL REFERENCES public.logistica_active(id),
  valabil_de_la date NOT NULL,
  valabil_pana_la date,                        -- inclusiv; NULL = deschisă
  dovada text NOT NULL,
  creata_de uuid NOT NULL,
  creata_la timestamptz NOT NULL DEFAULT now(),
  inchisa_de uuid,
  inchisa_la timestamptz,
  anulata_de uuid,
  anulata_la timestamptz,
  motiv_anulare text,
  CONSTRAINT logistica_evogps_legaturi_cheie_uq UNIQUE (cheie),
  CONSTRAINT logistica_evogps_legaturi_perioada_ck CHECK (valabil_pana_la IS NULL OR valabil_pana_la >= valabil_de_la),
  CONSTRAINT logistica_evogps_legaturi_dovada_ck CHECK (length(btrim(dovada)) BETWEEN 3 AND 1000),
  CONSTRAINT logistica_evogps_legaturi_inchisa_ck CHECK ((inchisa_la IS NULL) = (inchisa_de IS NULL) AND (inchisa_la IS NULL OR valabil_pana_la IS NOT NULL)),
  CONSTRAINT logistica_evogps_legaturi_anulata_ck CHECK ((anulata_la IS NULL) = (anulata_de IS NULL) AND (anulata_la IS NULL) = (motiv_anulare IS NULL)
    AND (motiv_anulare IS NULL OR length(btrim(motiv_anulare)) BETWEEN 3 AND 1000)),
  -- un tracker = un singur utilaj într-o zi; un utilaj = un singur tracker într-o zi (doar legăturile neanulate). Intervale pe ambele chei:
  -- int8range / int4range pe id, ca să nu fie nevoie de btree_gist.
  CONSTRAINT logistica_evogps_legaturi_tracker_excl EXCLUDE USING gist (int8range(tracker_id, tracker_id, '[]') WITH &&,
    daterange(valabil_de_la, valabil_pana_la, '[]') WITH &&) WHERE (anulata_la IS NULL),
  CONSTRAINT logistica_evogps_legaturi_activ_excl EXCLUDE USING gist (int4range(asset_id, asset_id, '[]') WITH &&,
    daterange(valabil_de_la, valabil_pana_la, '[]') WITH &&) WHERE (anulata_la IS NULL)
);
CREATE INDEX idx_evogps_legaturi_tracker ON public.logistica_evogps_legaturi (tracker_id);
CREATE INDEX idx_evogps_legaturi_activ ON public.logistica_evogps_legaturi (asset_id);
COMMENT ON TABLE public.logistica_evogps_legaturi IS '20270306c: tracker EvoGPS → utilaj pe o perioadă (zile, capete incluse), cu dovada. Se scrie doar prin fn_evogps_legatura_adauga / fn_evogps_legatura_inchide.';

CREATE TABLE public.logistica_evogps_primiri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tracker_id bigint REFERENCES public.logistica_evogps_trackere(id),   -- NULL doar pentru rândurile fără nume de tracker
  data date NOT NULL,
  amprenta text NOT NULL,                      -- public.fn_evogps_amprenta(randul)
  randul jsonb NOT NULL,                       -- rândul de telemetrie așa cum l-a trimis importul (fără id), pentru reluare
  asset_import integer,                        -- utilajul ales de import (informativ; NU decide nimic)
  stare text NOT NULL,
  legatura_id bigint REFERENCES public.logistica_evogps_legaturi(id),
  ultim_import_tx bigint NOT NULL,             -- tranzacția ultimei primiri (două conținute diferite în aceeași tranzacție = nume dublu)
  prima_primire timestamptz NOT NULL DEFAULT now(),
  ultima_primire timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_evogps_primiri_uq UNIQUE NULLS NOT DISTINCT (tracker_id, data, amprenta),
  CONSTRAINT logistica_evogps_primiri_stare_ck CHECK (stare IN ('legat', 'nescrisa', 'de_legat', 'inlocuita', 'nume_dublu', 'fara_nume')),
  CONSTRAINT logistica_evogps_primiri_legatura_ck CHECK (CASE stare WHEN 'legat' THEN legatura_id IS NOT NULL WHEN 'nescrisa' THEN legatura_id IS NOT NULL WHEN 'inlocuita' THEN true ELSE legatura_id IS NULL END),
  CONSTRAINT logistica_evogps_primiri_fara_nume_ck CHECK ((tracker_id IS NULL) = (stare = 'fara_nume')),
  CONSTRAINT logistica_evogps_primiri_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  CONSTRAINT logistica_evogps_primiri_randul_ck CHECK (jsonb_typeof(randul) = 'object')
);
CREATE INDEX idx_evogps_primiri_legatura ON public.logistica_evogps_primiri (legatura_id) WHERE legatura_id IS NOT NULL;
CREATE INDEX idx_evogps_primiri_stare ON public.logistica_evogps_primiri (tracker_id, stare, data);
COMMENT ON TABLE public.logistica_evogps_primiri IS '20270306c: jurnalul primirilor EvoGPS (tracker + zi + conținut) și ce s-a întâmplat cu fiecare: legat / de_legat / inlocuita / nume_dublu / fara_nume. Scris doar de trigger-ul de import și de RPC-urile de legare.';

-- căutarea rândurilor unui nume de tracker (zilele ambigue, citirea „sigur”)
CREATE INDEX idx_telemetrie_evogps_nume ON public.logistica_telemetrie_zilnica ((raw_data ->> 'evogps_name'), data) WHERE sursa = 'evogps';

-- completarea listei: numele de trackere din istoricul de telemetrie (DOAR numele, ca lista „de legat” să le arate cu zilele lor cu nume comun;
-- nicio legare, nicio mutare de rânduri). Telemetria e sub lock (SHARE ROW EXCLUSIVE), deci lista e completă la COMMIT.
INSERT INTO public.logistica_evogps_trackere (nume)
SELECT DISTINCT t.raw_data ->> 'evogps_name'
  FROM public.logistica_telemetrie_zilnica t
 WHERE t.sursa = 'evogps' AND jsonb_typeof(t.raw_data) = 'object' AND (t.raw_data ->> 'evogps_name') ~ '[^[:space:]]'
   AND length(t.raw_data ->> 'evogps_name') <= 500
 ORDER BY 1;

-- RLS: citire pentru orice cont logat (ca telemetria); NICIO scriere directă (doar trigger-ul și RPC-urile, ca proprietar)
ALTER TABLE public.logistica_evogps_trackere ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_evogps_legaturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_evogps_primiri ENABLE ROW LEVEL SECURITY;
CREATE POLICY logistica_evogps_trackere_select ON public.logistica_evogps_trackere FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY logistica_evogps_legaturi_select ON public.logistica_evogps_legaturi FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY logistica_evogps_primiri_select ON public.logistica_evogps_primiri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
-- drepturile implicite ale schemei (ALTER DEFAULT PRIVILEGES) dau tot rolurilor API: se scot toate, apoi doar citire
REVOKE ALL ON TABLE public.logistica_evogps_trackere, public.logistica_evogps_legaturi, public.logistica_evogps_primiri FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.logistica_evogps_trackere, public.logistica_evogps_legaturi, public.logistica_evogps_primiri TO authenticated, service_role;
REVOKE ALL ON SEQUENCE public.logistica_evogps_trackere_id_seq, public.logistica_evogps_legaturi_id_seq, public.logistica_evogps_primiri_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

-- ─── 2. Funcțiile ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Amprenta conținutului unei zile: md5 pe rândul de telemetrie fără id, utilaj, raw_data (numele fișierului, momentul importului) și
-- created_*. jsonb are forma canonică (cheile ordonate, numerele cu scala coloanei), deci același conținut retrimis = aceeași amprentă.
CREATE FUNCTION public.fn_evogps_amprenta(p_rand jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT md5((p_rand - ARRAY['id', 'asset_id', 'raw_data', 'created_at', 'created_by'])::text)
$fn$;

-- Zilele în care un nume de tracker a avut două conținute diferite: în jurnal (nume_dublu) sau în istoricul de DINAINTEA porții (același nume,
-- aceeași zi, utilaje diferite, conținut diferit = două trackere cu același nume; același conținut pe două utilaje = un singur tracker importat
-- de două ori, nu e dovadă). Rândurile scrise prin poartă (raw_data cu legatura_id, pus de server) NU sunt dovadă: o zi reluată pe alt utilaj
-- după anulare / închidere și apoi corectată de un import lasă două versiuni pe două utilaje fără să existe două trackere; dublurile de după
-- poartă le prinde jurnalul. Preflight-ul verifică că istoricul nu are deja cheia legatura_id. O singură definiție (L19): o folosesc RPC-ul de
-- legare și v_evogps_trackere.
CREATE FUNCTION public.fn_evogps_zile_ambigue(p_tracker_id bigint) RETURNS TABLE (zi date)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT DISTINCT z.data
    FROM (SELECT p.data FROM public.logistica_evogps_primiri p WHERE p.tracker_id = p_tracker_id AND p.stare = 'nume_dublu'
          UNION ALL
          SELECT t1.data
            FROM public.logistica_evogps_trackere k
            JOIN public.logistica_telemetrie_zilnica t1 ON t1.sursa = 'evogps' AND (t1.raw_data ->> 'evogps_name') = k.nume
            JOIN public.logistica_telemetrie_zilnica t2 ON t2.sursa = 'evogps' AND (t2.raw_data ->> 'evogps_name') = k.nume
                                                    AND t2.data = t1.data AND t2.asset_id > t1.asset_id
           WHERE k.id = p_tracker_id
             AND (t1.raw_data ->> 'legatura_id') IS NULL AND (t2.raw_data ->> 'legatura_id') IS NULL
             AND public.fn_evogps_amprenta(to_jsonb(t1)) IS DISTINCT FROM public.fn_evogps_amprenta(to_jsonb(t2))) z
$fn$;

-- Dreptul de import, ÎNAINTEA oricărei scrieri în jurnal (L07): SECURITY INVOKER, deci current_user = rolul care scrie rândul (authenticated /
-- service_role din PostgREST; postgres doar în RPC-urile DEFINER ale migrării și în livrări). Regula = EXACT politicile INSERT / UPDATE ale
-- telemetriei (owner / superadmin / admin_logistica; textul lor e verificat în preflight): un cont care nu poate scrie telemetria nu poate lăsa
-- nici primiri (o primire „de legat” n-ar mai trece prin politica telemetriei, pentru că rândul nu se scrie). Se numește astfel încât să ruleze
-- înaintea porții (trigger-ele BEFORE rulează în ordinea numelui).
CREATE FUNCTION public.fn_telemetrie_evogps_drept() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (NEW.sursa = 'evogps' OR (TG_OP = 'UPDATE' AND OLD.sursa = 'evogps'))
     AND current_user NOT IN ('postgres', 'service_role')
     AND NOT EXISTS (SELECT 1 FROM public.profiles p
                      WHERE p.id = auth.uid() AND (p.is_owner = true OR p.role = ANY (ARRAY['superadmin'::text, 'admin_logistica'::text]))) THEN
    RAISE EXCEPTION 'EVOGPS_FARA_DREPT_IMPORT' USING ERRCODE = '42501', HINT = 'Doar owner-ul, superadmin sau admin_logistica importă telemetria EvoGPS.';
  END IF;
  RETURN NEW;
END $fn$;

-- Poarta importului (BEFORE INSERT / UPDATE pe telemetrie, după trigger-ul dreptului). DEFINER: scrie jurnalul primirilor și trackerele, pe care
-- clienții nu le pot scrie. Nu folosește identitatea apelantului (L08; dreptul l-a verificat trigger-ul de mai sus): decide doar după numele
-- trackerului, ziua rândului și legături.
-- Ordinea lock-urilor (L06):
--   INSERT (importul; și faza INSERT a unui upsert): jurnal ROW EXCLUSIVE → tracker (citire / rând nou) → advisory (tracker, zi) → legătura
--     (citire) → primirile zilei → rândul de telemetrie (după trigger) → utilajul (trigger-ul AFTER existent) → primirile zilei (confirmarea AFTER).
--   UPDATE: rândul de telemetrie e DEJA blocat de PostgreSQL înaintea trigger-ului, deci tot ce urmează se ia FĂRĂ AȘTEPTARE: jurnalul NOWAIT
--     (o legare în curs ține SHARE ROW EXCLUSIVE și ar putea aștepta exact acest rând) și advisory-ul (tracker, zi) cu pg_try_advisory_xact_lock
--     (un upsert concurent al aceleiași zile îl ține și așteaptă exact acest rând). Ocupat = eroare 55P03 imediată, nimic scris, se reîncearcă;
--     nu există așteptare circulară (r3 P1-1). În faza UPDATE a unui upsert ambele sunt deja ale tranzacției (faza INSERT), deci nu pică.
-- Advisory-ul (tracker, zi) serializează două importuri concurente ale aceleiași zile: al doilea vede primirea primului (după COMMIT) și o
-- înlocuiește, deci rămâne o singură versiune curentă pe zi.
-- Stări (r3 P1-2): poarta (BEFORE) NU marchează „legat”: pentru un tracker legat lasă primirea „nescrisa” (cu legătura), ștampilează rândul cu
-- primire_id și îl trimite spre scriere. Doar trigger-ul AFTER (fn_telemetrie_evogps_confirma), care rulează NUMAI dacă rândul chiar s-a scris,
-- o trece în „legat” și înlocuiește celelalte versiuni ale zilei. Un INSERT … ON CONFLICT DO NOTHING / DO UPDATE … WHERE false care nu scrie
-- lasă primirea „nescrisa”, iar versiunea scrisă înainte rămâne cea curentă (ca în telemetrie).
CREATE FUNCTION public.fn_telemetrie_evogps_legare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_nume text; v_tid bigint; v_leg bigint; v_activ integer; v_tx bigint; v_rand jsonb; v_amp text; v_pid bigint; v_stare text;
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.sursa = 'evogps') IS DISTINCT FROM (NEW.sursa = 'evogps') THEN
    RAISE EXCEPTION 'EVOGPS_SURSA_SCHIMBATA' USING ERRCODE = '42501', HINT = 'Sursa unui rând de telemetrie nu se schimbă spre / dinspre EvoGPS.';
  END IF;
  IF NEW.sursa IS DISTINCT FROM 'evogps' THEN
    RETURN NEW;
  END IF;
  -- serializare cu legările (RPC-urile iau SHARE ROW EXCLUSIVE): legătura citită mai jos e cea de după orice legare terminată
  IF TG_OP = 'INSERT' THEN
    LOCK TABLE public.logistica_evogps_primiri IN ROW EXCLUSIVE MODE;
  ELSE
    LOCK TABLE public.logistica_evogps_primiri IN ROW EXCLUSIVE MODE NOWAIT;
  END IF;
  v_tx := txid_current();
  v_nume := CASE WHEN jsonb_typeof(NEW.raw_data) = 'object' THEN NEW.raw_data ->> 'evogps_name' END;
  IF v_nume IS NOT NULL AND v_nume !~ '[^[:space:]]' THEN
    v_nume := NULL;
  END IF;
  IF v_nume IS NOT NULL THEN
    SELECT k.id INTO v_tid FROM public.logistica_evogps_trackere k WHERE k.nume = v_nume;
    IF v_tid IS NULL THEN
      INSERT INTO public.logistica_evogps_trackere (nume) VALUES (v_nume) ON CONFLICT (nume) DO NOTHING RETURNING id INTO v_tid;
      IF v_tid IS NULL THEN
        SELECT k.id INTO v_tid FROM public.logistica_evogps_trackere k WHERE k.nume = v_nume;
      END IF;
    END IF;
    IF TG_OP = 'INSERT' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('logistica_evogps_primiri:' || v_tid::text || ':' || NEW.data::text, 0));
    ELSIF NOT pg_try_advisory_xact_lock(hashtextextended('logistica_evogps_primiri:' || v_tid::text || ':' || NEW.data::text, 0)) THEN
      RAISE EXCEPTION 'EVOGPS_ZI_OCUPATA' USING ERRCODE = '55P03', HINT = 'Ziua e scrisă chiar acum de un import; reîncearcă.';
    END IF;
    SELECT l.id, l.asset_id INTO v_leg, v_activ
      FROM public.logistica_evogps_legaturi l
     WHERE l.tracker_id = v_tid AND l.anulata_la IS NULL AND l.valabil_de_la <= NEW.data
       AND (l.valabil_pana_la IS NULL OR NEW.data <= l.valabil_pana_la);
  END IF;
  -- rândul de reluat = rândul fără id și fără ștampilele serverului (legatura_id / primire_id se pun doar aici, nu se preiau de la client)
  v_rand := (to_jsonb(NEW) - 'id') || jsonb_build_object('raw_data', CASE WHEN jsonb_typeof(NEW.raw_data) = 'object'
                                                                      THEN NEW.raw_data - 'legatura_id' - 'primire_id' ELSE NEW.raw_data END);
  v_amp := public.fn_evogps_amprenta(v_rand);

  IF TG_OP = 'UPDATE' THEN
    -- un rând EvoGPS rămâne doar pe utilajul legăturii trackerului lui; fără legătură nu se modifică (nimic nu se mută pe ghicite)
    -- identitatea zilei (trackerul + ziua) nu se schimbă prin UPDATE direct: altfel jurnalul ar păstra și ziua veche ca versiune curentă și o
    -- relegare ar relua-o de două ori (r2 P1-1). O zi greșită se corectează prin import, nu prin mutarea rândului. Singura excepție: faza UPDATE
    -- a unui upsert de import care suprascrie, pe utilajul legăturii, un rând vechi al ALTUI nume (aceeași zi): faza INSERT a aceleiași
    -- tranzacții tocmai a jurnalizat ziua noului tracker („nescrisa”, pe această legătură; ziua nu se poate schimba într-un upsert: e în cheie).
    IF NEW.data IS DISTINCT FROM OLD.data
       OR ((CASE WHEN jsonb_typeof(OLD.raw_data) = 'object' THEN OLD.raw_data ->> 'evogps_name' END) IS DISTINCT FROM v_nume
           AND NOT EXISTS (SELECT 1 FROM public.logistica_evogps_primiri q WHERE q.tracker_id = v_tid AND q.data = NEW.data
                             AND q.ultim_import_tx = v_tx AND q.stare = 'nescrisa' AND q.legatura_id IS NOT DISTINCT FROM v_leg)) THEN
      RAISE EXCEPTION 'EVOGPS_CHEIE_SCHIMBATA' USING ERRCODE = '42501', HINT = 'Ziua și trackerul unui rând EvoGPS nu se schimbă; se reimportă ziua corectă.';
    END IF;
    IF v_leg IS NULL THEN
      RAISE EXCEPTION 'EVOGPS_TRACKER_NELEGAT' USING ERRCODE = '23514', HINT = 'Trackerul EvoGPS al rândului nu e legat de niciun utilaj în ziua rândului.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.logistica_evogps_primiri q WHERE q.tracker_id = v_tid AND q.data = NEW.data AND q.stare = 'nume_dublu') THEN
      RAISE EXCEPTION 'EVOGPS_ZI_NUME_DUBLU' USING ERRCODE = '23514', HINT = 'Ziua e a mai multor trackere cu același nume; nu se modifică.';
    END IF;
    -- conținutul rezultat (după SET) se jurnalizează „nescrisa”; trigger-ul AFTER îl face versiunea curentă după scriere
    INSERT INTO public.logistica_evogps_primiri AS p (tracker_id, data, amprenta, randul, asset_import, stare, legatura_id, ultim_import_tx)
    VALUES (v_tid, NEW.data, v_amp, v_rand, NEW.asset_id, 'nescrisa', v_leg, v_tx)
    ON CONFLICT (tracker_id, data, amprenta) DO UPDATE
       SET randul = EXCLUDED.randul, asset_import = EXCLUDED.asset_import, ultim_import_tx = EXCLUDED.ultim_import_tx, ultima_primire = now(),
           stare = CASE WHEN p.stare = 'legat' AND p.legatura_id = EXCLUDED.legatura_id THEN 'legat' ELSE 'nescrisa' END,
           legatura_id = EXCLUDED.legatura_id
    RETURNING p.id INTO v_pid;
    NEW.asset_id := v_activ;
    NEW.raw_data := (v_rand -> 'raw_data') || jsonb_build_object('legatura_id', v_leg, 'primire_id', v_pid);
    RETURN NEW;
  END IF;

  -- INSERT: primirea intră în jurnal (o dată pe conținut; aceeași zi retrimisă identic = aceeași primire)
  INSERT INTO public.logistica_evogps_primiri AS p (tracker_id, data, amprenta, randul, asset_import, stare, ultim_import_tx)
  VALUES (v_tid, NEW.data, v_amp, v_rand, NEW.asset_id, CASE WHEN v_tid IS NULL THEN 'fara_nume' ELSE 'de_legat' END, v_tx)
  ON CONFLICT (tracker_id, data, amprenta) DO UPDATE
     SET randul = EXCLUDED.randul, asset_import = EXCLUDED.asset_import, ultim_import_tx = EXCLUDED.ultim_import_tx, ultima_primire = now()
  RETURNING p.id, p.stare INTO v_pid, v_stare;
  IF v_tid IS NULL THEN
    RETURN NULL;                               -- fără nume de tracker: rămâne în jurnal („fara_nume”), nu se scrie
  END IF;
  -- nume comun: ziua e deja marcată, sau în ACEST import a venit alt conținut pentru aceeași zi și același nume
  IF v_stare = 'nume_dublu'
     OR EXISTS (SELECT 1 FROM public.logistica_evogps_primiri q
                 WHERE q.tracker_id = v_tid AND q.data = NEW.data AND q.id <> v_pid
                   AND (q.stare = 'nume_dublu' OR (q.ultim_import_tx = v_tx AND q.stare <> 'inlocuita'))) THEN
    UPDATE public.logistica_evogps_primiri q SET stare = 'nume_dublu', legatura_id = NULL
     WHERE q.tracker_id = v_tid AND q.data = NEW.data AND q.stare <> 'inlocuita';
    RETURN NULL;
  END IF;
  IF v_leg IS NULL THEN
    -- tracker nelegat în ziua rândului: „de legat”, nu se scrie pe niciun utilaj; versiunile vechi nescrise ale zilei → înlocuite
    UPDATE public.logistica_evogps_primiri q SET stare = 'inlocuita'
     WHERE q.tracker_id = v_tid AND q.data = NEW.data AND q.id <> v_pid AND q.stare IN ('de_legat', 'nescrisa');
    UPDATE public.logistica_evogps_primiri q SET stare = 'de_legat', legatura_id = NULL WHERE q.id = v_pid;
    RETURN NULL;
  END IF;
  -- legat: „nescrisa” până la scriere (confirmarea o face trigger-ul AFTER); o primire deja „legat” pe aceeași legătură (retrimitere identică)
  -- rămâne așa
  UPDATE public.logistica_evogps_primiri q
     SET stare = CASE WHEN q.stare = 'legat' AND q.legatura_id = v_leg THEN 'legat' ELSE 'nescrisa' END, legatura_id = v_leg
   WHERE q.id = v_pid;
  NEW.asset_id := v_activ;                     -- utilajul LEGĂTURII, orice ar fi ales importul
  NEW.raw_data := (v_rand -> 'raw_data') || jsonb_build_object('legatura_id', v_leg, 'primire_id', v_pid);
  RETURN NEW;
END $fn$;

-- Confirmarea (AFTER INSERT / UPDATE, rulează DOAR pentru rândurile scrise efectiv): primirea ștampilată de poartă devine versiunea curentă a
-- zilei („legat”), celelalte versiuni curente / nescrise ale zilei → „inlocuita”. primire_id / legatura_id din rând le-a pus poarta (cele venite
-- de la client sunt scoase acolo); primirea trebuie să fie a aceluiași tracker, aceleiași zile și aceleiași legături, altfel eroare.
-- Ordinea lock-urilor: rândul de telemetrie (deja scris) → primirile zilei (advisory-ul (tracker, zi) e deja al tranzacției).
CREATE FUNCTION public.fn_telemetrie_evogps_confirma() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_pid bigint; v_leg bigint; v_tid bigint; v_n integer;
BEGIN
  IF NEW.sursa IS DISTINCT FROM 'evogps' THEN
    RETURN NULL;
  END IF;
  v_pid := (NEW.raw_data ->> 'primire_id')::bigint;
  v_leg := (NEW.raw_data ->> 'legatura_id')::bigint;
  -- trigger-ele AFTER pe rând rulează la SFÂRȘITUL instrucțiunii: între timp un alt rând al aceleiași instrucțiuni (același nume, aceeași zi,
  -- alt conținut) poate fi marcat ziua „nume_dublu”. Atunci primirea rămâne „nume_dublu” (rândul scris nu contează la calcul).
  IF EXISTS (SELECT 1 FROM public.logistica_evogps_primiri p WHERE p.id = v_pid AND p.stare = 'nume_dublu') THEN
    RETURN NULL;
  END IF;
  SELECT p.tracker_id INTO v_tid FROM public.logistica_evogps_primiri p
    JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id
   WHERE p.id = v_pid AND p.data = NEW.data AND p.legatura_id = v_leg AND k.nume = (NEW.raw_data ->> 'evogps_name')
     AND p.stare IN ('nescrisa', 'legat');
  IF v_tid IS NULL THEN
    RAISE EXCEPTION 'EVOGPS_CONFIRMARE_FARA_PRIMIRE' USING ERRCODE = 'P0001', HINT = 'Rândul EvoGPS scris nu are primirea porții.';
  END IF;
  UPDATE public.logistica_evogps_primiri q SET stare = 'inlocuita'
   WHERE q.tracker_id = v_tid AND q.data = NEW.data AND q.id <> v_pid AND q.stare IN ('legat', 'de_legat', 'nescrisa');
  UPDATE public.logistica_evogps_primiri q SET stare = 'legat' WHERE q.id = v_pid;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'EVOGPS_CONFIRMARE_FARA_PRIMIRE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $fn$;

-- Legarea unui tracker de un utilaj pe o perioadă + scrierea zilelor „de legat” ale perioadei (ultima primire a fiecărei zile), atomic (L02).
-- Dreptul: owner sau admin pe logistica / logistica.active (fn_fleetlink_drept, aceeași regulă ca FleetLink), identitatea = auth.uid() (L08).
-- Idempotență (L04): cheia intenției; aceeași cheie + aceleași date = rezultatul de atunci; aceeași cheie + alte date = refuz.
-- Ordinea lock-urilor (L06): primiri SHARE ROW EXCLUSIVE → tracker → legătura nouă → primirile perioadei → telemetria (prin trigger) → utilajul.
CREATE FUNCTION public.fn_evogps_legatura_adauga(p_cheie uuid, p_tracker text, p_asset_id integer, p_de_la date, p_pana_la date, p_dovada text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_tid bigint; v_l public.logistica_evogps_legaturi%ROWTYPE; v_id bigint; v_n integer := 0;
  v_amb date; v_r record; v_cerere text;
BEGIN
  IF public.fn_fleetlink_drept(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'EVOGPS_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar owner-ul sau un administrator al Logisticii leagă trackerele.';
  END IF;
  IF p_cheie IS NULL OR p_tracker IS NULL OR p_tracker !~ '[^[:space:]]' OR length(p_tracker) > 500 OR p_asset_id IS NULL OR p_de_la IS NULL
     OR (p_pana_la IS NOT NULL AND p_pana_la < p_de_la) OR p_dovada IS NULL OR length(btrim(p_dovada)) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'EVOGPS_DATE_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Trackerul, utilajul, data de început și dovada (3–1000 de caractere) sunt obligatorii; sfârșitul nu e înaintea începutului.';
  END IF;
  -- amprenta cererii inițiale: o retrimitere identică e recunoscută și după ce legătura a fost închisă / anulată între timp
  v_cerere := md5(jsonb_build_array(p_tracker, p_asset_id, p_de_la, p_pana_la, p_dovada, v_uid)::text);
  LOCK TABLE public.logistica_evogps_primiri IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO v_l FROM public.logistica_evogps_legaturi l WHERE l.cheie = p_cheie;
  IF FOUND THEN
    IF v_l.amprenta_cerere = v_cerere THEN
      RETURN jsonb_build_object('legatura_id', v_l.id, 'reluate', 0, 'duplicat', true);
    END IF;
    RAISE EXCEPTION 'EVOGPS_CHEIE_REFOLOSITA' USING ERRCODE = 'PT409', HINT = 'Cererea a mai fost trimisă cu alte date; reîncarcă lista.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_active a WHERE a.id = p_asset_id) THEN
    RAISE EXCEPTION 'EVOGPS_ACTIV_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Utilajul ales nu există.';
  END IF;
  INSERT INTO public.logistica_evogps_trackere (nume) VALUES (p_tracker) ON CONFLICT (nume) DO NOTHING;
  SELECT k.id INTO v_tid FROM public.logistica_evogps_trackere k WHERE k.nume = p_tracker;
  -- numele a avut două conținute diferite în perioadă = două trackere cu același nume: nu se leagă (se redenumește în EvoGPS)
  SELECT max(z.zi) INTO v_amb FROM public.fn_evogps_zile_ambigue(v_tid) z WHERE z.zi >= p_de_la AND (p_pana_la IS NULL OR z.zi <= p_pana_la);
  IF v_amb IS NOT NULL THEN
    RAISE EXCEPTION 'EVOGPS_NUME_COMUN' USING ERRCODE = 'PT409',
      HINT = format('Numele e folosit de mai multe trackere (ultima zi cu două conținute: %s). Redenumiți trackerele în EvoGPS sau alegeți o perioadă după această zi.', v_amb);
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi l WHERE l.anulata_la IS NULL AND l.tracker_id = v_tid
               AND daterange(l.valabil_de_la, l.valabil_pana_la, '[]') && daterange(p_de_la, p_pana_la, '[]')) THEN
    RAISE EXCEPTION 'EVOGPS_SUPRAPUNERE_TRACKER' USING ERRCODE = 'PT409', HINT = 'Trackerul e deja legat în această perioadă; închide întâi legătura veche.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi l WHERE l.anulata_la IS NULL AND l.asset_id = p_asset_id
               AND daterange(l.valabil_de_la, l.valabil_pana_la, '[]') && daterange(p_de_la, p_pana_la, '[]')) THEN
    RAISE EXCEPTION 'EVOGPS_SUPRAPUNERE_ACTIV' USING ERRCODE = 'PT409', HINT = 'Utilajul are deja alt tracker în această perioadă; închide întâi legătura veche.';
  END IF;
  INSERT INTO public.logistica_evogps_legaturi (cheie, amprenta_cerere, tracker_id, asset_id, valabil_de_la, valabil_pana_la, dovada, creata_de)
  VALUES (p_cheie, v_cerere, v_tid, p_asset_id, p_de_la, p_pana_la, p_dovada, v_uid)
  RETURNING id INTO v_id;
  -- zilele „de legat” ale perioadei: ultima primire a fiecărei zile intră în telemetrie pe calea importului (trigger-ul o leagă și o marchează)
  FOR v_r IN
    SELECT DISTINCT ON (p.data) p.id, p.randul
      FROM public.logistica_evogps_primiri p
     WHERE p.tracker_id = v_tid AND p.stare = 'de_legat' AND p.data >= p_de_la AND (p_pana_la IS NULL OR p.data <= p_pana_la)
     ORDER BY p.data, p.ultima_primire DESC, p.id DESC
  LOOP
    INSERT INTO public.logistica_telemetrie_zilnica AS t (asset_id, data, ora_inceput, ora_sfarsit, timp_miscare_secunde, timp_stationare_secunde,
      timp_total_secunde, total_km_zi, km_sfarsit_zi, viteza_maxima_kmh, consum_total_normat_l, ore_motor_secunde, sursa, raw_data, created_by)
    SELECT p_asset_id, x.data, x.ora_inceput, x.ora_sfarsit, x.timp_miscare_secunde, x.timp_stationare_secunde,
           x.timp_total_secunde, x.total_km_zi, x.km_sfarsit_zi, x.viteza_maxima_kmh, x.consum_total_normat_l, x.ore_motor_secunde, 'evogps', x.raw_data, x.created_by
      FROM jsonb_populate_record(NULL::public.logistica_telemetrie_zilnica, v_r.randul) x
    ON CONFLICT (asset_id, data, sursa) DO UPDATE
       SET ora_inceput = EXCLUDED.ora_inceput, ora_sfarsit = EXCLUDED.ora_sfarsit, timp_miscare_secunde = EXCLUDED.timp_miscare_secunde,
           timp_stationare_secunde = EXCLUDED.timp_stationare_secunde, timp_total_secunde = EXCLUDED.timp_total_secunde,
           total_km_zi = EXCLUDED.total_km_zi, km_sfarsit_zi = EXCLUDED.km_sfarsit_zi, viteza_maxima_kmh = EXCLUDED.viteza_maxima_kmh,
           consum_total_normat_l = EXCLUDED.consum_total_normat_l, ore_motor_secunde = EXCLUDED.ore_motor_secunde,
           raw_data = EXCLUDED.raw_data, created_by = EXCLUDED.created_by;
    v_n := v_n + 1;
  END LOOP;
  -- postcondiție: nicio zi a perioadei nu a rămas „de legat”
  IF EXISTS (SELECT 1 FROM public.logistica_evogps_primiri p WHERE p.tracker_id = v_tid AND p.stare = 'de_legat'
               AND p.data >= p_de_la AND (p_pana_la IS NULL OR p.data <= p_pana_la)) THEN
    RAISE EXCEPTION 'EVOGPS_RELUARE_INCOMPLETA' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('legatura_id', v_id, 'reluate', v_n, 'duplicat', false);
END $fn$;

-- Închiderea (trackerul s-a mutat: ultima zi pe utilaj) sau anularea (legătură greșită) unei legături. CAS (L01): p_pana_la_citit = sfârșitul
-- văzut în ecran; altul acum = refuz (reîncarcă). Zilele scoase din perioadă (sau toate, la anulare) redevin „de legat”: o legare nouă le reia.
-- Rândurile deja scrise în telemetrie rămân (istoric), dar nu mai contează la parcurs (citirea „sigur” cere legătura neanulată pe ziua lor).
-- Ordinea lock-urilor (L06): primiri SHARE ROW EXCLUSIVE → legătura FOR UPDATE → primirile ei.
CREATE FUNCTION public.fn_evogps_legatura_inchide(p_legatura_id bigint, p_pana_la_citit date, p_pana_la date, p_anuleaza boolean, p_motiv text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_l public.logistica_evogps_legaturi%ROWTYPE; v_n integer;
BEGIN
  IF public.fn_fleetlink_drept(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'EVOGPS_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar owner-ul sau un administrator al Logisticii leagă trackerele.';
  END IF;
  IF p_legatura_id IS NULL OR p_anuleaza IS NULL
     OR (p_anuleaza AND (p_motiv IS NULL OR length(btrim(p_motiv)) NOT BETWEEN 3 AND 1000))
     OR (NOT p_anuleaza AND p_pana_la IS NULL) THEN
    RAISE EXCEPTION 'EVOGPS_DATE_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Anularea cere motivul (3–1000 de caractere); închiderea cere ultima zi.';
  END IF;
  LOCK TABLE public.logistica_evogps_primiri IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO v_l FROM public.logistica_evogps_legaturi l WHERE l.id = p_legatura_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVOGPS_LEGATURA_INEXISTENTA' USING ERRCODE = 'PT404';
  END IF;
  IF v_l.anulata_la IS NOT NULL OR v_l.valabil_pana_la IS DISTINCT FROM p_pana_la_citit THEN
    RAISE EXCEPTION 'EVOGPS_LEGATURA_SCHIMBATA' USING ERRCODE = 'PT409', HINT = 'Legătura s-a schimbat între timp; reîncarcă lista.';
  END IF;
  IF p_anuleaza THEN
    UPDATE public.logistica_evogps_legaturi l SET anulata_la = now(), anulata_de = v_uid, motiv_anulare = p_motiv WHERE l.id = v_l.id;
    UPDATE public.logistica_evogps_primiri p SET stare = 'de_legat', legatura_id = NULL WHERE p.legatura_id = v_l.id AND p.stare = 'legat';
  ELSE
    -- doar scurtare (sau închiderea unei legături deschise), niciodată înaintea începutului
    IF p_pana_la < v_l.valabil_de_la OR (v_l.valabil_pana_la IS NOT NULL AND p_pana_la >= v_l.valabil_pana_la) THEN
      RAISE EXCEPTION 'EVOGPS_DATE_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Ultima zi trebuie să fie între începutul legăturii și sfârșitul ei de acum.';
    END IF;
    UPDATE public.logistica_evogps_legaturi l SET valabil_pana_la = p_pana_la, inchisa_la = now(), inchisa_de = v_uid WHERE l.id = v_l.id;
    UPDATE public.logistica_evogps_primiri p SET stare = 'de_legat', legatura_id = NULL WHERE p.legatura_id = v_l.id AND p.stare = 'legat' AND p.data > p_pana_la;
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('legatura_id', v_l.id, 'zile_de_legat', v_n);
END $fn$;

REVOKE ALL ON FUNCTION public.fn_evogps_amprenta(jsonb), public.fn_evogps_zile_ambigue(bigint), public.fn_telemetrie_evogps_legare(), public.fn_telemetrie_evogps_drept(), public.fn_telemetrie_evogps_confirma(),
  public.fn_evogps_legatura_adauga(uuid, text, integer, date, date, text), public.fn_evogps_legatura_inchide(bigint, date, date, boolean, text)
  FROM PUBLIC, anon, authenticated, service_role;
-- amprenta și zilele ambigue: citite de view-urile security_invoker (cu rolul cititorului)
GRANT EXECUTE ON FUNCTION public.fn_evogps_amprenta(jsonb), public.fn_evogps_zile_ambigue(bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_evogps_legatura_adauga(uuid, text, integer, date, date, text), public.fn_evogps_legatura_inchide(bigint, date, date, boolean, text) TO authenticated;

-- trigger-ul: numele sortează înaintea gărzii FleetLink (BEFORE se execută în ordinea numelui); rândurile 'fleetlink' trec neatinse
CREATE TRIGGER trg_telemetrie_evogps_drept BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica
  FOR EACH ROW EXECUTE FUNCTION public.fn_telemetrie_evogps_drept();
CREATE TRIGGER trg_telemetrie_evogps_legare BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica
  FOR EACH ROW EXECUTE FUNCTION public.fn_telemetrie_evogps_legare();
-- confirmarea: AFTER, doar pentru rândurile scrise efectiv (r3 P1-2)
CREATE TRIGGER trg_telemetrie_evogps_confirma AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica
  FOR EACH ROW EXECUTE FUNCTION public.fn_telemetrie_evogps_confirma();

-- ─── 3. Lista pentru ecran ──────────────────────────────────────────────────────────────────────────────────────────────
CREATE VIEW public.v_evogps_trackere WITH (security_invoker = on) AS
WITH azi AS (
  SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS zi
), prim AS (
  SELECT p.tracker_id,
         count(DISTINCT p.data) FILTER (WHERE p.stare = 'de_legat') AS zile_de_legat,
         min(p.data) FILTER (WHERE p.stare = 'de_legat') AS prima_zi_de_legat,
         max(p.data) FILTER (WHERE p.stare = 'de_legat') AS ultima_zi_de_legat,
         max(p.ultima_primire) AS ultima_primire
    FROM public.logistica_evogps_primiri p
   WHERE p.tracker_id IS NOT NULL
   GROUP BY p.tracker_id
), ghicit AS (
  SELECT DISTINCT ON (p.tracker_id) p.tracker_id, p.asset_import
    FROM public.logistica_evogps_primiri p
   WHERE p.tracker_id IS NOT NULL AND p.asset_import IS NOT NULL
   ORDER BY p.tracker_id, p.ultima_primire DESC, p.id DESC
), leg AS (
  SELECT l.tracker_id, l.id, l.asset_id, l.valabil_de_la, l.valabil_pana_la
    FROM public.logistica_evogps_legaturi l, azi
   WHERE l.anulata_la IS NULL AND l.valabil_de_la <= azi.zi AND (l.valabil_pana_la IS NULL OR azi.zi <= l.valabil_pana_la)
)
SELECT k.id AS tracker_id, k.nume,
       leg.id AS legatura_azi_id, leg.asset_id AS activ_azi_id, leg.valabil_de_la, leg.valabil_pana_la,
       COALESCE(prim.zile_de_legat, 0) AS zile_de_legat, prim.prima_zi_de_legat, prim.ultima_zi_de_legat, prim.ultima_primire,
       amb.zile AS zile_nume_comun, amb.ultima AS ultima_zi_nume_comun,
       ghicit.asset_import AS activ_ales_de_import
  FROM public.logistica_evogps_trackere k
  LEFT JOIN prim ON prim.tracker_id = k.id
  LEFT JOIN ghicit ON ghicit.tracker_id = k.id
  LEFT JOIN leg ON leg.tracker_id = k.id
  CROSS JOIN LATERAL (SELECT count(*) AS zile, max(z.zi) AS ultima FROM public.fn_evogps_zile_ambigue(k.id) z) amb;
COMMENT ON VIEW public.v_evogps_trackere IS '20270306c: trackerele EvoGPS pentru ecran: legătura de azi, zilele de legat, zilele cu nume comun, utilajul ales de import (informativ).';
REVOKE ALL ON public.v_evogps_trackere FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_evogps_trackere TO authenticated, service_role;

-- ─── 4. v_active_km_ore_bord: „sigur” = trackerul legat de utilaj în ziua rândului ─────────────────────────────────────
-- Textul de la 20270306a, cu un singur fragment schimbat: CTE-ul nume_multi a dispărut, iar „sigur” = legătura neanulată a numelui EXACT al
-- trackerului pe utilajul rândului, în ziua rândului, și ziua nu e „nume_dublu”. Aceleași coloane (CREATE OR REPLACE în același bloc cu
-- verificarea drepturilor, proprietarului, opțiunilor și dependenților).
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text; v_opt text; v_opt2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-'), coalesce(c.reloptions::text, '-') INTO v_acl, v_opt FROM pg_class c WHERE c.oid = 'public.v_active_km_ore_bord'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore_bord'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore_bord'::regclass AND r.ev_class <> 'public.v_active_km_ore_bord'::regclass;
  CREATE OR REPLACE VIEW public.v_active_km_ore_bord WITH (security_invoker = on) AS
  WITH azi AS (
    SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS zi
  ), citiri AS MATERIALIZED (
    SELECT c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id, c.acceptata FROM public.v_km_ore_citiri_bord c
  ), ancora AS (
    SELECT DISTINCT ON (c.activ_id, c.tip) c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id
      FROM citiri c
     WHERE c.acceptata
     ORDER BY c.activ_id, c.tip, c.data DESC, c.val DESC, c.sursa DESC, c.sursa_id DESC
  ), respinse AS (
    SELECT c.activ_id, c.tip, count(*) AS n
      FROM citiri c
     WHERE NOT c.acceptata
     GROUP BY c.activ_id, c.tip
  ), evo AS MATERIALIZED (
    SELECT e.activ_id, v.tip, e.data, v.val, (e.sigur AND v.val >= 0 AND v.val <= p.max_pe_zi) AS bun
      FROM (SELECT t.asset_id::bigint AS activ_id, t.data, t.total_km_zi, t.ore_motor_secunde,
                   (EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id
                             WHERE l.anulata_la IS NULL AND l.asset_id = t.asset_id AND k.nume = (t.raw_data ->> 'evogps_name')
                               AND l.valabil_de_la <= t.data AND (l.valabil_pana_la IS NULL OR t.data <= l.valabil_pana_la))
                    AND NOT EXISTS (SELECT 1 FROM public.logistica_evogps_primiri q JOIN public.logistica_evogps_trackere k2 ON k2.id = q.tracker_id
                             WHERE q.stare = 'nume_dublu' AND q.data = t.data AND k2.nume = (t.raw_data ->> 'evogps_name'))) AS sigur
              FROM public.logistica_telemetrie_zilnica t
             WHERE t.sursa = 'evogps' AND t.data <= (SELECT azi.zi FROM azi)) e
     CROSS JOIN LATERAL (VALUES ('km'::text, e.total_km_zi::numeric), ('ore'::text, e.ore_motor_secunde::numeric / 3600.0)) v(tip, val)
      JOIN public.fn_km_ore_praguri() p ON p.tip = v.tip
     WHERE v.val IS NOT NULL
  ), parcurs AS (
    SELECT a.activ_id, a.tip,
           sum(e.val) FILTER (WHERE e.bun) AS parcurs,
           count(*) FILTER (WHERE e.bun) AS zile,
           count(*) FILTER (WHERE NOT e.bun) AS nesigure
      FROM ancora a
      JOIN evo e ON e.activ_id = a.activ_id AND e.tip = a.tip AND e.data > a.data
     GROUP BY a.activ_id, a.tip
  )
  SELECT la.id AS activ_id, t.tip,
         an.val AS bord_val, an.data AS bord_data, an.sursa AS bord_sursa, an.sursa_id AS bord_sursa_id,
         CASE WHEN an.val IS NULL THEN NULL::numeric ELSE COALESCE(pa.parcurs, 0) END AS parcurs_evogps,
         COALESCE(pa.zile, 0) AS zile_evogps,
         COALESCE(pa.nesigure, 0) AS randuri_evogps_nesigure,
         COALESCE(r.n, 0) AS citiri_respinse,
         CASE WHEN an.val IS NULL THEN NULL::numeric ELSE an.val + COALESCE(pa.parcurs, 0) END AS valoare_curenta
    FROM public.logistica_active la
   CROSS JOIN (VALUES ('km'::text), ('ore'::text)) t(tip)
    LEFT JOIN ancora an ON an.activ_id = la.id AND an.tip = t.tip
    LEFT JOIN parcurs pa ON pa.activ_id = la.id AND pa.tip = t.tip
    LEFT JOIN respinse r ON r.activ_id = la.id AND r.tip = t.tip;
  SELECT coalesce(c.relacl::text, '-'), coalesce(c.reloptions::text, '-') INTO v_acl2, v_opt2 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore_bord'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore_bord'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore_bord'::regclass AND r.ev_class <> 'public.v_active_km_ore_bord'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_opt2 IS DISTINCT FROM v_opt OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270306c: v_active_km_ore_bord si-a schimbat drepturile / optiunile / coloanele / dependentii (% / % / % / %)', v_acl2, v_opt2, v_col2, v_dep2;
  END IF;
END $view$;
COMMENT ON VIEW public.v_active_km_ore_bord IS '20270306a + 20270306c: km / ore curente = ultima citire de bord acceptată + parcursul EvoGPS de după ea, doar din rândurile trackerelor legate de utilaj în ziua lor (logistica_evogps_legaturi).';

-- ─── 5. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM '23ba2f6077072a91995cf7e0d67d3cdc'
     OR md5(pg_get_viewdef('public.v_evogps_trackere'::regclass, true)) IS DISTINCT FROM '56980ed279e382dbdc4bd5857f0a0063' THEN
    RAISE EXCEPTION '20270306c: definitiile view-urilor nu sunt cele revizuite (% / %)', md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)),
      md5(pg_get_viewdef('public.v_evogps_trackere'::regclass, true));
  END IF;
  IF (SELECT string_agg(p.proname || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
                        || ':' || array_to_string(p.proconfig, ';'), ',' ORDER BY p.proname)
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_evogps%' OR p.proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma')))
     IS DISTINCT FROM 'fn_evogps_amprenta:1bd7100618017cfd479c656fbc854041:false:i:postgres:search_path=public, pg_temp,fn_evogps_legatura_adauga:fac1276c8312edf0d5b65a7b2e913a57:true:v:postgres:search_path=public, pg_temp,fn_evogps_legatura_inchide:be0908f71c2f6b10fdec6463a94591ee:true:v:postgres:search_path=public, pg_temp,fn_evogps_zile_ambigue:2694d8422a82a39a900aac82b7b3f022:false:s:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_confirma:44f0a3554537fd94d33bd6890b0bc476:true:v:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_drept:fe51535d76cfe18815f8512ebbe16c8e:false:v:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_legare:a36b82bfd5f24df95c1327b1d546b817:true:v:postgres:search_path=public, pg_temp' THEN
    RAISE EXCEPTION '20270306c: functiile noi nu sunt cele revizuite';
  END IF;
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'CREATE TRIGGER trg_telemetrie_evogps_confirma AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_confirma()'
       || ' | CREATE TRIGGER trg_telemetrie_evogps_drept BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_drept()'
       || ' | CREATE TRIGGER trg_telemetrie_evogps_legare BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_legare()'
       || ' | CREATE TRIGGER trg_telemetrie_fleetlink_garda BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_fleetlink_garda()'
       || ' | CREATE TRIGGER trg_telemetrie_update_km_actuali AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()'
       || ' | CREATE TRIGGER trg_update_km_actuali_din_telemetrie AFTER INSERT OR UPDATE OF km_sfarsit_zi, ore_motor_secunde ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_update_km_actuali_din_telemetrie()' THEN
    RAISE EXCEPTION '20270306c: trigger-ele de pe telemetrie nu sunt cele asteptate';
  END IF;
  -- drepturile: tabelele și view-ul nou doar SELECT pentru authenticated / service_role; anon nimic; RPC-urile doar authenticated
  IF (SELECT string_agg(r || ':' || o || ':' || p, ',' ORDER BY r, o, p)
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
             unnest(ARRAY['public.logistica_evogps_trackere', 'public.logistica_evogps_legaturi', 'public.logistica_evogps_primiri', 'public.v_evogps_trackere']) o,
             unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
       WHERE has_table_privilege(r, o, p))
     IS DISTINCT FROM 'authenticated:public.logistica_evogps_legaturi:SELECT,authenticated:public.logistica_evogps_primiri:SELECT,'
       || 'authenticated:public.logistica_evogps_trackere:SELECT,authenticated:public.v_evogps_trackere:SELECT,'
       || 'service_role:public.logistica_evogps_legaturi:SELECT,service_role:public.logistica_evogps_primiri:SELECT,'
       || 'service_role:public.logistica_evogps_trackere:SELECT,service_role:public.v_evogps_trackere:SELECT'
     OR (SELECT string_agg(r || ':' || f, ',' ORDER BY r, f)
           FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
                unnest(ARRAY['public.fn_evogps_amprenta(jsonb)', 'public.fn_evogps_zile_ambigue(bigint)', 'public.fn_telemetrie_evogps_legare()', 'public.fn_telemetrie_evogps_drept()', 'public.fn_telemetrie_evogps_confirma()',
                             'public.fn_evogps_legatura_adauga(uuid,text,integer,date,date,text)', 'public.fn_evogps_legatura_inchide(bigint,date,date,boolean,text)']) f
          WHERE has_function_privilege(r, f, 'EXECUTE'))
     IS DISTINCT FROM 'authenticated:public.fn_evogps_amprenta(jsonb),authenticated:public.fn_evogps_legatura_adauga(uuid,text,integer,date,date,text),'
       || 'authenticated:public.fn_evogps_legatura_inchide(bigint,date,date,boolean,text),authenticated:public.fn_evogps_zile_ambigue(bigint),'
       || 'service_role:public.fn_evogps_amprenta(jsonb),service_role:public.fn_evogps_zile_ambigue(bigint)'
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['public.logistica_evogps_trackere_id_seq', 'public.logistica_evogps_legaturi_id_seq', 'public.logistica_evogps_primiri_id_seq']) s,
                  unnest(ARRAY['anon', 'authenticated', 'service_role']) r, unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) p
                 WHERE has_sequence_privilege(r, s, p)) THEN
    RAISE EXCEPTION '20270306c: drepturile obiectelor noi nu sunt cele asteptate';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.logistica_evogps_trackere'::regclass, 'public.logistica_evogps_legaturi'::regclass,
        'public.logistica_evogps_primiri'::regclass) AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres') <> 3
     OR (SELECT string_agg(p.tablename || ':' || p.policyname || ':' || p.cmd || ':' || array_to_string(p.roles, ';') || ':' || coalesce(p.qual, '-') || ':' || coalesce(p.with_check, '-'), ',' ORDER BY p.tablename)
           FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename LIKE 'logistica_evogps_%')
        IS DISTINCT FROM 'logistica_evogps_legaturi:logistica_evogps_legaturi_select:SELECT:authenticated:(auth.uid() IS NOT NULL):-,'
          || 'logistica_evogps_primiri:logistica_evogps_primiri_select:SELECT:authenticated:(auth.uid() IS NOT NULL):-,'
          || 'logistica_evogps_trackere:logistica_evogps_trackere_select:SELECT:authenticated:(auth.uid() IS NOT NULL):-'
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o
          WHERE c.oid IN ('public.v_evogps_trackere'::regclass, 'public.v_active_km_ore_bord'::regclass)
            AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes')) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_evogps_trackere'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270306c: RLS / politicile / optiunile obiectelor noi nu sunt cele asteptate';
  END IF;
  IF (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint k
       WHERE k.conrelid = 'public.logistica_evogps_legaturi'::regclass AND k.contype = 'x')
     IS DISTINCT FROM 'logistica_evogps_legaturi_activ_excl:EXCLUDE USING gist (int4range(asset_id, asset_id, ''[]''::text) WITH &&, daterange(valabil_de_la, valabil_pana_la, ''[]''::text) WITH &&) WHERE ((anulata_la IS NULL))'
       || ' | logistica_evogps_legaturi_tracker_excl:EXCLUDE USING gist (int8range(tracker_id, tracker_id, ''[]''::text) WITH &&, daterange(valabil_de_la, valabil_pana_la, ''[]''::text) WITH &&) WHERE ((anulata_la IS NULL))' THEN
    RAISE EXCEPTION '20270306c: excluderile legaturilor nu sunt cele asteptate';
  END IF;
  -- datele: doar numele trackerelor din istoric (exact mulțimea lor), nicio legătură, nicio primire
  IF (SELECT count(*) FROM public.logistica_evogps_trackere)
       IS DISTINCT FROM (SELECT count(DISTINCT t.raw_data ->> 'evogps_name') FROM public.logistica_telemetrie_zilnica t
                          WHERE t.sursa = 'evogps' AND jsonb_typeof(t.raw_data) = 'object' AND (t.raw_data ->> 'evogps_name') ~ '[^[:space:]]'
                            AND length(t.raw_data ->> 'evogps_name') <= 500)
     OR EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi) OR EXISTS (SELECT 1 FROM public.logistica_evogps_primiri) THEN
    RAISE EXCEPTION '20270306c: datele de dupa migrare nu sunt cele asteptate (doar numele trackerelor din istoric)';
  END IF;
END $post$;
