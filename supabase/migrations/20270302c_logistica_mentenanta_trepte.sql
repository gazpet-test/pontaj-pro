-- Version 20270302200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270302c — Logistică: mentenanța pe TREPTE de service pentru utilajele pe senile, faza 1 (decizia owner-ului 18.12.2026).
--   Trepte fixe, cumulative, calculate din orele utilajului (pasul de bază 500 h): 500, 1000, 1500 (= 500), 2000, 2500 (= 500), 3000 (= 1000), 4000 (= 2000)…
--   Bifat = operație făcută; nebifat = rămâne RESTANT pe utilaj și dă alertă. Lista operațiilor pe treaptă e DATĂ (șablon), nu cod.
--   Specificația: docs/logistica/MENTENANTA_TREPTE.md. Șablonul orientativ (valori de confirmat de șeful de parc) NU e aici:
--   scripts/logistica/20270302c_sablon_senile_orientativ.sql, aplicat separat, după confirmare.
-- Ce creează (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * logistica_ment_sabloane / logistica_ment_sablon_linii: șablonul pe clasă (versiune, stare orientativ / confirmat / retras, pasul) și operațiile
--     lui (operația = un rând din logistica_service_itemi_preset, prin id; ciclic la N ore sau o singură dată = rodaj). Fără scriere pentru clienți.
--   * logistica_ment_asignari: șablonul pus pe un utilaj de un om (cu baza = ultima treaptă făcută; NULL = „fără bază”, nu alertă).
--   * logistica_ment_servicii / logistica_ment_efectuari: fiecare service pe trepte (legat de fișa de service creată) și fiecare operație
--     așteptată: făcută (cu ID-ul intrării din fișă) sau nefăcută (restanță).
--   * funcții de calcul (o singură definiție, L19): fn_ment_prag_ore, fn_ment_treapta_tinta, fn_ment_eticheta, fn_ment_asteptate (INVOKER, citire)
--   * v_ment_trepte_stare (security_invoker): treapta următoare, ore rămase, restanțe, rodaj, nivel (fara_baza / fara_ore / depasit / aproape / ok)
--   * RPC-uri DEFINER: fn_ment_propunere (citire, ce cere service-ul la orele date), fn_ment_asignare_salveaza (șablon + bază pe utilaj),
--     fn_ment_service_finalizeaza (fișa + intrările + evidența + baza nouă, ATOMIC, cu cheie de idempotență și CAS pe versiunea asignării)
--   * v_logistica_alerte_globale: CTE nou trepte_service (un rând pe UTILAJ, tip 'revizie_ore', cu lista restanțelor) + același filtru nou în
--     TOATE cele 3 CTE-uri vechi (revizii_km / _ore / _data): utilajul cu plan pe trepte cu bază cunoscută iese din alertele vechi pe fișe
--     (altfel ar avea două alerte). Aceleași 8 coloane, aceleași drepturi; dependentul v_declaratie_tehnica_status rămâne neatins (tipul
--     'revizie_ore' + nivelul 'critic' = depășit / restanțe îl blochează ca înainte).
-- Ordinea lock-urilor (L06), aceeași în toate RPC-urile care scriu: (1) advisory pe cheia intenției (doar service-ul) → (2) advisory pe utilaj →
--   (3) rândul asignării active FOR UPDATE → (4) scrieri (fișa, intrările: FK = KEY SHARE pe utilaj / preset; evidența; asignarea, deja blocată).
-- Refuzurile sunt RAISE cu SQLSTATE PT400 / PT404 / PT409 (PostgREST: HTTP 400 / 404 / 409 = refuz cert, nimic scris); mesajul = codul.
-- Fișa de securitate a–e (RPC-uri, nu automatizări): (a) nu citesc conținut extern; (b) scriu doar fișa de service + intrările ei, evidența și
--   asignarea; nu trimit mesaje, nu ating bani / drepturi; (c) DEFINER cu search_path fix, identitatea = auth.uid(); (d) doar authenticated, cu
--   dreptul verificat în corp; (e) fiecare scriere = gestul explicit al unui om în ecran; istoricul rămâne (fișa cu service pe trepte nu se mai
--   poate șterge: FK RESTRICT pe fișă / intrări).
-- Preflight (sub lock): v_logistica_alerte_globale = md5 23e99915a1f99c1356e70260d041d10a (definiția FleetLink 20270302a, citită pe producție 19.12.2026; confirmată de
--   coordonator), security_invoker, drepturile exacte; v_active_km_ore = md5 2ed497be75fd2d1f74200f0d693bfbdc; funcția de drept de Logistică =
--   corpul revizuit; coloanele citite au forma așteptată; obiectele noi lipsesc.
-- Revenire: supabase/revenire/20270302c_logistica_mentenanta_trepte_ROLLBACK.sql (refuză dacă există vreun rând în tabelele noi).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302c_logistica_mentenanta_trepte:' || txid_current() THEN
    RAISE EXCEPTION '20270302c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270302c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302c: necesita READ COMMITTED';
  END IF;
  -- FK-urile noi iau SHARE ROW EXCLUSIVE pe utilaje / fișe / intrări / preseturi: nu stau la coadă în spatele unor tranzacții lungi
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;

DO $stare$ BEGIN
  IF to_regclass('public.logistica_ment_sabloane') IS NOT NULL OR to_regclass('public.logistica_ment_sablon_linii') IS NOT NULL
     OR to_regclass('public.logistica_ment_asignari') IS NOT NULL OR to_regclass('public.logistica_ment_servicii') IS NOT NULL
     OR to_regclass('public.logistica_ment_efectuari') IS NOT NULL OR to_regclass('public.v_ment_trepte_stare') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'fn_ment_') THEN
    RAISE EXCEPTION '20270302c: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.logistica_active') IS NULL OR to_regclass('public.logistica_service_fise') IS NULL OR to_regclass('public.logistica_service_intrari') IS NULL
     OR to_regclass('public.logistica_service_itemi_preset') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regclass('public.v_active_km_ore') IS NULL OR to_regclass('public.v_logistica_alerte_globale') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270302c: lipsesc obiectele de baza';
  END IF;
  -- coloanele citite / scrise: forma așteptată (dump-ul clonei 177)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.logistica_service_fise'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'activ_id', 'data_fisei', 'titlu', 'tip', 'status', 'ore_iesire', 'observatii', 'created_by', 'finalizat_by', 'finalizat_at'))
     IS DISTINCT FROM 'activ_id:bigint,created_by:uuid,data_fisei:date,finalizat_at:timestamp with time zone,finalizat_by:uuid,id:bigint,observatii:text,ore_iesire:integer,status:text,tip:text,titlu:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.logistica_service_intrari'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'activ_id', 'fisa_id', 'tip', 'data', 'denumire', 'cantitate', 'status', 'ore_iesire', 'created_by'))
     IS DISTINCT FROM 'activ_id:integer,cantitate:text,created_by:uuid,data:date,denumire:text,fisa_id:bigint,id:integer,ore_iesire:numeric(10,2),status:text,tip:character varying(20)'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.logistica_service_itemi_preset'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'denumire', 'cantitate_default', 'ordine'))
     IS DISTINCT FROM 'cantitate_default:text,denumire:text,id:bigint,ordine:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.logistica_active'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'marca', 'model', 'nr_inmatriculare', 'vandut', 'deep_sleep', 'service_la_cerere'))
     IS DISTINCT FROM 'deep_sleep:boolean,id:integer,marca:text,model:text,nr_inmatriculare:text,service_la_cerere:boolean,vandut:boolean'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attname = 'ore_live' AND NOT a.attisdropped) IS DISTINCT FROM 'integer'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'name' AND NOT a.attisdropped) IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION '20270302c: coloanele tabelelor de service / utilaje nu au forma asteptata';
  END IF;
  -- CHECK-urile fișei pe care RPC-ul se bazează (status 'finalizat', tip 'mentenanta', ore < 100000): exact cele din dump
  IF (SELECT string_agg(k.conname, ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid = 'public.logistica_service_fise'::regclass AND k.contype = 'c')
     IS DISTINCT FROM 'check_fise_ore_km_sanity,logistica_service_fise_status_check,logistica_service_fise_tip_check' THEN
    RAISE EXCEPTION '20270302c: CHECK-urile logistica_service_fise nu sunt cele revizuite';
  END IF;
  -- trigger-ele de pe fișe / intrări (fiecare scriere a RPC-ului le pornește): exact cele revizuite (doar atingerea updated_at pe fișe)
  IF (SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY c.relname, t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE t.tgrelid IN ('public.logistica_service_fise'::regclass, 'public.logistica_service_intrari'::regclass) AND NOT t.tgisinternal)
     IS DISTINCT FROM 'logistica_service_fise.lsf_touch_updated:19:tg_lsf_touch_updated' THEN
    RAISE EXCEPTION '20270302c: logistica_service_fise / _intrari au trigger-e nerevizuite — nimic schimbat';
  END IF;
  -- dreptul de Logistică (asignarea șablonului): funcția revizuită (20270227b), neschimbată
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_logistica_alocari_poate_scrie()') AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND p.prorettype = 'boolean'::regtype
                   AND md5(replace(p.prosrc, chr(13), '')) = '4372f65347dd0c73abe769ea148afc09') THEN
    RAISE EXCEPTION '20270302c: public.fn_logistica_alocari_poate_scrie() lipseste sau nu e cea revizuita — nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270302c: v_logistica_alerte_globale nu e un view al lui postgres';
  END IF;
END $stare$;

-- lock pe view ÎNAINTEA verificării definiției (L14): ALTER … OWNER TO proprietarul lui actual (verificat: postgres) nu schimbă nimic, dar ia
-- ACCESS EXCLUSIVE DOAR pe view (LOCK TABLE pe un view ar bloca recursiv și tabelele lui: utilaje, fișe, alimentări, telemetrie).
ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '23e99915a1f99c1356e70260d041d10a' THEN
    RAISE EXCEPTION '20270302c: definitia v_logistica_alerte_globale nu e cea revizuita (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  IF md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) IS DISTINCT FROM '2ed497be75fd2d1f74200f0d693bfbdc' THEN
    RAISE EXCEPTION '20270302c: definitia v_active_km_ore nu e cea revizuita (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                   AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270302c: v_logistica_alerte_globale nu are exact optiunea security_invoker = on — nimic schimbat';
  END IF;
END $pre$;

-- ─── 1. Șablonul și operațiile lui ──────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.logistica_ment_sabloane (
  id bigint GENERATED ALWAYS AS IDENTITY,
  clasa text NOT NULL,                        -- ex. „Utilaj pe senile”
  nume text NOT NULL,
  versiune integer NOT NULL,
  stare text NOT NULL DEFAULT 'orientativ',   -- orientativ → confirmat → retras (orientativ → retras)
  pas_ore integer NOT NULL,                   -- treapta de bază (500): treptele sunt multiplii lui
  sursa text,                                 -- de unde vin valorile (manual, ediție, pagini; „orientativ” până la confirmare)
  confirmat_de_nume text,
  confirmat_la timestamptz,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_ment_sabloane_pkey PRIMARY KEY (id),
  CONSTRAINT ck_lms_clasa CHECK (length(clasa) BETWEEN 3 AND 100 AND clasa ~ '[^[:space:]]'),
  CONSTRAINT ck_lms_nume CHECK (length(nume) BETWEEN 3 AND 150 AND nume ~ '[^[:space:]]'),
  CONSTRAINT ck_lms_versiune CHECK (versiune >= 1),
  CONSTRAINT ck_lms_stare CHECK (stare IN ('orientativ', 'confirmat', 'retras')),
  CONSTRAINT ck_lms_pas CHECK (pas_ore BETWEEN 50 AND 5000),
  CONSTRAINT ck_lms_sursa CHECK (sursa IS NULL OR length(sursa) <= 500),
  CONSTRAINT ck_lms_confirmare CHECK ((stare = 'orientativ' AND confirmat_la IS NULL AND confirmat_de_nume IS NULL)
    OR (stare IN ('confirmat', 'retras') AND (confirmat_la IS NULL) = (confirmat_de_nume IS NULL)))
);
CREATE UNIQUE INDEX ux_lms_clasa_versiune ON public.logistica_ment_sabloane (clasa, versiune);

CREATE TABLE public.logistica_ment_sablon_linii (
  id bigint GENERATED ALWAYS AS IDENTITY,
  sablon_id bigint NOT NULL,
  preset_id bigint NOT NULL,                  -- operația = rândul din catalogul de preseturi (denumirea vine de acolo)
  tip text NOT NULL,                          -- 'ciclic' (la fiecare interval_ore) | 'o_singura_data' (rodaj: o dată, la interval_ore de la punctul zero)
  interval_ore integer NOT NULL,
  cantitate text,                             -- orientativ (ex. „25 L”), afișat în fișă
  ordine integer NOT NULL DEFAULT 100,
  nota text,
  CONSTRAINT logistica_ment_sablon_linii_pkey PRIMARY KEY (id),
  CONSTRAINT fk_lmsl_sablon FOREIGN KEY (sablon_id) REFERENCES public.logistica_ment_sabloane(id),
  CONSTRAINT fk_lmsl_preset FOREIGN KEY (preset_id) REFERENCES public.logistica_service_itemi_preset(id),
  CONSTRAINT ck_lmsl_tip CHECK (tip IN ('ciclic', 'o_singura_data')),
  CONSTRAINT ck_lmsl_interval CHECK (interval_ore BETWEEN 50 AND 20000),
  CONSTRAINT ck_lmsl_cantitate CHECK (cantitate IS NULL OR (length(cantitate) <= 60 AND cantitate ~ '[^[:space:]]')),
  CONSTRAINT ck_lmsl_nota CHECK (nota IS NULL OR length(nota) <= 300)
);
CREATE UNIQUE INDEX ux_lmsl_sablon_preset_tip ON public.logistica_ment_sablon_linii (sablon_id, preset_id, tip);
CREATE INDEX ix_lmsl_preset ON public.logistica_ment_sablon_linii (preset_id);

-- Gărzile șablonului (pe toate căile, L07/L20): pasul / clasa / versiunea nu se schimbă; stările doar înainte (orientativ → confirmat → retras,
-- orientativ → retras); liniile se pot schimba DOAR cât șablonul e orientativ, iar liniile ciclice sunt multipli ai pasului.
-- Ordinea lock-urilor: trigger-ul liniilor ia șablonul FOR SHARE (părinte) înaintea verificării.
CREATE FUNCTION public.fn_ment_tg_sablon() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SABLON_NU_SE_STERGE' USING ERRCODE = 'PT409', HINT = 'Un șablon nu se șterge: se trece în starea „retras”.';
  END IF;
  IF NEW.pas_ore IS DISTINCT FROM OLD.pas_ore OR NEW.clasa IS DISTINCT FROM OLD.clasa OR NEW.versiune IS DISTINCT FROM OLD.versiune OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'SABLON_IMUABIL' USING ERRCODE = 'PT409', HINT = 'Pasul, clasa și versiunea nu se schimbă: se face o versiune nouă.';
  END IF;
  IF NEW.stare IS DISTINCT FROM OLD.stare AND NOT ((OLD.stare = 'orientativ' AND NEW.stare IN ('confirmat', 'retras')) OR (OLD.stare = 'confirmat' AND NEW.stare = 'retras')) THEN
    RAISE EXCEPTION 'SABLON_STARE' USING ERRCODE = 'PT409', HINT = 'Starea merge doar înainte: orientativ → confirmat → retras.';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER lms_garda BEFORE UPDATE OR DELETE ON public.logistica_ment_sabloane FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_sablon();

CREATE FUNCTION public.fn_ment_tg_sablon_linie() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE v_s public.logistica_ment_sabloane%ROWTYPE; v_id bigint;
BEGIN
  -- șablonul vechi (UPDATE / DELETE) și cel nou (INSERT / UPDATE) trebuie să fie ORIENTATIVE
  FOREACH v_id IN ARRAY CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.sablon_id] WHEN 'DELETE' THEN ARRAY[OLD.sablon_id] ELSE ARRAY[OLD.sablon_id, NEW.sablon_id] END LOOP
    SELECT * INTO v_s FROM public.logistica_ment_sabloane s WHERE s.id = v_id FOR SHARE;
    IF FOUND AND v_s.stare IS DISTINCT FROM 'orientativ' THEN
      RAISE EXCEPTION 'SABLON_INGHETAT' USING ERRCODE = 'PT409', HINT = 'Operațiile unui șablon confirmat / retras nu se mai schimbă: se face o versiune nouă.';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT * INTO v_s FROM public.logistica_ment_sabloane s WHERE s.id = NEW.sablon_id;
  IF NEW.tip = 'ciclic' AND NEW.interval_ore % v_s.pas_ore <> 0 THEN
    RAISE EXCEPTION 'INTERVAL_NU_E_TREAPTA' USING ERRCODE = 'PT400', HINT = 'Intervalul unei operații ciclice trebuie să fie multiplu al pasului șablonului (' || v_s.pas_ore || ' h).';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER lmsl_garda BEFORE INSERT OR UPDATE OR DELETE ON public.logistica_ment_sablon_linii FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_sablon_linie();

-- ─── 2. Asignarea pe utilaj, service-urile și evidența operațiilor ───────────────────────────────────────────────────────
CREATE TABLE public.logistica_ment_asignari (
  id bigint GENERATED ALWAYS AS IDENTITY,
  activ_id integer NOT NULL,
  sablon_id bigint NOT NULL,
  baza_treapta_ore integer,                   -- ultima treaptă făcută (multiplu al pasului; 0 = utilaj nou); NULL = istoric necunoscut („fără bază”)
  baza_sursa text,                            -- cum s-a stabilit baza (text scurt, scris de om)
  rodaj_de_la_ore integer,                    -- punctul zero al rodajului (utilaj nou / după reparația reductoarelor); NULL = fără rodaj în curs
  rodaj_setat_la timestamptz,
  activa boolean NOT NULL DEFAULT true,
  versiune integer NOT NULL,                  -- crește la fiecare schimbare (CAS din ecran); MONOTONĂ pe utilaj (un rând nou = max pe utilaj + 1,
                                              -- și după „scoate din plan”: o cerere veche nu se poate potrivi cu alt plan — r1 P1)
  creat_de uuid NOT NULL,
  creat_de_nume text,
  creat_la timestamptz NOT NULL DEFAULT now(),
  inchisa_la timestamptz,
  inchisa_de uuid,
  CONSTRAINT logistica_ment_asignari_pkey PRIMARY KEY (id),
  CONSTRAINT fk_lma_activ FOREIGN KEY (activ_id) REFERENCES public.logistica_active(id),
  CONSTRAINT fk_lma_sablon FOREIGN KEY (sablon_id) REFERENCES public.logistica_ment_sabloane(id),
  CONSTRAINT ck_lma_baza CHECK (baza_treapta_ore IS NULL OR baza_treapta_ore BETWEEN 0 AND 99999),
  CONSTRAINT ck_lma_baza_sursa CHECK ((baza_treapta_ore IS NULL AND baza_sursa IS NULL)
    OR (baza_treapta_ore IS NOT NULL AND baza_sursa IS NOT NULL AND length(baza_sursa) BETWEEN 3 AND 200 AND baza_sursa ~ '[^[:space:]]')),
  CONSTRAINT ck_lma_rodaj CHECK ((rodaj_de_la_ore IS NULL AND rodaj_setat_la IS NULL) OR (rodaj_de_la_ore BETWEEN 0 AND 99999 AND rodaj_setat_la IS NOT NULL)),
  CONSTRAINT ck_lma_versiune CHECK (versiune >= 1),
  CONSTRAINT ck_lma_inchidere CHECK ((activa AND inchisa_la IS NULL AND inchisa_de IS NULL) OR (NOT activa AND inchisa_la IS NOT NULL AND inchisa_de IS NOT NULL))
);
CREATE UNIQUE INDEX ux_lma_activ_activa ON public.logistica_ment_asignari (activ_id) WHERE activa;
CREATE UNIQUE INDEX ux_lma_activ_versiune ON public.logistica_ment_asignari (activ_id, versiune);
CREATE INDEX ix_lma_activ ON public.logistica_ment_asignari (activ_id);
CREATE INDEX ix_lma_sablon ON public.logistica_ment_asignari (sablon_id);

CREATE TABLE public.logistica_ment_servicii (
  id bigint GENERATED ALWAYS AS IDENTITY,
  cheie uuid NOT NULL,                        -- cheia intenției (L04), din ecran, aceeași la retrimitere
  amprenta text NOT NULL,                     -- md5 al intenției: aceeași cheie + altă intenție = refuz
  activ_id integer NOT NULL,
  asignare_id bigint NOT NULL,
  fisa_id bigint NOT NULL,
  treapta_ore integer,                        -- treapta făcută (multiplu al pasului); NULL = doar restanțe / rodaj
  eticheta_ore integer,                       -- nivelul treptei (500 / 1000 / 2000 …), cel mai mare dintre treptele acoperite
  baza_inainte integer NOT NULL,
  versiune_asignare integer NOT NULL,         -- versiunea planului pe care s-a făcut (CAS) — parte din intenție, citită de ecran la lămurire (r2)
  linii jsonb NOT NULL,                       -- bifele intenției: {"<preset_id>": <cantitate|null>} — ecranul compară intenția COMPLETĂ (r2)
  ore_contor integer NOT NULL,
  data_service date NOT NULL,
  observatii text,
  creat_de uuid NOT NULL,
  creat_de_nume text,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_ment_servicii_pkey PRIMARY KEY (id),
  CONSTRAINT fk_lmsv_activ FOREIGN KEY (activ_id) REFERENCES public.logistica_active(id),
  CONSTRAINT fk_lmsv_asignare FOREIGN KEY (asignare_id) REFERENCES public.logistica_ment_asignari(id),
  CONSTRAINT fk_lmsv_fisa FOREIGN KEY (fisa_id) REFERENCES public.logistica_service_fise(id),
  CONSTRAINT ck_lmsv_amprenta CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  CONSTRAINT ck_lmsv_treapta CHECK ((treapta_ore IS NULL AND eticheta_ore IS NULL) OR (treapta_ore BETWEEN 1 AND 99999 AND eticheta_ore BETWEEN 1 AND 99999)),
  CONSTRAINT ck_lmsv_ore CHECK (ore_contor BETWEEN 0 AND 99999 AND baza_inainte BETWEEN 0 AND 99999),
  CONSTRAINT ck_lmsv_intentie CHECK (versiune_asignare >= 1 AND jsonb_typeof(linii) = 'object'),
  CONSTRAINT ck_lmsv_data CHECK (data_service >= DATE '2020-01-01'),
  CONSTRAINT ck_lmsv_observatii CHECK (observatii IS NULL OR (length(observatii) <= 500 AND observatii ~ '[^[:space:]]'))
);
CREATE UNIQUE INDEX ux_lmsv_cheie ON public.logistica_ment_servicii (cheie);
CREATE UNIQUE INDEX ux_lmsv_fisa ON public.logistica_ment_servicii (fisa_id);
CREATE INDEX ix_lmsv_asignare ON public.logistica_ment_servicii (asignare_id);
CREATE INDEX ix_lmsv_activ ON public.logistica_ment_servicii (activ_id);

CREATE TABLE public.logistica_ment_efectuari (
  id bigint GENERATED ALWAYS AS IDENTITY,
  serviciu_id bigint NOT NULL,
  asignare_id bigint NOT NULL,
  activ_id integer NOT NULL,
  preset_id bigint NOT NULL,
  stare text NOT NULL,                        -- 'facut' | 'nefacut' (nefăcut = restanță până la o efectuare ulterioară)
  motiv text NOT NULL,                        -- de ce era așteptată: 'treapta' | 'restanta' | 'rodaj'
  treapta_ore integer,                        -- treapta care a cerut-o (sau scadența rodajului)
  intrare_id integer,                         -- intrarea din fișă (dovada), doar la 'facut'
  ore_contor integer NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logistica_ment_efectuari_pkey PRIMARY KEY (id),
  CONSTRAINT fk_lme_serviciu FOREIGN KEY (serviciu_id) REFERENCES public.logistica_ment_servicii(id),
  CONSTRAINT fk_lme_asignare FOREIGN KEY (asignare_id) REFERENCES public.logistica_ment_asignari(id),
  CONSTRAINT fk_lme_activ FOREIGN KEY (activ_id) REFERENCES public.logistica_active(id),
  CONSTRAINT fk_lme_preset FOREIGN KEY (preset_id) REFERENCES public.logistica_service_itemi_preset(id),
  CONSTRAINT fk_lme_intrare FOREIGN KEY (intrare_id) REFERENCES public.logistica_service_intrari(id),
  CONSTRAINT ck_lme_stare CHECK (stare IN ('facut', 'nefacut')),
  CONSTRAINT ck_lme_motiv CHECK (motiv IN ('treapta', 'restanta', 'rodaj')),
  CONSTRAINT ck_lme_dovada CHECK ((stare = 'facut') = (intrare_id IS NOT NULL)),
  CONSTRAINT ck_lme_nefacut_treapta CHECK (stare = 'facut' OR motiv = 'treapta'),
  CONSTRAINT ck_lme_ore CHECK (ore_contor BETWEEN 0 AND 99999 AND (treapta_ore IS NULL OR treapta_ore BETWEEN 0 AND 120000))
);
CREATE UNIQUE INDEX ux_lme_serviciu_preset ON public.logistica_ment_efectuari (serviciu_id, preset_id);
CREATE UNIQUE INDEX ux_lme_intrare ON public.logistica_ment_efectuari (intrare_id) WHERE intrare_id IS NOT NULL;
CREATE INDEX ix_lme_asignare_preset ON public.logistica_ment_efectuari (asignare_id, preset_id, id DESC);
CREATE INDEX ix_lme_activ ON public.logistica_ment_efectuari (activ_id);
CREATE INDEX ix_lme_preset ON public.logistica_ment_efectuari (preset_id);

-- drepturi: citire pentru conturile logate și pentru service_role (pagina QR citește alertele cu service_role); scrierea DOAR prin RPC-uri /
-- prin scripturile aprobate rulate de coordonator (L07). anon: nimic.
ALTER TABLE public.logistica_ment_sabloane ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_ment_sablon_linii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_ment_asignari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_ment_servicii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistica_ment_efectuari ENABLE ROW LEVEL SECURITY;
CREATE POLICY lms_select_authenticated ON public.logistica_ment_sabloane FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY lmsl_select_authenticated ON public.logistica_ment_sablon_linii FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY lma_select_authenticated ON public.logistica_ment_asignari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY lmsv_select_authenticated ON public.logistica_ment_servicii FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY lme_select_authenticated ON public.logistica_ment_efectuari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE ALL ON TABLE public.logistica_ment_sabloane, public.logistica_ment_sablon_linii, public.logistica_ment_asignari, public.logistica_ment_servicii,
  public.logistica_ment_efectuari FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.logistica_ment_sabloane_id_seq, public.logistica_ment_sablon_linii_id_seq, public.logistica_ment_asignari_id_seq,
  public.logistica_ment_servicii_id_seq, public.logistica_ment_efectuari_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.logistica_ment_sabloane, public.logistica_ment_sablon_linii, public.logistica_ment_asignari, public.logistica_ment_servicii,
  public.logistica_ment_efectuari TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_ment_tg_sablon(), public.fn_ment_tg_sablon_linie() FROM PUBLIC, anon, authenticated, service_role;

-- Dovada (r1 P1, Jakarinos): fișa și intrările legate de un service pe trepte sunt dovada evidenței; pe TOATE căile (ecranul vechi face UPDATE direct)
-- nu li se mai schimbă ce o definește: fișa — utilajul, tipul, starea (redeschiderea), data, orele; intrarea — utilajul, fișa, tipul, starea, data,
-- denumirea, orele. Restul (factura, sume, observații, cod piesă, cantitate) rămâne editabil. Ștergerea e deja oprită de FK-urile fără CASCADE.
-- DEFINER (doar citire în tabelele noi), ca verificarea să nu depindă de drepturile de citire ale apelantului. Lock: niciunul în plus.
CREATE FUNCTION public.fn_ment_tg_dovada_fisa() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (NEW.id IS DISTINCT FROM OLD.id OR NEW.activ_id IS DISTINCT FROM OLD.activ_id OR NEW.tip IS DISTINCT FROM OLD.tip OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.data_fisei IS DISTINCT FROM OLD.data_fisei OR NEW.ore_iesire IS DISTINCT FROM OLD.ore_iesire OR NEW.ore_intrare IS DISTINCT FROM OLD.ore_intrare)
     AND EXISTS (SELECT 1 FROM public.logistica_ment_servicii s WHERE s.fisa_id = OLD.id) THEN
    RAISE EXCEPTION 'DOVADA_TREPTE' USING ERRCODE = 'PT409',
      HINT = 'Fișa e dovada unui service pe trepte: utilajul, tipul, starea, data și orele nu se mai schimbă (factura, sumele și observațiile da).';
  END IF;
  RETURN NEW;
END $fn$;
CREATE FUNCTION public.fn_ment_tg_dovada_intrare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (NEW.id IS DISTINCT FROM OLD.id OR NEW.activ_id IS DISTINCT FROM OLD.activ_id OR NEW.fisa_id IS DISTINCT FROM OLD.fisa_id OR NEW.tip IS DISTINCT FROM OLD.tip
      OR NEW.status IS DISTINCT FROM OLD.status OR NEW.data IS DISTINCT FROM OLD.data OR NEW.denumire IS DISTINCT FROM OLD.denumire
      OR NEW.ore_iesire IS DISTINCT FROM OLD.ore_iesire OR NEW.ore_intrare IS DISTINCT FROM OLD.ore_intrare)
     AND EXISTS (SELECT 1 FROM public.logistica_ment_efectuari e WHERE e.intrare_id = OLD.id) THEN
    RAISE EXCEPTION 'DOVADA_TREPTE' USING ERRCODE = 'PT409',
      HINT = 'Intrarea e dovada unei operații din service-ul pe trepte: utilajul, fișa, denumirea, starea, data și orele nu se mai schimbă.';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER lmsv_dovada_fisa BEFORE UPDATE ON public.logistica_service_fise FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_dovada_fisa();
CREATE TRIGGER lme_dovada_intrare BEFORE UPDATE ON public.logistica_service_intrari FOR EACH ROW EXECUTE FUNCTION public.fn_ment_tg_dovada_intrare();
REVOKE ALL ON FUNCTION public.fn_ment_tg_dovada_fisa(), public.fn_ment_tg_dovada_intrare() FROM PUBLIC, anon, authenticated, service_role;

-- ─── 3. Calculul (o singură definiție: view-ul, propunerea și finalizarea cheamă aceleași funcții) ─────────────────────────
-- pragul „aproape” și toleranța treptei: 50 h (decizia owner-ului)
CREATE FUNCTION public.fn_ment_prag_ore() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$ SELECT 50 $fn$;

-- treapta la care se face service-ul pentru orele de la contor: cel mai mare punct al grilei (baza + k·pas, k ≥ 1) atins până la ore + prag;
-- dacă nu e atins niciunul (service făcut mai devreme), prima treaptă după bază. Exemplu: baza 1500, pas 500, ore 2600 → 2500 (include 2000 sărită).
CREATE FUNCTION public.fn_ment_treapta_tinta(p_pas integer, p_baza integer, p_ore integer) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN p_pas IS NULL OR p_pas <= 0 OR p_baza IS NULL OR p_ore IS NULL THEN NULL
              ELSE p_baza + p_pas * greatest(1, floor((p_ore + public.fn_ment_prag_ore() - p_baza)::numeric / p_pas)::integer) END
$fn$;

-- nivelul unei trepte (eticheta afișată): cel mai mare interval ciclic care o divide (3000 → 1000, 4000 → 2000); NULL dacă niciunul
CREATE FUNCTION public.fn_ment_eticheta(p_sablon bigint, p_h integer) RETURNS integer
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT max(l.interval_ore) FROM public.logistica_ment_sablon_linii l
   WHERE l.sablon_id = p_sablon AND l.tip = 'ciclic' AND p_h IS NOT NULL AND p_h > 0 AND p_h % l.interval_ore = 0
$fn$;

-- operațiile AȘTEPTATE la un service al asignării (un rând pe preset, prioritate treapta > restanta > rodaj):
--   'treapta' (doar cu p_h): liniile ciclice cu cel puțin un multiplu al intervalului în (baza, p_h] — deci și treptele sărite;
--   'restanta': ultima înregistrare a presetului în service-urile ACESTEI asignări e 'nefacut';
--   'rodaj': liniile o_singura_data, cu rodaj în curs, fără nicio efectuare 'facut' a presetului după pornirea rodajului.
CREATE FUNCTION public.fn_ment_asteptate(p_asignare bigint, p_h integer)
RETURNS TABLE (preset_id bigint, motiv text, treapta_ore integer, interval_ore integer, cantitate text, ordine integer)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH x AS (SELECT a.* FROM public.logistica_ment_asignari a WHERE a.id = p_asignare),
  tr AS (
    SELECT l.preset_id, 'treapta'::text AS motiv, (p_h - p_h % l.interval_ore) AS treapta_ore, l.interval_ore, l.cantitate, l.ordine, 1 AS prio
      FROM x JOIN public.logistica_ment_sablon_linii l ON l.sablon_id = x.sablon_id
     WHERE p_h IS NOT NULL AND x.baza_treapta_ore IS NOT NULL AND l.tip = 'ciclic'
       AND p_h / l.interval_ore > x.baza_treapta_ore / l.interval_ore
  ),
  ult AS (
    SELECT DISTINCT ON (e.preset_id) e.preset_id, e.stare, e.treapta_ore
      FROM public.logistica_ment_efectuari e WHERE e.asignare_id = p_asignare
     ORDER BY e.preset_id, e.id DESC
  ),
  rs AS (
    SELECT u.preset_id, 'restanta'::text, u.treapta_ore, l.interval_ore, l.cantitate, coalesce(l.ordine, 1000), 2
      FROM ult u JOIN x ON true
      LEFT JOIN LATERAL (SELECT l2.interval_ore, l2.cantitate, l2.ordine FROM public.logistica_ment_sablon_linii l2
                          WHERE l2.sablon_id = x.sablon_id AND l2.preset_id = u.preset_id ORDER BY l2.tip LIMIT 1) l ON true
     WHERE u.stare = 'nefacut'
  ),
  ro AS (
    SELECT l.preset_id, 'rodaj'::text, x.rodaj_de_la_ore + l.interval_ore, l.interval_ore, l.cantitate, l.ordine, 3
      FROM x JOIN public.logistica_ment_sablon_linii l ON l.sablon_id = x.sablon_id
     WHERE x.rodaj_de_la_ore IS NOT NULL AND l.tip = 'o_singura_data'
       AND NOT EXISTS (SELECT 1 FROM public.logistica_ment_efectuari e JOIN public.logistica_ment_servicii s ON s.id = e.serviciu_id
                        WHERE e.asignare_id = p_asignare AND e.preset_id = l.preset_id AND e.stare = 'facut' AND s.creat_la >= x.rodaj_setat_la)
  )
  SELECT DISTINCT ON (u.preset_id) u.preset_id, u.motiv, u.treapta_ore, u.interval_ore, u.cantitate, u.ordine
    FROM (SELECT * FROM tr UNION ALL SELECT * FROM rs UNION ALL SELECT * FROM ro) u(preset_id, motiv, treapta_ore, interval_ore, cantitate, ordine, prio)
   ORDER BY u.preset_id, u.prio
$fn$;

-- starea fiecărui utilaj cu plan pe trepte (o singură definiție pentru ecran și alerte)
CREATE VIEW public.v_ment_trepte_stare WITH (security_invoker = on) AS
SELECT x.activ_id,
  x.id AS asignare_id,
  x.versiune AS asignare_versiune,
  s.id AS sablon_id,
  s.nume AS sablon_nume,
  s.stare AS sablon_stare,
  s.pas_ore,
  x.baza_treapta_ore,
  x.baza_sursa,
  x.rodaj_de_la_ore,
  k.ore_live,
  x.baza_treapta_ore + s.pas_ore AS urmatoarea_treapta_ore,
  public.fn_ment_eticheta(s.id, x.baza_treapta_ore + s.pas_ore) AS eticheta_ore,
  x.baza_treapta_ore + s.pas_ore - k.ore_live AS ore_ramase,
  r.restante,
  r.nr_restante,
  r.rodaj,
  r.rodaj_ramase_ore,
  CASE
    WHEN x.baza_treapta_ore IS NULL THEN 'fara_baza'
    WHEN r.nr_restante > 0 OR x.baza_treapta_ore + s.pas_ore - k.ore_live < 0 OR r.rodaj_ramase_ore < 0 THEN 'depasit'
    WHEN k.ore_live IS NULL THEN 'fara_ore'
    WHEN x.baza_treapta_ore + s.pas_ore - k.ore_live <= public.fn_ment_prag_ore() OR r.rodaj_ramase_ore <= public.fn_ment_prag_ore() THEN 'aproape'
    ELSE 'ok'
  END AS nivel
FROM public.logistica_ment_asignari x
JOIN public.logistica_ment_sabloane s ON s.id = x.sablon_id
LEFT JOIN public.v_active_km_ore k ON k.activ_id = x.activ_id
LEFT JOIN LATERAL (
  SELECT coalesce(jsonb_agg(jsonb_build_object('preset_id', e.preset_id, 'denumire', p.denumire, 'treapta_ore', e.treapta_ore) ORDER BY e.ordine, e.preset_id)
                    FILTER (WHERE e.motiv = 'restanta'), '[]'::jsonb) AS restante,
         count(*) FILTER (WHERE e.motiv = 'restanta')::integer AS nr_restante,
         coalesce(jsonb_agg(jsonb_build_object('preset_id', e.preset_id, 'denumire', p.denumire, 'scadent_ore', e.treapta_ore) ORDER BY e.ordine, e.preset_id)
                    FILTER (WHERE e.motiv = 'rodaj'), '[]'::jsonb) AS rodaj,
         min(e.treapta_ore - k.ore_live) FILTER (WHERE e.motiv = 'rodaj') AS rodaj_ramase_ore
    FROM public.fn_ment_asteptate(x.id, NULL) e
    JOIN public.logistica_service_itemi_preset p ON p.id = e.preset_id
) r ON true
WHERE x.activa;

REVOKE ALL ON TABLE public.v_ment_trepte_stare FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.v_ment_trepte_stare TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_ment_prag_ore(), public.fn_ment_treapta_tinta(integer, integer, integer), public.fn_ment_eticheta(bigint, integer),
  public.fn_ment_asteptate(bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
-- funcțiile de calcul sunt INVOKER (citesc cu drepturile apelantului, sub RLS): view-ul le cheamă ca cititorul lui
GRANT EXECUTE ON FUNCTION public.fn_ment_prag_ore(), public.fn_ment_treapta_tinta(integer, integer, integer), public.fn_ment_eticheta(bigint, integer),
  public.fn_ment_asteptate(bigint, integer) TO authenticated, service_role;

-- ─── 4. Dreptul de service pe trepte ──────────────────────────────────────────────────────────────────────────────────────
-- owner, sau Logistică / Logistică-Service cu admin / editor (mecanicii lucrează din fila Service). Asignarea șablonului pe utilaj (baza = o
-- afirmație despre istoricul utilajului) cere dreptul mai larg de Logistică: fn_logistica_alocari_poate_scrie() (logistica / logistica.active).
CREATE FUNCTION public.fn_ment_poate_service() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = auth.uid() AND pr.is_owner)
    OR EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = auth.uid() AND u.module IN ('logistica', 'logistica.service') AND u.access_level IN ('admin', 'editor')))
$fn$;
REVOKE ALL ON FUNCTION public.fn_ment_poate_service() FROM PUBLIC, anon, authenticated, service_role;

-- ─── 5. Propunerea (citire): ce cere service-ul pentru orele de la contor ───────────────────────────────────────────────────
CREATE FUNCTION public.fn_ment_propunere(p_activ integer, p_ore_contor integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_x public.logistica_ment_asignari%ROWTYPE;
  v_s public.logistica_ment_sabloane%ROWTYPE;
  v_h integer;
  v_et integer;
  v_linii jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF public.fn_ment_poate_service() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de service in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_activ IS NULL THEN RAISE EXCEPTION 'UTILAJ_LIPSA' USING ERRCODE = 'PT400', HINT = 'Alege utilajul.'; END IF;
  IF p_ore_contor IS NOT NULL AND (p_ore_contor < 0 OR p_ore_contor > 99999) THEN
    RAISE EXCEPTION 'ORE_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Orele de la contor: între 0 și 99.999.';
  END IF;
  SELECT * INTO v_x FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ AND a.activa;
  IF NOT FOUND THEN RAISE EXCEPTION 'FARA_PLAN' USING ERRCODE = 'PT404', HINT = 'Utilajul nu are șablon de trepte.'; END IF;
  SELECT * INTO v_s FROM public.logistica_ment_sabloane s WHERE s.id = v_x.sablon_id;
  IF v_x.baza_treapta_ore IS NOT NULL AND p_ore_contor IS NOT NULL THEN
    v_h := public.fn_ment_treapta_tinta(v_s.pas_ore, v_x.baza_treapta_ore, p_ore_contor);
  END IF;
  SELECT max(e.interval_ore) FILTER (WHERE e.motiv = 'treapta'),
         coalesce(jsonb_agg(jsonb_build_object('preset_id', e.preset_id, 'denumire', p.denumire, 'motiv', e.motiv, 'treapta_ore', e.treapta_ore,
                   'cantitate', coalesce(e.cantitate, p.cantitate_default)) ORDER BY e.ordine, e.preset_id), '[]'::jsonb)
    INTO v_et, v_linii
    FROM public.fn_ment_asteptate(v_x.id, v_h) e JOIN public.logistica_service_itemi_preset p ON p.id = e.preset_id;
  RETURN jsonb_build_object('asignare_id', v_x.id, 'asignare_versiune', v_x.versiune, 'sablon_id', v_s.id, 'sablon_nume', v_s.nume,
    'sablon_stare', v_s.stare, 'pas_ore', v_s.pas_ore, 'baza_treapta_ore', v_x.baza_treapta_ore, 'treapta_ore', v_h, 'eticheta_ore', v_et,
    'linii', v_linii);
END $fn$;

-- ─── 6. Asignarea șablonului pe utilaj (confirmată de om) ────────────────────────────────────────────────────────────────
-- p_sablon NULL = scoate planul. Altfel: fără asignare → una nouă (p_versiune NULL); cu asignare → CAS pe versiune; același șablon și aceeași
-- bază = se schimbă doar rodajul (pe rând, restanțele rămân); alt șablon sau altă bază = rândul vechi se închide, cel nou pornește fără restanțe
-- (baza e reafirmată de om). Ordinea lock-urilor: advisory pe utilaj → asignarea activă FOR UPDATE → scrieri.
CREATE FUNCTION public.fn_ment_asignare_salveaza(p_activ integer, p_sablon bigint, p_baza integer, p_baza_sursa text, p_rodaj_de_la_ore integer,
  p_versiune integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_sursa text := nullif(btrim(coalesce(p_baza_sursa, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  v_x public.logistica_ment_asignari%ROWTYPE;
  v_s public.logistica_ment_sabloane%ROWTYPE;
  v_nume text;
  v_id bigint;
  v_v integer;
  v_n integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF p_activ IS NULL THEN RAISE EXCEPTION 'UTILAJ_LIPSA' USING ERRCODE = 'PT400', HINT = 'Alege utilajul.'; END IF;
  IF p_baza IS NOT NULL AND (p_baza < 0 OR p_baza > 99999) THEN RAISE EXCEPTION 'BAZA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Baza: o treaptă între 0 și 99.999 h.'; END IF;
  IF p_baza IS NOT NULL AND (v_sursa IS NULL OR length(v_sursa) < 3 OR length(v_sursa) > 200) THEN
    RAISE EXCEPTION 'BAZA_SURSA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Scrie de unde știi ultima treaptă făcută (3–200 de caractere).';
  END IF;
  IF p_baza IS NULL THEN v_sursa := NULL; END IF;
  IF p_rodaj_de_la_ore IS NOT NULL AND (p_rodaj_de_la_ore < 0 OR p_rodaj_de_la_ore > 99999) THEN
    RAISE EXCEPTION 'RODAJ_INVALID' USING ERRCODE = 'PT400', HINT = 'Rodajul: orele de la care curge, între 0 și 99.999.';
  END IF;
  IF p_versiune IS NOT NULL AND p_versiune < 1 THEN RAISE EXCEPTION 'VERSIUNE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Reîncarcă pagina.'; END IF;

  -- (1) utilajul: toate scrierile pe planul lui se serializează aici
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_ment_activ:' || p_activ::text, 0));
  -- (2) asignarea activă, citită DUPĂ lock (L01)
  SELECT * INTO v_x FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ AND a.activa FOR UPDATE;
  IF FOUND THEN
    IF p_versiune IS DISTINCT FROM v_x.versiune THEN
      RAISE EXCEPTION 'VERSIUNE_SCHIMBATA' USING ERRCODE = 'PT409', HINT = 'Planul utilajului a fost schimbat între timp: reîncarcă.';
    END IF;
  ELSIF p_versiune IS NOT NULL THEN
    RAISE EXCEPTION 'VERSIUNE_SCHIMBATA' USING ERRCODE = 'PT409', HINT = 'Planul utilajului a fost schimbat între timp: reîncarcă.';
  END IF;
  SELECT p.name INTO v_nume FROM public.profiles p WHERE p.id = v_uid;

  IF p_sablon IS NULL THEN
    IF v_x.id IS NULL THEN RAISE EXCEPTION 'FARA_PLAN' USING ERRCODE = 'PT404', HINT = 'Utilajul nu are șablon de trepte.'; END IF;
    UPDATE public.logistica_ment_asignari a SET activa = false, inchisa_la = now(), inchisa_de = v_uid WHERE a.id = v_x.id AND a.activa;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'asignarea nu s-a putut inchide'; END IF;
    RETURN jsonb_build_object('ok', true, 'scos', true, 'asignare_id', v_x.id);
  END IF;

  SELECT * INTO v_s FROM public.logistica_ment_sabloane s WHERE s.id = p_sablon;
  IF NOT FOUND THEN RAISE EXCEPTION 'SABLON_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Șablonul nu există.'; END IF;
  IF v_s.stare = 'retras' THEN RAISE EXCEPTION 'SABLON_RETRAS' USING ERRCODE = 'PT409', HINT = 'Șablonul e retras: alege versiunea în vigoare.'; END IF;
  IF p_baza IS NOT NULL AND p_baza % v_s.pas_ore <> 0 THEN
    RAISE EXCEPTION 'BAZA_NU_E_TREAPTA' USING ERRCODE = 'PT400', HINT = 'Baza trebuie să fie o treaptă (multiplu de ' || v_s.pas_ore || ' h).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_active a WHERE a.id = p_activ) THEN
    RAISE EXCEPTION 'UTILAJ_INEXISTENT' USING ERRCODE = 'PT404', HINT = 'Utilajul nu există.';
  END IF;

  IF v_x.id IS NOT NULL AND v_x.sablon_id = p_sablon AND v_x.baza_treapta_ore IS NOT DISTINCT FROM p_baza THEN
    -- același plan: doar rodajul (și textul bazei); nimic schimbat = răspunsul existent
    IF v_x.rodaj_de_la_ore IS NOT DISTINCT FROM p_rodaj_de_la_ore AND v_x.baza_sursa IS NOT DISTINCT FROM v_sursa THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'asignare_id', v_x.id, 'versiune', v_x.versiune);
    END IF;
    UPDATE public.logistica_ment_asignari a
       SET rodaj_de_la_ore = p_rodaj_de_la_ore,
           rodaj_setat_la = CASE WHEN p_rodaj_de_la_ore IS NULL THEN NULL
                                 WHEN a.rodaj_de_la_ore IS NOT DISTINCT FROM p_rodaj_de_la_ore THEN a.rodaj_setat_la ELSE clock_timestamp() END,
           baza_sursa = v_sursa, versiune = a.versiune + 1
     WHERE a.id = v_x.id AND a.activa RETURNING a.versiune INTO v_v;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'asignarea nu s-a putut scrie'; END IF;
    RETURN jsonb_build_object('ok', true, 'deja', false, 'asignare_id', v_x.id, 'versiune', v_v);
  END IF;

  IF v_x.id IS NOT NULL THEN
    UPDATE public.logistica_ment_asignari a SET activa = false, inchisa_la = now(), inchisa_de = v_uid WHERE a.id = v_x.id AND a.activa;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'asignarea veche nu s-a putut inchide'; END IF;
  END IF;
  INSERT INTO public.logistica_ment_asignari (activ_id, sablon_id, baza_treapta_ore, baza_sursa, rodaj_de_la_ore, rodaj_setat_la, versiune, creat_de, creat_de_nume)
    VALUES (p_activ, p_sablon, p_baza, v_sursa, p_rodaj_de_la_ore, CASE WHEN p_rodaj_de_la_ore IS NULL THEN NULL ELSE clock_timestamp() END,
            -- versiunea: peste TOATE rândurile utilajului (și cele închise), sub advisory-ul utilajului (pasul 1)
            (SELECT coalesce(max(a.versiune), 0) + 1 FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ), v_uid, v_nume)
    RETURNING id, versiune INTO v_id, v_v;
  RETURN jsonb_build_object('ok', true, 'deja', false, 'asignare_id', v_id, 'versiune', v_v, 'inlocuit', v_x.id);
END $fn$;

-- ─── 7. Finalizarea unui service pe trepte (ATOMIC) ────────────────────────────────────────────────────────────────────────
-- p_treapta_ore = treapta din propunere (NULL = doar restanțe / rodaj); serverul o recalculează din ore și o compară (altfel TREAPTA_SCHIMBATA).
-- p_linii = operațiile BIFATE: [{"preset_id": <id>, "cantitate": <text|null>}], fiecare din cele așteptate. Nebifatele de treaptă = 'nefacut'.
-- Ordinea lock-urilor: (1) advisory pe cheie → (2) advisory pe utilaj → (3) asignarea activă FOR UPDATE → (4) fișa, intrările, evidența, asignarea.
CREATE FUNCTION public.fn_ment_service_finalizeaza(p_cheie uuid, p_activ integer, p_asignare_versiune integer, p_treapta_ore integer,
  p_ore_contor integer, p_data date, p_linii jsonb, p_observatii text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;
  v_obs text := nullif(btrim(coalesce(p_observatii, ''), ' ' || chr(9) || chr(10) || chr(13)), '');
  v_el jsonb;
  v_pid bigint;
  v_cant text;
  v_bif jsonb := '{}'::jsonb;      -- preset_id (text) → cantitate (sau null)
  v_ast jsonb;                     -- operațiile așteptate (fn_ment_asteptate), citite o dată
  v_canon jsonb;
  v_amp text;
  v_ex public.logistica_ment_servicii%ROWTYPE;
  v_x public.logistica_ment_asignari%ROWTYPE;
  v_s public.logistica_ment_sabloane%ROWTYPE;
  v_h integer;
  v_et integer;
  v_ore_max integer;
  v_nume text;
  v_fisa bigint;
  v_srv bigint;
  v_intr integer;
  v_r record;
  v_f integer := 0;
  v_nf integer := 0;
  v_n integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF public.fn_ment_poate_service() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de service in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;
  -- forma (nimic citit / scris încă)
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'CHEIE_LIPSA' USING ERRCODE = 'PT400', HINT = 'Lipsește cheia cererii (reîncarcă pagina).'; END IF;
  IF p_activ IS NULL THEN RAISE EXCEPTION 'UTILAJ_LIPSA' USING ERRCODE = 'PT400', HINT = 'Alege utilajul.'; END IF;
  IF p_asignare_versiune IS NULL OR p_asignare_versiune < 1 THEN RAISE EXCEPTION 'VERSIUNE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Reîncarcă pagina.'; END IF;
  IF p_ore_contor IS NULL OR p_ore_contor < 0 OR p_ore_contor > 99999 THEN
    RAISE EXCEPTION 'ORE_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Orele de la contor: între 0 și 99.999.';
  END IF;
  IF p_treapta_ore IS NOT NULL AND (p_treapta_ore < 1 OR p_treapta_ore > 99999) THEN
    RAISE EXCEPTION 'TREAPTA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Treapta nu e validă: reîncarcă.';
  END IF;
  -- ziua de azi = ziua din România (L17); fără service-uri în viitor
  IF p_data IS NULL OR p_data < DATE '2020-01-01' OR p_data > v_azi THEN
    RAISE EXCEPTION 'DATA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Data service-ului: între 01.01.2020 și azi.';
  END IF;
  IF v_obs IS NOT NULL AND length(v_obs) > 500 THEN RAISE EXCEPTION 'OBSERVATII_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Observațiile: cel mult 500 de caractere.'; END IF;
  -- operațiile bifate: listă de obiecte {preset_id, cantitate}, fără chei străine, fără dubluri, cel puțin una (L21: forma exactă, altfel refuz)
  IF p_linii IS NULL OR jsonb_typeof(p_linii) <> 'array' OR jsonb_array_length(p_linii) < 1 OR jsonb_array_length(p_linii) > 100 THEN
    RAISE EXCEPTION 'LINII_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Bifează cel puțin o operație făcută.';
  END IF;
  FOR v_el IN SELECT e FROM jsonb_array_elements(p_linii) e LOOP
    IF jsonb_typeof(v_el) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_el) k WHERE k NOT IN ('preset_id', 'cantitate'))
       OR jsonb_typeof(v_el -> 'preset_id') IS DISTINCT FROM 'number' OR (v_el ->> 'preset_id') !~ '^[1-9][0-9]{0,17}$'
       OR (v_el ? 'cantitate' AND jsonb_typeof(v_el -> 'cantitate') NOT IN ('string', 'null')) THEN
      RAISE EXCEPTION 'LINII_INVALIDE' USING ERRCODE = 'PT400', HINT = 'Lista operațiilor nu are forma așteptată: reîncarcă.';
    END IF;
    v_pid := (v_el ->> 'preset_id')::bigint;
    v_cant := nullif(btrim(coalesce(v_el ->> 'cantitate', ''), ' ' || chr(9) || chr(10) || chr(13)), '');
    IF v_cant IS NOT NULL AND length(v_cant) > 60 THEN
      RAISE EXCEPTION 'CANTITATE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Cantitatea: cel mult 60 de caractere.';
    END IF;
    IF v_bif ? v_pid::text THEN RAISE EXCEPTION 'LINII_INVALIDE' USING ERRCODE = 'PT400', HINT = 'O operație apare de două ori: reîncarcă.'; END IF;
    v_bif := v_bif || jsonb_build_object(v_pid::text, v_cant);
  END LOOP;
  -- amprenta intenției (jsonb ordonează cheile): aceeași cheie + altă intenție = refuz
  v_canon := jsonb_build_object('activ', p_activ, 'versiune', p_asignare_versiune, 'treapta', p_treapta_ore, 'ore', p_ore_contor, 'data', p_data,
    'obs', v_obs, 'linii', v_bif, 'uid', v_uid);
  v_amp := md5(v_canon::text);

  -- (1) cheia intenției: retrimiterile se serializează aici (L04)
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_ment_service:' || p_cheie::text, 0));
  SELECT * INTO v_ex FROM public.logistica_ment_servicii s WHERE s.cheie = p_cheie;
  IF FOUND THEN
    IF v_ex.amprenta = v_amp THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'serviciu_id', v_ex.id, 'fisa_id', v_ex.fisa_id, 'treapta_ore', v_ex.treapta_ore,
        'eticheta_ore', v_ex.eticheta_ore);
    END IF;
    RAISE EXCEPTION 'CHEIE_ALTA' USING ERRCODE = 'PT409', HINT = 'Cheia acestei cereri a fost folosită deja pentru alt service: reîncarcă.';
  END IF;
  -- (2) utilajul, (3) asignarea activă, citită DUPĂ lock (L01) + CAS pe versiune
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica_ment_activ:' || p_activ::text, 0));
  SELECT * INTO v_x FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ AND a.activa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FARA_PLAN' USING ERRCODE = 'PT404', HINT = 'Utilajul nu are șablon de trepte.'; END IF;
  IF v_x.versiune <> p_asignare_versiune THEN
    RAISE EXCEPTION 'VERSIUNE_SCHIMBATA' USING ERRCODE = 'PT409', HINT = 'Planul utilajului s-a schimbat între timp (alt service sau altă bază): reîncarcă.';
  END IF;
  IF v_x.baza_treapta_ore IS NULL THEN
    RAISE EXCEPTION 'FARA_BAZA' USING ERRCODE = 'PT409', HINT = 'Utilajul nu are bază (ultima treaptă făcută): stabilește-o întâi la plan.';
  END IF;
  SELECT * INTO v_s FROM public.logistica_ment_sabloane s WHERE s.id = v_x.sablon_id;
  -- orele nu scad față de service-urile anterioare ale acestui plan (contor înlocuit = altă bază, decisă de om)
  SELECT max(s.ore_contor) INTO v_ore_max FROM public.logistica_ment_servicii s WHERE s.asignare_id = v_x.id;
  IF v_ore_max IS NOT NULL AND p_ore_contor < v_ore_max THEN
    RAISE EXCEPTION 'ORE_REGRES' USING ERRCODE = 'PT409', HINT = 'Orele sunt mai mici decât la service-ul anterior (' || v_ore_max || ' h): verifică contorul.';
  END IF;
  IF p_treapta_ore IS NOT NULL THEN
    v_h := public.fn_ment_treapta_tinta(v_s.pas_ore, v_x.baza_treapta_ore, p_ore_contor);
    IF v_h IS DISTINCT FROM p_treapta_ore THEN
      RAISE EXCEPTION 'TREAPTA_SCHIMBATA' USING ERRCODE = 'PT409', HINT = 'Treapta pentru aceste ore e ' || v_h || ' h, nu ' || p_treapta_ore || ' h: reîncarcă propunerea.';
    END IF;
  END IF;
  -- orele sub baza de dinainte cu mai mult de un pas = contor înlocuit / bază greșită: decide omul (altă bază), nu service-ul
  IF p_ore_contor + v_s.pas_ore < v_x.baza_treapta_ore THEN
    RAISE EXCEPTION 'ORE_SUB_BAZA' USING ERRCODE = 'PT409', HINT = 'Orele sunt mult sub ultima treaptă făcută (' || v_x.baza_treapta_ore || ' h): contor înlocuit? Corectează baza la plan.';
  END IF;
  -- operațiile așteptate, citite O SINGURĂ DATĂ, înaintea scrierilor (aceeași funcție ca propunerea și view-ul); fiecare bifă trebuie să fie printre ele
  SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.ordine, e.preset_id), '[]'::jsonb) INTO v_ast FROM public.fn_ment_asteptate(v_x.id, p_treapta_ore) e;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_bif) k
              WHERE NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(v_ast) e(preset_id bigint) WHERE e.preset_id = k::bigint)) THEN
    RAISE EXCEPTION 'OPERATIE_NEASTEPTATA' USING ERRCODE = 'PT400', HINT = 'O operație bifată nu e cerută acum de plan: reîncarcă propunerea.';
  END IF;
  SELECT max(e.interval_ore) INTO v_et FROM jsonb_to_recordset(v_ast) e(motiv text, interval_ore integer) WHERE e.motiv = 'treapta';
  IF p_treapta_ore IS NOT NULL AND v_et IS NULL THEN
    RAISE EXCEPTION 'TREAPTA_GOALA' USING ERRCODE = 'PT409', HINT = 'Șablonul nu are operații pentru această treaptă: verifică șablonul.';
  END IF;

  -- (4) scrierile: fișa (finalizată), intrările, service-ul, evidența, baza nouă
  SELECT p.name INTO v_nume FROM public.profiles p WHERE p.id = v_uid;
  INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status, ore_iesire, observatii, created_by, finalizat_by, finalizat_at)
    VALUES (p_activ, p_data,
            CASE WHEN p_treapta_ore IS NULL THEN 'Service trepte: restanțe' ELSE 'Service ' || v_et || ' h (treapta ' || p_treapta_ore || ' h)' END,
            'mentenanta', 'finalizat', p_ore_contor, v_obs, v_uid, v_uid, now())
    RETURNING id INTO v_fisa;
  INSERT INTO public.logistica_ment_servicii (cheie, amprenta, activ_id, asignare_id, fisa_id, treapta_ore, eticheta_ore, baza_inainte, versiune_asignare, linii,
      ore_contor, data_service, observatii, creat_de, creat_de_nume)
    VALUES (p_cheie, v_amp, p_activ, v_x.id, v_fisa, p_treapta_ore, CASE WHEN p_treapta_ore IS NULL THEN NULL ELSE v_et END, v_x.baza_treapta_ore,
            p_asignare_versiune, v_bif, p_ore_contor, p_data, v_obs, v_uid, v_nume)
    RETURNING id INTO v_srv;
  FOR v_r IN SELECT e.preset_id, e.motiv, e.treapta_ore, p.denumire
               FROM jsonb_to_recordset(v_ast) e(preset_id bigint, motiv text, treapta_ore integer, ordine integer)
               JOIN public.logistica_service_itemi_preset p ON p.id = e.preset_id ORDER BY e.ordine, e.preset_id LOOP
    IF v_bif ? v_r.preset_id::text THEN
      INSERT INTO public.logistica_service_intrari (activ_id, fisa_id, tip, data, denumire, cantitate, status, ore_iesire, created_by)
        VALUES (p_activ, v_fisa, 'mentenanta', p_data, v_r.denumire, v_bif ->> v_r.preset_id::text, 'finalizat', p_ore_contor, v_uid)
        RETURNING id INTO v_intr;
      INSERT INTO public.logistica_ment_efectuari (serviciu_id, asignare_id, activ_id, preset_id, stare, motiv, treapta_ore, intrare_id, ore_contor)
        VALUES (v_srv, v_x.id, p_activ, v_r.preset_id, 'facut', v_r.motiv, v_r.treapta_ore, v_intr, p_ore_contor);
      v_f := v_f + 1;
    ELSIF v_r.motiv = 'treapta' THEN
      INSERT INTO public.logistica_ment_efectuari (serviciu_id, asignare_id, activ_id, preset_id, stare, motiv, treapta_ore, intrare_id, ore_contor)
        VALUES (v_srv, v_x.id, p_activ, v_r.preset_id, 'nefacut', 'treapta', v_r.treapta_ore, NULL, p_ore_contor);
      v_nf := v_nf + 1;
    END IF;
  END LOOP;
  IF v_f <> (SELECT count(*) FROM jsonb_object_keys(v_bif)) THEN RAISE EXCEPTION 'evidenta incompleta'; END IF;
  UPDATE public.logistica_ment_asignari a SET baza_treapta_ore = coalesce(p_treapta_ore, a.baza_treapta_ore), versiune = a.versiune + 1
   WHERE a.id = v_x.id AND a.activa;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'asignarea nu s-a putut scrie'; END IF;

  RETURN jsonb_build_object('ok', true, 'deja', false, 'serviciu_id', v_srv, 'fisa_id', v_fisa, 'treapta_ore', p_treapta_ore,
    'eticheta_ore', CASE WHEN p_treapta_ore IS NULL THEN NULL ELSE v_et END, 'facute', v_f, 'nefacute', v_nf,
    'urmatoarea_treapta_ore', coalesce(p_treapta_ore, v_x.baza_treapta_ore) + v_s.pas_ore);
END $fn$;

REVOKE ALL ON FUNCTION public.fn_ment_propunere(integer, integer),
  public.fn_ment_asignare_salveaza(integer, bigint, integer, text, integer, integer),
  public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ment_propunere(integer, integer),
  public.fn_ment_asignare_salveaza(integer, bigint, integer, text, integer, integer),
  public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) TO authenticated;

-- ─── 8. v_logistica_alerte_globale: CTE-ul trepte_service + filtrul „are plan pe trepte cu bază” în TOATE cele 3 CTE-uri vechi ─────
-- Aceleași 8 coloane (nume + tip), proprietarul, drepturile și security_invoker: verificate în același bloc față de citirea de dinainte.
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS
   WITH ultima_fisa_per_activ AS (
           SELECT DISTINCT ON (f.activ_id) f.activ_id,
              f.urmatoarea_km AS urm_km,
              f.urmatoarea_ore AS urm_ore,
              f.urmatoarea_data AS urm_data,
              f.data_fisei AS ultima_fisa_data
             FROM public.logistica_service_fise f
            WHERE ((f.urmatoarea_km IS NOT NULL) OR (f.urmatoarea_data IS NOT NULL) OR (f.urmatoarea_ore IS NOT NULL))
            ORDER BY f.activ_id, f.data_fisei DESC, f.id DESC
          ), pe_trepte AS (
           -- utilajele urmărite pe trepte (plan activ cu bază cunoscută): ies din alertele vechi pe fișe, au rândul lor în trepte_service
           SELECT x.activ_id
             FROM public.logistica_ment_asignari x
            WHERE x.activa AND x.baza_treapta_ore IS NOT NULL
          ), revizii_km AS (
           SELECT 'revizie_km'::text AS tip,
              a.id AS asset_id,
              a.nr_inmatriculare,
              a.marca,
              a.model,
              ((uf.urm_km)::numeric - km.km_live) AS km_ramase,
                  CASE
                      WHEN (((uf.urm_km)::numeric - km.km_live) < (500)::numeric) THEN 'critic'::text
                      WHEN (((uf.urm_km)::numeric - km.km_live) < (1000)::numeric) THEN 'urgent'::text
                      ELSE 'aproape'::text
                  END AS nivel,
              (((((((('Revizie km: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_km)::numeric - km.km_live)) || ' km până la '::text) || uf.urm_km) || ')'::text) AS mesaj
             FROM ((public.logistica_active a
               JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
               JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
            WHERE ((uf.urm_km IS NOT NULL) AND (km.km_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric) AND (((uf.urm_km)::numeric - km.km_live) > (- (50000)::numeric)))
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
          ), revizii_ore AS (
           SELECT 'revizie_ore'::text AS tip,
              a.id AS asset_id,
              a.nr_inmatriculare,
              a.marca,
              a.model,
              ((uf.urm_ore)::numeric - (km.ore_live)::numeric) AS km_ramase,
                  CASE
                      WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (50)::numeric) THEN 'critic'::text
                      WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (100)::numeric) THEN 'urgent'::text
                      ELSE 'aproape'::text
                  END AS nivel,
              (((((((('Revizie ore: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_ore)::numeric - (km.ore_live)::numeric)) || ' ore până la '::text) || uf.urm_ore) || ')'::text) AS mesaj
             FROM ((public.logistica_active a
               JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
               JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
            WHERE ((uf.urm_ore IS NOT NULL) AND (km.ore_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (200)::numeric) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) > (- (5000)::numeric)))
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
          ), revizii_data AS (
           SELECT 'revizie_data'::text AS tip,
              a.id AS asset_id,
              a.nr_inmatriculare,
              a.marca,
              a.model,
              ((uf.urm_data - CURRENT_DATE))::numeric AS km_ramase,
                  CASE
                      WHEN ((uf.urm_data - CURRENT_DATE) < 7) THEN 'critic'::text
                      WHEN ((uf.urm_data - CURRENT_DATE) < 14) THEN 'urgent'::text
                      ELSE 'aproape'::text
                  END AS nivel,
                  CASE
                      WHEN ((uf.urm_data - CURRENT_DATE) < 0) THEN (((((((('Revizie DEPĂȘITĂ: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                      ELSE (((((((('Revizie programată: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' pe '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' ('::text) || (uf.urm_data - CURRENT_DATE)) || ' zile)'::text)
                  END AS mesaj
             FROM (public.logistica_active a
               JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
            WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30) AND ((uf.urm_data - CURRENT_DATE) > '-365'::integer))
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
          ), trepte_service AS (
           -- un rând pe UTILAJ (nu pe operație): treapta următoare + lista restanțelor; „critic” = depășit sau restanțe, „urgent” = cel mult 50 h
           SELECT 'revizie_ore'::text AS tip,
              a.id AS asset_id,
              a.nr_inmatriculare,
              a.marca,
              a.model,
              -- orele rămase până la scadența CEA MAI APROPIATĂ (treapta sau rodajul; r1 P2): aceeași valoare care decide nivelul
              (LEAST(t.ore_ramase, t.rodaj_ramase_ore))::numeric AS km_ramase,
                  CASE
                      WHEN (t.nivel = 'depasit'::text) THEN 'critic'::text
                      ELSE 'urgent'::text
                  END AS nivel,
              (((((((('Service '::text || COALESCE((t.eticheta_ore)::text, '?'::text)) || ' h: '::text) || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text))
                || CASE
                      WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text
                      WHEN (t.ore_ramase < 0) THEN ((((' (depășit cu '::text || abs(t.ore_ramase)) || ' h, treapta '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                      ELSE ((((' ('::text || t.ore_ramase) || ' h până la '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                   END)
                || CASE
                      WHEN (t.nr_restante > 0) THEN ('; restanțe: '::text || (SELECT string_agg((r.value ->> 'denumire'::text), ', '::text ORDER BY r.ordinality) FROM jsonb_array_elements(t.restante) WITH ORDINALITY r(value, ordinality)))
                      ELSE ''::text
                   END)
                || CASE
                      WHEN (t.rodaj_ramase_ore < 0) THEN (('; rodaj depășit cu '::text || abs(t.rodaj_ramase_ore)) || ' h'::text)
                      WHEN (t.rodaj_ramase_ore IS NOT NULL) THEN (('; rodaj în '::text || t.rodaj_ramase_ore) || ' h'::text)
                      ELSE ''::text
                   END) AS mesaj
             FROM (public.logistica_active a
               JOIN public.v_ment_trepte_stare t ON ((t.activ_id = a.id)))
            WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text])) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false))
          ), telemetrie_veche AS (
           SELECT 'telemetrie_veche'::text AS tip,
              NULL::integer AS asset_id,
              NULL::text AS nr_inmatriculare,
              NULL::text AS marca,
              NULL::text AS model,
              ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)))::numeric AS km_ramase,
                  CASE
                      WHEN ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 14) THEN 'critic'::text
                      WHEN ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7) THEN 'urgent'::text
                      ELSE 'aproape'::text
                  END AS nivel,
              (((('Ultima telemetrie EvoGPS: acum '::text || (CURRENT_DATE - max(logistica_telemetrie_zilnica.data))) || ' zile ('::text) || to_char((max(logistica_telemetrie_zilnica.data))::timestamp with time zone, 'DD.MM.YYYY'::text)) || ')'::text) AS mesaj
             FROM public.logistica_telemetrie_zilnica
            WHERE (logistica_telemetrie_zilnica.sursa = 'evogps'::text)
           HAVING ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7)
          )
   SELECT revizii_km.tip, revizii_km.asset_id, revizii_km.nr_inmatriculare, revizii_km.marca, revizii_km.model, revizii_km.km_ramase, revizii_km.nivel, revizii_km.mesaj
     FROM revizii_km
  UNION ALL
   SELECT revizii_ore.tip, revizii_ore.asset_id, revizii_ore.nr_inmatriculare, revizii_ore.marca, revizii_ore.model, revizii_ore.km_ramase, revizii_ore.nivel, revizii_ore.mesaj
     FROM revizii_ore
  UNION ALL
   SELECT revizii_data.tip, revizii_data.asset_id, revizii_data.nr_inmatriculare, revizii_data.marca, revizii_data.model, revizii_data.km_ramase, revizii_data.nivel, revizii_data.mesaj
     FROM revizii_data
  UNION ALL
   SELECT trepte_service.tip, trepte_service.asset_id, trepte_service.nr_inmatriculare, trepte_service.marca, trepte_service.model, trepte_service.km_ramase, trepte_service.nivel, trepte_service.mesaj
     FROM trepte_service
  UNION ALL
   SELECT telemetrie_veche.tip, telemetrie_veche.asset_id, telemetrie_veche.nr_inmatriculare, telemetrie_veche.marca, telemetrie_veche.model, telemetrie_veche.km_ramase, telemetrie_veche.nivel, telemetrie_veche.mesaj
     FROM telemetrie_veche;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl THEN RAISE EXCEPTION '20270302c: drepturile view-ului s-au schimbat (% -> %)', v_acl, v_acl2; END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_col2 IS DISTINCT FROM v_col OR v_col IS DISTINCT FROM 'tip:text,asset_id:integer,nr_inmatriculare:text,marca:text,model:text,km_ramase:numeric,nivel:text,mesaj:text' THEN
    RAISE EXCEPTION '20270302c: coloanele view-ului (% -> %)', v_col, v_col2;
  END IF;
END $view$;

-- ─── 9. Postcondiții ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE
  v_tab regclass[] := ARRAY['public.logistica_ment_sabloane'::regclass, 'public.logistica_ment_sablon_linii'::regclass, 'public.logistica_ment_asignari'::regclass,
                            'public.logistica_ment_servicii'::regclass, 'public.logistica_ment_efectuari'::regclass];
  v_seq regclass[] := ARRAY['public.logistica_ment_sabloane_id_seq'::regclass, 'public.logistica_ment_sablon_linii_id_seq'::regclass,
                            'public.logistica_ment_asignari_id_seq'::regclass, 'public.logistica_ment_servicii_id_seq'::regclass, 'public.logistica_ment_efectuari_id_seq'::regclass];
  v_rpc regprocedure[] := ARRAY['public.fn_ment_propunere(integer,integer)'::regprocedure,
                                'public.fn_ment_asignare_salveaza(integer,bigint,integer,text,integer,integer)'::regprocedure,
                                'public.fn_ment_service_finalizeaza(uuid,integer,integer,integer,integer,date,jsonb,text)'::regprocedure];
  v_calc regprocedure[] := ARRAY['public.fn_ment_prag_ore()'::regprocedure, 'public.fn_ment_treapta_tinta(integer,integer,integer)'::regprocedure,
                                 'public.fn_ment_eticheta(bigint,integer)'::regprocedure, 'public.fn_ment_asteptate(bigint,integer)'::regprocedure];
  v_int regprocedure[] := ARRAY['public.fn_ment_poate_service()'::regprocedure, 'public.fn_ment_tg_sablon()'::regprocedure, 'public.fn_ment_tg_sablon_linie()'::regprocedure,
                                'public.fn_ment_tg_dovada_fisa()'::regprocedure, 'public.fn_ment_tg_dovada_intrare()'::regprocedure];
  v_v regclass := 'public.v_ment_trepte_stare'::regclass;
  v_a regclass := 'public.v_logistica_alerte_globale'::regclass;
  v_t regclass;
  v_p regprocedure;
  v_rol text;
  v_dr text;
  v_def text;
BEGIN
  -- tabelele: RLS activ, exact o politică (SELECT pentru authenticated), nicio scriere directă pentru nimeni, citire doar authenticated + service_role
  FOREACH v_t IN ARRAY v_tab LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = v_t) OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = v_t) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = v_t AND p.polcmd = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND pg_get_expr(p.polqual, p.polrelid) = '(auth.uid() IS NOT NULL)') THEN
      RAISE EXCEPTION '20270302c post: RLS / politica tabelului %', v_t;
    END IF;
    FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      -- has_table_privilege(rol, t, 'A,B') = adevărat dacă e ORICARE: fiecare drept se verifică separat
      FOREACH v_dr IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
        IF has_table_privilege(v_rol, v_t, v_dr) THEN RAISE EXCEPTION '20270302c post: % are % pe %', v_rol, v_dr, v_t; END IF;
      END LOOP;
    END LOOP;
    IF has_table_privilege('anon', v_t, 'SELECT') OR NOT has_table_privilege('authenticated', v_t, 'SELECT') OR NOT has_table_privilege('service_role', v_t, 'SELECT')
       OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = v_t AND a.attnum > 0 AND a.attacl IS NOT NULL)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid = v_t AND x.grantee = 0) THEN
      RAISE EXCEPTION '20270302c post: drepturile de citire pe % (authenticated + service_role, nu anon, nu PUBLIC, nimic pe coloane)', v_t;
    END IF;
  END LOOP;
  FOREACH v_t IN ARRAY v_seq LOOP
    FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      FOREACH v_dr IN ARRAY ARRAY['USAGE', 'SELECT', 'UPDATE'] LOOP
        IF has_sequence_privilege(v_rol, v_t, v_dr) THEN RAISE EXCEPTION '20270302c post: % are % pe %', v_rol, v_dr, v_t; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  -- unicitățile (L16) și FK-urile spre tabelele existente (fără CASCADE: istoricul nu dispare odată cu fișa / utilajul)
  IF (SELECT count(*) FROM pg_index i WHERE i.indrelid = ANY (v_tab) AND i.indisunique AND i.indisvalid) <> 13 THEN
    RAISE EXCEPTION '20270302c post: indexurile unice (5 pk + clasa/versiune, sablon/preset/tip, activ activ, activ/versiune, cheie, fisa, serviciu/preset, intrare)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = ANY (v_tab) AND k.contype = 'f' AND (k.confdeltype <> 'a' OR k.confupdtype <> 'a'))
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = ANY (v_tab) AND k.contype = 'f') <> 12 THEN
    RAISE EXCEPTION '20270302c post: FK-urile tabelelor noi (12, toate NO ACTION)';
  END IF;
  -- RPC-urile: DEFINER, proprietar postgres, search_path fix, EXECUTE doar authenticated
  FOREACH v_p IN ARRAY v_rpc LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270302c post: RPC % (DEFINER / owner / search_path / EXECUTE)', v_p;
    END IF;
  END LOOP;
  -- funcțiile de calcul: INVOKER (fără drepturi în plus), search_path fix, EXECUTE pentru authenticated + service_role (view-ul le cheamă), nu anon
  FOREACH v_p IN ARRAY v_calc LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND NOT p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR NOT has_function_privilege('service_role', v_p, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270302c post: functia de calcul % (INVOKER / search_path / EXECUTE)', v_p;
    END IF;
  END LOOP;
  -- funcțiile interne (dreptul, trigger-ele): fără EXECUTE pentru nimeni din API
  FOREACH v_p IN ARRAY v_int LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('authenticated', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270302c post: functia interna % (owner / search_path / fara EXECUTE)', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'fn_ment_') <> 12 THEN
    RAISE EXCEPTION '20270302c post: exact 12 functii fn_ment_*';
  END IF;
  -- trigger-ele șablonului: exact cele două; pe fișe / intrări: cel vechi + gărzile dovezii (BEFORE UPDATE, pe rând)
  IF (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = ANY (v_tab) AND NOT t.tgisinternal) IS DISTINCT FROM 'lms_garda,lmsl_garda' THEN
    RAISE EXCEPTION '20270302c post: trigger-ele tabelelor noi';
  END IF;
  IF (SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY c.relname, t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE t.tgrelid IN ('public.logistica_service_fise'::regclass, 'public.logistica_service_intrari'::regclass) AND NOT t.tgisinternal)
     IS DISTINCT FROM 'logistica_service_fise.lmsv_dovada_fisa:19:fn_ment_tg_dovada_fisa,logistica_service_fise.lsf_touch_updated:19:tg_lsf_touch_updated,logistica_service_intrari.lme_dovada_intrare:19:fn_ment_tg_dovada_intrare' THEN
    RAISE EXCEPTION '20270302c post: trigger-ele de pe fise / intrari';
  END IF;
  -- view-ul de stare: security_invoker, proprietarul, citire authenticated + service_role
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_v AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = v_v) IS DISTINCT FROM 'postgres'
     OR has_table_privilege('anon', v_v, 'SELECT') OR NOT has_table_privilege('authenticated', v_v, 'SELECT') OR NOT has_table_privilege('service_role', v_v, 'SELECT')
     OR has_table_privilege('authenticated', v_v, 'INSERT') OR has_table_privilege('authenticated', v_v, 'UPDATE') OR has_table_privilege('authenticated', v_v, 'DELETE') THEN
    RAISE EXCEPTION '20270302c post: v_ment_trepte_stare (security_invoker / proprietar / drepturi)';
  END IF;
  -- view-ul de alerte: security_invoker, proprietarul, filtrul în TOATE cele 3 CTE-uri vechi, CTE-ul nou în UNION
  v_def := pg_get_viewdef(v_a, true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_a AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_a) <> 1
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = v_a) IS DISTINCT FROM 'postgres'
     OR (length(v_def) - length(replace(v_def, 'FROM pe_trepte pt', ''))) / length('FROM pe_trepte pt') <> 3
     OR (length(v_def) - length(replace(v_def, 'WHERE pt.activ_id = a.id', ''))) / length('WHERE pt.activ_id = a.id') <> 3
     OR v_def NOT LIKE '%FROM trepte_service%' OR v_def NOT LIKE '%JOIN v_ment_trepte_stare t ON t.activ_id = a.id%'
     OR md5(v_def) = '23e99915a1f99c1356e70260d041d10a' THEN
    RAISE EXCEPTION '20270302c post: v_logistica_alerte_globale (security_invoker / proprietar / filtrul in cele 3 CTE / CTE-ul nou)';
  END IF;
  -- dependentul v_declaratie_tehnica_status: neatins (md5-ul de după 20270229d)
  IF to_regclass('public.v_declaratie_tehnica_status') IS NOT NULL
     AND md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270302c post: v_declaratie_tehnica_status s-a schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302c_logistica_mentenanta_trepte:' || txid_current() THEN
    RAISE EXCEPTION '20270302c: garda finala invalida';
  END IF;
END $post$;
