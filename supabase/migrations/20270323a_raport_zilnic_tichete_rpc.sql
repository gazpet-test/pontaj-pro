-- Version 20270323100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270323a - Raport zilnic /m: tichetele automate de dupa salvare (utilaj defect -> mecanic + Probleme Parc; aprovizionare -> Achizitii)
--   se fac pe SERVER, intr-o singura functie atomica, idempotenta pe (raport, fel, utilaj), in locul lantului de scrieri din telefon.
-- De ce (review Jakarinos + Astra pe PR #1528, doua runde NO-GO): deduplicarea facuta in telefon nu e atomica (doua telefoane / o reluare
--   dupa o eroare de retea = doua cereri de aprovizionare, doua tichete), iar fiecare regula noua pusa acolo a adus alt caz gresit.
--   Aici: UN apel, UN lock pe raport, UN rand de evidenta pe (raport, fel, utilaj) cu UNIQUE in baza, autorul = auth.uid().
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * tabelul NOU public.raport_zilnic_tichete = evidenta a ce a facut functia pentru fiecare raport: (raport_id, fel 'avarie' | 'aprovizionare',
--     activ_id, tichet_id, problema_id, nota_id, rezultat, creat_de). UNIQUE NULLS NOT DISTINCT (raport_id, fel, activ_id): a doua trecere
--     pentru acelasi raport / fel / utilaj nu mai scrie nimic. RLS pornit, FARA politici si FARA drepturi pentru anon / authenticated /
--     service_role: o citeste si o scrie doar functia (DEFINER). Randurile raman si dupa inchiderea tichetelor (istoric; tichet sters = NULL).
--   * functia NOUA public.fn_raport_zilnic_tichete(p_raport_id) - SECURITY DEFINER, EXECUTE doar authenticated. Telefonul o cheama DUPA
--     fn_raport_zilnic_salveaza (20261208a), cu id-ul raportului, si arata raspunsul; o poate rechema oricand (reluare) fara efecte noi.
--     Citeste raportul SALVAT (utilaje_snapshot, aprovizionare, data, santier), nu parametri din telefon (L08 / L09).
-- REGULILE (R1-R12), aceleasi la prima trimitere, la reeditare si la reluare:
--   R1 Doar raportul ZILEI DE AZI (ora Romaniei): o zi trecuta se salveaza, dar nu deschide / nu schimba tichete si nici starea utilajelor.
--   R2 Idempotenta: (raport, fel, utilaj) deja in evidenta = nimic nou; raspunsul repeta ce s-a facut atunci (deja = true), cu „responsabil”
--      dupa starea de acum a tichetului (lipsa lui se spune si la reluare).
--   Garantia „fara dubluri” e intre apelurile ACESTEI functii (si fata de cererea veche legata de raport). Un tichet scris de mana din ecranul
--      Tichete, in acelasi moment, nu intra in protocolul lock-urilor: R5 il vede doar daca e deja comis la citire.
--   R3 Utilajul cu numar de inmatriculare = tichet „defectiune_auto” pe entitatea „auto”; altfel „avarie_utilaj” pe „activ” (ca ecranul Tichete).
--   R4 Starea din Logistica: DOAR „Functional” devine „Nefunctional”; orice alta stare (In service etc.) e a mecanicului si ramane.
--   R5 Tichet nou DOAR daca utilajul nu are deja un tichet de avarie DESCHIS (departament logistica, subcategorie avarie_utilaj /
--      defectiune_auto, entitate activ / auto, status deschis / in_analiza / programat_service / in_service / atribuit / in_lucru);
--      un tichet de alt fel (ex. documente lipsa) nu opreste avaria; un tichet rezolvat / reparat / confirmat / inchis / respins = avarie noua.
--   R6 Probleme Parc: problema deschisa pe utilaj = o singura nota „Semnalat din raportul zilnic” pe zi; altfel problema noua, legata DOAR
--      de tichetul creat ACUM (niciodata de un tichet sau o problema scrise de mana).
--   R7 Aprovizionare: O cerere pe raport - cea din evidenta sau, pentru rapoartele de dinaintea acestei migrari, cea legata de raport
--      (subcategoria aprovizionare_santier + entitate_id; entitate_tip 'raport_aprovizionare' e golit la salvare de trg_tichete_normalize_entitate_tip); textul schimbat la reeditare actualizeaza descrierea cererii deschise.
--   R8 Cererea inchisa (rezolvat / reparat / confirmat / inchis / respins) sau stearsa nu se redeschide si nu se dubleaza: raspunsul o spune,
--      omul suna la Achizitii. Stearsa si INTRE citirea id-ului si lock-ul pe rand (alta sesiune) = tot „stearsa”, nimic refacut.
--   R9 Responsabilul = implicitul departamentului din tichete_default_responsabili (logistica / comercial), daca are dreptul de a primi tichete
--      (receive_tichete_<dep>) sau e owner - aceeasi sursa ca ecranul Tichete; lipsa = tichet „deschis” fara responsabil, spus in raspuns.
--   R10 Utilajul fara fisa in Logistica (adaugat manual) nu primeste tichet automat; e listat in raspuns, omul deschide tichetul din ecran.
--   R11 A doua avarie a zilei (verificarea 6.3 r6): snapshot-ul poarta `declarat_la` = momentul apasarii ✕ pe telefon (lipsa = client vechi /
--      pre-completat din Logistica). Evidenta tine tichetul judecat atunci (nou sau existent) si momentul lui. La reeditare / reluare:
--      tichetul de atunci DESCHIS = aceeasi avarie (deja); INCHIS sau sters si ✕ apasat DIN NOU dupa reparatie (declarat_la mai nou decat cel
--      din evidenta si decat momentul reparatiei = coalesce(data_rezolvare, data_inchidere): REPARATIA (rezolvat / reparat), nu inchiderea
--      administrativa de mai tarziu — review r7; fara timp = inainte) = avarie noua: fluxul obisnuit, randul evidentei se rescrie (cel vechi
--      ramane in rezultat.anterioare); INCHIS fara ✕ nou = deja + tichet_inchis (nu se redeschide). Starea tichetului se CITESTE din evidenta,
--      nu se ghiceste din Logistica.
--   R11b Varianta sigura a reluarii: avarie declarata la `declarat_la`, dar un tichet de avarie al utilajului a fost REPARAT dupa acel moment
--      (coalesce(data_rezolvare, data_inchidere) > declarat_la: mecanicul a reparat intre apasarea ✕ si sosirea apelului: reluare dupa esec,
--      telefon lent) = NU se deschide altul, starea din Logistica nu se atinge, problema nu se scrie; raspunsul `tichet: 'reparat_intre_timp'`
--      (avertisment pe ecran: „daca e tot defect, apasa ✕ din nou” — apasarea noua e mai noua decat reparatia si deschide tichet). La RELUARE
--      (evidenta are deja acest raspuns, fara ✕ nou) raspunsul se repeta cu `deja` (fara `tichet_inchis`: niciun tichet al acestui raport nu a
--      fost inchis — review r7 P2). Fara `declarat_la` regula nu se aplica (R5 veche); telefonul il trimite MEREU (precompletat = momentul
--      raportului anterior; ✕ = apasarea; altfel momentul salvarii). Rest neacoperit (documentat): o reparatie facuta DOAR din Logistica
--      (stare schimbata de mana, fara tichet) nu e vazuta.
--   R6 (review r7 P2): nota „Semnalat din raportul zilnic” se pune DOAR pe o problema deschisa venita din raport (sursa = 'raport') sau legata de
--      tichetul de avarie judecat acum; o problema de alt fel scrisa de mana (ex. „Scaun rupt”) nu primeste nota: avaria primeste problema ei.
--   R12 Necesarul STERS din raport dupa ce cererea plecase: cererea deschisa RAMANE (nu se inchide singura — decizia e a Achizitiilor), dar
--      primeste O SINGURA data o nota vizibila in descriere („Necesarul a fost ȘTERS din raportul zilnic <moment> (<cine>) ...”) si raspunsul
--      `stare: 'golita'` (avertisment pe ecran). Textul pus la loc = `actualizata` (descrierea se rescrie, nota dispare). Cererea inchisa /
--      stearsa + necesar gol = `fara` (nimic de semnalat). Responsabilul se spune si la `exista` (tichet de avarie deschis fara nimeni = alarma).
-- Ordinea lock-urilor (L06): pg_advisory_xact_lock(raport) -> logistica_active (randurile utilajelor, ORDER BY id, FOR NO KEY UPDATE:
--   nu opreste FK-urile KEY SHARE ale altora) -> tichete (INSERT; la aprovizionare randul cererii FOR NO KEY UPDATE) -> tichete_asignati ->
--   logistica_probleme -> logistica_probleme_jurnal -> raport_zilnic_tichete. Raportul (rapoarte_zilnice) se CITESTE fara lock: salvarea
--   (advisory pe santier+zi -> rand FOR UPDATE) nu atinge tabelele de aici, deci nu exista ciclu. Doua apeluri pe acelasi raport se
--   serializeaza pe advisory; doua rapoarte (santiere) cu acelasi utilaj se serializeaza pe randul din logistica_active, in ordinea id-ului.
-- Numarul tichetului il pune triggerul existent trg_tichete_numar (BEFORE INSERT) - functia nu scrie numar_tichet. Celelalte triggere ale
--   tabelului tichete (notificari, istoric, snapshot km / ore) ruleaza ca la orice tichet creat din ecran.
-- Fisa de securitate a-e: (a) citeste doar randul raportului salvat de utilizatorul autentificat (continutul lui vine din formular, nu din
--   afara); (b) scrie tichete / tichete_asignati / logistica_active.stare / logistica_probleme / logistica_probleme_jurnal / evidenta,
--   exact ce scria telefonul inainte de #1046; nu trimite nimic, nu atinge bani sau drepturi; (c) DEFINER postgres (tabelele au RLS; scrierea
--   cu autorul = auth.uid() e verificata in cod); (d) doar authenticated, cu drept pe santier (fn_raport_santier_drept: owner sau
--   profile_sites valid); (e) o porneste omul prin salvarea raportului; nicio actiune automata in afara apelului.
-- NU face: nicio schimbare pe fn_raport_zilnic_salveaza / citeste, pe triggerele tichetelor, pe politici sau drepturi existente; nicio
--   scriere de date la aplicare; niciun mail / mesaj. Tichetele care n-au plecat in trecut NU se creeaza retroactiv (R1).
-- Revenire: supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql (sterge functia si tabelul daca sunt exact cele livrate si
--   evidenta e goala; cu randuri in evidenta refuza - golirea e decizie de date, separata).
-- Probe: scripts/pglite/test_raport_zilnic_tichete_local.mjs (local, PGlite: reguli, drepturi, revenire, mutanti, entitate_id bigint / text);
--   scripts/probe/proba_20270323a_concurenta.sh (clona, doua sesiuni reale: acelasi raport / acelasi utilaj din doua rapoarte).
-- DEPENDENTA: 20261208a (fn_raport_santier_drept, rapoarte_zilnice.versiune_salvare). Ordinea la livrare: migrarea, APOI ecranul.
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie / Redari / portal (fara izo / executie_*, fara SQL dinamic, fara storage).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270323a_raport_zilnic_tichete_rpc:' || txid_current() THEN
    RAISE EXCEPTION '20270323a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270323a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270323a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE r record; v_tip text;
BEGIN
  IF to_regclass('public.raport_zilnic_tichete') IS NOT NULL OR to_regtype('public.raport_zilnic_tichete') IS NOT NULL
     OR to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NOT NULL THEN
    RAISE EXCEPTION '20270323a: obiectele exista deja (a doua aplicare?) - nimic schimbat';
  END IF;
  IF to_regclass('public.rapoarte_zilnice') IS NULL OR to_regclass('public.tichete') IS NULL OR to_regclass('public.tichete_asignati') IS NULL
     OR to_regclass('public.logistica_active') IS NULL OR to_regclass('public.logistica_probleme') IS NULL
     OR to_regclass('public.logistica_probleme_jurnal') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.sites') IS NULL
     OR to_regclass('public.tichete_default_responsabili') IS NULL
     OR to_regprocedure('public.fn_raport_santier_drept(bigint)') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270323a: lipsesc tabelele / functiile de baza (20261208a aplicata?) - nimic schimbat';
  END IF;
  -- numarul tichetului il pune triggerul existent: trebuie sa existe si sa ruleze la INSERT-ul functiei in sesiunea normala: activ in
  -- modul origin / always (tgenabled O / A; D = oprit, R = doar replica), FOR EACH ROW (bit 1), BEFORE (bit 2), INSERT (bit 4), fara WHEN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.tichete'::regclass AND t.tgname = 'trg_tichete_numar'
                   AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A') AND (t.tgtype & 1) <> 0 AND (t.tgtype & 2) <> 0 AND (t.tgtype & 4) <> 0
                   AND t.tgqual IS NULL) THEN
    RAISE EXCEPTION '20270323a: triggerul trg_tichete_numar (BEFORE INSERT, FOR EACH ROW, activ, fara WHEN) lipseste sau e altfel - nimic schimbat';
  END IF;
  -- coloanele citite / scrise, cu tipurile acceptate (functia nu presupune tipul lui entitate_id: compara prin text, scrie prin cast de atribuire)
  FOR r IN SELECT * FROM (VALUES
      ('rapoarte_zilnice', 'id', 'bigint'), ('rapoarte_zilnice', 'site_id', 'integer|bigint'), ('rapoarte_zilnice', 'data', 'date'),
      ('rapoarte_zilnice', 'utilaje_snapshot', 'jsonb'), ('rapoarte_zilnice', 'aprovizionare', 'text|character varying'),
      ('rapoarte_zilnice', 'sef_santier', 'text|character varying'),
      ('tichete', 'id', 'bigint'), ('tichete', 'numar_tichet', 'text|character varying'), ('tichete', 'departament', 'text|character varying'),
      ('tichete', 'subcategorie', 'text|character varying'), ('tichete', 'titlu', 'text|character varying'), ('tichete', 'descriere', 'text|character varying'),
      ('tichete', 'urgenta', 'text|character varying'), ('tichete', 'entitate_tip', 'text|character varying'),
      ('tichete', 'entitate_id', 'bigint|integer|text|character varying'), ('tichete', 'entitate_descriere', 'text|character varying'),
      ('tichete', 'status', 'text|character varying'), ('tichete', 'deschis_de', 'uuid'),
      ('tichete', 'data_deschidere', 'timestamp with time zone|timestamp without time zone'), ('tichete', 'persoana_responsabila', 'uuid'),
      ('tichete', 'atribuit_de', 'uuid'), ('tichete', 'data_atribuire', 'timestamp with time zone|timestamp without time zone'),
      -- R11 / R11b: momentul inchiderii unui tichet (scrise de ecranul Tichete la schimbarea starii)
      ('tichete', 'data_rezolvare', 'timestamp with time zone|timestamp without time zone'), ('tichete', 'data_inchidere', 'timestamp with time zone|timestamp without time zone'),
      ('tichete_asignati', 'tichet_id', 'bigint'), ('tichete_asignati', 'profile_id', 'uuid'),
      ('logistica_active', 'id', 'integer|bigint'), ('logistica_active', 'stare', 'text|character varying'),
      ('logistica_probleme', 'id', 'bigint|integer'), ('logistica_probleme', 'activ_id', 'integer|bigint'),
      ('logistica_probleme', 'titlu', 'text|character varying'), ('logistica_probleme', 'descriere', 'text|character varying'),
      ('logistica_probleme', 'status', 'text|character varying'), ('logistica_probleme', 'severitate', 'text|character varying'),
      ('logistica_probleme', 'locatie', 'text|character varying'), ('logistica_probleme', 'sursa', 'text|character varying'),
      ('logistica_probleme', 'tichet_id', 'bigint|integer'), ('logistica_probleme', 'data_deschidere', 'date'), ('logistica_probleme', 'created_by', 'uuid'),
      ('logistica_probleme_jurnal', 'id', 'bigint|integer'), ('logistica_probleme_jurnal', 'problema_id', 'bigint|integer'),
      ('logistica_probleme_jurnal', 'data', 'date'), ('logistica_probleme_jurnal', 'text', 'text|character varying'), ('logistica_probleme_jurnal', 'created_by', 'uuid'),
      ('profiles', 'id', 'uuid'), ('profiles', 'name', 'text|character varying'), ('profiles', 'is_owner', 'boolean'),
      ('profiles', 'receive_tichete_logistica', 'boolean'), ('profiles', 'receive_tichete_comercial', 'boolean'),
      ('tichete_default_responsabili', 'departament', 'text|character varying'), ('tichete_default_responsabili', 'profile_id', 'uuid'),
      ('sites', 'id', 'integer|bigint'), ('sites', 'name', 'text|character varying')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270323a: coloana %.% lipseste sau are alt tip (%; asteptat %) - nimic schimbat', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- functia (proprietar postgres) scrie ca proprietar: RLS nu trebuie sa i se aplice (fara FORCE pe tabelele in care scrie, sau postgres cu
  -- BYPASSRLS / superuser - pe Supabase postgres are BYPASSRLS, pe PGlite e superuser; verificarea conteaza doar pe o baza fara ele)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.tichete'::regclass, 'public.tichete_asignati'::regclass, 'public.logistica_active'::regclass,
                                                    'public.logistica_probleme'::regclass, 'public.logistica_probleme_jurnal'::regclass)
               AND NOT (pg_get_userbyid(c.relowner) = 'postgres' AND NOT c.relforcerowsecurity)
               AND NOT coalesce((SELECT ro.rolbypassrls OR ro.rolsuper FROM pg_roles ro WHERE ro.rolname = 'postgres'), false)) THEN
    RAISE EXCEPTION '20270323a: RLS s-ar aplica proprietarului pe un tabel scris (FORCE sau alt proprietar) - nimic schimbat';
  END IF;
END $stare$;

-- --- 1. Evidenta: ce a facut functia pentru fiecare raport -------------------------------------------------------------------------
CREATE TABLE public.raport_zilnic_tichete (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  raport_id bigint NOT NULL REFERENCES public.rapoarte_zilnice(id) ON DELETE CASCADE,
  fel text NOT NULL CHECK (fel IN ('avarie', 'aprovizionare')),
  activ_id integer,
  tichet_id bigint REFERENCES public.tichete(id) ON DELETE SET NULL,
  problema_id bigint,
  nota_id bigint,
  rezultat jsonb NOT NULL,
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT raport_zilnic_tichete_fel_activ CHECK ((fel = 'avarie') = (activ_id IS NOT NULL)),
  CONSTRAINT raport_zilnic_tichete_unic UNIQUE NULLS NOT DISTINCT (raport_id, fel, activ_id)
);
COMMENT ON TABLE public.raport_zilnic_tichete IS
  'Raport zilnic /m: evidenta tichetelor automate facute de fn_raport_zilnic_tichete, un rand pe (raport, fel, utilaj); scrisa doar de functie. 20270323a.';
ALTER TABLE public.raport_zilnic_tichete ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.raport_zilnic_tichete FROM PUBLIC, anon, authenticated, service_role;

-- --- 2. Functia ---------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.fn_raport_zilnic_tichete(p_raport_id bigint) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  r public.rapoarte_zilnice%ROWTYPE;
  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;
  v_site text; v_cine text; v_mec uuid; v_ach uuid;
  u jsonb; e record; v_activ integer; v_ids integer[] := ARRAY[]::integer[]; v_eticheta text; v_motiv text; v_auto boolean;
  v_stare text; v_stare_noua text; v_tichet bigint; v_numar text; v_tichet_stare text; v_prob bigint; v_nota bigint; v_prob_stare text;
  v_rez jsonb; v_avarii jsonb := '[]'::jsonb; v_manuale jsonb := '[]'::jsonb; v_aprov jsonb; v_descr text; v_ex record; v_in_evidenta boolean;
  v_declarat timestamptz; v_declarat_ev timestamptz; v_inchis_la timestamptz; v_t_status text; v_resp boolean; v_reface boolean; v_rez_vechi jsonb;
  v_nota_text text;
  c_deschise CONSTANT text[] := ARRAY['deschis', 'in_analiza', 'programat_service', 'in_service', 'atribuit', 'in_lucru'];
  c_inchise CONSTANT text[] := ARRAY['rezolvat', 'reparat', 'confirmat', 'inchis', 'respins'];
  c_prob_deschise CONSTANT text[] := ARRAY['deschisa', 'in_lucru', 'asteapta_piese', 'asteapta_service'];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'raport tichete: autentificare necesară' USING ERRCODE = '42501'; END IF;
  IF p_raport_id IS NULL THEN RAISE EXCEPTION 'raport tichete: parametri lipsă' USING ERRCODE = '22023'; END IF;
  -- 1. serializarea pe raport (doua telefoane, reluari), apoi raportul SALVAT (citit fara lock; vezi ordinea din antet)
  PERFORM pg_advisory_xact_lock(hashtextextended('gazpet.raport_zilnic_tichete:' || p_raport_id::text, 0));
  SELECT * INTO r FROM public.rapoarte_zilnice z WHERE z.id = p_raport_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'raport tichete: raportul nu există' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.fn_raport_santier_drept(r.site_id) THEN RAISE EXCEPTION 'raport tichete: nu ai drept pe șantier' USING ERRCODE = '42501'; END IF;
  -- R1: doar raportul zilei de azi (ora Romaniei)
  IF r.data IS DISTINCT FROM v_azi THEN
    RETURN jsonb_build_object('ok', true, 'raport_id', r.id, 'zi', 'trecuta', 'avarii', '[]'::jsonb, 'manuale', '[]'::jsonb,
                              'aprovizionare', jsonb_build_object('stare', 'zi_trecuta'));
  END IF;
  SELECT s.name INTO v_site FROM public.sites s WHERE s.id = r.site_id;
  v_cine := coalesce(nullif(trim(r.sef_santier), ''), (SELECT p.name FROM public.profiles p WHERE p.id = v_uid), '?');
  -- R9: responsabilii impliciti (aceeasi sursa ca ecranul Tichete)
  SELECT d.profile_id INTO v_mec FROM public.tichete_default_responsabili d JOIN public.profiles p ON p.id = d.profile_id
   WHERE d.departament = 'logistica' AND (p.is_owner IS TRUE OR p.receive_tichete_logistica IS TRUE);
  SELECT d.profile_id INTO v_ach FROM public.tichete_default_responsabili d JOIN public.profiles p ON p.id = d.profile_id
   WHERE d.departament = 'comercial' AND (p.is_owner IS TRUE OR p.receive_tichete_comercial IS TRUE);
  -- 2. utilajele marcate „nefunctional”: cu fisa (active_id numar intreg) -> lista; fara fisa -> doar raportate (R10)
  FOR u IN SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.utilaje_snapshot) = 'array' THEN r.utilaje_snapshot ELSE '[]'::jsonb END) x
            WHERE jsonb_typeof(x) = 'object' AND x->>'stare' = 'nefunctional' LOOP
    IF jsonb_typeof(u->'active_id') = 'number' AND (u->>'active_id')::numeric = trunc((u->>'active_id')::numeric)
       AND (u->>'active_id')::numeric BETWEEN 1 AND 2147483647 THEN
      v_activ := (u->>'active_id')::integer;
      IF NOT (v_activ = ANY (v_ids)) THEN v_ids := v_ids || v_activ; END IF;
    ELSE
      v_manuale := v_manuale || to_jsonb(coalesce(nullif(trim(coalesce(u->>'cod', '')), ''), nullif(trim(coalesce(u->>'inmatriculare', '')), ''),
                                                 nullif(trim(coalesce(u->>'nume', '')), ''), '?'));
    END IF;
  END LOOP;
  -- 3. lock pe fisele utilajelor, in ordinea id-ului (L06); un utilaj fara fisa (sters) e tratat ca unul manual
  PERFORM 1 FROM public.logistica_active a WHERE a.id = ANY (v_ids) ORDER BY a.id FOR NO KEY UPDATE;
  FOR e IN SELECT DISTINCT ON (q.aid) q.aid, q.x FROM (
             SELECT (x->>'active_id')::integer AS aid, x
               FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.utilaje_snapshot) = 'array' THEN r.utilaje_snapshot ELSE '[]'::jsonb END) x
              WHERE jsonb_typeof(x) = 'object' AND x->>'stare' = 'nefunctional' AND jsonb_typeof(x->'active_id') = 'number'
                AND (x->>'active_id')::numeric = trunc((x->>'active_id')::numeric) AND (x->>'active_id')::numeric BETWEEN 1 AND 2147483647) q
            WHERE q.aid = ANY (v_ids) ORDER BY q.aid LOOP
    v_activ := e.aid; u := e.x;
    v_eticheta := coalesce(nullif(trim(coalesce(u->>'cod', '')), ''), nullif(trim(coalesce(u->>'inmatriculare', '')), ''),
                           nullif(trim(coalesce(u->>'nume', '')), ''), 'utilaj ' || v_activ::text);
    v_motiv := nullif(trim(coalesce(u->>'motiv', '')), '');
    -- R11: momentul declararii (apasarea ✕ pe telefon), daca e in snapshot si e o data valida; lipsa = client vechi / pre-completat din Logistica
    v_declarat := NULL;
    IF jsonb_typeof(u->'declarat_la') = 'string' THEN
      BEGIN v_declarat := (u->>'declarat_la')::timestamptz; EXCEPTION WHEN OTHERS THEN v_declarat := NULL; END;
    END IF;
    -- R2: deja facut pentru acest raport = raspunsul de atunci, nimic nou; „responsabil” se spune dupa starea DE ACUM a tichetului judecat
    -- atunci, nou SAU existent (un tichet ramas fara responsabil se semnaleaza si la reluare / dupa un raspuns pierdut; unul atribuit intre
    -- timp nu mai e alarma). R11: tichetul de atunci INCHIS / sters + ✕ apasat din nou dupa inchidere = a doua avarie a zilei (flux nou).
    v_reface := false; v_rez_vechi := NULL;
    SELECT g.rezultat, coalesce(g.tichet_id, nullif(g.rezultat->>'tichet_id', '')::bigint) INTO v_rez, v_tichet
      FROM public.raport_zilnic_tichete g WHERE g.raport_id = r.id AND g.fel = 'avarie' AND g.activ_id = v_activ;
    IF FOUND THEN
      v_t_status := NULL; v_inchis_la := NULL; v_resp := NULL; v_declarat_ev := NULL;
      IF v_tichet IS NOT NULL THEN
        -- momentul REPARATIEI (rezolvat / reparat), nu al inchiderii administrative de mai tarziu (review r7): o avarie declarata dupa
        -- reparatie, dar inaintea inchiderii din birou, e avarie noua
        SELECT t.status, coalesce(t.data_rezolvare, t.data_inchidere), t.persoana_responsabila IS NOT NULL INTO v_t_status, v_inchis_la, v_resp
          FROM public.tichete t WHERE t.id = v_tichet;
      END IF;
      BEGIN v_declarat_ev := nullif(v_rez->>'declarat_la', '')::timestamptz; EXCEPTION WHEN OTHERS THEN v_declarat_ev := NULL; END;
      -- (la `reparat_intre_timp` tichetul din evidenta e cel INCHIS al altcuiva, nu un tichet deschis de acest raport: nu e „aceeasi avarie”)
      IF v_t_status IS NOT NULL AND v_t_status <> ALL (c_inchise) AND (v_rez->>'tichet') IS DISTINCT FROM 'reparat_intre_timp' THEN
        -- tichetul de atunci e deschis: aceeasi avarie, nimic nou
        v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true, 'responsabil', coalesce(v_resp, false))); CONTINUE;
      END IF;
      -- tichetul de atunci e inchis (reparat) sau sters — sau raspunsul de atunci a fost „reparat intre timp” (niciun tichet deschis atunci)
      IF v_declarat IS NOT NULL AND (v_declarat_ev IS NULL OR v_declarat > v_declarat_ev) AND (v_inchis_la IS NULL OR v_inchis_la < v_declarat) THEN
        v_reface := true; v_rez_vechi := v_rez;   -- ✕ apasat din nou DUPA reparatie: avarie noua, fluxul obisnuit; evidenta se rescrie la sfarsit
      ELSIF (v_rez->>'tichet') = 'reparat_intre_timp' THEN
        -- R11b la reluare (review r7 P2): atunci nu s-a deschis nimic, avertismentul se repeta; fara `tichet_inchis` (nu e un tichet al
        -- acestui raport inchis intre timp) — ecranul nu spune „era deja trimis”
        v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true)); CONTINUE;
      ELSE
        v_avarii := v_avarii || (v_rez || jsonb_build_object('deja', true, 'tichet_inchis', true, 'responsabil', coalesce(v_resp, false))); CONTINUE;
      END IF;
    END IF;
    SELECT a.stare INTO v_stare FROM public.logistica_active a WHERE a.id = v_activ;
    IF NOT FOUND THEN v_manuale := v_manuale || to_jsonb(v_eticheta); CONTINUE; END IF;
    -- R3
    v_auto := nullif(trim(coalesce(u->>'inmatriculare', '')), '') IS NOT NULL AND upper(trim(u->>'inmatriculare')) NOT LIKE 'NU %';
    -- R11b (varianta sigura a reluarii): un tichet de avarie al utilajului a fost REPARAT DUPA momentul declararii (mecanicul a reparat intre
    -- apasarea ✕ si sosirea acestui apel) = nu se deschide altul, starea nu se atinge, problema nu se scrie; o apasare noua pe ✕ deschide.
    -- Reperul e momentul reparatiei (coalesce(data_rezolvare, data_inchidere)), nu inchiderea administrativa de mai tarziu (review r7)
    v_tichet := NULL; v_numar := NULL; v_prob := NULL; v_nota := NULL; v_prob_stare := NULL; v_stare_noua := v_stare;
    IF v_declarat IS NOT NULL THEN
      SELECT t.id, t.numar_tichet INTO v_tichet, v_numar FROM public.tichete t
       WHERE t.departament = 'logistica' AND t.subcategorie IN ('avarie_utilaj', 'defectiune_auto') AND t.entitate_tip IN ('activ', 'auto')
         AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_inchise) AND coalesce(t.data_rezolvare, t.data_inchidere) > v_declarat
       ORDER BY coalesce(t.data_rezolvare, t.data_inchidere) DESC, t.id DESC LIMIT 1;
    END IF;
    IF v_tichet IS NOT NULL THEN
      v_tichet_stare := 'reparat_intre_timp';
      v_rez := jsonb_build_object('activ_id', v_activ, 'eticheta', v_eticheta, 'tichet', v_tichet_stare, 'tichet_id', v_tichet, 'numar_tichet', v_numar,
                                  'responsabil', NULL, 'problema', NULL, 'problema_id', NULL, 'stare', v_stare, 'stare_schimbata', false, 'declarat_la', v_declarat);
    ELSE
    -- R4
    IF v_stare = 'Functional' THEN
      UPDATE public.logistica_active SET stare = 'Nefunctional' WHERE id = v_activ;
      v_stare_noua := 'Nefunctional';
    ELSE
      v_stare_noua := v_stare;
    END IF;
    -- R5 („responsabil” si pentru tichetul existent: deschis fara nimeni = alarma, nu „la mecanic”)
    SELECT t.id, t.numar_tichet, t.persoana_responsabila IS NOT NULL INTO v_tichet, v_numar, v_resp FROM public.tichete t
     WHERE t.departament = 'logistica' AND t.subcategorie IN ('avarie_utilaj', 'defectiune_auto') AND t.entitate_tip IN ('activ', 'auto')
       AND t.entitate_id::text = v_activ::text AND t.status = ANY (c_deschise)
     ORDER BY t.id LIMIT 1;
    IF FOUND THEN
      v_tichet_stare := 'exista';
    ELSE
      INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, urgenta, entitate_tip, entitate_id, entitate_descriere, status,
                                  deschis_de, data_deschidere, persoana_responsabila, atribuit_de, data_atribuire)
      VALUES ('logistica', CASE WHEN v_auto THEN 'defectiune_auto' ELSE 'avarie_utilaj' END,
              left('Utilaj defect: ' || v_eticheta, 90),
              'Raportat NEFUNCȚIONAL în raportul zilnic din ' || to_char(r.data, 'YYYY-MM-DD') || coalesce(' — șantier ' || v_site, '') || '.'
                || coalesce(E'\n\nMotiv: ' || v_motiv, '') || E'\n\nUtilaj: '
                || concat_ws(' · ', nullif(trim(coalesce(u->>'cod', '')), ''), nullif(trim(coalesce(u->>'inmatriculare', '')), ''), nullif(trim(coalesce(u->>'nume', '')), '')),
              'normal', CASE WHEN v_auto THEN 'auto' ELSE 'activ' END, v_activ,
              nullif(concat_ws(' ', nullif(trim(coalesce(u->>'cod', '')), ''), nullif(trim(coalesce(u->>'nume', '')), '')), ''),
              CASE WHEN v_mec IS NULL THEN 'deschis' ELSE 'atribuit' END, v_uid, now(),
              v_mec, CASE WHEN v_mec IS NULL THEN NULL ELSE v_uid END, CASE WHEN v_mec IS NULL THEN NULL ELSE now() END)
      RETURNING id, numar_tichet INTO v_tichet, v_numar;
      IF v_mec IS NOT NULL THEN
        INSERT INTO public.tichete_asignati (tichet_id, profile_id) VALUES (v_tichet, v_mec) ON CONFLICT DO NOTHING;
      END IF;
      v_tichet_stare := 'nou';
    END IF;
    -- R6: nota doar pe problema venita din raport sau legata de tichetul de avarie judecat acum; o problema de alt fel scrisa de mana (ex.
    -- „Scaun rupt”) nu e aceasta avarie si nu primeste nota (review r7 P2) — avaria primeste problema ei
    v_nota := NULL;
    SELECT p.id INTO v_prob FROM public.logistica_probleme p
     WHERE p.activ_id = v_activ AND p.status = ANY (c_prob_deschise) AND (p.sursa = 'raport' OR (v_tichet IS NOT NULL AND p.tichet_id = v_tichet))
     ORDER BY p.id LIMIT 1;
    IF FOUND THEN
      SELECT j.id INTO v_nota FROM public.logistica_probleme_jurnal j
       WHERE j.problema_id = v_prob AND j.data = r.data AND j.text LIKE 'Semnalat din raportul zilnic%' ORDER BY j.id LIMIT 1;
      IF FOUND THEN
        v_prob_stare := 'nota_exista';
      ELSE
        INSERT INTO public.logistica_probleme_jurnal (problema_id, data, text, created_by)
        VALUES (v_prob, r.data, 'Semnalat din raportul zilnic' || coalesce(' — ' || v_site, '') || coalesce(': ' || v_motiv, ''), v_uid)
        RETURNING id INTO v_nota;
        v_prob_stare := 'nota';
      END IF;
    ELSE
      INSERT INTO public.logistica_probleme (activ_id, titlu, descriere, status, severitate, locatie, sursa, tichet_id, data_deschidere, created_by)
      VALUES (v_activ, left(coalesce(v_motiv, 'Defect raportat din șantier — ' || v_eticheta), 120),
              'Raportat NEFUNCȚIONAL în raportul zilnic din ' || to_char(r.data, 'YYYY-MM-DD') || coalesce(' — șantier ' || v_site, '') || '.'
                || coalesce(E'\nMotiv: ' || v_motiv, '') || E'\nUtilaj: '
                || concat_ws(' · ', nullif(trim(coalesce(u->>'cod', '')), ''), nullif(trim(coalesce(u->>'inmatriculare', '')), ''), nullif(trim(coalesce(u->>'nume', '')), '')),
              'deschisa', 'major', v_site, 'raport', CASE WHEN v_tichet_stare = 'nou' THEN v_tichet END, r.data, v_uid)
      RETURNING id INTO v_prob;
      v_prob_stare := 'noua';
    END IF;
    v_rez := jsonb_build_object('activ_id', v_activ, 'eticheta', v_eticheta, 'tichet', v_tichet_stare, 'tichet_id', v_tichet, 'numar_tichet', v_numar,
                                'responsabil', CASE WHEN v_tichet_stare = 'nou' THEN v_mec IS NOT NULL ELSE coalesce(v_resp, false) END,
                                'problema', v_prob_stare, 'problema_id', v_prob,
                                'stare', v_stare_noua, 'stare_schimbata', (v_stare_noua IS DISTINCT FROM v_stare), 'declarat_la', v_declarat);
    END IF;   -- (R11b)
    -- evidenta: rand nou sau, la a doua avarie a zilei (R11), randul de atunci rescris (ce era ramane in rezultat.anterioare)
    IF v_reface THEN
      UPDATE public.raport_zilnic_tichete
         SET tichet_id = CASE WHEN v_tichet_stare = 'nou' THEN v_tichet END, problema_id = CASE WHEN v_prob_stare = 'noua' THEN v_prob END,
             nota_id = CASE WHEN v_prob_stare = 'nota' THEN v_nota END,
             rezultat = v_rez || jsonb_build_object('anterioare', coalesce(v_rez_vechi->'anterioare', '[]'::jsonb) || (v_rez_vechi - 'anterioare')),
             creat_de = v_uid, creat_la = now()
       WHERE raport_id = r.id AND fel = 'avarie' AND activ_id = v_activ;
    ELSE
      INSERT INTO public.raport_zilnic_tichete (raport_id, fel, activ_id, tichet_id, problema_id, nota_id, rezultat, creat_de)
      VALUES (r.id, 'avarie', v_activ, CASE WHEN v_tichet_stare = 'nou' THEN v_tichet END, CASE WHEN v_prob_stare = 'noua' THEN v_prob END,
              CASE WHEN v_prob_stare = 'nota' THEN v_nota END, v_rez, v_uid);
    END IF;
    v_avarii := v_avarii || v_rez;
  END LOOP;
  -- 4. aprovizionarea (R7, R8, R12)
  IF nullif(trim(coalesce(r.aprovizionare, '')), '') IS NULL THEN
    -- R12: fara necesar in raport. Daca o cerere a acestui raport plecase (evidenta sau cererea veche legata de raport) si e inca deschisa,
    -- ea RAMANE (nu se inchide singura), dar primeste o singura data o nota vizibila; raspunsul avertizeaza („golita”)
    v_tichet := NULL;
    SELECT g.tichet_id INTO v_tichet FROM public.raport_zilnic_tichete g WHERE g.raport_id = r.id AND g.fel = 'aprovizionare';
    v_in_evidenta := FOUND;
    IF NOT v_in_evidenta THEN
      SELECT t.id INTO v_tichet FROM public.tichete t WHERE t.subcategorie = 'aprovizionare_santier' AND t.entitate_id::text = r.id::text ORDER BY t.id LIMIT 1;
    END IF;
    v_aprov := jsonb_build_object('stare', 'fara');
    IF v_tichet IS NOT NULL THEN
      SELECT t.status, t.descriere, t.numar_tichet, t.persoana_responsabila INTO v_ex FROM public.tichete t WHERE t.id = v_tichet FOR NO KEY UPDATE;
      IF FOUND AND NOT (v_ex.status = ANY (c_inchise)) THEN
        v_nota_text := E'\n\n⚠️ Necesarul a fost ȘTERS din raportul zilnic ' || to_char(now() AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM-DD HH24:MI')
                       || ' (' || v_cine || '). Verificați cu șantierul înainte de comandă; dacă nu mai e nevoie, închideți cererea.';
        IF coalesce(v_ex.descriere, '') NOT LIKE '%Necesarul a fost ȘTERS din raportul zilnic%' THEN
          UPDATE public.tichete SET descriere = coalesce(descriere, '') || v_nota_text WHERE id = v_tichet;
        END IF;
        v_aprov := jsonb_build_object('stare', 'golita', 'tichet_id', v_tichet, 'numar_tichet', v_ex.numar_tichet, 'responsabil', v_ex.persoana_responsabila IS NOT NULL);
        IF NOT v_in_evidenta THEN
          INSERT INTO public.raport_zilnic_tichete (raport_id, fel, activ_id, tichet_id, rezultat, creat_de)
          VALUES (r.id, 'aprovizionare', NULL, v_tichet, v_aprov || jsonb_build_object('adoptata', true), v_uid);
        END IF;
      END IF;
    END IF;
  ELSE
    v_descr := 'Cerere de aprovizionare din raportul zilnic ' || to_char(r.data, 'YYYY-MM-DD') || coalesce(' — șantier ' || v_site, '')
               || ' (' || v_cine || '):' || E'\n\n' || trim(r.aprovizionare);
    v_tichet := NULL;
    SELECT g.tichet_id INTO v_tichet FROM public.raport_zilnic_tichete g WHERE g.raport_id = r.id AND g.fel = 'aprovizionare';
    v_in_evidenta := FOUND;
    IF NOT v_in_evidenta THEN
      SELECT t.id INTO v_tichet FROM public.tichete t WHERE t.subcategorie = 'aprovizionare_santier' AND t.entitate_id::text = r.id::text ORDER BY t.id LIMIT 1;
    END IF;
    IF v_in_evidenta AND v_tichet IS NULL THEN
      v_aprov := jsonb_build_object('stare', 'stearsa');
    ELSIF v_tichet IS NOT NULL THEN
      SELECT t.status, t.descriere, t.numar_tichet, t.persoana_responsabila INTO v_ex FROM public.tichete t WHERE t.id = v_tichet FOR NO KEY UPDATE;
      IF NOT FOUND THEN
        -- stearsa intre citirea id-ului si lock (alta sesiune a sters cererea si a comis): nu se reface (R8); evidenta ramane (tichet_id devine
        -- NULL prin FK ON DELETE SET NULL) sau, pentru cererea veche fara evidenta, se scrie acum ca „stearsa”, ca raspunsul sa fie stabil
        v_aprov := jsonb_build_object('stare', 'stearsa');
        IF NOT v_in_evidenta THEN
          INSERT INTO public.raport_zilnic_tichete (raport_id, fel, activ_id, tichet_id, rezultat, creat_de)
          VALUES (r.id, 'aprovizionare', NULL, NULL, v_aprov || jsonb_build_object('adoptata', true), v_uid);
        END IF;
      ELSIF v_ex.status = ANY (c_inchise) THEN
        v_aprov := jsonb_build_object('stare', 'inchisa', 'tichet_id', v_tichet, 'numar_tichet', v_ex.numar_tichet);
      ELSIF v_ex.descriere IS DISTINCT FROM v_descr THEN
        UPDATE public.tichete SET descriere = v_descr WHERE id = v_tichet;
        v_aprov := jsonb_build_object('stare', 'actualizata', 'tichet_id', v_tichet, 'numar_tichet', v_ex.numar_tichet, 'responsabil', v_ex.persoana_responsabila IS NOT NULL);
      ELSE
        v_aprov := jsonb_build_object('stare', 'neschimbata', 'tichet_id', v_tichet, 'numar_tichet', v_ex.numar_tichet, 'responsabil', v_ex.persoana_responsabila IS NOT NULL);
      END IF;
      IF NOT v_in_evidenta AND v_aprov->>'stare' <> 'stearsa' THEN
        INSERT INTO public.raport_zilnic_tichete (raport_id, fel, activ_id, tichet_id, rezultat, creat_de)
        VALUES (r.id, 'aprovizionare', NULL, v_tichet, v_aprov || jsonb_build_object('adoptata', true), v_uid);
      END IF;
    ELSE
      INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, urgenta, entitate_tip, entitate_id, entitate_descriere, status,
                                  deschis_de, data_deschidere, persoana_responsabila, atribuit_de, data_atribuire)
      VALUES ('comercial', 'aprovizionare_santier',
              left('Aprovizionare materiale' || coalesce(' — ' || v_site, '') || ' (' || to_char(r.data, 'YYYY-MM-DD') || ')', 90),
              v_descr, 'normal', 'raport_aprovizionare', r.id, v_site,
              CASE WHEN v_ach IS NULL THEN 'deschis' ELSE 'atribuit' END, v_uid, now(),
              v_ach, CASE WHEN v_ach IS NULL THEN NULL ELSE v_uid END, CASE WHEN v_ach IS NULL THEN NULL ELSE now() END)
      RETURNING id, numar_tichet INTO v_tichet, v_numar;
      IF v_ach IS NOT NULL THEN
        INSERT INTO public.tichete_asignati (tichet_id, profile_id) VALUES (v_tichet, v_ach) ON CONFLICT DO NOTHING;
      END IF;
      v_aprov := jsonb_build_object('stare', 'noua', 'tichet_id', v_tichet, 'numar_tichet', v_numar, 'responsabil', v_ach IS NOT NULL);
      INSERT INTO public.raport_zilnic_tichete (raport_id, fel, activ_id, tichet_id, rezultat, creat_de)
      VALUES (r.id, 'aprovizionare', NULL, v_tichet, v_aprov, v_uid);
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'raport_id', r.id, 'zi', 'azi', 'avarii', v_avarii, 'manuale', v_manuale, 'aprovizionare', v_aprov);
END $fn$;
COMMENT ON FUNCTION public.fn_raport_zilnic_tichete(bigint) IS
  'Raport zilnic /m: tichetele automate (utilaj defect, aprovizionare) din raportul SALVAT, atomic si idempotent pe (raport, fel, utilaj); regulile R1-R12 in 20270323a.';
REVOKE ALL ON FUNCTION public.fn_raport_zilnic_tichete(bigint) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_raport_zilnic_tichete(bigint) TO authenticated;

-- --- postconditii -----------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_t oid := 'public.raport_zilnic_tichete'::regclass; v_f oid := 'public.fn_raport_zilnic_tichete(bigint)'::regprocedure; v_acl text[];
BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid = v_t) IS NOT TRUE
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'raport_zilnic_tichete')
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) rol
                 CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) dr
                WHERE has_table_privilege(rol, v_t, dr))
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = v_t AND conname = 'raport_zilnic_tichete_unic' AND contype = 'u') THEN
    RAISE EXCEPTION '20270323a post: evidenta (RLS / fara politici / fara drepturi client / UNIQUE)';
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_f) q;
  IF v_acl IS DISTINCT FROM ARRAY['authenticated|EXECUTE|false', 'postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_f AND p.prosecdef AND p.provolatile = 'v' AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270323a post: functia (ACL exact authenticated + postgres, DEFINER, VOLATILE, search_path fix)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270323a_raport_zilnic_tichete_rpc:' || txid_current() THEN
    RAISE EXCEPTION '20270323a: garda finala invalida';
  END IF;
END $post$;
