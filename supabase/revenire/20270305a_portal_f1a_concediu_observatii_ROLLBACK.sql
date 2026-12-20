-- REVENIRE 20270305a_portal_f1a_concediu_observatii. Versiunea 20270305100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate tot ce a pus F1a: trigger-ul de stare, RPC-urile / functiile F1, poarta F1, tabelele observatiilor, coloanele noi de pe
-- hr_cereri_concediu (versiune, motiv_rutare, motiv_pas_mp, portal_cheie, portal_hash) cu constrangerile lor, si repune CHECK-ul
-- sursei la forma de dinainte (fara 'portal'). Securizarea (20270304a) si poarta E1 raman neatinse.
-- L14: dupa LOCK, refuza daca exista date / istoric F1: observatii, jurnalul lor, destinatari configurati, cereri din portal, motive de
--   rutare / de pas MP, randuri F1 ('f1_%') in hr_cereri_concediu_jurnal. Revenirea cu date cere o decizie separata (alt fisier, aprobat).
-- Ordinea lock-urilor (L06), aceeasi ca a RPC-urilor F1 si ale securizarii (cererea, apoi jurnalul cererilor): hr_cereri_concediu -> hr_cereri_concediu_jurnal ->
--   portal_observatii -> portal_observatii_jurnal -> portal_destinatari (lock_timeout 2 s: la asteptare prea lunga revenirea se anuleaza integral).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270305a_portal_f1a_concediu_observatii_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270305a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270305a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.portal_observatii') IS NULL OR to_regclass('public.portal_observatii_jurnal') IS NULL
     OR to_regclass('public.portal_destinatari') IS NULL
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND NOT a.attisdropped
           AND a.attname IN ('versiune', 'motiv_rutare', 'motiv_pas_mp', 'portal_cheie', 'portal_hash')) <> 5
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
          'fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune', 'fn_portal_concediu_anuleaza',
          'fn_portal_observatie_depune', 'fn_portal_observatie_lista', 'fn_concediu_mp_lista', 'fn_concediu_mp_este_aprobator',
          'fn_concediu_mp_decide', 'fn_concediu_hr_decide', 'fn_concediu_hr_reasigneaza', 'fn_portal_obs_hr_preia', 'fn_portal_obs_hr_raspunde',
          'fn_portal_ruta', 'fn_portal_ore_pontaj', 'fn_portal_angajat_curent', 'fn_concediu_aprobator_valid', 'fn_hr_cereri_stare',
          'fn_portal_concediu_destinatar', 'fn_portal_concediu_sold_calc', 'fn_portal_observatii_garda', 'fn_portal_obs_jurnal_imuabil',
          'fn_portal_porti_lipsa_f1', 'fn_concediu_hr_perioada', 'fn_concediu_suprapunere')) <> 25
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND t.tgname = 'trg_hr_cereri_stare'
                      AND NOT t.tgisinternal AND t.tgtype = 23 AND t.tgfoid = to_regprocedure('public.fn_hr_cereri_stare()')) THEN
    RAISE EXCEPTION '20270305a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
  -- 20270305b (retragerea RPC-urilor vechi ale securizarii) se revine INTAI: altfel ecranul HR ramane fara nicio cale de scriere
  IF to_regprocedure('public.fn_concediu_hr_semneaza(bigint, text)') IS NOT NULL
     AND NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_semneaza(bigint, text)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270305a revenire: 20270305b e aplicata (RPC-urile vechi retrase); se revine intai 20270305b; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

LOCK TABLE public.hr_cereri_concediu, public.hr_cereri_concediu_jurnal, public.portal_observatii, public.portal_observatii_jurnal, public.portal_destinatari IN ACCESS EXCLUSIVE MODE;

DO $date$ DECLARE v_n text; BEGIN
  SELECT string_agg(x.t || '=' || x.n, ', ') INTO v_n FROM (
    SELECT 'observatii' AS t, count(*) AS n FROM public.portal_observatii
    UNION ALL SELECT 'jurnal_observatii', count(*) FROM public.portal_observatii_jurnal
    UNION ALL SELECT 'destinatari', count(*) FROM public.portal_destinatari
    UNION ALL SELECT 'cereri_portal_sau_rutate', count(*) FROM public.hr_cereri_concediu
               WHERE sursa = 'portal' OR portal_cheie IS NOT NULL OR motiv_rutare IS NOT NULL OR motiv_pas_mp IS NOT NULL
    UNION ALL SELECT 'jurnal_cereri_f1', count(*) FROM public.hr_cereri_concediu_jurnal WHERE left(actiune, 3) = 'f1_') x WHERE x.n > 0;
  IF v_n IS NOT NULL THEN
    RAISE EXCEPTION '20270305a revenire: exista date / istoric F1 (%); revenirea cere decizie separata; nimic schimbat', v_n;
  END IF;
END $date$;

DROP TRIGGER trg_hr_cereri_stare ON public.hr_cereri_concediu;
DROP FUNCTION public.fn_portal_porti_lipsa_f1();
DROP FUNCTION public.fn_portal_concediu_sold();
DROP FUNCTION public.fn_portal_concediu_lista(bigint, integer);
DROP FUNCTION public.fn_portal_concediu_depune(uuid, date, date);
DROP FUNCTION public.fn_portal_concediu_anuleaza(bigint, integer);
DROP FUNCTION public.fn_portal_observatie_depune(uuid, date, text, text, uuid);
DROP FUNCTION public.fn_portal_observatie_lista(bigint, integer);
DROP FUNCTION public.fn_concediu_mp_lista(bigint, integer);
DROP FUNCTION public.fn_concediu_mp_este_aprobator();
DROP FUNCTION public.fn_concediu_mp_decide(bigint, text, text, text, integer);
DROP FUNCTION public.fn_concediu_hr_decide(bigint, text, text, text, integer);
DROP FUNCTION public.fn_concediu_hr_perioada(bigint, date, date, text, integer);
DROP FUNCTION public.fn_concediu_hr_reasigneaza(bigint, uuid, text, text, uuid, integer);
DROP FUNCTION public.fn_portal_obs_hr_preia(bigint, integer);
DROP FUNCTION public.fn_portal_obs_hr_raspunde(bigint, text, text, integer);
DROP FUNCTION public.fn_portal_concediu_sold_calc(integer);
DROP FUNCTION public.fn_portal_concediu_destinatar(text, text, uuid);
DROP FUNCTION public.fn_portal_angajat_curent();
DROP FUNCTION public.fn_portal_ruta(integer, date, text);
DROP FUNCTION public.fn_hr_cereri_stare();
DROP TABLE public.portal_observatii_jurnal;
DROP TABLE public.portal_observatii;
DROP TABLE public.portal_destinatari;
DROP FUNCTION public.fn_portal_observatii_garda();
DROP FUNCTION public.fn_portal_obs_jurnal_imuabil();
DROP FUNCTION public.fn_concediu_aprobator_valid(uuid, integer);
DROP FUNCTION public.fn_concediu_suprapunere(integer, date, date, bigint);
DROP FUNCTION public.fn_portal_ore_pontaj(timestamptz, timestamptz, boolean);
DROP INDEX public.hr_cereri_concediu_aprobator_idx;
-- constrangerea jurnalului securizarii, exact ca inainte de F1 (nu exista randuri f1_: refuzul de mai sus le-ar fi oprit)
ALTER TABLE public.hr_cereri_concediu_jurnal DROP CONSTRAINT ck_hccj_actiune;
ALTER TABLE public.hr_cereri_concediu_jurnal ADD CONSTRAINT ck_hccj_actiune CHECK ((actiune = ANY (ARRAY['creeaza'::text, 'semneaza_mp'::text, 'semneaza_hr'::text, 'respinge'::text, 'actualizeaza_perioada'::text, 'seteaza_pdf_path'::text, 'seteaza_scan_path'::text, 'sterge'::text, 'sterge_import_esuat'::text])));
ALTER TABLE public.hr_cereri_concediu
  DROP CONSTRAINT hr_cereri_concediu_portal_cheie_key,
  DROP CONSTRAINT hr_cereri_concediu_portal_ck,
  DROP CONSTRAINT hr_cereri_concediu_motiv_pas_mp_ck,
  DROP CONSTRAINT hr_cereri_concediu_motiv_rutare_ck,
  DROP CONSTRAINT hr_cereri_concediu_versiune_ck,
  DROP CONSTRAINT hr_cereri_concediu_sursa_check;
ALTER TABLE public.hr_cereri_concediu
  ADD CONSTRAINT hr_cereri_concediu_sursa_check
    CHECK ((sursa = ANY (ARRAY['mobil'::text, 'erp'::text, 'reconciliere'::text, 'import_scanat'::text])));
ALTER TABLE public.hr_cereri_concediu
  DROP COLUMN portal_hash,
  DROP COLUMN portal_cheie,
  DROP COLUMN motiv_pas_mp,
  DROP COLUMN motiv_rutare,
  DROP COLUMN versiune;

DO $post$ BEGIN
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY a.attnum) FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:bigint:true,employee_id:integer:true,an:integer:true,data_start:date:true,data_sfarsit:date:true,nr_zile_lucratoare:integer:true,'
       || 'aprobator_id:uuid:false,status:text:true,semnatura_angajat_path:text:false,semnat_mp_de:uuid:false,semnat_mp_la:timestamp with time zone:false,'
       || 'semnat_hr_de:uuid:false,semnat_hr_la:timestamp with time zone:false,motiv_respingere:text:false,pdf_path:text:false,sursa:text:true,'
       || 'observatii:text:false,created_at:timestamp with time zone:true,updated_at:timestamp with time zone:true,scan_path:text:false'
     OR (SELECT string_agg(k.conname || '=' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint k
       WHERE k.conrelid = 'public.hr_cereri_concediu'::regclass AND k.contype IN ('c', 'u', 'x'))
     IS DISTINCT FROM 'hr_cereri_concediu_check=CHECK ((data_sfarsit >= data_start))'
       || ' | hr_cereri_concediu_status_check=CHECK ((status = ANY (ARRAY[''depusa''::text, ''aprobata_mp''::text, ''aprobata''::text, ''respinsa''::text, ''anulata''::text])))'
       || ' | hr_cereri_concediu_sursa_check=CHECK ((sursa = ANY (ARRAY[''mobil''::text, ''erp''::text, ''reconciliere''::text, ''import_scanat''::text])))'
     OR (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname) FROM pg_trigger t
       WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'trg_hr_cereri_touch:19:fn_hr_cereri_touch'
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
          'fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune', 'fn_portal_concediu_anuleaza',
          'fn_portal_observatie_depune', 'fn_portal_observatie_lista', 'fn_concediu_mp_lista', 'fn_concediu_mp_este_aprobator',
          'fn_concediu_mp_decide', 'fn_concediu_hr_decide', 'fn_concediu_hr_reasigneaza', 'fn_portal_obs_hr_preia', 'fn_portal_obs_hr_raspunde',
          'fn_portal_ruta', 'fn_portal_ore_pontaj', 'fn_portal_angajat_curent', 'fn_concediu_aprobator_valid', 'fn_hr_cereri_stare',
          'fn_portal_concediu_destinatar', 'fn_portal_concediu_sold_calc', 'fn_portal_observatii_garda', 'fn_portal_obs_jurnal_imuabil',
          'fn_portal_porti_lipsa_f1', 'fn_concediu_hr_perioada', 'fn_concediu_suprapunere'))
     OR to_regclass('public.portal_observatii') IS NOT NULL OR to_regclass('public.portal_observatii_jurnal') IS NOT NULL
     OR to_regclass('public.portal_destinatari') IS NOT NULL
     OR to_regclass('public.hr_cereri_concediu_aprobator_idx') IS NOT NULL THEN
    RAISE EXCEPTION '20270305a revenire: postconditia structurii nu e indeplinita';
  END IF;
END $post$;
