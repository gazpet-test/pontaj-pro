-- Version 20270308120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează coordonatorul / pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270224a).
-- 20270308a_hr_semnaturi_invitatii_sms — HR: invitații de semnătură electronică în masă, prin SMS (cererea owner-ului 21.12.2026).
--   Fiecare angajat primește pe telefon un link PERSONAL (valabil 7 zile) spre pagina de semnat din ERP; semnătura intră „în așteptare” (20270224a)
--   și o aprobă / respinge HR-ul din fila 🖋️ Semnături. Planul și fișa a–e: docs/executie/INSTRUIRI_SEMNATURI.md (secțiunea „Invitații prin SMS”).
-- Tokenul în clar NU se scrie nicăieri în BD și nu trece prin browserul HR-ului: lotul SMS are textul-șablon cu marcajul „<link>” (același text pentru
--   toți), iar funcția edge sms-trimite, în momentul trimiterii fiecărui mesaj (deja rezervat de fn_sms_rezerva), cere tokenul de la
--   fn_hr_semnatura_sms_emite (doar service_role) și îl pune numai în SMS. În BD rămâne sha256 + legătura invitație ↔ mesaj (o singură invitație pe mesaj).
-- Ce face (o tranzacție):
--   1. public.instruiri_semnatura_invitatii: canalul 'sms' (CHECK-ul refăcut cu ACELAȘI nume) + coloana sms_mesaj_id (uuid, UNIQUE; 'sms' <=> legat de un mesaj).
--        FĂRĂ FK spre sms_mesaje: un FK ar adăuga triggere interne pe sms_mesaje (tabel cu amprentă L15 a triggerelor, 20261220a). Integritatea o dă singura
--        cale de scriere: fn_hr_semnatura_sms_emite (clienții n-au drept pe coloană; INSERT-ul direct al clienților cu 'sms' pică pe CHECK).
--   2. public.hr_semnatura_sms_intentii (r2, L04): cheia UUID a fiecărei intenții de trimitere (generată de ecran, refolosită la reîncercare) → lotul creat;
--        o reîncercare cu aceeași cheie și aceeași listă întoarce lotul existent (nu creează altul), altă listă = refuz. RLS fără politici, fără drepturi
--        pentru clienți; scris doar de fn_hr_semnatura_sms_lot_creeaza. Fără FK spre sms_loturi (același motiv ca mai sus).
--   3. Funcții (SECURITY DEFINER, proprietar postgres, search_path fix):
--        INTERNE (fără EXECUTE pentru clienți): fn_hr_semnatura_sms_sablon() (textul lotului, oglinda lui SABLON_SMS_SEMNATURA din
--          supabase/functions/_shared/semnaturaLink.mjs — testul de paritate le compară), fn_hr_semnatura_drept_cont(uid) (regula de drept, un singur loc),
--          fn_hr_semnatura_stari() (r2, L19: starea fiecărui angajat activ, O SINGURĂ definiție, folosită de listă ȘI de crearea lotului);
--        UTILIZATORI (authenticated): fn_hr_semnaturi_invitatii_lista() (UN obiect JSON {total, randuri}),
--          fn_hr_semnatura_sms_lot_creeaza(ids, preview, cheie) (previzualizează / creează lotul SMS intern cu textul-șablon, prin fn_sms_lot_intern_creeaza:
--          nivelul SMS, opt-out-ul, un SMS pe telefon, plafoanele și aprobarea lotului rămân ale modulului SMS, neschimbate);
--        EDGE sms-trimite (doar service_role): fn_hr_semnatura_sms_emite(mesaj) — invitația 'sms' (7 zile) a mesajului rezervat ACUM, token întors o dată.
-- Dreptul HR (fn_hr_semnatura_drept_cont): owner, SAU date personale (profiles.can_access_personal_data, ca fila Semnături) ȘI modulul 'hr' editor / admin.
--   Crearea lotului (și previzualizarea) cer ÎN PLUS nivelul SMS (owner / utilizator / test), verificat de fn_sms_lot_intern_creeaza: HR-ul fără acces SMS vede
--   lista și aprobă semnăturile, dar nu trimite (r2, Jakarinos P2-4). Aprobarea semnăturilor: RPC-urile din 20270224a (neschimbate).
-- Stările (r2, Jakarinos P2-1, L05 / L18): „sms_in_lucru” (mesaj rezervat în ultimele 15 minute, rezultat încă nescris) și „sms_necunoscut” (link emis, rezultatul
--   furnizorului necunoscut) NU sunt „eșuat” și nici „trimis”: nu se retrimit până nu se lămuresc; „invitat” doar cu dovadă (furnizorul a confirmat trimiterea, sau
--   link de telefon / tabletă). „sms_esuat” = dovedit: mesajul n-a primit niciodată token (după fereastra de 15 minute emiterea nu mai e posibilă) sau a eșuat.
-- Ce NU face: nu schimbă nicio funcție, trigger, politică sau tabel SMS (sms_*), nu atinge funcțiile din 20270223a / 20270224a, nu scrie date,
--   nu acordă drepturi de modul, nu trimite nimic.
-- Ordinea de livrare: ÎNTÂI edge-ul sms-trimite nou (altfel un lot cu șablonul ar pleca cu „<link>” în clar), apoi migrarea, apoi ecranul.
-- Revenire: supabase/revenire/20270308a_hr_semnaturi_invitatii_sms_ROLLBACK.sql (refuză dacă există invitații 'sms', intenții sau loturi cu șablonul încă
--   procesabile — ciornă / aprobat / în trimitere).
-- Probe: supabase/tests/20270308a_hr_semnaturi_invitatii_sms_dryrun.sql (clonă) + scripts/pglite/test_hr_semnaturi_invitatii_local.mjs (local, PGlite).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_hr_semnaturi_invitatii_sms:' || txid_current() THEN
    RAISE EXCEPTION '20270308a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270308a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270308a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270308a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-ul, ÎNAINTEA verificărilor de stare (L14): doar tabelul modificat (nu se adaugă FK, deci nimic pe employees / sms_mesaje)
LOCK TABLE public.instruiri_semnatura_invitatii IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_semnatura_invitatii') IS NULL OR to_regclass('public.instruiri_semnatura_asteptare') IS NULL
     OR to_regclass('public.hr_semnaturi_electronice') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.user_module_access') IS NULL OR to_regclass('public.sms_loturi') IS NULL OR to_regclass('public.sms_mesaje') IS NULL
     OR to_regclass('public.sms_optout') IS NULL OR to_regprocedure('public.fn_sms_tel_normalizat(text)') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('public.fn_instruiri_semnatura_confirma(bigint)') IS NULL OR to_regprocedure('public.fn_instruiri_semnatura_depune(text,text,integer,integer,integer)') IS NULL THEN
    RAISE EXCEPTION '20270308a: lipsesc obiectele din 20270223a / 20270224a / SMS / HR';
  END IF;
  -- crearea lotului intern: O SINGURĂ variantă (4 parametri din 20261130b sau 5 din 20261220a), cu parametrii numiți folosiți aici
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sms_lot_intern_creeaza') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sms_lot_intern_creeaza'
                      AND p.proargnames[1:4] = ARRAY['p_text', 'p_departamente', 'p_angajati', 'p_doar_preview']
                      AND p.prorettype = 'jsonb'::regtype AND p.prosecdef) THEN
    RAISE EXCEPTION '20270308a: fn_sms_lot_intern_creeaza nu are forma asteptata (o varianta, p_text / p_departamente / p_angajati / p_doar_preview, jsonb, DEFINER)';
  END IF;
  -- coloanele citite / scrise
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sms_mesaje'
        AND column_name IN ('id', 'lot_id', 'telefon', 'destinatar_tip', 'destinatar_id', 'stare', 'furnizor_id', 'trimis_la', 'rezervat_la', 'creat_la')) <> 10
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sms_loturi'
           AND column_name IN ('id', 'categorie', 'text', 'stare', 'creat_de')) <> 5
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles'
           AND column_name IN ('id', 'is_owner', 'can_access_personal_data')) <> 3
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_module_access'
           AND column_name IN ('profile_id', 'module', 'access_level')) <> 3
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees'
           AND column_name IN ('id', 'name', 'department', 'active', 'telefon')) <> 5
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hr_semnaturi_electronice'
           AND column_name IN ('id', 'employee_id', 'fisier_path', 'activ', 'deleted_at')) <> 5 THEN
    RAISE EXCEPTION '20270308a: coloanele citite lipsesc (sms_mesaje / sms_loturi / profiles / user_module_access / employees / hr_semnaturi_electronice)';
  END IF;
  -- reaplicare = refuz
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_semnatura_invitatii'::regclass AND attname = 'sms_mesaj_id' AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_hr_semnatur')
     OR to_regclass('public.hr_semnatura_sms_intentii') IS NOT NULL THEN
    RAISE EXCEPTION '20270308a: obiectele exista deja (aplicata?)';
  END IF;
  -- CHECK-ul refăcut: exact cel din 20270223a (unul singur pe canal)
  IF (SELECT string_agg(c.conname || ' ' || pg_get_constraintdef(c.oid), '; ') FROM pg_constraint c
       WHERE c.conrelid = 'public.instruiri_semnatura_invitatii'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%canal%')
     IS DISTINCT FROM 'instruiri_sem_inv_canal_ck CHECK ((canal = ANY (ARRAY[''telefon''::text, ''tableta''::text])))' THEN
    RAISE EXCEPTION '20270308a: CHECK-ul pe canal nu e cel din 20270223a';
  END IF;
END $stare$;

-- 1. canalul 'sms' + legătura cu mesajul SMS (o singură invitație pe mesaj)
ALTER TABLE public.instruiri_semnatura_invitatii DROP CONSTRAINT instruiri_sem_inv_canal_ck;
ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_canal_ck CHECK (canal IN ('telefon', 'tableta', 'sms'));
ALTER TABLE public.instruiri_semnatura_invitatii ADD COLUMN sms_mesaj_id uuid;
ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_sms_uk UNIQUE (sms_mesaj_id);
ALTER TABLE public.instruiri_semnatura_invitatii ADD CONSTRAINT instruiri_sem_inv_sms_ck CHECK ((canal = 'sms') = (sms_mesaj_id IS NOT NULL));
COMMENT ON COLUMN public.instruiri_semnatura_invitatii.sms_mesaj_id IS 'Invitatia trimisa prin SMS: mesajul (sms_mesaje.id) care a dus linkul. Scrisa DOAR de fn_hr_semnatura_sms_emite (fara FK: vezi 20270308a). canal = sms <=> NOT NULL.';

-- 2. funcții
-- textul lotului (șablonul); oglinda lui SABLON_SMS_SEMNATURA din _shared/semnaturaLink.mjs (paritate verificată de test)
CREATE FUNCTION public.fn_hr_semnatura_sms_sablon() RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile'::text
$fn$;
COMMENT ON FUNCTION public.fn_hr_semnatura_sms_sablon() IS 'HR semnaturi (intern): textul lotului SMS de invitatie; <link> e inlocuit la trimitere, in edge-ul sms-trimite, cu linkul personal al fiecarui om. 20270308a';

-- regula de drept a invitațiilor HR (un singur loc; L19): owner, sau date personale + modulul hr editor / admin
CREATE FUNCTION public.fn_hr_semnatura_drept_cont(p_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = p_uid
       AND (p.is_owner IS TRUE
            OR (p.can_access_personal_data IS TRUE
                AND EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = p_uid AND a.module = 'hr' AND a.access_level IN ('editor', 'admin')))))
$fn$;
COMMENT ON FUNCTION public.fn_hr_semnatura_drept_cont(uuid) IS 'HR semnaturi (intern): contul poate trimite invitatii si vedea starea lor: owner, sau profiles.can_access_personal_data + user_module_access hr editor/admin. 20270308a';

-- 3. intențiile de creare a lotului (r2, L04): cheia UUID a intenției (generată de ecran, refolosită la reîncercare) → lotul creat.
--   Fără FK spre sms_loturi (un FK ar adăuga triggere interne pe un tabel cu amprentă L15). Scrisă DOAR de fn_hr_semnatura_sms_lot_creeaza.
CREATE TABLE public.hr_semnatura_sms_intentii (
  cheie uuid PRIMARY KEY,
  creat_de uuid NOT NULL,
  ids_hash text NOT NULL,
  lot_id uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_semnatura_sms_intentii_hash_ck CHECK (ids_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT hr_semnatura_sms_intentii_lot_uk UNIQUE (lot_id)
);
ALTER TABLE public.hr_semnatura_sms_intentii ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_semnatura_sms_intentii FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE public.hr_semnatura_sms_intentii IS 'HR semnaturi: intentia de trimitere (cheie UUID din ecran, refolosita la reincercare) -> lotul SMS creat; aceeasi cheie + aceeasi lista = acelasi lot. Fara drepturi pentru clienti. 20270308a';

-- starea fiecărui angajat activ: O SINGURĂ definiție (L19), folosită de listă și de crearea lotului. Internă (fără EXECUTE pentru clienți).
-- sm = ultimul mesaj al omului dintr-un lot cu șablonul; smi = invitația emisă PENTRU acel mesaj (dacă există). Ordinea:
--   asteptare > sms_in_coada > sms_in_lucru > sms_necunoscut > aprobat / are_semnatura > invitat > sms_esuat > respins > expirat > fara.
--   stările blocante (sms_in_coada / sms_in_lucru / sms_necunoscut) se calculează peste ORICE mesaj cu șablonul al omului, nu doar peste sm (r3):
--   sms_in_coada: un mesaj în coada unui lot neanulat; sms_in_lucru: un mesaj rezervat în ultimele 15 minute (fereastra în care fn_hr_semnatura_sms_emite
--   mai poate emite), rezultatul încă nescris; sms_necunoscut: un mesaj „necunoscut” cu link emis, nefolosit și valabil (poate a plecat, poate nu: nu se
--   retrimite până la lămurire / expirare);
--   invitat: un link nefolosit și valabil, CU DOVADĂ (telefon / tabletă, sau sms cu mesajul confirmat de furnizor: trimis / livrat);
--   sms_esuat (dovedit): ultima încercare SMS (mai nouă decât ultima invitație, sau chiar invitația ei) fără token emis — după fereastră nu se mai poate emite,
--     deci niciun link n-a plecat — sau cu mesajul eșuat / anulat.
CREATE FUNCTION public.fn_hr_semnatura_stari()
RETURNS TABLE (id integer, nume text, departament text, tel text, optout boolean, stare text, activa_din_link boolean, invitatii_active integer,
               ast_id bigint, ast_cale text, ast_la timestamptz, inv_canal text, inv_creat timestamptz, inv_expira timestamptz, inv_folosit timestamptz,
               inv_sms_stare text, sm_stare text, sm_lot_stare text, sm_la timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  WITH r AS (
    SELECT e.id, e.name, e.department, t.tel,
           (t.tel IS NOT NULL AND EXISTS (SELECT 1 FROM public.sms_optout o WHERE o.telefon = t.tel AND o.activ)) AS optout,
           act.fisier_path AS activa_cale,
           (act.fisier_path IS NOT NULL AND EXISTS (SELECT 1 FROM public.instruiri_semnatura_asteptare a2
                                                     WHERE a2.employee_id = e.id AND a2.stare = 'confirmata' AND a2.fisier_path = act.fisier_path)) AS activa_din_link,
           ast.id AS ast_id, ast.fisier_path AS ast_cale, ast.creat_la AS ast_la,
           inv.id AS inv_id, inv.canal AS inv_canal, inv.creat_la AS inv_creat, inv.expira_la AS inv_expira, inv.folosit_la AS inv_folosit,
           invm.stare AS inv_sms_stare, invast.stare AS inv_ast_stare,
           sm.id AS sm_id, sm.stare AS sm_stare, sm.lot_stare AS sm_lot_stare, sm.creat_la AS sm_la, sm.rezervat_la AS sm_rez,
           smi.id AS smi_id, smi.folosit_la AS smi_folosit, smi.expira_la AS smi_expira,
           (SELECT count(*)::integer FROM public.instruiri_semnatura_invitatii i3 WHERE i3.employee_id = e.id AND i3.folosit_la IS NULL AND i3.expira_la > now()) AS inv_active,
           EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii i4 LEFT JOIN public.sms_mesaje m4 ON m4.id = i4.sms_mesaj_id
                    WHERE i4.employee_id = e.id AND i4.folosit_la IS NULL AND i4.expira_la > now()
                      AND (i4.canal <> 'sms' OR m4.stare IN ('trimis', 'livrat'))) AS inv_dovedita,
           -- r3 (Jakarinos r2 P2): stările BLOCANTE se calculează peste TOATE mesajele cu șablonul ale omului (nu doar ultimul): un lot mai nou,
           -- anulat / eșuat, nu ascunde un SMS mai vechi încă în coadă / în lucru / neconfirmat
           EXISTS (SELECT 1 FROM public.sms_mesaje m5 JOIN public.sms_loturi l5 ON l5.id = m5.lot_id
                    WHERE m5.destinatar_tip = 'angajat' AND m5.destinatar_id = e.id::text AND l5.text = public.fn_hr_semnatura_sms_sablon()
                      AND m5.stare = 'in_coada' AND l5.stare IN ('draft', 'aprobat', 'in_trimitere')) AS bl_coada,
           EXISTS (SELECT 1 FROM public.sms_mesaje m6 JOIN public.sms_loturi l6 ON l6.id = m6.lot_id
                     LEFT JOIN public.instruiri_semnatura_invitatii i6 ON i6.sms_mesaj_id = m6.id
                    WHERE m6.destinatar_tip = 'angajat' AND m6.destinatar_id = e.id::text AND l6.text = public.fn_hr_semnatura_sms_sablon()
                      AND m6.stare = 'necunoscut' AND m6.rezervat_la >= now() - interval '15 minutes'
                      AND (i6.id IS NULL OR (i6.folosit_la IS NULL AND i6.expira_la > now()))) AS bl_lucru,
           EXISTS (SELECT 1 FROM public.sms_mesaje m7 JOIN public.sms_loturi l7 ON l7.id = m7.lot_id
                     JOIN public.instruiri_semnatura_invitatii i7 ON i7.sms_mesaj_id = m7.id
                    WHERE m7.destinatar_tip = 'angajat' AND m7.destinatar_id = e.id::text AND l7.text = public.fn_hr_semnatura_sms_sablon()
                      AND m7.stare = 'necunoscut' AND i7.folosit_la IS NULL AND i7.expira_la > now()) AS bl_necunoscut
      FROM public.employees e
      CROSS JOIN LATERAL (SELECT public.fn_sms_tel_normalizat(e.telefon) AS tel) t
      LEFT JOIN LATERAL (SELECT h.fisier_path FROM public.hr_semnaturi_electronice h
                          WHERE h.employee_id = e.id AND h.activ AND h.deleted_at IS NULL ORDER BY h.id DESC LIMIT 1) act ON true
      LEFT JOIN LATERAL (SELECT a.id, a.fisier_path, a.creat_la FROM public.instruiri_semnatura_asteptare a
                          WHERE a.employee_id = e.id AND a.stare = 'asteptare') ast ON true
      LEFT JOIN LATERAL (SELECT i.id, i.canal, i.creat_la, i.expira_la, i.folosit_la, i.sms_mesaj_id FROM public.instruiri_semnatura_invitatii i
                          WHERE i.employee_id = e.id ORDER BY i.creat_la DESC, i.id DESC LIMIT 1) inv ON true
      LEFT JOIN LATERAL (SELECT m.stare FROM public.sms_mesaje m WHERE m.id = inv.sms_mesaj_id) invm ON true
      LEFT JOIN LATERAL (SELECT a.stare FROM public.instruiri_semnatura_asteptare a WHERE a.invitatie_id = inv.id) invast ON true
      LEFT JOIN LATERAL (SELECT m.id, m.stare, l.stare AS lot_stare, m.creat_la, m.rezervat_la FROM public.sms_mesaje m JOIN public.sms_loturi l ON l.id = m.lot_id
                          WHERE m.destinatar_tip = 'angajat' AND m.destinatar_id = e.id::text AND l.text = public.fn_hr_semnatura_sms_sablon()
                          ORDER BY m.creat_la DESC, m.id DESC LIMIT 1) sm ON true
      LEFT JOIN LATERAL (SELECT i.id, i.folosit_la, i.expira_la FROM public.instruiri_semnatura_invitatii i WHERE i.sms_mesaj_id = sm.id) smi ON true
     WHERE e.active IS TRUE
  )
  SELECT r.id, r.name, r.department, r.tel, r.optout,
         CASE
           WHEN r.ast_id IS NOT NULL THEN 'asteptare'
           -- SMS-ul în curs are prioritate și față de o semnătură activă (retrimitere către cineva care are deja semnătură): altfel un al doilea lot ar trece
           WHEN r.bl_coada THEN 'sms_in_coada'
           WHEN r.bl_lucru THEN 'sms_in_lucru'
           WHEN r.bl_necunoscut THEN 'sms_necunoscut'
           WHEN r.activa_cale IS NOT NULL AND r.activa_din_link THEN 'aprobat'
           WHEN r.activa_cale IS NOT NULL THEN 'are_semnatura'
           WHEN r.inv_dovedita THEN 'invitat'
           WHEN r.sm_id IS NOT NULL AND (r.smi_id IS NULL OR (r.smi_folosit IS NULL AND r.sm_stare IN ('esuat', 'anulat')))
                AND (r.inv_id IS NULL OR r.sm_la > r.inv_creat OR r.smi_id = r.inv_id) THEN 'sms_esuat'
           WHEN r.inv_id IS NOT NULL AND r.inv_folosit IS NOT NULL AND r.inv_ast_stare = 'respinsa' THEN 'respins'
           WHEN r.inv_id IS NOT NULL AND r.inv_folosit IS NULL AND r.inv_expira <= now() THEN 'expirat'
           ELSE 'fara' END,
         r.activa_din_link, r.inv_active, r.ast_id, r.ast_cale, r.ast_la, r.inv_canal, r.inv_creat, r.inv_expira, r.inv_folosit,
         r.inv_sms_stare, r.sm_stare, r.sm_lot_stare, r.sm_la
    FROM r
$fn$;
COMMENT ON FUNCTION public.fn_hr_semnatura_stari() IS 'HR semnaturi (intern): starea fiecarui angajat activ (asteptare / aprobat / are_semnatura / sms_in_coada / sms_in_lucru / sms_necunoscut / invitat / sms_esuat / respins / expirat / fara), o singura definitie pentru lista si pentru crearea lotului. 20270308a';

-- lista pentru ecran: UN obiect JSON {total, randuri} (plafonul de rânduri PostgREST nu-l taie; L23); starea din fn_hr_semnatura_stari (L19)
CREATE FUNCTION public.fn_hr_semnaturi_invitatii_lista() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_randuri jsonb;
BEGIN
  IF NOT public.fn_hr_semnatura_drept_cont(auth.uid()) THEN
    RAISE EXCEPTION 'fara drept: invitatiile de semnatura sunt ale HR (date personale + modulul HR)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'nume', s.nume, 'departament', s.departament,
           'mobil', s.tel IS NOT NULL, 'telefon_mascat', CASE WHEN s.tel IS NULL THEN NULL ELSE '07** *** ' || right(s.tel, 3) END, 'optout', s.optout,
           'stare', s.stare, 'activa_din_link', s.activa_din_link, 'invitatii_active', s.invitatii_active,
           'asteptare', CASE WHEN s.ast_id IS NULL THEN NULL ELSE jsonb_build_object('id', s.ast_id, 'cale', s.ast_cale, 'la', s.ast_la) END,
           'invitatie', CASE WHEN s.inv_creat IS NULL THEN NULL ELSE jsonb_build_object('canal', s.inv_canal, 'creat_la', s.inv_creat, 'expira_la', s.inv_expira,
                                                                                        'folosit_la', s.inv_folosit, 'sms_stare', s.inv_sms_stare) END,
           'sms', CASE WHEN s.sm_stare IS NULL THEN NULL ELSE jsonb_build_object('stare', s.sm_stare, 'lot_stare', s.sm_lot_stare, 'la', s.sm_la) END)
         ORDER BY s.nume, s.id), '[]'::jsonb)
    INTO v_randuri FROM public.fn_hr_semnatura_stari() s;
  RETURN jsonb_build_object('total', jsonb_array_length(v_randuri), 'randuri', v_randuri, 'sablon', public.fn_hr_semnatura_sms_sablon(), 'generat_la', now());
END $fn$;
COMMENT ON FUNCTION public.fn_hr_semnaturi_invitatii_lista() IS 'HR semnaturi: starea fiecarui angajat activ (fn_hr_semnatura_stari), telefon mascat. Doar fn_hr_semnatura_drept_cont. {total, randuri}. 20270308a';

-- lotul SMS de invitații (draft): previzualizare sau creare, cu textul-șablon, PRIN fn_sms_lot_intern_creeaza (nivelul SMS, opt-out, un SMS pe telefon,
-- plafoane, aprobare: ale modulului SMS). Crearea cere cheia intenției (L04): aceeași cheie + aceeași listă (+ același cont) = lotul deja creat, întors
-- din nou (reîncercare după un răspuns pierdut); altă listă / alt cont pe aceeași cheie = refuz. Refuză (nimic creat) un ales inactiv sau unul cu o semnătură
-- de verificat / un SMS în coadă, în lucru sau neconfirmat (aceeași stare ca lista, fn_hr_semnatura_stari).
-- Ordinea lock-urilor (L01 / L06): lock consultativ „hr_semnatura_sms_lot” (doar la creare: serializează căutarea cheii, verificarea stărilor și inserarea)
--   -> ordinea modulului SMS (contul de test -> lot -> mesaje) -> rândul intenției.
CREATE FUNCTION public.fn_hr_semnatura_sms_lot_creeaza(p_employee_ids integer[], p_doar_preview boolean DEFAULT true, p_cheie uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_sablon text := public.fn_hr_semnatura_sms_sablon(); v_ids integer[]; v_n integer; v_activi integer; v_ocupati integer; v_r jsonb; v_hash text;
        v_preview boolean := coalesce(p_doar_preview, true); v_int public.hr_semnatura_sms_intentii%ROWTYPE; l public.sms_loturi%ROWTYPE;
BEGIN
  IF NOT public.fn_hr_semnatura_drept_cont(auth.uid()) THEN
    RAISE EXCEPTION 'fara drept: invitatiile de semnatura sunt ale HR (date personale + modulul HR)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_employee_ids IS NULL OR array_position(p_employee_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'lista angajatilor lipseste sau are goluri' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_ids := ARRAY(SELECT DISTINCT x FROM unnest(p_employee_ids) x ORDER BY x);
  v_n := cardinality(v_ids);
  IF v_n = 0 OR v_n > 300 OR v_n <> cardinality(p_employee_ids) THEN
    RAISE EXCEPTION 'alege intre 1 si 300 de angajati, fiecare o singura data' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT v_preview THEN
    IF p_cheie IS NULL THEN
      RAISE EXCEPTION 'cheia intentiei lipseste; reincarca pagina' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('hr_semnatura_sms_lot', 0));
    v_hash := encode(sha256(convert_to(array_to_string(v_ids, ','), 'UTF8')), 'hex');
    SELECT * INTO v_int FROM public.hr_semnatura_sms_intentii x WHERE x.cheie = p_cheie;
    IF FOUND THEN
      IF v_int.creat_de IS DISTINCT FROM auth.uid() OR v_int.ids_hash IS DISTINCT FROM v_hash THEN
        RAISE EXCEPTION 'cheia intentiei a fost folosita pentru alta cerere' USING ERRCODE = 'unique_violation';
      END IF;
      SELECT * INTO l FROM public.sms_loturi x WHERE x.id = v_int.lot_id;
      RETURN jsonb_build_object('lot_id', v_int.lot_id, 'reluat', true, 'preview', false, 'stare_lot', l.stare, 'nr_destinatari', l.nr_destinatari,
                                'alesi', v_n, 'sablon', v_sablon);
    END IF;
  END IF;
  SELECT count(*) INTO v_activi FROM public.employees e WHERE e.id = ANY (v_ids) AND e.active IS TRUE;
  IF v_activi <> v_n THEN
    RAISE EXCEPTION 'un angajat ales nu mai exista sau nu mai e activ; reincarca lista' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT count(*) INTO v_ocupati FROM public.fn_hr_semnatura_stari() s
   WHERE s.id = ANY (v_ids) AND s.stare IN ('asteptare', 'sms_in_coada', 'sms_in_lucru', 'sms_necunoscut');
  IF v_ocupati > 0 THEN
    RAISE EXCEPTION '% dintre angajatii alesi au deja o semnatura de verificat sau un SMS in coada / in curs / neconfirmat; reincarca lista', v_ocupati
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_r := public.fn_sms_lot_intern_creeaza(p_text => v_sablon, p_departamente => NULL::text[], p_angajati => v_ids, p_doar_preview => v_preview);
  IF NOT v_preview THEN
    INSERT INTO public.hr_semnatura_sms_intentii (cheie, creat_de, ids_hash, lot_id) VALUES (p_cheie, auth.uid(), v_hash, (v_r ->> 'lot_id')::uuid);
  END IF;
  RETURN v_r || jsonb_build_object('alesi', v_n, 'sablon', v_sablon, 'reluat', false);
END $fn$;
COMMENT ON FUNCTION public.fn_hr_semnatura_sms_lot_creeaza(integer[], boolean, uuid) IS 'HR semnaturi: previzualizeaza / creeaza (draft) lotul SMS de invitatii pentru angajatii alesi (1-300, activi, fara SMS in curs), cu textul-sablon, prin fn_sms_lot_intern_creeaza; crearea cere cheia intentiei (aceeasi cheie = acelasi lot). Drept HR + nivel SMS. 20270308a';

-- invitația PERSONALĂ a mesajului rezervat ACUM de fn_sms_rezerva (doar edge-ul sms-trimite, service_role). Tokenul se întoarce O SINGURĂ DATĂ
-- (în BD doar sha256), 7 zile, o singură invitație pe mesaj (UNIQUE). Refuz = mesajul nu pleacă (edge-ul îl marchează eșuat).
-- Verifică: lotul e cel cu textul-șablon, intern, în trimitere; mesajul e rezervat acum (necunoscut, fără id de furnizor, rezervat în ultimele 15 minute);
--   destinatarul e un angajat ACTIV al cărui telefon de azi e chiar numărul mesajului; creatorul lotului are încă dreptul HR (L09); cel mult 5 invitații active.
-- Ordinea lock-urilor (L06): DOAR rândul angajatului FOR UPDATE (aceeași primă treaptă ca fn_instruiri_invitatie_creeaza / _depune); mesajul și lotul doar citite.
CREATE FUNCTION public.fn_hr_semnatura_sms_emite(p_mesaj_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE m public.sms_mesaje%ROWTYPE; l public.sms_loturi%ROWTYPE; v_emp integer; v_tel text; v_token text; v_exp timestamptz := now() + interval '7 days';
BEGIN
  IF p_mesaj_id IS NULL THEN
    RAISE EXCEPTION 'mesaj lipsa' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT * INTO m FROM public.sms_mesaje x WHERE x.id = p_mesaj_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mesaj necunoscut' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT * INTO l FROM public.sms_loturi x WHERE x.id = m.lot_id;
  IF l.text IS DISTINCT FROM public.fn_hr_semnatura_sms_sablon() OR l.categorie IS DISTINCT FROM 'intern' OR l.stare NOT IN ('in_trimitere', 'coada_golita') THEN
    RAISE EXCEPTION 'lotul nu e o invitatie de semnatura in trimitere' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF m.destinatar_tip IS DISTINCT FROM 'angajat' OR m.destinatar_id IS NULL OR m.destinatar_id !~ '^[1-9][0-9]{0,8}$' THEN
    RAISE EXCEPTION 'destinatarul nu e un angajat' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF m.stare IS DISTINCT FROM 'necunoscut' OR m.furnizor_id IS NOT NULL OR m.trimis_la IS NOT NULL OR m.rezervat_la IS NULL
     OR m.rezervat_la < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'mesajul nu e rezervat pentru trimitere acum' USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;
  IF NOT public.fn_hr_semnatura_drept_cont(l.creat_de) THEN
    RAISE EXCEPTION 'creatorul lotului nu are dreptul HR pentru invitatii' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_emp := m.destinatar_id::integer;
  SELECT public.fn_sms_tel_normalizat(e.telefon) INTO v_tel FROM public.employees e WHERE e.id = v_emp AND e.active IS TRUE FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'angajat inexistent sau inactiv' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_tel IS DISTINCT FROM m.telefon THEN
    RAISE EXCEPTION 'telefonul angajatului nu mai e cel din lot' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii i WHERE i.sms_mesaj_id = p_mesaj_id) THEN
    RAISE EXCEPTION 'invitatia acestui mesaj a fost deja emisa' USING ERRCODE = 'unique_violation';
  END IF;
  IF (SELECT count(*) FROM public.instruiri_semnatura_invitatii i WHERE i.employee_id = v_emp AND i.folosit_la IS NULL AND i.expira_la > now()) >= 5 THEN
    RAISE EXCEPTION 'prea multe invitatii active pentru acest angajat' USING ERRCODE = 'check_violation';
  END IF;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la, sms_mesaj_id)
  VALUES (v_emp, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'sms', l.creat_de, v_exp, p_mesaj_id);
  RETURN jsonb_build_object('token', v_token, 'expira_la', v_exp, 'employee_id', v_emp);
END $fn$;
COMMENT ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) IS 'HR semnaturi (doar service_role, edge sms-trimite): invitatia sms (7 zile) a mesajului rezervat acum dintr-un lot cu textul-sablon; tokenul intors o singura data, in BD doar sha256. 20270308a';

REVOKE ALL ON FUNCTION public.fn_hr_semnatura_sms_sablon(), public.fn_hr_semnatura_drept_cont(uuid), public.fn_hr_semnatura_stari(), public.fn_hr_semnaturi_invitatii_lista(),
  public.fn_hr_semnatura_sms_lot_creeaza(integer[], boolean, uuid), public.fn_hr_semnatura_sms_emite(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_hr_semnaturi_invitatii_lista(), public.fn_hr_semnatura_sms_lot_creeaza(integer[], boolean, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_hr_semnatura_sms_emite(uuid) TO service_role;

DO $post$
DECLARE
  v_user regprocedure[] := ARRAY['public.fn_hr_semnaturi_invitatii_lista()'::regprocedure, 'public.fn_hr_semnatura_sms_lot_creeaza(integer[],boolean,uuid)'::regprocedure];
  v_srv regprocedure := 'public.fn_hr_semnatura_sms_emite(uuid)'::regprocedure;
  v_int regprocedure[] := ARRAY['public.fn_hr_semnatura_sms_sablon()'::regprocedure, 'public.fn_hr_semnatura_drept_cont(uuid)'::regprocedure,
    'public.fn_hr_semnatura_stari()'::regprocedure];
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY v_user || v_srv || v_int LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270308a: postconditie functie % (DEFINER / owner / cale / anon / PUBLIC)', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_user LOOP
    IF NOT has_function_privilege('authenticated', v_p, 'EXECUTE') OR NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270308a: postconditie drepturi utilizator %', v_p;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', v_srv, 'EXECUTE') OR NOT has_function_privilege('service_role', v_srv, 'EXECUTE') THEN
    RAISE EXCEPTION '20270308a: fn_hr_semnatura_sms_emite doar pentru service_role';
  END IF;
  FOREACH v_p IN ARRAY v_int LOOP
    IF has_function_privilege('authenticated', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270308a: functia interna % nu trebuie sa fie chemabila de clienti', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_hr_semnatur') <> 6 THEN
    RAISE EXCEPTION '20270308a: postconditie: 6 functii fn_hr_semnatur*';
  END IF;
  -- tabelul intențiilor: RLS fără politici, niciun drept pentru clienți / service_role
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.hr_semnatura_sms_intentii'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'hr_semnatura_sms_intentii')
     OR has_table_privilege('anon', 'public.hr_semnatura_sms_intentii', 'SELECT') OR has_table_privilege('anon', 'public.hr_semnatura_sms_intentii', 'INSERT')
     OR has_table_privilege('authenticated', 'public.hr_semnatura_sms_intentii', 'SELECT') OR has_table_privilege('authenticated', 'public.hr_semnatura_sms_intentii', 'INSERT')
     OR has_table_privilege('authenticated', 'public.hr_semnatura_sms_intentii', 'UPDATE') OR has_table_privilege('authenticated', 'public.hr_semnatura_sms_intentii', 'DELETE')
     OR has_table_privilege('service_role', 'public.hr_semnatura_sms_intentii', 'SELECT') OR has_table_privilege('service_role', 'public.hr_semnatura_sms_intentii', 'INSERT')
     OR has_table_privilege('service_role', 'public.hr_semnatura_sms_intentii', 'UPDATE') OR has_table_privilege('service_role', 'public.hr_semnatura_sms_intentii', 'DELETE') THEN
    RAISE EXCEPTION '20270308a: postconditie tabelul intentiilor (RLS, fara politici, fara drepturi)';
  END IF;
  -- ACL-ul EXACT (cine în afară de proprietar are EXECUTE): aceeași formă o verifică revenirea înainte de ștergere
  IF (SELECT array_agg(x.f || '=' || coalesce(x.e, '-') ORDER BY x.f COLLATE "C") FROM (
        SELECT p.oid::regprocedure::text AS f,
               (SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, ',' ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END)
                  FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) AS e
          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_hr_semnatur') x)
     IS DISTINCT FROM ARRAY['fn_hr_semnatura_drept_cont(uuid)=-', 'fn_hr_semnatura_sms_emite(uuid)=service_role',
                            'fn_hr_semnatura_sms_lot_creeaza(integer[],boolean,uuid)=authenticated,service_role', 'fn_hr_semnatura_sms_sablon()=-',
                            'fn_hr_semnatura_stari()=-', 'fn_hr_semnaturi_invitatii_lista()=authenticated,service_role'] THEN
    RAISE EXCEPTION '20270308a: postconditie ACL exact pe functiile noi';
  END IF;
  -- tabelul: exact constrângerile CHECK / UNIQUE așteptate, coloana fără drept pentru clienți, politicile din 20270223a neschimbate
  IF (SELECT string_agg(c.conname || ' ' || pg_get_constraintdef(c.oid), '; ' ORDER BY c.conname) FROM pg_constraint c
       WHERE c.conrelid = 'public.instruiri_semnatura_invitatii'::regclass AND c.contype IN ('c', 'u') AND c.conname ~ '^instruiri_sem_inv_(canal|sms)')
     IS DISTINCT FROM 'instruiri_sem_inv_canal_ck CHECK ((canal = ANY (ARRAY[''telefon''::text, ''tableta''::text, ''sms''::text]))); '
                   || 'instruiri_sem_inv_sms_ck CHECK (((canal = ''sms''::text) = (sms_mesaj_id IS NOT NULL))); instruiri_sem_inv_sms_uk UNIQUE (sms_mesaj_id)' THEN
    RAISE EXCEPTION '20270308a: postconditie constrangeri pe instruiri_semnatura_invitatii';
  END IF;
  IF has_column_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'sms_mesaj_id', 'INSERT')
     OR has_column_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'sms_mesaj_id', 'UPDATE')
     OR has_column_privilege('anon', 'public.instruiri_semnatura_invitatii', 'sms_mesaj_id', 'SELECT')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_invitatii', 'DELETE') THEN
    RAISE EXCEPTION '20270308a: postconditie drepturi pe sms_mesaj_id / tabel';
  END IF;
  IF (SELECT array_agg(p.policyname ORDER BY p.policyname) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'instruiri_semnatura_invitatii')
     IS DISTINCT FROM ARRAY['instruiri_sem_inv_ins', 'instruiri_sem_inv_sel']::name[] THEN
    RAISE EXCEPTION '20270308a: postconditie politici pe invitatii (cele 2 din 20270223a)';
  END IF;
  IF public.fn_hr_semnatura_sms_sablon() IS DISTINCT FROM 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile'
     OR length(public.fn_hr_semnatura_sms_sablon()) - length(replace(public.fn_hr_semnatura_sms_sablon(), '<link>', '')) <> 6 THEN
    RAISE EXCEPTION '20270308a: postconditie sablon (un singur marcaj <link>)';
  END IF;
END $post$;
