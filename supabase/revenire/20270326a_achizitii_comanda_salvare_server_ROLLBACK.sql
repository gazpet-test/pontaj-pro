-- REVENIRE 20270326a_achizitii_comanda_salvare_server. Versiunea 20270326100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate functia public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text), pune la loc public.fn_cfl_prag_aprobare() = corpul scris de
--   20270325a, verbatim (md5 fara CR = 08d6c52eff15a1e659bf248ad9cf63ba), prin CREATE OR REPLACE (acelasi oid, aceleasi drepturi, acelasi trigger)
--   si CHECK-ul jurnalului intentiilor (comenzi_furnizor_intentii_rpc_check) = textul 20270110a, DACA jurnalul nu are inca randuri 'fn_cf_salveaza';
--   daca are (functia a fost folosita), CHECK-ul ramane extins (randurile de jurnal sunt istoric si nu se sterg: garda 20270110a refuza DELETE)
--   si se spune in NOTICE - un nume in plus in CHECK nu permite nimic (functia nu mai exista).
-- Refuza daca: obiectele NU sunt exact cele livrate de 20270326a (corp, atribute, DEFINER, proprietar, search_path, drepturi, definitia
--   trigger-ului, CHECK-ul jurnalului): o schimbare facuta intre timp nu se rescrie orb; functia noua are alti dependenti (pg_depend).
-- Datele NU se ating: comenzile salvate prin functie raman cum sunt (sunt date normale ale comenzii).
-- Ordinea lock-urilor (L06): LOCK TABLE comenzi_furnizor_linii SHARE ROW EXCLUSIVE, apoi jurnalul ACCESS EXCLUSIVE (lock_timeout 2 s), apoi catalogul.
-- IZO_PORTI: neatins - doar Achizitii; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326a_achizitii_comanda_salvare_server_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270326a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270326a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270326a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.comenzi_furnizor_linii IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.comenzi_furnizor_intentii IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR al corpurilor livrate de 20270326a; scripts/achizitii/20270326a_corpuri.mjs)
  c_salveaza CONSTANT text := '37ee706966658496d92fa86f8d0e75c2';
  c_prag_nou CONSTANT text := 'a280cfae320f1bc02bd2ba336ccfa050';
  -- C_REV sfarsit
  c_atr_salveaza CONSTANT text := 'p_cheie uuid, p_comanda_id bigint, p_versiune timestamp with time zone, p_antet jsonb, p_linii jsonb, p_mod text DEFAULT ''salveaza''::text|jsonb|f|u|f|100|0';
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  c_check_nou CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text, ''fn_cf_salveaza''::text])))';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_j CONSTANT oid := 'public.comenzi_furnizor_intentii'::regclass;
  v_s oid := to_regprocedure('public.fn_cf_salveaza(uuid, bigint, timestamp with time zone, jsonb, jsonb, text)');
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
  v_n bigint;
BEGIN
  IF v_s IS NULL OR v_prag IS NULL THEN
    RAISE EXCEPTION '20270326a revenire: obiectele livrate de 20270326a lipsesc; nimic schimbat';
  END IF;
  -- exact functia livrata (corp, atribute, drepturi), fara alti dependenti; o singura functie cu acest nume
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_s AND md5(replace(p.prosrc, chr(13), '')) = c_salveaza AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset AND p.pronargs = 6
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_salveaza)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_salveaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_s) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = v_s AND d.deptype = 'n') THEN
    RAISE EXCEPTION '20270326a revenire: fn_cf_salveaza nu e cea livrata de 20270326a sau are dependenti; nimic schimbat';
  END IF;
  -- exact plasa pragului livrata (corpul nou, atributele, drepturile, trigger-ul ei, un singur trigger)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_prag AND md5(replace(p.prosrc, chr(13), '')) = c_prag_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype AND NOT p.proisstrict AND p.pronargs = 0
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cfl_prag_aprobare') <> 1
     OR (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_prag) q) IS DISTINCT FROM 'postgres|EXECUTE'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                      AND t.tgtype = 21 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0 AND (SELECT count(*) FROM unnest(t.tgattr)) = 3
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_prag) <> 1 THEN
    RAISE EXCEPTION '20270326a revenire: fn_cfl_prag_aprobare nu e cea livrata de 20270326a (corp / atribute / drepturi / trigger); nimic schimbat';
  END IF;
  -- exact CHECK-ul livrat pe jurnal
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check') IS DISTINCT FROM c_check_nou THEN
    RAISE EXCEPTION '20270326a revenire: CHECK-ul jurnalului intentiilor nu e cel livrat de 20270326a; nimic schimbat';
  END IF;
  SELECT count(*) INTO v_n FROM public.comenzi_furnizor_intentii i WHERE i.rpc = 'fn_cf_salveaza';
  PERFORM set_config('gazpet.f326r_jurnal', v_n::text, true);
  IF v_n > 0 THEN
    RAISE NOTICE '20270326a revenire: jurnalul intentiilor are % randuri fn_cf_salveaza (istoric, nu se sterg): CHECK-ul ramane extins cu acest nume', v_n;
  END IF;
  -- fotografia INAINTE: oid-ul pragului, restul functiilor din public, trigger-ele / politicile / drepturile / celelalte constrangeri ale celor trei tabele
  PERFORM set_config('gazpet.f326r_prag_oid', v_prag::text, true);
  PERFORM set_config('gazpet.f326r_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_prag, v_s)), true);
  PERFORM set_config('gazpet.f326r_tab', (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid AND NOT (c.oid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check')),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_cf, v_cfl, v_j)), true);
END $pre$;

-- 1. functia de salvare pleaca
DROP FUNCTION public.fn_cf_salveaza(uuid, bigint, timestamptz, jsonb, jsonb, text);

-- 2. plasa pragului = corpul 20270325a, verbatim (acelasi oid, aceleasi drepturi si trigger)
CREATE OR REPLACE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_cf public.comenzi_furnizor; v_lei boolean; v_delta numeric; v_total numeric; v_lei_total numeric;
BEGIN
  -- cat adauga ACEST rand la totalul comenzii lui (in moneda ei): linie noua / mutata aici = tot randul; altfel diferenta fata de randul vechi
  v_delta := coalesce(NEW.cantitate, 0) * coalesce(NEW.pret_unitar, 0)
             - (CASE WHEN TG_OP = 'UPDATE' AND OLD.comanda_furnizor_id = NEW.comanda_furnizor_id THEN coalesce(OLD.cantitate, 0) * coalesce(OLD.pret_unitar, 0) ELSE 0 END);
  IF v_delta <= 0 THEN
    RETURN NULL;
  END IF;
  SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = NEW.comanda_furnizor_id FOR NO KEY UPDATE NOWAIT;
  IF NOT FOUND OR v_cf.status NOT IN ('emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc') OR coalesce(v_cf.fara_formular, false) THEN
    RETURN NULL;
  END IF;
  -- totalul comenzii (in moneda ei) DUPA intreaga scriere: toate randurile instructiunii sunt deja in tabel (AFTER)
  v_total := coalesce((SELECT sum(coalesce(l.cantitate, 0) * coalesce(l.pret_unitar, 0)) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = v_cf.id), 0);
  v_lei := upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI');
  IF NOT v_lei AND v_cf.curs_ron IS NULL THEN
    RAISE EXCEPTION 'CF_CURS_LIPSA: comanda % e emisa in % fara curs; completati cursul pe comanda inainte de a mari reperele',
      coalesce(v_cf.numar_comanda, '?'), coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta') USING ERRCODE = 'P0001';
  END IF;
  v_lei_total := v_total * (CASE WHEN v_lei THEN 1 ELSE v_cf.curs_ron END);
  IF v_lei_total >= 2500
     AND NOT (EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id)
              AND NOT EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.status IS DISTINCT FROM 'aprobat')) THEN
    RAISE EXCEPTION 'CF_PRAG_APROBARE: comanda % ajunge la % lei prin repere, peste pragul de 2500 lei, fara aprobare; retrageti comanda in draft sau trimiteti-o la aprobare',
      coalesce(v_cf.numar_comanda, '?'), trim_scale(round(v_lei_total, 2))::text USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;

-- 3. CHECK-ul jurnalului = textul 20270110a, daca nu exista randuri fn_cf_salveaza
DO $chk$ BEGIN
  IF current_setting('gazpet.f326r_jurnal', true) = '0' THEN
    ALTER TABLE public.comenzi_furnizor_intentii DROP CONSTRAINT comenzi_furnizor_intentii_rpc_check;
    ALTER TABLE public.comenzi_furnizor_intentii ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IN ('fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza',
      'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie'));
  END IF;
END $chk$;

DO $post$
DECLARE
  c_prag_azi CONSTANT text := '08d6c52eff15a1e659bf248ad9cf63ba';
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  c_check_azi CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text])))';
  c_check_nou CONSTANT text := 'CHECK ((rpc = ANY (ARRAY[''fn_cf_receptie_adauga''::text, ''fn_cf_intra_stoc''::text, ''fn_cf_retur_inregistreaza''::text, ''fn_cf_retur_anuleaza''::text, ''fn_cf_retur_inchide_fara_inlocuire''::text, ''fn_cf_reconciliaza_linie''::text, ''fn_cf_salveaza''::text])))';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_j CONSTANT oid := 'public.comenzi_furnizor_intentii'::regclass;
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_salveaza') THEN
    RAISE EXCEPTION '20270326a revenire post: fn_cf_salveaza inca exista';
  END IF;
  IF v_prag IS NULL OR v_prag::text IS DISTINCT FROM current_setting('gazpet.f326r_prag_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_prag AND md5(replace(p.prosrc, chr(13), '')) = c_prag_azi AND p.prosecdef AND p.provolatile = 'v'
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND NOT p.proisstrict)
     OR (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_prag) q) IS DISTINCT FROM 'postgres|EXECUTE'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                      AND t.tgtype = 21 AND t.tgenabled = 'O' AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag) THEN
    RAISE EXCEPTION '20270326a revenire post: fn_cfl_prag_aprobare nu are corpul 20270325a / atributele / trigger-ul de dinainte';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check')
     IS DISTINCT FROM (CASE WHEN current_setting('gazpet.f326r_jurnal', true) = '0' THEN c_check_azi ELSE c_check_nou END) THEN
    RAISE EXCEPTION '20270326a revenire post: CHECK-ul jurnalului nu e cel asteptat';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_prag) IS DISTINCT FROM current_setting('gazpet.f326r_alte', true) THEN
    RAISE EXCEPTION '20270326a revenire post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid AND NOT (c.oid = v_j AND k.conname = 'comenzi_furnizor_intentii_rpc_check')),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_cf, v_cfl, v_j)) IS DISTINCT FROM current_setting('gazpet.f326r_tab', true) THEN
    RAISE EXCEPTION '20270326a revenire post: politicile / trigger-ele / drepturile / constrangerile comenzii, liniilor sau jurnalului s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326a_achizitii_comanda_salvare_server_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270326a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f326r_prag_oid', '', true);
  PERFORM set_config('gazpet.f326r_alte', '', true);
  PERFORM set_config('gazpet.f326r_tab', '', true);
  PERFORM set_config('gazpet.f326r_jurnal', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
