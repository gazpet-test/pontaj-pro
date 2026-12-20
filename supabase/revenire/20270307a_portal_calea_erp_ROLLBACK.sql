-- REVENIRE 20270307a_portal_calea_erp. Versiunea 20270307100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate calea ERP a portalului: retrage EXECUTE-ul lui authenticated pe cele 6 RPC-uri ale angajatului, sterge fn_portal_acces_disponibil
-- si poarta ERP, repune EXACT (VERBATIM) fn_portal_angajat_curent din F1c (20270306b), fn_hr_cereri_stare si fn_portal_observatie_depune
-- din F1a (20270305a); amprentele si ACL-urile verificate la final (aceeasi formula ca portile F1 / F1c).
-- DATELE RAMAN: cererile de concediu si observatiile depuse pe calea ERP NU se sterg (sunt cereri / observatii reale ale angajatilor, cu
--   jurnal; HR le vede si le decide ca pe oricare altele; angajatul ERP nu le mai vede din portal). De aceea revenirea NU refuza cand exista
--   asemenea randuri; le numara doar (NOTICE, agregat). O cerere ERP inca 'depusa' poate fi anulata dupa revenire doar de HR (respinsa).
-- ORDINEA REVENIRILOR: 20270307a se revine INAINTEA lui 20270306b / 20270305a (redefineste functii ale lor).
-- Ordinea lock-urilor (L06): nicio tabela blocata explicit; CREATE OR REPLACE ia doar randul functiei (lock_timeout 2 s: o asteptare prea
--   lunga anuleaza integral revenirea).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307a_portal_calea_erp_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270307a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.fn_portal_acces_disponibil()') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_erp()') IS NULL
     OR to_regprocedure('public.fn_portal_porti_lipsa_f1c()') IS NULL OR to_regprocedure('public.fn_portal_angajat_curent()') IS NULL
     OR NOT has_function_privilege('authenticated', 'public.fn_portal_concediu_sold()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270307a revenire: starea nu e cea pusa de migrare (sau 20270306b a fost revenita intai); nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

-- L14 / L15 (Jakarinos r1 P2): INAINTEA oricarei schimbari, starea trebuie sa fie EXACT cea instalata de 20270307a: corpul portii ERP =
-- cel revizuit (md5 generat de scripts/portal/erp_amprente.mjs) si poarta nu raporteaza nicio abatere 'erp ...' (amprentele celor 3 functii
-- redefinite + disponibilitatea + dependentele caii ERP, ACL-urile celor 7 functii, indicele unic pe profiles, poarta INVOKER fara EXECUTE
-- client). O corectie ulterioara (corp / ACL schimbat dupa aplicare) = refuz, nimic suprascris. Coordonarea DDL pana la COMMIT: runner-ul
-- tine lacatul consultativ global al livrarilor pe toata tranzactia (orice alta migrare / revenire prin runner asteapta).
DO $deriva$
DECLARE v text[];
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_erp()'))
       IS DISTINCT FROM
       -- C_MD5_POARTA_ERP inceput
       '578f49078d280b468014e47b024e2c82'
       -- C_MD5_POARTA_ERP sfarsit
  THEN
    RAISE EXCEPTION '20270307a revenire: poarta ERP nu e cea instalata de migrare (modificata dupa aplicare?); nimic schimbat';
  END IF;
  SELECT array_agg(x) INTO v FROM unnest(public.fn_portal_porti_lipsa_erp()) x WHERE x LIKE 'erp %';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION '20270307a revenire: deriva fata de starea instalata de migrare (%); nimic schimbat', array_to_string(v, '; ');
  END IF;
END $deriva$;

DO $date$ DECLARE v_c bigint; v_o bigint; BEGIN
  -- doar informativ: randurile create pe calea ERP raman (autorul cererii / observatiei din portal fara cont teren pe fisa)
  SELECT count(*) INTO v_c FROM public.hr_cereri_concediu c
   WHERE c.sursa = 'portal' AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = c.employee_id);
  SELECT count(*) INTO v_o FROM public.portal_observatii o
   WHERE NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = o.employee_id);
  RAISE NOTICE '20270307a revenire: raman (nu se sterg) % cereri si % observatii ale fiselor fara cont teren', v_c, v_o;
END $date$;

REVOKE EXECUTE ON FUNCTION public.fn_portal_concediu_sold(), public.fn_portal_concediu_lista(bigint, integer),
  public.fn_portal_concediu_depune(uuid, date, date), public.fn_portal_concediu_anuleaza(bigint, integer),
  public.fn_portal_observatie_depune(uuid, date, text, text, uuid), public.fn_portal_observatie_lista(bigint, integer)
  FROM authenticated;
DROP FUNCTION public.fn_portal_porti_lipsa_erp();
DROP FUNCTION public.fn_portal_acces_disponibil();
-- punctul de identitate: corpul F1c, VERBATIM (20270306b)
CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer;
BEGIN
  IF v_uid IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE OR public.fn_portal_sesiune_valida(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ';
  IF v_emp IS NULL THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN v_emp;
END $fn$;
-- trigger-ul de stare: corpul F1a, VERBATIM (20270305a)
CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_self boolean; v_hr boolean; v_mp boolean; v_lib text[];
  v_rol text := coalesce(nullif(current_setting('role', true), ''), 'none');
  c_mp CONSTANT text[] := ARRAY['status', 'semnat_mp_de', 'semnat_mp_la', 'motiv_respingere', 'versiune', 'updated_at'];
  c_ang CONSTANT text[] := ARRAY['status', 'versiune', 'updated_at'];
  c_consolidare CONSTANT text[] := ARRAY['status', 'observatii', 'versiune', 'updated_at'];
BEGIN
  IF v_uid IS NULL AND v_rol NOT IN ('none', 'service_role') THEN
    RAISE EXCEPTION 'CONCEDIU_CALE_NEAUTORIZATA' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.versiune := 1;
    IF NEW.motiv_pas_mp IS NOT NULL THEN
      RAISE EXCEPTION 'CONCEDIU_PROVENIENTA' USING ERRCODE = 'PT400';
    END IF;
    IF v_uid IS NULL THEN
      RETURN NEW;
    END IF;
    -- L01: lock-ul persoanei inaintea verificarilor (suprapunerea si legatura actorului se citesc dupa asteptare)
    IF NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || NEW.employee_id::text, 0));
    END IF;
    -- L01: randurile referite de cheile straine ale cererii (fisa; profilurile aprobatorului / semnatarilor) luate FOR KEY SHARE ACUM, in
    -- ordinea employees -> profiles (ORDER BY id): verificarile FK de la finalul instructiunii nu mai pot astepta dupa autorizare
    PERFORM 1 FROM public.employees e WHERE e.id = NEW.employee_id FOR KEY SHARE;
    PERFORM 1 FROM public.profiles pf WHERE pf.id IN (NEW.aprobator_id, NEW.semnat_mp_de, NEW.semnat_hr_de) ORDER BY pf.id FOR KEY SHARE;
    -- autorizarea crearii, DUPA toate asteptarile: portal = contul teren activ si eligibil al fisei; altfel (creare HR, consolidarea pornita
    -- din ecranul HR) = HR
    IF NEW.sursa = 'portal' THEN
      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id AND ct.stare = 'activ')
         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
    ELSIF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
      RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    -- cu JWT, o cerere noua porneste din 'depusa', fara semnaturi (deciziile trec doar prin tranzitiile de mai jos)
    IF NEW.status IS DISTINCT FROM 'depusa' OR NEW.semnat_mp_de IS NOT NULL OR NEW.semnat_mp_la IS NOT NULL
       OR NEW.semnat_hr_de IS NOT NULL OR NEW.semnat_hr_la IS NOT NULL THEN
      RAISE EXCEPTION 'CONCEDIU_STARE_INITIALA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.sursa NOT IN ('portal', 'reconciliere')
       AND (EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = NEW.employee_id)
            OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id)) THEN
      RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
    END IF;
    IF NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      IF public.fn_concediu_suprapunere(NEW.employee_id, NEW.data_start, NEW.data_sfarsit, NEW.id) THEN
        RAISE EXCEPTION 'CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  NEW.versiune := OLD.versiune + 1;
  IF NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.sursa IS DISTINCT FROM OLD.sursa OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.portal_cheie IS DISTINCT FROM OLD.portal_cheie OR NEW.portal_hash IS DISTINCT FROM OLD.portal_hash THEN
    RAISE EXCEPTION 'CONCEDIU_IMUABIL' USING ERRCODE = 'PT409';
  END IF;
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  -- L01: lock-ul persoanei (cerut de schimbarea perioadei unei cereri active) se ia INAINTEA oricarei evaluari a autorizarii: actorul,
  -- dreptul HR / MP si suprapunerea se citesc DUPA ultima asteptare (o revocare comisa intre timp = refuz). Ordinea ramane cerere -> persoana.
  IF (NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit)
     AND NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || NEW.employee_id::text, 0));
  END IF;
  -- L01: randurile referite de cheile straine ale cererii (fisa; profilurile aprobatorului / semnatarilor) luate FOR KEY SHARE ACUM, in
  -- ordinea employees -> profiles (ORDER BY id): verificarile FK de la finalul instructiunii nu mai pot astepta dupa autorizare
  PERFORM 1 FROM public.profiles pf WHERE pf.id IN (NEW.aprobator_id, NEW.semnat_mp_de, NEW.semnat_hr_de) ORDER BY pf.id FOR KEY SHARE;
  v_self := EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = OLD.employee_id)
         OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id);
  v_hr := public.fn_concediu_este_hr(v_uid) IS TRUE;
  v_mp := v_uid = OLD.aprobator_id AND public.fn_concediu_aprobator_valid(v_uid, OLD.employee_id) IS TRUE;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- consolidarea automata pornita de HR din ecran (TabConcedii -> fn_concediu_autogen -> fn_concediu_consolidare, cu JWT-ul omului):
    -- anuleaza cererile generate de sistem (sursa 'reconciliere'), schimband doar starea si observatiile; si pe cererea proprie a omului HR
    -- (nu e o aprobare).
    IF v_hr AND OLD.sursa = 'reconciliere' AND OLD.status = 'depusa' AND NEW.status = 'anulata' THEN
      v_lib := c_consolidare;
    ELSIF v_self THEN
      IF NOT (OLD.status = 'depusa' AND NEW.status = 'anulata') THEN
        RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
      END IF;
      -- anularea proprie = DOAR contul teren ACTIV si eligibil al fisei, verificat dupa toate asteptarile (v_self ramane detectarea
      -- identitatii proprii, folosita si la interdictia auto-aprobarii)
      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id AND ct.stare = 'activ')
         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
        RAISE EXCEPTION 'CONCEDIU_ANULARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      v_lib := c_ang;
    ELSIF v_hr AND ((OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa'))
                 OR (OLD.status = 'aprobata_mp' AND NEW.status IN ('aprobata', 'respinsa'))) THEN
      v_lib := NULL;
      -- pe o cerere din portal, pasul MP facut de HR cere MEREU motiv (si cand HR e aprobatorul desemnat; spec 4.1 calea HR)
      IF NEW.status = 'aprobata_mp' AND OLD.sursa = 'portal' AND NEW.motiv_pas_mp IS NULL THEN
        RAISE EXCEPTION 'CONCEDIU_MOTIV_PAS_MP' USING ERRCODE = 'PT400';
      END IF;
    ELSIF v_mp AND OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa') THEN
      v_lib := c_mp;
    ELSE
      RAISE EXCEPTION 'CONCEDIU_TRANZITIE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'aprobata_mp' AND (NEW.semnat_mp_de IS DISTINCT FROM v_uid OR NEW.semnat_mp_la IS NULL) THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.status = 'aprobata' AND (NEW.semnat_hr_de IS DISTINCT FROM v_uid OR NEW.semnat_hr_la IS NULL) THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.status = 'respinsa' AND v_lib IS NOT DISTINCT FROM c_mp AND coalesce(NEW.motiv_respingere, '') !~ '[^[:space:]]' THEN
      RAISE EXCEPTION 'CONCEDIU_MOTIV' USING ERRCODE = 'PT400';
    END IF;
  ELSE
    -- fara schimbare de stare: doar HR, niciodata pe propria cerere
    IF v_self OR NOT v_hr THEN
      RAISE EXCEPTION 'CONCEDIU_TRANZITIE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    v_lib := NULL;
  END IF;
  IF v_lib IS NOT NULL THEN
    IF (to_jsonb(NEW) - v_lib) IS DISTINCT FROM (to_jsonb(OLD) - v_lib) THEN
      RAISE EXCEPTION 'CONCEDIU_COLOANE_REFUZATE' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- HR: semnaturile doar in tranzitia lor; motiv_pas_mp doar la pasul MP
    IF (NEW.semnat_mp_de IS DISTINCT FROM OLD.semnat_mp_de OR NEW.semnat_mp_la IS DISTINCT FROM OLD.semnat_mp_la OR NEW.motiv_pas_mp IS DISTINCT FROM OLD.motiv_pas_mp)
       AND NOT (OLD.status = 'depusa' AND NEW.status = 'aprobata_mp') THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF (NEW.semnat_hr_de IS DISTINCT FROM OLD.semnat_hr_de OR NEW.semnat_hr_la IS DISTINCT FROM OLD.semnat_hr_la)
       AND NOT (OLD.status = 'aprobata_mp' AND NEW.status = 'aprobata') THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF (NEW.an IS DISTINCT FROM OLD.an OR NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit
        OR NEW.nr_zile_lucratoare IS DISTINCT FROM OLD.nr_zile_lucratoare)
       AND NOT (NEW.status = OLD.status AND OLD.status IN ('depusa', 'aprobata_mp')) THEN
      RAISE EXCEPTION 'CONCEDIU_PERIOADA_INGHETATA' USING ERRCODE = 'PT409';
    END IF;
    IF (NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit)
       AND NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      -- lock-ul persoanei e deja tinut (luat mai sus, inaintea autorizarii)
      IF public.fn_concediu_suprapunere(NEW.employee_id, NEW.data_start, NEW.data_sfarsit, NEW.id) THEN
        RAISE EXCEPTION 'CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';
      END IF;
    END IF;
    IF NEW.aprobator_id IS DISTINCT FROM OLD.aprobator_id OR NEW.motiv_rutare IS DISTINCT FROM OLD.motiv_rutare THEN
      IF NOT (NEW.status = OLD.status AND OLD.status IN ('depusa', 'aprobata_mp') AND NEW.motiv_rutare = 'hr_reasignat'
              AND NEW.aprobator_id IS DISTINCT FROM OLD.aprobator_id
              AND (NEW.aprobator_id IS NULL OR public.fn_concediu_aprobator_valid(NEW.aprobator_id, OLD.employee_id) IS TRUE)) THEN
        RAISE EXCEPTION 'CONCEDIU_REASIGNARE_REFUZATA' USING ERRCODE = 'PT400';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $fn$;
-- observatia: corpul F1a, VERBATIM (20270305a)
CREATE OR REPLACE FUNCTION public.fn_portal_observatie_depune(p_cheie uuid, p_data date, p_tip text, p_text text, p_poza uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_emp integer := public.fn_portal_angajat_curent(); v_uid uuid := auth.uid();
  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date; v_text text; v_path text; v_hash text; v_o public.portal_observatii%ROWTYPE;
  v_ruta record; v_id bigint; v_nume text; v_titlu text; v_mesaj text;
BEGIN
  IF p_cheie IS NULL OR p_data IS NULL OR p_tip IS NULL OR p_text IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_DATE_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  IF p_tip NOT IN ('pontaj_gresit', 'zi_nepontata', 'diurna_lipsa', 'santier_gresit', 'alta') THEN
    RAISE EXCEPTION 'PORTAL_OBS_TIP' USING ERRCODE = 'PT400';
  END IF;
  v_text := btrim(replace(replace(p_text, chr(13) || chr(10), chr(10)), chr(13), chr(10)), ' ' || chr(9) || chr(10));
  IF char_length(v_text) NOT BETWEEN 1 AND 500 OR v_text !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'PORTAL_OBS_TEXT' USING ERRCODE = 'PT400';
  END IF;
  IF translate(v_text, chr(10) || chr(9), '') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'PORTAL_OBS_TEXT' USING ERRCODE = 'PT400';
  END IF;
  v_path := CASE WHEN p_poza IS NOT NULL THEN 'observatii/' || v_emp::text || '/' || p_poza::text || '.jpg' END;
  v_hash := encode(sha256(convert_to(concat_ws('|', 'observatie', v_emp::text, p_data::text, p_tip, v_text, coalesce(v_path, '')), 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || v_emp::text, 0));
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR SHARE;
  -- L01: contul teren si fisa reverificate DUPA lock-uri (o revocare / incetare comisa in timpul asteptarii = refuz)
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_o FROM public.portal_observatii o WHERE o.cheie_client = p_cheie;
  IF FOUND THEN
    IF v_o.employee_id IS DISTINCT FROM v_emp OR v_o.continut_sha256 IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('id', v_o.id, 'stare', v_o.stare, 'deja', true);
  END IF;
  -- verificarile care depind de ziua de azi vin DUPA cautarea cheii: un retry al unei observatii deja salvate (raspuns pierdut, reluat
  -- dupa miezul noptii) primeste observatia existenta, nu o eroare (L04 / L05)
  IF p_data > v_azi OR p_data < v_azi - 61 THEN
    RAISE EXCEPTION 'PORTAL_OBS_DATA' USING ERRCODE = 'PT400';
  END IF;
  IF (SELECT count(*) FROM public.portal_observatii o WHERE o.employee_id = v_emp AND o.zi_depunere = v_azi) >= 10 THEN
    RAISE EXCEPTION 'PORTAL_OBS_LIMITA_ZI' USING ERRCODE = 'PT429';
  END IF;
  IF v_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'portal-observatii' AND so.name = v_path) THEN
    RAISE EXCEPTION 'PORTAL_OBS_POZA_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_ruta FROM public.fn_portal_ruta(v_emp, p_data, 'sef');
  -- L01: identitatea si fisa reverificate DUPA ultima asteptare (lock-urile rutarii), imediat inaintea scrierii
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.portal_observatii (employee_id, data, tip, mesaj, poza_path, sef_santier_employee_id, sef_santier_profile_id,
                                        motiv_copie, ruta_detaliu, cheie_client, continut_sha256, zi_depunere)
  VALUES (v_emp, p_data, p_tip, v_text, v_path, v_ruta.rol_employee_id, v_ruta.profil,
          CASE WHEN v_ruta.profil IS NOT NULL THEN 'copie_sef' ELSE 'copie_fara_sef' END, v_ruta.motiv, p_cheie, v_hash, v_azi)
  ON CONFLICT (cheie_client) DO NOTHING
  RETURNING portal_observatii.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.portal_observatii_jurnal (observatie_id, actiune, facut_de, vechi, nou)
  VALUES (v_id, 'depune', v_uid, NULL, jsonb_build_object('stare', 'trimisa', 'motiv_copie',
          CASE WHEN v_ruta.profil IS NOT NULL THEN 'copie_sef' ELSE 'copie_fara_sef' END, 'ruta_detaliu', v_ruta.motiv,
          'sef_santier_profile_id', v_ruta.profil, 'zi_pontaj', v_ruta.zi_aleasa));
  SELECT e.name INTO v_nume FROM public.employees e WHERE e.id = v_emp;
  v_titlu := 'Observatie din portal: ' || CASE p_tip WHEN 'pontaj_gresit' THEN 'pontaj gresit' WHEN 'zi_nepontata' THEN 'zi nepontata'
               WHEN 'diurna_lipsa' THEN 'diurna lipsa' WHEN 'santier_gresit' THEN 'santier gresit' ELSE 'alta' END;
  v_mesaj := coalesce(v_nume, 'Angajat') || ', ziua ' || to_char(p_data, 'DD.MM.YYYY') || ': ' || v_text;
  INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
  SELECT d.pid, 'info', 'HR', v_titlu, v_mesaj, '/hr?tab=observatii'
    FROM (SELECT pd.profile_id AS pid FROM public.portal_destinatari pd
          UNION SELECT pf.id FROM public.profiles pf
                 WHERE pf.is_owner IS TRUE AND NOT EXISTS (SELECT 1 FROM public.portal_destinatari pd2 WHERE pd2.rol = 'preia')
          UNION SELECT v_ruta.profil WHERE v_ruta.profil IS NOT NULL) d
   WHERE d.pid IS NOT NULL
   ORDER BY d.pid;
  RETURN jsonb_build_object('id', v_id, 'stare', 'trimisa', 'deja', false);
END $fn$;

DO $post$
DECLARE v text; s text; v_acl text[];
BEGIN
  IF to_regprocedure('public.fn_portal_acces_disponibil()') IS NOT NULL OR to_regprocedure('public.fn_portal_porti_lipsa_erp()') IS NOT NULL THEN
    RAISE EXCEPTION '20270307a revenire: functiile caii ERP au ramas';
  END IF;
  -- amprentele F1c / F1a (aceeasi formula ca portile F1 / F1c si preflight-ul 20270307a)
  FOR v IN SELECT f FROM (VALUES
      ('public.fn_portal_angajat_curent()=0a0a1deaed02e32ef6d513ca8fb834d1'),
      ('public.fn_hr_cereri_stare()=052936843e808e9fe0f2a35b573cf3eb'),
      ('public.fn_portal_observatie_depune(uuid, date, text, text, uuid)=0b084bd2e15e566f9ad3fde9a0d2b687')) x(f) LOOP
    IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                   || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
          FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1))) IS DISTINCT FROM split_part(v, '=', 2) THEN
      RAISE EXCEPTION '20270307a revenire: % nu a revenit la forma F1a / F1c', split_part(v, '=', 1);
    END IF;
  END LOOP;
  -- ACL-ul celor 6 RPC-uri: din nou exact {postgres, teren}; identitatea si trigger-ul: doar postgres
  FOREACH s IN ARRAY ARRAY['public.fn_portal_concediu_sold()', 'public.fn_portal_concediu_lista(bigint, integer)',
      'public.fn_portal_concediu_depune(uuid, date, date)', 'public.fn_portal_concediu_anuleaza(bigint, integer)',
      'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'public.fn_portal_observatie_lista(bigint, integer)',
      'public.fn_portal_angajat_curent()', 'public.fn_hr_cereri_stare()'] LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF v_acl IS DISTINCT FROM (CASE WHEN s IN ('public.fn_portal_angajat_curent()', 'public.fn_hr_cereri_stare()') THEN ARRAY['postgres|postgres|EXECUTE|false']
                                    ELSE ARRAY['postgres|postgres|EXECUTE|false', 'teren|postgres|EXECUTE|false'] END)::text[] THEN
      RAISE EXCEPTION '20270307a revenire: ACL-ul % nu a revenit (%)', s, v_acl;
    END IF;
  END LOOP;
  -- poarta F1c (neatinsa) nu mai vede nicio abatere a functiilor atinse de calea ERP
  IF EXISTS (SELECT 1 FROM unnest(public.fn_portal_porti_lipsa_f1c()) x
              WHERE x LIKE '%fn_portal_angajat_curent%' OR x LIKE '%fn_hr_cereri_stare%' OR x LIKE '%fn_portal_concediu_%'
                 OR x LIKE '%fn_portal_observatie_%' OR x LIKE '%fn_portal_acces_disponibil%') THEN
    RAISE EXCEPTION '20270307a revenire: poarta F1c vede inca functiile caii ERP';
  END IF;
END $post$;
