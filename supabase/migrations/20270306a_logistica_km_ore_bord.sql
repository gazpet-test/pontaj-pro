-- Version 20270306100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270306a — Logistică: km / ore CURENTE = ultima citire de BORD + parcursul EvoGPS de după ea (TKT-2026-0380, TKT-2026-0413).
--   Concluzia owner-ului (19.12.2026): realul e contorul de BORD (cel scris la alimentare); EvoGPS nu e calibrat pe bord (trackere cu
--   kilometrajul altul decât bordul, offset-uri de mii / zeci de mii de km, factori de 1–3 %, nume de trackere tăiate potrivite aproximativ).
--   Până acum v_active_km_ore.km_live / ore_live = MAXIMUL tuturor surselor (activ, alimentări, fișe, telemetrie), iar trigger-ul de telemetrie
--   urca km_actuali la kilometrajul EvoGPS → reviziile „depășite” deși erau făcute. Specificația: docs/logistica/KM_ORE_BORD.md.
-- Ce face (o tranzacție; tranzacția o deschide runner-ul, fișierul nu are BEGIN / COMMIT):
--   * v_km_ore_citiri_bord (security_invoker): toate citirile de bord datate (alimentări km / ore, fișe de service km / ore, ajustările manuale
--     din jurnalul logistica_active_km_ore_ajustari, orele cumulate FleetLink) + „acceptata” = citirea face parte din cel mai „greu” șir de
--     citiri care se potrivesc două câte două (scădere ≤ prag, creștere ≤ maxim pe zi × zile), judecat de la ultima ajustare manuală încolo
--     (regula exactă la secțiunea 1). Greșelile de tastare (12345 după 370.000, chiar scrisă de două ori; umpluturi 1234 repetate; o cifră
--     lipsă) rămân în afara șirului → respinse, nu devin bază.
--   * v_active_km_ore_bord (security_invoker): pe activ și tip (km / ore): ancora = capătul șirului acceptat (ultima citire acceptată),
--     parcursul EvoGPS de DUPĂ ziua ancorei (km: suma total_km_zi; ore: suma orelor de motor pe zi) DOAR din rândurile
--     sigure (nume de tracker legat de un singur activ și potrivire care nu e „fuzzy”, sau alias explicit în evogps_alias), câte rânduri au fost
--     lăsate deoparte, câte citiri de bord au fost respinse, valoarea curentă = ancora + parcursul.
--   * v_active_km_ore: ACELEAȘI 12 coloane (nume, tipuri, ordine), aceleași drepturi și același proprietar; km_live / ore_live = valoarea
--     curentă de mai sus când există o ancoră de bord, altfel maximul surselor ca înainte. Restul coloanelor (km_manual, km_din_*, ore_din_*)
--     neschimbate. Dependenții (v_logistica_alerte_globale, v_ment_trepte_stare) rămân neatinși și citesc noua valoare.
--   * trg_km_ore_ajustare_aplica (AFTER INSERT pe logistica_active_km_ore_ajustari, SECURITY INVOKER): jurnalul ajustării scrie km / ore pe
--     activ în aceeași instrucțiune (atomic: un refuz al activului anulează și jurnalul); zecimalele se refuză.
--   * fn_update_km_actuali_din_telemetrie: nu mai scrie km_actuali din telemetrie (EvoGPS ≠ bord); partea de ore (ore_actuale_evogps) e
--     identică. Istoricul EvoGPS nu se șterge și nu se modifică.
-- Pragurile (o singură definiție în BD, L19): public.fn_km_ore_praguri() — km scădere 2.000 / maxim 1.000 km pe zi; ore scădere 200 /
--   maxim 24 h pe zi; aceleași valori ca PRAG_CITIRI din src/lib/citiriBord.js (paritate testată în scripts/pglite/test_logistica_km_ore_bord_local.mjs).
-- Ziua de azi și ziua ajustării: Europe/Bucharest (L17). Citirile cu data în viitor nu intră.
-- Citire: toate tabelele-sursă au SELECT pentru orice cont logat (politicile din dump), deci valoarea e aceeași pentru toți cei care o văd.
-- Ordinea lock-urilor (L06): v_active_km_ore (ACCESS EXCLUSIVE doar pe view, prin ALTER VIEW … OWNER) → funcția (ALTER FUNCTION … OWNER) →
--   tabelele-sursă ACCESS SHARE (nu blochează scrierile). Cititorii view-ului iau aceeași ordine (view → tabele).
-- Fișa de securitate: nu citește conținut extern, nu trimite mesaje, nu atinge bani / drepturi; view-urile doar citesc; trigger-ul de telemetrie
--   scrie mai puțin decât înainte; trigger-ul jurnalului de ajustări scrie pe activ exact ce scria deja ecranul, cu drepturile apelantului. Nicio corectură de date aici (lista propusă merge separat la owner).
-- Preflight (sub lock): v_active_km_ore = md5 2ed497be75fd2d1f74200f0d693bfbdc (verificat pe producție de 20270302c), coloanele lui;
--   fn_update_km_actuali_din_telemetrie = md5 4dd19f90f3117ab5898dd0f9acaa74b5 (verificat de 20270302a), DEFINER, proprietar postgres;
--   coloanele citite din tabelele-sursă au forma din dump; obiectele noi lipsesc.
-- Revenire: supabase/revenire/20270306a_logistica_km_ore_bord_ROLLBACK.sql (definiția veche a view-ului și corpul vechi al funcției, apoi
--   scoate cele 2 view-uri noi).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306a_logistica_km_ore_bord:' || txid_current() THEN
    RAISE EXCEPTION '20270306a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270306a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306a: necesita READ COMMITTED';
  END IF;
  -- lock-ul pe view nu stă la coadă în spatele unor tranzacții lungi (ar bloca ecranele de service / alertele)
  PERFORM set_config('lock_timeout', '2000ms', true);
  -- deparsarea view-urilor (pg_get_viewdef) depinde de search_path: fix, ca textul comparat să fie cel calculat
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $garda$;

DO $stare$ BEGIN
  IF to_regclass('public.v_km_ore_citiri_bord') IS NOT NULL OR to_regclass('public.v_active_km_ore_bord') IS NOT NULL
     OR to_regprocedure('public.fn_km_ore_praguri()') IS NOT NULL OR to_regprocedure('public.fn_km_ore_ajustare_aplica()') IS NOT NULL THEN
    RAISE EXCEPTION '20270306a: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.v_active_km_ore') IS NULL OR to_regclass('public.logistica_active') IS NULL OR to_regclass('public.logistica_alimentari') IS NULL
     OR to_regclass('public.logistica_service_fise') IS NULL OR to_regclass('public.logistica_active_km_ore_ajustari') IS NULL
     OR to_regclass('public.logistica_telemetrie_zilnica') IS NULL OR to_regclass('public.evogps_alias') IS NULL
     OR to_regprocedure('public.fn_update_km_actuali_din_telemetrie()') IS NULL THEN
    RAISE EXCEPTION '20270306a: lipsesc obiectele de baza';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270306a: v_active_km_ore nu e un view al lui postgres';
  END IF;
END $stare$;

-- lock pe view și pe funcție ÎNAINTEA verificării definițiilor (L14): ALTER … OWNER TO proprietarul actual (verificat: postgres) nu schimbă
-- nimic, dar ia ACCESS EXCLUSIVE DOAR pe view / pe funcție (LOCK TABLE pe un view ar bloca recursiv tabelele lui). Apoi tabelele-sursă în
-- ACCESS SHARE: forma coloanelor nu se mai poate schimba până la COMMIT, alimentările / importurile continuă.
ALTER VIEW public.v_active_km_ore OWNER TO postgres;
ALTER FUNCTION public.fn_update_km_actuali_din_telemetrie() OWNER TO postgres;
LOCK TABLE public.logistica_active, public.logistica_alimentari, public.logistica_service_fise,
  public.logistica_telemetrie_zilnica, public.evogps_alias IN ACCESS SHARE MODE;
-- jurnalul de ajustări primește un trigger: SHARE ROW EXCLUSIVE (ce cere CREATE TRIGGER), luat înainte de verificarea trigger-elor lui
LOCK TABLE public.logistica_active_km_ore_ajustari IN SHARE ROW EXCLUSIVE MODE;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) IS DISTINCT FROM '2ed497be75fd2d1f74200f0d693bfbdc' THEN
    RAISE EXCEPTION '20270306a: definitia v_active_km_ore nu e cea revizuita (md5 %) — nimic schimbat', md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true));
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'activ_id:integer,km_live:numeric,ore_live:integer,km_manual:integer,km_din_alimentari:integer,km_din_service:integer,'
       || 'km_din_telemetrie:numeric,ultima_telemetrie_data:date,ore_manual:integer,ore_din_alimentari:integer,ore_din_service:integer,ore_din_telemetrie:integer'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_active_km_ore'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_active_km_ore'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270306a: coloanele / optiunile v_active_km_ore nu sunt cele revizuite — nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'trigger'::regtype
                   AND md5(replace(p.prosrc, chr(13), '')) = '4dd19f90f3117ab5898dd0f9acaa74b5') THEN
    RAISE EXCEPTION '20270306a: fn_update_km_actuali_din_telemetrie nu e cea revizuita — nimic schimbat';
  END IF;
  -- coloanele citite de view-urile noi: forma din dump-ul clonei 177 (+ 20270302a pe telemetrie)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_alimentari'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'active_id', 'data_alimentare', 'km_la_alimentare', 'ore_la_alimentare'))
       IS DISTINCT FROM 'active_id:integer,data_alimentare:date,id:integer,km_la_alimentare:integer,ore_la_alimentare:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_service_fise'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'activ_id', 'data_fisei', 'km_intrare', 'km_iesire', 'ore_intrare', 'ore_iesire'))
       IS DISTINCT FROM 'activ_id:bigint,data_fisei:date,id:bigint,km_iesire:integer,km_intrare:integer,ore_iesire:integer,ore_intrare:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'activ_id', 'km_nou', 'ore_nou', 'created_at'))
       IS DISTINCT FROM 'activ_id:bigint,created_at:timestamp with time zone,id:bigint,km_nou:numeric,ore_nou:numeric'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'asset_id', 'data', 'total_km_zi', 'ore_motor_secunde', 'sursa', 'raw_data'))
       IS DISTINCT FROM 'asset_id:integer,data:date,id:bigint,ore_motor_secunde:integer,raw_data:jsonb,sursa:text,total_km_zi:numeric(10,2)'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.evogps_alias'::regclass AND NOT a.attisdropped AND a.attname IN ('evogps_name', 'asset_id', 'activ'))
       IS DISTINCT FROM 'activ:boolean,asset_id:bigint,evogps_name:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
        WHERE a.attrelid = 'public.logistica_active'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'km_actuali', 'ore_functionare_actuale'))
       IS DISTINCT FROM 'id:integer,km_actuali:integer,ore_functionare_actuale:integer' THEN
    RAISE EXCEPTION '20270306a: coloanele tabelelor-sursa nu au forma asteptata — nimic schimbat';
  END IF;
  -- jurnalul de ajustări: fără trigger-e (trigger-ul nou e singurul care scrie din el); CHECK-ul activului (refuzul care anulează jurnalul)
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT t.tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.logistica_active'::regclass AND k.conname = 'check_active_ore_km_sanity' AND k.contype = 'c') THEN
    RAISE EXCEPTION '20270306a: jurnalul de ajustari are trigger-e sau CHECK-ul activului lipseste — nimic schimbat';
  END IF;
  -- unicitatea alias-urilor active pe nume (o singură legare explicită pe nume): indexul din dump
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.evogps_alias'::regclass AND i.indisunique AND i.indisvalid
                   AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX uq_evogps_alias_name ON public.evogps_alias USING btree (lower(evogps_name)) WHERE activ') THEN
    RAISE EXCEPTION '20270306a: indexul unic uq_evogps_alias_name lipseste sau e altul — nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Pragurile: o singură definiție în BD (L19), aceleași valori ca PRAG_CITIRI din src/lib/citiriBord.js ─────────────
-- regres = cât poate scădea o citire față de vecinul ei; max_pe_zi = creșterea maximă pe zi (km / h). Doar constante (nu citește nimic);
-- EXECUTE pentru authenticated / service_role, pentru că view-urile security_invoker o cheamă cu rolul cititorului.
CREATE FUNCTION public.fn_km_ore_praguri() RETURNS TABLE (tip text, regres numeric, max_pe_zi numeric)
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT v.tip, v.regres, v.max_pe_zi
    FROM (VALUES ('km'::text, 2000::numeric, 1000::numeric), ('ore'::text, 200::numeric, 24::numeric)) v(tip, regres, max_pe_zi)
$fn$;
REVOKE ALL ON FUNCTION public.fn_km_ore_praguri() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_km_ore_praguri() TO authenticated, service_role;

-- ─── 1. Citirile de bord: cel mai lung șir de citiri care se potrivesc ─────────────────────────────────────────────────
-- Două citiri a (mai veche) și b „se potrivesc” dacă b nu scade sub a cu mai mult de regres și nu crește peste a cu mai mult de
-- max_pe_zi × (zilele dintre ele + 1). Ordinea citirilor unui activ (pe tip): data; în aceeași zi valoarea crescător, ajustările manuale la
-- urmă, între ele după ora salvării (created_at), apoi id.
-- Segmentul judecat: de la ULTIMA ajustare manuală (inclusiv; corectura omului, ex. bord înlocuit) încolo, cel mult ultimele 60 de citiri.
-- În segment se caută cel mai „greu” șir de citiri care se potrivesc două câte două, în ordine (greșelile de tastare sunt puține și nu
-- se potrivesc cu restul). Greutatea: fiecare citire care crește față de cea dinainte din șir +1; o citire EGALĂ cu cea dinainte +0,1
-- (un utilaj oprit rămâne valid, dar o umplutură scrisă de multe ori — 1234, 1234, 1234 — nu întrece un șir real); ajustarea manuală de la
-- începutul segmentului pornește cu 2 (o citire verificată de om), nu obligatoriu: o ajustare greșită (ex. „245.097” = 245 km) pierde în fața
-- unui șir real, dar două greșeli după o ajustare bună nu o întrec. Se alege șirul cel mai greu; la egalitate cel care se termină cu
-- valoarea mai mare (greșelile sunt aproape mereu în jos: cifră lipsă, 12345), apoi cel mai recent.
-- Citirile șirului ales = acceptate; restul segmentului = respinse (de verificat); citirile dinaintea segmentului = NULL (istoric nejudecat).
-- Un șir fără nicio legătură (greutate 1, o singură citire) nu se acceptă când segmentul are mai multe citiri (citiri care se contrazic).
-- Exemple: 12345 scris de două ori după 370.000 → respinse; fișa cu 413.000 (de două ori) urmată de un șir lung de 324.xxx → respinsă.
CREATE VIEW public.v_km_ore_citiri_bord WITH (security_invoker = on) AS
WITH RECURSIVE azi AS (
  SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS zi
), citiri AS (
  SELECT al.active_id::bigint AS activ_id, 'km'::text AS tip, al.km_la_alimentare::numeric AS val, al.data_alimentare AS data,
         'alimentare'::text AS sursa, al.id::bigint AS sursa_id, NULL::timestamptz AS moment
    FROM public.logistica_alimentari al WHERE al.km_la_alimentare > 0
  UNION ALL
  SELECT al.active_id::bigint, 'ore'::text, al.ore_la_alimentare::numeric, al.data_alimentare, 'alimentare'::text, al.id::bigint, NULL::timestamptz
    FROM public.logistica_alimentari al WHERE al.ore_la_alimentare > 0
  UNION ALL
  SELECT f.activ_id, 'km'::text, GREATEST(f.km_intrare, f.km_iesire)::numeric, f.data_fisei, 'fisa'::text, f.id, NULL::timestamptz
    FROM public.logistica_service_fise f WHERE GREATEST(f.km_intrare, f.km_iesire) > 0
  UNION ALL
  SELECT f.activ_id, 'ore'::text, GREATEST(f.ore_intrare, f.ore_iesire)::numeric, f.data_fisei, 'fisa'::text, f.id, NULL::timestamptz
    FROM public.logistica_service_fise f WHERE GREATEST(f.ore_intrare, f.ore_iesire) > 0
  UNION ALL
  -- ajustarea manuală: și zero e o citire (contor înlocuit); NULL = câmpul nu a fost ajustat
  SELECT j.activ_id, 'km'::text, j.km_nou, (j.created_at AT TIME ZONE 'Europe/Bucharest')::date, 'ajustare'::text, j.id, j.created_at
    FROM public.logistica_active_km_ore_ajustari j WHERE j.km_nou >= 0
  UNION ALL
  SELECT j.activ_id, 'ore'::text, j.ore_nou, (j.created_at AT TIME ZONE 'Europe/Bucharest')::date, 'ajustare'::text, j.id, j.created_at
    FROM public.logistica_active_km_ore_ajustari j WHERE j.ore_nou >= 0
  UNION ALL
  SELECT t.asset_id::bigint, 'ore'::text, round(t.ore_motor_secunde::numeric / 3600.0), t.data, 'fleetlink'::text, t.id, NULL::timestamptz
    FROM public.logistica_telemetrie_zilnica t WHERE t.sursa = 'fleetlink' AND t.ore_motor_secunde > 0
), toate AS (
  SELECT c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id, p.regres, p.max_pe_zi,
         row_number() OVER (PARTITION BY c.activ_id, c.tip ORDER BY c.data, (c.sursa = 'ajustare'), c.moment, c.val, c.sursa, c.sursa_id) AS ordine,
         count(*) OVER (PARTITION BY c.activ_id, c.tip) AS n_total
    FROM citiri c
    JOIN public.fn_km_ore_praguri() p ON p.tip = c.tip
   WHERE c.data <= (SELECT azi.zi FROM azi)
), inceput AS (
  SELECT t.activ_id, t.tip, max(t.n_total) AS n_total,
         GREATEST(COALESCE(max(t.ordine) FILTER (WHERE t.sursa = 'ajustare'), 1), max(t.n_total) - 59) AS de_la
    FROM toate t
   GROUP BY t.activ_id, t.tip
), seg AS (
  SELECT t.activ_id, t.tip, t.val, t.data, t.sursa, t.ordine, t.regres, t.max_pe_zi,
         t.ordine - i.de_la + 1 AS rn, i.n_total - i.de_la + 1 AS n_seg
    FROM toate t
    JOIN inceput i ON i.activ_id = t.activ_id AND i.tip = t.tip
   WHERE t.ordine >= i.de_la
), dp AS (
  -- pe rândul rn: vals / datas = citirile 1..rn ale segmentului; lens[k] = greutatea celui mai greu șir care se termină la k; prevs[k] = citirea
  -- dinaintea lui k în acel șir (0 = niciuna)
  SELECT s.activ_id, s.tip, s.rn, s.n_seg, s.regres, s.max_pe_zi,
         ARRAY[s.val] AS vals, ARRAY[s.data] AS datas,
         ARRAY[CASE WHEN s.sursa = 'ajustare' THEN 2 ELSE 1 END::numeric] AS lens, ARRAY[0] AS prevs
    FROM seg s
   WHERE s.rn = 1
  UNION ALL
  SELECT s.activ_id, s.tip, s.rn, d.n_seg, d.regres, d.max_pe_zi,
         d.vals || s.val, d.datas || s.data, d.lens || COALESCE(b.len, 1::numeric), d.prevs || COALESCE(b.k, 0)
    FROM dp d
    JOIN seg s ON s.activ_id = d.activ_id AND s.tip = d.tip AND s.rn = d.rn + 1
    LEFT JOIN LATERAL (
      SELECT g.k, d.lens[g.k] + CASE WHEN s.val = d.vals[g.k] THEN 0.1 ELSE 1 END AS len
        FROM generate_subscripts(d.vals, 1) AS g(k)
       WHERE s.val >= d.vals[g.k] - d.regres AND s.val <= d.vals[g.k] + d.max_pe_zi * ((s.data - d.datas[g.k]) + 1)
       ORDER BY d.lens[g.k] + CASE WHEN s.val = d.vals[g.k] THEN 0.1 ELSE 1 END DESC, g.k DESC
       LIMIT 1) b ON true
), capat AS (
  -- capătul șirului ales: cel mai greu, apoi valoarea cea mai mare, apoi cel mai recent; un șir fără legătură doar dacă segmentul are o citire
  SELECT d.activ_id, d.tip, e.k, d.prevs
    FROM dp d
   CROSS JOIN LATERAL (
      SELECT g.k FROM generate_subscripts(d.vals, 1) AS g(k)
       ORDER BY d.lens[g.k] DESC, d.vals[g.k] DESC, g.k DESC
       LIMIT 1) e
   WHERE d.rn = d.n_seg AND (d.lens[e.k] > 1 OR d.n_seg = 1)
), sir AS (
  SELECT c.activ_id, c.tip, c.k, c.prevs FROM capat c
  UNION ALL
  SELECT s.activ_id, s.tip, s.prevs[s.k], s.prevs FROM sir s WHERE s.prevs[s.k] > 0
), sir_ag AS (
  SELECT x.activ_id, x.tip, array_agg(x.k) AS ks FROM sir x GROUP BY x.activ_id, x.tip
)
SELECT t.activ_id, t.tip, t.val, t.data, t.sursa, t.sursa_id,
       CASE WHEN t.ordine < i.de_la THEN NULL::boolean ELSE COALESCE((t.ordine - i.de_la + 1)::integer = ANY (sa.ks), false) END AS acceptata
  FROM toate t
  JOIN inceput i ON i.activ_id = t.activ_id AND i.tip = t.tip
  LEFT JOIN sir_ag sa ON sa.activ_id = t.activ_id AND sa.tip = t.tip;
COMMENT ON VIEW public.v_km_ore_citiri_bord IS '20270306a: citirile de bord datate (alimentări, fișe, ajustări manuale, ore FleetLink) cu acceptata = în cel mai lung șir de citiri care se potrivesc (NULL = înaintea segmentului judecat). Pragurile = PRAG_CITIRI din src/lib/citiriBord.js.';
-- drepturile implicite ale schemei (ALTER DEFAULT PRIVILEGES) dau tot tuturor rolurilor API: se scot toate, apoi doar citire
REVOKE ALL ON public.v_km_ore_citiri_bord FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_km_ore_citiri_bord TO authenticated, service_role;

-- ─── 2. Valoarea curentă pe activ: ancora de bord + parcursul EvoGPS sigur de după ea ──────────────────────────────────
-- Un rând EvoGPS e „sigur” pentru activul lui dacă: numele trackerului e legat explicit de activ (evogps_alias activ), SAU numele nu apare pe
-- niciun alt activ și potrivirea nu a fost „fuzzy”. Rândurile zilelor imposibile (peste maximul pe zi) nu se adună. Ce nu e sigur se numără.
CREATE VIEW public.v_active_km_ore_bord WITH (security_invoker = on) AS
WITH azi AS (
  SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS zi
), citiri AS MATERIALIZED (
  SELECT c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id, c.acceptata FROM public.v_km_ore_citiri_bord c
), ancora AS (
  -- capătul șirului acceptat (în aceeași zi șirul e crescător; o ajustare începe segmentul, deci citirile mai vechi nu sunt acceptate)
  SELECT DISTINCT ON (c.activ_id, c.tip) c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id
    FROM citiri c
   WHERE c.acceptata
   ORDER BY c.activ_id, c.tip, c.data DESC, c.val DESC, c.sursa DESC, c.sursa_id DESC
), respinse AS (
  SELECT c.activ_id, c.tip, count(*) AS n
    FROM citiri c
   WHERE NOT c.acceptata
   GROUP BY c.activ_id, c.tip
), nume_multi AS (
  SELECT t.raw_data ->> 'evogps_name' AS nume
    FROM public.logistica_telemetrie_zilnica t
   WHERE t.sursa = 'evogps' AND (t.raw_data ->> 'evogps_name') IS NOT NULL
   GROUP BY t.raw_data ->> 'evogps_name'
  HAVING count(DISTINCT t.asset_id) > 1
), evo AS MATERIALIZED (
  -- un rând pe zi și tip (km = total_km_zi, ore = orele de motor ale zilei); bun = sigur și în limitele zilei
  SELECT e.activ_id, v.tip, e.data, v.val, (e.sigur AND v.val >= 0 AND v.val <= p.max_pe_zi) AS bun
    FROM (SELECT t.asset_id::bigint AS activ_id, t.data, t.total_km_zi, t.ore_motor_secunde,
                 (EXISTS (SELECT 1 FROM public.evogps_alias x
                           WHERE x.activ AND x.asset_id = t.asset_id AND lower(x.evogps_name) = lower(t.raw_data ->> 'evogps_name'))
                  OR ((t.raw_data ->> 'evogps_name') IS NOT NULL
                      AND (t.raw_data ->> 'match_type') IS DISTINCT FROM 'fuzzy'
                      AND NOT EXISTS (SELECT 1 FROM nume_multi m WHERE m.nume = (t.raw_data ->> 'evogps_name')))) AS sigur
            FROM public.logistica_telemetrie_zilnica t
           WHERE t.sursa = 'evogps' AND t.data <= (SELECT azi.zi FROM azi)) e
   CROSS JOIN LATERAL (VALUES ('km'::text, e.total_km_zi::numeric), ('ore'::text, e.ore_motor_secunde::numeric / 3600.0)) v(tip, val)
    JOIN public.fn_km_ore_praguri() p ON p.tip = v.tip
   WHERE v.val IS NOT NULL
), parcurs AS (
  -- doar zilele de DUPĂ ziua ancorei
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
COMMENT ON VIEW public.v_active_km_ore_bord IS '20270306a: km / ore curente = ultima citire de bord acceptată + parcursul EvoGPS sigur de după ea (un rând pe activ și tip). Sursa afișată în Service.';
REVOKE ALL ON public.v_active_km_ore_bord FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_active_km_ore_bord TO authenticated, service_role;

-- ─── 3. v_active_km_ore: aceleași coloane, km_live / ore_live din bord ─────────────────────────────────────────────────
-- CREATE OR REPLACE în același bloc cu verificarea: drepturile, proprietarul, opțiunile, coloanele și dependenții rămân EXACT ca înainte.
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_active_km_ore'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore'::regclass AND r.ev_class <> 'public.v_active_km_ore'::regclass;
  CREATE OR REPLACE VIEW public.v_active_km_ore WITH (security_invoker='on') AS
   SELECT a.id AS activ_id,
      CASE WHEN b.km_curent IS NOT NULL THEN round(b.km_curent)
           ELSE GREATEST((a.km_actuali)::numeric, (ka.km_max)::numeric, (kf.km_max)::numeric, kt.km_max) END AS km_live,
      CASE WHEN b.ore_curent IS NOT NULL THEN (round(b.ore_curent))::integer
           ELSE GREATEST(a.ore_functionare_actuale, oa.ore_max, ofi.ore_max, ot.ore_max) END AS ore_live,
      a.km_actuali AS km_manual,
      ka.km_max AS km_din_alimentari,
      kf.km_max AS km_din_service,
      kt.km_max AS km_din_telemetrie,
      kt.ultima_data AS ultima_telemetrie_data,
      a.ore_functionare_actuale AS ore_manual,
      oa.ore_max AS ore_din_alimentari,
      ofi.ore_max AS ore_din_service,
      ot.ore_max AS ore_din_telemetrie
     FROM (((((((public.logistica_active a
       LEFT JOIN ( SELECT logistica_alimentari.active_id,
              max(logistica_alimentari.km_la_alimentare) AS km_max
             FROM public.logistica_alimentari
            WHERE (logistica_alimentari.km_la_alimentare IS NOT NULL)
            GROUP BY logistica_alimentari.active_id) ka ON ((ka.active_id = a.id)))
       LEFT JOIN ( SELECT logistica_alimentari.active_id,
              max(logistica_alimentari.ore_la_alimentare) AS ore_max
             FROM public.logistica_alimentari
            WHERE (logistica_alimentari.ore_la_alimentare IS NOT NULL)
            GROUP BY logistica_alimentari.active_id) oa ON ((oa.active_id = a.id)))
       LEFT JOIN ( SELECT logistica_service_fise.activ_id,
              max(GREATEST(logistica_service_fise.km_iesire, logistica_service_fise.km_intrare)) AS km_max
             FROM public.logistica_service_fise
            WHERE ((logistica_service_fise.km_iesire IS NOT NULL) OR (logistica_service_fise.km_intrare IS NOT NULL))
            GROUP BY logistica_service_fise.activ_id) kf ON ((kf.activ_id = a.id)))
       LEFT JOIN ( SELECT logistica_service_fise.activ_id,
              max(GREATEST(logistica_service_fise.ore_iesire, logistica_service_fise.ore_intrare)) AS ore_max
             FROM public.logistica_service_fise
            WHERE ((logistica_service_fise.ore_iesire IS NOT NULL) OR (logistica_service_fise.ore_intrare IS NOT NULL))
            GROUP BY logistica_service_fise.activ_id) ofi ON ((ofi.activ_id = a.id)))
       LEFT JOIN ( SELECT logistica_telemetrie_zilnica.asset_id,
              max(logistica_telemetrie_zilnica.km_sfarsit_zi) AS km_max,
              max(logistica_telemetrie_zilnica.data) AS ultima_data
             FROM public.logistica_telemetrie_zilnica
            WHERE (logistica_telemetrie_zilnica.km_sfarsit_zi IS NOT NULL)
            GROUP BY logistica_telemetrie_zilnica.asset_id) kt ON ((kt.asset_id = a.id)))
       LEFT JOIN ( SELECT logistica_telemetrie_zilnica.asset_id,
              (max(((logistica_telemetrie_zilnica.ore_motor_secunde)::numeric / 3600.0)))::integer AS ore_max
             FROM public.logistica_telemetrie_zilnica
            WHERE ((logistica_telemetrie_zilnica.ore_motor_secunde IS NOT NULL) AND (logistica_telemetrie_zilnica.ore_motor_secunde > 0))
            GROUP BY logistica_telemetrie_zilnica.asset_id) ot ON ((ot.asset_id = a.id)))
       LEFT JOIN ( SELECT v_active_km_ore_bord.activ_id,
              max(v_active_km_ore_bord.valoare_curenta) FILTER (WHERE (v_active_km_ore_bord.tip = 'km'::text)) AS km_curent,
              max(v_active_km_ore_bord.valoare_curenta) FILTER (WHERE (v_active_km_ore_bord.tip = 'ore'::text)) AS ore_curent
             FROM public.v_active_km_ore_bord
            GROUP BY v_active_km_ore_bord.activ_id) b ON ((b.activ_id = a.id)));
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore'::regclass AND r.ev_class <> 'public.v_active_km_ore'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270306a: v_active_km_ore si-a schimbat drepturile / coloanele / dependentii (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $view$;

-- ─── 3b. Ajustarea manuală: jurnalul și activul în aceeași instrucțiune ─────────────────────────────────────────────────
-- Jurnalul logistica_active_km_ore_ajustari devine sursă de calcul (ancora). Ecranul scria jurnalul și apoi activul în două cereri: o a doua
-- cerere eșuată (CHECK-ul activului, rețea) lăsa în jurnal o valoare refuzată. Trigger-ul de mai jos scrie activul în aceeași instrucțiune
-- cu jurnalul: dacă activul refuză (CHECK, rând invizibil), nici jurnalul nu se salvează (L02). SECURITY INVOKER: rulează cu drepturile
-- apelantului (politicile existente îi permit deja UPDATE pe activ), deci nu dă niciun drept nou. Valorile cu zecimale se refuză (km / ore
-- de bord sunt întregi; „245.097” era 245.097 km scris cu punct). Cererea a doua a ecranului (UPDATE cu aceleași valori) rămâne inofensivă.
-- Ordinea lock-urilor: rândul nou din jurnal (FK = KEY SHARE pe activ) → rândul activului (UPDATE), aceeași ordine ca ecranul.
CREATE FUNCTION public.fn_km_ore_ajustare_aplica() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF (NEW.km_nou IS NOT NULL AND NEW.km_nou <> trunc(NEW.km_nou)) OR (NEW.ore_nou IS NOT NULL AND NEW.ore_nou <> trunc(NEW.ore_nou)) THEN
    RAISE EXCEPTION 'KM_ORE_AJUSTARE_ZECIMALE' USING ERRCODE = '22023', HINT = 'Km și orele de bord se scriu fără zecimale (fără punct de mii).';
  END IF;
  IF NEW.km_nou IS NULL AND NEW.ore_nou IS NULL THEN
    RETURN NEW;
  END IF;
  UPDATE public.logistica_active
     SET km_actuali = CASE WHEN NEW.km_nou IS NOT NULL THEN NEW.km_nou::integer ELSE km_actuali END,
         ore_functionare_actuale = CASE WHEN NEW.ore_nou IS NOT NULL THEN NEW.ore_nou::integer ELSE ore_functionare_actuale END
   WHERE id = NEW.activ_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'KM_ORE_AJUSTARE_ACTIV' USING ERRCODE = '42501', HINT = 'Utilajul nu poate fi actualizat; ajustarea nu s-a salvat.';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_km_ore_ajustare_aplica() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_km_ore_ajustare_aplica AFTER INSERT ON public.logistica_active_km_ore_ajustari
  FOR EACH ROW EXECUTE FUNCTION public.fn_km_ore_ajustare_aplica();

-- ─── 4. Telemetria nu mai scrie km_actuali ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_update_km_actuali_din_telemetrie() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- KM: telemetria NU mai scrie km_actuali (20270306a). EvoGPS nu e calibrat pe bord; km-ul curent = v_active_km_ore.km_live
  -- (ultima citire de bord + parcursul EvoGPS de după ea). km_actuali rămâne citirea de bord (alimentări, ajustări manuale).

  -- ORE EvoGPS → ore_actuale_evogps (NU ore_functionare_actuale care e ore BORD)
  IF NEW.ore_motor_secunde IS NOT NULL AND NEW.ore_motor_secunde > 0 THEN
    UPDATE public.logistica_active
    SET ore_actuale_evogps = (NEW.ore_motor_secunde / 3600)::integer
    WHERE id = NEW.asset_id
      AND (ore_actuale_evogps IS NULL OR ore_actuale_evogps < (NEW.ore_motor_secunde / 3600)::integer);
  END IF;

  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.fn_update_km_actuali_din_telemetrie() IS '20270306a: doar ore EvoGPS / FleetLink → ore_actuale_evogps; km_actuali nu se mai scrie din telemetrie (km curent = v_active_km_ore.km_live, din bord).';

-- ─── 5. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) IS DISTINCT FROM '49e19aa085209b9ab37ec0dcbf2a0237'
     OR md5(pg_get_viewdef('public.v_km_ore_citiri_bord'::regclass, true)) IS DISTINCT FROM 'b797e55c0a717c3fb7201bb6d031cd96'
     OR md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM 'd001fdd1996455b4993bc4a6fe606438' THEN
    RAISE EXCEPTION '20270306a: definitiile noi nu sunt cele revizuite (% / % / %)', md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)),
      md5(pg_get_viewdef('public.v_km_ore_citiri_bord'::regclass, true)), md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true));
  END IF;
  IF (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o
       WHERE c.oid IN ('public.v_active_km_ore'::regclass, 'public.v_km_ore_citiri_bord'::regclass, 'public.v_active_km_ore_bord'::regclass)
         AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true', '1', 'yes')) <> 3
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o
       WHERE c.oid IN ('public.v_active_km_ore'::regclass, 'public.v_km_ore_citiri_bord'::regclass, 'public.v_active_km_ore_bord'::regclass)) <> 3
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.v_km_ore_citiri_bord'::regclass, 'public.v_active_km_ore_bord'::regclass)
                  AND (pg_get_userbyid(c.relowner) IS DISTINCT FROM 'postgres' OR c.relkind <> 'v'))
     OR has_table_privilege('anon', 'public.v_active_km_ore_bord', 'SELECT') OR has_table_privilege('anon', 'public.v_km_ore_citiri_bord', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_active_km_ore_bord', 'SELECT') OR NOT has_table_privilege('authenticated', 'public.v_km_ore_citiri_bord', 'SELECT')
     OR has_table_privilege('authenticated', 'public.v_active_km_ore_bord', 'INSERT') OR has_table_privilege('authenticated', 'public.v_active_km_ore_bord', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.v_active_km_ore_bord', 'DELETE') OR has_table_privilege('authenticated', 'public.v_km_ore_citiri_bord', 'INSERT')
     OR has_table_privilege('authenticated', 'public.v_km_ore_citiri_bord', 'UPDATE') OR has_table_privilege('authenticated', 'public.v_km_ore_citiri_bord', 'DELETE') THEN
    RAISE EXCEPTION '20270306a: optiunile / proprietarul / drepturile view-urilor noi nu sunt cele asteptate';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = '5a1a01c4976c89ada70366501d94572d')
     OR has_function_privilege('authenticated', 'public.fn_update_km_actuali_din_telemetrie()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_update_km_actuali_din_telemetrie()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270306a: fn_update_km_actuali_din_telemetrie nu e cea noua / drepturile s-au schimbat';
  END IF;
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ') FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT t.tgisinternal)
       IS DISTINCT FROM 'CREATE TRIGGER trg_km_ore_ajustare_aplica AFTER INSERT ON public.logistica_active_km_ore_ajustari FOR EACH ROW EXECUTE FUNCTION fn_km_ore_ajustare_aplica()'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_ajustare_aplica()'::regprocedure AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                      AND md5(replace(p.prosrc, chr(13), '')) = '6aea910efdcf03d8e8634ed860452fb8')
     OR has_function_privilege('authenticated', 'public.fn_km_ore_ajustare_aplica()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270306a: trigger-ul jurnalului de ajustari nu e cel asteptat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_praguri()'::regprocedure AND NOT p.prosecdef AND p.provolatile = 'i'
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND md5(replace(p.prosrc, chr(13), '')) = 'f37c2ba0f3d50eb8888db9861d36942c')
     OR NOT has_function_privilege('authenticated', 'public.fn_km_ore_praguri()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_km_ore_praguri()', 'EXECUTE')
     OR (SELECT string_agg(x.tip || '=' || x.regres || '/' || x.max_pe_zi, ',' ORDER BY x.tip) FROM public.fn_km_ore_praguri() x) IS DISTINCT FROM 'km=2000/1000,ore=200/24' THEN
    RAISE EXCEPTION '20270306a: fn_km_ore_praguri nu e cea asteptata';
  END IF;
END $post$;
