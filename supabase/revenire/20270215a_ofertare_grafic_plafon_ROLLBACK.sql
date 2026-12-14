-- Revenire 20270215a_ofertare_grafic_plafon. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Readuce EXACT starea livrată de 20270214a: implicitul plafon_usd = 25, constrângerile ofertare_grafic_coada_plafon_ck (> 0 și ≤ 100) și
--   ofertare_grafic_apeluri_rezervat_ck (> 0 și ≤ 5), corpurile ofertare_grafic_porneste / ofertare_grafic_w_rezerva identice octet cu octet cu cele din
--   20270214a (CREATE OR REPLACE: proprietarul, drepturile, comentariul rămân; verificate în postcondiții). Nu atinge nimic altceva.
-- Pe date NU refuză, intenționat: rândurile scrise sub 20270215a au plafon_usd ≤ 5 și rezervat_usd ≤ 2, deci încap în limitele vechi (≤ 100 / ≤ 5);
--   constrângerile vechi se re-validează oricum la ADD CONSTRAINT. Nicio dată nu e scrisă sau ștearsă.
-- Refuz (nimic schimbat): starea nu e EXACT cea livrată de 20270215a (corpurile + pg_get_functiondef ale celor două funcții, DEFINER, calea, proprietarul,
--   drepturile; definițiile celor două constrângeri; implicitul 5): o migrare ulterioară se revine întâi ea.
-- IZO_PORTI: neatins — revenirea atinge doar ofertare_grafic_coada / ofertare_grafic_apeluri și funcțiile porneste / w_rezerva; nimic izo_* / executie_* / storage.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270215a_ofertare_grafic_plafon_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270215120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe ofertare_grafic_coada, apoi pe ofertare_grafic_apeluri (ordinea din RPC-uri), ÎNAINTEA verificărilor de stare;
--   ocupat = 55P03 imediat, nimic schimbat (se reîncearcă).
-- Probe: scripts/pglite/test_ofertare_grafic_plafon_local.mjs (aplicare → revenire → starea 20270214a EXACT → reaplicare; refuzurile).
DO $pre$
DECLARE v_plafon text; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270215a_ofertare_grafic_plafon_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270215a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270215a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270215a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270215a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270215a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ofertare_grafic_coada') IS NULL OR to_regclass('public.ofertare_grafic_apeluri') IS NULL THEN
    RAISE EXCEPTION '20270215a revenire: tabelele ofertare_grafic_coada / ofertare_grafic_apeluri lipsesc; nimic schimbat';
  END IF;
  -- cele două funcții = EXACT cele livrate de 20270215a (altfel: nu e aplicată, sau o migrare ulterioară le-a schimbat)
  FOR r IN SELECT * FROM (VALUES
      -- >>> AMPRENTE 20270215a (md5 al corpurilor din migrare; pg_get_functiondef calculat pe PGlite; scripts/pglite/test_ofertare_grafic_plafon_local.mjs)
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', '2831165d716167e9ce4f43a54e3fa2df', '143c8c10a135b97a177bf1bed7260bc7', 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', '43e240fc27306fc8390f68c54e52b9cf', 'c1de2c3cae9227efb1e456eab669f82a', 'anon:EXECUTE,postgres:EXECUTE')
      -- <<< AMPRENTE 20270215a
    ) v(f, corp_md5, def_md5, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5
                        AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = r.def_md5 AND p.prosecdef
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN
      RAISE EXCEPTION '20270215a revenire: functia % nu e cea livrata de 20270215a (corp / definitie / DEFINER / cale / proprietar / drepturi); nimic schimbat', r.f;
    END IF;
  END LOOP;
END $pre$;

LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (5)::numeric)))') <> 1
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_apeluri'::regclass AND k.conname = 'ofertare_grafic_apeluri_rezervat_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (2)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270215a revenire: constrangerile de plafon nu sunt cele livrate de 20270215a (plafon_usd <= 5, rezervat_usd <= 2); nimic schimbat';
  END IF;
  IF (SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '5' THEN
    RAISE EXCEPTION '20270215a revenire: implicitul plafon_usd nu e cel livrat de 20270215a (5); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.grafic_plafon_vecini_rev', (
    -- >>> VECINI 20270215a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND k.conname NOT IN ('ofertare_grafic_coada_plafon_ck', 'ofertare_grafic_apeluri_rezervat_ck')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                                           || CASE WHEN c.relname = 'ofertare_grafic_coada' AND a.attname = 'plafon_usd' THEN 'PLAFON' ELSE coalesce(pg_get_expr(d.adbin, d.adrelid), '-') END,
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                           AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')
                           AND p.proname NOT IN ('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva')), ''))
    -- <<< VECINI 20270215a
    ), true);
END $stare$;

ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 25;
ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;
ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 100);
ALTER TABLE public.ofertare_grafic_apeluri DROP CONSTRAINT ofertare_grafic_apeluri_rezervat_ck;
ALTER TABLE public.ofertare_grafic_apeluri ADD CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 5);

-- corpurile din 20270214a, octet cu octet
CREATE OR REPLACE FUNCTION public.ofertare_grafic_porneste(p_licitatie_id bigint, p_mod text DEFAULT 'depunere', p_plafon_usd numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_id bigint; r record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Graficul automat: pornirea cere un utilizator autentificat' USING ERRCODE = '42501'; END IF;
  IF public.fn_are_acces_ofertare() IS NOT TRUE THEN RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ofertare_licitatii l WHERE l.id = p_licitatie_id) THEN
    RAISE EXCEPTION 'Graficul automat: licitația nu există' USING ERRCODE = 'PT404';
  END IF;
  IF public.fn_ofertare_poate_cheltui(p_licitatie_id, v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat costă — îl pornește doar ownerul sau un responsabil al licitației numit de owner / un admin Ofertare.' USING ERRCODE = '42501';
  END IF;
  IF p_mod IS NULL OR p_mod NOT IN ('schita', 'lucru', 'depunere') THEN
    RAISE EXCEPTION 'Graficul automat: mod necunoscut (schita / lucru / depunere)' USING ERRCODE = '22023';
  END IF;
  IF p_plafon_usd IS NOT NULL THEN
    IF coalesce((SELECT pr.is_owner FROM public.profiles pr WHERE pr.id = v_uid), false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Graficul automat: plafonul de cost diferit de cel implicit îl stabilește doar ownerul' USING ERRCODE = '42501';
    END IF;
    IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 100 AND p_plafon_usd = round(p_plafon_usd, 2)) THEN
      RAISE EXCEPTION 'Graficul automat: plafonul trebuie să fie între 0,01 și 100 $, cu cel mult două zecimale' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod, plafon_usd)
  VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 25))
  ON CONFLICT (licitatie_id) WHERE stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final') DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT q.id, q.stare, q.mod INTO r FROM public.ofertare_grafic_coada q
     WHERE q.licitatie_id = p_licitatie_id AND q.stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Graficul automat: cererea vie s-a închis chiar acum — reîncearcă' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('id', r.id, 'existent', true, 'stare', r.stare, 'mod', r.mod);
  END IF;
  RETURN jsonb_build_object('id', v_id, 'existent', false, 'stare', 'in_coada', 'mod', p_mod);
END $f$;

CREATE OR REPLACE FUNCTION public.ofertare_grafic_w_rezerva(p_secret text, p_coada_id bigint, p_preluare uuid, p_cheie uuid, p_suma numeric, p_model text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; a record; v_id bigint;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL OR p_preluare IS NULL OR p_suma IS NULL OR NOT (p_suma > 0 AND p_suma <= 5 AND p_suma = round(p_suma, 6))
     OR p_model IS NULL OR p_model !~ '^[a-z0-9][a-z0-9.-]{2,79}$' THEN
    RAISE EXCEPTION 'Graficul automat: rezervare invalidă (cheie, sumă între 0 și 5 $ cu cel mult 6 zecimale, model)' USING ERRCODE = '22023';
  END IF;
  -- ordinea lock-urilor: cererea, apoi apelul
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409'; END IF;
  SELECT * INTO a FROM public.ofertare_grafic_apeluri WHERE cheie = p_cheie;
  IF FOUND THEN
    IF a.coada_id = p_coada_id AND a.preluare_id = p_preluare AND a.rezervat_usd = p_suma AND a.model = p_model THEN
      -- aceeași intenție reluată (răspunsul primei încercări s-a pierdut): permisiunea de apel se dă din nou DOAR dacă cererea e încă a acestei preluări,
      -- în „genereaza”, iar rezervarea e încă deschisă; altfel {ok: false} — workerul n-a primit „ok” deci n-a chemat API-ul și decontează rezervarea cu 0
      IF a.stare IS DISTINCT FROM 'deschis' OR c.preluare_id IS DISTINCT FROM p_preluare OR c.stare IS DISTINCT FROM 'genereaza' THEN
        RETURN jsonb_build_object('ok', false, 'deja', true, 'motiv', 'preluare', 'apel_id', a.id, 'stare', a.stare);
      END IF;
      -- runda 2 P1-3: și reluarea dă voie la apel doar cu poarta pe cheltuială trecută ACUM (aceeași regulă ca o rezervare nouă)
      IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN
        UPDATE public.ofertare_grafic_coada
           SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
               nota = 'Refuzat: cine a cerut graficul nu mai trece poarta pe cheltuială (owner / responsabil numit de owner sau de un admin Ofertare).'
         WHERE id = c.id;
        RETURN jsonb_build_object('ok', false, 'deja', true, 'motiv', 'poarta', 'apel_id', a.id, 'stare', a.stare);
      END IF;
      RETURN jsonb_build_object('ok', true, 'deja', true, 'apel_id', a.id, 'stare', a.stare);
    END IF;
    RAISE EXCEPTION 'Graficul automat: cheia apelului e deja folosită pentru alt apel' USING ERRCODE = '22023';
  END IF;
  IF c.preluare_id IS DISTINCT FROM p_preluare OR c.stare <> 'genereaza' THEN
    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';
  END IF;
  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN
    UPDATE public.ofertare_grafic_coada
       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
           nota = 'Refuzat: cine a cerut graficul nu mai trece poarta pe cheltuială (owner / responsabil numit de owner sau de un admin Ofertare).'
     WHERE id = c.id;
    RETURN jsonb_build_object('ok', false, 'motiv', 'poarta');
  END IF;
  IF c.cost_necunoscut THEN RETURN jsonb_build_object('ok', false, 'motiv', 'cost_necunoscut'); END IF;
  IF c.cost_usd + c.rezervat_usd + p_suma > c.plafon_usd THEN
    UPDATE public.ofertare_grafic_coada
       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
           nota = format('Oprită: plafonul de cost al cererii (%s $) ar fi depășit (consumat %s $, rezervat %s $, apelul următor până la %s $).',
                         c.plafon_usd, round(c.cost_usd, 4), round(c.rezervat_usd, 4), round(p_suma, 4))
     WHERE id = c.id;
    RETURN jsonb_build_object('ok', false, 'motiv', 'plafon');
  END IF;
  INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd)
  VALUES (c.id, p_cheie, p_preluare, c.iteratie, p_model, p_suma) RETURNING id INTO v_id;
  UPDATE public.ofertare_grafic_coada SET rezervat_usd = rezervat_usd + p_suma, actualizat_la = now() WHERE id = c.id;
  RETURN jsonb_build_object('ok', true, 'apel_id', v_id);
END $f$;

DO $post$
DECLARE r record;
BEGIN
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (100)::numeric)))') <> 1
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_apeluri'::regclass AND k.conname = 'ofertare_grafic_apeluri_rezervat_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (5)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270215a revenire: postconditie constrangeri (starea 20270214a: plafon_usd <= 100, rezervat_usd <= 5)';
  END IF;
  IF (SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '25' THEN
    RAISE EXCEPTION '20270215a revenire: postconditie implicitul plafon_usd (25)';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> DEPENDENTE 20270215a (starea 20270214a; scripts/pglite/test_ofertare_grafic_plafon_local.mjs le verifică pe text și pe catalog)
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', 'ofertare_grafic_porneste', '01b801347b1bb39cc6d099a7096c37f9', '2dd350ca167b30fb6bf286d2ace07cc0',
       'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', 'ofertare_grafic_w_rezerva', '0f5c1407252daaaca6b5471005dc889b', '44e30af02199443aa2141aef6197d78d',
       'anon:EXECUTE,postgres:EXECUTE')
      -- <<< DEPENDENTE 20270215a
    ) v(f, nume, corp_md5, def_md5, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5
                        AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = r.def_md5 AND p.prosecdef
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl)
       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 THEN
      RAISE EXCEPTION '20270215a revenire: postconditie functie % (starea 20270214a: corp / definitie / DEFINER / cale / proprietar / drepturi)', r.f;
    END IF;
  END LOOP;
  IF (
    -- >>> VECINI 20270215a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND k.conname NOT IN ('ofertare_grafic_coada_plafon_ck', 'ofertare_grafic_apeluri_rezervat_ck')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                                           || CASE WHEN c.relname = 'ofertare_grafic_coada' AND a.attname = 'plafon_usd' THEN 'PLAFON' ELSE coalesce(pg_get_expr(d.adbin, d.adrelid), '-') END,
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                           AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')
                           AND p.proname NOT IN ('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva')), ''))
    -- <<< VECINI 20270215a
    ) IS DISTINCT FROM current_setting('gazpet.grafic_plafon_vecini_rev', true) THEN
    RAISE EXCEPTION '20270215a revenire: postconditie vecini (constrangeri / coloane / politici / triggere / drepturi / celelalte functii ofertare_grafic_*)';
  END IF;
END $post$;
