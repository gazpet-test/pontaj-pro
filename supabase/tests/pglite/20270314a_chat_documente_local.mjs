// Proba locala a migrarii 20270314a (Chat Web Gazpet, documente la agrafa) pe PGlite - NU atinge nicio baza reala.
// Rulare: node supabase/tests/pglite/20270314a_chat_documente_local.mjs [t1|t2|t3|t4 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: scheletul productiei din 20270312a (supabase/tests/20270312a_chat_web_schelet.sql) + date sintetice "de azi" + 20270312a APLICATA
// (ca pe productie), apoi 20270314a prin runner (marcajul legat de txid).
//   t1  aplicarea + testul supabase/tests/20270314a_chat_documente.test.sql (esec=0); testul nu lasa nimic; amprenta 20270312a (cea pe care o
//       cere 20270313a la aplicare) e ACEEASI inainte si dupa 20270314a (cele doua migrari se pot aplica in orice ordine); datele de azi neatinse
//   t2  revenirea = starea de dinainte; a doua revenire refuzata; reaplicare + test; a doua aplicare / fara marcaj refuzate; revenirea refuza cu
//       date (document, fisier in bucket) si la deriva (politica scoasa, drept dat, antet de functie schimbat, comentariul sters); PRE-ul refuza
//       (20270312a neaplicata, dependenta schimbata, bucket / politica existente, RLS oprit, porti rosii)
//   t3  mutanti peste starea migrata (fiecare slabeste O regula); testul SQL trebuie sa pice pe fiecare; mutant care nu se aplica = INVALID
//   t4  paritate: fn_chatdoc_nume_curat / fn_chatdoc_mime pe tabelul comun cu ecranul (src/chat/chatDocumente.cazuri.js) + idempotenta
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { ROOT, citeste, bazaChat, aplica as aplica312, caRunner } from './20270312a_chat_web_baza.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message + (e.where ? ' | ' + e.where : '')); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message) + (e && e.where ? ' | ' + e.where : '')); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }

const NUME = '20270314a_chat_documente'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const TEST = citeste('supabase/tests/20270314a_chat_documente.test.sql'), MIG312 = citeste('supabase/migrations/20270312a_chat_web_baza.sql')
const aplica = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, o)
const { CAZURI_NUME, CAZURI_TIP } = await import(pathToFileURL(join(ROOT, 'src/chat/chatDocumente.cazuri.js')).href)
const bloc = (t, nume) => { const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`); if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume); return t.slice(a, b) }

// date "de azi" (sintetice, NU reale): 2 chat-uri, membri, mesaje, o poza; un owner
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 4) i;
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT id, email, 'AZI ' || right(id::text, 2), 'manager_santier', right(id::text, 2) = '01' FROM auth.users WHERE id::text LIKE 'd0000000-%';
INSERT INTO public.internal_chats (id, name, chat_type, is_general, created_by, created_at, updated_at) VALUES
  (1, 'General', 'group', true, 'd0000000-0000-4000-8000-000000000001', '2026-01-01', '2026-12-01'),
  (2, 'Santier', 'group', false, 'd0000000-0000-4000-8000-000000000001', '2026-02-01', '2026-12-02');
SELECT setval('public.internal_chats_id_seq', 2);
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 1 + (i % 2), ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i < 3 THEN 'admin' ELSE 'member' END, '2026-01-01', '2026-12-01' FROM generate_series(1, 4) i;
INSERT INTO public.chat_messages (chat_id, sender_id, content, created_at, imagine_path)
  SELECT 1 + (i % 2), ('d0000000-0000-4000-8000-' || lpad((1 + i % 4)::text, 12, '0'))::uuid, 'mesaj ' || i, timestamptz '2026-11-01' + i * interval '1 hour',
         CASE WHEN i = 5 THEN '2/173500000005_abc.jpg' END FROM generate_series(1, 9) i;
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', '2/173500000005_abc.jpg', 'd0000000-0000-4000-8000-000000000002');
UPDATE public.internal_chats SET updated_at = timestamptz '2026-12-01' + (id - 1) * interval '1 day';
`
// baza de pornire: schelet + date + 20270312a aplicata (forma productiei de azi)
async function bazaAzi({ cu312 = true } = {}) { const db = await bazaChat(); await db.exec(DATE_AZI); if (cu312) await aplica312(db); await db.exec('RESET ROLE'); return db }

// starea comparata: amprenta 20270312a (din blocurile ei), politicile Storage, bucket-urile, functiile public (cu definitiile), tabelele public,
// stampilele Izometrie, comentariul fn_chat_creeaza, datele chat-ului si obiectele Storage
async function stare(db) {
  await db.exec('RESET ROLE'); await db.exec('SET search_path = public, pg_temp')
  await db.exec(bloc(MIG312, 'PIESE_CHAT v1') + bloc(MIG312, 'AMPRENTA_CHAT v2'))
  const r = (await db.query(`SELECT pg_temp.chat_web_amprenta() AS a312,
    (SELECT string_agg(polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polpermissive::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' | ' ORDER BY polrelid::regclass::text, polname)
       FROM pg_policy) AS pol,
    (SELECT string_agg(row(b.id, b.name, b.public, b.file_size_limit, b.allowed_mime_types)::text, ' | ' ORDER BY b.id) FROM storage.buckets b) AS bk,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f') AS fn,
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS tab,
    (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ' | ' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti%' OR p.proname = 'fn_chat_creeaza') AS com,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m) AS msg,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c) AS chats,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.bucket_id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.bucket_id, o.name), '')) FROM storage.objects o) AS obj,
    public.fn_izo_porti_lipsa()::text AS lipsa`)).rows[0]
  await db.exec('DROP FUNCTION pg_temp.chat_web_amprenta(); DROP FUNCTION pg_temp.chat_web_piese(); RESET search_path')
  return r
}
const egalStare = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const difera = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).join(', ')

async function testSql(db) {
  const note = []
  let eroare = null
  try {
    await db.exec('RESET ROLE'); await db.exec("SET clona.da = 'da'")
    await db.exec(TEST, { onNotice: x => note.push(x.message) })
  } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* anulata */ } }
  await db.exec('RESET ROLE'); await db.exec('RESET clona.da')
  const v = note.find(x => x.startsWith('TEST 20270314a: verificari=')) || ''
  const m = v.match(/verificari=(\d+) esec=(\d+)/)
  return { note, eroare, verificari: m ? +m[1] : 0, esecuri: m ? +m[2] : -1, nu: note.filter(x => x.startsWith('NU  ')) }
}
const asteaptaRefuz = async (p, re, m) => { try { await p; ok(false, m + ' (a trecut)') } catch (e) { ok(re.test(e.message), m + ' -> ' + e.message.slice(0, 140)) } }

if (ruleaza('t1')) {
  console.log('--- t1: aplicare + test SQL; amprenta 20270312a neschimbata')
  const db = await bazaAzi()
  const inainte = await stare(db)
  const coment312 = (await db.query(`SELECT obj_description('public.fn_chat_creeaza(text,text,text,uuid[])'::regprocedure, 'pg_proc') AS c`)).rows[0].c
  ok(inainte.a312 === coment312.match(/amprenta_dupa=([0-9a-f]{32})$/)[1], 't1 baza: amprenta 20270312a = cea din comentariul ei (cum o cere 20270313a)')
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea s-a aplicat (NOTICE: ' + jurnal.length + ')')
  const dupa = await stare(db)
  ok(dupa.a312 === inainte.a312, 't1 amprenta 20270312a ACEEASI dupa 20270314a (20270313a se poate aplica si dupa)')
  for (const k of ['msg', 'chats', 'obj']) ok(dupa[k] === inainte[k], `t1 datele de azi neatinse (${k})`)
  ok(dupa.lipsa === '{}', 't1 portile Izometrie verzi dupa')
  const r = await testSql(db)
  for (const x of r.nu) console.log('    ' + x)
  if (r.eroare) console.log('    eroare: ' + r.eroare)
  ok(!r.eroare && r.esecuri === 0 && r.verificari >= 80, `t1 testul SQL: verificari=${r.verificari} esec=${r.esecuri}`)
  ok(egalStare(await stare(db), dupa), 't1 testul nu lasa nimic (ROLLBACK)')
  await db.close()
}

if (ruleaza('t2')) {
  console.log('--- t2: revenire, refuzuri, reaplicare')
  {
    const db = await bazaAzi()
    const inainte = await stare(db)
    await aplica(db)
    const dupa = await stare(db)
    await revino(db)
    const rev = await stare(db)
    ok(egalStare(rev, inainte), 't2 dupa revenire = starea de dinainte' + (egalStare(rev, inainte) ? '' : ' (difera: ' + difera(rev, inainte) + ')'))
    await asteaptaRefuz(revino(db), /20270314a revenire/, 't2 a doua revenire refuzata')
    ok(egalStare(await stare(db), rev), 't2 a doua revenire n-a schimbat nimic')
    await aplica(db)
    ok(egalStare(await stare(db), dupa), 't2 reaplicarea = prima aplicare')
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    ok(!r.eroare && r.esecuri === 0, `t2 testul dupa reaplicare: verificari=${r.verificari} esec=${r.esecuri}`)
    await asteaptaRefuz(aplica(db), /20270314a: /, 't2 a doua aplicare refuzata')
    await asteaptaRefuz(revino(db, REV, { marcaj: false }), /garda start/, 't2 revenirea fara marcaj refuzata')
    // L14: date scrise dupa aplicare = revenirea refuza, nimic schimbat
    for (const [nume, sql, undo, re] of [
      ['fisier in bucket', `INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-documente', '1/e0000000-0000-4000-8000-000000000001.pdf', 'd0000000-0000-4000-8000-000000000002')`,
        `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.objects WHERE bucket_id = 'chat-documente'; SELECT set_config('storage.allow_delete_query', 'false', false)`, /fisiere in bucket/],
      ['document trimis', `INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5)
          SELECT 1, min(id), '1/e0000000-0000-4000-8000-000000000002.pdf', 'a.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o') FROM public.chat_messages WHERE chat_id = 1`,
        'DELETE FROM public.chat_documente', /documente trimise/],
      ['politica Storage scoasa', 'DROP POLICY chat_documente_r_citire ON storage.objects',
        `CREATE POLICY chat_documente_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated USING ((bucket_id IS DISTINCT FROM 'chat-documente'::text) OR public.fn_chatdoc_permis(name, owner_id, 'select', metadata))`, /deriva/],
      ['drept de scriere dat', 'GRANT INSERT ON public.chat_documente TO authenticated', 'REVOKE INSERT ON public.chat_documente FROM authenticated', /deriva/],
      ['antet schimbat (COST)', 'ALTER FUNCTION public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint) COST 5', 'ALTER FUNCTION public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint) COST 100', /deriva/],
      ['dependenta schimbata (fn_is_chat_member COST)', 'ALTER FUNCTION public.fn_is_chat_member(bigint, uuid) COST 5', 'ALTER FUNCTION public.fn_is_chat_member(bigint, uuid) COST 100', /deriva/],
      ['bucket-ul largit', `UPDATE storage.buckets SET file_size_limit = 52428800 WHERE id = 'chat-documente'`, `UPDATE storage.buckets SET file_size_limit = 26214400 WHERE id = 'chat-documente'`, /deriva/],
      ['comentariul sters', 'COMMENT ON TABLE public.chat_documente IS NULL', null, /comentariul/]]) {
      const comentariu = (await db.query(`SELECT obj_description('public.chat_documente'::regclass, 'pg_class') AS c`)).rows[0].c
      const s0 = await stare(db)
      await db.exec(sql)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), re, `t2 revenirea refuza (${nume})`)
      ok(egalStare(await stare(db), s1), `t2 refuzul (${nume}) n-a schimbat nimic`)
      await db.exec(undo || `COMMENT ON TABLE public.chat_documente IS '${comentariu.replace(/'/g, "''")}'`)
      ok(egalStare(await stare(db), s0), `t2 (${nume}): starea refacuta pentru pasul urmator`)
    }
    await revino(db)
    ok(egalStare(await stare(db), inainte), 't2 revenirea finala = starea de dinainte')
    await db.close()
  }
  {
    const db = await bazaAzi()
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db, MIG, { marcaj: false }), /garda start/, 't2 aplicarea fara marcaj refuzata')
    await asteaptaRefuz(caRunner(db, 'alt_nume', MIG), /garda start/, 't2 aplicarea cu marcajul altei migrari refuzata')
    ok(egalStare(await stare(db), s0), 't2 refuzurile garzii n-au schimbat nimic')
    await db.close()
  }
  {
    const db = await bazaAzi({ cu312: false })
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db), /20270312a nu e aplicata/, 't2 PRE: 20270312a neaplicata -> refuz')
    ok(egalStare(await stare(db), s0), 't2 PRE: 20270312a neaplicata -> nimic schimbat')
    await db.close()
  }
  for (const [nume, sql, re] of [
    ['fn_is_chat_member cu alt antet (COST)', 'ALTER FUNCTION public.fn_is_chat_member(bigint, uuid) COST 5', /fn_is_chat_member/],
    ['fn_is_app_owner cu alt corp', `CREATE OR REPLACE FUNCTION public.fn_is_app_owner(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`, /fn_is_app_owner/],
    ['bucket-ul exista deja', `INSERT INTO storage.buckets (id, name, public) VALUES ('chat-documente', 'chat-documente', true)`, /exista deja/],
    ['o politica numeste deja bucket-ul', `CREATE POLICY strain_doc ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat-documente')`, /numeste deja/],
    ['o functie fn_chatdoc_ exista', `CREATE FUNCTION public.fn_chatdoc_x() RETURNS int LANGUAGE sql AS 'SELECT 1'`, /exista deja/],
    ['RLS oprit pe storage.objects', 'ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY', /RLS-ul nu e activ/],
    ['portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie/],
    ['cheia (chat_id, id) lipseste', 'ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_reply_to_fkey; ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_chat_id_id_key', /forma lasata de 20270312a/]]) {
    const db = await bazaAzi()
    await db.exec(sql)
    const s1 = await stare(db)
    await asteaptaRefuz(aplica(db), re, `t2 PRE: ${nume} -> aplicarea refuzata`)
    ok(egalStare(await stare(db), s1), `t2 PRE: ${nume} -> nimic schimbat`)
    await db.close()
  }
}

// mutantii: fiecare slabeste O regula peste starea migrata; testul SQL trebuie sa pice
const fn = nume => {
  const a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); if (a < 0) throw new Error('functie lipsa ' + nume)
  const b = MIG.indexOf('$fn$;', a); return MIG.slice(a, b + 5).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
}
// inlocuirea cu functie: textul nou se pune EXACT (fara tiparele speciale ale lui replace, ex. $' sau $$)
const inloc = (t, vechi, nou) => { const k = t.split(vechi).length - 1; if (k !== 1) throw new Error(`mutant: "${vechi.slice(0, 60)}" apare de ${k} ori`); return t.replace(vechi, () => nou) }
const POL_CITIRE = `CREATE POLICY chat_documente_citire ON public.chat_documente FOR SELECT TO authenticated
  USING ((mesaj_id IS NOT NULL) AND (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()))
         AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = chat_documente.mesaj_id AND m.deleted = false));`
const MUTANTI = [
  ['clientii pot insera documente', () => 'GRANT INSERT ON public.chat_documente TO authenticated'],
  ['citirea randurilor pentru orice autentificat', () => 'DROP POLICY chat_documente_citire ON public.chat_documente; CREATE POLICY chat_documente_citire ON public.chat_documente FOR SELECT TO authenticated USING (true)'],
  ['citirea randurilor si pentru mesajele sterse', () => 'DROP POLICY chat_documente_citire ON public.chat_documente; ' + inloc(POL_CITIRE, ' AND m.deleted = false', '')],
  ['Storage incarcare fara membru', () => inloc(fn('fn_chatdoc_permis'), "IF p_op = 'insert' THEN\n    RETURN coalesce(public.fn_is_chat_member(v_chat, v_uid), false);", "IF p_op = 'insert' THEN\n    RETURN true;")],
  ['Storage cale fara uuid', () => inloc(fn('fn_chatdoc_permis'), "/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.][a-z0-9]{1,10}$'", "/[A-Za-z0-9_-]{1,100}[.][a-z0-9]{1,10}$'")],
  ['Storage fara lista pozitiva', () => inloc(fn('fn_chatdoc_permis'), "\n     OR public.fn_chatdoc_mime(split_part(p_name, '.', 2)) IS NULL THEN", ' THEN')],
  ['Storage citire si pentru mesaj sters', () => inloc(fn('fn_chatdoc_permis'), 'AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = v_doc.mesaj_id AND m.deleted = false)', '')],
  ['Storage citire pentru orice autentificat', () => inloc(fn('fn_chatdoc_permis'), "AND (coalesce(public.fn_is_chat_member(v_chat, v_uid), false) OR coalesce(public.fn_is_app_owner(v_uid), false));", ';')],
  ['Storage netrimis vizibil tuturor membrilor', () => inloc(fn('fn_chatdoc_permis'), 'RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);', 'RETURN coalesce(public.fn_is_chat_member(v_chat, v_uid), false);')],
  ['Storage stergere a fisierului netrimis de catre autor (regula veche)', () => "CREATE POLICY chat_documente_obiecte_stergere ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'chat-documente' AND owner_id = auth.uid()::text AND NOT EXISTS (SELECT 1 FROM public.chat_documente d WHERE d.cale = name)); "
    + "DROP POLICY chat_documente_r_stergere ON storage.objects; CREATE POLICY chat_documente_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id IS DISTINCT FROM 'chat-documente' OR owner_id = auth.uid()::text)"],
  ['Storage stratul restrictiv de stergere lasa autorul', () => "DROP POLICY chat_documente_r_stergere ON storage.objects; CREATE POLICY chat_documente_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id IS DISTINCT FROM 'chat-documente' OR owner_id = auth.uid()::text)"],
  ['trimite fara lacatul caii', () => inloc(fn('fn_chatdoc_trimite'), "  PERFORM pg_advisory_xact_lock(hashtext('chat-documente'), hashtext(p_cale));\n", '')],
  ['trimite cu lacatul pe alta cheie', () => inloc(fn('fn_chatdoc_trimite'), "hashtext('chat-documente'), hashtext(p_cale));", "hashtext('chat-documente'), hashtext(p_cale || '#'));")],
  ['amprenta cererii fara nume', () => inloc(fn('fn_chatdoc_trimite'), " || '|' || public.fn_chatdoc_nume_curat(p_nume)", '')],
  ['amprenta cererii fara citat', () => inloc(fn('fn_chatdoc_trimite'), " || '|' || coalesce(p_reply_to_id::text, '')", '')],
  ['amprenta cererii fara CHECK de forma', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_cerere_forma'],
  ['citire fara amprenta obiectului (obiect inlocuit dupa trimitere)', () => inloc(fn('fn_chatdoc_permis'), ' AND p_meta IS NOT NULL AND md5(p_meta::text) = v_doc.obiect_md5', '')],
  ['amprenta obiectului fara CHECK de forma', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_obiect_forma'],
  ['trimite cu amprenta obiectului constanta', () => inloc(fn('fn_chatdoc_trimite'), 'md5(v_meta::text));', "md5(''));")],
  ['Storage fara stratul restrictiv de citire', () => 'DROP POLICY chat_documente_r_citire ON storage.objects'],
  ['Storage fara stratul restrictiv de incarcare', () => 'DROP POLICY chat_documente_r_incarcare ON storage.objects'],
  ['Storage fara stratul restrictiv de modificare', () => 'DROP POLICY chat_documente_r_modificare ON storage.objects'],
  ['Storage fara stratul restrictiv de stergere', () => 'DROP POLICY chat_documente_r_stergere ON storage.objects'],
  ['trimite fara verificarea membrului', () => inloc(fn('fn_chatdoc_trimite'), "IF NOT coalesce(public.fn_is_chat_member(p_chat_id, v_uid), false) THEN", 'IF false THEN')],
  ['trimite fara verificarea autorului fisierului', () => inloc(fn('fn_chatdoc_trimite'), 'IF v_owner IS DISTINCT FROM v_uid::text THEN', 'IF false THEN')],
  ['trimite fara plafonul de marime', () => inloc(fn('fn_chatdoc_trimite'), 'IF v_marime NOT BETWEEN 1 AND 26214400 THEN', 'IF false THEN') + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_marime_limite'],
  ['trimite fara tipul din metadate', () => inloc(fn('fn_chatdoc_trimite'), "IF (v_meta ->> 'mimetype') IS DISTINCT FROM public.fn_chatdoc_mime(v_ext) THEN", 'IF false THEN')],
  ['trimite fara marimea obligatorie in metadate', () => inloc(fn('fn_chatdoc_trimite'), "IF jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number' OR (v_meta ->> 'size') !~ '^[0-9]{1,12}$' THEN", "IF false THEN") .replace('v_marime := (v_meta ->> \'size\')::bigint;', "v_marime := coalesce((v_meta ->> 'size')::bigint, 1);")],
  ['trimite cu numele din client (necuratat)', () => inloc(fn('fn_chatdoc_trimite'), 'v_nume := public.fn_chatdoc_nume_curat(p_nume);', 'v_nume := p_nume;')],
  ['trimite fara extensia numelui', () => inloc(fn('fn_chatdoc_trimite'), " OR lower(substring(v_nume FROM '[.]([A-Za-z0-9]{1,10})$')) IS DISTINCT FROM v_ext THEN", ' THEN') + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_nume_forma'],
  ['trimite: cheia refolosita intoarce mesajul vechi si pentru alt document', () => inloc(fn('fn_chatdoc_trimite'), 'IF v_vechi.cerere_md5 IS NOT DISTINCT FROM v_cerere THEN', 'IF true THEN')],
  ['trimite: calea fara chat-ul', () => inloc(fn('fn_chatdoc_trimite'), "IF p_cale !~ ('^' || p_chat_id::text || '/", "IF p_cale !~ ('^[0-9]+/")
    + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_cale_forma'],
  ['fisierul in doua mesaje', () => inloc(fn('fn_chatdoc_trimite'), 'IF EXISTS (SELECT 1 FROM public.chat_documente d WHERE d.cale = p_cale) THEN', 'IF false THEN') + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_cale_key'],
  ['doua documente pe mesaj', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_mesaj_key'],
  ['documentul in alt chat decat mesajul', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_mesaj_fkey; ALTER TABLE public.chat_documente ADD CONSTRAINT m_fk FOREIGN KEY (mesaj_id) REFERENCES public.chat_messages (id) ON DELETE SET NULL'],
  ['mesajul sters definitiv sterge si randul', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_mesaj_fkey; ALTER TABLE public.chat_documente ADD CONSTRAINT m_fk FOREIGN KEY (chat_id, mesaj_id) REFERENCES public.chat_messages (chat_id, id) ON DELETE CASCADE'],
  ['numele fara scoaterea bidi', () => inloc(fn('fn_chatdoc_nume_curat'), 'UNION ALL SELECT generate_series(8234, 8238) ', '')],
  ['lista pozitiva cu html', () => inloc(fn('fn_chatdoc_mime'), "WHEN 'zip' THEN 'application/zip'", "WHEN 'zip' THEN 'application/zip'\n    WHEN 'html' THEN 'text/html'")],
  ['bucket-ul accepta svg', () => "UPDATE storage.buckets SET allowed_mime_types = allowed_mime_types || ARRAY['image/svg+xml'] WHERE id = 'chat-documente'"],
  ['bucket-ul public', () => "UPDATE storage.buckets SET public = true WHERE id = 'chat-documente'"],
  ['bucket-ul de 50 MiB', () => "UPDATE storage.buckets SET file_size_limit = 52428800 WHERE id = 'chat-documente'"],
  ['clientii cheama fn_chatdoc_mime', () => 'GRANT EXECUTE ON FUNCTION public.fn_chatdoc_mime(text) TO authenticated'],
]

if (ruleaza('t3')) {
  console.log('--- t3: mutanti peste starea migrata (' + MUTANTI.length + ')')
  const db = await bazaAzi()
  await aplica(db)
  const s0 = await stare(db)
  for (const [nume, f] of MUTANTI) {
    let sql
    try { sql = f() } catch (e) { ok(false, `t3 mutant INVALID (${nume}): ${e.message}`); continue }
    try { await db.exec('BEGIN'); await db.exec(sql) } catch (e) { try { await db.exec('ROLLBACK') } catch { /* */ } ok(false, `t3 mutant INVALID (${nume}): nu se aplica: ${e.message.slice(0, 120)}`); continue }
    const r = await testSql(db)
    try { await db.exec('ROLLBACK') } catch { /* deja anulata */ }
    ok(r.esecuri > 0 || !!r.eroare, `t3 prins: ${nume} -> ` + (r.nu.length ? r.nu.slice(0, 2).map(x => x.slice(4, 80)).join(' ; ') : (r.eroare || 'NIMIC').slice(0, 100)))
    if (!egalStare(await stare(db), s0)) { ok(false, `t3 starea nu s-a refacut dupa mutantul ${nume}`); break }
  }
  await db.exec('BEGIN')
  const r = await testSql(db)
  try { await db.exec('ROLLBACK') } catch { /* */ }
  ok(!r.eroare && r.esecuri === 0, `t3 control (fara mutant, aceeasi forma): verificari=${r.verificari} esec=${r.esecuri}`)
  await db.close()
}

if (ruleaza('t4')) {
  console.log('--- t4: paritate cu ecranul (tabelul comun de cazuri) + idempotenta')
  const db = await bazaAzi()
  await aplica(db)
  await db.exec('RESET ROLE')
  for (const [intrare, astept] of CAZURI_NUME) {
    const r = (await db.query('SELECT public.fn_chatdoc_nume_curat($1) AS a, public.fn_chatdoc_nume_curat(public.fn_chatdoc_nume_curat($1)) AS b', [intrare])).rows[0]
    ok(r.a === astept && r.b === astept, `t4 nume ${JSON.stringify(intrare)} -> ${JSON.stringify(r.a)}` + (r.a === astept ? '' : ` (astepta ${JSON.stringify(astept)})`) + (r.b === r.a ? '' : ' (NU e idempotent)'))
  }
  for (const [ext, astept] of CAZURI_TIP) {
    const r = (await db.query('SELECT public.fn_chatdoc_mime($1) AS m', [ext])).rows[0]
    ok(r.m === astept, `t4 tip ${JSON.stringify(ext)} -> ${r.m}`)
  }
  const bk = (await db.query(`SELECT allowed_mime_types AS t FROM storage.buckets WHERE id = 'chat-documente'`)).rows[0].t
  ok(JSON.stringify([...bk].sort()) === JSON.stringify(CAZURI_TIP.filter(x => x[1]).map(x => x[1]).sort()), 't4 tipurile bucket-ului = exact lista pozitiva din tabelul comun')
  await db.close()
}

console.log(`VERDICT ${NUME} local: verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
