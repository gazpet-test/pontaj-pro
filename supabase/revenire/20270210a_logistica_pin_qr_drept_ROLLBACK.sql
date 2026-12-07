-- Revenire 20270210a_logistica_pin_qr_drept. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a lui Răzvan (supabase/revenire/README.md).
-- Scoate EXACT ce a creat migrarea: fn_pin_qr_lista(), fn_pin_qr_scrie(bigint, text, text, text, boolean), fn_pin_qr_drept(boolean), indexul
--   employees_qr_pin_activ_uq și cheia de modul pin_qr_soferi (rândul exact scris de migrare); readuce corpul 20261117a al gărzii
--   fn_employees_pii_write_guard VERBATIM (CREATE OR REPLACE: proprietarul, drepturile și triggerele rămân). Starea trebuie să fie EXACT cea lăsată de
--   migrare (detaliul complet al celor 3 funcții + corpul gărzii + indexul + rândul cheii); altă stare = refuz, nimic schimbat.
-- REFUZĂ dacă dreptul a fost acordat cuiva (rânduri pin_qr_soferi în user_module_access): ștergerea cheii ar șterge în cascadă și dreptul, fără urmă.
--   Retragerea dreptului = pas separat al coordonatorului (preview → „da” Răzvan → apply), apoi revenirea.
-- PIN-urile scrise prin RPC între aplicare și revenire RĂMÂN (date ale utilizatorilor, nu obiecte ale migrării). După revenire, ecranul nou primește
--   „funcția nu există” (PGRST202) și revine la calea de azi (owner / date personale).
-- LIVRAREA = prin runner, ca migrarea, DOAR cu plafon (comanda exactă):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270210a_logistica_pin_qr_drept_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270210120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Ordinea lock-urilor (L06), aceeași ca la migrare: 1. employees SHARE ROW EXCLUSIVE NOWAIT (static, înaintea verificărilor; DROP INDEX ia apoi
--   ACCESS EXCLUSIVE pe același tabel, în aceeași tranzacție); 2. rândul cheii din app_modules FOR UPDATE NOWAIT (o acordare concurentă a dreptului
--   ia FOR KEY SHARE pe el prin cheia străină, deci după acest lock nu mai poate apărea niciun drept nou); sub ambele: starea EXACTĂ, „niciun drept
--   acordat”, DROP / DELETE, garda readusă, postcondiția. Ocupat = 55P03, nimic schimbat.
-- IZO_PORTI: neatins — readuce corpul 20261117a al gărzii employees și scoate obiectele fn_pin_qr_* / indexul / cheia; nimic izo_* / executie_*.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_pin_qr_drept_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270210a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270210a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270210a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14); static, pe o linie ────────────────────────────────────────────────────────────────────────
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea EXACTĂ lăsată de migrare, sub lock; rândul cheii blocat; niciun drept acordat ───────────────────────────────────────────────────────
DO $stare$
DECLARE r record; v_are jsonb; v_rau text;
BEGIN
  PERFORM 1 FROM public.app_modules WHERE key = 'pin_qr_soferi' FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION '20270210a revenire: cheia pin_qr_soferi lipseste (migrarea nu e aplicata); nimic schimbat'; END IF;
  IF (SELECT count(*) FROM public.app_modules WHERE key = 'pin_qr_soferi') <> 1
     OR NOT EXISTS (SELECT 1 FROM public.app_modules WHERE key = 'pin_qr_soferi'
                      -- >>> RAND CHEIE 20270210a (același text în INSERT-ul și în postcondițiile migrării)
                      AND parent_key IS NULL AND name = 'PIN-uri QR șoferi' AND icon = '🔑' AND is_active AND NOT show_on_homepage
                      AND description = 'Logistica → QR & Reconciliere → PIN-uri șoferi: vede (viewer) sau setează / activează / dezactivează (editor / admin) PIN-urile QR. Fără alte date personale. 20270210a.'
                      -- <<< RAND CHEIE 20270210a
                   ) THEN
    RAISE EXCEPTION '20270210a revenire: rândul cheii pin_qr_soferi nu e cel scris de migrare; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_module_access WHERE module = 'pin_qr_soferi') THEN
    RAISE EXCEPTION '20270210a revenire: dreptul pin_qr_soferi e acordat (user_module_access); retragerea lui e un pas separat, cu acordul owner-ului; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_pin\_qr\_%') <> 3
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_employees_pii_write_guard') <> 1 THEN
    RAISE EXCEPTION '20270210a revenire: alte functii fn_pin_qr_ / supraincarcari decat cele lasate de migrare; nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270210a (detaliul „după” al migrării; calculat de proba PGlite)
      ('public.fn_pin_qr_drept(boolean)', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'postgres:EXECUTE', 'corp_md5', 'f2201c36bd1710ca37b1f77a6f6fff9a')),
      ('public.fn_pin_qr_lista()', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(id bigint, name text, functie text, activ boolean, qr_pin text, qr_pin_active boolean, qr_pin_creat_la timestamp with time zone)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5d5040ca52e6c860078ebe697dc3166f')),
      ('public.fn_pin_qr_scrie(bigint, text, text, text, boolean)', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp; gazpet.pin_qr_scriere=fn_pin_qr_scrie', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '85113431bc407d5cf894567c84a9779f')),
      ('public.fn_employees_pii_write_guard()', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '52c80a77981a501b11c388a7962528e8'))
      -- <<< DETALII 20270210a
    ) v(semn, livrat) LOOP
    IF to_regprocedure(r.semn) IS NULL THEN RAISE EXCEPTION '20270210a revenire: % lipseste; nimic schimbat', r.semn; END IF;
    SELECT jsonb_build_object(
             'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
             'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
             'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
             'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                      SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                             || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
             'corp_md5', md5(replace(p.prosrc, chr(13), '')))
      INTO v_are
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure(r.semn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270210a revenire: starea nu e cea lasata de migrare (%): %; nimic schimbat', r.semn, v_rau;
    END IF;
  END LOOP;
  -- >>> TRIGGERE GARDA 20261117a (același bloc în verificarea de stare și în postcondițiile migrării)
  -- EXACT cele 2 triggere din 20261117a care cheamă garda: nume, tabel, moment + evenimente (tgtype), active ('O'), fără WHEN / constrângere / amânare,
  -- argumentele exacte ('addressed' / niciunul) și coloanele UPDATE OF exacte (după nume); niciun alt trigger nu cheamă garda
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()')) <> 2
     OR (SELECT count(*) FROM pg_trigger t
          WHERE t.tgrelid = 'public.employees'::regclass AND t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()') AND NOT t.tgisinternal
            AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgconstraint = 0 AND NOT t.tgdeferrable AND NOT t.tginitdeferred
            AND ((t.tgname = 'trg_employees_zz_pii_write_personal' AND t.tgtype = 19 AND t.tgnargs = 1 AND encode(t.tgargs, 'hex') = '61646472657373656400'
                  AND ARRAY(SELECT a.attname::text COLLATE "C" FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k ORDER BY 1)
                      = ARRAY['adresa', 'cnp', 'data_nasterii', 'email', 'iban', 'observatii_hr', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la', 'telefon']
                  AND cardinality(t.tgattr::int2[]) = 10)
              OR (t.tgname = 'trg_employees_zz_pii_write' AND t.tgtype = 23 AND t.tgnargs = 0 AND cardinality(t.tgattr::int2[]) = 0))) <> 2 THEN
    RAISE EXCEPTION '20270210a: triggerele garzii de date personale nu sunt exact cele din 20261117a; nimic schimbat';
  END IF;
  -- <<< TRIGGERE GARDA 20261117a
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.employees_qr_pin_activ_uq') AND i.indisunique
                   AND i.indrelid = 'public.employees'::regclass
                   AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active')
     OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = to_regclass('public.employees_qr_pin_activ_uq')) THEN
    RAISE EXCEPTION '20270210a revenire: indexul employees_qr_pin_activ_uq nu e cel lasat de migrare (sau o constrangere il foloseste); nimic schimbat';
  END IF;
  RAISE NOTICE '20270210a revenire: starea lasata de migrare, exacta; niciun drept acordat';
END $stare$;

-- ─── 2. Scoaterea: RPC-urile, garda readusă (corpul 20261117a VERBATIM), indexul, regula, cheia ─────────────────────────────────────────────────
DROP FUNCTION public.fn_pin_qr_lista();
DROP FUNCTION public.fn_pin_qr_scrie(bigint, text, text, text, boolean);
-- >>> GARDA 20261117a (copiată identic din supabase/migrations/20261117a_employees_pii.sql)
CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $epi_write_guard$
DECLARE personal boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  personal := EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND (p.is_owner IS TRUE OR p.can_access_personal_data IS TRUE));
  IF TG_OP='INSERT' THEN
    -- false implicit/explicit ramane exceptia aprobata la INSERT.
    IF (NEW.cnp IS NOT NULL OR NEW.iban IS NOT NULL OR NEW.adresa IS NOT NULL OR NEW.data_nasterii IS NOT NULL OR NEW.telefon IS NOT NULL OR NEW.email IS NOT NULL OR NEW.observatii_hr IS NOT NULL OR NEW.qr_pin IS NOT NULL OR NEW.qr_pin_active IS TRUE OR NEW.qr_pin_creat_la IS NOT NULL) AND NOT personal THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
  ELSIF TG_NARGS>0 THEN
    -- Refuz independent de valoarea veche sau noua: inchide oracolul PIN/CNP/IBAN.
    IF NOT personal THEN RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501'; END IF;
  ELSE
    IF ROW(NEW.cnp,NEW.iban,NEW.adresa,NEW.data_nasterii,NEW.telefon,NEW.email,NEW.observatii_hr,NEW.qr_pin,NEW.qr_pin_active,NEW.qr_pin_creat_la) IS DISTINCT FROM ROW(OLD.cnp,OLD.iban,OLD.adresa,OLD.data_nasterii,OLD.telefon,OLD.email,OLD.observatii_hr,OLD.qr_pin,OLD.qr_pin_active,OLD.qr_pin_creat_la) AND NOT personal THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
    -- RLS Magazie permite numai marimi; nu extinde scrierea publica pentru gestionari.
    IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid()
      AND (p.is_owner IS TRUE OR p.can_modify_employees IS TRUE))
      AND (to_jsonb(NEW)-ARRAY['marime_incaltaminte','marime_imbracaminte'])
        IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['marime_incaltaminte','marime_imbracaminte']) THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $epi_write_guard$;
-- <<< GARDA 20261117a
DROP INDEX public.employees_qr_pin_activ_uq;
DROP FUNCTION public.fn_pin_qr_drept(boolean);
DELETE FROM public.app_modules WHERE key = 'pin_qr_soferi';

-- ─── 3. Postcondiții: garda = 20261117a (corp, proprietăți, drepturi, triggere); nimic din 20270210a rămas ──────────────────────────────────────
DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_employees_pii_write_guard()') AND l.lanname = 'plpgsql' AND p.prosecdef AND p.provolatile = 'v'
                    AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                    AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                    AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    -- >>> AMPRENTA-CORP garda 20261117a
                    AND md5(replace(p.prosrc, chr(13), '')) = '8c75a84f69b4386a6690b54d596f84b4'
                    -- <<< AMPRENTA-CORP garda 20261117a
                 )
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()') AND NOT t.tgisinternal) <> 2 THEN
    RAISE EXCEPTION '20270210a revenire post: garda nu e cea din 20261117a';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_pin\_qr\_%')
     OR to_regclass('public.employees_qr_pin_activ_uq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.app_modules WHERE key = 'pin_qr_soferi') THEN
    RAISE EXCEPTION '20270210a revenire post: au ramas obiecte 20270210a';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_pin_qr_drept_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270210a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270210a revenire: gata la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
