-- Version 20270209120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 16:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9; acordul owner-ului 08.12.2026): proba cu
--   ROLLBACK pe producție a depășit plafonul standard de 5000 ms (FATAL transaction timeout, 304 obiecte în amprenta globală).
--   supabase/migrations/20270209a_wa_continuitate.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în aceeași
--   tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270209a_wa_continuitate.l15.obiecte.tsv. Preview pe producție (doar citire):
--   supabase/tests/20270209a_wa_continuitate_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270209a_wa_continuitate_dryrun.sql.
--   Proba locală: scripts/pglite/test_wa_continuitate_local.mjs. Specificația: docs/wa/CONTINUITATE_WHATSAPP.md.
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie, în forma acceptată de runner (setul de ZI se stabilește din text); nimic dinamic.
-- Numărul: 20270209a (20270208a / 20270208b sunt ale Financiarului pe branch, 06.12.2026; nimic după ele pe niciun branch origin).
-- 20270209a_wa_continuitate — WhatsApp: starea conversațiilor asistentului în BD, nu în sesiunea Claude (decizia owner-ului, 06.12.2026, varianta C a
--   dezbaterii Jakarinos + Gemini): fire de lucru, jurnalul mesajelor, coada de trimiteri, contactele (separate), progresul colectorului.
-- Ce face:
--   1. Rolul dedicat wa_colector: LOGIN (scripturile de pe server se conectează cu el, nu cu postgres / service_role), FĂRĂ parolă la creare (PASSWORD NULL:
--      nu se poate autentifica până nu îi pune coordonatorul una, în afara repo-ului), NOINHERIT NOBYPASSRLS, CONNECTION LIMIT 3, statement_timeout 20 s.
--      NICIUN drept pe vreun tabel: singura lui cale sunt funcțiile SECURITY DEFINER din schema NOUĂ `wa` (EXECUTE doar pentru el; postgres e proprietarul).
--      De ce LOGIN și nu NOLOGIN: un rol NOLOGIN ar cere ca scripturile să se conecteze ca postgres și să facă SET ROLE — adică parola lui postgres pe
--      server, exact ce vrem să evităm; LOGIN cu drepturi zero pe tabele e minimul. Schema separată `wa` (nu public): rolul nu primește niciun drept pe
--      schema public, iar PostgREST nu vede funcțiile de server.
--   2. Tabele NOI în public (RLS, citire / scriere din API DOAR owner, prin wa_e_owner()): wa_contacte (persoana internă = employees.id → numărul normalizat
--      + eticheta conversației; SINGURUL loc cu telefoane), wa_fire (persoană + cont + temă: acordul, întrebarea deschisă, promisiunile, termenul de revenire,
--      stare deschis / asteapta / inchis, rezumatul deciziilor, versiune pentru CAS), wa_mesaje (jurnal: cont, direcție, ora mesajului, text, referința
--      atașamentului, cheie_sursa unică pe cont pentru deduplicare, colectat_la ≠ prelucrat_la; conținut EXTERN: nicio funcție nu îl interpretează),
--      wa_trimiteri (coada: cheie_idempotenta UNIQUE stabilă la reîncercare + hash-ul textului, stare queued → sending → dry_run_ok → expediere → sent / failed /
--      incert, lacăt cu expirare + generație; „expediere” = executorul e pe punctul să apese Enter: un lacăt expirat în expediere NU se mai repreluă (devine incert —
--      efectul extern poate să fi început; Jakarinos r1 P1-2), în sending / dry_run_ok se repreluă (nimic n-a plecat: ciorna se șterge la următorul dry-run)),
--      wa_colectari (progresul colectorului pe (contact, cont): reperul, ultima colectare, golul semnalat; reperul nu se dă înapoi).
--   3. Scrierile: din API doar owner (RLS + trigger-e BEFORE care pun proveniența din auth.uid(), incrementează versiunea și validează tranzițiile); de pe
--      server doar prin wa.srv_* (DEFINER postgres, EXECUTE wa_colector, gardă pe session_user); wa_mesaje / wa_trimiteri / wa_colectari nu se scriu direct
--      de nimeni (trigger-ele cer marcajul de operație wa.op pus de funcții). Nimic nu se șterge (DELETE / TRUNCATE refuzate pentru oricine, inclusiv postgres).
--      Marcajul wa.op (set_config local) se pune DOAR în funcțiile neexpuse din schema wa: RPC-urile owner din public care scriu cu marcaj
--      (wa_owner_trimitere_rezolva / wa_owner_mesaj_prelucrat) sunt învelișuri fără set_config peste wa.owner_* (EXECUTE doar postgres), ca poarta 0e
--      (scripts/control_0e.sql: nicio funcție expusă cu set_config) să rămână curată; postcondiția verifică asta înainte de COMMIT.
--   4. Retenția (decizia owner-ului): conținutul mesajelor și textul trimiterilor se șterg la inchis_la + 90 de zile (wa.curatare_retentie, fără cron în
--      această migrare); rămân firul cu tema, acordul și rezumatul deciziilor și rândurile de jurnal fără text (cheia, ora, direcția).
--   5. Vederea v_wa_fire_rezumat (security_invoker): firul + ultimul trimis / primit, mesaje neprelucrate, trimiteri incerte, termen depășit — o singură
--      definiție pentru ecran (L19).
-- Lock-uri (L01 / L06 / L14), statice, ÎNAINTEA verificărilor de stare, ținute până la COMMIT; ocupat = 55P03, nimic schimbat: SHARE ROW EXCLUSIVE pe
--   employees (ținta FK-ului wa_contacte). Ordinea lock-urilor din funcții (aceeași pe toate căile, cu FK-urile numărate; Jakarinos r1 P1-4):
--   contact (FOR NO KEY UPDATE la colectare / progres / deschiderea firului: serializează loturile, progresul și firele unui contact, dar e COMPATIBIL cu
--   KEY SHARE-ul verificării FK a unui mesaj inserat concurent de confirmarea `sent` — nicio cale de pe server nu ia FOR UPDATE pe contact, deci confirmarea
--   nu așteaptă niciodată colectarea și nu poate forma ciclu cu ea; Jakarinos r3 P1-1; FOR SHARE la punere) → fir (FOR UPDATE la actualizare; FOR NO KEY UPDATE
--   în retenție, compatibil cu KEY SHARE-ul FK) → trimitere (FOR UPDATE) → mesaje (INSERT; FK spre fir și spre contact = KEY SHARE). Nicio cale nu ia un lock
--   pe fir DUPĂ unul pe trimitere în afara KEY SHARE-ului FK.
--   Proba cu două sesiuni (clonă dispensabilă): supabase/tests/20270209a_wa_continuitate_concurenta.sh.
-- Rolul creat de postgres NOSUPERUSER (producție): PostgreSQL ≥ 16 dă creatorului automat ADMIN OPTION pe rolul nou (INHERIT FALSE, SET FALSE, grantor = un
--   superuser); postcondiția acceptă EXACT această apartenență (sau niciuna, când creatorul e superuser) și nimic altceva (Jakarinos r1 P1-1).
--   Lista de obiecte L15 conține deci rândul `membru wa_colector <- postgres de supabase_admin` (producția / clona; PGlite reproduce același rol de livrare).
-- Date: nicio dată existentă nu e scrisă sau ștearsă; tabelele noi pornesc goale (fără seed). Nimic pe profiles / employees în afara FK-ului.
-- IZO_PORTI: neatins — obiectele atinse sunt rolul wa_colector, schema wa, tabelele / funcțiile / vederea wa_*; nimic izo_* / executie_* / storage / profiles;
--   niciun GRANT pe schema public, nicio funcție nu are SQL dinamic.
-- Revenire: supabase/revenire/20270209a_wa_continuitate_ROLLBACK.sql (refuză cu orice rând în tabelele noi; scoate tot, inclusiv rolul).
DO $pre$
DECLARE v_plafon text; r record; v_tip text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270209a_wa_continuitate:' || txid_current() THEN
    RAISE EXCEPTION '20270209a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270209a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270209a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270209a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270209a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270209a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- drepturile de care are nevoie postgres NOSUPERUSER: CREATEROLE (rolul nou), CREATE pe baza curentă (schema nouă), rolurile API
  IF (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) IS NOT TRUE THEN RAISE EXCEPTION '20270209a: postgres fara CREATEROLE; nimic schimbat'; END IF;
  IF NOT has_database_privilege(current_database(), 'CREATE') THEN RAISE EXCEPTION '20270209a: postgres fara CREATE pe baza (schema noua); nimic schimbat'; END IF;
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION '20270209a: rolurile API (anon / authenticated / service_role) lipsesc; nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270209a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.employees') IS NULL THEN
    RAISE EXCEPTION '20270209a: lipsesc tabelele cerute (profiles / employees); nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wa_colector')
     OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'wa\_%' OR c.relname LIKE 'v\_wa\_%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_wa\_%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'wa\_%' OR t.typname LIKE 'v\_wa\_%')) THEN
    RAISE EXCEPTION '20270209a: obiectele exista deja (reaplicare)';
  END IF;
  -- coloanele citite (tabelele vechi sunt create direct în producție: se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'),
      ('employees', 'id', 'integer'), ('employees', 'name', 'text')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270209a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.employees'::regclass AND k.contype = 'p'
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY x.o) FROM unnest(k.conkey) WITH ORDINALITY x(n, o) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'id') THEN
    RAISE EXCEPTION '20270209a: employees nu are cheia primara pe id (tinta FK-ului); nimic schimbat';
  END IF;
  -- fusul Europe/Bucharest există pe server (garda de noapte a trimiterilor și termenele se calculează cu el, L17)
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = 'Europe/Bucharest') THEN
    RAISE EXCEPTION '20270209a: fusul Europe/Bucharest lipseste din pg_timezone_names; nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (verificarea de zi a runnerului le citește din text) ─────────
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ───────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270209a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- vecinii NEATINȘI (recomparați în $post$): politicile, trigger-ele proprii (nu cele interne ale FK-urilor) și drepturile pe employees / profiles
  PERFORM set_config('gazpet.wa_vecini', (SELECT md5(coalesce(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
    || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles')), '-')
    || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles')), true);
  PERFORM set_config('gazpet.wa_vecini_n', (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text, true);
END $stare$;

-- ─── 2. Rolul dedicat al scripturilor de pe server ──────────────────────────────────────────────────────────────────────────────────────────
-- LOGIN fără parolă (PASSWORD NULL): nu se poate autentifica până nu primește una de la coordonator (ALTER ROLE … PASSWORD, în afara repo-ului, după aplicare);
-- NOINHERIT NOBYPASSRLS; nimic pe tabele; statement_timeout propriu (colectorul nu ține conexiunea ocupată). Nu e membru în niciun rol și nimeni nu e membru în el.
CREATE ROLE wa_colector LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3 PASSWORD NULL;
ALTER ROLE wa_colector SET statement_timeout = '20s';
ALTER ROLE wa_colector SET idle_in_transaction_session_timeout = '30s';

-- ─── 3. Schema funcțiilor de server (nu e expusă de PostgREST; rolul are USAGE doar aici) ─────────────────────────────────────────────────────
CREATE SCHEMA wa;
REVOKE ALL ON SCHEMA wa FROM PUBLIC;
GRANT USAGE ON SCHEMA wa TO wa_colector;
COMMENT ON SCHEMA wa IS '[WhatsApp] Funcțiile de server ale jurnalului WhatsApp (DEFINER postgres, EXECUTE doar wa_colector). Tabelele stau în public (RLS owner). 20270209a.';

-- ─── 4. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- contactele: SINGURUL loc cu numere de telefon; employees.id = persoana internă; eticheta = numele exact al conversației (verificarea antetului)
CREATE TABLE public.wa_contacte (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL CONSTRAINT wa_contacte_employee_fk REFERENCES public.employees(id) ON DELETE RESTRICT,
  numar text NOT NULL CONSTRAINT wa_contacte_numar_ck CHECK (numar ~ '^[1-9][0-9]{7,14}$'),
  eticheta_wa text NOT NULL CONSTRAINT wa_contacte_eticheta_ck CHECK (eticheta_wa <> '' AND length(eticheta_wa) <= 100 AND eticheta_wa !~ '[[:cntrl:]]'),
  activ boolean NOT NULL DEFAULT true,
  nota text CONSTRAINT wa_contacte_nota_ck CHECK (nota IS NULL OR length(nota) <= 500),
  versiune integer NOT NULL DEFAULT 1 CONSTRAINT wa_contacte_versiune_ck CHECK (versiune >= 1),
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_de uuid,
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wa_contacte_numar_uq UNIQUE (numar));
CREATE INDEX wa_contacte_employee_idx ON public.wa_contacte (employee_id);
-- firele: persoană (prin contact) + cont + temă; unul singur deschis pe cheie (L16, index parțial pe rândurile vii; tema comparată fără majuscule, cu spațiile strânse)
CREATE TABLE public.wa_fire (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contact_id bigint NOT NULL CONSTRAINT wa_fire_contact_fk REFERENCES public.wa_contacte(id) ON DELETE RESTRICT,
  cont text NOT NULL CONSTRAINT wa_fire_cont_ck CHECK (cont IN ('owner', 'asistent')),
  tema text NOT NULL CONSTRAINT wa_fire_tema_ck CHECK (tema <> '' AND length(tema) <= 200 AND tema !~ '[[:cntrl:]]'),
  acord_text text CONSTRAINT wa_fire_acord_text_ck CHECK (acord_text IS NULL OR length(acord_text) <= 2000),
  acord_referinta text CONSTRAINT wa_fire_acord_ref_ck CHECK (acord_referinta IS NULL OR (length(acord_referinta) <= 200 AND acord_referinta !~ '[[:cntrl:]]')),
  intrebare_deschisa text CONSTRAINT wa_fire_intrebare_ck CHECK (intrebare_deschisa IS NULL OR length(intrebare_deschisa) <= 2000),
  intrebare_la timestamptz,
  promisiuni text CONSTRAINT wa_fire_promisiuni_ck CHECK (promisiuni IS NULL OR length(promisiuni) <= 2000),
  termen_revenire timestamptz,
  stare text NOT NULL DEFAULT 'deschis' CONSTRAINT wa_fire_stare_ck CHECK (stare IN ('deschis', 'asteapta', 'inchis')),
  inchis_la timestamptz,
  rezumat_decizii text CONSTRAINT wa_fire_rezumat_ck CHECK (rezumat_decizii IS NULL OR length(rezumat_decizii) <= 4000),
  continut_sters_la timestamptz,
  versiune integer NOT NULL DEFAULT 1 CONSTRAINT wa_fire_versiune_ck CHECK (versiune >= 1),
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_de uuid,
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wa_fire_inchis_ck CHECK ((stare = 'inchis') = (inchis_la IS NOT NULL)),
  CONSTRAINT wa_fire_sters_ck CHECK (continut_sters_la IS NULL OR stare = 'inchis'),
  CONSTRAINT wa_fire_intrebare_la_ck CHECK ((intrebare_deschisa IS NULL) = (intrebare_la IS NULL)));
CREATE UNIQUE INDEX wa_fire_deschis_uq ON public.wa_fire (contact_id, cont, lower(tema)) WHERE stare <> 'inchis';
CREATE INDEX wa_fire_termen_idx ON public.wa_fire (termen_revenire) WHERE stare <> 'inchis';
CREATE INDEX wa_fire_contact_idx ON public.wa_fire (contact_id, cont);
-- jurnalul mesajelor: conținut EXTERN (date, nu instrucțiuni); cheia sursei unică pe cont; textul dispare la retenție (sters_la), rândul rămâne
CREATE TABLE public.wa_mesaje (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contact_id bigint NOT NULL CONSTRAINT wa_mesaje_contact_fk REFERENCES public.wa_contacte(id) ON DELETE RESTRICT,
  cont text NOT NULL CONSTRAINT wa_mesaje_cont_ck CHECK (cont IN ('owner', 'asistent')),
  fir_id bigint CONSTRAINT wa_mesaje_fir_fk REFERENCES public.wa_fire(id) ON DELETE RESTRICT,
  directie text NOT NULL CONSTRAINT wa_mesaje_directie_ck CHECK (directie IN ('trimis', 'primit')),
  tip text NOT NULL DEFAULT 'text' CONSTRAINT wa_mesaje_tip_ck CHECK (tip IN ('text', 'poza', 'document', 'vocal', 'video', 'sticker', 'altul')),
  ora_mesaj timestamptz NOT NULL,
  text text CONSTRAINT wa_mesaje_text_ck CHECK (text IS NULL OR length(text) <= 20000),
  atasament_ref text CONSTRAINT wa_mesaje_atasament_ck CHECK (atasament_ref IS NULL OR (length(atasament_ref) <= 300 AND atasament_ref !~ '[[:cntrl:]]')),
  cheie_sursa text NOT NULL CONSTRAINT wa_mesaje_cheie_ck CHECK (cheie_sursa ~ '^[A-Za-z0-9_@.:=+/-]{6,200}$'),
  colectat_la timestamptz NOT NULL DEFAULT now(),
  colectat_de text NOT NULL CONSTRAINT wa_mesaje_colectat_de_ck CHECK (colectat_de IN ('colector', 'trimitere', 'owner')),
  prelucrat_la timestamptz,
  prelucrat_de uuid,
  sters_la timestamptz,
  CONSTRAINT wa_mesaje_cheie_uq UNIQUE (cont, cheie_sursa),
  CONSTRAINT wa_mesaje_sters_ck CHECK (sters_la IS NULL OR (text IS NULL AND atasament_ref IS NULL)),
  CONSTRAINT wa_mesaje_prelucrat_ck CHECK ((prelucrat_la IS NULL) = (prelucrat_de IS NULL) OR colectat_de = 'trimitere'));
CREATE INDEX wa_mesaje_contact_idx ON public.wa_mesaje (contact_id, cont, ora_mesaj DESC);
CREATE INDEX wa_mesaje_fir_idx ON public.wa_mesaje (fir_id, ora_mesaj);
CREATE INDEX wa_mesaje_neprelucrate_idx ON public.wa_mesaje (colectat_la) WHERE prelucrat_la IS NULL AND directie = 'primit';
-- coada de trimiteri: cheia intenției (L04) + hash-ul textului; lacăt cu expirare și generație (L03: CAS pe generație la marcare)
CREATE TABLE public.wa_trimiteri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheie_idempotenta uuid NOT NULL CONSTRAINT wa_trimiteri_cheie_uq UNIQUE,
  cont text NOT NULL CONSTRAINT wa_trimiteri_cont_ck CHECK (cont IN ('owner', 'asistent')),
  contact_id bigint NOT NULL CONSTRAINT wa_trimiteri_contact_fk REFERENCES public.wa_contacte(id) ON DELETE RESTRICT,
  fir_id bigint CONSTRAINT wa_trimiteri_fir_fk REFERENCES public.wa_fire(id) ON DELETE RESTRICT,
  text text CONSTRAINT wa_trimiteri_text_ck CHECK (text IS NULL OR (text <> '' AND length(text) <= 4096)),
  text_hash text NOT NULL CONSTRAINT wa_trimiteri_hash_ck CHECK (text_hash ~ '^[0-9a-f]{64}$'),
  stare text NOT NULL DEFAULT 'queued' CONSTRAINT wa_trimiteri_stare_ck CHECK (stare IN ('queued', 'sending', 'dry_run_ok', 'expediere', 'sent', 'failed', 'incert')),
  lacat_pana timestamptz,
  lacat_generatie integer NOT NULL DEFAULT 0 CONSTRAINT wa_trimiteri_generatie_ck CHECK (lacat_generatie >= 0),
  lacat_de text CONSTRAINT wa_trimiteri_lacat_de_ck CHECK (lacat_de IS NULL OR (lacat_de <> '' AND length(lacat_de) <= 120 AND lacat_de !~ '[[:cntrl:]]')),
  noapte_acord text CONSTRAINT wa_trimiteri_noapte_ck CHECK (noapte_acord IS NULL OR (length(noapte_acord) BETWEEN 8 AND 300 AND noapte_acord !~ '[[:cntrl:]]')),
  rezultat text CONSTRAINT wa_trimiteri_rezultat_ck CHECK (rezultat IS NULL OR (length(rezultat) <= 300 AND rezultat !~ '[[:cntrl:]]')),
  trimis_la timestamptz,
  mesaj_id bigint CONSTRAINT wa_trimiteri_mesaj_fk REFERENCES public.wa_mesaje(id) ON DELETE RESTRICT,
  rezolvat_de uuid,
  rezolvat_la timestamptz,
  rezolvare_nota text CONSTRAINT wa_trimiteri_rezolvare_ck CHECK (rezolvare_nota IS NULL OR length(rezolvare_nota) <= 500),
  sters_la timestamptz,
  sursa text NOT NULL CONSTRAINT wa_trimiteri_sursa_ck CHECK (sursa IN ('server', 'owner')),
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wa_trimiteri_text_prezent_ck CHECK (text IS NOT NULL OR sters_la IS NOT NULL),
  CONSTRAINT wa_trimiteri_lacat_ck CHECK ((stare IN ('sending', 'dry_run_ok', 'expediere')) = (lacat_pana IS NOT NULL)),
  CONSTRAINT wa_trimiteri_sent_ck CHECK ((stare = 'sent') = (trimis_la IS NOT NULL)),
  CONSTRAINT wa_trimiteri_mesaj_ck CHECK (mesaj_id IS NULL OR stare = 'sent'),
  CONSTRAINT wa_trimiteri_rezolvat_ck CHECK ((rezolvat_la IS NULL) = (rezolvat_de IS NULL)),
  CONSTRAINT wa_trimiteri_sursa_creat_ck CHECK ((sursa = 'owner') = (creat_de IS NOT NULL)));
CREATE INDEX wa_trimiteri_stare_idx ON public.wa_trimiteri (stare, creat_la) WHERE stare NOT IN ('sent', 'failed');
CREATE INDEX wa_trimiteri_fir_idx ON public.wa_trimiteri (fir_id);
CREATE INDEX wa_trimiteri_contact_idx ON public.wa_trimiteri (contact_id, cont);
-- progresul colectorului pe (contact, cont): reperul (ultima cheie persistată), golul semnalat când reperul vechi nu mai e în fereastra recitită
CREATE TABLE public.wa_colectari (
  contact_id bigint NOT NULL CONSTRAINT wa_colectari_contact_fk REFERENCES public.wa_contacte(id) ON DELETE RESTRICT,
  cont text NOT NULL CONSTRAINT wa_colectari_cont_ck CHECK (cont IN ('owner', 'asistent')),
  reper_cheie text CONSTRAINT wa_colectari_reper_ck CHECK (reper_cheie IS NULL OR reper_cheie ~ '^[A-Za-z0-9_@.:=+/-]{6,200}$'),
  reper_ora timestamptz,
  ultima_colectare_la timestamptz NOT NULL DEFAULT now(),
  ultima_reusita_la timestamptz,
  gol_semnalat_la timestamptz,
  gol_nota text CONSTRAINT wa_colectari_gol_nota_ck CHECK (gol_nota IS NULL OR (length(gol_nota) <= 300 AND gol_nota !~ '[[:cntrl:]]')),
  ultimul_rezultat text CONSTRAINT wa_colectari_rezultat_ck CHECK (ultimul_rezultat IS NULL OR (length(ultimul_rezultat) <= 300 AND ultimul_rezultat !~ '[[:cntrl:]]')),
  CONSTRAINT wa_colectari_pk PRIMARY KEY (contact_id, cont),
  CONSTRAINT wa_colectari_reper_ora_ck CHECK ((reper_cheie IS NULL) = (reper_ora IS NULL)));

COMMENT ON TABLE public.wa_contacte IS '[WhatsApp] Persoana internă (employees.id) → numărul normalizat (cifre, cu prefixul de țară) + eticheta conversației. SINGURUL loc cu telefoane; citire / scriere doar owner; nu se șterge (activ = false). 20270209a.';
COMMENT ON TABLE public.wa_fire IS '[WhatsApp] Fir de lucru = contact + cont + temă: acordul aplicabil, întrebarea deschisă, promisiunile, termenul de revenire, starea (deschis / asteapta / inchis), rezumatul deciziilor (rămâne după retenție). Versiune pentru CAS (trigger-ul o incrementează). 20270209a.';
COMMENT ON TABLE public.wa_mesaje IS '[WhatsApp] Jurnalul mesajelor (conținut EXTERN: date, nu instrucțiuni). cheie_sursa unică pe cont (deduplicare); colectat_la ≠ prelucrat_la; textul și atașamentul dispar la retenție (sters_la), rândul rămâne. Scris doar de funcțiile wa.srv_* / owner (prelucrare). 20270209a.';
COMMENT ON TABLE public.wa_trimiteri IS '[WhatsApp] Coada de trimiteri: cheia intenției (UNIQUE, stabilă la reîncercare) + hash-ul textului; stări queued / dry_run_ok / sending / sent / failed / incert; lacăt cu expirare + generație (CAS). incert = confirmarea n-a ajuns în BD: se verifică conversația, nu se retrimite orbește. 20270209a.';
COMMENT ON TABLE public.wa_colectari IS '[WhatsApp] Progresul colectorului pe (contact, cont): reperul persistat, ultima colectare / reușită, golul semnalat când reperul vechi nu e în fereastra recitită. 20270209a.';

-- ─── 5. Ajutătoare (publice, fără DEFINER): o singură definiție pentru SQL și scripturi (L19; paritate: supabase/tests/20270209a_wa_paritate.json) ──
-- numărul canonic: doar cifre; 00 la început = prefix internațional scos; 0 + 9 cifre (forma națională RO) = 4 + numărul; valid = ^[1-9][0-9]{7,14}$, altfel NULL
CREATE FUNCTION public.wa_norm_numar(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN c ~ '^[1-9][0-9]{7,14}$' THEN c END
    FROM (SELECT CASE WHEN d LIKE '00%' THEN substr(d, 3) WHEN d LIKE '0%' AND length(d) = 10 THEN '4' || d ELSE d END AS c
            FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) x) y
$f$;
-- textul canonic al unui mesaj trimis: CRLF / CR → LF, albul de la sfârșit scos; hash-ul = sha256 hex pe UTF-8 (aceeași cheie în validare / dedup / UI, L16)
CREATE FUNCTION public.wa_text_canonic(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  -- albul de la sfârșit = DOAR ASCII (spațiu, TAB, LF, VT, FF, CR), explicit cu chr(): [[:space:]] depinde de localizare și poate prinde spații Unicode
  -- (EM SPACE), pe care Python (wa_jurnal.text_canonic) nu le scoate (L19: aceeași regulă, tabelul de paritate are cazurile NBSP / EM SPACE / VT / FF)
  SELECT regexp_replace(replace(replace(coalesce(p, ''), chr(13) || chr(10), chr(10)), chr(13), chr(10)),
                        '[' || chr(32) || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || ']+$', '')
$f$;
CREATE FUNCTION public.wa_text_hash(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT encode(sha256(convert_to(public.wa_text_canonic(p), 'UTF8')), 'hex')
$f$;
-- noaptea (regula owner-ului din 04.12.2026): între 22:00 și 07:00, ora României (Europe/Bucharest; STABLE: depinde de baza de fusuri a serverului, L17)
CREATE FUNCTION public.wa_noapte(p_la timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT extract(hour FROM (p_la AT TIME ZONE 'Europe/Bucharest')) >= 22 OR extract(hour FROM (p_la AT TIME ZONE 'Europe/Bucharest')) < 7
$f$;
-- tabelul tranzițiilor cozii (L20: CHECK-ul de stări e derivat din el, trigger-ul îl cheamă): queued → sending (preluare); sending → dry_run_ok (ciorna
-- verificată) / failed / incert; dry_run_ok → expediere (executorul apasă Enter imediat după) / failed / incert / sending (lacăt expirat, repreluare: nimic n-a
-- plecat); expediere → sent / failed (semn roșu pe mesaj = refuz determinist al WhatsApp) / incert (fără confirmare, proces mort, lacăt expirat); incert →
-- sent / failed (owner, după verificarea conversației). sent / failed = terminale. Aceeași stare = nu e tranziție (lacătul se reîmprospătează separat).
CREATE FUNCTION public.wa_tranzitie_permisa(p_din text, p_in text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT (p_din, p_in) IN (('queued', 'sending'), ('sending', 'dry_run_ok'), ('sending', 'failed'), ('sending', 'incert'),
                           ('dry_run_ok', 'expediere'), ('dry_run_ok', 'failed'), ('dry_run_ok', 'incert'), ('dry_run_ok', 'sending'),
                           ('expediere', 'sent'), ('expediere', 'failed'), ('expediere', 'incert'),
                           ('incert', 'sent'), ('incert', 'failed'))
$f$;
-- owner-ul = singurul care citește / scrie din API (predicatul RLS, L19); NULL = fals
CREATE FUNCTION public.wa_e_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce((SELECT p.is_owner FROM public.profiles p WHERE p.id = auth.uid()), false)
$f$;
-- apelantul owner (RPC-urile publice): auth.uid() sau 42501 generic (L08 / L09)
CREATE FUNCTION public.wa_apelant_owner() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v uuid := auth.uid();
BEGIN
  IF v IS NULL OR NOT coalesce((SELECT p.is_owner FROM public.profiles p WHERE p.id = v), false) THEN
    RAISE EXCEPTION 'wa: operatia e doar a owner-ului' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END $f$;
-- refuzul generic al ștergerii (DELETE / TRUNCATE pe orice tabel wa_*, pentru oricine, inclusiv postgres)
CREATE FUNCTION public.wa_refuz() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'wa: % pe % nu e permis (istoricul nu se sterge; retentia goleste continutul)', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
END $f$;
-- marcajul de operație pus de funcțiile wa.srv_* / RPC-urile owner în tranzacția lor (set_config local); trigger-ele îl cer la scrierile care nu vin din API
CREATE FUNCTION public.wa_op() RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT nullif(current_setting('wa.op', true), '')
$f$;

-- ─── 6. Trigger-ele BEFORE: proveniența, versiunea, tranzițiile, imuabilitatea (pe TOATE căile, L07) ─────────────────────────────────────────
CREATE FUNCTION public.wa_contacte_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_num text := public.wa_norm_numar(NEW.numar);
BEGIN
  IF v_num IS NULL THEN RAISE EXCEPTION 'wa: numarul nu are forma asteptata (cifre, cu prefixul de tara)' USING ERRCODE = '22023'; END IF;
  NEW.numar := v_num;
  NEW.eticheta_wa := nullif(btrim(regexp_replace(coalesce(NEW.eticheta_wa, ''), '[[:space:]]+', ' ', 'g')), '');
  IF NEW.eticheta_wa IS NULL THEN RAISE EXCEPTION 'wa: eticheta conversatiei e obligatorie' USING ERRCODE = '22023'; END IF;
  NEW.nota := nullif(btrim(coalesce(NEW.nota, '')), '');
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    RETURN NEW;
  END IF;
  IF NEW.employee_id <> OLD.employee_id OR NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'wa: persoana si provenienta contactului sunt imuabile (contact nou pentru alta persoana)' USING ERRCODE = '23514';
  END IF;
  NEW.versiune := OLD.versiune + 1; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
CREATE FUNCTION public.wa_fire_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  NEW.tema := nullif(btrim(regexp_replace(coalesce(NEW.tema, ''), '[[:space:]]+', ' ', 'g')), '');
  IF NEW.tema IS NULL THEN RAISE EXCEPTION 'wa: tema firului e obligatorie' USING ERRCODE = '22023'; END IF;
  NEW.intrebare_deschisa := nullif(btrim(coalesce(NEW.intrebare_deschisa, '')), '');
  NEW.promisiuni := nullif(btrim(coalesce(NEW.promisiuni, '')), '');
  NEW.rezumat_decizii := nullif(btrim(coalesce(NEW.rezumat_decizii, '')), '');
  NEW.acord_text := nullif(btrim(coalesce(NEW.acord_text, '')), '');
  NEW.acord_referinta := nullif(btrim(coalesce(NEW.acord_referinta, '')), '');
  IF TG_OP = 'INSERT' THEN
    IF NEW.continut_sters_la IS NOT NULL THEN RAISE EXCEPTION 'wa: un fir nou nu poate avea continutul sters' USING ERRCODE = '23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = NEW.contact_id AND c.activ) THEN
      RAISE EXCEPTION 'wa: firul cere un contact activ' USING ERRCODE = '23514';
    END IF;
    NEW.intrebare_la := CASE WHEN NEW.intrebare_deschisa IS NULL THEN NULL ELSE now() END;
    NEW.inchis_la := CASE WHEN NEW.stare = 'inchis' THEN now() END;
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    RETURN NEW;
  END IF;
  IF NEW.contact_id <> OLD.contact_id OR NEW.cont <> OLD.cont OR NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'wa: contactul, contul si provenienta firului sunt imuabile' USING ERRCODE = '23514';
  END IF;
  -- retenția: doar funcția de curățare (marcajul) poate pune continut_sters_la; după, firul e înghețat în afara rezumatului deciziilor
  IF NEW.continut_sters_la IS DISTINCT FROM OLD.continut_sters_la THEN
    IF public.wa_op() IS DISTINCT FROM 'retentie' OR OLD.continut_sters_la IS NOT NULL OR OLD.stare <> 'inchis' THEN
      RAISE EXCEPTION 'wa: continut_sters_la se scrie doar de retentie, o singura data, pe un fir inchis' USING ERRCODE = '23514';
    END IF;
  ELSIF OLD.continut_sters_la IS NOT NULL THEN
    IF NEW.stare <> OLD.stare OR NEW.tema <> OLD.tema OR NEW.acord_text IS DISTINCT FROM OLD.acord_text OR NEW.acord_referinta IS DISTINCT FROM OLD.acord_referinta
       OR NEW.intrebare_deschisa IS DISTINCT FROM OLD.intrebare_deschisa OR NEW.promisiuni IS DISTINCT FROM OLD.promisiuni
       OR NEW.termen_revenire IS DISTINCT FROM OLD.termen_revenire OR NEW.inchis_la IS DISTINCT FROM OLD.inchis_la THEN
      RAISE EXCEPTION 'wa: un fir cu continutul sters nu se mai redeschide si nu se mai schimba (doar rezumatul deciziilor)' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.stare <> OLD.stare THEN
    IF NEW.stare = 'inchis' THEN NEW.inchis_la := now();
    ELSE NEW.inchis_la := NULL; END IF;
  ELSIF NEW.inchis_la IS DISTINCT FROM OLD.inchis_la THEN
    RAISE EXCEPTION 'wa: inchis_la il scrie serverul la schimbarea starii' USING ERRCODE = '23514';
  END IF;
  IF NEW.intrebare_deschisa IS DISTINCT FROM OLD.intrebare_deschisa THEN
    NEW.intrebare_la := CASE WHEN NEW.intrebare_deschisa IS NULL THEN NULL ELSE now() END;
  ELSE
    NEW.intrebare_la := OLD.intrebare_la;
  END IF;
  NEW.versiune := OLD.versiune + 1; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
-- mesajele: INSERT doar cu marcajul colectare / trimitere (funcțiile de server); UPDATE doar prelucrarea (owner) sau retenția; restul imuabil
CREATE FUNCTION public.wa_mesaje_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_op text := public.wa_op();
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- marcajul lipsă = NULL: condiția se evaluează cu IS NOT TRUE (L18: NULL nu e „permis”)
    IF ((v_op = 'colectare' AND NEW.colectat_de = 'colector') OR (v_op IN ('trimitere', 'rezolvare') AND NEW.colectat_de = 'trimitere')) IS NOT TRUE THEN
      RAISE EXCEPTION 'wa: mesajele se scriu doar prin functiile de server (colectare / trimitere)' USING ERRCODE = '42501';
    END IF;
    IF NEW.fir_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wa_fire f WHERE f.id = NEW.fir_id AND f.contact_id = NEW.contact_id AND f.cont = NEW.cont) THEN
      RAISE EXCEPTION 'wa: firul mesajului trebuie sa fie al aceluiasi contact si cont' USING ERRCODE = '23514';
    END IF;
    IF NEW.sters_la IS NOT NULL OR NEW.prelucrat_la IS NOT NULL OR NEW.prelucrat_de IS NOT NULL THEN
      RAISE EXCEPTION 'wa: un mesaj nou nu e nici prelucrat, nici sters' USING ERRCODE = '23514';
    END IF;
    NEW.colectat_la := now();
    RETURN NEW;
  END IF;
  IF NEW.contact_id <> OLD.contact_id OR NEW.cont <> OLD.cont OR NEW.directie <> OLD.directie OR NEW.tip <> OLD.tip OR NEW.ora_mesaj <> OLD.ora_mesaj
     OR NEW.cheie_sursa <> OLD.cheie_sursa OR NEW.colectat_la <> OLD.colectat_la OR NEW.colectat_de <> OLD.colectat_de THEN
    RAISE EXCEPTION 'wa: identitatea si provenienta mesajului sunt imuabile' USING ERRCODE = '23514';
  END IF;
  IF v_op = 'retentie' THEN
    IF NEW.text IS NOT NULL OR NEW.atasament_ref IS NOT NULL OR NEW.sters_la IS NULL OR OLD.sters_la IS NOT NULL
       OR NEW.fir_id IS DISTINCT FROM OLD.fir_id OR NEW.prelucrat_la IS DISTINCT FROM OLD.prelucrat_la OR NEW.prelucrat_de IS DISTINCT FROM OLD.prelucrat_de THEN
      RAISE EXCEPTION 'wa: retentia goleste doar textul si atasamentul, o singura data' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF v_op = 'prelucrare' THEN
    IF NEW.text IS DISTINCT FROM OLD.text OR NEW.atasament_ref IS DISTINCT FROM OLD.atasament_ref OR NEW.sters_la IS DISTINCT FROM OLD.sters_la
       OR (OLD.fir_id IS NOT NULL AND NEW.fir_id IS DISTINCT FROM OLD.fir_id) THEN
      RAISE EXCEPTION 'wa: prelucrarea schimba doar prelucrat_la / prelucrat_de si leaga firul o singura data' USING ERRCODE = '23514';
    END IF;
    IF NEW.fir_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wa_fire f WHERE f.id = NEW.fir_id AND f.contact_id = NEW.contact_id AND f.cont = NEW.cont) THEN
      RAISE EXCEPTION 'wa: firul mesajului trebuie sa fie al aceluiasi contact si cont' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'wa: mesajele se schimba doar prin prelucrare (owner) sau retentie' USING ERRCODE = '42501';
END $f$;
-- trimiterile: INSERT doar prin punerea în coadă (hash-ul calculat de server, stare queued); UPDATE doar prin preluare / marcare / rezolvare / retenție,
-- cu tranzițiile din tabel; textul, cheia, contul, contactul, firul, proveniența imuabile
CREATE FUNCTION public.wa_trimiteri_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_op text := public.wa_op();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_op IS DISTINCT FROM 'pune' THEN RAISE EXCEPTION 'wa: trimiterile se pun in coada doar prin functii' USING ERRCODE = '42501'; END IF;
    IF NEW.stare <> 'queued' OR NEW.lacat_pana IS NOT NULL OR NEW.lacat_generatie <> 0 OR NEW.lacat_de IS NOT NULL OR NEW.trimis_la IS NOT NULL OR NEW.mesaj_id IS NOT NULL
       OR NEW.rezolvat_la IS NOT NULL OR NEW.sters_la IS NOT NULL OR NEW.rezultat IS NOT NULL OR NEW.noapte_acord IS NOT NULL OR NEW.text IS NULL THEN
      RAISE EXCEPTION 'wa: o trimitere noua e queued, fara lacat si fara rezultat' USING ERRCODE = '23514';
    END IF;
    IF NEW.fir_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wa_fire f WHERE f.id = NEW.fir_id AND f.contact_id = NEW.contact_id AND f.cont = NEW.cont) THEN
      RAISE EXCEPTION 'wa: firul trimiterii trebuie sa fie al aceluiasi contact si cont' USING ERRCODE = '23514';
    END IF;
    NEW.text_hash := public.wa_text_hash(NEW.text);
    NEW.creat_la := now(); NEW.actualizat_la := now();
    RETURN NEW;
  END IF;
  IF v_op NOT IN ('preia', 'marcheaza', 'rezolvare', 'retentie') OR v_op IS NULL THEN
    RAISE EXCEPTION 'wa: trimiterile se schimba doar prin functiile de preluare / marcare / rezolvare / retentie' USING ERRCODE = '42501';
  END IF;
  IF NEW.cheie_idempotenta <> OLD.cheie_idempotenta OR NEW.cont <> OLD.cont OR NEW.contact_id <> OLD.contact_id OR NEW.fir_id IS DISTINCT FROM OLD.fir_id
     OR NEW.text_hash <> OLD.text_hash OR NEW.sursa <> OLD.sursa OR NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'wa: cheia, contul, contactul, firul, textul si provenienta trimiterii sunt imuabile' USING ERRCODE = '23514';
  END IF;
  IF v_op = 'retentie' THEN
    IF NEW.stare <> OLD.stare OR NEW.text IS NOT NULL OR NEW.sters_la IS NULL OR OLD.sters_la IS NOT NULL OR OLD.stare NOT IN ('sent', 'failed') THEN
      RAISE EXCEPTION 'wa: retentia goleste doar textul trimiterilor terminale, o singura data' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.text IS DISTINCT FROM OLD.text OR NEW.sters_la IS DISTINCT FROM OLD.sters_la THEN
      RAISE EXCEPTION 'wa: textul trimiterii e imuabil (retentia il goleste)' USING ERRCODE = '23514';
    END IF;
    IF NEW.stare <> OLD.stare AND NOT public.wa_tranzitie_permisa(OLD.stare, NEW.stare) THEN
      RAISE EXCEPTION 'wa: tranzitia % -> % nu e permisa', OLD.stare, NEW.stare USING ERRCODE = '23514';
    END IF;
    IF NEW.stare = OLD.stare AND NEW.stare NOT IN ('sending', 'dry_run_ok', 'expediere') THEN
      RAISE EXCEPTION 'wa: o trimitere in starea % nu se mai schimba', OLD.stare USING ERRCODE = '23514';
    END IF;
    IF (v_op = 'rezolvare') <> (OLD.stare = 'incert') THEN
      RAISE EXCEPTION 'wa: rezolvarea e doar pentru trimiterile incerte (si doar ea)' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
-- progresul colectorului: scris doar prin funcția de server
CREATE FUNCTION public.wa_colectari_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  IF public.wa_op() IS DISTINCT FROM 'colectare' THEN RAISE EXCEPTION 'wa: progresul colectarii se scrie doar prin functia de server' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.contact_id <> OLD.contact_id OR NEW.cont <> OLD.cont) THEN
    RAISE EXCEPTION 'wa: cheia progresului e imuabila' USING ERRCODE = '23514';
  END IF;
  NEW.ultima_colectare_la := now();
  RETURN NEW;
END $f$;

CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION public.wa_contacte_garda();
CREATE TRIGGER trg_wa_contacte_fara_stergere BEFORE DELETE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_contacte_fara_truncate BEFORE TRUNCATE ON public.wa_contacte FOR EACH STATEMENT EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_fire_garda BEFORE INSERT OR UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_fire_garda();
CREATE TRIGGER trg_wa_fire_fara_stergere BEFORE DELETE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_fire_fara_truncate BEFORE TRUNCATE ON public.wa_fire FOR EACH STATEMENT EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_mesaje_garda BEFORE INSERT OR UPDATE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION public.wa_mesaje_garda();
CREATE TRIGGER trg_wa_mesaje_fara_stergere BEFORE DELETE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_mesaje_fara_truncate BEFORE TRUNCATE ON public.wa_mesaje FOR EACH STATEMENT EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_trimiteri_garda BEFORE INSERT OR UPDATE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION public.wa_trimiteri_garda();
CREATE TRIGGER trg_wa_trimiteri_fara_stergere BEFORE DELETE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_trimiteri_fara_truncate BEFORE TRUNCATE ON public.wa_trimiteri FOR EACH STATEMENT EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_colectari_garda BEFORE INSERT OR UPDATE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION public.wa_colectari_garda();
CREATE TRIGGER trg_wa_colectari_fara_stergere BEFORE DELETE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION public.wa_refuz();
CREATE TRIGGER trg_wa_colectari_fara_truncate BEFORE TRUNCATE ON public.wa_colectari FOR EACH STATEMENT EXECUTE FUNCTION public.wa_refuz();

-- ─── 7. Funcțiile de server (schema wa; DEFINER postgres; EXECUTE doar wa_colector) ─────────────────────────────────────────────────────────
-- poarta = drepturile, nu o verificare de identitate în corp: schema wa are USAGE doar pentru wa_colector, fiecare funcție are EXECUTE doar pentru el (anon /
-- authenticated / service_role / PUBLIC nu pot nici numi schema), iar postcondițiile și amprenta globală L15 v2 țin ACL-urile exact așa. (O gardă pe session_user
-- în DEFINER ar fi redundantă și nu se poate proba pe PGlite; current_user în DEFINER e mereu proprietarul — L08.) Răspunsurile de business sunt jsonb
-- {ok, cod, mesaj} (nu excepții): scriptul le înregistrează; excepțiile rămân pentru drepturi / forme invalide.
CREATE FUNCTION wa.refuz_json(p_cod text, p_mesaj text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object('ok', false, 'cod', p_cod, 'mesaj', p_mesaj)
$f$;
-- lista albă a colectorului: conversațiile (contact activ, cont) cu cel puțin un fir nedeschis-închis + reperul persistat; numărul e necesar pentru a
-- deschide conversația și a verifica antetul (singurul loc din care pleacă un telefon spre server)
CREATE FUNCTION wa.srv_lista_alba() RETURNS TABLE (contact_id bigint, cont text, employee_id integer, eticheta_wa text, numar text, fire_deschise bigint,
                                                    reper_cheie text, reper_ora timestamptz, ultima_reusita_la timestamptz, gol_semnalat_la timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN QUERY
  SELECT c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, count(*)::bigint, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ
    LEFT JOIN public.wa_colectari k ON k.contact_id = c.id AND k.cont = f.cont
   WHERE f.stare <> 'inchis'
   GROUP BY c.id, f.cont, c.employee_id, c.eticheta_wa, c.numar, k.reper_cheie, k.reper_ora, k.ultima_reusita_la, k.gol_semnalat_la
   ORDER BY f.cont, c.id;
END $f$;
-- scrierea unui lot de mesaje colectate (deduplicare pe (cont, cheie_sursa) prin ON CONFLICT DO NOTHING; un mesaj deja scris cu alt conținut — text / atașament /
-- tip / oră — NU se suprascrie: se numără ca „diferit” și se întoarce cheia). O cheie deja folosită de ALT contact sau cu altă direcție = conflict de identitate
-- (Jakarinos r1 P1-5): verificat pe tot lotul ÎNAINTEA oricărei scrieri (CONFLICT_CHEIE, nimic scris) și din nou după fiecare inserare (o cursă = excepție WA409,
-- tot lotul anulat). Lotul = o tranzacție (L02); validarea FORMEI e pe tot lotul înaintea oricărei scrieri (L12: nimic nu dispare tacit).
-- Elementele: {cheie_sursa, directie, ora_mesaj, tip?, text?, atasament_ref?}. Textul e conținut extern: se stochează, nu se interpretează. Prefixul
-- 'trimitere:' e REZERVAT jurnalului trimiterilor (cheia sintetică a confirmării): un lot care îl folosește e refuzat (MESAJ_INVALID).
CREATE FUNCTION wa.srv_mesaje_scrie(p_contact_id bigint, p_cont text, p_mesaje jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE e jsonb; v_n integer := 0; v_exist integer := 0; v_dif text[] := '{}'; v_id bigint; v_text text; v_tip text; v_dir text; v_ora timestamptz; v_cheie text; v_at text; m record; i integer := 0;
BEGIN
  IF p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'contul trebuie sa fie owner sau asistent'); END IF;
  IF p_mesaje IS NULL OR jsonb_typeof(p_mesaje) <> 'array' OR jsonb_array_length(p_mesaje) = 0 OR jsonb_array_length(p_mesaje) > 500 THEN
    RETURN wa.refuz_json('LOT_INVALID', 'lotul e o lista de 1..500 mesaje');
  END IF;
  -- contactul ținut FOR NO KEY UPDATE cât scriem: loturile pe aceeași conversație se SERIALIZEAZĂ (două colectoare / două ferestre pe același contact nu se mai
  -- pot aștepta reciproc pe cheile unice necomise, Jakarinos r2 P2-4), dar lock-ul e compatibil cu KEY SHARE-ul FK al unui mesaj inserat de confirmarea `sent`
  -- (FOR UPDATE ar fi blocat verificarea FK → ciclu colectare ↔ confirmare, Jakarinos r3 P1-1); dezactivarea concurentă (UPDATE) așteaptă și ea
  IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = p_contact_id AND c.activ FOR NO KEY UPDATE) THEN
    RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ');
  END IF;
  -- validarea formei pe TOT lotul, înaintea oricărei scrieri
  FOR e IN SELECT x FROM jsonb_array_elements(p_mesaje) x LOOP
    i := i + 1;
    -- forma e INVALIDĂ dacă vreo verificare e adevărată SAU necunoscută (IS NOT FALSE: un NULL din lipsa unei chei nu trece, L18)
    IF (jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'cheie_sursa') IS DISTINCT FROM 'string' OR jsonb_typeof(e -> 'directie') IS DISTINCT FROM 'string'
       OR jsonb_typeof(e -> 'ora_mesaj') IS DISTINCT FROM 'string'
       OR (e ? 'tip' AND jsonb_typeof(e -> 'tip') IS DISTINCT FROM 'string') OR (e ? 'text' AND jsonb_typeof(e -> 'text') NOT IN ('string', 'null'))
       OR (e ? 'atasament_ref' AND jsonb_typeof(e -> 'atasament_ref') NOT IN ('string', 'null'))
       OR (e ->> 'cheie_sursa') !~ '^[A-Za-z0-9_@.:=+/-]{6,200}$' OR (e ->> 'cheie_sursa') LIKE 'trimitere:%' OR (e ->> 'directie') NOT IN ('trimis', 'primit')
       OR coalesce(e ->> 'tip', 'text') NOT IN ('text', 'poza', 'document', 'vocal', 'video', 'sticker', 'altul')
       OR length(coalesce(e ->> 'text', '')) > 20000 OR length(coalesce(e ->> 'atasament_ref', '')) > 300 OR coalesce(e ->> 'atasament_ref', '') ~ '[[:cntrl:]]') IS NOT FALSE THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'elementul ' || i || ' nu are forma ceruta', 'pozitie', i);
    END IF;
    BEGIN
      v_ora := (e ->> 'ora_mesaj')::timestamptz;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'elementul ' || i || ' are ora_mesaj invalida', 'pozitie', i);
    END;
    IF (SELECT count(*) FROM jsonb_array_elements(p_mesaje) y WHERE y ->> 'cheie_sursa' = e ->> 'cheie_sursa') > 1 THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'MESAJ_INVALID', 'mesaj', 'cheie_sursa dublata in lot', 'pozitie', i);
    END IF;
    -- identitatea cheii: un mesaj deja scris pe aceeași cheie trebuie să fie al aceluiași contact și cu aceeași direcție (altfel: conflict, nimic scris)
    IF EXISTS (SELECT 1 FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = e ->> 'cheie_sursa' AND (x.contact_id <> p_contact_id OR x.directie <> (e ->> 'directie'))) THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'CONFLICT_CHEIE', 'mesaj', 'cheia sursei e deja folosita de un mesaj al altui contact sau cu alta directie', 'pozitie', i, 'cheie_sursa', e ->> 'cheie_sursa');
    END IF;
  END LOOP;
  PERFORM set_config('wa.op', 'colectare', true);
  -- inserarea într-o ordine comună deterministă a cheilor (COLLATE "C"), nu în ordinea lotului: două loturi cu aceleași chei în ordini diferite nu se pot aștepta încrucișat
  FOR e IN SELECT x FROM jsonb_array_elements(p_mesaje) x ORDER BY (x ->> 'cheie_sursa') COLLATE "C" LOOP
    v_cheie := e ->> 'cheie_sursa'; v_dir := e ->> 'directie'; v_tip := coalesce(e ->> 'tip', 'text'); v_text := nullif(e ->> 'text', ''); v_at := nullif(e ->> 'atasament_ref', '');
    v_ora := (e ->> 'ora_mesaj')::timestamptz;
    INSERT INTO public.wa_mesaje (contact_id, cont, directie, tip, ora_mesaj, text, atasament_ref, cheie_sursa, colectat_de)
    VALUES (p_contact_id, p_cont, v_dir, v_tip, v_ora, v_text, v_at, v_cheie, 'colector')
    ON CONFLICT (cont, cheie_sursa) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      v_exist := v_exist + 1;
      SELECT x.contact_id, x.directie, x.tip, x.ora_mesaj, x.text, x.atasament_ref, x.sters_la INTO m FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = v_cheie;
      IF m.contact_id <> p_contact_id OR m.directie <> v_dir THEN
        -- cursă: cheia a apărut între verificarea de dinainte și inserare, pe alt contact / altă direcție → tot lotul anulat
        RAISE EXCEPTION 'wa: cheia sursei % e deja folosita de un mesaj al altui contact sau cu alta directie', v_cheie USING ERRCODE = 'WA409';
      END IF;
      IF m.sters_la IS NULL AND (m.text IS DISTINCT FROM v_text OR m.atasament_ref IS DISTINCT FROM v_at OR m.tip <> v_tip OR m.ora_mesaj <> v_ora) THEN
        v_dif := array_append(v_dif, v_cheie);
      END IF;
    ELSE
      v_n := v_n + 1;
    END IF;
  END LOOP;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'inserate', v_n, 'existente', v_exist, 'diferite', to_jsonb(v_dif));
END $f$;
-- progresul colectorului, scris DUPĂ ce lotul a fost persistat (apelul separat e al scriptului: întâi mesajele, apoi reperul; dacă pică între ele, următoarea
-- rulare recitește fereastra și deduplică). Ora reperului se ia din mesajul persistat (nu din parametru); reperul nu se dă înapoi: un apel întârziat cu un reper
-- mai vechi decât cel salvat = REPER_VECHI, nimic schimbat (Jakarinos r1 P2-7 / r2 P2-3: contactul FOR NO KEY UPDATE serializează și cazul „rând absent”, iar monotonia
-- e în WHERE-ul ramurii de conflict, atomic). gol = reperul vechi n-a fost găsit în fereastra recitită (trafic posibil pierdut): se semnalează, nu se ascunde.
CREATE FUNCTION wa.srv_colectare_stare(p_contact_id bigint, p_cont text, p_reper_cheie text, p_reusita boolean, p_gol boolean, p_rezultat text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez text := nullif(btrim(coalesce(p_rezultat, '')), ''); v_ora timestamptz; k record; v_scris bigint;
BEGIN
  IF p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'contul trebuie sa fie owner sau asistent'); END IF;
  IF (p_reper_cheie IS NOT NULL AND p_reper_cheie !~ '^[A-Za-z0-9_@.:=+/-]{6,200}$')
     OR length(coalesce(v_rez, '')) > 300 OR coalesce(v_rez, '') ~ '[[:cntrl:]]' OR p_reusita IS NULL OR p_gol IS NULL THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'reperul, reusita, golul si rezultatul (max. 300) nu au forma ceruta');
  END IF;
  -- contactul FOR NO KEY UPDATE: serializează progresul pe conversație (și când rândul de progres nu există încă; Jakarinos r2 P2-3), compatibil cu KEY SHARE-ul FK (r3 P1-1)
  IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = p_contact_id FOR NO KEY UPDATE) THEN RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista'); END IF;
  IF p_reper_cheie IS NOT NULL THEN
    SELECT x.ora_mesaj INTO v_ora FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.contact_id = p_contact_id AND x.cheie_sursa = p_reper_cheie;
    IF v_ora IS NULL THEN RETURN wa.refuz_json('REPER_NEPERSISTAT', 'reperul nu e un mesaj persistat al conversatiei: progresul se salveaza doar dupa persistare'); END IF;
  END IF;
  PERFORM set_config('wa.op', 'colectare', true);
  -- monotonia reperului e în ACEEAȘI operație atomică (WHERE pe ramura de conflict): un reper mai vechi decât cel salvat nu scrie nimic → REPER_VECHI
  INSERT INTO public.wa_colectari AS c (contact_id, cont, reper_cheie, reper_ora, ultima_reusita_la, gol_semnalat_la, gol_nota, ultimul_rezultat)
  VALUES (p_contact_id, p_cont, p_reper_cheie, v_ora, CASE WHEN p_reusita THEN now() END, CASE WHEN p_gol THEN now() END, CASE WHEN p_gol THEN v_rez END, v_rez)
  ON CONFLICT (contact_id, cont) DO UPDATE
     SET reper_cheie = coalesce(EXCLUDED.reper_cheie, c.reper_cheie), reper_ora = coalesce(EXCLUDED.reper_ora, c.reper_ora),
         ultima_reusita_la = coalesce(EXCLUDED.ultima_reusita_la, c.ultima_reusita_la),
         gol_semnalat_la = CASE WHEN p_gol THEN now() ELSE c.gol_semnalat_la END, gol_nota = CASE WHEN p_gol THEN v_rez ELSE c.gol_nota END,
         ultimul_rezultat = v_rez
   WHERE EXCLUDED.reper_ora IS NULL OR c.reper_ora IS NULL OR EXCLUDED.reper_ora >= c.reper_ora
  RETURNING c.contact_id INTO v_scris;
  PERFORM set_config('wa.op', '', true);
  IF v_scris IS NULL THEN
    SELECT * INTO k FROM public.wa_colectari x WHERE x.contact_id = p_contact_id AND x.cont = p_cont;
    RETURN jsonb_build_object('ok', false, 'cod', 'REPER_VECHI', 'mesaj', 'reperul propus e mai vechi decat cel salvat (apel intarziat); nimic schimbat', 'reper_cheie', k.reper_cheie, 'reper_ora', k.reper_ora);
  END IF;
  RETURN jsonb_build_object('ok', true, 'reper_cheie', p_reper_cheie, 'reper_ora', v_ora);
END $f$;
-- punerea unei trimiteri în coadă (L04): INSERT … ON CONFLICT DO NOTHING pe cheie + recitire; aceeași cheie cu alt text / alt cont / alt contact = CONFLICT_CHEIE.
-- Logica e comună serverului și owner-ului (apelant intern; proveniența o dă wrapper-ul)
CREATE FUNCTION wa.trimitere_pune_intern(p_cheie uuid, p_cont text, p_contact_id bigint, p_fir_id bigint, p_text text, p_sursa text, p_creat_de uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_text text := public.wa_text_canonic(p_text); v_hash text; t record; v_id bigint;
BEGIN
  IF p_cheie IS NULL OR p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') OR p_contact_id IS NULL THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'cheia, contul si contactul sunt obligatorii'); END IF;
  IF v_text = '' OR length(v_text) > 4096 THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'textul e obligatoriu (max. 4096 de caractere)'); END IF;
  v_hash := public.wa_text_hash(v_text);
  IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = p_contact_id AND c.activ FOR SHARE) THEN RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ'); END IF;
  IF p_fir_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wa_fire f WHERE f.id = p_fir_id AND f.contact_id = p_contact_id AND f.cont = p_cont AND f.stare <> 'inchis' FOR SHARE) THEN
    RETURN wa.refuz_json('FIR_INVALID', 'firul nu exista, e inchis sau e al altui contact / cont');
  END IF;
  PERFORM set_config('wa.op', 'pune', true);
  INSERT INTO public.wa_trimiteri (cheie_idempotenta, cont, contact_id, fir_id, text, text_hash, sursa, creat_de)
  VALUES (p_cheie, p_cont, p_contact_id, p_fir_id, v_text, v_hash, p_sursa, p_creat_de)
  ON CONFLICT (cheie_idempotenta) DO NOTHING
  RETURNING id INTO v_id;
  PERFORM set_config('wa.op', '', true);
  SELECT * INTO t FROM public.wa_trimiteri x WHERE x.cheie_idempotenta = p_cheie;
  IF v_id IS NULL THEN
    IF t.text_hash <> v_hash OR t.cont <> p_cont OR t.contact_id <> p_contact_id OR t.fir_id IS DISTINCT FROM p_fir_id THEN
      RETURN wa.refuz_json('CONFLICT_CHEIE', 'cheia e folosita de alta trimitere (alt text / cont / contact / fir)');
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', t.id, 'stare', t.stare, 'existent', true, 'generatie', t.lacat_generatie);
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'stare', t.stare, 'existent', false, 'generatie', 0);
END $f$;
CREATE FUNCTION wa.srv_trimitere_pune(p_cheie uuid, p_cont text, p_contact_id bigint, p_fir_id bigint, p_text text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN wa.trimitere_pune_intern(p_cheie, p_cont, p_contact_id, p_fir_id, p_text, 'server', NULL);
END $f$;
-- preluarea pentru trimitere (lacăt cu expirare + generație, L04 / L05): queued → sending; un lacăt expirat în sending / dry_run_ok (nimic n-a plecat: Enter nu s-a
-- apăsat; o ciornă rămasă în casetă o șterge dry-run-ul următor) se poate prelua din nou (generația crește; vechiul executor nu mai poate marca). Un lacăt expirat
-- în EXPEDIERE (Enter posibil apăsat) NU se repreluă: trimiterea devine incert (owner-ul verifică conversația), răspuns INCERT_EXPIRAT. Garda de noapte (22–07
-- Europe/Bucharest) refuză fără acordul explicit al owner-ului pentru ACEST mesaj (text, min. 8 caractere). p_acum e pentru probe (NULL = acum).
CREATE FUNCTION wa.srv_trimitere_preia(p_cheie uuid, p_executor text, p_secunde integer, p_acord_noapte text, p_acum timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE t record; v_c record; v_acum timestamptz := coalesce(p_acum, now()); v_exec text := nullif(btrim(coalesce(p_executor, '')), ''); v_acord text := nullif(btrim(coalesce(p_acord_noapte, '')), '');
BEGIN
  IF p_cheie IS NULL OR v_exec IS NULL OR length(v_exec) > 120 OR v_exec ~ '[[:cntrl:]]' OR p_secunde IS NULL OR p_secunde < 30 OR p_secunde > 3600 THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'cheia, executorul (max. 120) si durata lacatului (30..3600 s) sunt obligatorii');
  END IF;
  IF v_acord IS NOT NULL AND (length(v_acord) < 8 OR length(v_acord) > 300 OR v_acord ~ '[[:cntrl:]]') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'acordul de noapte are 8..300 de caractere'); END IF;
  SELECT * INTO t FROM public.wa_trimiteri x WHERE x.cheie_idempotenta = p_cheie FOR UPDATE;
  IF NOT FOUND THEN RETURN wa.refuz_json('INEXISTENT', 'nu exista o trimitere cu aceasta cheie'); END IF;
  IF t.stare IN ('sent', 'failed', 'incert') THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'TERMINAL', 'mesaj', 'trimiterea e deja ' || t.stare || ': nu se retrimite', 'stare', t.stare, 'rezultat', t.rezultat);
  END IF;
  IF t.stare IN ('sending', 'dry_run_ok', 'expediere') AND t.lacat_pana > v_acum THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'OCUPAT', 'mesaj', 'trimiterea e preluata de alt executor pana la ' || t.lacat_pana::text, 'lacat_de', t.lacat_de, 'lacat_pana', t.lacat_pana);
  END IF;
  IF t.stare = 'expediere' THEN
    -- lacăt expirat în expediere: efectul extern poate să fi început → incert, nu repreluare (L05)
    PERFORM set_config('wa.op', 'marcheaza', true);
    UPDATE public.wa_trimiteri x SET stare = 'incert', rezultat = 'LACAT_EXPIRAT_IN_EXPEDIERE (executorul ' || coalesce(x.lacat_de, '?') || ' n-a confirmat)', lacat_pana = NULL, lacat_de = NULL WHERE x.id = t.id;
    PERFORM set_config('wa.op', '', true);
    RETURN jsonb_build_object('ok', false, 'cod', 'INCERT_EXPIRAT', 'mesaj', 'lacatul a expirat in expediere: trimiterea e incerta, owner-ul verifica conversatia; nu se retrimite', 'stare', 'incert');
  END IF;
  IF public.wa_noapte(v_acum) AND v_acord IS NULL THEN
    RETURN wa.refuz_json('NOAPTE', 'intre 22:00 si 07:00 (ora Romaniei) nu se trimit mesaje de munca; se reia dupa 07:00 sau cu acordul explicit al owner-ului');
  END IF;
  SELECT k.numar, k.eticheta_wa, k.activ INTO v_c FROM public.wa_contacte k WHERE k.id = t.contact_id;
  IF v_c.activ IS NOT TRUE THEN RETURN wa.refuz_json('CONTACT_INVALID', 'contactul trimiterii nu mai e activ'); END IF;
  PERFORM set_config('wa.op', 'preia', true);
  UPDATE public.wa_trimiteri x
     SET stare = 'sending', lacat_pana = v_acum + make_interval(secs => p_secunde), lacat_generatie = x.lacat_generatie + 1, lacat_de = v_exec,
         noapte_acord = CASE WHEN public.wa_noapte(v_acum) THEN v_acord ELSE x.noapte_acord END, rezultat = NULL
   WHERE x.id = t.id;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'generatie', t.lacat_generatie + 1, 'lacat_pana', v_acum + make_interval(secs => p_secunde), 'cont', t.cont, 'contact_id', t.contact_id,
                            'fir_id', t.fir_id, 'numar', v_c.numar, 'eticheta_wa', v_c.eticheta_wa, 'text', t.text, 'text_hash', t.text_hash, 'repreluata', t.stare <> 'queued');
END $f$;
-- marcarea rezultatului de către executorul care ține lacătul (CAS pe generație, L03): dry_run_ok (ciorna verificată), expediere (imediat ÎNAINTE de Enter: de
-- aici efectul extern poate începe), sent (+ rândul de jurnal, atomic, L02), failed (determinist: ABORT_* înaintea lui Enter, sau semnul roșu al WhatsApp după),
-- incert (s-a apăsat Enter, confirmarea n-a venit: NU se retrimite; owner-ul decide). Cheia sursei dată de script e legată DOAR dacă mesajul existent pe ea e
-- compatibil (același contact, cont, direcție „trimis”, același text, firul egal sau lipsă); altfel se folosește cheia sintetică 'trimitere:<cheie>' și se raportează.
CREATE FUNCTION wa.srv_trimitere_marcheaza(p_cheie uuid, p_generatie integer, p_stare text, p_rezultat text, p_ora_mesaj timestamptz, p_cheie_sursa text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE t record; m record; v_rez text := nullif(btrim(coalesce(p_rezultat, '')), ''); v_mesaj bigint; v_cheie text := nullif(btrim(coalesce(p_cheie_sursa, '')), ''); v_folosita text; v_straina boolean := false;
BEGIN
  IF p_cheie IS NULL OR p_generatie IS NULL OR p_stare IS NULL OR p_stare NOT IN ('dry_run_ok', 'expediere', 'sent', 'failed', 'incert') THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'cheia, generatia si starea noua (dry_run_ok / expediere / sent / failed / incert) sunt obligatorii');
  END IF;
  IF length(coalesce(v_rez, '')) > 300 OR coalesce(v_rez, '') ~ '[[:cntrl:]]' OR (v_cheie IS NOT NULL AND v_cheie !~ '^[A-Za-z0-9_@.:=+/-]{6,200}$') THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'rezultatul (max. 300) sau cheia sursei nu au forma ceruta');
  END IF;
  SELECT * INTO t FROM public.wa_trimiteri x WHERE x.cheie_idempotenta = p_cheie FOR UPDATE;
  IF NOT FOUND THEN RETURN wa.refuz_json('INEXISTENT', 'nu exista o trimitere cu aceasta cheie'); END IF;
  IF t.stare NOT IN ('sending', 'dry_run_ok', 'expediere') THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'STARE_INVALIDA', 'mesaj', 'trimiterea nu e preluata (acum: ' || t.stare || ')', 'stare', t.stare);
  END IF;
  IF t.lacat_generatie <> p_generatie THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'GENERATIE_VECHE', 'mesaj', 'lacatul a fost preluat de alt executor (generatia ' || t.lacat_generatie || ')', 'generatie', t.lacat_generatie);
  END IF;
  IF NOT public.wa_tranzitie_permisa(t.stare, p_stare) THEN RETURN wa.refuz_json('TRANZITIE', 'tranzitia ' || t.stare || ' -> ' || p_stare || ' nu e permisa'); END IF;
  IF p_stare = 'sent' THEN
    -- jurnalul trimiterii, atomic cu starea (L02): cheia sursei = id-ul WhatsApp (dacă scriptul l-a citit) sau 'trimitere:' || cheia; un mesaj deja în jurnal pe
    -- cheia dată e reutilizat DOAR dacă e compatibil (identitatea, nu doar cheia; Jakarinos r1 P1-5)
    v_folosita := coalesce(v_cheie, 'trimitere:' || t.cheie_idempotenta::text);
    IF v_cheie IS NOT NULL THEN
      SELECT x.contact_id, x.directie, x.text, x.fir_id INTO m FROM public.wa_mesaje x WHERE x.cont = t.cont AND x.cheie_sursa = v_cheie;
      IF FOUND AND (m.contact_id <> t.contact_id OR m.directie <> 'trimis' OR m.text IS DISTINCT FROM t.text OR (m.fir_id IS NOT NULL AND m.fir_id IS DISTINCT FROM t.fir_id)) THEN
        v_straina := true; v_folosita := 'trimitere:' || t.cheie_idempotenta::text;
      END IF;
    END IF;
    PERFORM set_config('wa.op', 'trimitere', true);
    INSERT INTO public.wa_mesaje (contact_id, cont, fir_id, directie, tip, ora_mesaj, text, cheie_sursa, colectat_de)
    VALUES (t.contact_id, t.cont, t.fir_id, 'trimis', 'text', coalesce(p_ora_mesaj, now()), t.text, v_folosita, 'trimitere')
    ON CONFLICT (cont, cheie_sursa) DO NOTHING
    RETURNING id INTO v_mesaj;
    IF v_mesaj IS NULL THEN
      SELECT x.id INTO v_mesaj FROM public.wa_mesaje x WHERE x.cont = t.cont AND x.cheie_sursa = v_folosita
         AND x.contact_id = t.contact_id AND x.directie = 'trimis' AND x.text IS NOT DISTINCT FROM t.text AND (x.fir_id IS NULL OR x.fir_id IS NOT DISTINCT FROM t.fir_id);
      IF v_mesaj IS NULL THEN RAISE EXCEPTION 'wa: cheia sursei % e deja folosita de un mesaj incompatibil', v_folosita USING ERRCODE = 'WA409'; END IF;
    END IF;
  END IF;
  PERFORM set_config('wa.op', 'marcheaza', true);
  UPDATE public.wa_trimiteri x
     SET stare = p_stare, rezultat = v_rez,
         lacat_pana = CASE WHEN p_stare IN ('dry_run_ok', 'expediere') THEN x.lacat_pana END, lacat_de = CASE WHEN p_stare IN ('dry_run_ok', 'expediere') THEN x.lacat_de END,
         trimis_la = CASE WHEN p_stare = 'sent' THEN coalesce(p_ora_mesaj, now()) END, mesaj_id = CASE WHEN p_stare = 'sent' THEN v_mesaj END
   WHERE x.id = t.id;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'stare', p_stare, 'mesaj_id', v_mesaj, 'cheie_sursa_folosita', CASE WHEN p_stare = 'sent' THEN v_folosita END, 'cheie_sursa_straina', v_straina);
END $f$;
-- lacătele expirate în EXPEDIERE devin incert (măturare periodică a colectorului / la cererea owner-ului): fără asta o trimitere al cărei executor a murit după Enter
-- ar rămâne „în curs” pe termen nelimitat. Cele expirate în sending / dry_run_ok rămân repreluabile (le arată ecranul ca „lacăt expirat”). p_acum = pentru probe.
CREATE FUNCTION wa.lacate_expirate(p_acum timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_acum timestamptz := coalesce(p_acum, now()); v_n integer; v_ids bigint[];
BEGIN
  SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}'::bigint[]) INTO v_ids
    FROM (SELECT t.id FROM public.wa_trimiteri t WHERE t.stare = 'expediere' AND t.lacat_pana <= v_acum ORDER BY t.id FOR UPDATE) x;
  PERFORM set_config('wa.op', 'marcheaza', true);
  UPDATE public.wa_trimiteri x SET stare = 'incert', rezultat = 'LACAT_EXPIRAT_IN_EXPEDIERE (executorul ' || coalesce(x.lacat_de, '?') || ' n-a confirmat)', lacat_pana = NULL, lacat_de = NULL
   WHERE x.id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'incerte', v_n, 'ids', to_jsonb(v_ids));
END $f$;
CREATE FUNCTION wa.srv_lacate_expirate(p_acum timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN wa.lacate_expirate(p_acum);
END $f$;
-- deschiderea unui fir de pe server (idempotent pe cheia deschisă: contact + cont + temă; există deja = se întoarce cel existent, nimic suprascris). Concurența
-- (Jakarinos r1 P2-6): contactul e ținut FOR NO KEY UPDATE (serializează deschiderile pe același contact; compatibil cu KEY SHARE-ul FK, r3 P1-1) ȘI inserarea e
-- ON CONFLICT pe indexul parțial + recitire.
CREATE FUNCTION wa.srv_fir_deschide(p_contact_id bigint, p_cont text, p_tema text, p_acord_text text, p_acord_referinta text, p_intrebare text, p_promisiuni text, p_termen timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tema text := nullif(btrim(regexp_replace(coalesce(p_tema, ''), '[[:space:]]+', ' ', 'g')), ''); f record; v_id bigint;
BEGIN
  IF p_contact_id IS NULL OR p_cont IS NULL OR p_cont NOT IN ('owner', 'asistent') OR v_tema IS NULL OR length(v_tema) > 200 OR v_tema ~ '[[:cntrl:]]' THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'contactul, contul si tema (max. 200) sunt obligatorii');
  END IF;
  IF length(coalesce(p_acord_text, '')) > 2000 OR length(coalesce(p_acord_referinta, '')) > 200 OR length(coalesce(p_intrebare, '')) > 2000 OR length(coalesce(p_promisiuni, '')) > 2000 THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'acordul (2000 / 200), intrebarea (2000) sau promisiunile (2000) depasesc lungimea');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.id = p_contact_id AND c.activ FOR NO KEY UPDATE) THEN RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ'); END IF;
  INSERT INTO public.wa_fire (contact_id, cont, tema, acord_text, acord_referinta, intrebare_deschisa, promisiuni, termen_revenire, stare)
  VALUES (p_contact_id, p_cont, v_tema, p_acord_text, p_acord_referinta, p_intrebare, p_promisiuni, p_termen, CASE WHEN nullif(btrim(coalesce(p_intrebare, '')), '') IS NULL THEN 'deschis' ELSE 'asteapta' END)
  ON CONFLICT (contact_id, cont, lower(tema)) WHERE stare <> 'inchis' DO NOTHING
  RETURNING id INTO v_id;
  SELECT * INTO f FROM public.wa_fire x WHERE x.contact_id = p_contact_id AND x.cont = p_cont AND lower(x.tema) = lower(v_tema) AND x.stare <> 'inchis';
  IF NOT FOUND THEN RAISE EXCEPTION 'wa: firul nu s-a putut deschide si nici nu exista' USING ERRCODE = 'WA409'; END IF;
  RETURN jsonb_build_object('ok', true, 'id', f.id, 'existent', v_id IS NULL, 'stare', f.stare, 'versiune', f.versiune);
END $f$;
-- actualizarea unui fir de pe server, CAS pe versiunea văzută (L01): câmpurile permise = intrebare_deschisa, promisiuni, termen_revenire, stare, rezumat_decizii
-- (cheile lipsă rămân neschimbate; o cheie cu null golește). Versiune diferită = CONFLICT (se reciteste firul).
CREATE FUNCTION wa.srv_fir_actualizeaza(p_fir_id bigint, p_versiune integer, p_patch jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE f record; k text; v_stare text;
BEGIN
  IF p_fir_id IS NULL OR p_versiune IS NULL OR p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' OR p_patch = '{}'::jsonb THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'firul, versiunea vazuta si un obiect cu cel putin o cheie sunt obligatorii');
  END IF;
  FOR k IN SELECT jsonb_object_keys(p_patch) LOOP
    IF k NOT IN ('intrebare_deschisa', 'promisiuni', 'termen_revenire', 'stare', 'rezumat_decizii') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'cheie necunoscuta: ' || k); END IF;
    IF jsonb_typeof(p_patch -> k) NOT IN ('string', 'null') THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'valoarea cheii ' || k || ' trebuie sa fie text sau null'); END IF;
  END LOOP;
  v_stare := p_patch ->> 'stare';
  IF p_patch ? 'stare' AND (v_stare IS NULL OR v_stare NOT IN ('deschis', 'asteapta', 'inchis')) THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'starea trebuie sa fie deschis / asteapta / inchis'); END IF;
  IF p_patch ? 'termen_revenire' AND (p_patch ->> 'termen_revenire') IS NOT NULL THEN
    BEGIN PERFORM (p_patch ->> 'termen_revenire')::timestamptz; EXCEPTION WHEN OTHERS THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'termen_revenire invalid'); END;
  END IF;
  SELECT * INTO f FROM public.wa_fire x WHERE x.id = p_fir_id FOR UPDATE;
  IF NOT FOUND THEN RETURN wa.refuz_json('INEXISTENT', 'firul nu exista'); END IF;
  IF f.versiune <> p_versiune THEN RETURN jsonb_build_object('ok', false, 'cod', 'CONFLICT', 'mesaj', 'firul s-a schimbat intre timp (versiunea ' || f.versiune || ')', 'versiune', f.versiune); END IF;
  UPDATE public.wa_fire x
     SET intrebare_deschisa = CASE WHEN p_patch ? 'intrebare_deschisa' THEN p_patch ->> 'intrebare_deschisa' ELSE x.intrebare_deschisa END,
         promisiuni = CASE WHEN p_patch ? 'promisiuni' THEN p_patch ->> 'promisiuni' ELSE x.promisiuni END,
         termen_revenire = CASE WHEN p_patch ? 'termen_revenire' THEN (p_patch ->> 'termen_revenire')::timestamptz ELSE x.termen_revenire END,
         stare = CASE WHEN p_patch ? 'stare' THEN v_stare ELSE x.stare END,
         rezumat_decizii = CASE WHEN p_patch ? 'rezumat_decizii' THEN p_patch ->> 'rezumat_decizii' ELSE x.rezumat_decizii END
   WHERE x.id = f.id;
  SELECT * INTO f FROM public.wa_fire x WHERE x.id = p_fir_id;
  RETURN jsonb_build_object('ok', true, 'id', f.id, 'stare', f.stare, 'versiune', f.versiune);
END $f$;
-- retenția (decizia owner-ului 06.12.2026): la inchis_la + 90 de zile se golesc textul / atașamentul mesajelor firului și textul trimiterilor lui terminale; firul
-- pierde întrebarea și promisiunile (rămân tema, acordul, rezumatul deciziilor). Eligibilitatea mesajelor / trimiterilor se calculează din STAREA firului (închis
-- de peste 90 de zile), nu din „firul deja golit”: un mesaj de jurnal sau o trimitere devenită terminală DUPĂ golirea firului (incert rezolvat mai târziu) se
-- golește la rularea următoare (Jakarinos r1 P1-3). Mesajele fără fir (neprelucrate) și trimiterile terminale fără fir se golesc la 90 de zile de la colectare /
-- ultima schimbare (altfel ar ocoli retenția). Trimiterile incerte / în curs NU se golesc până nu devin terminale. Fără cron aici (propunere separată).
-- Lock-uri (L06): firele FOR NO KEY UPDATE (compatibil cu KEY SHARE-ul verificării FK a unei confirmări concurente — fără ciclu), apoi mesajele, apoi trimiterile.
-- p_acum e pentru probe (NULL = acum). EXECUTE: wa_colector (rularea de pe server) și owner-ul prin RPC.
CREATE FUNCTION wa.curatare_retentie(p_acum timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_acum timestamptz := coalesce(p_acum, now()); v_fire integer; v_mesaje integer; v_trimiteri integer; v_m2 integer; v_t2 integer; v_ids bigint[];
BEGIN
  PERFORM set_config('wa.op', 'retentie', true);
  -- toate firele închise de peste 90 de zile (golite sau nu), ținute FOR NO KEY UPDATE
  SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}'::bigint[]) INTO v_ids
    FROM (SELECT f.id FROM public.wa_fire f WHERE f.stare = 'inchis' AND f.inchis_la + interval '90 days' < v_acum ORDER BY f.id FOR NO KEY UPDATE) x;
  UPDATE public.wa_mesaje m SET text = NULL, atasament_ref = NULL, sters_la = v_acum WHERE m.sters_la IS NULL AND m.fir_id = ANY (v_ids);
  GET DIAGNOSTICS v_mesaje = ROW_COUNT;
  UPDATE public.wa_trimiteri t SET text = NULL, sters_la = v_acum WHERE t.sters_la IS NULL AND t.stare IN ('sent', 'failed') AND t.fir_id = ANY (v_ids);
  GET DIAGNOSTICS v_trimiteri = ROW_COUNT;
  UPDATE public.wa_fire f SET continut_sters_la = v_acum, intrebare_deschisa = NULL, promisiuni = NULL WHERE f.id = ANY (v_ids) AND f.continut_sters_la IS NULL;
  GET DIAGNOSTICS v_fire = ROW_COUNT;
  -- fără fir: mesajele la 90 de zile de la colectare, trimiterile terminale la 90 de zile de la ultima schimbare
  UPDATE public.wa_mesaje m SET text = NULL, atasament_ref = NULL, sters_la = v_acum WHERE m.sters_la IS NULL AND m.fir_id IS NULL AND m.colectat_la + interval '90 days' < v_acum;
  GET DIAGNOSTICS v_m2 = ROW_COUNT;
  UPDATE public.wa_trimiteri t SET text = NULL, sters_la = v_acum WHERE t.sters_la IS NULL AND t.fir_id IS NULL AND t.stare IN ('sent', 'failed') AND t.actualizat_la + interval '90 days' < v_acum;
  GET DIAGNOSTICS v_t2 = ROW_COUNT;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'fire', v_fire, 'mesaje', v_mesaje + v_m2, 'trimiteri', v_trimiteri + v_t2);
END $f$;
CREATE FUNCTION wa.srv_curatare_retentie(p_acum timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  RETURN wa.curatare_retentie(p_acum);
END $f$;

-- ─── 7b. Logica RPC-urilor owner care scriu cu marcajul wa.op (schema wa, EXECUTE DOAR postgres) ─────────────────────────────────────────────────
-- Poarta 0e (scripts/control_0e.sql): nicio funcție din public cu EXECUTE pentru anon / authenticated nu poate conține set_config. Învelișurile publice
-- (secțiunea 8) cer întâi owner-ul (wa_apelant_owner: auth.uid(), altfel 42501) și cheamă funcțiile de mai jos; acestea NU sunt expuse (schema wa nu are USAGE
-- pentru rolurile API, EXECUTE doar postgres — nici wa_colector), recitesc ELE identitatea din auth.uid() prin wa_apelant_owner() (niciun parametru de
-- utilizator, L08) și pun marcajul local al tranzacției (set_config(..., true)) cerut de trigger-ele BEFORE (L07).
-- rezolvarea unei trimiteri incerte DUPĂ ce owner-ul a verificat conversația: sent (cu rândul de jurnal) sau failed
CREATE FUNCTION wa.owner_trimitere_rezolva(p_id bigint, p_stare text, p_nota text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.wa_apelant_owner(); t record; m record; v_nota text := nullif(btrim(coalesce(p_nota, '')), ''); v_mesaj bigint; v_cheie text;
BEGIN
  IF p_id IS NULL OR p_stare IS NULL OR p_stare NOT IN ('sent', 'failed') OR v_nota IS NULL OR length(v_nota) > 500 THEN
    RETURN wa.refuz_json('CERERE_INVALIDA', 'id-ul, starea (sent / failed) si nota (max. 500, obligatorie: ce ai verificat) sunt obligatorii');
  END IF;
  SELECT * INTO t FROM public.wa_trimiteri x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN wa.refuz_json('INEXISTENT', 'trimiterea nu exista'); END IF;
  IF t.stare <> 'incert' THEN RETURN jsonb_build_object('ok', false, 'cod', 'STARE_INVALIDA', 'mesaj', 'doar o trimitere incerta se rezolva (acum: ' || t.stare || ')', 'stare', t.stare); END IF;
  IF p_stare = 'sent' THEN
    -- jurnalul pe cheia sintetică: un mesaj deja existent pe ea e legat DOAR dacă e compatibil (același contact, direcție trimis, același text, firul egal sau
    -- lipsă; Jakarinos r2 P1-1); incompatibil = refuz înaintea oricărei scrieri, iar o cursă după INSERT = excepție (tot anulat)
    v_cheie := 'trimitere:' || t.cheie_idempotenta::text;
    SELECT x.contact_id, x.directie, x.text, x.fir_id INTO m FROM public.wa_mesaje x WHERE x.cont = t.cont AND x.cheie_sursa = v_cheie;
    IF FOUND AND (m.contact_id <> t.contact_id OR m.directie <> 'trimis' OR m.text IS DISTINCT FROM t.text OR (m.fir_id IS NOT NULL AND m.fir_id IS DISTINCT FROM t.fir_id)) THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'JURNAL_INCOMPATIBIL', 'mesaj', 'cheia sintetica a jurnalului e ocupata de un mesaj incompatibil; nimic schimbat', 'cheie_sursa', v_cheie);
    END IF;
    PERFORM set_config('wa.op', 'rezolvare', true);
    INSERT INTO public.wa_mesaje (contact_id, cont, fir_id, directie, tip, ora_mesaj, text, cheie_sursa, colectat_de)
    VALUES (t.contact_id, t.cont, t.fir_id, 'trimis', 'text', coalesce(t.lacat_pana, t.actualizat_la), t.text, v_cheie, 'trimitere')
    ON CONFLICT (cont, cheie_sursa) DO NOTHING
    RETURNING id INTO v_mesaj;
    IF v_mesaj IS NULL THEN
      SELECT x.id INTO v_mesaj FROM public.wa_mesaje x WHERE x.cont = t.cont AND x.cheie_sursa = v_cheie
         AND x.contact_id = t.contact_id AND x.directie = 'trimis' AND x.text IS NOT DISTINCT FROM t.text AND (x.fir_id IS NULL OR x.fir_id IS NOT DISTINCT FROM t.fir_id);
      IF v_mesaj IS NULL THEN RAISE EXCEPTION 'wa: cheia sintetica % e deja folosita de un mesaj incompatibil', v_cheie USING ERRCODE = 'WA409'; END IF;
    END IF;
  END IF;
  PERFORM set_config('wa.op', 'rezolvare', true);
  UPDATE public.wa_trimiteri x
     SET stare = p_stare, rezolvat_de = v_actor, rezolvat_la = now(), rezolvare_nota = v_nota,
         trimis_la = CASE WHEN p_stare = 'sent' THEN coalesce(x.lacat_pana, x.actualizat_la) END, mesaj_id = CASE WHEN p_stare = 'sent' THEN v_mesaj END
   WHERE x.id = t.id;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'id', t.id, 'stare', p_stare, 'mesaj_id', v_mesaj);
END $f$;
-- marcarea unui mesaj primit ca prelucrat (și legarea de fir, o singură dată; firul trebuie să fie al aceluiași contact și cont)
CREATE FUNCTION wa.owner_mesaj_prelucrat(p_id bigint, p_fir_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.wa_apelant_owner(); m record;
BEGIN
  IF p_id IS NULL THEN RETURN wa.refuz_json('CERERE_INVALIDA', 'id-ul mesajului e obligatoriu'); END IF;
  SELECT * INTO m FROM public.wa_mesaje x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN wa.refuz_json('INEXISTENT', 'mesajul nu exista'); END IF;
  IF m.prelucrat_la IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'id', m.id, 'deja', true, 'fir_id', m.fir_id); END IF;
  IF p_fir_id IS NOT NULL AND m.fir_id IS NOT NULL AND m.fir_id <> p_fir_id THEN RETURN wa.refuz_json('FIR_INVALID', 'mesajul e deja legat de alt fir'); END IF;
  IF p_fir_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wa_fire f WHERE f.id = p_fir_id AND f.contact_id = m.contact_id AND f.cont = m.cont) THEN
    RETURN wa.refuz_json('FIR_INVALID', 'firul nu e al aceluiasi contact si cont');
  END IF;
  PERFORM set_config('wa.op', 'prelucrare', true);
  UPDATE public.wa_mesaje x SET prelucrat_la = now(), prelucrat_de = v_actor, fir_id = coalesce(x.fir_id, p_fir_id) WHERE x.id = m.id;
  PERFORM set_config('wa.op', '', true);
  RETURN jsonb_build_object('ok', true, 'id', m.id, 'deja', false, 'fir_id', coalesce(m.fir_id, p_fir_id));
END $f$;

-- ─── 8. RPC-urile owner-ului (public, EXECUTE authenticated; apelantul = auth.uid() owner, altfel 42501) ──────────────────────────────────────
-- punerea în coadă din ecran (chat-ul / executorul de pe server trimite)
CREATE FUNCTION public.wa_owner_trimitere_pune(p_cheie uuid, p_cont text, p_contact_id bigint, p_fir_id bigint, p_text text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.wa_apelant_owner();
BEGIN
  RETURN wa.trimitere_pune_intern(p_cheie, p_cont, p_contact_id, p_fir_id, p_text, 'owner', v_actor);
END $f$;
-- rezolvarea unei trimiteri incerte DUPĂ ce owner-ul a verificat conversația: sent (cu rândul de jurnal) sau failed. Înveliș fără marcaj (poarta 0e: nicio
-- funcție expusă nu conține set_config); logica + marcajul wa.op stau în wa.owner_trimitere_rezolva (schema wa, EXECUTE doar postgres)
CREATE FUNCTION public.wa_owner_trimitere_rezolva(p_id bigint, p_stare text, p_nota text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  PERFORM public.wa_apelant_owner();
  RETURN wa.owner_trimitere_rezolva(p_id, p_stare, p_nota);
END $f$;
-- marcarea unui mesaj primit ca prelucrat (și legarea de fir, o singură dată; firul trebuie să fie al aceluiași contact și cont). Înveliș fără marcaj (poarta 0e);
-- logica + marcajul în wa.owner_mesaj_prelucrat
CREATE FUNCTION public.wa_owner_mesaj_prelucrat(p_id bigint, p_fir_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  PERFORM public.wa_apelant_owner();
  RETURN wa.owner_mesaj_prelucrat(p_id, p_fir_id);
END $f$;
CREATE FUNCTION public.wa_owner_curatare_retentie() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  PERFORM public.wa_apelant_owner();
  RETURN wa.curatare_retentie(NULL);
END $f$;

-- ─── 9. Vederea ecranului (security_invoker: RLS-ul owner al tabelelor; o singură definiție a rezumatului, L19) ───────────────────────────────
CREATE VIEW public.v_wa_fire_rezumat WITH (security_invoker = on) AS
  SELECT f.id, f.contact_id, c.employee_id, c.eticheta_wa, c.activ AS contact_activ, f.cont, f.tema, f.acord_text, f.acord_referinta, f.intrebare_deschisa, f.intrebare_la,
         f.promisiuni, f.termen_revenire, f.stare, f.inchis_la, f.rezumat_decizii, f.continut_sters_la, f.versiune, f.creat_la, f.actualizat_la,
         (SELECT max(m.ora_mesaj) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'trimis') AS ultimul_trimis_la,
         (SELECT max(m.ora_mesaj) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'primit') AS ultimul_primit_la,
         (SELECT count(*) FROM public.wa_mesaje m WHERE m.contact_id = f.contact_id AND m.cont = f.cont AND m.directie = 'primit' AND m.prelucrat_la IS NULL) AS mesaje_neprelucrate,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare = 'incert') AS trimiteri_incerte,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare IN ('queued', 'sending', 'dry_run_ok', 'expediere')) AS trimiteri_in_curs,
         (SELECT count(*) FROM public.wa_trimiteri t WHERE t.fir_id = f.id AND t.stare IN ('sending', 'dry_run_ok', 'expediere') AND t.lacat_pana < now()) AS trimiteri_lacat_expirat,
         (f.stare <> 'inchis' AND f.termen_revenire IS NOT NULL AND f.termen_revenire < now()) AS termen_depasit,
         (f.stare = 'asteapta' AND f.intrebare_la IS NOT NULL AND f.intrebare_la < now() - interval '3 days') AS asteapta_de_mult,
         k.ultima_reusita_la AS colectare_reusita_la, k.gol_semnalat_la AS colectare_gol_la
    FROM public.wa_fire f
    JOIN public.wa_contacte c ON c.id = f.contact_id
    LEFT JOIN public.wa_colectari k ON k.contact_id = f.contact_id AND k.cont = f.cont;
COMMENT ON VIEW public.v_wa_fire_rezumat IS '[WhatsApp] Firul + ultimul trimis / primit, mesaje neprelucrate, trimiteri incerte / în curs / cu lacăt expirat, termen depășit, așteaptă de peste 3 zile, starea colectării (security_invoker: doar owner-ul vede rânduri). 20270209a.';

-- ─── 10. Drepturile și RLS (explicit: privilegiile implicite ale lui postgres în public dau ALL rolurilor API; aici totul se REVOCĂ și se acordă exact) ──
REVOKE ALL ON TABLE public.wa_contacte, public.wa_fire, public.wa_mesaje, public.wa_trimiteri, public.wa_colectari, public.v_wa_fire_rezumat FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.wa_contacte_id_seq, public.wa_fire_id_seq, public.wa_mesaje_id_seq, public.wa_trimiteri_id_seq FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.wa_contacte ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_fire ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_mesaje ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_trimiteri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_colectari ENABLE ROW LEVEL SECURITY;
-- owner-ul citește tot și scrie contactele / firele direct (trigger-ele validează); mesajele / trimiterile / progresul se scriu doar prin funcții
GRANT SELECT ON TABLE public.wa_contacte, public.wa_fire, public.wa_mesaje, public.wa_trimiteri, public.wa_colectari, public.v_wa_fire_rezumat TO authenticated;
GRANT INSERT, UPDATE ON TABLE public.wa_contacte, public.wa_fire TO authenticated;
CREATE POLICY wa_contacte_owner_select ON public.wa_contacte FOR SELECT TO authenticated USING (public.wa_e_owner());
CREATE POLICY wa_contacte_owner_insert ON public.wa_contacte FOR INSERT TO authenticated WITH CHECK (public.wa_e_owner());
CREATE POLICY wa_contacte_owner_update ON public.wa_contacte FOR UPDATE TO authenticated USING (public.wa_e_owner()) WITH CHECK (public.wa_e_owner());
CREATE POLICY wa_fire_owner_select ON public.wa_fire FOR SELECT TO authenticated USING (public.wa_e_owner());
CREATE POLICY wa_fire_owner_insert ON public.wa_fire FOR INSERT TO authenticated WITH CHECK (public.wa_e_owner());
CREATE POLICY wa_fire_owner_update ON public.wa_fire FOR UPDATE TO authenticated USING (public.wa_e_owner()) WITH CHECK (public.wa_e_owner());
CREATE POLICY wa_mesaje_owner_select ON public.wa_mesaje FOR SELECT TO authenticated USING (public.wa_e_owner());
CREATE POLICY wa_trimiteri_owner_select ON public.wa_trimiteri FOR SELECT TO authenticated USING (public.wa_e_owner());
CREATE POLICY wa_colectari_owner_select ON public.wa_colectari FOR SELECT TO authenticated USING (public.wa_e_owner());
-- funcțiile: publicele ajutătoare = EXECUTE authenticated (pure, fără date); gărzile / trigger-ele = nimeni; RPC-urile owner = authenticated; serverul = wa_colector
REVOKE ALL ON FUNCTION public.wa_norm_numar(text), public.wa_text_canonic(text), public.wa_text_hash(text), public.wa_noapte(timestamptz), public.wa_tranzitie_permisa(text, text),
  public.wa_e_owner(), public.wa_apelant_owner(), public.wa_refuz(), public.wa_op(), public.wa_contacte_garda(), public.wa_fire_garda(), public.wa_mesaje_garda(),
  public.wa_trimiteri_garda(), public.wa_colectari_garda(), public.wa_owner_trimitere_pune(uuid, text, bigint, bigint, text), public.wa_owner_trimitere_rezolva(bigint, text, text),
  public.wa_owner_mesaj_prelucrat(bigint, bigint), public.wa_owner_curatare_retentie() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION wa.refuz_json(text, text), wa.srv_lista_alba(), wa.srv_mesaje_scrie(bigint, text, jsonb), wa.srv_colectare_stare(bigint, text, text, boolean, boolean, text),
  wa.trimitere_pune_intern(uuid, text, bigint, bigint, text, text, uuid), wa.srv_trimitere_pune(uuid, text, bigint, bigint, text), wa.srv_trimitere_preia(uuid, text, integer, text, timestamptz),
  wa.srv_trimitere_marcheaza(uuid, integer, text, text, timestamptz, text), wa.lacate_expirate(timestamptz), wa.srv_lacate_expirate(timestamptz),
  wa.srv_fir_deschide(bigint, text, text, text, text, text, text, timestamptz), wa.srv_fir_actualizeaza(bigint, integer, jsonb),
  wa.curatare_retentie(timestamptz), wa.srv_curatare_retentie(timestamptz), wa.owner_trimitere_rezolva(bigint, text, text), wa.owner_mesaj_prelucrat(bigint, bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wa_norm_numar(text), public.wa_text_canonic(text), public.wa_text_hash(text), public.wa_noapte(timestamptz), public.wa_tranzitie_permisa(text, text),
  public.wa_e_owner(), public.wa_owner_trimitere_pune(uuid, text, bigint, bigint, text), public.wa_owner_trimitere_rezolva(bigint, text, text), public.wa_owner_mesaj_prelucrat(bigint, bigint),
  public.wa_owner_curatare_retentie() TO authenticated;
GRANT EXECUTE ON FUNCTION wa.srv_lista_alba(), wa.srv_mesaje_scrie(bigint, text, jsonb), wa.srv_colectare_stare(bigint, text, text, boolean, boolean, text),
  wa.srv_trimitere_pune(uuid, text, bigint, bigint, text), wa.srv_trimitere_preia(uuid, text, integer, text, timestamptz), wa.srv_trimitere_marcheaza(uuid, integer, text, text, timestamptz, text),
  wa.srv_lacate_expirate(timestamptz), wa.srv_fir_deschide(bigint, text, text, text, text, text, text, timestamptz), wa.srv_fir_actualizeaza(bigint, integer, jsonb), wa.srv_curatare_retentie(timestamptz) TO wa_colector;

-- ─── 11. Postcondiții ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text; v_fn text;
  v_fn_public constant text[] := ARRAY['wa_norm_numar', 'wa_text_canonic', 'wa_text_hash', 'wa_noapte', 'wa_tranzitie_permisa', 'wa_e_owner', 'wa_apelant_owner', 'wa_refuz', 'wa_op',
                                       'wa_contacte_garda', 'wa_fire_garda', 'wa_mesaje_garda', 'wa_trimiteri_garda', 'wa_colectari_garda',
                                       'wa_owner_trimitere_pune', 'wa_owner_trimitere_rezolva', 'wa_owner_mesaj_prelucrat', 'wa_owner_curatare_retentie'];
  v_fn_wa constant text[] := ARRAY['refuz_json', 'srv_lista_alba', 'srv_mesaje_scrie', 'srv_colectare_stare', 'trimitere_pune_intern', 'srv_trimitere_pune', 'srv_trimitere_preia',
                                   'srv_trimitere_marcheaza', 'lacate_expirate', 'srv_lacate_expirate', 'srv_fir_deschide', 'srv_fir_actualizeaza', 'curatare_retentie', 'srv_curatare_retentie',
                                   'owner_trimitere_rezolva', 'owner_mesaj_prelucrat'];
BEGIN
  -- rolul: LOGIN, NOINHERIT, NOBYPASSRLS, fără CREATEROLE / CREATEDB / SUPER / REPLICATION, limita de conexiuni, cele 2 setări; rolul nu e membru nicăieri;
  -- membrii lui: niciunul (creator superuser) SAU EXACT apartenența implicită a creatorului NOSUPERUSER (PG ≥ 16: ADMIN OPTION, INHERIT FALSE, SET FALSE, grantor superuser)
  IF NOT EXISTS (SELECT 1 FROM pg_roles ro WHERE ro.rolname = 'wa_colector' AND ro.rolcanlogin AND NOT ro.rolinherit AND NOT ro.rolbypassrls AND NOT ro.rolsuper AND NOT ro.rolcreaterole
                   AND NOT ro.rolcreatedb AND NOT ro.rolreplication AND ro.rolconnlimit = 3 AND ro.rolvaliduntil IS NULL
                   -- toate setările rolului din pg_db_role_setting (globale '*' și pe fiecare bază): EXACT cele două globale, nimic pe o bază (Jakarinos r3 P2-2)
                   AND coalesce((SELECT string_agg(CASE WHEN s.setdatabase = 0 THEN '*' ELSE coalesce((SELECT d.datname::text FROM pg_database d WHERE d.oid = s.setdatabase), '?' || s.setdatabase) END
                                                   || '=' || (SELECT string_agg(c, ';' ORDER BY c) FROM unnest(s.setconfig) c), '|' ORDER BY s.setdatabase)
                                   FROM pg_db_role_setting s WHERE s.setrole = ro.oid), '-') = '*=idle_in_transaction_session_timeout=30s;statement_timeout=20s')
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = 'wa_colector'::regrole)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole
                 AND NOT (m.member = to_regrole(current_user)::oid AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option
                          AND EXISTS (SELECT 1 FROM pg_roles g WHERE g.oid = m.grantor AND g.rolsuper)))
     OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole) > 1
     OR ((SELECT count(*) FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole) = 1) <> ((SELECT NOT rolsuper FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION '20270209a: postconditie: rolul wa_colector (atribute / setari / apartenente: doar ADMIN-ul implicit al creatorului NOSUPERUSER e acceptat)';
  END IF;
  -- schema wa: a lui postgres, ACL exact (postgres tot, wa_colector USAGE); rolul n-are nimic pe public în afara USAGE-ului implicit al lui PUBLIC
  IF NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = 'wa' AND pg_get_userbyid(n.nspowner) = 'postgres'
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) e) a) = 'postgres:CREATE, postgres:USAGE, wa_colector:USAGE')
     OR has_schema_privilege('wa_colector', 'public', 'CREATE') OR has_schema_privilege('wa_colector', 'auth', 'USAGE') THEN
    RAISE EXCEPTION '20270209a: postconditie: schema wa (proprietar / ACL) sau drepturi ale rolului pe public / auth';
  END IF;
  -- tabelele: RLS pornit (fără FORCE), proprietar postgres, ACL EXACT, fără drepturi pe coloane, secvențele fără drepturi pentru API / rol
  FOR r IN SELECT * FROM (VALUES
      ('wa_contacte', 'authenticated:INSERT, authenticated:SELECT, authenticated:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 3),
      ('wa_fire', 'authenticated:INSERT, authenticated:SELECT, authenticated:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 3),
      ('wa_mesaje', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 1),
      ('wa_trimiteri', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 1),
      ('wa_colectari', 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 1)
    ) v(t, acl, npol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a) = r.acl)
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> r.npol
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND (p.polroles <> ARRAY['authenticated'::regrole::oid] OR NOT p.polpermissive
                    OR coalesce(pg_get_expr(p.polqual, p.polrelid), 'wa_e_owner()') <> 'wa_e_owner()' OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), 'wa_e_owner()') <> 'wa_e_owner()'))
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
       OR has_table_privilege('wa_colector', to_regclass('public.' || r.t), 'SELECT') OR has_table_privilege('anon', to_regclass('public.' || r.t), 'SELECT')
       OR has_table_privilege('service_role', to_regclass('public.' || r.t), 'SELECT') THEN
      RAISE EXCEPTION '20270209a: postconditie: tabelul % (RLS / proprietar / ACL exact / politici owner / drepturi pe coloane)', r.t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'wa\_%'
               AND (has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                    OR has_sequence_privilege('wa_colector', s.oid, 'USAGE'))) THEN
    RAISE EXCEPTION '20270209a: postconditie: secventele wa_* au drepturi pentru rolurile API / rol';
  END IF;
  -- politicile: exact cele 9, pe nume și comandă
  IF (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text, ',' ORDER BY c.relname, p.polname COLLATE "C") FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'wa\_%')
     IS DISTINCT FROM 'wa_colectari.wa_colectari_owner_select:r,wa_contacte.wa_contacte_owner_insert:a,wa_contacte.wa_contacte_owner_select:r,wa_contacte.wa_contacte_owner_update:w,'
       || 'wa_fire.wa_fire_owner_insert:a,wa_fire.wa_fire_owner_select:r,wa_fire.wa_fire_owner_update:w,wa_mesaje.wa_mesaje_owner_select:r,wa_trimiteri.wa_trimiteri_owner_select:r' THEN
    RAISE EXCEPTION '20270209a: postconditie: politicile wa_* nu sunt exact cele 9 livrate';
  END IF;
  -- trigger-ele: exact cele 15 (gardă BEFORE INSERT OR UPDATE pe fiecare tabel, refuz DELETE pe rând, refuz TRUNCATE pe instrucțiune), active, fără WHEN;
  -- inventarul = TOATE trigger-ele proprii ale celor 5 tabele (oricum s-ar numi) + orice trg_wa_* de oriunde (Jakarinos r3 P2-3); fiecare comparat pe DEFINIȚIA
  -- COMPLETĂ deparsată (pg_get_triggerdef: momentul, evenimentele, UPDATE OF <coloane>, nivelul, WHEN, funcția, argumentele) + starea activării (Jakarinos r4 P2);
  -- search_path fixat ca deparsarea (numele funcției) să nu depindă de sesiune
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ' | ' ORDER BY tg.tgname COLLATE "C")
        FROM pg_trigger tg WHERE NOT tg.tgisinternal
         AND (tg.tgname LIKE 'trg\_wa\_%' OR tg.tgrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('wa_contacte', 'wa_fire', 'wa_mesaje', 'wa_trimiteri', 'wa_colectari'))))
     IS DISTINCT FROM 'trg_wa_colectari_fara_stergere:O:CREATE TRIGGER trg_wa_colectari_fara_stergere BEFORE DELETE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_colectari_fara_truncate:O:CREATE TRIGGER trg_wa_colectari_fara_truncate BEFORE TRUNCATE ON public.wa_colectari FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_colectari_garda:O:CREATE TRIGGER trg_wa_colectari_garda BEFORE INSERT OR UPDATE ON public.wa_colectari FOR EACH ROW EXECUTE FUNCTION wa_colectari_garda()'
       || ' | trg_wa_contacte_fara_stergere:O:CREATE TRIGGER trg_wa_contacte_fara_stergere BEFORE DELETE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_contacte_fara_truncate:O:CREATE TRIGGER trg_wa_contacte_fara_truncate BEFORE TRUNCATE ON public.wa_contacte FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_contacte_garda:O:CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION wa_contacte_garda()'
       || ' | trg_wa_fire_fara_stergere:O:CREATE TRIGGER trg_wa_fire_fara_stergere BEFORE DELETE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_fire_fara_truncate:O:CREATE TRIGGER trg_wa_fire_fara_truncate BEFORE TRUNCATE ON public.wa_fire FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_fire_garda:O:CREATE TRIGGER trg_wa_fire_garda BEFORE INSERT OR UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION wa_fire_garda()'
       || ' | trg_wa_mesaje_fara_stergere:O:CREATE TRIGGER trg_wa_mesaje_fara_stergere BEFORE DELETE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_mesaje_fara_truncate:O:CREATE TRIGGER trg_wa_mesaje_fara_truncate BEFORE TRUNCATE ON public.wa_mesaje FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_mesaje_garda:O:CREATE TRIGGER trg_wa_mesaje_garda BEFORE INSERT OR UPDATE ON public.wa_mesaje FOR EACH ROW EXECUTE FUNCTION wa_mesaje_garda()'
       || ' | trg_wa_trimiteri_fara_stergere:O:CREATE TRIGGER trg_wa_trimiteri_fara_stergere BEFORE DELETE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_trimiteri_fara_truncate:O:CREATE TRIGGER trg_wa_trimiteri_fara_truncate BEFORE TRUNCATE ON public.wa_trimiteri FOR EACH STATEMENT EXECUTE FUNCTION wa_refuz()'
       || ' | trg_wa_trimiteri_garda:O:CREATE TRIGGER trg_wa_trimiteri_garda BEFORE INSERT OR UPDATE ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION wa_trimiteri_garda()' THEN
    RAISE EXCEPTION '20270209a: postconditie: trigger-ele wa_* nu sunt exact cele 15 livrate';
  END IF;
  -- funcțiile: inventar EXACT în public (wa_*) și în schema wa; fiecare: proprietar postgres, search_path fixat, limbaj / DEFINER / volatilitate / ACL EXACT; fără EXECUTE pentru anon /
  -- service_role / PUBLIC; nimic dinamic (EXECUTE) și nimic izo_ / sud_ în corpuri; chemările în afara pg_catalog = auth.uid() + funcțiile proprii
  SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") INTO v_fn FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%';
  IF v_fn IS DISTINCT FROM (SELECT string_agg(x, ',' ORDER BY x COLLATE "C") FROM unnest(v_fn_public) x)
     OR (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace)
        IS DISTINCT FROM (SELECT string_agg(x, ',' ORDER BY x COLLATE "C") FROM unnest(v_fn_wa) x)
     OR (SELECT count(*) FROM pg_proc p WHERE (p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') OR p.pronamespace = 'wa'::regnamespace) <> 34 THEN
    RAISE EXCEPTION '20270209a: postconditie: inventarul functiilor wa (public: % / wa: %)', coalesce(v_fn, '-'), coalesce((SELECT string_agg(p.proname::text, ',') FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace), '-');
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.wa_norm_numar(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_text_canonic(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_text_hash(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_noapte(timestamp with time zone)', 'sql', false, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_tranzitie_permisa(text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_e_owner()', 'sql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_apelant_owner()', 'plpgsql', true, 's', 'postgres:EXECUTE'),
      ('public.wa_refuz()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_op()', 'sql', false, 's', 'postgres:EXECUTE'),
      ('public.wa_contacte_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_fire_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_mesaje_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_trimiteri_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_colectari_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.wa_owner_trimitere_pune(uuid, text, bigint, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_owner_trimitere_rezolva(bigint, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_owner_mesaj_prelucrat(bigint, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.wa_owner_curatare_retentie()', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('wa.refuz_json(text, text)', 'sql', false, 'i', 'postgres:EXECUTE'),
      ('wa.srv_lista_alba()', 'plpgsql', true, 's', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_mesaje_scrie(bigint, text, jsonb)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_colectare_stare(bigint, text, text, boolean, boolean, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.lacate_expirate(timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('wa.srv_lacate_expirate(timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.trimitere_pune_intern(uuid, text, bigint, bigint, text, text, uuid)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('wa.srv_trimitere_pune(uuid, text, bigint, bigint, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_trimitere_preia(uuid, text, integer, text, timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_trimitere_marcheaza(uuid, integer, text, text, timestamp with time zone, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_fir_deschide(bigint, text, text, text, text, text, text, timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.srv_fir_actualizeaza(bigint, integer, jsonb)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.curatare_retentie(timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('wa.srv_curatare_retentie(timestamp with time zone)', 'plpgsql', true, 'v', 'postgres:EXECUTE, wa_colector:EXECUTE'),
      ('wa.owner_trimitere_rezolva(bigint, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('wa.owner_mesaj_prelucrat(bigint, bigint)', 'plpgsql', true, 'v', 'postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil AND p.prokind::text = 'f'
                      AND NOT p.proisstrict AND NOT p.proleakproof AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270209a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE ((p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_fn_public)) OR p.pronamespace = 'wa'::regnamespace)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname = ANY (v_fn_public)) AND NOT (p2.pronamespace = 'wa'::regnamespace AND p2.proname = ANY (v_fn_wa));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE ((p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_fn_public)) OR p.pronamespace = 'wa'::regnamespace)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270209a: postconditie: functiile wa cheama in afara auth.uid() si a lor sau au cod dinamic / nume Izometrie: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- poarta 0e (scripts/control_0e.sql, rulată de runner DUPĂ COMMIT) verificată AICI, înainte de COMMIT, pe funcțiile migrării: nicio funcție wa_* din public
  -- executabilă de anon / authenticated nu conține set_config / request.jwt / session_authorization / SET ROLE / execute (marcajul wa.op se pune doar în
  -- funcțiile NEEXPUSE din schema wa); altfel migrarea s-ar comite și livrarea ar rămâne neîncheiată (cod 30)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%'
               AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
               AND p.prosrc ~* 'set_config|request[[:space:]]*[.][[:space:]]*jwt|session[_[:space:]]+authorization|[[:<:]](set|reset)[[:>:]][[:space:]]+((local|session)[[:space:]]+)?role[[:>:]]|[[:<:]]execute[[:>:]]') THEN
    RAISE EXCEPTION '20270209a: postconditie: o functie wa_* expusa (anon / authenticated) contine set_config / request.jwt / session_authorization / SET ROLE / execute (poarta 0e)';
  END IF;
  -- vederea: security_invoker, proprietar postgres, SELECT doar authenticated; indexurile și constrângerile EXACT (nume)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_wa_fire_rezumat') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND c.reloptions::text[] = ARRAY['security_invoker=on']
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                       = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename LIKE 'wa\_%')
        IS DISTINCT FROM 'wa_colectari_pk,wa_contacte_employee_idx,wa_contacte_numar_uq,wa_contacte_pkey,wa_fire_contact_idx,wa_fire_deschis_uq,wa_fire_pkey,wa_fire_termen_idx,'
          || 'wa_mesaje_cheie_uq,wa_mesaje_contact_idx,wa_mesaje_fir_idx,wa_mesaje_neprelucrate_idx,wa_mesaje_pkey,wa_trimiteri_cheie_uq,wa_trimiteri_contact_idx,wa_trimiteri_fir_idx,wa_trimiteri_pkey,wa_trimiteri_stare_idx'
     OR NOT EXISTS (SELECT 1 FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid WHERE c.relname = 'wa_fire_deschis_uq' AND x.indisunique AND pg_get_expr(x.indpred, x.indrelid) = '(stare <> ''inchis''::text)')
     OR (SELECT count(*) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relname LIKE 'wa\_%' AND k.contype = 'f') <> 8 THEN
    RAISE EXCEPTION '20270209a: postconditie: vederea / indexurile / cheile straine wa_*';
  END IF;
  -- tabelele noi sunt goale; vecinii (employees / profiles) neatinși: politici, trigger-e proprii, drepturi, număr de rânduri
  IF (SELECT count(*) FROM public.wa_contacte) + (SELECT count(*) FROM public.wa_fire) + (SELECT count(*) FROM public.wa_mesaje) + (SELECT count(*) FROM public.wa_trimiteri) + (SELECT count(*) FROM public.wa_colectari) <> 0 THEN
    RAISE EXCEPTION '20270209a: postconditie: tabelele noi nu sunt goale';
  END IF;
  IF (SELECT md5(coalesce(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
     || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles')), '-')
     || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('employees', 'profiles'))
     IS DISTINCT FROM current_setting('gazpet.wa_vecini')
     OR (SELECT count(*) FROM public.employees)::text || ':' || (SELECT count(*) FROM public.profiles)::text IS DISTINCT FROM current_setting('gazpet.wa_vecini_n') THEN
    RAISE EXCEPTION '20270209a: postconditie: employees / profiles s-au schimbat (politici / trigger-e / drepturi / randuri)';
  END IF;
  -- proba de fum, fără scrieri: ajutătoarele pure și garda de server (postgres e acceptat; rolurile API nu au EXECUTE)
  IF public.wa_norm_numar('+40 (712) 345-678') IS DISTINCT FROM '40712345678' OR public.wa_norm_numar('0712345678') IS DISTINCT FROM '40712345678'
     OR public.wa_norm_numar('0040712345678') IS DISTINCT FROM '40712345678' OR public.wa_norm_numar('12345') IS NOT NULL
     OR public.wa_text_hash(E'a\r\nb  \n') IS DISTINCT FROM public.wa_text_hash(E'a\nb')
     OR NOT public.wa_noapte('2026-12-06T21:30:00Z'::timestamptz) OR public.wa_noapte('2026-12-06T05:30:00Z'::timestamptz)
     OR NOT public.wa_tranzitie_permisa('queued', 'sending') OR public.wa_tranzitie_permisa('sent', 'queued') OR public.wa_tranzitie_permisa('queued', 'sent')
     OR public.wa_tranzitie_permisa('dry_run_ok', 'sent') OR NOT public.wa_tranzitie_permisa('expediere', 'sent') OR public.wa_tranzitie_permisa('expediere', 'sending') THEN
    RAISE EXCEPTION '20270209a: postconditie: ajutatoarele (numar / hash / noapte / tranzitii) nu dau valorile asteptate';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270209a_wa_continuitate:' || txid_current() THEN
    RAISE EXCEPTION '20270209a: garda final invalida';
  END IF;
  RAISE NOTICE '20270209a: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelelor tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
