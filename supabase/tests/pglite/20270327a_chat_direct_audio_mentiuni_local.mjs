// Proba locala a migrarii 20270327a (Chat Web Gazpet, etapa 3: conversatii in doi, audio, notificare la mentiune) pe PGlite - NU atinge nicio
// baza reala. Rulare: node supabase/tests/pglite/20270327a_chat_direct_audio_mentiuni_local.mjs [t1|t2|...|t7 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: scheletul productiei (20270312a) + date sintetice "de azi" + 20270312a, 20270313a, 20270314a APLICATE (ca pe productie), apoi
// 20270327a prin runner (marcajul legat de txid).
//   t1  aplicarea + testul supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql (esec=0, cu vectorii comuni); testul nu lasa nimic;
//       datele de azi neatinse; testele 20270312a / 20270313a / 20270314a rulate DUPA 20270327a: doar esecurile declarate (forma schimbata
//       intentionat: politicile owner-ului, bucket-ul cu audio), restul verde; (r3) controlul 0e = fisierul runner-ului (scripts/control_0e.sql)
//       pe toata baza: 0 randuri; forma r2 (set_config in fn_chat_direct_deschide) = exact un rand, prins
//   t2  revenirea = starea de dinainte (inclusiv amprentele 20270312a / 13a / 14a, iar exacte); a doua revenire refuzata; reaplicare = prima
//       aplicare; a doua aplicare / fara marcaj refuzate; revenirea refuza cu date noi (conversatie in doi, document / fisier audio) si la deriva;
//       ordinea revenirilor: 14a / 13a / 12a refuza cat 20270327a e aplicata; lantul 27a -> 14a -> 13a -> 12a trece; PRE-ul refuza
//   t3  mutanti peste starea migrata (fiecare slabeste O regula); testul SQL trebuie sa pice pe fiecare; mutant care nu se aplica = INVALID
//   t4  paritate: mentiunile JS (src/chat/chatMentiuni.js) si SQL pe vectorii comuni (aceleasi asteptari, divergentele declarate); tipurile audio
//   t5  masuratori: trigger-ul mesajelor noi intr-un grup de 30 (fara / cu mentiune) fata de 20270313a; deschideri alternante = un chat
//   t6  (r2) baza cu colatia implicita ICU en-US (ca productia / clona): forma r1 a pieselor e refuzata (defectul din review), forma r2 se
//       aplica, testul SQL trece, revenirea = starea de dinainte, reaplicarea = prima aplicare; control: pe colatia C forma r1 trecea
//   t7  (r2) plafonul tranzactiei: migrarea si revenirea refuza fara plafon / alt plafon / marcaj din alta tranzactie, nimic schimbat;
//       NOTICE LOCK_CHAT_MS; plafonul si portile verificate inaintea lacatelor
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { ROOT, citeste, bazaEt3, aplica, revino, caRunner, F_MIG, F_REV, F_TEST, F_VECTORI, F_AUDIO, NUME, NUME_REV, revino314, revino313, revino312 }
  from './20270327a_chat_et3_baza.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message + (e.where ? ' | ' + e.where : '')); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message) + (e && e.where ? ' | ' + e.where : '')); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }

const MIG = citeste(F_MIG), REV = citeste(F_REV), TEST = citeste(F_TEST), VECTORI = citeste(F_VECTORI)
const V = JSON.parse(VECTORI), AUDIO = JSON.parse(citeste(F_AUDIO))
const { mentioneaza } = await import(pathToFileURL(join(ROOT, 'src/chat/chatMentiuni.js')).href)
const bloc = (t, nume) => { const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`); if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume); return t.slice(a, b) }
const BLOCURI = ['PIESE_CHAT v1', 'AMPRENTA_CHAT v2', 'AMPRENTA_PUSH v1', 'AMPRENTA_DOC v1'].map(b => bloc(MIG, b)).join('\n')

// starea comparata: amprentele 20270312a / 13a / 14a (din blocurile lor), toate politicile, bucket-urile, functiile public (definitie + ACL),
// relatiile public (tip + ACL), triggerele, comentariile (porti, fn_chat_creeaza, chat_push_coada, chat_documente), datele chat-ului
async function stare(db) {
  await db.exec('RESET ROLE'); await db.exec('SET search_path = public, pg_temp')
  await db.exec(BLOCURI)
  const r = (await db.query(`SELECT pg_temp.chat_web_amprenta() AS a312, pg_temp.chat_push_amprenta() AS apush, pg_temp.chatdoc_amprenta() AS adoc,
    (SELECT string_agg(polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polpermissive::text || ':' || array_to_string(polroles::regrole[]::text[], '+')
       || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' | ' ORDER BY polrelid::regclass::text, polname)
       FROM pg_policy) AS pol,
    (SELECT string_agg(row(b.id, b.name, b.public, b.file_size_limit, b.allowed_mime_types)::text, ' | ' ORDER BY b.id) FROM storage.buckets b) AS bk,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f') AS fn,
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS tab,
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ' | ' ORDER BY 1)
       FROM pg_trigger t WHERE NOT t.tgisinternal) AS trg,
    (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ' | ' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti%' OR p.proname = 'fn_chat_creeaza') AS com,
    (SELECT string_agg(c.relname || '=' || coalesce(obj_description(c.oid, 'pg_class'), '-'), ' | ' ORDER BY c.relname) FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_coada', 'chat_documente', 'chat_directe')) AS comt,
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY 1) FROM pg_attribute a
       WHERE a.attrelid = 'public.chat_documente'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.chat_documente'::regclass) AS con,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m) AS msg,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m) AS mem,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c) AS chats,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.bucket_id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.bucket_id, o.name), '')) FROM storage.objects o) AS obj,
    public.fn_izo_porti_lipsa()::text AS lipsa`)).rows[0]
  await db.exec(`DROP FUNCTION pg_temp.chat_web_amprenta(); DROP FUNCTION pg_temp.chat_web_piese(); DROP FUNCTION pg_temp.chat_push_amprenta();
    DROP FUNCTION pg_temp.chatdoc_amprenta(); RESET search_path`)
  return r
}
const egalStare = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const difera = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).join(', ')
const comentariu = async (db, sql) => (await db.query(sql)).rows[0].c

async function testSql(db, text = TEST, tag = '20270327a') {
  const note = []
  let eroare = null
  try {
    await db.exec('RESET ROLE'); await db.exec("SET clona.da = 'da'")
    await db.query("SELECT set_config('clona.vectori_mentiuni', $1, false)", [VECTORI])
    await db.exec(text, { onNotice: x => note.push(x.message) })
  } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* anulata */ } }
  await db.exec('RESET ROLE'); await db.exec('RESET clona.da'); await db.exec('RESET clona.vectori_mentiuni')
  const v = note.find(x => x.startsWith(`TEST ${tag}: verificari=`)) || ''
  const m = v.match(/verificari=(\d+) esec=(\d+)/)
  return { note, eroare, verificari: m ? +m[1] : 0, esecuri: m ? +m[2] : -1, nu: note.filter(x => x.startsWith('NU  ')) }
}
const asteaptaRefuz = async (p, re, m) => { try { await p; ok(false, m + ' (a trecut)') } catch (e) { ok(re.test(e.message), m + ' -> ' + e.message.slice(0, 140)) } }
const stareClona = async db => { await db.exec('RESET ROLE'); return (await db.query(citeste('supabase/tests/20270327a_chat_direct_audio_mentiuni_stare.sql'))).rows[0].stare_327a }
const COM_327 = `SELECT obj_description('public.chat_directe'::regclass, 'pg_class') AS c`
// corpul unei functii din migrare, ca CREATE OR REPLACE (pentru mutanti)
const fn = nume => {
  let a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`)
  if (a < 0) a = MIG.indexOf(`CREATE OR REPLACE FUNCTION public.${nume}(`)
  if (a < 0) throw new Error('functie lipsa ' + nume)
  const b = MIG.indexOf('$fn$;', a); return MIG.slice(a, b + 5).replace(/^CREATE FUNCTION/, 'CREATE OR REPLACE FUNCTION')
}
// inlocuirea cu functie: textul nou se pune EXACT (fara tiparele speciale ale lui replace, ex. $' sau $$)
const inloc = (t, vechi, nou) => { const k = t.split(vechi).length - 1; if (k !== 1) throw new Error(`mutant: "${vechi.slice(0, 60)}" apare de ${k} ori`); return t.replace(vechi, () => nou) }
// r3: controlul 0e al runner-ului, fisierul exact (scripts/control_0e.sql), ca postgres
const C0E = citeste('scripts/control_0e.sql')
const control0e = async db => { await db.exec('RESET ROLE'); return (await db.query(C0E)).rows }
// r3: forma r2 a functiei publice (set_config pentru asteptarea de 200 ms, inainte de scriere) = defectul prins de 0e pe clona
const MUTANT_0E = () => inloc(fn('fn_chat_direct_deschide'), '  RETURN public.fn_chat_direct_creeaza(v_mic, v_mare);',
  "  PERFORM set_config('lock_timeout', '200ms', true);\n  RETURN public.fn_chat_direct_creeaza(v_mic, v_mare);")

if (ruleaza('t1')) {
  console.log('--- t1: aplicare + test SQL; datele de azi; testele etapelor 1-2 dupa 20270327a')
  const db = await bazaEt3()
  const inainte = await stare(db)
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea s-a aplicat (NOTICE: ' + jurnal.length + ')')
  const dupa = await stare(db)
  for (const k of ['msg', 'mem', 'chats', 'obj']) ok(dupa[k] === inainte[k], `t1 datele de azi neatinse (${k})`)
  ok(dupa.lipsa === '{}', 't1 portile Izometrie verzi dupa')
  const com = await comentariu(db, COM_327)
  const j = JSON.parse(com.replace(/^chat_et3_20270327a /, ''))
  ok(j.a312_inainte === inainte.a312 && j.push_inainte === inainte.apush && j.doc_inainte === inainte.adoc, 't1 comentariul pastreaza amprentele de dinainte (12a / 13a / 14a)')
  ok(j.a312_dupa === dupa.a312 && j.push_dupa === dupa.apush && j.doc_dupa === dupa.adoc, 't1 comentariul pastreaza amprentele de dupa')
  const r = await testSql(db)
  for (const x of r.nu) console.log('    ' + x)
  if (r.eroare) console.log('    eroare: ' + r.eroare)
  ok(!r.eroare && r.esecuri === 0 && r.verificari >= 150, `t1 testul SQL: verificari=${r.verificari} esec=${r.esecuri}`)
  ok(egalStare(await stare(db), dupa), 't1 testul nu lasa nimic (ROLLBACK)')
  // r3: controlul 0e = FISIERUL runner-ului (scripts/control_0e.sql), pe toata baza; apoi forma r2 (set_config in functia publica) = prinsa
  const z = await control0e(db)
  for (const x of z) console.log('    0e: ' + x.functie + ' -> ' + x.motive)
  ok(z.length === 0, `t1 controlul 0e (scripts/control_0e.sql) dupa aplicare: ${z.length} randuri`)
  await db.exec('BEGIN'); await db.exec(MUTANT_0E())
  const zm = await control0e(db)
  await db.exec('ROLLBACK')
  ok(zm.length === 1 && /^(public\.)?fn_chat_direct_deschide\(uuid\)$/.test(zm[0].functie) && zm[0].motive.split(',').includes('set_config'),
    't1 controlul 0e prinde set_config readus in fn_chat_direct_deschide (forma r2): ' + zm.map(x => x.functie + ' ' + x.motive).join(' | '))
  ok(egalStare(await stare(db), dupa), 't1 proba 0e nu lasa nimic')
  // testele etapelor anterioare, pe forma noua: esecurile asteptate sunt EXACT cele declarate (schimbari intentionate ale contractului)
  for (const [tag, f, astept] of [
    ['20270312a', 'supabase/tests/20270312a_chat_web.test.sql', []],
    ['20270313a', 'supabase/tests/20270313a_chat_web_push.test.sql', []],
    ['20270314a', 'supabase/tests/20270314a_chat_documente.test.sql', ['L bucket-ul: privat, 25 MiB, 14 tipuri']]]) {
    const x = await testSql(db, citeste(f), tag)
    const nu = x.nu.map(s => s.slice(4))
    const neasteptate = nu.filter(s => !astept.some(a => s.startsWith(a)))
    for (const s of neasteptate) console.log('    ' + s)
    ok(x.verificari > 0 && neasteptate.length === 0 && astept.every(a => nu.some(s => s.startsWith(a))),
      `t1 testul ${tag} dupa 20270327a: verificari=${x.verificari} esec=${x.esecuri} (asteptate: ${astept.length ? astept.join('; ') : 'niciunul'})` + (x.eroare && neasteptate.length ? ' | ' + x.eroare.slice(0, 100) : ''))
    ok(egalStare(await stare(db), dupa), `t1 testul ${tag} nu lasa nimic`)
  }
  await db.close()
}

if (ruleaza('t2')) {
  console.log('--- t2: revenire, refuzuri, reaplicare, ordinea revenirilor')
  {
    const db = await bazaEt3()
    const inainte = await stare(db)
    const sc0 = await stareClona(db)
    await aplica(db)
    const dupa = await stare(db)
    const sc1 = await stareClona(db)
    await revino(db)
    const rev = await stare(db)
    ok(/^[0-9a-f]{32}$/.test(sc0) && sc1 !== sc0 && await stareClona(db) === sc0, 't2 starea scriptului de clona (_stare.sql): alta dupa aplicare, aceeasi dupa revenire')
    ok(egalStare(rev, inainte), 't2 dupa revenire = starea de dinainte' + (egalStare(rev, inainte) ? '' : ' (difera: ' + difera(rev, inainte) + ')'))
    await asteaptaRefuz(revino(db), /20270327a revenire/, 't2 a doua revenire refuzata')
    ok(egalStare(await stare(db), rev), 't2 a doua revenire n-a schimbat nimic')
    await aplica(db)
    ok(egalStare(await stare(db), dupa), 't2 reaplicarea = prima aplicare')
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    ok(!r.eroare && r.esecuri === 0, `t2 testul dupa reaplicare: verificari=${r.verificari} esec=${r.esecuri}`)
    await asteaptaRefuz(aplica(db), /20270327a: /, 't2 a doua aplicare refuzata')
    await asteaptaRefuz(revino(db, REV, { marcaj: false }), /garda start/, 't2 revenirea fara marcaj refuzata')
    // ordinea revenirilor: cele vechi refuza cat 20270327a e aplicata (amprentele lor nu mai sunt cele lasate de ele)
    for (const [nume, f] of [['20270314a', revino314], ['20270313a', revino313], ['20270312a', revino312]]) {
      const s0 = await stare(db)
      await asteaptaRefuz(f(db), /./, `t2 revenirea ${nume} refuza cat 20270327a e aplicata`)
      ok(egalStare(await stare(db), s0), `t2 refuzul revenirii ${nume} n-a schimbat nimic`)
    }
    // L14: date scrise dupa aplicare = revenirea refuza, nimic schimbat
    const JWT = uid => `SELECT set_config('request.jwt.claim.sub', '${uid}', false), set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false)`
    const FARA_JWT = `SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`
    for (const [nume, sql, undo, re] of [
      ['conversatie in doi', `${JWT('d0000000-0000-4000-8000-000000000002')}; SELECT public.fn_chat_direct_deschide('d0000000-0000-4000-8000-000000000003'); ${FARA_JWT}`,
        "DELETE FROM public.internal_chats WHERE chat_type = 'direct'; SELECT setval('public.internal_chats_id_seq', 2)", /conversatii in doi/],
      ['document audio', `INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5)
          SELECT 1, min(id), '1/e0000000-0000-4000-8000-000000000001.m4a', 'a.m4a', 'm4a', 'audio/mp4', 1, md5('x'), md5('o') FROM public.chat_messages WHERE chat_id = 1`,
        'DELETE FROM public.chat_documente', /documente audio/],
      ['fisier audio in bucket', `INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES ('chat-documente', '1/e0000000-0000-4000-8000-000000000002.ogg', 'd0000000-0000-4000-8000-000000000002', '{"size": 1, "mimetype": "audio/ogg"}')`,
        `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.objects WHERE bucket_id = 'chat-documente'; SELECT set_config('storage.allow_delete_query', 'false', false)`, /fisiere audio/],
      ['politica schimbata', 'ALTER POLICY chats_select_member ON public.internal_chats USING (public.fn_is_chat_member(id, auth.uid()))',
        'ALTER POLICY chats_select_member ON public.internal_chats USING (public.fn_is_chat_member(id, auth.uid()) OR public.fn_chat_owner_peste(id, auth.uid()))', /deriva/],
      ['drept dat pe chat_directe', 'GRANT SELECT ON public.chat_directe TO authenticated', 'REVOKE SELECT ON public.chat_directe FROM authenticated', /deriva/],
      ['antet schimbat (COST) pe o functie rescrisa', 'ALTER FUNCTION public.fn_chat_push_motiv(bigint, text) COST 5', 'ALTER FUNCTION public.fn_chat_push_motiv(bigint, text) COST 100', /deriva/],
      ['antet schimbat (COST) pe o functie noua', 'ALTER FUNCTION public.fn_chat_owner_peste(bigint, uuid) COST 5', 'ALTER FUNCTION public.fn_chat_owner_peste(bigint, uuid) COST 100', /deriva/],
      ['trigger oprit', 'ALTER TABLE public.chat_messages DISABLE TRIGGER tg_chat_direct_mesaj', 'ALTER TABLE public.chat_messages ENABLE TRIGGER tg_chat_direct_mesaj', /deriva/],
      ['bucket-ul schimbat', `UPDATE storage.buckets SET file_size_limit = 52428800 WHERE id = 'chat-documente'`, `UPDATE storage.buckets SET file_size_limit = 26214400 WHERE id = 'chat-documente'`, /./],
      ['comentariul sters', 'COMMENT ON TABLE public.chat_directe IS NULL', null, /comentariul/],
      ['definitia salvata modificata', null, null, /./]]) {
      const com = await comentariu(db, COM_327)
      const s0 = await stare(db)
      let sqlEf = sql
      if (sqlEf === null) {
        // o definitie salvata (base64) inlocuita cu alta functie valida: md5-ul salvat nu se mai potriveste
        const jj = JSON.parse(com.replace(/^chat_et3_20270327a /, ''))
        const k = Object.keys(jj.defs)[0]
        jj.defs[k].b64 = Buffer.from('CREATE OR REPLACE FUNCTION public.' + k.split('(')[0] + '() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$').toString('base64')
        sqlEf = `COMMENT ON TABLE public.chat_directe IS '${('chat_et3_20270327a ' + JSON.stringify(jj)).replace(/'/g, "''")}'`
      }
      await db.exec(sqlEf)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), re, `t2 revenirea refuza (${nume})`)
      ok(egalStare(await stare(db), s1), `t2 refuzul (${nume}) n-a schimbat nimic`)
      await db.exec(undo || `COMMENT ON TABLE public.chat_directe IS '${com.replace(/'/g, "''")}'`)
      ok(egalStare(await stare(db), s0), `t2 (${nume}): starea refacuta pentru pasul urmator`)
    }
    await revino(db)
    ok(egalStare(await stare(db), inainte), 't2 revenirea finala = starea de dinainte')
    // lantul complet: 27a (deja), 14a, 13a, 12a
    await revino314(db); ok(true, 't2 lant: revenirea 20270314a trece dupa 20270327a')
    await revino313(db); ok(true, 't2 lant: revenirea 20270313a trece')
    await revino312(db); ok(true, 't2 lant: revenirea 20270312a trece')
    await db.close()
  }
  {
    const db = await bazaEt3()
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db, MIG, { marcaj: false }), /garda start/, 't2 aplicarea fara marcaj refuzata')
    await asteaptaRefuz(caRunner(db, 'alt_nume', MIG), /garda start/, 't2 aplicarea cu marcajul altei migrari refuzata')
    ok(egalStare(await stare(db), s0), 't2 refuzurile garzii n-au schimbat nimic')
    await db.close()
  }
  for (const [nume, opt, re] of [['20270313a neaplicata', { cu313: false }, /20270313a/], ['20270314a neaplicata', { cu314: false }, /20270314a/]]) {
    const db = await bazaEt3(opt)
    const s0 = await stare(db).catch(() => null)
    await asteaptaRefuz(aplica(db), re, `t2 PRE: ${nume} -> refuz`)
    if (s0) ok(egalStare(await stare(db), s0), `t2 PRE: ${nume} -> nimic schimbat`)
    await db.close()
  }
  for (const [nume, sql, re] of [
    ['fn_is_app_owner cu alt corp', `CREATE OR REPLACE FUNCTION public.fn_is_app_owner(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`, /./],
    ['o politica a chat-ului schimbata', 'ALTER POLICY chats_select_member ON public.internal_chats USING (true)', /./],
    ['functia de notificare schimbata (COST)', 'ALTER FUNCTION public.fn_chat_push_continut(bigint, uuid) COST 5', /./],
    ['bucket-ul documentelor schimbat', `UPDATE storage.buckets SET allowed_mime_types = allowed_mime_types || ARRAY['audio/mpeg'] WHERE id = 'chat-documente'`, /./],
    ['exista deja un chat in doi', `INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('x', 'direct', 'd0000000-0000-4000-8000-000000000001')`, /nu sunt grupuri/],
    ['o functie noua exista deja', `CREATE FUNCTION public.fn_chat_owner_peste(bigint, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false'`, /exista deja/],
    ['RLS oprit pe chat_messages', 'ALTER TABLE public.chat_messages DISABLE ROW LEVEL SECURITY', /RLS/],
    ['portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie/]]) {
    const db = await bazaEt3()
    await db.exec(sql)
    const s1 = await stare(db)
    await asteaptaRefuz(aplica(db), re, `t2 PRE: ${nume} -> aplicarea refuzata`)
    ok(egalStare(await stare(db), s1), `t2 PRE: ${nume} -> nimic schimbat`)
    await db.close()
  }
}

// mutantii: fiecare slabeste O regula peste starea migrata; testul SQL trebuie sa pice (fn / inloc / MUTANT_0E: sus, folosite si in t1)
const OWNER = 'public.fn_is_app_owner(auth.uid())'
const MUTANTI = [
  ['regula owner-ului fara exceptia conversatiilor in doi', () => inloc(fn('fn_chat_owner_peste'), ' AND NOT public.fn_chat_e_direct(p_chat_id)', '')],
  ['chats_select_member cu owner-ul vechi', () => `ALTER POLICY chats_select_member ON public.internal_chats USING (public.fn_is_chat_member(id, auth.uid()) OR ${OWNER})`],
  ['chat_messages_select_member cu owner-ul vechi', () => `ALTER POLICY chat_messages_select_member ON public.chat_messages USING (public.fn_is_chat_member(chat_id, auth.uid()) OR ${OWNER})`],
  ['chat_members_select_if_member cu owner-ul vechi', () => `ALTER POLICY chat_members_select_if_member ON public.chat_members USING (public.fn_is_chat_member(chat_id, auth.uid()) OR ${OWNER})`],
  ['chat_messages_update_own cu owner-ul vechi', () => `ALTER POLICY chat_messages_update_own ON public.chat_messages USING ((sender_id = auth.uid()) OR ${OWNER}) WITH CHECK ((sender_id = auth.uid()) OR ${OWNER})`],
  ['chat_messages_delete cu owner-ul vechi', () => `ALTER POLICY chat_messages_delete_own_or_owner ON public.chat_messages USING ((sender_id = auth.uid()) OR ${OWNER})`],
  ['chat_documente_citire cu owner-ul vechi', () => `ALTER POLICY chat_documente_citire ON public.chat_documente USING ((mesaj_id IS NOT NULL) AND (public.fn_is_chat_member(chat_id, auth.uid()) OR ${OWNER}) AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = chat_documente.mesaj_id AND m.deleted = false))`],
  ['pozele cu owner-ul vechi', () => inloc(fn('fn_chat_imagine_permis'), 'coalesce(public.fn_chat_owner_peste(v_chat, v_uid), false)', 'coalesce(public.fn_is_app_owner(v_uid), false)')],
  ['documentele (Storage) cu owner-ul vechi', () => inloc(fn('fn_chatdoc_permis'), 'coalesce(public.fn_chat_owner_peste(v_chat, v_uid), false)', 'coalesce(public.fn_is_app_owner(v_uid), false)')],
  ['deschiderea fara lacatul perechii', () => inloc(fn('fn_chat_direct_deschide'), "  PERFORM pg_advisory_xact_lock(hashtextextended('chat.direct:' || v_mic::text || ':' || v_mare::text, 0));\n", '')],
  ['deschiderea fara ordonarea perechii', () => inloc(inloc(fn('fn_chat_direct_deschide'), 'v_mic := least(v_uid, p_user);', 'v_mic := v_uid;'), 'v_mare := greatest(v_uid, p_user);', 'v_mare := p_user;')
    + '; ' + inloc(fn('fn_chat_direct_creeaza'), ' OR p_mic >= p_mare', '') + '; ALTER TABLE public.chat_directe DROP CONSTRAINT chat_directe_ordine'],
  ['deschiderea fara verificarea celuilalt cont', () => inloc(fn('fn_chat_direct_deschide'), 'IF public.fn_chat_utilizator_activ(p_user) IS NOT TRUE THEN', 'IF false THEN')
    + '; ' + inloc(fn('fn_chat_direct_creeaza'), 'IF public.fn_chat_utilizator_activ(p_mic) IS NOT TRUE OR public.fn_chat_utilizator_activ(p_mare) IS NOT TRUE THEN', 'IF false THEN')],
  ['deschiderea fara verificarea apelantului activ', () => inloc(fn('fn_chat_direct_deschide'), 'IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN', 'IF v_uid IS NULL THEN')],
  ['deschiderea cu membri admin', () => inloc(fn('fn_chat_direct_creeaza'), "(v_chat, p_mic, 'member'), (v_chat, p_mare, 'member')", "(v_chat, p_mic, 'admin'), (v_chat, p_mare, 'admin')")],
  ['deschiderea cu numele altcuiva in chat', () => inloc(fn('fn_chat_direct_creeaza'), "VALUES ('Conversație în doi', 'direct', false, v_uid)", "VALUES ((SELECT name FROM public.profiles WHERE id = p_mare), 'direct', false, v_uid)")],
  // r3: controlul 0e si functia interna (fiecare reverificare a ei, drepturile, clauza de 200 ms)
  ['0e: set_config readus in functia publica (forma r2)', () => MUTANT_0E()],
  ['interna: fara verificarea lacatului perechii', () => inloc(fn('fn_chat_direct_creeaza'), "    RAISE EXCEPTION 'CHAT_DIRECT_FARA_LACAT' USING ERRCODE = '55000';\n", '')],
  ['interna: apelantul poate lipsi din pereche', () => inloc(fn('fn_chat_direct_creeaza'), ' OR v_uid NOT IN (p_mic, p_mare)', '')],
  ['interna: perechea neordonata acceptata', () => inloc(fn('fn_chat_direct_creeaza'), ' OR p_mic >= p_mare', '')],
  ['interna: fara verificarea conturilor active', () => inloc(fn('fn_chat_direct_creeaza'), 'IF public.fn_chat_utilizator_activ(p_mic) IS NOT TRUE OR public.fn_chat_utilizator_activ(p_mare) IS NOT TRUE THEN', 'IF false THEN')],
  ['interna: apelantul dezactivat acceptat', () => inloc(fn('fn_chat_direct_creeaza'), 'IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN', 'IF v_uid IS NULL THEN')],
  ['interna: identitatea din argumente', () => inloc(fn('fn_chat_direct_creeaza'), 'v_uid uuid := auth.uid();', 'v_uid uuid := p_mic;')],
  ['interna: fara clauza de 200 ms', () => inloc(fn('fn_chat_direct_creeaza'), " SET lock_timeout = '200ms'", '')],
  ['interna: clientii o cheama', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_direct_creeaza(uuid, uuid) TO authenticated'],
  ['interna: service_role o cheama', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_direct_creeaza(uuid, uuid) TO service_role'],
  ['fara garda chat-urilor', () => 'DROP TRIGGER tg_chat_direct_chats ON public.internal_chats'],
  ['garda chat-urilor: tipul imuabil doar pentru clienti', () => inloc(inloc(fn('trg_chat_direct_chats'), "  IF TG_OP = 'UPDATE' AND NEW.chat_type IS DISTINCT FROM OLD.chat_type THEN\n    RAISE EXCEPTION 'CHAT_TIP_IMUABIL' USING ERRCODE = '42501';\n  END IF;\n", ''),
    "  IF TG_OP = 'INSERT' THEN", "  IF TG_OP = 'UPDATE' AND NEW.chat_type IS DISTINCT FROM OLD.chat_type THEN\n    RAISE EXCEPTION 'CHAT_TIP_IMUABIL' USING ERRCODE = '42501';\n  END IF;\n  IF TG_OP = 'INSERT' THEN")],
  ['fara garda membrilor', () => 'DROP TRIGGER tg_chat_direct_membri ON public.chat_members'],
  ['garda membrilor lasa iesirea', () => inloc(fn('trg_chat_direct_membri'), "IF (TG_OP IN ('UPDATE', 'DELETE') AND public.fn_chat_e_direct(OLD.chat_id))", "IF (TG_OP = 'UPDATE' AND public.fn_chat_e_direct(OLD.chat_id))")],
  ['fara garda mesajelor (cont inactiv)', () => 'DROP TRIGGER tg_chat_direct_mesaj ON public.chat_messages'],
  ['poate_scrie numara toti membrii, nu doar activii', () => inloc(fn('fn_chat_direct_poate_scrie'), ' AND public.fn_chat_utilizator_activ(cm.user_id) IS TRUE', '')],
  ['fn_chat_directe_mele fara filtrul apelantului (perechea si membrul)', () => inloc(fn('fn_chat_directe_mele'), '     WHERE (d.user_mic = v_uid OR d.user_mare = v_uid)\n       AND EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.chat_id = d.chat_id AND cm.user_id = v_uid)\n', '')],
  ['destinatarul: fara sunet ignorat', () => inloc(fn('fn_chat_push_destinatar'), '(cm.muted IS FALSE OR p_mentionat IS TRUE)', 'true')],
  ['destinatarul: mentiunea trece si peste notificari oprite', () => inloc(fn('fn_chat_push_destinatar'), '(cm.muted IS FALSE OR p_mentionat IS TRUE)\n                    AND cm.notifications_enabled IS TRUE',
    '((cm.muted IS FALSE AND cm.notifications_enabled IS TRUE) OR p_mentionat IS TRUE)')],
  ['coada fara mentiune', () => inloc(fn('trg_chat_push_mesaj_nou'), 'cm.user_id = ANY (m.men))', 'false)')],
  ['reverificarea fara mentiunea de acum', () => inloc(fn('fn_chat_push_motiv'), 'a.user_id = ANY (public.fn_chat_mentionati(m.chat_id, m.content))', 'true')],
  ['continut: me mereu', () => inloc(fn('fn_chat_push_continut'), "CASE WHEN x.mentionat THEN jsonb_build_object('me', true) ELSE '{}'::jsonb END", "jsonb_build_object('me', x.mentionat)")],
  ['continut: titlul in doi = numele chat-ului', () => inloc(fn('fn_chat_push_continut'), "CASE WHEN x.chat_type = 'direct' THEN coalesce(nullif(x.nume_autor, ''), 'Chat Web Gazpet')\n                   ELSE", 'CASE WHEN false THEN NULL ELSE')],
  ['continut: fara textul mesajului vocal', () => inloc(fn('fn_chat_push_continut'), "CASE WHEN x.vocal THEN x.prenume || ' a trimis un mesaj vocal'\n              WHEN x.audio", 'CASE WHEN x.audio')],
  ['mentiuni: fara granita inainte de @', () => inloc(fn('fn_chat_mentionati_lista'), 'IF v_i = 1 OR NOT public.fn_chat_mentiune_cuvant(substr(p_text, v_i - 1, 1)) THEN', 'IF true THEN')],
  ['mentiuni: fara granita dupa nume', () => inloc(fn('fn_chat_mentionati_lista'), ' AND NOT public.fn_chat_mentiune_cuvant(substr(p_text, v_i + v_len[v_j] + 1, 1))', '')],
  ['mentiuni: cel mai scurt castiga', () => inloc(inloc(fn('fn_chat_mentionati_lista'), 'array_agg(x.mic ORDER BY char_length(x.mic) DESC', 'array_agg(x.mic ORDER BY char_length(x.mic) ASC'),
    'array_agg(char_length(x.mic) ORDER BY char_length(x.mic) DESC', 'array_agg(char_length(x.mic) ORDER BY char_length(x.mic) ASC')],
  ['mentiuni: cu diferenta de majuscule', () => inloc(fn('fn_chat_mentionati_lista'), 'v_s := lower(substr(p_text, v_i + 1, v_len[v_j]) COLLATE "pg_c_utf8");', 'v_s := substr(p_text, v_i + 1, v_len[v_j]);')],
  ['mentiuni: numele fara spatiile Unicode', () => inloc(fn('fn_chat_nume_mentiune'), '9, 10, 11, 12, 13, 160, ', '9, 10, 11, 12, 13, ')],
  ['mentiuni: caracter de cuvant = doar litere ASCII', () => 'CREATE OR REPLACE FUNCTION public.fn_chat_mentiune_cuvant(p_c text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT coalesce(p_c, \'\') ~ \'^[A-Za-z]$\' $f$'],
  ['mentiuni: toate profilurile, nu membrii chat-ului', () => inloc(fn('fn_chat_mentionati'), '   WHERE cm.chat_id = p_chat_id;', '   WHERE true;')],
  ['vocal: fara plafonul de 300 s', () => inloc(fn('fn_chatdoc_scrie'), 'IF v_vocal AND p_durata_s NOT BETWEEN 1 AND 300 THEN', 'IF v_vocal AND p_durata_s < 1 THEN') + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_vocal'],
  ['vocal: si pentru fisiere care nu sunt audio', () => inloc(fn('fn_chatdoc_scrie'), ' OR (v_vocal AND NOT public.fn_chatdoc_audio(v_ext))', '') + '; ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_vocal'],
  ['vocal: amprenta cererii fara durata', () => inloc(fn('fn_chatdoc_scrie'), "\n                  || CASE WHEN v_vocal THEN '|v' || p_durata_s::text ELSE '' END", '')],
  ['vocal: textul fara durata', () => inloc(fn('fn_chatdoc_scrie'), "' Mesaj vocal (' || (p_durata_s / 60)::text || ':' || lpad((p_durata_s % 60)::text, 2, '0') || ')'", "' Mesaj vocal'")],
  ['documentele obisnuite cu amprenta schimbata', () => inloc(fn('fn_chatdoc_scrie'), "CASE WHEN v_vocal THEN '|v' || p_durata_s::text ELSE '' END", "CASE WHEN v_vocal THEN '|v' || p_durata_s::text ELSE '|' END")],
  ['audio: opus cu alt tip', () => inloc(fn('fn_chatdoc_mime'), "WHEN 'opus' THEN 'audio/ogg'", "WHEN 'opus' THEN 'audio/opus'") + `; UPDATE storage.buckets SET allowed_mime_types = allowed_mime_types || ARRAY['audio/opus'] WHERE id = 'chat-documente'`],
  ['audio: flac acceptat', () => inloc(fn('fn_chatdoc_mime'), "WHEN 'amr' THEN 'audio/amr'", "WHEN 'amr' THEN 'audio/amr'\n    WHEN 'flac' THEN 'audio/flac'") + `; UPDATE storage.buckets SET allowed_mime_types = allowed_mime_types || ARRAY['audio/flac'] WHERE id = 'chat-documente'`],
  ['bucket-ul fara un tip audio', () => `UPDATE storage.buckets SET allowed_mime_types = array_remove(allowed_mime_types, 'audio/amr') WHERE id = 'chat-documente'`],
  ['fara CHECK-ul vocal', () => 'ALTER TABLE public.chat_documente DROP CONSTRAINT chat_documente_vocal'],
  ['clientii cheama fn_chatdoc_scrie', () => 'GRANT EXECUTE ON FUNCTION public.fn_chatdoc_scrie(bigint, text, text, uuid, bigint, integer) TO authenticated'],
  ['clientii citesc chat_directe', () => 'GRANT SELECT ON public.chat_directe TO authenticated; CREATE POLICY m_cit ON public.chat_directe FOR SELECT TO authenticated USING (true)'],
  ['clientii cheama fn_chat_mentionati', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_mentionati(bigint, text) TO authenticated'],
  ['trigger-ul cozii fara plasa de erori', () => inloc(fn('trg_chat_push_mesaj_nou'), "  EXCEPTION WHEN OTHERS THEN\n    v_n := 0;\n    RAISE WARNING 'chat_push: notificarea nu s-a pus in coada (%)', SQLSTATE;\n", '')],
  // r2: cine afla membrii (fn_is_chat_member / fn_is_chat_admin) si refuzul nemembrului la scriere
  ['membrii: fn_is_chat_member fara regula conversatiilor in doi', () => inloc(fn('fn_is_chat_member'), '\n     AND public.fn_chat_membri_vizibili(p_chat_id, p_user_id)', '')],
  ['membrii: fn_is_chat_admin fara regula conversatiilor in doi', () => inloc(fn('fn_is_chat_admin'), '\n     AND public.fn_chat_membri_vizibili(p_chat_id, p_user_id)', '')],
  ['membrii: regula ascunde si grupurile', () => inloc(fn('fn_chat_membri_vizibili'), '\n      OR NOT public.fn_chat_e_direct(p_chat_id)', '')],
  ['membrii: regula fara caile server', () => inloc(fn('fn_chat_membri_vizibili'), "\n      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')", '')],
  ['membrii: regula lasa owner-ul', () => inloc(fn('fn_chat_membri_vizibili'), "\n      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')",
    "\n      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')\n      OR coalesce(public.fn_is_app_owner(auth.uid()), false)")],
  ['membrii: regula lasa anon', () => inloc(fn('fn_chat_membri_vizibili'), "NOT IN ('anon', 'authenticated')", "NOT IN ('authenticated')")],
  ['membrii: regula fara membrul apelant', () => inloc(fn('fn_chat_membri_vizibili'), '\n      OR EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.chat_id = p_chat_id AND cm.user_id = auth.uid())', '')],
  ['membrii: regula = oricine', () => inloc(fn('fn_chat_membri_vizibili'), 'SELECT coalesce(p_user = auth.uid()', 'SELECT coalesce(true')],
  ['scrierea: PT409 inaintea refuzului nemembrului', () => inloc(fn('trg_chat_direct_mesaj'), ' AND public.fn_chat_membri_vizibili(NEW.chat_id, NULL)', '')],
]

if (ruleaza('t3')) {
  console.log('--- t3: mutanti peste starea migrata (' + MUTANTI.length + ')')
  const db = await bazaEt3()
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
  console.log('--- t4: paritate mentiuni JS / SQL pe vectorii comuni; tipurile audio')
  const db = await bazaEt3()
  await aplica(db)
  await db.exec('RESET ROLE')
  let divergente = 0
  for (const c of V.cazuri) {
    const mb = c.membri || V.membri
    const js = [...new Set(mb.map(m => m.user_id))].filter(id => mentioneaza(c.text, id, mb)).sort()
    const sql = [...(await db.query('SELECT public.fn_chat_mentionati_lista($1, $2::uuid[], $3::text[]) AS r', [c.text, mb.map(m => m.user_id), mb.map(m => m.nume)])).rows[0].r].map(String).sort()
    const ej = c.js || c.mentionati, es = c.sql || c.mentionati
    if (c.divergent) divergente++
    ok(JSON.stringify(js) === JSON.stringify(ej) && JSON.stringify(sql) === JSON.stringify(es) && (!!c.divergent === (JSON.stringify(ej) !== JSON.stringify(es))),
      `t4 mentiuni: ${c.nume}` + (c.divergent ? ' [divergent declarat]' : '') + ` JS=${js.length} SQL=${sql.length}`)
  }
  ok(divergente === 2 && V.cazuri.length >= 40, `t4 mentiuni: ${V.cazuri.length} vectori, divergente declarate = ${divergente} (I cu punct, sigma finala)`)
  for (const [ext, astept] of AUDIO.tipuri) {
    const r = (await db.query('SELECT public.fn_chatdoc_mime($1) AS m', [ext])).rows[0]
    ok(r.m === astept, `t4 audio ${JSON.stringify(ext)} -> ${r.m}`)
  }
  const bk = (await db.query(`SELECT allowed_mime_types AS t FROM storage.buckets WHERE id = 'chat-documente'`)).rows[0].t
  for (const [raportat, ext, canonic] of AUDIO.inregistrare) {
    const curat = raportat.split(';')[0].trim()
    const r = (await db.query('SELECT public.fn_chatdoc_mime($1) AS m', [ext])).rows[0]
    ok(curat === canonic && r.m === canonic && bk.includes(canonic), `t4 inregistrare ${raportat} -> .${ext} ${canonic} (fara parametri; in bucket)`)
  }
  await db.close()
}

if (ruleaza('t5')) {
  console.log('--- t5: masuratori (grup de 30, cu abonamente) + deschideri alternante')
  const PREG = `
    INSERT INTO auth.users (id, email) SELECT ('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'g' || i || '@example.invalid' FROM generate_series(1, 30) i;
    INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT id, email, 'PERF MEMBRU ' || right(id::text, 2), 'manager_santier', false FROM auth.users WHERE id::text LIKE 'b0000000-%';
    INSERT INTO public.internal_chats (id, name, chat_type, created_by) VALUES (900, 'PERF', 'group', 'b0000000-0000-4000-8000-000000000001');
    INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT 900, id, 'member' FROM auth.users WHERE id::text LIKE 'b0000000-%';
    INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid)
      SELECT id, 'https://fcm.googleapis.com/fcm/send/perf-' || id, repeat('A', 87), repeat('a', 22), repeat('K', 87) FROM auth.users WHERE id::text LIKE 'b0000000-%';`
  const masoara = async (db, text, k = 150) => {
    const t0 = performance.now()
    await db.exec('BEGIN')
    for (let i = 0; i < k; i++) await db.query(`INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (900, 'b0000000-0000-4000-8000-000000000001', $1)`, [text + ' ' + i])
    await db.exec('ROLLBACK')
    return (performance.now() - t0) / k
  }
  const db = await bazaEt3()
  await db.exec(PREG)
  await masoara(db, 'incalzire', 30)
  const baza = await masoara(db, 'mesaj fara mentiune')
  const bazaAt = await masoara(db, 'mesaj @PERF MEMBRU 07 cu mentiune')
  await aplica(db)
  await masoara(db, 'incalzire', 30)
  const fara = await masoara(db, 'mesaj fara mentiune')
  const cu = await masoara(db, 'mesaj @PERF MEMBRU 07 cu mentiune')
  const cuMulte = await masoara(db, '@PERF MEMBRU 02 @PERF MEMBRU 03 @PERF MEMBRU 04 @PERF MEMBRU 05 @PERF MEMBRU 06 si restul')
  const f = x => x.toFixed(2) + ' ms'
  console.log(`    pe mesaj (PGlite, grup de 30, 30 de abonamente): 20270313a ${f(baza)} / cu "@" ${f(bazaAt)}; 20270327a fara mentiune ${f(fara)}, cu o mentiune ${f(cu)}, cu 5 mentiuni ${f(cuMulte)}`)
  ok(fara < baza * 2 + 1, `t5 fara mentiune: ${f(fara)} fata de ${f(baza)} (iesire rapida fara "@")`)
  ok(cu < 25 && cuMulte < 25, `t5 cu mentiuni: sub 25 ms pe mesaj in PGlite (${f(cu)} / ${f(cuMulte)})`)
  // coada: mentiunea (o singura calculare pe mesaj) trece peste "fara sunet"
  await db.exec(`UPDATE public.chat_members SET muted = true WHERE chat_id = 900 AND user_id = 'b0000000-0000-4000-8000-000000000007'`)
  await db.exec('BEGIN')
  const m = (await db.query(`INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (900, 'b0000000-0000-4000-8000-000000000001', '@perf membru 07 vino') RETURNING id`)).rows[0].id
  const q = (await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE a.user_id = 'b0000000-0000-4000-8000-000000000007')::int AS m7 FROM public.chat_push_coada q JOIN public.chat_push_abonamente a ON a.id = q.abonament_id WHERE q.mesaj_id = $1`, [m])).rows[0]
  await db.exec('ROLLBACK')
  ok(q.n === 29 && q.m7 === 1, `t5 coada la mentiune intr-un grup de 30: ${q.n} sarcini (29 = toti fara autor), mentionatul fara sunet inclus`)
  // deschideri alternante (A, B, A, ...): un singur chat; concurenta reala (doua sesiuni) = scriptul de clona
  const ids = new Set()
  for (let i = 0; i < 10; i++) {
    const [eu, el] = i % 2 ? ['b0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002'] : ['b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003']
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, false)`, [eu])
    await db.exec('SET ROLE authenticated')
    ids.add(String((await db.query('SELECT public.fn_chat_direct_deschide($1) AS id', [el])).rows[0].id))
    await db.exec('RESET ROLE')
  }
  const nd = (await db.query(`SELECT count(*)::int AS n FROM public.chat_directe`)).rows[0].n
  ok(ids.size === 1 && nd === 1, `t5 10 deschideri alternante: ${ids.size} chat, ${nd} rand in chat_directe`)
  await db.close()
}

// r2: forma pieselor din r1 (fara colatia fixa pe cheile de ordonare) = blocul FORMA_ET3 fara ' COLLATE "C"'
const formaFaraColatie = t => {
  const a = t.indexOf('-- >>> FORMA_ET3'), b = t.indexOf('-- <<< FORMA_ET3')
  if (a < 0 || b < a) throw new Error('bloc lipsa FORMA_ET3')
  const k = t.slice(a, b).split(' COLLATE "C"').length - 1
  if (k < 10) throw new Error('FORMA_ET3: doar ' + k + ' colatii')
  return t.slice(0, a) + t.slice(a, b).split(' COLLATE "C"').join('') + t.slice(b)
}

if (ruleaza('t6')) {
  console.log('--- t6: colatia implicita ICU en-US (ca productia si clona): forma r1 pica, forma r2 trece; aplicare, test, revenire, reaplicare')
  {
    const db = await bazaEt3({ icu: true })
    const col = (await db.query(`SELECT d.datlocprovider::text AS p, d.datlocale AS l,
      (SELECT string_agg(x, ',' ORDER BY x) FROM unnest(ARRAY['fn_chat_push_proba(text)', 'fn_chat_push_proba_expirat(bigint)']) x) AS o
      FROM pg_database d WHERE d.datname = current_database()`)).rows[0]
    ok(col.p === 'i' && col.l === 'en-US' && col.o.startsWith('fn_chat_push_proba_expirat'), `t6 baza ICU: ${col.p}/${col.l}, ordinea implicita: ${col.o}`)
    const inainte = await stare(db)
    const sc0 = await stareClona(db)
    await asteaptaRefuz(aplica(db, formaFaraColatie(MIG)), /20270327a: functii nu are forma asteptata/, 't6 forma r1 (fara colatia fixa) e refuzata pe ICU (defectul din review)')
    ok(egalStare(await stare(db), inainte), 't6 refuzul formei r1: nimic schimbat')
    const jurnal = await aplica(db)
    ok(true, 't6 forma r2 se aplica pe ICU (NOTICE: ' + jurnal.length + ')')
    const dupa = await stare(db)
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    if (r.eroare) console.log('    eroare: ' + r.eroare)
    ok(!r.eroare && r.esecuri === 0 && r.verificari >= 150, `t6 testul SQL pe ICU: verificari=${r.verificari} esec=${r.esecuri}`)
    ok(egalStare(await stare(db), dupa), 't6 testul nu lasa nimic')
    const z6 = await control0e(db)
    for (const x of z6) console.log('    0e: ' + x.functie + ' -> ' + x.motive)
    ok(z6.length === 0, `t6 controlul 0e (scripts/control_0e.sql) pe ICU dupa aplicare: ${z6.length} randuri`)
    await revino(db)
    ok(egalStare(await stare(db), inainte), 't6 revenirea pe ICU = starea de dinainte' + (egalStare(await stare(db), inainte) ? '' : ' (difera: ' + difera(await stare(db), inainte) + ')'))
    ok(await stareClona(db) === sc0, 't6 starea scriptului de clona: aceeasi dupa revenire')
    await aplica(db)
    ok(egalStare(await stare(db), dupa), 't6 reaplicarea pe ICU = prima aplicare')
    await db.close()
  }
  {
    // control: pe colatia C forma r1 trecea (de aceea proba locala din r1 nu a vazut defectul)
    const db = await bazaEt3()
    let trece = true
    try { await aplica(db, formaFaraColatie(MIG)) } catch (e) { trece = false; console.log('    ' + e.message.slice(0, 160)) }
    ok(trece, 't6 control: pe colatia C forma r1 se aplica (proba r1 nu putea prinde defectul)')
    await db.close()
  }
}

if (ruleaza('t7')) {
  console.log('--- t7: plafonul tranzactiei (runner cu --plafon-tranzactie-ms 15000), migrare si revenire; durata cu lacatul')
  const db = await bazaEt3()
  const s0 = await stare(db)
  // marcajul plafonului legat de alta tranzactie (plafonul pus, marcajul vechi)
  const marcajStrain = async (nume, text) => {
    try {
      await db.exec('RESET ROLE'); await db.exec('SET transaction_timeout = 15000')
      await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.plafon_tranzactie', '15000:' || (txid_current() - 1), true);
        SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`)
      await db.exec(text); await db.exec('COMMIT')
    } catch (e) { try { await db.exec('ROLLBACK') } catch { /* */ } throw e } finally { await db.exec('RESET transaction_timeout') }
  }
  const cazuri = (f, txt, nume) => [['fara plafon', () => f(db, txt, { plafon: null })], ['plafon 5000', () => f(db, txt, { plafon: 5000 })],
    ['plafon 60000', () => f(db, txt, { plafon: 60000 })], ['marcajul plafonului din alta tranzactie', () => marcajStrain(nume, txt)]]
  for (const [nume, p] of cazuri(aplica, MIG, NUME)) {
    await asteaptaRefuz(p(), /PLAFON_TRANZACTIE/, `t7 aplicarea cu ${nume}: refuzata`)
    ok(egalStare(await stare(db), s0), `t7 aplicarea cu ${nume}: nimic schimbat`)
  }
  const jurnal = await aplica(db)
  const lock = jurnal.find(x => /^LOCK_CHAT_MS \d+/.test(x))
  ok(!!lock, 't7 NOTICE cu durata lacatului: ' + (lock || 'LIPSA').slice(0, 80))
  const s1 = await stare(db)
  for (const [nume, p] of cazuri(revino, REV, NUME_REV)) {
    await asteaptaRefuz(p(), /PLAFON_TRANZACTIE/, `t7 revenirea cu ${nume}: refuzata`)
    ok(egalStare(await stare(db), s1), `t7 revenirea cu ${nume}: nimic schimbat`)
  }
  await revino(db)
  ok(egalStare(await stare(db), s0), 't7 revenirea cu plafonul corect trece = starea de dinainte')
  // ordinea: verificarea plafonului si a portilor e inaintea primului LOCK TABLE (refuzul nu tine lacate)
  for (const [f, t] of [[F_MIG, MIG], [F_REV, REV]]) {
    const g = t.indexOf('PLAFON_TRANZACTIE'), p = t.indexOf('fn_izo_porti_lipsa() IS DISTINCT FROM'), l = t.indexOf('\nLOCK TABLE')
    ok(g > 0 && p > 0 && l > 0 && g < l && p < l, `t7 ${f.split('/').pop()}: plafonul si portile verificate inaintea lacatelor`)
  }
  await db.close()
}

console.log(`VERDICT ${NUME} local: verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
