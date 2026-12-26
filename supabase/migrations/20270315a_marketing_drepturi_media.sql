-- Version 20270315100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270315a - Marketing: drepturile in baza de date + postari libere (fara santier) + clip video. Doc: docs/marketing/MARKETING_CLIPURI.md
-- Ordinea livrarii: (1) aceasta migrare, (2) functia meta-publish (care citeste coloanele / starile noi), (3) ecranul (merge si fara 1-2:
--   arata "indisponibil deocamdata" la postarea libera).
-- De ce: regulile de acces ale modulului (azi in ecran si in meta-publish) se muta in baza. Dupa aceasta migrare BAZA decide (L07), pe
--   toate caile (PostgREST direct, ecran, edge):
--   * citire (postari, santiere, aprobatori, fisiere) = owner / intrare pe modulul 'marketing' (orice nivel) / marketing_aprobatori;
--   * scriere ciorne = owner sau nivel editor / admin pe 'marketing' (acelasi predicat ca src/Marketing.jsx si meta-publish/acces.ts);
--   * trecerea in 'aprobata' si programarea = (owner sau aprobator) SI drept de editare; aprobat_de / programat_de = auth.uid(), scrise de
--     server (L08); campurile de publicare (fb_*, publicat_*, ig_media_id, statisticile, starile in_publicare / in_procesare / de_verificat /
--     publicata, incercarea de publicare) = doar service_role (functia meta-publish);
--   * orice schimbare de continut (text, poze, clip, durata, tip, santier) pe o postare aprobata anuleaza aprobarea si programarea, pe ORICE
--     cale (si service_role); o postare in publicare / publicata / anulata nu se mai modifica din client;
--   * anon: niciun drept pe cele 3 tabele si pe secventa.
--   * marketing_santiere: "postabil" il schimba doar owner-ul (ca bifa din ecran); updated_by = auth.uid(); fara DELETE din client.
--   * marketing_aprobatori: doar citire (lista o tine owner-ul in baza, ca azi).
-- Nou: postarea "libera" (tip 'libera', site_id NULL, titlu intern obligatoriu, fara rapoarte) cu poze proprii (jpg / png) SAU un clip mp4,
--   in bucket-ul NOU privat marketing-media (200 MiB / fisier, tipurile image/jpeg, image/png, video/mp4). Calea: "<postare_id>/<uuid>.<ext>".
--   Incarcare = editor, doar in dosarul unei postari libere aflate in ciorna / eroare; citire = cine vede Marketing; NICIO modificare,
--   mutare sau stergere din client (un fisier nu se poate inlocui: dupa aprobare nici incarcarea nu mai e permisa, iar schimbarea listei de
--   fisiere anuleaza aprobarea). Fisierul atasat trebuie sa EXISTE in bucket, cu tipul din metadatele Storage = extensia si marimea in
--   plafon (poza <= 15 MiB, clip <= 200 MiB) - verificat la atasare si la aprobare (fn_marketing_media_lipsa).
--   Postarile de santier raman ca azi (poze din rapoarte-zilnice, santier postabil); in plus santierul trebuie sa fie postabil la creare.
-- Starile noi (CHECK pe lista alba): in_publicare (o singura incercare, cu id - meta-publish), in_procesare (clipul e la Facebook, se
--   prelucreaza), de_verificat (raspuns necunoscut: NU se retrimite; omul verifica pagina; "nu a aparut" = trecere in eroare de catre
--   aprobator), pe langa ciorna / aprobata / publicata / eroare / anulata.
-- Identitate (L08): auth.uid(); NULL = refuz. Trigger-ul e SECURITY INVOKER si deosebeste clientul (current_user authenticated / anon) de
--   server (service_role / postgres); predicatele de drept sunt functii DEFINER (o singura definitie, L19), apelate si din politici.
-- Ordinea lock-urilor (L06): migrarea / revenirea: marketing_aprobatori -> marketing_santiere -> marketing_postari (ACCESS EXCLUSIVE) ->
--   storage.objects (ACCESS EXCLUSIVE, politicile) -> storage.buckets (doar randul nou). Trigger-ele: doar randul curent (blocat de UPDATE);
--   citesc profiles / user_module_access / marketing_aprobatori / marketing_santiere / storage.objects fara lock.
-- Revenire: supabase/revenire/20270315a_marketing_drepturi_media_ROLLBACK.sql (refuza daca exista postari libere, stari noi, clipuri,
--   incercari de publicare sau fisiere in bucket = date scrise dupa aplicare, si la orice deriva fata de forma livrata).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde): politicile noi pe storage.objects.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270315a_marketing_drepturi_media:' || txid_current() THEN
    RAISE EXCEPTION '20270315a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270315a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270315a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-urile INAINTEA verificarilor, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.marketing_aprobatori, public.marketing_santiere, public.marketing_postari IN ACCESS EXCLUSIVE MODE;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;

-- >>> AMPRENTA_MK v1 (identic in migrare si in revenire; test: supabase/tests/20270315a_marketing_migrare.test.js)
-- Forma completa a obiectelor atinse: coloanele (tip, NOT NULL, implicit, ACL pe coloana), constrangerile, indecsii, trigger-ele
-- ne-interne, proprietarul / RLS / drepturile (sortate) ale celor 3 tabele si ale secventei, politicile pe cele 3 tabele si politicile
-- marketing_media* pe storage.objects, functiile fn_marketing_* (definitia completa, proprietar, drepturi sortate), bucket-ul
-- marketing-media si forma coloanelor citite din profiles / user_module_access. Obiectele lipsa = NULL.
CREATE OR REPLACE FUNCTION pg_temp.mk_acl(p_acl aclitem[], p_tip "char", p_owner oid) RETURNS text LANGUAGE sql STABLE AS $acl$
  SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '=' || a.privilege_type
           || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS x
      FROM aclexplode(coalesce(p_acl, acldefault(p_tip, p_owner))) a) q
$acl$;
CREATE OR REPLACE FUNCTION pg_temp.mk_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attrelid::regclass::text, a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
       FROM pg_constraint k WHERE k.conrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)),
    (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)) x),
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text, t.tgname)
       FROM pg_trigger t WHERE NOT t.tgisinternal
        AND t.tgrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(pg_temp.mk_acl(c.relacl, CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner), '-'),
                       ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.oid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass,
                                       'public.marketing_postari_id_seq'::regclass)),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
                   ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po WHERE po.polrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)
          OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 15) = 'marketing_media')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(pg_temp.mk_acl(p.proacl, 'f'::"char", p.proowner), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 13) = 'fn_marketing_'),
    (SELECT b.id || ':' || b.name || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':'
            || coalesce(b.allowed_mime_types::text, '-') FROM storage.buckets b WHERE b.id = 'marketing-media'),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attrelid::regclass::text, a.attname)
       FROM pg_attribute a WHERE NOT a.attisdropped
        AND ((a.attrelid = 'public.profiles'::regclass AND a.attname IN ('id', 'is_owner'))
          OR (a.attrelid = 'public.user_module_access'::regclass AND a.attname IN ('profile_id', 'module', 'access_level'))))))
$amprenta$;
-- <<< AMPRENTA_MK v1

DO $pre$
BEGIN
  IF to_regclass('public.marketing_postari') IS NULL OR to_regclass('public.marketing_santiere') IS NULL OR to_regclass('public.marketing_aprobatori') IS NULL
     OR to_regclass('public.marketing_postari_id_seq') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regclass('public.sites') IS NULL OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270315a: lipsesc obiectele de baza';
  END IF;
  -- nimic de-al acestei migrari nu exista deja (a doua aplicare / alt lucru cu acelasi nume)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 13) = 'fn_marketing_')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'marketing-media' OR b.name = 'marketing-media')
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'marketing-media')
     OR obj_description('public.marketing_postari'::regclass, 'pg_class') IS NOT NULL THEN
    RAISE EXCEPTION '20270315a: obiectele migrarii exista deja (aplicata?) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
               AND (left(po.polname, 15) = 'marketing_media'
                    OR strpos(coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), 'marketing-media') > 0)) THEN
    RAISE EXCEPTION '20270315a: o politica Storage numeste deja marketing-media - nimic schimbat';
  END IF;
  -- forma de AZI (exportul productiei, citit live pe clona): coloanele exacte, in ordine
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
        FROM pg_attribute a WHERE a.attrelid = 'public.marketing_postari'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:bigint:true,site_id:integer:false,raport_ids:bigint[]:true,poze:text[]:true,text_postare:text:true,canale:text[]:true,status:text:true,'
       || 'ai_generat:boolean:true,creat_de:uuid:false,created_at:timestamp with time zone:true,aprobat_de:uuid:false,aprobat_la:timestamp with time zone:false,'
       || 'publicat_de:uuid:false,publicat_la:timestamp with time zone:false,fb_post_id:text:false,fb_permalink:text:false,fb_photo_ids:text[]:false,'
       || 'ig_media_id:text:false,eroare:text:false,updated_at:timestamp with time zone:true,text_distribuire:text:false,programat_la:timestamp with time zone:false,'
       || 'programat_de:uuid:false,fb_reach:integer:false,fb_impresii:integer:false,fb_reactii:integer:false,fb_comentarii:integer:false,fb_distribuiri:integer:false,'
       || 'fb_stats_la:timestamp with time zone:false,etapa:text:true'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
        FROM pg_attribute a WHERE a.attrelid = 'public.marketing_santiere'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'site_id:integer:true,postabil:boolean:true,descriere_publica:text:false,hashtaguri:text:false,restrictii:text:false,'
       || 'updated_at:timestamp with time zone:true,updated_by:uuid:false,etape_lucrare:text:false'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
        FROM pg_attribute a WHERE a.attrelid = 'public.marketing_aprobatori'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'profile_id:uuid:true,adaugat_la:timestamp with time zone:true' THEN
    RAISE EXCEPTION '20270315a: coloanele tabelelor marketing nu sunt cele din export - nimic schimbat';
  END IF;
  IF (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname, ',' ORDER BY k.conrelid::regclass::text, k.conname) FROM pg_constraint k
       WHERE k.conrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass))
     IS DISTINCT FROM 'marketing_aprobatori.marketing_aprobatori_pkey,marketing_aprobatori.marketing_aprobatori_profile_id_fkey,'
       || 'marketing_postari.marketing_postari_etapa_check,marketing_postari.marketing_postari_pkey,marketing_postari.marketing_postari_site_id_fkey,'
       || 'marketing_santiere.marketing_santiere_pkey,marketing_santiere.marketing_santiere_site_id_fkey'
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal
                 AND t.tgrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)) THEN
    RAISE EXCEPTION '20270315a: constrangerile / trigger-ele tabelelor marketing nu sunt cele din export - nimic schimbat';
  END IF;
  -- politicile de azi: exact cele 8, "auth.uid() IS NOT NULL", pentru PUBLIC
  IF (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':' || array_to_string(po.polroles, '+') || ':'
                        || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | ' ORDER BY po.polname)
        FROM pg_policy po WHERE po.polrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass))
     IS DISTINCT FROM 'mk_apr_sel:r:true:0:(auth.uid() IS NOT NULL):- | mk_post_del:d:true:0:(auth.uid() IS NOT NULL):- | mk_post_ins:a:true:0:-:(auth.uid() IS NOT NULL)'
       || ' | mk_post_sel:r:true:0:(auth.uid() IS NOT NULL):- | mk_post_upd:w:true:0:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)'
       || ' | mk_sant_ins:a:true:0:-:(auth.uid() IS NOT NULL) | mk_sant_sel:r:true:0:(auth.uid() IS NOT NULL):- | mk_sant_upd:w:true:0:(auth.uid() IS NOT NULL):(auth.uid() IS NOT NULL)' THEN
    RAISE EXCEPTION '20270315a: politicile tabelelor marketing nu sunt cele din export - nimic schimbat';
  END IF;
  -- drepturile de azi ale clientilor (exportul: SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER pe tabele; ALL pe secventa)
  IF (SELECT string_agg(c.relname || '[' || coalesce((SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
              SELECT pg_get_userbyid(a.grantee)::text || '=' || a.privilege_type AS x FROM aclexplode(c.relacl) a
               WHERE a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated'))) q), '') || ']', ' ' ORDER BY c.relname)
        FROM pg_class c WHERE c.oid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass))
     IS DISTINCT FROM 'marketing_aprobatori[anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE]'
       || ' marketing_postari[anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE]'
       || ' marketing_santiere[anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE]'
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attacl IS NOT NULL
                 AND a.attrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)) THEN
    RAISE EXCEPTION '20270315a: drepturile clientilor pe tabelele marketing nu sunt cele din export - nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass,
        'public.marketing_aprobatori'::regclass, 'storage.objects'::regclass) AND c.relrowsecurity AND pg_get_userbyid(c.relowner) IN ('postgres', 'supabase_storage_admin')) <> 4 THEN
    RAISE EXCEPTION '20270315a: RLS-ul nu e activ / proprietarul nu e cel asteptat - nimic schimbat';
  END IF;
  -- coloanele citite din alte tabele (predicatele de drept) si din Storage
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.user_module_access'::regclass AND NOT a.attisdropped AND a.attname IN ('profile_id', 'module', 'access_level'))
       IS DISTINCT FROM 'access_level:text,module:text,profile_id:uuid'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'is_owner' AND NOT a.attisdropped)
       IS DISTINCT FROM 'boolean'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.user_module_access'::regclass AND k.contype = 'u'
                     AND pg_get_constraintdef(k.oid) = 'UNIQUE (profile_id, module)')
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.objects'::regclass AND NOT a.attisdropped AND a.attname IN ('bucket_id', 'name', 'metadata'))
       IS DISTINCT FROM 'bucket_id:text,metadata:jsonb,name:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.buckets'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'public', 'file_size_limit', 'allowed_mime_types'))
       IS DISTINCT FROM 'allowed_mime_types:text[],file_size_limit:bigint,id:text,name:text,public:boolean' THEN
    RAISE EXCEPTION '20270315a: forma profiles / user_module_access / storage nu e cea asteptata - nimic schimbat';
  END IF;
  IF NOT (SELECT r.rolbypassrls FROM pg_roles r WHERE r.rolname = 'postgres') OR NOT has_table_privilege('storage.buckets', 'INSERT') THEN
    RAISE EXCEPTION '20270315a: postgres nu ocoleste RLS sau nu poate scrie storage.buckets';
  END IF;
  -- L14 preflight pe date (sub lock): starile de azi pe lista alba; nicio postare fara santier (decizie separata, nu o ghicim)
  IF EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.status NOT IN ('ciorna', 'aprobata', 'publicata', 'eroare', 'anulata')) THEN
    RAISE EXCEPTION '20270315a: exista postari cu stare necunoscuta - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.site_id IS NULL) THEN
    RAISE EXCEPTION '20270315a: exista % postari fara santier (decizie separata) - nimic schimbat', (SELECT count(*) FROM public.marketing_postari p WHERE p.site_id IS NULL);
  END IF;
  -- indexul unic nou pe fb_post_id (L16): aceeasi postare Facebook legata de doua randuri = decizie separata, nu o ghicim
  IF EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.fb_post_id IS NOT NULL GROUP BY p.fb_post_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION '20270315a: aceeasi postare Facebook e legata de mai multe randuri - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.mk_inainte', pg_temp.mk_amprenta(), true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270315a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- --- 1. Predicatele de drept (o singura definitie, L19: politici, trigger-e, Storage, meta-publish prin RPC) ---------------------------------
-- nivelul pe Marketing: 'owner' (profiles.is_owner) / access_level-ul intrarii EXACTE pe 'marketing' (admin / editor / viewer) / NULL
CREATE FUNCTION public.fn_marketing_nivel(p_uid uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT CASE
    WHEN p_uid IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_uid AND pr.is_owner IS TRUE) THEN 'owner'
    ELSE (SELECT u.access_level FROM public.user_module_access u WHERE u.profile_id = p_uid AND u.module = 'marketing'
           AND u.access_level IN ('admin', 'editor', 'viewer'))
  END
$fn$;
-- vede Marketing: owner / orice nivel pe modul / aprobator
CREATE FUNCTION public.fn_marketing_poate_vedea(p_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND (public.fn_marketing_nivel(p_uid) IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.marketing_aprobatori a WHERE a.profile_id = p_uid))
$fn$;
-- editeaza: owner sau editor / admin (acces.ts poateEdita, Marketing.jsx poateEdita)
CREATE FUNCTION public.fn_marketing_poate_edita(p_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(public.fn_marketing_nivel(p_uid) IN ('owner', 'admin', 'editor'), false)
$fn$;
-- aproba / programeaza / publica: (owner sau aprobator) SI drept de editare (acces.ts poateAproba, Marketing.jsx poateAproba)
CREATE FUNCTION public.fn_marketing_poate_aproba(p_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT public.fn_marketing_poate_edita(p_uid)
     AND (public.fn_marketing_nivel(p_uid) = 'owner' OR EXISTS (SELECT 1 FROM public.marketing_aprobatori a WHERE a.profile_id = p_uid))
$fn$;
-- santierul e postabil (NULL = fara rand in marketing_santiere)
CREATE FUNCTION public.fn_marketing_santier_postabil(p_site_id integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT s.postabil FROM public.marketing_santiere s WHERE s.site_id = p_site_id
$fn$;

-- --- 2. Fisierele postarii libere -----------------------------------------------------------------------------------------------------------
-- Forma listei (CHECK): cel mult 10 poze "<id>/<uuid>.(jpg|png)" distincte, cel mult un clip "<id>/<uuid>.mp4", nu amandoua.
CREATE FUNCTION public.fn_marketing_media_forma(p_id bigint, p_poze text[], p_clip text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT p_id IS NOT NULL AND p_poze IS NOT NULL
     AND coalesce(cardinality(p_poze), 0) <= 10
     AND NOT (p_clip IS NOT NULL AND coalesce(cardinality(p_poze), 0) > 0)
     AND (p_clip IS NULL OR p_clip ~ ('^' || p_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]mp4$'))
     AND NOT EXISTS (SELECT 1 FROM unnest(p_poze) x
                      WHERE x IS NULL OR x !~ ('^' || p_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png)$'))
     AND (SELECT count(DISTINCT x) FROM unnest(p_poze) x) = coalesce(cardinality(p_poze), 0)
$fn$;
-- Fisierele exista in bucket, cu tipul din metadatele Storage = extensia si marimea in plafon. NULL = in regula; altfel motivul (cod).
CREATE FUNCTION public.fn_marketing_media_lipsa(p_id bigint, p_poze text[], p_clip text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_cale text; v_meta jsonb; v_ext text;
BEGIN
  IF NOT coalesce(public.fn_marketing_media_forma(p_id, p_poze, p_clip), false) THEN
    RETURN 'MARKETING_MEDIA_FORMA';
  END IF;
  FOR v_cale IN SELECT x FROM unnest(p_poze || CASE WHEN p_clip IS NULL THEN '{}'::text[] ELSE ARRAY[p_clip] END) x LOOP
    SELECT o.metadata INTO v_meta FROM storage.objects o WHERE o.bucket_id = 'marketing-media' AND o.name = v_cale;
    IF NOT FOUND THEN
      RETURN 'MARKETING_MEDIA_LIPSA';
    END IF;
    v_ext := split_part(v_cale, '.', 2);
    IF jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number' OR (v_meta ->> 'size') !~ '^[0-9]{1,12}$' THEN
      RETURN 'MARKETING_MEDIA_MARIME';
    END IF;
    IF (v_meta ->> 'mimetype') IS DISTINCT FROM (CASE v_ext WHEN 'jpg' THEN 'image/jpeg' WHEN 'png' THEN 'image/png' WHEN 'mp4' THEN 'video/mp4' END) THEN
      RETURN 'MARKETING_MEDIA_TIP';
    END IF;
    IF (v_meta ->> 'size')::bigint NOT BETWEEN 1 AND (CASE WHEN v_ext = 'mp4' THEN 209715200 ELSE 15728640 END) THEN
      RETURN 'MARKETING_MEDIA_MARIME';
    END IF;
  END LOOP;
  RETURN NULL;
END $fn$;
-- Dreptul pe un fisier din bucket (politicile Storage). Calea "<postare_id>/<uuid>.(jpg|png|mp4)"; fara JWT = false.
--   select: vede Marketing si postarea e libera; insert: editeaza Marketing si postarea e libera, in ciorna / eroare; altceva = false.
CREATE FUNCTION public.fn_marketing_media_permis(p_name text, p_op text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_id bigint;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_op IS NULL
     OR p_name !~ '^[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|mp4)$' THEN
    RETURN false;
  END IF;
  v_id := split_part(p_name, '/', 1)::bigint;
  IF p_op = 'select' THEN
    RETURN public.fn_marketing_poate_vedea(v_uid)
       AND EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.id = v_id AND p.tip = 'libera');
  END IF;
  IF p_op = 'insert' THEN
    RETURN public.fn_marketing_poate_edita(v_uid)
       AND EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.id = v_id AND p.tip = 'libera' AND p.status IN ('ciorna', 'eroare'));
  END IF;
  RETURN false;
END $fn$;

-- --- 3. Coloanele noi + CHECK-uri ----------------------------------------------------------------------------------------------------------
ALTER TABLE public.marketing_postari
  ADD COLUMN tip text NOT NULL DEFAULT 'santier',
  ADD COLUMN titlu text,
  ADD COLUMN clip text,
  ADD COLUMN clip_durata_sec integer,
  ADD COLUMN fb_video_id text,
  ADD COLUMN publicare_incercare uuid,
  ADD COLUMN publicare_inceput_la timestamp with time zone,
  ADD CONSTRAINT marketing_postari_tip_lista CHECK (tip IN ('santier', 'libera')),
  ADD CONSTRAINT marketing_postari_status_lista CHECK (status IN ('ciorna', 'aprobata', 'in_publicare', 'in_procesare', 'de_verificat', 'publicata', 'eroare', 'anulata')),
  ADD CONSTRAINT marketing_postari_tip_forma CHECK (
       (tip = 'santier' AND site_id IS NOT NULL AND clip IS NULL AND clip_durata_sec IS NULL)
    OR (tip = 'libera' AND site_id IS NULL AND cardinality(raport_ids) = 0 AND titlu IS NOT NULL AND titlu ~ '[^[:space:]]' AND char_length(titlu) <= 120
        AND public.fn_marketing_media_forma(id, poze, clip) IS TRUE)),
  ADD CONSTRAINT marketing_postari_clip_durata CHECK (clip_durata_sec IS NULL OR (clip IS NOT NULL AND clip_durata_sec BETWEEN 1 AND 14400)),
  ADD CONSTRAINT marketing_postari_incercare_forma CHECK (status NOT IN ('in_publicare', 'in_procesare', 'de_verificat')
    OR (publicare_incercare IS NOT NULL AND publicare_inceput_la IS NOT NULL)),
  ADD CONSTRAINT marketing_postari_procesare_video CHECK (status <> 'in_procesare' OR fb_video_id IS NOT NULL);
-- un rezultat Facebook (postare / clip) se leaga de cel mult o postare din ERP (si la confirmarea omului "aceasta e postarea", L16)
CREATE UNIQUE INDEX marketing_postari_fb_post_id_unic ON public.marketing_postari (fb_post_id) WHERE fb_post_id IS NOT NULL;
CREATE UNIQUE INDEX marketing_postari_fb_video_id_unic ON public.marketing_postari (fb_video_id) WHERE fb_video_id IS NOT NULL;

-- --- 4. Regulile pe scriere (trigger INVOKER: deosebeste clientul de server; L07 / L08) -------------------------------------------------------
-- Erori: 42501 = fara drept / camp al serverului / trecere nepermisa; PT400 = date invalide (santier nepostabil, text gol, fisiere); PT409 =
--   postarea e blocata (in publicare / publicata / anulata).
CREATE FUNCTION public.fn_marketing_postari_reguli() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_client boolean := current_user IN ('authenticated', 'anon');
  v_uid uuid := auth.uid();
  v_continut boolean := false;
  v_media boolean := false;
  v_trecere text;
  v_motiv text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_continut := NEW.text_postare IS DISTINCT FROM OLD.text_postare OR NEW.poze IS DISTINCT FROM OLD.poze OR NEW.clip IS DISTINCT FROM OLD.clip
               OR NEW.clip_durata_sec IS DISTINCT FROM OLD.clip_durata_sec OR NEW.tip IS DISTINCT FROM OLD.tip OR NEW.site_id IS DISTINCT FROM OLD.site_id;
    v_media := NEW.poze IS DISTINCT FROM OLD.poze OR NEW.clip IS DISTINCT FROM OLD.clip;
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'MARKETING_CAMP_SERVER' USING ERRCODE = '42501';
    END IF;
    -- orice cale (si serverul): continutul se schimba DOAR pe ciorna / eroare / aprobata. Pe o postare aprobata (sau aprobare + continut in
    -- aceeasi scriere) aprobarea si programarea cad (inapoi in ciorna); continut + orice alta stare noua (ex. pornirea publicarii) = refuz;
    -- pe o postare in publicare / la Facebook / publicata / anulata continutul nu se mai schimba.
    IF v_continut THEN
      IF OLD.status NOT IN ('ciorna', 'eroare', 'aprobata') OR NEW.status NOT IN ('ciorna', 'eroare', 'aprobata') THEN
        RAISE EXCEPTION 'MARKETING_POSTARE_BLOCATA' USING ERRCODE = 'PT409';
      END IF;
      IF OLD.status = 'aprobata' OR NEW.status = 'aprobata' THEN
        NEW.status := 'ciorna'; NEW.aprobat_de := NULL; NEW.aprobat_la := NULL; NEW.programat_la := NULL; NEW.programat_de := NULL;
      END IF;
    END IF;
  ELSE
    v_media := NEW.tip = 'libera' AND (cardinality(NEW.poze) > 0 OR NEW.clip IS NOT NULL);
  END IF;

  IF NOT v_client THEN
    -- server (service_role = meta-publish, postgres = migrari / cron): fisierele postarii libere tot trebuie sa existe
    IF v_media AND NEW.tip = 'libera' THEN
      v_motiv := public.fn_marketing_media_lipsa(NEW.id, NEW.poze, NEW.clip);
      IF v_motiv IS NOT NULL THEN RAISE EXCEPTION '%', v_motiv USING ERRCODE = 'PT400'; END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- de aici: client (PostgREST cu JWT). Fara JWT sau fara drept de editare = refuz (si politicile refuza).
  IF v_uid IS NULL OR NOT public.fn_marketing_poate_edita(v_uid) THEN
    RAISE EXCEPTION 'MARKETING_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'ciorna' THEN
      RAISE EXCEPTION 'MARKETING_TRECERE_NEPERMISA' USING ERRCODE = '42501';
    END IF;
    -- provenienta si campurile serverului: scrise aici, nu luate din client (L08)
    NEW.creat_de := v_uid; NEW.created_at := now(); NEW.updated_at := now(); NEW.canale := '{facebook}'; NEW.ai_generat := false;
    NEW.aprobat_de := NULL; NEW.aprobat_la := NULL; NEW.programat_la := NULL; NEW.programat_de := NULL;
    NEW.publicat_de := NULL; NEW.publicat_la := NULL; NEW.fb_post_id := NULL; NEW.fb_permalink := NULL; NEW.fb_photo_ids := NULL;
    NEW.fb_video_id := NULL; NEW.ig_media_id := NULL; NEW.eroare := NULL; NEW.publicare_incercare := NULL; NEW.publicare_inceput_la := NULL;
    NEW.fb_reach := NULL; NEW.fb_impresii := NULL; NEW.fb_reactii := NULL; NEW.fb_comentarii := NULL; NEW.fb_distribuiri := NULL; NEW.fb_stats_la := NULL;
    IF NEW.tip = 'santier' AND public.fn_marketing_santier_postabil(NEW.site_id) IS NOT TRUE THEN
      RAISE EXCEPTION 'MARKETING_SANTIER_NEPOSTABIL' USING ERRCODE = 'PT400';
    END IF;
    IF v_media THEN
      v_motiv := public.fn_marketing_media_lipsa(NEW.id, NEW.poze, NEW.clip);
      IF v_motiv IS NOT NULL THEN RAISE EXCEPTION '%', v_motiv USING ERRCODE = 'PT400'; END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE din client
  -- postare blocata (in publicare / la Facebook / publicata / anulata): singura scriere = "nu a aparut pe pagina" (de_verificat -> eroare)
  IF OLD.status NOT IN ('ciorna', 'eroare', 'aprobata') AND NOT (OLD.status = 'de_verificat' AND NEW.status = 'eroare') THEN
    NEW.updated_at := OLD.updated_at;
    IF NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'MARKETING_POSTARE_BLOCATA' USING ERRCODE = 'PT409';
    END IF;
    RETURN NEW;
  END IF;
  -- campurile serverului nu se schimba din client
  IF NEW.creat_de IS DISTINCT FROM OLD.creat_de OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.tip IS DISTINCT FROM OLD.tip
     OR NEW.canale IS DISTINCT FROM OLD.canale OR NEW.ai_generat IS DISTINCT FROM OLD.ai_generat
     OR NEW.publicat_de IS DISTINCT FROM OLD.publicat_de OR NEW.publicat_la IS DISTINCT FROM OLD.publicat_la
     OR NEW.fb_post_id IS DISTINCT FROM OLD.fb_post_id OR NEW.fb_permalink IS DISTINCT FROM OLD.fb_permalink OR NEW.fb_photo_ids IS DISTINCT FROM OLD.fb_photo_ids
     OR NEW.fb_video_id IS DISTINCT FROM OLD.fb_video_id OR NEW.ig_media_id IS DISTINCT FROM OLD.ig_media_id
     OR NEW.publicare_incercare IS DISTINCT FROM OLD.publicare_incercare OR NEW.publicare_inceput_la IS DISTINCT FROM OLD.publicare_inceput_la
     OR NEW.fb_reach IS DISTINCT FROM OLD.fb_reach OR NEW.fb_impresii IS DISTINCT FROM OLD.fb_impresii OR NEW.fb_reactii IS DISTINCT FROM OLD.fb_reactii
     OR NEW.fb_comentarii IS DISTINCT FROM OLD.fb_comentarii OR NEW.fb_distribuiri IS DISTINCT FROM OLD.fb_distribuiri OR NEW.fb_stats_la IS DISTINCT FROM OLD.fb_stats_la
     OR (NEW.eroare IS DISTINCT FROM OLD.eroare AND NEW.eroare IS NOT NULL) THEN
    RAISE EXCEPTION 'MARKETING_CAMP_SERVER' USING ERRCODE = '42501';
  END IF;
  IF NEW.site_id IS DISTINCT FROM OLD.site_id AND public.fn_marketing_santier_postabil(NEW.site_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'MARKETING_SANTIER_NEPOSTABIL' USING ERRCODE = 'PT400';
  END IF;
  IF v_media AND NEW.tip = 'libera' THEN
    v_motiv := public.fn_marketing_media_lipsa(NEW.id, NEW.poze, NEW.clip);
    IF v_motiv IS NOT NULL THEN RAISE EXCEPTION '%', v_motiv USING ERRCODE = 'PT400'; END IF;
  END IF;

  -- trecerile de stare permise clientului (lista alba, L20)
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_trecere := OLD.status || '>' || NEW.status;
    IF v_trecere IN ('ciorna>aprobata', 'eroare>aprobata') THEN
      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN
        RAISE EXCEPTION 'MARKETING_ACCES_REFUZAT' USING ERRCODE = '42501';
      END IF;
      IF NEW.text_postare !~ '[^[:space:]]' THEN
        RAISE EXCEPTION 'MARKETING_TEXT_GOL' USING ERRCODE = 'PT400';
      END IF;
      IF NEW.tip = 'santier' AND public.fn_marketing_santier_postabil(NEW.site_id) IS NOT TRUE THEN
        RAISE EXCEPTION 'MARKETING_SANTIER_NEPOSTABIL' USING ERRCODE = 'PT400';
      END IF;
      IF NEW.tip = 'libera' THEN
        v_motiv := coalesce(public.fn_marketing_media_lipsa(NEW.id, NEW.poze, NEW.clip),
                            CASE WHEN cardinality(NEW.poze) = 0 AND NEW.clip IS NULL THEN 'MARKETING_MEDIA_GOL' END);
        IF v_motiv IS NOT NULL THEN RAISE EXCEPTION '%', v_motiv USING ERRCODE = 'PT400'; END IF;
      END IF;
      NEW.aprobat_de := v_uid; NEW.aprobat_la := now(); NEW.eroare := NULL;
      NEW.programat_la := NULL; NEW.programat_de := NULL;
    ELSIF v_trecere = 'de_verificat>eroare' THEN
      -- omul a verificat pagina: postarea NU a aparut; abia acum se poate reaproba (o noua incercare)
      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN
        RAISE EXCEPTION 'MARKETING_ACCES_REFUZAT' USING ERRCODE = '42501';
      END IF;
      NEW.updated_at := OLD.updated_at; NEW.status := OLD.status; NEW.eroare := OLD.eroare;
      IF NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'MARKETING_POSTARE_BLOCATA' USING ERRCODE = 'PT409';
      END IF;
      NEW.status := 'eroare'; NEW.eroare := 'Verificat de om: postarea nu a aparut pe pagina.';
    ELSIF v_trecere NOT IN ('aprobata>ciorna', 'ciorna>anulata', 'eroare>anulata', 'eroare>ciorna') THEN
      RAISE EXCEPTION 'MARKETING_TRECERE_NEPERMISA' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.status <> 'aprobata' THEN
    -- in afara starii aprobate nu ramane nici aprobare, nici programare (reaprobarea scrie din nou aprobatorul)
    NEW.aprobat_de := NULL; NEW.aprobat_la := NULL; NEW.programat_la := NULL; NEW.programat_de := NULL;
  ELSIF OLD.status = 'aprobata' THEN
    -- ramane aprobata: aprobarea nu se rescrie; programarea = doar aprobatorul (anularea programarii = orice editor)
    IF NEW.aprobat_de IS DISTINCT FROM OLD.aprobat_de OR NEW.aprobat_la IS DISTINCT FROM OLD.aprobat_la THEN
      RAISE EXCEPTION 'MARKETING_CAMP_SERVER' USING ERRCODE = '42501';
    END IF;
    IF NEW.programat_la IS NULL THEN
      NEW.programat_de := NULL;
    ELSIF NEW.programat_la IS DISTINCT FROM OLD.programat_la OR NEW.programat_de IS DISTINCT FROM OLD.programat_de THEN
      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN
        RAISE EXCEPTION 'MARKETING_ACCES_REFUZAT' USING ERRCODE = '42501';
      END IF;
      NEW.programat_de := v_uid;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_marketing_postari_reguli BEFORE INSERT OR UPDATE ON public.marketing_postari
  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_reguli();

-- marketing_santiere: "postabil" doar owner-ul; updated_by / updated_at de la server; santierul randului nu se muta
CREATE FUNCTION public.fn_marketing_santiere_reguli() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_vechi boolean;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NULL OR NOT public.fn_marketing_poate_edita(v_uid) THEN
    RAISE EXCEPTION 'MARKETING_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      RAISE EXCEPTION 'MARKETING_CAMP_SERVER' USING ERRCODE = '42501';
    END IF;
    v_vechi := OLD.postabil;
  ELSE
    -- upsert-ul ecranului (INSERT ... ON CONFLICT): valoarea de comparat e cea din randul existent (fara rand = false)
    v_vechi := coalesce(public.fn_marketing_santier_postabil(NEW.site_id), false);
  END IF;
  IF NEW.postabil IS DISTINCT FROM v_vechi AND public.fn_marketing_nivel(v_uid) IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'MARKETING_POSTABIL_DOAR_OWNER' USING ERRCODE = '42501';
  END IF;
  NEW.updated_by := v_uid; NEW.updated_at := now();
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_marketing_santiere_reguli BEFORE INSERT OR UPDATE ON public.marketing_santiere
  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_santiere_reguli();

-- --- 5. Politicile si drepturile tabelelor --------------------------------------------------------------------------------------------------
DROP POLICY mk_post_del ON public.marketing_postari;
DROP POLICY mk_post_ins ON public.marketing_postari;
DROP POLICY mk_post_sel ON public.marketing_postari;
DROP POLICY mk_post_upd ON public.marketing_postari;
DROP POLICY mk_sant_ins ON public.marketing_santiere;
DROP POLICY mk_sant_sel ON public.marketing_santiere;
DROP POLICY mk_sant_upd ON public.marketing_santiere;
DROP POLICY mk_apr_sel ON public.marketing_aprobatori;
CREATE POLICY marketing_postari_citire ON public.marketing_postari FOR SELECT TO authenticated
  USING (public.fn_marketing_poate_vedea(auth.uid()));
CREATE POLICY marketing_postari_creare ON public.marketing_postari FOR INSERT TO authenticated
  WITH CHECK (public.fn_marketing_poate_edita(auth.uid()));
CREATE POLICY marketing_postari_modificare ON public.marketing_postari FOR UPDATE TO authenticated
  USING (public.fn_marketing_poate_edita(auth.uid())) WITH CHECK (public.fn_marketing_poate_edita(auth.uid()));
CREATE POLICY marketing_santiere_citire ON public.marketing_santiere FOR SELECT TO authenticated
  USING (public.fn_marketing_poate_vedea(auth.uid()));
CREATE POLICY marketing_santiere_creare ON public.marketing_santiere FOR INSERT TO authenticated
  WITH CHECK (public.fn_marketing_poate_edita(auth.uid()));
CREATE POLICY marketing_santiere_modificare ON public.marketing_santiere FOR UPDATE TO authenticated
  USING (public.fn_marketing_poate_edita(auth.uid())) WITH CHECK (public.fn_marketing_poate_edita(auth.uid()));
CREATE POLICY marketing_aprobatori_citire ON public.marketing_aprobatori FOR SELECT TO authenticated
  USING (public.fn_marketing_poate_vedea(auth.uid()));
-- anon: nimic; authenticated: doar ce foloseste ecranul (fara DELETE / TRUNCATE / REFERENCES / TRIGGER); service_role neschimbat
REVOKE ALL ON TABLE public.marketing_postari, public.marketing_santiere, public.marketing_aprobatori FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.marketing_postari_id_seq FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.marketing_postari, public.marketing_santiere TO authenticated;
GRANT SELECT ON TABLE public.marketing_aprobatori TO authenticated;
GRANT USAGE ON SEQUENCE public.marketing_postari_id_seq TO authenticated;

-- --- 6. Storage marketing-media (bucket NOU, privat) ----------------------------------------------------------------------------------------
CREATE POLICY marketing_media_citire ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'marketing-media'::text) AND public.fn_marketing_media_permis(name, 'select'));
CREATE POLICY marketing_media_incarcare ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'marketing-media'::text) AND public.fn_marketing_media_permis(name, 'insert'));
-- RESTRICTIVE pentru clienti: peste ORICE politica permisiva (de azi sau viitoare); fara modificare / mutare / stergere din client
CREATE POLICY marketing_media_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING ((bucket_id IS DISTINCT FROM 'marketing-media'::text) OR public.fn_marketing_media_permis(name, 'select'));
CREATE POLICY marketing_media_r_incarcare ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK ((bucket_id IS DISTINCT FROM 'marketing-media'::text) OR public.fn_marketing_media_permis(name, 'insert'));
CREATE POLICY marketing_media_r_modificare ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'marketing-media'::text) WITH CHECK (bucket_id IS DISTINCT FROM 'marketing-media'::text);
CREATE POLICY marketing_media_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'marketing-media'::text);
-- 200 MiB pe fisier (plafonul clipului; poza: 15 MiB, verificat la atasare); limita GLOBALA a proiectului trebuie sa fie >= 200 MiB
--   (Dashboard -> Storage -> Settings), altfel incarcarea clipurilor mari e refuzata de serviciu (vezi docs/marketing/MARKETING_CLIPURI.md).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('marketing-media', 'marketing-media', false, 209715200, ARRAY['image/jpeg', 'image/png', 'video/mp4']::text[]);

-- --- 7. Drepturile functiilor (Supabase da implicit EXECUTE tuturor: se retrag explicit) ----------------------------------------------------
REVOKE ALL ON FUNCTION public.fn_marketing_nivel(uuid), public.fn_marketing_poate_vedea(uuid), public.fn_marketing_poate_edita(uuid),
  public.fn_marketing_poate_aproba(uuid), public.fn_marketing_santier_postabil(integer), public.fn_marketing_media_forma(bigint, text[], text),
  public.fn_marketing_media_lipsa(bigint, text[], text), public.fn_marketing_media_permis(text, text), public.fn_marketing_postari_reguli(),
  public.fn_marketing_santiere_reguli()
  FROM PUBLIC, anon, authenticated, service_role;
-- politicile / trigger-ele ruleaza ca clientul; meta-publish (service_role) le cheama prin RPC (reverificarea aprobatorului, fisierele)
GRANT EXECUTE ON FUNCTION public.fn_marketing_nivel(uuid), public.fn_marketing_poate_vedea(uuid), public.fn_marketing_poate_edita(uuid),
  public.fn_marketing_poate_aproba(uuid), public.fn_marketing_santier_postabil(integer), public.fn_marketing_media_forma(bigint, text[], text),
  public.fn_marketing_media_lipsa(bigint, text[], text)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_marketing_media_permis(text, text) TO anon, authenticated;

-- --- 8. Postconditii + amprenta pentru revenire + stampilele Izometrie --------------------------------------------------------------------
DO $post$
BEGIN
  IF (SELECT string_agg(c.relname || '[' || coalesce((SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
              SELECT pg_get_userbyid(a.grantee)::text || '=' || a.privilege_type AS x FROM aclexplode(c.relacl) a
               WHERE a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) OR a.grantee = 0) q), '') || ']', ' ' ORDER BY c.relname)
        FROM pg_class c WHERE c.oid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass,
                                        'public.marketing_postari_id_seq'::regclass))
     IS DISTINCT FROM 'marketing_aprobatori[authenticated=SELECT] marketing_postari[authenticated=INSERT,authenticated=SELECT,authenticated=UPDATE]'
       || ' marketing_postari_id_seq[authenticated=USAGE] marketing_santiere[authenticated=INSERT,authenticated=SELECT,authenticated=UPDATE]' THEN
    RAISE EXCEPTION '20270315a post: drepturile clientilor nu sunt cele declarate';
  END IF;
  IF (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || (SELECT string_agg(pg_get_userbyid(r), '+' ORDER BY pg_get_userbyid(r)) FROM unnest(po.polroles) r), ',' ORDER BY po.polrelid::regclass::text, po.polname)
        FROM pg_policy po WHERE po.polrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)
           OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 15) = 'marketing_media'))
     IS DISTINCT FROM 'marketing_aprobatori.marketing_aprobatori_citire:r:true:authenticated,marketing_postari.marketing_postari_citire:r:true:authenticated,'
       || 'marketing_postari.marketing_postari_creare:a:true:authenticated,marketing_postari.marketing_postari_modificare:w:true:authenticated,'
       || 'marketing_santiere.marketing_santiere_citire:r:true:authenticated,marketing_santiere.marketing_santiere_creare:a:true:authenticated,'
       || 'marketing_santiere.marketing_santiere_modificare:w:true:authenticated,storage.objects.marketing_media_citire:r:true:authenticated,'
       || 'storage.objects.marketing_media_incarcare:a:true:authenticated,storage.objects.marketing_media_r_citire:r:false:anon+authenticated,'
       || 'storage.objects.marketing_media_r_incarcare:a:false:anon+authenticated,storage.objects.marketing_media_r_modificare:w:false:anon+authenticated,'
       || 'storage.objects.marketing_media_r_stergere:d:false:anon+authenticated' THEN
    RAISE EXCEPTION '20270315a post: politicile nu sunt cele declarate';
  END IF;
  IF (SELECT b.public IS FALSE AND b.file_size_limit = 209715200 AND b.allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'video/mp4']::text[]
        FROM storage.buckets b WHERE b.id = 'marketing-media') IS NOT TRUE THEN
    RAISE EXCEPTION '20270315a post: bucket-ul marketing-media nu e cel declarat';
  END IF;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(pg_temp.mk_acl(p.proacl, 'f'::"char", p.proowner), '-') || ':' || pg_get_userbyid(p.proowner)
                        || ':' || CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END, ' ' ORDER BY p.oid::regprocedure::text COLLATE "C")
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 13) = 'fn_marketing_')
     IS DISTINCT FROM 'fn_marketing_media_forma(bigint,text[],text)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:invoker'
       || ' fn_marketing_media_lipsa(bigint,text[],text)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_media_permis(text,text)=anon=EXECUTE,authenticated=EXECUTE,postgres=EXECUTE:postgres:definer'
       || ' fn_marketing_nivel(uuid)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_poate_aproba(uuid)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_poate_edita(uuid)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_poate_vedea(uuid)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_postari_reguli()=postgres=EXECUTE:postgres:invoker'
       || ' fn_marketing_santier_postabil(integer)=authenticated=EXECUTE,postgres=EXECUTE,service_role=EXECUTE:postgres:definer'
       || ' fn_marketing_santiere_reguli()=postgres=EXECUTE:postgres:invoker' THEN
    RAISE EXCEPTION '20270315a post: functiile fn_marketing_* nu sunt cele declarate';
  END IF;
  -- datele de azi: postarile existente sunt "de santier" si trec noile CHECK-uri (le-a verificat ALTER TABLE)
  IF EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.tip <> 'santier') THEN
    RAISE EXCEPTION '20270315a post: postari existente cu alt tip decat santier';
  END IF;
  EXECUTE format('COMMENT ON TABLE public.marketing_postari IS %L',
    'marketing_20270315a amprenta_inainte=' || current_setting('gazpet.mk_inainte', true) || ' amprenta_dupa=' || pg_temp.mk_amprenta());
  PERFORM set_config('gazpet.mk_inainte', '', true);
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270315a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.mk_amprenta();
DROP FUNCTION pg_temp.mk_acl(aclitem[], "char", oid);
