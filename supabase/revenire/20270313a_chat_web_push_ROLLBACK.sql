-- Revenire pentru 20270313a_chat_web_push (NU e migrare; o ruleaza runner-ul ca versiune separata, doar cu acordul owner-ului).
-- Reface EXACT forma lasata de 20270312a: scoate jobul cron chat_push_plasa, trigger-ul tg_chat_push_mesaj_nou, cele 15 functii push si cele
-- 3 tabele (coada, setari, abonamente). Edge-ul chat-push se retrage / opreste separat (fara el, nimic nu mai trimite; cu el, nu mai are coada).
-- Refuza (nimic schimbat): fara marcajul runner-ului; migrarea neaplicata; orice deriva fata de forma livrata (amprenta salvata la aplicare);
--   date scrise dupa aplicare (L14): orice abonament, setare sau rand in coada. Ca sa revii dupa folosire: intai stergerea abonamentelor si
--   setarilor (DML separat, cu acordul owner-ului), apoi revenirea.
-- Dupa: amprenta chat-ului (20270312a) = exact cea salvata de 20270312a ("dupa"); portile Izometrie verzi (ritualul complet).
-- L06: aceeasi ordine ca migrarea: chat_messages -> chat_push_abonamente -> chat_push_setari -> chat_push_coada (lock-urile INAINTEA verificarilor).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270313a_chat_web_push_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270313a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270313a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270313a revenire: necesita READ COMMITTED';
  END IF;
  IF to_regclass('public.chat_push_coada') IS NULL OR to_regclass('public.chat_push_abonamente') IS NULL OR to_regclass('public.chat_push_setari') IS NULL THEN
    RAISE EXCEPTION '20270313a revenire: migrarea nu e aplicata - nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.chat_messages IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.chat_push_abonamente, public.chat_push_setari, public.chat_push_coada IN ACCESS EXCLUSIVE MODE;

-- >>> PIESE_CHAT v1 (copie exacta din 20270312a; testul static o compara)
-- Forma obiectelor chat-ului, fara drepturi / proprietari (necunoscute din export): coloane, constrangeri, indecsi, trigger-e, politici
-- (3 tabele + storage chat_imagini*), corpurile functiilor chat-ului (md5 fara CR, limbaj, DEFINER, volatilitate, configuratie), vederea,
-- bucket-ul. Spatiile albe din expresii sunt comprimate.
CREATE OR REPLACE FUNCTION pg_temp.chat_web_piese() RETURNS jsonb LANGUAGE sql STABLE AS $piese$
  SELECT jsonb_build_object(
    'coloane', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attname)
                  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                 WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                   AND a.attnum > 0 AND NOT a.attisdropped),
    'constrangeri', (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
                       FROM pg_constraint k WHERE k.conrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)),
    'indecsi', (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
                  WHERE i.indrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) x),
    'triggere', (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text, t.tgname)
                   FROM pg_trigger t WHERE t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                    AND NOT t.tgisinternal),
    'politici', (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), '[[:space:]]+', ' ', 'g') || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), '[[:space:]]+', ' ', 'g'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname)
                   FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                      OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 12) = 'chat_imagini')),
    'functii', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || l.lanname || ':' || p.prosecdef::text || ':'
                   || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-'), ',' ORDER BY p.oid::regprocedure::text)
                  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                 WHERE p.pronamespace = 'public'::regnamespace
                   AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    'vedere', (SELECT md5(regexp_replace(pg_get_viewdef(c.oid), '[[:space:]]+', ' ', 'g')) || ' # ' || coalesce(array_to_string(c.reloptions, ';'), '-')
                 FROM pg_class c WHERE c.oid = 'public.v_chat_list'::regclass),
    'bucket', (SELECT b.id || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':' || coalesce(b.allowed_mime_types::text, '-')
                 FROM storage.buckets b WHERE b.id = 'chat-imagini'))
$piese$;
-- <<< PIESE_CHAT v1

-- >>> AMPRENTA_CHAT v2 (copie exacta din 20270312a; testul static o compara)
-- Piesele + drepturile si proprietarii (tabele, vedere, secvente, coloane, functii) + definitiile COMPLETE ale functiilor chat-ului (md5 al
-- pg_get_functiondef: antetul intreg - COST, STRICT, ROWS, PARALLEL etc. -, nu doar corpul din piese): md5-ul de dinainte si cel de dupa
-- raman in comentariul lui fn_chat_creeaza; revenirea cere starea "dupa" (fara deriva, nici de antet) si reface EXACT starea "inainte".
CREATE OR REPLACE FUNCTION pg_temp.chat_web_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10), pg_temp.chat_web_piese()::text,
    (SELECT string_agg(c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
             || c.relforcerowsecurity::text || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a) y), '-'),
             ',' ORDER BY c.oid::regclass::text)
       FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
                                       'public.v_chat_list'::regclass, 'public.internal_chats_id_seq'::regclass, 'public.chat_members_id_seq'::regclass,
                                       'public.chat_messages_id_seq'::regclass)),
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || coalesce(nullif(a.attacl::text, '{}'), '-'), ',' ORDER BY c.relname, a.attname)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.v_chat_list'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) y), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins')))))
$amprenta$;
-- <<< AMPRENTA_CHAT v2

-- >>> AMPRENTA_PUSH v1 (identic in migrare si in revenire)
-- Obiectele acestei migrari: coloanele, constrangerile, indecsii, politicile, RLS-ul, proprietarii si drepturile celor 3 tabele si ale
-- secventelor lor, drepturile pe coloane, trigger-ul de pe chat_messages, definitiile COMPLETE (pg_get_functiondef) + proprietarul + ACL-ul
-- functiilor fn_chat_push_* / trg_chat_push_*, jobul cron. Salvata la aplicare in comentariul tabelului chat_push_coada; revenirea o cere.
CREATE OR REPLACE FUNCTION pg_temp.chat_push_amprenta() RETURNS text LANGUAGE plpgsql STABLE AS $amprenta_push$
DECLARE v_cron text;
BEGIN
  -- cron.job citit dinamic: fara pg_cron (proba locala fara extensie) nu pica la planificare
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE $q$SELECT coalesce(string_agg(j.jobname || ':' || j.schedule || ':' || j.command || ':' || j.username || ':' || j.active::text, ',' ORDER BY j.jobname), '-')
                 FROM cron.job j WHERE j.jobname LIKE 'chat_push%'$q$ INTO v_cron;
  END IF;
  RETURN md5(concat_ws(chr(10),
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
             || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(nullif(a.attacl::text, '{}'), '-'), ',' ORDER BY c.relname, a.attname)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid))
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
             || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po JOIN pg_class c ON c.oid = po.polrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':'
             || coalesce(array_to_string(c.reloptions, ';'), '-') || ':'
             || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a) y), '-'),
             ',' ORDER BY c.relname)
       FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname ~ '^chat_push_(abonamente|setari|coada)(_id_seq)?$'),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname)
       FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND t.tgname LIKE 'tg_chat_push%'),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
             || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) y), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)'),
    coalesce(v_cron, 'fara_pg_cron')));
END $amprenta_push$;
-- <<< AMPRENTA_PUSH v1

DO $pre$
DECLARE v_coment text; v_312a text; v_push text; v_n integer;
BEGIN
  v_coment := obj_description('public.chat_push_coada'::regclass, 'pg_class');
  IF v_coment IS NULL OR v_coment !~ '^chat_push_20270313a amprenta_312a=[0-9a-f]{32} amprenta_push=[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270313a revenire: comentariul amprentei lipseste - nimic schimbat';
  END IF;
  v_312a := substring(v_coment FROM ' amprenta_312a=([0-9a-f]{32}) ');
  v_push := substring(v_coment FROM ' amprenta_push=([0-9a-f]{32})$');
  IF pg_temp.chat_push_amprenta() IS DISTINCT FROM v_push THEN
    RAISE EXCEPTION '20270313a revenire: obiectele push s-au schimbat dupa aplicare (deriva) - nimic schimbat';
  END IF;
  -- amprenta salvata de 20270312a (in comentariul lui fn_chat_creeaza) trebuie sa fie cea pe care o refacem
  IF substring(obj_description('public.fn_chat_creeaza(text,text,text,uuid[])'::regprocedure, 'pg_proc') FROM ' amprenta_dupa=([0-9a-f]{32})$')
       IS DISTINCT FROM v_312a THEN
    RAISE EXCEPTION '20270313a revenire: amprenta 20270312a din comentariu nu se potriveste - nimic schimbat';
  END IF;
  -- L14: date scrise dupa aplicare = refuz
  SELECT (SELECT count(*) FROM public.chat_push_abonamente) + (SELECT count(*) FROM public.chat_push_setari) + (SELECT count(*) FROM public.chat_push_coada)
    INTO v_n;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270313a revenire: exista % randuri in abonamente / setari / coada (date scrise dupa aplicare) - nimic schimbat', v_n;
  END IF;
  EXECUTE $q$SELECT count(*)::integer FROM cron.job WHERE jobname LIKE 'chat_push%'$q$ INTO v_n;
  IF v_n <> 1 THEN
    RAISE EXCEPTION '20270313a revenire: jobul cron chat_push_plasa lipseste sau sunt mai multe - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.chat_push_312a', v_312a, true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270313a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

SELECT cron.unschedule('chat_push_plasa');
DROP TRIGGER tg_chat_push_mesaj_nou ON public.chat_messages;
DROP FUNCTION public.trg_chat_push_mesaj_nou();
DROP FUNCTION public.fn_chat_push_plasa();
DROP FUNCTION public.fn_chat_push_rezultate(uuid, jsonb);
DROP FUNCTION public.fn_chat_push_verifica(uuid, bigint, text);
DROP FUNCTION public.fn_chat_push_preia(uuid, integer, text);
DROP FUNCTION public.fn_chat_push_motiv(bigint, text);
DROP FUNCTION public.fn_chat_push_proba(text);
DROP FUNCTION public.fn_chat_push_proba_expirat(bigint, timestamptz);
DROP FUNCTION public.fn_chat_push_setari(boolean);
DROP FUNCTION public.fn_chat_push_aboneaza(text, text, text, text);
DROP FUNCTION public.fn_chat_push_cheama(text);
DROP FUNCTION public.fn_chat_push_continut(bigint, uuid);
DROP FUNCTION public.fn_chat_push_necitite(uuid);
DROP FUNCTION public.fn_chat_push_prenume(text);
DROP FUNCTION public.fn_chat_push_destinatar(bigint, uuid, uuid);
DROP TABLE public.chat_push_coada;
DROP TABLE public.chat_push_setari;
DROP TABLE public.chat_push_abonamente;

DO $post$
DECLARE v_n integer;
BEGIN
  IF to_regclass('public.chat_push_abonamente') IS NOT NULL OR to_regclass('public.chat_push_setari') IS NOT NULL OR to_regclass('public.chat_push_coada') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND t.tgname LIKE 'tg_chat_push%') THEN
    RAISE EXCEPTION '20270313a revenire post: au ramas obiecte push';
  END IF;
  EXECUTE $q$SELECT count(*)::integer FROM cron.job WHERE jobname LIKE 'chat_push%'$q$ INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270313a revenire post: jobul cron a ramas';
  END IF;
  -- chat-ul: exact forma lasata de 20270312a
  IF pg_temp.chat_web_amprenta() IS DISTINCT FROM current_setting('gazpet.chat_push_312a', true) THEN
    RAISE EXCEPTION '20270313a revenire post: chat-ul nu e exact in forma 20270312a';
  END IF;
  PERFORM set_config('gazpet.chat_push_312a', '', true);
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270313a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chat_push_amprenta();
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
