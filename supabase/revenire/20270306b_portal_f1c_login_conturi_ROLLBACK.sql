-- REVENIRE 20270306b_portal_f1c_login_conturi. Versiunea 20270306200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate tot ce a pus F1c: trigger-ul de propunere de pe employees, jobul pg_cron de reconciliere, RPC-urile / functiile F1c, poarta F1c,
-- tabelele portalului (setari, intentii, telefoane confirmate, login, dispozitive, coduri, trimiteri SMS, sesiuni, jurnal, coada) si repune
-- fn_portal_angajat_curent EXACT in forma F1a (fara poarta de sesiune; amprenta F1a verificata la final). F1a si securizarea raman neatinse.
-- ORDINEA REVENIRILOR: 20270306b se revine INAINTEA lui 20270305a (aceasta redefineste o functie F1a).
-- L14: dupa LOCK, refuza daca exista date / istoric F1c: propuneri, conturi de login, dispozitive, coduri, trimiteri, sesiuni, jurnal,
--   telefoane confirmate, schimbari ale starii fiselor dupa instalare (fotografia de la instalare nu e istoric), comutatorul SMS pornit sau jobul pornit.
-- Ordinea lock-urilor (L06), aceeasi ca a RPC-urilor F1c: employees (DROP TRIGGER) -> portal_conturi_login -> portal_dispozitive ->
--   portal_coduri_activare -> portal_sesiuni -> portal_sms_trimiteri -> portal_acces_jurnal -> portal_cont_coada -> restul (lock_timeout 2 s:
--   la asteptare prea lunga revenirea se anuleaza integral).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306b_portal_f1c_login_conturi_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270306b revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('portal_setari',
          'portal_cont_intentii', 'portal_telefon_confirmat', 'portal_conturi_login', 'portal_dispozitive', 'portal_coduri_activare',
          'portal_sms_trimiteri', 'portal_sesiuni', 'portal_acces_jurnal', 'portal_cont_coada')) <> 10
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_portal_nume_cheie', 'fn_portal_telefon_e164',
          'fn_portal_pin_slab', 'fn_portal_cont_eligibil_server', 'fn_portal_rol_server', 'fn_portal_sursa_admite', 'fn_portal_cont_login_blocheaza',
          'fn_portal_cod_nou', 'fn_portal_bcrypt_fals', 'fn_portal_jurnal', 'fn_portal_jwt_sesiune', 'fn_portal_sesiune_valida', 'fn_portal_hr_poate', 'fn_portal_telefon_valabil', 'fn_portal_candidati', 'fn_portal_telefon_schimbat',
          'fn_portal_login', 'fn_portal_activare_confirma', 'fn_portal_sms_cere', 'fn_portal_sms_rezultat', 'fn_portal_sesiune_porneste',
          'fn_portal_sesiune_inchide', 'fn_portal_sesiune_stare', 'fn_portal_conturi_lista', 'fn_portal_activare_emite', 'fn_portal_telefon_confirma',
          'fn_portal_dispozitiv_revoca', 'fn_portal_acces_reseteaza', 'fn_portal_propunere_inchide', 'fn_portal_cont_creare_drept',
          'fn_portal_cont_propune', 'fn_portal_cont_reconciliere', 'fn_portal_porti_lipsa_f1c')) <> 33
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.employees'::regclass AND t.tgname = 'trg_portal_cont_propune'
                      AND NOT t.tgisinternal AND t.tgtype = 21 AND t.tgfoid = to_regprocedure('public.fn_portal_cont_propune()'))
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.employees'::regclass AND t.tgname = 'trg_portal_telefon_schimbat'
                      AND NOT t.tgisinternal AND t.tgtype = 17 AND t.tgfoid = to_regprocedure('public.fn_portal_telefon_schimbat()'))
     OR to_regprocedure('public.fn_portal_angajat_curent()') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_f1()') IS NULL
     OR (SELECT count(*) FROM cron.job j WHERE j.jobname = 'portal_cont_reconciliere') <> 1 THEN
    RAISE EXCEPTION '20270306b revenire: starea nu e cea pusa de migrare (sau 20270305a a fost revenita intai); nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.portal_conturi_login, public.portal_dispozitive, public.portal_coduri_activare, public.portal_sesiuni, public.portal_sms_trimiteri,
  public.portal_acces_jurnal, public.portal_cont_coada, public.portal_telefon_confirmat, public.portal_setari, public.portal_cont_intentii
  IN ACCESS EXCLUSIVE MODE;

DO $date$ DECLARE v_n text; BEGIN
  SELECT string_agg(x.t || '=' || x.n, ', ') INTO v_n FROM (
    SELECT 'conturi_login' AS t, count(*) AS n FROM public.portal_conturi_login
    UNION ALL SELECT 'dispozitive', count(*) FROM public.portal_dispozitive
    UNION ALL SELECT 'coduri', count(*) FROM public.portal_coduri_activare
    UNION ALL SELECT 'sesiuni', count(*) FROM public.portal_sesiuni
    UNION ALL SELECT 'trimiteri_sms', count(*) FROM public.portal_sms_trimiteri
    UNION ALL SELECT 'jurnal_acces', count(*) FROM public.portal_acces_jurnal
    UNION ALL SELECT 'propuneri', count(*) FROM public.portal_cont_coada
    UNION ALL SELECT 'telefoane_confirmate', count(*) FROM public.portal_telefon_confirmat
    UNION ALL SELECT 'stari_fise_schimbate', count(*) FROM public.portal_cont_intentii i
               WHERE i.la IS DISTINCT FROM (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id)
    UNION ALL SELECT 'comutator_sms_pornit', count(*) FROM public.portal_setari s WHERE s.sms_activare IS NOT FALSE
    UNION ALL SELECT 'job_pornit', count(*) FROM cron.job j WHERE j.jobname = 'portal_cont_reconciliere' AND j.active IS NOT FALSE) x WHERE x.n > 0;
  IF v_n IS NOT NULL THEN
    RAISE EXCEPTION '20270306b revenire: exista date / istoric / configurare F1c (%); revenirea cere decizie separata; nimic schimbat', v_n;
  END IF;
END $date$;

DROP TRIGGER trg_portal_cont_propune ON public.employees;
DROP TRIGGER trg_portal_telefon_schimbat ON public.employees;
DO $cron$ BEGIN
  IF cron.unschedule('portal_cont_reconciliere') IS NOT TRUE THEN RAISE EXCEPTION '20270306b revenire: cron.unschedule a esuat'; END IF;
END $cron$;
-- punctul de identitate: corpul F1a, VERBATIM (20270305a)
CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer;
BEGIN
  IF v_uid IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ';
  IF v_emp IS NULL THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN v_emp;
END $fn$;
DROP FUNCTION public.fn_portal_porti_lipsa_f1c();
DROP FUNCTION public.fn_portal_login(uuid, text, text, text, text);
DROP FUNCTION public.fn_portal_activare_confirma(text, text, text, text, text, text);
DROP FUNCTION public.fn_portal_sms_cere(text, text, text);
DROP FUNCTION public.fn_portal_sms_rezultat(bigint, text);
DROP FUNCTION public.fn_portal_sesiune_porneste(text);
DROP FUNCTION public.fn_portal_sesiune_inchide();
DROP FUNCTION public.fn_portal_sesiune_stare();
DROP FUNCTION public.fn_portal_conturi_lista(integer, integer);
DROP FUNCTION public.fn_portal_activare_emite(integer, text);
DROP FUNCTION public.fn_portal_telefon_confirma(integer, text);
DROP FUNCTION public.fn_portal_dispozitiv_revoca(uuid, text);
DROP FUNCTION public.fn_portal_acces_reseteaza(integer, text);
DROP FUNCTION public.fn_portal_propunere_inchide(bigint, text, text, integer);
DROP FUNCTION public.fn_portal_cont_creare_drept(uuid);
DROP FUNCTION public.fn_portal_cont_propune();
DROP FUNCTION public.fn_portal_telefon_schimbat();
DROP FUNCTION public.fn_portal_candidati(text, text, uuid[]);
DROP FUNCTION public.fn_portal_telefon_valabil(integer, text);
DROP FUNCTION public.fn_portal_cont_reconciliere();
DROP FUNCTION public.fn_portal_sesiune_valida(uuid);
DROP FUNCTION public.fn_portal_jwt_sesiune();
DROP FUNCTION public.fn_portal_hr_poate(uuid, integer);
DROP FUNCTION public.fn_portal_jurnal(text, text, uuid, integer, uuid, bigint, text, uuid, text);
DROP FUNCTION public.fn_portal_bcrypt_fals(text);
DROP FUNCTION public.fn_portal_cod_nou(text);
DROP FUNCTION public.fn_portal_cont_login_blocheaza(uuid);
DROP FUNCTION public.fn_portal_sursa_admite(text);
DROP FUNCTION public.fn_portal_rol_server();
DROP FUNCTION public.fn_portal_cont_eligibil_server(uuid);
DROP FUNCTION public.fn_portal_pin_slab(text, integer);
DROP FUNCTION public.fn_portal_telefon_e164(text);
DROP FUNCTION public.fn_portal_nume_cheie(text);
DROP TABLE public.portal_sesiuni;
DROP TABLE public.portal_sms_trimiteri;
DROP TABLE public.portal_coduri_activare;
DROP TABLE public.portal_dispozitive;
DROP TABLE public.portal_conturi_login;
DROP TABLE public.portal_acces_jurnal;
DROP TABLE public.portal_cont_coada;
DROP TABLE public.portal_telefon_confirmat;
DROP TABLE public.portal_cont_intentii;
DROP TABLE public.portal_setari;

DO $post$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('portal_setari', 'portal_cont_intentii',
          'portal_telefon_confirmat', 'portal_conturi_login', 'portal_dispozitive', 'portal_coduri_activare', 'portal_sms_trimiteri',
          'portal_sesiuni', 'portal_acces_jurnal', 'portal_cont_coada'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_portal_nume_cheie', 'fn_portal_telefon_e164',
          'fn_portal_pin_slab', 'fn_portal_cont_eligibil_server', 'fn_portal_rol_server', 'fn_portal_sursa_admite', 'fn_portal_cont_login_blocheaza',
          'fn_portal_cod_nou', 'fn_portal_bcrypt_fals', 'fn_portal_jurnal', 'fn_portal_jwt_sesiune', 'fn_portal_sesiune_valida', 'fn_portal_hr_poate', 'fn_portal_telefon_valabil', 'fn_portal_candidati', 'fn_portal_telefon_schimbat',
          'fn_portal_login', 'fn_portal_activare_confirma', 'fn_portal_sms_cere', 'fn_portal_sms_rezultat', 'fn_portal_sesiune_porneste',
          'fn_portal_sesiune_inchide', 'fn_portal_sesiune_stare', 'fn_portal_conturi_lista', 'fn_portal_activare_emite', 'fn_portal_telefon_confirma',
          'fn_portal_dispozitiv_revoca', 'fn_portal_acces_reseteaza', 'fn_portal_propunere_inchide', 'fn_portal_cont_creare_drept',
          'fn_portal_cont_propune', 'fn_portal_cont_reconciliere', 'fn_portal_porti_lipsa_f1c'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.employees'::regclass AND t.tgname IN ('trg_portal_cont_propune', 'trg_portal_telefon_schimbat'))
     OR EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'portal_cont_reconciliere')
     -- amprenta F1a a punctului de identitate (aceeasi formula ca poarta F1 si preflight-ul 20270306b)
     OR (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                    || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
           FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_angajat_curent()')) IS DISTINCT FROM '19d24e719305e94ee5b7fe2e1c65dcef'
     OR EXISTS (SELECT 1 FROM unnest(public.fn_portal_porti_lipsa_f1()) x WHERE x LIKE '%fn_portal_angajat_curent%' OR x LIKE '%fn_portal_sesiune%') THEN
    RAISE EXCEPTION '20270306b revenire: postconditia structurii nu e indeplinita';
  END IF;
END $post$;
