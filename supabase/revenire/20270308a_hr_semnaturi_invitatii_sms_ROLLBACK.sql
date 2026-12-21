-- Version 20270308120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala, ca revenirile 20270224a).
-- Revenirea 20270308a: sterge cele 6 functii fn_hr_semnatur*, tabelul hr_semnatura_sms_intentii, constrangerile instruiri_sem_inv_sms_ck / _sms_uk si
--   coloana sms_mesaj_id, si reface CHECK-ul pe canal EXACT ca in 20270223a ('telefon', 'tableta').
-- REFUZ (nimic schimbat) daca exista: invitatii 'sms' (istoricul trimiterilor: dovada ca un link a plecat), intentii de trimitere (istoricul loturilor
--   create din ecran), loturi SMS cu textul-sablon inca PROCESABILE (ciorna / aprobat / in trimitere: dupa revenire cronul le-ar rezerva, iar emiterea
--   tokenului n-ar mai exista — r2, Jakarinos P2-5), sau o functie schimbata dupa aplicare (amprenta corpului + DEFINER / proprietar / cale / ACL).
--   In loc: se lasa migrarea pe loc si se opreste folosirea din ecran (loturile se anuleaza din pagina SMS); invitatiile 'sms' expira singure in 7 zile.
-- Lock-uri (L14, inaintea verificarilor): invitatiile si intentiile ACCESS EXCLUSIVE; sms_loturi SHARE (nicio creare / aprobare / rezervare de lot nu se
--   poate face intre verificare si COMMIT; ocupat = 55P03, nimic schimbat). Loturile / mesajele SMS NU se modifica.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_hr_semnaturi_invitatii_sms_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270308a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270308a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270308a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 2000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

-- Lock-ul, ÎNAINTEA verificării „fără date” (L14): o invitație 'sms' nouă (fn_hr_semnatura_sms_emite) așteaptă sau pică
LOCK TABLE public.instruiri_semnatura_invitatii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.hr_semnatura_sms_intentii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.sms_loturi IN SHARE MODE NOWAIT;

DO $stare$
DECLARE r record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_semnatura_invitatii'::regclass AND attname = 'sms_mesaj_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION '20270308a ROLLBACK: coloana sms_mesaj_id lipseste (migrarea nu e aplicata?); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii i WHERE i.canal = 'sms' OR i.sms_mesaj_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270308a ROLLBACK: exista invitatii trimise prin SMS (istoric); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hr_semnatura_sms_intentii) THEN
    RAISE EXCEPTION '20270308a ROLLBACK: exista intentii de trimitere (loturi create din ecranul HR); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.sms_loturi l WHERE l.text = 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile'
               AND l.stare IN ('draft', 'aprobat', 'in_trimitere')) THEN
    RAISE EXCEPTION '20270308a ROLLBACK: exista loturi SMS cu sablonul inca procesabile (ciorna / aprobat / in trimitere); anuleaza-le din pagina SMS; nimic schimbat';
  END IF;
  -- funcțiile sunt EXACT cele instalate de 20270308a (corp fără CR, DEFINER, proprietar, cale, ACL); altfel nu se șterge ce nu e al nostru
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_hr_semnatura_sms_sablon()', '7ca61d43e1aa376ea7212e77b90b4f4a', NULL::text),
      ('public.fn_hr_semnatura_drept_cont(uuid)', 'f355f65ca01e23d552c7ab6a1a62a639', NULL),
      ('public.fn_hr_semnatura_stari()', 'dfe8e77c807c0499a7979adf8838a523', NULL),
      ('public.fn_hr_semnaturi_invitatii_lista()', '9aad26eb60869d5876a0b79723b3f557', 'authenticated,service_role'),
      ('public.fn_hr_semnatura_sms_lot_creeaza(integer[],boolean,uuid)', 'b2d04a5ccdcebe59ab685532a340f31f', 'authenticated,service_role'),
      ('public.fn_hr_semnatura_sms_emite(uuid)', '50644d755619eafe4251f17ddefb4b29', 'service_role')) AS v(semnatura, md5_corp, executanti) LOOP
    IF to_regprocedure(r.semnatura) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND md5(replace(p.prosrc, chr(13), '')) = r.md5_corp)
       OR (SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, ',' ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
             FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = to_regprocedure(r.semnatura) AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) IS DISTINCT FROM r.executanti THEN
      RAISE EXCEPTION '20270308a ROLLBACK: functia % lipseste sau difera de cea instalata de 20270308a; nimic schimbat', r.semnatura;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_hr_semnatur') <> 6 THEN
    RAISE EXCEPTION '20270308a ROLLBACK: alte functii fn_hr_semnatur* decat cele 6; nimic schimbat';
  END IF;
  IF (SELECT string_agg(c.conname || ' ' || pg_get_constraintdef(c.oid), '; ' ORDER BY c.conname) FROM pg_constraint c
       WHERE c.conrelid = 'public.instruiri_semnatura_invitatii'::regclass AND c.contype IN ('c', 'u') AND c.conname ~ '^instruiri_sem_inv_(canal|sms)')
     IS DISTINCT FROM 'instruiri_sem_inv_canal_ck CHECK ((canal = ANY (ARRAY[''telefon''::text, ''tableta''::text, ''sms''::text]))); '
                   || 'instruiri_sem_inv_sms_ck CHECK (((canal = ''sms''::text) = (sms_mesaj_id IS NOT NULL))); instruiri_sem_inv_sms_uk UNIQUE (sms_mesaj_id)' THEN
    RAISE EXCEPTION '20270308a ROLLBACK: constrangerile pe invitatii difera de cele din 20270308a; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_hr_semnatura_sms_emite(uuid);
DROP FUNCTION public.fn_hr_semnatura_sms_lot_creeaza(integer[], boolean, uuid);
DROP FUNCTION public.fn_hr_semnaturi_invitatii_lista();
DROP FUNCTION public.fn_hr_semnatura_stari();
DROP FUNCTION public.fn_hr_semnatura_drept_cont(uuid);
DROP FUNCTION public.fn_hr_semnatura_sms_sablon();
DROP TABLE public.hr_semnatura_sms_intentii;
ALTER TABLE public.instruiri_semnatura_invitatii DROP CONSTRAINT instruiri_sem_inv_sms_ck;
ALTER TABLE public.instruiri_semnatura_invitatii DROP CONSTRAINT instruiri_sem_inv_sms_uk;
ALTER TABLE public.instruiri_semnatura_invitatii DROP COLUMN sms_mesaj_id;
ALTER TABLE public.instruiri_semnatura_invitatii DROP CONSTRAINT instruiri_sem_inv_canal_ck;
ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_canal_ck CHECK (canal IN ('telefon', 'tableta'));

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_hr_semnatur')
     OR to_regclass('public.hr_semnatura_sms_intentii') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_semnatura_invitatii'::regclass AND attname = 'sms_mesaj_id' AND NOT attisdropped)
     OR (SELECT string_agg(c.conname || ' ' || pg_get_constraintdef(c.oid), '; ') FROM pg_constraint c
          WHERE c.conrelid = 'public.instruiri_semnatura_invitatii'::regclass AND c.contype IN ('c', 'u') AND c.conname ~ '^instruiri_sem_inv_(canal|sms)')
        IS DISTINCT FROM 'instruiri_sem_inv_canal_ck CHECK ((canal = ANY (ARRAY[''telefon''::text, ''tableta''::text])))' THEN
    RAISE EXCEPTION '20270308a ROLLBACK: postconditie esuata (starea din 20270224a)';
  END IF;
END $post$;
