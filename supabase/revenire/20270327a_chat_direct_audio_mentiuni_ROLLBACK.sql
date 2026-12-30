-- Version 20270327100001. NEAPLICAT. Revenirea migrarii 20270327a (Chat Web Gazpet, etapa 3: conversatii in doi, audio, mentiuni). Runner:
--   scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 (fara amprenta globala). Acelasi plafon si acelasi motiv ca migrarea (portile
--   Izometrie PRE + POST + pasul "dupa" al runner-ului + 5 stampile); peste = nimic schimbat. Verificarea "inainte" a portilor se face
--   inaintea lock-urilor; lock-urile sunt NOWAIT (o scriere in curs = refuz imediat, se reia).
-- Ce face (o tranzactie, deschisa de runner):
--   * lock-urile in ordinea migrarii (chat_messages -> chat_members -> internal_chats -> chat_documente), apoi storage.objects (SHARE: nicio
--     incarcare cat verifica) si chat_directe; toate NOWAIT: o scriere in curs = refuz curat, se reia;
--   * PRE: migrarea e aplicata si EXACT in forma livrata: amprentele 12a / 13a / 14a si a tabelului chat_directe = cele scrise de migrare
--     ("dupa") in comentariul lui chat_directe (orice deriva = refuz, nimic schimbat);
--   * L14 (dupa lock): refuza daca exista conversatii in doi, documente audio / vocale sau fisiere audio in bucket-ul chat-documente - date
--     scrise dupa aplicare, pe care revenirea le-ar pierde sau le-ar lasa fara regula (decizie separata);
--   * reface: politicile (expresiile EXACTE de dinainte), cele 10 functii rescrise (r2: + fn_is_chat_member / fn_is_chat_admin) (definitia salvata la aplicare, octet cu octet, verificata cu
--     md5 + proprietar + drepturi), bucket-ul (cele 14 tipuri); scoate: trigger-ele, functiile noi, coloanele vocal / durata_s, chat_directe;
--   * POST: amprentele 12a / 13a / 14a = cele de DINAINTEA migrarii (deci revenirile lor gasesc iar exact forma salvata de ele); datele neatinse;
--     stampilele Izometrie calculate.
-- Ordinea revenirilor: 20270327a -> 20270314a -> 20270313a -> 20270312a (13a si 14a intre ele in orice ordine). Revenirile 13a / 14a / 12a
--   REFUZA cat 20270327a e aplicata (amprentele lor nu mai sunt "dupa").
-- Dupa revenire ecranul nu mai gaseste fn_chat_direct_deschide / fn_chatdoc_trimite_vocal (optiunile apar indisponibile).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde).
DO $garda$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270327a_chat_direct_audio_mentiuni_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270327a revenire: garda start invalida';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270327a revenire: PLAFON_TRANZACTIE lipsa: % (cerut 15000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270327a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270327a revenire: necesita READ COMMITTED';
  END IF;
  IF to_regclass('public.chat_directe') IS NULL THEN
    RAISE EXCEPTION '20270327a revenire: migrarea nu e aplicata (chat_directe lipseste) - nimic schimbat';
  END IF;
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md), inaintea lock-urilor (r2); POST-ul, sub lock, e poarta reala
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN
    RAISE EXCEPTION '20270327a revenire: lipseste fn_izo_porti_lipsa() - nimic schimbat';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270327a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.chat_messages, public.chat_members, public.internal_chats IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.chat_documente IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE storage.objects IN SHARE MODE NOWAIT;
LOCK TABLE public.chat_directe IN ACCESS EXCLUSIVE MODE NOWAIT;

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

-- >>> AMPRENTA_PUSH v1 (copie exacta din 20270313a; testul static o compara)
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

-- >>> AMPRENTA_DOC v1 (copie exacta din 20270314a; testul static o compara)
-- Forma completa a obiectelor acestei migrari + dependentele lor: tabelul (coloane, identitate, implicite, ACL pe coloane, constrangeri,
-- indecsi, trigger-e, RLS, proprietar, ACL), secventa, politicile (pe tabel si chat_documente* pe storage.objects), functiile fn_chatdoc_*
-- (definitia completa, proprietar, ACL), bucket-ul chat-documente, definitiile complete ale functiilor chemate (fn_is_chat_member,
-- fn_is_app_owner) si forma coloanelor chat_messages pe care se sprijina FK-ul. Obiectele lipsa = NULL (amprenta "inainte").
CREATE OR REPLACE FUNCTION pg_temp.chatdoc_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = to_regclass('public.chat_documente') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname)
       FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid = to_regclass('public.chat_documente')) x),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname)
       FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(array_to_string(c.reloptions, ';'), '-'), ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.oid IN (to_regclass('public.chat_documente'), to_regclass('public.chat_documente_id_seq'))),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
                   ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po WHERE po.polrelid = to_regclass('public.chat_documente')
          OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 14) = 'chat_documente')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_'),
    (SELECT b.id || ':' || b.name || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':'
            || coalesce(b.allowed_mime_types::text, '-') FROM storage.buckets b WHERE b.id = 'chat-documente'),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_is_chat_member(bigint,uuid)'), to_regprocedure('public.fn_is_app_owner(uuid)'))),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attname)
       FROM pg_attribute a WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attname IN ('id', 'chat_id', 'sender_id', 'client_id', 'deleted')
        AND NOT a.attisdropped)))
$amprenta$;
-- <<< AMPRENTA_DOC v1

-- >>> AMPRENTA_ET3 v1 (identic in migrare si in revenire)
-- Obiectul nou care nu intra in amprentele 12a / 13a / 14a: tabelul chat_directe (coloane, implicite, ACL pe coloane, constrangeri, indecsi,
-- trigger-e proprii - nu cele interne ale cheilor externe, cu nume dupa OID -,
-- politici, RLS, proprietar, ACL). Functiile noi intra in amprentele de mai sus (fn_chat_* / trg_chat_* -> 12a; fn_chat_push_* -> 13a;
-- fn_chatdoc_* -> 14a), la fel trigger-ele noi de pe cele 3 tabele si coloanele noi din chat_documente.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta_et3$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = to_regclass('public.chat_directe') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")
       FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_directe')),
    (SELECT string_agg(x.d, ',' ORDER BY x.d COLLATE "C") FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid = to_regclass('public.chat_directe')) x),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")
       FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.chat_directe') AND NOT t.tgisinternal),
    (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), ',' ORDER BY po.polname COLLATE "C")
       FROM pg_policy po WHERE po.polrelid = to_regclass('public.chat_directe')),
    (SELECT c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':'
            || coalesce(c.relacl::text, '-') FROM pg_class c WHERE c.oid = to_regclass('public.chat_directe'))))
$amprenta_et3$;
-- <<< AMPRENTA_ET3 v1

-- >>> DATE_ET3 v1 (identic in migrare si in revenire)
-- Continutul randurilor chat-ului (coloanele de azi) + documentele + obiectele din cele doua bucket-uri: migrarea / revenirea nu scriu date.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_date() RETURNS text LANGUAGE sql STABLE AS $date_et3$
  SELECT concat_ws(' | ',
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(d.id, d.chat_id, d.mesaj_id, d.cale, d.nume, d.extensie, d.mime, d.marime, d.cerere_md5,
              d.obiect_md5, d.created_at)::text, chr(30) ORDER BY d.id), '')) FROM public.chat_documente d),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(o.bucket_id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.bucket_id COLLATE "C", o.name COLLATE "C"), ''))
       FROM storage.objects o WHERE o.bucket_id IN ('chat-imagini', 'chat-documente')))
$date_et3$;
-- <<< DATE_ET3 v1

-- >>> DEF_ET3 v1 (identic in migrare si in revenire)
-- Functiile de azi pe care migrarea le RESCRIE (CREATE OR REPLACE: acelasi proprietar, aceleasi drepturi): definitia completa
-- (pg_get_functiondef, base64) + md5 + ACL, salvate la aplicare in comentariul lui chat_directe; revenirea le reface octet cu octet.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_rescrise() RETURNS text[] LANGUAGE sql IMMUTABLE AS $rescrise$
  SELECT ARRAY['fn_chat_imagine_permis(text,text,text)', 'fn_chat_push_continut(bigint,uuid)', 'fn_chat_push_destinatar(bigint,uuid,uuid)',
    'fn_chat_push_motiv(bigint,text)', 'fn_chatdoc_mime(text)', 'fn_chatdoc_permis(text,text,text,jsonb)',
    'fn_chatdoc_trimite(bigint,text,text,uuid,bigint)', 'trg_chat_push_mesaj_nou()', 'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)']::text[]
$rescrise$;
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_defs() RETURNS jsonb LANGUAGE sql STABLE AS $defs$
  SELECT jsonb_object_agg(x.s, jsonb_build_object('b64', encode(convert_to(pg_get_functiondef(p.oid), 'UTF8'), 'base64'),
           'md5', md5(pg_get_functiondef(p.oid)), 'owner', pg_get_userbyid(p.proowner), 'acl', coalesce(p.proacl::text, '-')))
    FROM unnest(pg_temp.chat_et3_rescrise()) AS x(s) JOIN pg_proc p ON p.oid = to_regprocedure('public.' || x.s)
$defs$;
-- <<< DEF_ET3 v1

DO $pre$
DECLARE v_c text; v_j jsonb; s text; v_def text;
BEGIN
  -- comentariul lasat de migrare: prefixul + obiectul JSON cu amprentele si definitiile
  v_c := obj_description('public.chat_directe'::regclass, 'pg_class');
  IF v_c IS NULL OR left(v_c, 19) IS DISTINCT FROM 'chat_et3_20270327a ' THEN
    RAISE EXCEPTION '20270327a revenire: comentariul lui chat_directe lipseste / e schimbat - nimic schimbat';
  END IF;
  BEGIN
    v_j := substr(v_c, 20)::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION '20270327a revenire: comentariul lui chat_directe nu e JSON - nimic schimbat';
  END;
  IF (SELECT count(*) FROM jsonb_each_text(v_j - 'defs') e WHERE e.value ~ '^[0-9a-f]{32}$') <> 8
     OR jsonb_typeof(v_j -> 'defs') IS DISTINCT FROM 'object' OR md5((v_j -> 'defs')::text) IS DISTINCT FROM v_j ->> 'defs_md5'
     OR (SELECT array_agg(k ORDER BY k COLLATE "C") FROM jsonb_object_keys(v_j -> 'defs') k)
        IS DISTINCT FROM (SELECT array_agg(x ORDER BY x COLLATE "C") FROM unnest(pg_temp.chat_et3_rescrise()) x) THEN
    RAISE EXCEPTION '20270327a revenire: comentariul lui chat_directe nu are forma scrisa de migrare - nimic schimbat';
  END IF;
  -- fiecare definitie salvata: textul decodat are md5-ul salvat si e o definitie a ACELEI functii (nimic altceva de executat)
  FOR s IN SELECT unnest(pg_temp.chat_et3_rescrise()) LOOP
    v_def := convert_from(decode(v_j -> 'defs' -> s ->> 'b64', 'base64'), 'UTF8');
    IF md5(v_def) IS DISTINCT FROM v_j -> 'defs' -> s ->> 'md5'
       OR left(v_def, char_length('CREATE OR REPLACE FUNCTION public.' || split_part(s, '(', 1) || '('))
          IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.' || split_part(s, '(', 1) || '(' THEN
      RAISE EXCEPTION '20270327a revenire: definitia salvata a lui % nu e valida - nimic schimbat', s;
    END IF;
  END LOOP;
  -- fara deriva fata de forma livrata (orice schimbare dupa aplicare, inclusiv un antet de functie sau un drept = refuz)
  IF pg_temp.chat_web_amprenta() IS DISTINCT FROM v_j ->> 'a312_dupa' OR pg_temp.chat_push_amprenta() IS DISTINCT FROM v_j ->> 'push_dupa'
     OR pg_temp.chatdoc_amprenta() IS DISTINCT FROM v_j ->> 'doc_dupa' OR pg_temp.chat_et3_amprenta() IS DISTINCT FROM v_j ->> 'et3_dupa' THEN
    RAISE EXCEPTION '20270327a revenire: deriva fata de forma livrata (amprenta) - nimic schimbat';
  END IF;
  -- L14: date scrise dupa aplicare (dupa lock-uri) = refuz, nimic schimbat
  IF EXISTS (SELECT 1 FROM public.chat_directe) OR EXISTS (SELECT 1 FROM public.internal_chats c WHERE c.chat_type IS DISTINCT FROM 'group') THEN
    RAISE EXCEPTION '20270327a revenire: exista conversatii in doi (date scrise dupa aplicare) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_documente d WHERE d.vocal OR public.fn_chatdoc_audio(d.extensie)) THEN
    RAISE EXCEPTION '20270327a revenire: exista documente audio / mesaje vocale (date scrise dupa aplicare) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'chat-documente'
               AND (public.fn_chatdoc_audio(split_part(o.name, '.', 2)) OR coalesce(o.metadata ->> 'mimetype', '') LIKE 'audio/%')) THEN
    RAISE EXCEPTION '20270327a revenire: exista fisiere audio in bucket-ul chat-documente (date scrise dupa aplicare) - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.et3_date', pg_temp.chat_et3_date(), true);
  PERFORM set_config('gazpet.et3_j', v_j::text, true);
END $pre$;

-- --- 1. Trigger-ele noi ----------------------------------------------------------------------------------------------------------------------
DROP TRIGGER tg_chat_direct_mesaj ON public.chat_messages;
DROP TRIGGER tg_chat_direct_membri ON public.chat_members;
DROP TRIGGER tg_chat_direct_chats ON public.internal_chats;

-- --- 2. Politicile: expresiile EXACTE de dinainte (20270312a / 20270314a) ---------------------------------------------------------------------
ALTER POLICY chat_members_delete_admin ON public.chat_members
  USING ((user_id = auth.uid()) OR public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_members_insert_admin ON public.chat_members
  WITH CHECK (public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_members_select_if_member ON public.chat_members
  USING (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_members_update_own_or_admin ON public.chat_members
  USING ((user_id = auth.uid()) OR public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_messages_delete_own_or_owner ON public.chat_messages
  USING ((sender_id = auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_messages_select_member ON public.chat_messages
  USING (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_messages_update_own ON public.chat_messages
  USING ((sender_id = auth.uid()) OR public.fn_is_app_owner(auth.uid()))
  WITH CHECK ((sender_id = auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chats_delete_owner ON public.internal_chats
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true))));
ALTER POLICY chats_select_member ON public.internal_chats
  USING (public.fn_is_chat_member(id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chats_update_admin_or_owner ON public.internal_chats
  USING (public.fn_is_chat_admin(id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
ALTER POLICY chat_documente_citire ON public.chat_documente
  USING ((mesaj_id IS NOT NULL) AND (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()))
         AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = chat_documente.mesaj_id AND m.deleted = false));

-- --- 3. Functiile rescrise: definitia salvata la aplicare, octet cu octet (CREATE OR REPLACE: proprietarul si drepturile raman) -------------
DO $refa$
DECLARE v_j jsonb := current_setting('gazpet.et3_j', true)::jsonb; s text;
BEGIN
  FOR s IN SELECT unnest(pg_temp.chat_et3_rescrise()) LOOP
    EXECUTE convert_from(decode(v_j -> 'defs' -> s ->> 'b64', 'base64'), 'UTF8');
    IF (SELECT md5(pg_get_functiondef(p.oid)) || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
          FROM pg_proc p WHERE p.oid = to_regprocedure('public.' || s))
       IS DISTINCT FROM (v_j -> 'defs' -> s ->> 'md5') || '|' || (v_j -> 'defs' -> s ->> 'owner') || '|' || (v_j -> 'defs' -> s ->> 'acl') THEN
      RAISE EXCEPTION '20270327a revenire: % nu s-a refacut exact', s;
    END IF;
  END LOOP;
END $refa$;

-- --- 4. Audio: coloanele, functiile, bucket-ul -----------------------------------------------------------------------------------------------
ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_vocal;
ALTER TABLE public.chat_documente DROP COLUMN vocal, DROP COLUMN durata_s;
DROP FUNCTION public.fn_chatdoc_trimite_vocal(bigint, text, integer, uuid, bigint);
DROP FUNCTION public.fn_chatdoc_scrie(bigint, text, text, uuid, bigint, integer);
DROP FUNCTION public.fn_chatdoc_audio(text);
DO $bucket$
DECLARE n integer;
BEGIN
  UPDATE storage.buckets b
     SET allowed_mime_types = ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.oasis.opendocument.text',
              'application/vnd.oasis.opendocument.spreadsheet', 'text/csv', 'text/plain', 'application/acad', 'application/dxf', 'application/zip']::text[]
   WHERE b.id = 'chat-documente' AND b.public IS FALSE AND b.file_size_limit = 26214400
     AND b.allowed_mime_types = ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.oasis.opendocument.text',
              'application/vnd.oasis.opendocument.spreadsheet', 'text/csv', 'text/plain', 'application/acad', 'application/dxf', 'application/zip',
              'audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/amr']::text[];
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION '20270327a revenire: bucket-ul chat-documente nu e in starea lasata de migrare';
  END IF;
END $bucket$;

-- --- 5. Conversatiile in doi si mentiunile ---------------------------------------------------------------------------------------------------
DROP TABLE public.chat_directe;
DROP FUNCTION public.fn_chat_directe_mele();
DROP FUNCTION public.fn_chat_direct_deschide(uuid);
DROP FUNCTION public.fn_chat_direct_creeaza(uuid, uuid);
DROP FUNCTION public.trg_chat_direct_mesaj();
DROP FUNCTION public.trg_chat_direct_membri();
DROP FUNCTION public.trg_chat_direct_chats();
DROP FUNCTION public.fn_chat_direct_poate_scrie(bigint);
DROP FUNCTION public.fn_chat_push_destinatar(bigint, uuid, uuid, boolean);
DROP FUNCTION public.fn_chat_mentionati(bigint, text);
DROP FUNCTION public.fn_chat_mentionati_lista(text, uuid[], text[]);
DROP FUNCTION public.fn_chat_mentiune_cuvant(text);
DROP FUNCTION public.fn_chat_nume_mentiune(text);
DROP FUNCTION public.fn_chat_owner_peste(bigint, uuid);
DROP FUNCTION public.fn_chat_membri_vizibili(bigint, uuid);
DROP FUNCTION public.fn_chat_e_direct(bigint);

-- --- 6. Postconditii + stampilele Izometrie --------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_j jsonb := current_setting('gazpet.et3_j', true)::jsonb;
BEGIN
  -- amprentele 12a / 13a / 14a = cele de dinaintea migrarii (revenirile lor gasesc iar exact forma salvata de ele)
  IF pg_temp.chat_web_amprenta() IS DISTINCT FROM v_j ->> 'a312_inainte' THEN
    RAISE EXCEPTION '20270327a revenire post: chat-ul nu e in forma de dinaintea migrarii (amprenta 12a)';
  END IF;
  IF pg_temp.chat_push_amprenta() IS DISTINCT FROM v_j ->> 'push_inainte' THEN
    RAISE EXCEPTION '20270327a revenire post: notificarile nu sunt in forma de dinaintea migrarii (amprenta 13a)';
  END IF;
  IF pg_temp.chatdoc_amprenta() IS DISTINCT FROM v_j ->> 'doc_inainte' THEN
    RAISE EXCEPTION '20270327a revenire post: documentele nu sunt in forma de dinaintea migrarii (amprenta 14a)';
  END IF;
  IF to_regclass('public.chat_directe') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_chat_e_direct', 'fn_chat_owner_peste', 'fn_chat_direct_deschide', 'fn_chat_directe_mele', 'fn_chat_direct_poate_scrie',
                                    'trg_chat_direct_chats', 'trg_chat_direct_membri', 'trg_chat_direct_mesaj', 'fn_chat_nume_mentiune', 'fn_chat_mentiune_cuvant',
                                    'fn_chat_mentionati_lista', 'fn_chat_mentionati', 'fn_chatdoc_audio', 'fn_chatdoc_scrie', 'fn_chatdoc_trimite_vocal',
                                    'fn_chat_membri_vizibili', 'fn_chat_direct_creeaza'))
     OR to_regprocedure('public.fn_chat_push_destinatar(bigint,uuid,uuid,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION '20270327a revenire post: a ramas un obiect al migrarii';
  END IF;
  -- datele: identice (nimic scris)
  IF pg_temp.chat_et3_date() IS DISTINCT FROM current_setting('gazpet.et3_date', true) THEN
    RAISE EXCEPTION '20270327a revenire post: datele chat-ului s-au schimbat';
  END IF;
  PERFORM set_config('gazpet.et3_date', '', true);
  PERFORM set_config('gazpet.et3_j', '', true);
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270327a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chat_et3_defs();
DROP FUNCTION pg_temp.chat_et3_rescrise();
DROP FUNCTION pg_temp.chat_et3_date();
DROP FUNCTION pg_temp.chat_et3_amprenta();
DROP FUNCTION pg_temp.chatdoc_amprenta();
DROP FUNCTION pg_temp.chat_push_amprenta();
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
