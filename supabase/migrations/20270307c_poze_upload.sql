-- Version 20270307300000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270307c - Pozele urcate prin functia edge poze-upload (decizia ownerului 20.12.2026: varianta A = URL semnat de incarcare, FARA drepturi
--   Storage pentru rolul teren). Doua tinte: (a) dovezile Probe teren (manometru / ore de bord) ale unei probe deschise; (b) poza unei
--   observatii din portalul angajatului (calea teren sau calea ERP).
-- DEPENDENTA: se aplica DOAR dupa 20270307b (probe_teren_acces + poarta fn_portal_porti_lipsa_probe) si 20270307a (fn_portal_angajat_curent:
--   calea teren + calea ERP). Preflight-ul cere ambele in forma revizuita.
-- Fluxul, in doi pasi. DE CE doi: URL-ul semnat de incarcare al Supabase Storage e valabil 2 ore (fix, nu se poate scurta din API), deci limita
--   de 10 minute, tipul si marimea se impun la CONFIRMARE, inainte ca poza sa ajunga pe calea pe care o accepta RPC-urile existente:
--   1. fn_poze_upload_cere (JWT-ul utilizatorului): poarta (a: probe_teren_acces(true) + proba planificata / in executie; b: identitatea
--      portalului, fn_portal_angajat_curent), cheia de idempotenta a cererii (uuid per intentie, L04), cotele (sub lacatul autorului, L01), id-ul
--      ALEATOR al pozei (generat aici), calea de ASTEPTARE si calea FINALA (construite aici din tip + id-ul entitatii + id-ul pozei; clientul nu
--      trimite nicio cale), termenul = emiterea + 10 minute. Edge-ul semneaza (service_role) un URL de incarcare DOAR pe calea de asteptare din
--      bucket-ul poze-incarcare: un singur fisier, fara suprascriere.
--   2. fn_poze_upload_verifica (JWT-ul utilizatorului): poarta din nou; obiectul de asteptare exista, a ajuns PANA LA termen, are exact marimea
--      declarata si tipul image/jpeg. Edge-ul citeste octetii (marimea reala, semnatura JPEG), ii copiaza pe calea finala (fara suprascriere) si
--      cheama fn_poze_upload_incheie (DOAR service_role): obiectul final exista -> 'confirmat'; altfel 'respins' cu motivul. Pe calea finala
--      ajunge deci doar o poza verificata.
--   3. Legarea de rand: prin RPC-urile EXISTENTE, NESCHIMBATE. Probe = calea finala 'teren/<proba>/<poza>.jpg' din probe-citiri (probe_teren_poza:
--      forma canonica, obiectul existent, o singura dovada pe cale). Observatia = p_poza = id-ul pozei (fn_portal_observatie_depune construieste
--      'observatii/<fisa>/<poza>.jpg' din fisa APELANTULUI si cere obiectul in portal-observatii).
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * bucket-uri NOI, private: poze-incarcare (asteptarea) si portal-observatii (pozele observatiilor), ambele 5 MiB si doar image/jpeg.
--     probe-citiri (existent) NU se schimba.
--   * politici RESTRICTIVE (TO public, toate comenzile): poze_upload_r_obiecte pe storage.objects si poze_upload_r_bucketuri pe storage.buckets.
--     Niciun client (orice rol fara BYPASSRLS: anon / authenticated / teren) nu citeste, nu scrie si nu sterge obiectele celor doua bucket-uri
--     noi si nu le atinge randurile, oricare ar fi politicile permisive. Le folosesc doar functia edge (service_role) si incarcarea prin URL
--     semnat (serviciul Storage).
--   * tabelul poze_upload_jurnal (o intrare pe cerere: autor, rol, tinta, id-ul pozei, caile, marimea, emis / termen, numarul de URL-uri
--     emise, starea, motivul, SHA-256): RLS activ, ZERO drepturi pentru clienti (scris / citit doar de functiile DEFINER de mai jos).
--   * 3 functii DEFINER: fn_poze_upload_cere / fn_poze_upload_verifica (EXECUTE authenticated + teren) si fn_poze_upload_incheie (EXECUTE DOAR
--     service_role, verificat si in corp prin fn_portal_rol_server).
--   * poarta NOUA fn_portal_porti_lipsa_poze() = poarta Probe (NEATINSA) + exceptiile exacte ale pozelor. Postconditia: poarta poze dupa =
--     poarta Probe dinainte.
-- NU face: niciun drept pe tabele / pe storage pentru teren sau authenticated, nicio schimbare in RPC-urile Probe / observatii (legarea ramane
--   pe ele), nimic pe user_module_access / roluri / secrete. Comutatorul edge-ului (POZE_UPLOAD_ACTIV) ramane oprit pana la decizie.
-- Identitate (L08): auth.uid() + rolul SQL real al sesiunii (current_setting('role')); calea server: fn_portal_rol_server (service_role).
-- Ordinea lock-urilor (L06): cere = lacatul consultativ al autorului -> randul jurnalului FOR UPDATE (repetare) / INSERT cu FK pe proba sau pe
--   fisa; verifica = fara lock-uri; incheie = randul jurnalului FOR UPDATE. Writer-ul Probe (lacatul global -> proba FOR UPDATE -> obiectele)
--   nu ia lacatul autorului si nu atinge jurnalul => fara ciclu.
-- Fisa de securitate a-e: docs/portal_angajat/POZE_UPLOAD_RAPORT.md (si antetul supabase/functions/poze-upload/index.ts).
-- Revenire: supabase/revenire/20270307c_poze_upload_ROLLBACK.sql (refuza daca exista intrari in jurnal, obiecte in bucket-urile noi sau
--   observatii cu poza).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde): politicile pe storage.objects / storage.buckets
--   si randurile noi din storage.buckets. Nu atinge obiectele amprentate (fara izo_*, fara executie_*, fara SQL dinamic in DEFINER).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307c_poze_upload:' || txid_current() THEN
    RAISE EXCEPTION '20270307c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270307c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307c: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE v text; s text; v_amp text;
  -- C_PREFLIGHT inceput
  c_dependente CONSTANT jsonb := '{"public.fn_portal_angajat_curent()":"8dd1280ae3654b523c1c542b358a2a51",
    "public.fn_portal_observatie_depune(uuid, date, text, text, uuid)":"de195774408e54e2ecbdf38ab7d7cea8",
    "public.fn_portal_rol_server()":"21077bf872743854fca450e7502a8aed",
    "public.probe_teren_acces(boolean)":"90c051bb6f1f5e0f93db0c0d4adcb6d3",
    "public.probe_teren_poza(bigint, text, text)":"4af006a937faa6b5fd810ea8d867173a"}'::jsonb;
  c_poarta_probe CONSTANT text := '303ea2371199ce9b79b3ab3715e7d30f';
  -- C_PREFLIGHT sfarsit
BEGIN
  IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regclass('public.probe_calcule') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.portal_observatii') IS NULL
     OR to_regprocedure('public.fn_portal_porti_lipsa_probe()') IS NULL OR to_regprocedure('public.fn_portal_teren_rel_drept(oid)') IS NULL
     OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270307c: lipsesc obiectele de baza (20270307b aplicata?)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('fn_poze_upload_cere', 'fn_poze_upload_verifica', 'fn_poze_upload_incheie', 'fn_portal_porti_lipsa_poze'))
     OR to_regclass('public.poze_upload_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
                  AND po.polname IN ('poze_upload_r_obiecte', 'poze_upload_r_bucketuri')) THEN
    RAISE EXCEPTION '20270307c: obiectele pozelor exista deja (aplicata?)';
  END IF;
  -- coloanele Storage citite / scrise (forma Supabase)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.objects'::regclass AND NOT a.attisdropped AND a.attname IN ('bucket_id', 'name', 'created_at', 'metadata'))
     IS DISTINCT FROM 'bucket_id:text,created_at:timestamp with time zone,metadata:jsonb,name:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.buckets'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'public', 'file_size_limit', 'allowed_mime_types'))
     IS DISTINCT FROM 'allowed_mime_types:text[],file_size_limit:bigint,id:text,name:text,public:boolean' THEN
    RAISE EXCEPTION '20270307c: coloanele storage.objects / storage.buckets nu au forma asteptata';
  END IF;
  -- RLS activ pe ambele tabele Storage (altfel politicile restrictive nu au efect)
  IF (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'storage.objects'::regclass) IS NOT TRUE
     OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'storage.buckets'::regclass) IS NOT TRUE THEN
    RAISE EXCEPTION '20270307c: RLS-ul storage.objects / storage.buckets nu e activ';
  END IF;
  -- bucket-urile: probe-citiri exista; cele doua noi lipsesc si nu au niciun obiect
  IF NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'probe-citiri')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id IN ('poze-incarcare', 'portal-observatii'))
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id IN ('poze-incarcare', 'portal-observatii')) THEN
    RAISE EXCEPTION '20270307c: bucket-ul probe-citiri lipseste sau poze-incarcare / portal-observatii exista deja - nimic schimbat';
  END IF;
  -- drepturile lui postgres folosite (fiecare pe rand: has_table_privilege cu lista = ORICARE)
  IF NOT has_table_privilege('storage.objects', 'SELECT') OR NOT has_table_privilege('storage.buckets', 'SELECT')
     OR NOT has_table_privilege('storage.buckets', 'INSERT') THEN
    RAISE EXCEPTION '20270307c: postgres nu poate citi storage.objects / scrie storage.buckets';
  END IF;
  -- dependentele (corp | DEFINER | proprietar | configuratie | volatilitate, formula portilor F1 / F1c / ERP / Probe)
  FOR s IN SELECT jsonb_object_keys(c_dependente) LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS DISTINCT FROM (c_dependente ->> s) THEN
      RAISE EXCEPTION '20270307c: % lipseste sau nu e in forma revizuita - nimic schimbat', s;
    END IF;
  END LOOP;
  -- 20270307b aplicata in forma revizuita: corpul portii Probe
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()'))
       IS DISTINCT FROM c_poarta_probe THEN
    RAISE EXCEPTION '20270307c: poarta Probe (20270307b) nu e cea revizuita - nimic schimbat';
  END IF;
  -- starea INAINTE: poarta Probe (postconditia: poarta poze dupa = poarta Probe dinainte) + drepturile EXECUTE ale clientilor
  PERFORM set_config('gazpet.poze_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_probe(), chr(30)), 'NULL'), true);
  FOREACH v IN ARRAY ARRAY['anon', 'authenticated', 'teren', 'service_role'] LOOP
    PERFORM set_config('gazpet.poze_exec_' || v, coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(v, p.oid, 'EXECUTE')), ''), true);
  END LOOP;
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270307c: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $stare$;

-- --- 1. Bucket-urile noi (private; 5 MiB; doar image/jpeg) si politicile RESTRICTIVE ---------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('poze-incarcare', 'poze-incarcare', false, 5242880, ARRAY['image/jpeg']::text[]),
  ('portal-observatii', 'portal-observatii', false, 5242880, ARRAY['image/jpeg']::text[]);
-- RESTRICTIVE + TO public = se aplica ORICARUI rol fara BYPASSRLS, peste orice politica permisiva (de azi sau viitoare)
CREATE POLICY poze_upload_r_obiecte ON storage.objects AS RESTRICTIVE FOR ALL TO public
  USING (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii')
  WITH CHECK (bucket_id IS DISTINCT FROM 'poze-incarcare' AND bucket_id IS DISTINCT FROM 'portal-observatii');
CREATE POLICY poze_upload_r_bucketuri ON storage.buckets AS RESTRICTIVE FOR ALL TO public
  USING (id IS DISTINCT FROM 'poze-incarcare' AND id IS DISTINCT FROM 'portal-observatii')
  WITH CHECK (id IS DISTINCT FROM 'poze-incarcare' AND id IS DISTINCT FROM 'portal-observatii');

-- --- 2. Jurnalul cererilor ------------------------------------------------------------------------------------------------------------
-- O intrare pe cerere (cheie = uuid-ul intentiei, ales de client si refolosit la reluare). Caile sunt DERIVATE (CHECK) din tip + entitate +
-- id-ul pozei: nicio cale nu vine din afara. Starile: emis -> confirmat | respins (finale).
CREATE TABLE public.poze_upload_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheie uuid NOT NULL,
  tip text NOT NULL CHECK (tip IN ('probe', 'observatie')),
  calc_id bigint REFERENCES public.probe_calcule(id),
  employee_id integer REFERENCES public.employees(id),
  autor uuid NOT NULL,
  rol text NOT NULL CHECK (rol IN ('authenticated', 'teren')),
  poza_id uuid NOT NULL,
  bucket_final text NOT NULL,
  cale_final text NOT NULL,
  cale_incarcare text NOT NULL,
  marime integer NOT NULL CHECK (marime BETWEEN 1 AND 5242880),
  emis_la timestamptz NOT NULL,
  expira_la timestamptz NOT NULL,
  cereri integer NOT NULL CHECK (cereri >= 1),
  ultima_cerere_la timestamptz NOT NULL,
  stare text NOT NULL CHECK (stare IN ('emis', 'confirmat', 'respins')),
  motiv text CHECK (motiv IS NULL OR motiv IN ('expirat', 'marime', 'tip', 'continut')),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  incheiat_la timestamptz,
  CONSTRAINT poze_upload_jurnal_cheie_key UNIQUE (cheie),
  CONSTRAINT poze_upload_jurnal_poza_key UNIQUE (poza_id),
  CONSTRAINT poze_upload_jurnal_tinta_ck CHECK (
    (tip = 'probe' AND calc_id IS NOT NULL AND employee_id IS NULL AND bucket_final = 'probe-citiri'
      AND cale_final = 'teren/' || calc_id::text || '/' || poza_id::text || '.jpg'
      AND cale_incarcare = 'probe/' || calc_id::text || '/' || poza_id::text || '.jpg')
    OR (tip = 'observatie' AND employee_id IS NOT NULL AND calc_id IS NULL AND bucket_final = 'portal-observatii'
      AND cale_final = 'observatii/' || employee_id::text || '/' || poza_id::text || '.jpg'
      AND cale_incarcare = 'observatii/' || employee_id::text || '/' || poza_id::text || '.jpg')),
  CONSTRAINT poze_upload_jurnal_termen_ck CHECK (expira_la = emis_la + interval '10 minutes' AND ultima_cerere_la >= emis_la),
  CONSTRAINT poze_upload_jurnal_stare_ck CHECK (
    (stare = 'emis' AND motiv IS NULL AND sha256 IS NULL AND incheiat_la IS NULL)
    OR (stare = 'confirmat' AND motiv IS NULL AND sha256 IS NOT NULL AND incheiat_la IS NOT NULL)
    OR (stare = 'respins' AND motiv IS NOT NULL AND incheiat_la IS NOT NULL))
);
CREATE INDEX poze_upload_jurnal_autor_idx ON public.poze_upload_jurnal (autor, emis_la);
ALTER TABLE public.poze_upload_jurnal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.poze_upload_jurnal FROM PUBLIC, anon, authenticated, service_role, teren;
REVOKE ALL ON SEQUENCE public.poze_upload_jurnal_id_seq FROM PUBLIC, anon, authenticated, service_role, teren;

-- --- 3. Cererea (pasul 1) ---------------------------------------------------------------------------------------------------------------
-- Identitatea si poarta INAINTEA cheii (ca F1a): un cont revocat nu afla nimic despre o cerere veche. Aceeasi cheie + aceeasi cerere (autor,
-- tip, tinta, marime) = aceeasi intrare (repetarea doar numara URL-ul nou; daca obiectul de asteptare a ajuns deja: 'incarcat', fara URL nou);
-- alta cerere pe aceeasi cheie = POZE_CHEIE_FOLOSITA. Cotele (L01:
-- numarate sub lacatul autorului): 100 de cereri noi / 24 h si 10 cereri deschise (emise, in termen) pe autor.
CREATE FUNCTION public.fn_poze_upload_cere(p_tip text, p_calc_id bigint, p_cheie uuid, p_marime integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_rol text := current_setting('role', true); v_emp integer; v_j public.poze_upload_jurnal%ROWTYPE;
  v_poza uuid; v_acum timestamptz := now();
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('authenticated', 'teren') THEN
    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_tip IS NULL OR p_tip NOT IN ('probe', 'observatie') OR p_cheie IS NULL
     OR (p_tip = 'probe' AND p_calc_id IS NULL) OR (p_tip = 'observatie' AND p_calc_id IS NOT NULL) THEN
    RAISE EXCEPTION 'POZE_CERERE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  IF p_marime IS NULL OR p_marime NOT BETWEEN 1 AND 5242880 THEN
    RAISE EXCEPTION 'POZE_MARIME' USING ERRCODE = 'PT413';
  END IF;
  -- poarta (predicatele UNICE ale modulelor, L19)
  IF p_tip = 'probe' THEN
    IF public.probe_teren_acces(true) IS NOT TRUE THEN
      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_emp := public.fn_portal_angajat_curent();
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('poze_upload.autor:' || v_uid::text, 0));
  -- (Jakarinos r1 P1) randul blocat INAINTEA deciziei pe stare: o incheiere concurenta (FOR UPDATE in fn_poze_upload_incheie) se termina
  -- intai, iar decizia se ia pe starea ei comisa (nu pe o citire veche urmata de un UPDATE fara rezultat)
  SELECT * INTO v_j FROM public.poze_upload_jurnal j WHERE j.cheie = p_cheie FOR UPDATE;
  IF FOUND THEN
    IF v_j.autor IS DISTINCT FROM v_uid OR v_j.tip IS DISTINCT FROM p_tip OR v_j.calc_id IS DISTINCT FROM p_calc_id
       OR v_j.employee_id IS DISTINCT FROM v_emp OR v_j.marime IS DISTINCT FROM p_marime THEN
      RAISE EXCEPTION 'POZE_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
  ELSE
    IF p_tip = 'probe' AND NOT EXISTS (SELECT 1 FROM public.probe_calcule c WHERE c.id = p_calc_id AND c.status IN ('planificata', 'in_executie')) THEN
      RAISE EXCEPTION 'POZE_TINTA' USING ERRCODE = 'PT404';
    END IF;
    IF (SELECT count(*) FROM public.poze_upload_jurnal j WHERE j.autor = v_uid AND j.emis_la > v_acum - interval '24 hours') >= 100
       OR (SELECT count(*) FROM public.poze_upload_jurnal j WHERE j.autor = v_uid AND j.stare = 'emis' AND j.expira_la > v_acum) >= 10 THEN
      RAISE EXCEPTION 'POZE_LIMITA' USING ERRCODE = 'PT429';
    END IF;
  END IF;
  -- L01: poarta reevaluata DUPA lacatul autorului, intr-o instructiune noua (o revocare comisa intre timp = refuz)
  IF p_tip = 'probe' THEN
    IF public.probe_teren_acces(true) IS NOT TRUE THEN
      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
  ELSIF public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF v_j.id IS NOT NULL THEN
    IF v_j.stare = 'confirmat' THEN
      RETURN jsonb_build_object('stare', 'confirmat', 'poza_id', v_j.poza_id, 'bucket', v_j.bucket_final, 'cale', v_j.cale_final);
    ELSIF v_j.stare = 'respins' THEN
      RAISE EXCEPTION 'POZE_RESPINSA' USING ERRCODE = 'PT409', DETAIL = v_j.motiv;
    END IF;
    -- (Jakarinos r1 P1) obiectul de asteptare a ajuns deja (incercare anterioara a ACESTEI chei, raspuns pierdut): fara URL nou (calea e
    -- ocupata, fara suprascriere); clientul trece la confirmare, unde verificarea decide termenul (si dupa expirarea dreptului de incarcare)
    IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'poze-incarcare' AND o.name = v_j.cale_incarcare) THEN
      RETURN jsonb_build_object('stare', 'incarcat', 'poza_id', v_j.poza_id, 'bucket_incarcare', 'poze-incarcare', 'cale_incarcare', v_j.cale_incarcare);
    END IF;
    IF v_acum > v_j.expira_la THEN
      RAISE EXCEPTION 'POZE_EXPIRATA' USING ERRCODE = 'PT409';
    END IF;
    UPDATE public.poze_upload_jurnal j SET cereri = j.cereri + 1, ultima_cerere_la = v_acum WHERE j.id = v_j.id AND j.stare = 'emis'
    RETURNING * INTO v_j;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'POZE_STARE' USING ERRCODE = 'PT409';
    END IF;
  ELSE
    v_poza := gen_random_uuid();
    INSERT INTO public.poze_upload_jurnal (cheie, tip, calc_id, employee_id, autor, rol, poza_id, bucket_final, cale_final, cale_incarcare, marime,
                                           emis_la, expira_la, cereri, ultima_cerere_la, stare)
    VALUES (p_cheie, p_tip, p_calc_id, v_emp, v_uid, v_rol, v_poza,
            CASE p_tip WHEN 'probe' THEN 'probe-citiri' ELSE 'portal-observatii' END,
            CASE p_tip WHEN 'probe' THEN 'teren/' || p_calc_id::text ELSE 'observatii/' || v_emp::text END || '/' || v_poza::text || '.jpg',
            CASE p_tip WHEN 'probe' THEN 'probe/' || p_calc_id::text ELSE 'observatii/' || v_emp::text END || '/' || v_poza::text || '.jpg',
            p_marime, v_acum, v_acum + interval '10 minutes', 1, v_acum, 'emis')
    ON CONFLICT (cheie) DO NOTHING
    RETURNING * INTO v_j;
    IF NOT FOUND THEN
      -- aceeasi cheie folosita intre timp de ALT autor (lacatul e pe autor)
      RAISE EXCEPTION 'POZE_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  RETURN jsonb_build_object('stare', 'emis', 'poza_id', v_j.poza_id, 'bucket_incarcare', 'poze-incarcare', 'cale_incarcare', v_j.cale_incarcare,
    'marime', v_j.marime, 'expira_la', v_j.expira_la);
END $fn$;

-- --- 4. Verificarea (pasul 2, ca utilizatorul) -------------------------------------------------------------------------------------------
-- Doar CITESTE: intrarea autorului (cheia), poarta de acum, obiectul de asteptare (exista, a ajuns PANA LA termen, marimea = cea declarata,
-- tipul image/jpeg). 'de_verificat' = edge-ul poate citi octetii si copia; 'de_respins' = edge-ul inchide intrarea (motivul) si sterge
-- obiectul de asteptare; obiectul inca lipsa in termen = POZE_NEINCARCATA (PT412, necunoscut: se reia).
CREATE FUNCTION public.fn_poze_upload_verifica(p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_rol text := current_setting('role', true); v_j public.poze_upload_jurnal%ROWTYPE;
  v_creat timestamptz; v_meta jsonb; v_motiv text;
BEGIN
  IF v_uid IS NULL OR v_rol IS NULL OR v_rol NOT IN ('authenticated', 'teren') THEN
    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'POZE_CERERE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_j FROM public.poze_upload_jurnal j WHERE j.cheie = p_cheie AND j.autor = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POZE_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  IF v_j.tip = 'probe' THEN
    IF public.probe_teren_acces(true) IS NOT TRUE THEN
      RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
  ELSIF public.fn_portal_angajat_curent() IS DISTINCT FROM v_j.employee_id THEN
    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF v_j.stare = 'confirmat' THEN
    RETURN jsonb_build_object('stare', 'confirmat', 'poza_id', v_j.poza_id, 'bucket', v_j.bucket_final, 'cale', v_j.cale_final);
  ELSIF v_j.stare = 'respins' THEN
    RAISE EXCEPTION 'POZE_RESPINSA' USING ERRCODE = 'PT409', DETAIL = v_j.motiv;
  END IF;
  SELECT o.created_at, o.metadata INTO v_creat, v_meta FROM storage.objects o
   WHERE o.bucket_id = 'poze-incarcare' AND o.name = v_j.cale_incarcare;
  IF NOT FOUND THEN
    IF now() > v_j.expira_la THEN
      v_motiv := 'expirat';
    ELSE
      RAISE EXCEPTION 'POZE_NEINCARCATA' USING ERRCODE = 'PT412';
    END IF;
  ELSIF v_creat IS NULL OR v_creat > v_j.expira_la THEN
    v_motiv := 'expirat';
  ELSIF v_meta IS NULL OR jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number'
        OR (v_meta ->> 'size') !~ '^[0-9]{1,10}$' OR (v_meta ->> 'size')::bigint IS DISTINCT FROM v_j.marime::bigint THEN
    v_motiv := 'marime';
  ELSIF (v_meta ->> 'mimetype') IS DISTINCT FROM 'image/jpeg' THEN
    v_motiv := 'tip';
  END IF;
  IF v_motiv IS NOT NULL THEN
    RETURN jsonb_build_object('stare', 'de_respins', 'motiv', v_motiv, 'poza_id', v_j.poza_id, 'bucket_incarcare', 'poze-incarcare',
      'cale_incarcare', v_j.cale_incarcare);
  END IF;
  RETURN jsonb_build_object('stare', 'de_verificat', 'poza_id', v_j.poza_id, 'bucket_incarcare', 'poze-incarcare', 'cale_incarcare', v_j.cale_incarcare,
    'bucket', v_j.bucket_final, 'cale', v_j.cale_final, 'marime', v_j.marime);
END $fn$;

-- --- 5. Incheierea (DOAR service_role: edge-ul, DUPA verificarea octetilor) -------------------------------------------------------------
-- 'confirmat': obiectul de asteptare tot in termen + obiectul FINAL existent, cu marimea cererii (copiat de edge, fara suprascriere).
-- 'respins': motivul (expirat / marime / tip / continut). Aceeasi incheiere repetata = acelasi rezultat (idempotent); alta = POZE_STARE.
CREATE FUNCTION public.fn_poze_upload_incheie(p_cheie uuid, p_rezultat text, p_motiv text, p_sha256 text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_j public.poze_upload_jurnal%ROWTYPE; v_creat timestamptz; v_meta jsonb;
BEGIN
  IF public.fn_portal_rol_server() IS NOT TRUE THEN
    RAISE EXCEPTION 'POZE_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL OR p_rezultat IS NULL OR p_rezultat NOT IN ('confirmat', 'respins')
     OR (p_rezultat = 'confirmat' AND (p_motiv IS NOT NULL OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$'))
     OR (p_rezultat = 'respins' AND (p_motiv IS NULL OR p_motiv NOT IN ('expirat', 'marime', 'tip', 'continut') OR p_sha256 IS NOT NULL)) THEN
    RAISE EXCEPTION 'POZE_CERERE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_j FROM public.poze_upload_jurnal j WHERE j.cheie = p_cheie FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POZE_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  IF v_j.stare <> 'emis' THEN
    IF v_j.stare = p_rezultat AND v_j.motiv IS NOT DISTINCT FROM p_motiv AND v_j.sha256 IS NOT DISTINCT FROM p_sha256 THEN
      RETURN jsonb_build_object('stare', v_j.stare, 'motiv', v_j.motiv, 'poza_id', v_j.poza_id, 'bucket', v_j.bucket_final, 'cale', v_j.cale_final,
        'repetat', true);
    END IF;
    RAISE EXCEPTION 'POZE_STARE' USING ERRCODE = 'PT409';
  END IF;
  IF p_rezultat = 'confirmat' THEN
    SELECT o.created_at INTO v_creat FROM storage.objects o WHERE o.bucket_id = 'poze-incarcare' AND o.name = v_j.cale_incarcare;
    IF NOT FOUND OR v_creat IS NULL OR v_creat > v_j.expira_la THEN
      RAISE EXCEPTION 'POZE_EXPIRATA' USING ERRCODE = 'PT409';
    END IF;
    SELECT o.metadata INTO v_meta FROM storage.objects o WHERE o.bucket_id = v_j.bucket_final AND o.name = v_j.cale_final;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'POZE_FINAL_LIPSA' USING ERRCODE = 'PT412';
    END IF;
    IF v_meta IS NULL OR jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number' OR (v_meta ->> 'size') !~ '^[0-9]{1,10}$'
       OR (v_meta ->> 'size')::bigint IS DISTINCT FROM v_j.marime::bigint OR (v_meta ->> 'mimetype') IS DISTINCT FROM 'image/jpeg' THEN
      RAISE EXCEPTION 'POZE_FINAL_DIFERIT' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  UPDATE public.poze_upload_jurnal j SET stare = p_rezultat, motiv = p_motiv, sha256 = p_sha256, incheiat_la = now()
   WHERE j.id = v_j.id AND j.stare = 'emis'
  RETURNING * INTO v_j;
  RETURN jsonb_build_object('stare', v_j.stare, 'motiv', v_j.motiv, 'poza_id', v_j.poza_id, 'bucket', v_j.bucket_final, 'cale', v_j.cale_final,
    'repetat', false);
END $fn$;

-- --- 6. Poarta pozelor (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatorul) -------------------------------------------
-- = poarta Probe (fn_portal_porti_lipsa_probe, NEATINSA) cu exceptiile pozelor declarate exact:
--   * fn_poze_upload_cere / _verifica: E1 le raporteaza 'functie:<sig>'; scoase DOAR daca sunt DEFINER, proprietar postgres, search_path fix si
--     EXECUTE exact {authenticated, postgres, teren} (intrari complete); altfel 'poze functie:';
--   * fn_poze_upload_incheie: EXECUTE exact {postgres, service_role}; altfel 'poze functie:'; nicio functie fn_poze_upload_* pentru anon;
--   * amprentele functiilor noi si ale dependentelor directe (poarta Probe, accesul Probe, identitatea portalului, rolul de server, legarea
--     pozei la Probe si la observatie); altfel 'poze amprenta:';
--   * jurnalul: RLS activ, fara politici, niciun drept pentru PUBLIC / anon / authenticated / service_role / teren (tabel + secventa); altfel
--     'poze relatie:';
--   * bucket-urile noi private, 5 MiB, doar image/jpeg; politicile restrictive exacte; altfel 'poze storage:';
--   * poarta insasi INVOKER, proprietar postgres, search_path fix, EXECUTE doar postgres.
CREATE FUNCTION public.fn_portal_porti_lipsa_poze() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; s text; v_acl text[]; v_amp text;
  c_teren CONSTANT text[] := ARRAY['public.fn_poze_upload_cere(text, bigint, uuid, integer)', 'public.fn_poze_upload_verifica(uuid)'];
  c_server CONSTANT text := 'public.fn_poze_upload_incheie(uuid, text, text, text)';
  -- C_AMPRENTE_POZE inceput
  c_amprente CONSTANT jsonb := '{"public.fn_portal_angajat_curent()":"8dd1280ae3654b523c1c542b358a2a51",
    "public.fn_portal_observatie_depune(uuid, date, text, text, uuid)":"de195774408e54e2ecbdf38ab7d7cea8",
    "public.fn_portal_rol_server()":"21077bf872743854fca450e7502a8aed",
    "public.fn_poze_upload_cere(text, bigint, uuid, integer)":"3d571614f18d4d8536300552c567f7e7",
    "public.fn_poze_upload_incheie(uuid, text, text, text)":"fe2aa64b61ea8a5b4c0e1b66879745f9",
    "public.fn_poze_upload_verifica(uuid)":"507a7f587f1a6ea8c6bf576ce7e905f3",
    "public.probe_teren_acces(boolean)":"90c051bb6f1f5e0f93db0c0d4adcb6d3",
    "public.probe_teren_poza(bigint, text, text)":"4af006a937faa6b5fd810ea8d867173a"}'::jsonb;
  c_poarta_probe CONSTANT text := '303ea2371199ce9b79b3ab3715e7d30f';
  c_politici CONSTANT text := '552f1f32b1a42dee97390c52460d1702';
  c_tabel CONSTANT text := 'f179f594fa4afc9a72f637beb07e26b2';
  -- C_AMPRENTE_POZE sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_probe();
  FOREACH s IN ARRAY c_teren || c_server LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF to_regprocedure(s) IS NOT NULL
       AND v_acl IS NOT DISTINCT FROM (CASE WHEN s = c_server
             THEN ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']
             ELSE ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'teren|postgres|EXECUTE|false'] END)::text[]
       AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                     AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
      IF s <> c_server THEN
        v := array_remove(v, 'functie:' || s);
      END IF;
    ELSE
      v := array_append(v, 'poze functie:' || s);
    END IF;
  END LOOP;
  -- nicio functie a pozelor executabila de anon (direct sau prin PUBLIC)
  FOR s IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname ~ '^fn_poze_upload_' AND has_function_privilege('anon', p.oid, 'EXECUTE')
           ORDER BY 1 LOOP
    v := array_append(v, 'poze functie:anon ' || s);
  END LOOP;
  FOR s IN SELECT jsonb_object_keys(c_amprente) ORDER BY 1 LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS NULL OR v_amp IS DISTINCT FROM (c_amprente ->> s) THEN
      v := array_append(v, 'poze amprenta:' || s);
    END IF;
  END LOOP;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_probe()'))
       IS DISTINCT FROM c_poarta_probe THEN
    v := array_append(v, 'poze amprenta:public.fn_portal_porti_lipsa_probe()');
  END IF;
  -- jurnalul: forma (coloane, constrangeri, indici), RLS activ, fara politici, fara drepturi pentru clienti (tabel + secventa)
  IF to_regclass('public.poze_upload_jurnal') IS NULL
     OR (SELECT md5(concat_ws('#',
           (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
              FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
           (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")
              FROM pg_constraint k WHERE k.conrelid = c.oid),
           (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text COLLATE "C")
              FROM pg_index i WHERE i.indrelid = c.oid),
           pg_get_userbyid(c.relowner), c.relrowsecurity::text, c.relforcerowsecurity::text))
           FROM pg_class c WHERE c.oid = to_regclass('public.poze_upload_jurnal')) IS DISTINCT FROM c_tabel
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = to_regclass('public.poze_upload_jurnal'))
     OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a
                 WHERE c.oid IN (to_regclass('public.poze_upload_jurnal'), to_regclass('public.poze_upload_jurnal_id_seq'))
                   AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('anon', 'authenticated', 'service_role', 'teren')))
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.poze_upload_jurnal') AND a.attacl IS NOT NULL) THEN
    v := array_append(v, 'poze relatie:public.poze_upload_jurnal');
  END IF;
  -- Storage: bucket-urile noi private (5 MiB, doar image/jpeg) + politicile restrictive exacte, pe tabele cu RLS activ
  IF (SELECT count(*) FROM storage.buckets b WHERE b.id IN ('poze-incarcare', 'portal-observatii') AND b.name = b.id AND b.public IS FALSE
        AND b.file_size_limit = 5242880 AND b.allowed_mime_types = ARRAY['image/jpeg']::text[]) <> 2
     OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'storage.objects'::regclass) IS NOT TRUE
     OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'storage.buckets'::regclass) IS NOT TRUE
     OR (SELECT md5(coalesce(string_agg(po.polrelid::regclass::text || ':' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text
                   || ':' || po.polroles::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '') || ':'
                   || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), chr(30) ORDER BY po.polname COLLATE "C"), ''))
           FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
             AND po.polname IN ('poze_upload_r_obiecte', 'poze_upload_r_bucketuri')) IS DISTINCT FROM c_politici THEN
    v := array_append(v, 'poze storage:bucket-uri / politici');
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'poze functie:public.fn_portal_porti_lipsa_poze()');
  END IF;
  RETURN v;
END $fn$;

-- --- 7. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------------
REVOKE ALL ON FUNCTION public.fn_poze_upload_cere(text, bigint, uuid, integer), public.fn_poze_upload_verifica(uuid),
  public.fn_poze_upload_incheie(uuid, text, text, text), public.fn_portal_porti_lipsa_poze()
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_poze_upload_cere(text, bigint, uuid, integer), public.fn_poze_upload_verifica(uuid)
  TO authenticated, teren;
GRANT EXECUTE ON FUNCTION public.fn_poze_upload_incheie(uuid, text, text, text)
  TO service_role;

-- --- 8. Postconditii + stampilele Izometrie --------------------------------------------------------------------------------------------
DO $post$
DECLARE v_inainte text := current_setting('gazpet.poze_porti_inainte', true); v_dupa text[]; r text; v_noi text[]; v_asteptat text[];
BEGIN
  v_dupa := public.fn_portal_porti_lipsa_poze();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION '20270307c: poarta poze difera de poarta Probe dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  -- drepturile EXECUTE in public: fiecare rol = inainte + EXACT functiile declarate; nimic retras
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'teren', 'service_role'] LOOP
    v_asteptat := CASE r WHEN 'authenticated' THEN ARRAY['fn_poze_upload_cere(text,bigint,uuid,integer)', 'fn_poze_upload_verifica(uuid)']
                         WHEN 'teren' THEN ARRAY['fn_poze_upload_cere(text,bigint,uuid,integer)', 'fn_poze_upload_verifica(uuid)']
                         WHEN 'service_role' THEN ARRAY['fn_poze_upload_incheie(uuid,text,text,text)']
                         ELSE NULL END;
    SELECT array_agg(x ORDER BY x) INTO v_noi FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND has_function_privilege(r, p.oid, 'EXECUTE')
        EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.poze_exec_' || r, true), chr(30))) y) d;
    IF v_noi IS DISTINCT FROM v_asteptat
       OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.poze_exec_' || r, true), chr(30))) y
                  EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                    AND has_function_privilege(r, p.oid, 'EXECUTE')) THEN
      RAISE EXCEPTION '20270307c: drepturile EXECUTE ale lui % nu sunt cele declarate (%)', r, v_noi;
    END IF;
  END LOOP;
  -- teren: niciun drept pe vreun tabel / vedere / coloana / secventa din public
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
               AND public.fn_portal_teren_rel_drept(c.oid) IS NOT FALSE) THEN
    RAISE EXCEPTION '20270307c: rolul teren are drepturi pe un tabel / o secventa din public';
  END IF;
  PERFORM set_config('gazpet.poze_porti_inainte', '', true);
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'teren', 'service_role'] LOOP
    PERFORM set_config('gazpet.poze_exec_' || r, '', true);
  END LOOP;
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270307c post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
