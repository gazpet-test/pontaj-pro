// Proba locala a migrarii 20270312a (Chat Web Gazpet, baza de date) pe PGlite - NU atinge nicio baza reala.
// Rulare: node supabase/tests/pglite/20270312a_chat_web_local.mjs [t1|t2|t3 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
//   t1  aplicarea (ca runner-ul) pe schelet + date "de azi" sintetice, apoi testul supabase/tests/20270312a_chat_web.test.sql (verdict esec=0)
//   t2  revenirea: starea completa (forma, drepturi, politicile Storage, stampilele, datele) = cea de dinainte; refuzurile revenirii (date noi in
//       client_id / reply_to_id, deriva); reaplicarea + testul din nou; refuzurile migrarii (a doua aplicare, fara marcaj, forma de azi alta)
//   t3  mutanti peste starea migrata (fiecare slabeste O regula); testul SQL trebuie sa pice pe fiecare. Un mutant care nu se poate aplica = INVALID
//   t4  comparatia de stare a probei pe clona (20270312a_chat_web_stare.sql): fiecare categorie declarata schimbata -> alt md5
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { createHash } from 'node:crypto'
import { ROOT, citeste, bazaChat, aplica, revino, caRunner, F_MIG, F_REV, F_TEST, NUME } from './20270312a_chat_web_baza.mjs'

// o eroare neasteptata: doar mesajul (fara textul uriase al interogarii), cod 1
process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message + (e.where ? ' | ' + e.where : '')); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message) + (e && e.where ? ' | ' + e.where : '')); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }
const MIG = citeste(F_MIG), REV = citeste(F_REV), TEST = citeste(F_TEST)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const b64 = s => Buffer.from(s, 'utf8').toString('base64')
// definitiile EXACTE de azi (pg_get_functiondef din productie, fixture-ul): semnatura -> text; comparate octet cu octet
const EXACT = Object.fromEntries(citeste('supabase/tests/fixtures/20270312a_chat_functii_exact.txt').split('\n').filter(Boolean)
  .map(l => l.split(' ')).map(([s, , , b]) => [s, Buffer.from(b, 'base64').toString('utf8')]))
const SEMN = Object.keys(EXACT)
// semnaturile ale caror definitii difera de export (lista goala = toate identice, octet cu octet)
const defDiferite = async db => {
  await db.exec('RESET ROLE')
  const r = (await db.query(`SELECT ${SEMN.map((s, i) => `pg_get_functiondef(to_regprocedure('public.${s}')) AS f${i}`).join(', ')}`)).rows[0]
  return SEMN.filter((s, i) => r['f' + i] !== EXACT[s])
}

// date "de azi" (sintetice, NU reale): 3 chat-uri, 20 de membri, 23 de mesaje, 2 poze; un owner
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 12) i;
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT id, email, 'AZI ' || right(id::text, 2), 'manager_santier', right(id::text, 2) = '01' FROM auth.users WHERE id::text LIKE 'd0000000-%';
INSERT INTO public.internal_chats (id, name, chat_type, is_general, created_by, created_at, updated_at) VALUES
  (1, 'General', 'group', true, 'd0000000-0000-4000-8000-000000000001', '2026-01-01', '2026-12-01'),
  (2, 'Santier', 'group', false, 'd0000000-0000-4000-8000-000000000001', '2026-02-01', '2026-12-02'),
  (3, 'Birou', 'group', false, 'd0000000-0000-4000-8000-000000000002', '2026-03-01', '2026-12-03');
SELECT setval('public.internal_chats_id_seq', 3);
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 1, ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END, '2026-01-01', '2026-12-01' FROM generate_series(1, 10) i;
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 2, ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END, '2026-02-01', '2026-12-01' FROM generate_series(1, 6) i;
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 3, ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i = 2 THEN 'admin' ELSE 'member' END, '2026-03-01', '2026-12-01' FROM generate_series(2, 5) i;
INSERT INTO public.chat_messages (chat_id, sender_id, content, created_at, deleted, imagine_path)
  SELECT 1 + (i % 3), ('d0000000-0000-4000-8000-' || lpad((1 + i % 4)::text, 12, '0'))::uuid, 'mesaj ' || i, timestamptz '2026-11-01' + i * interval '1 hour', i = 7,
         CASE WHEN i IN (5, 9) THEN (1 + (i % 3)) || '/17350000000' || i || '_abc.jpg' END FROM generate_series(1, 23) i;
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', '3/173500000005_abc.jpg', 'd0000000-0000-4000-8000-000000000002'),
  ('chat-imagini', '1/173500000009_abc.jpg', 'd0000000-0000-4000-8000-000000000002'), ('alt-bucket', 'x/y.pdf', 'd0000000-0000-4000-8000-000000000003');
-- mesajele de mai sus au atins updated_at (trigger-ul de azi): valori fixe, ca starea sa se poata reface in probe
UPDATE public.internal_chats SET updated_at = timestamptz '2026-12-01' + (id - 1) * interval '1 day';
`
const bloc = (t, nume) => { const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`); if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume); return t.slice(a, b) }

async function bazaCuDate() { const db = await bazaChat(); await db.exec(DATE_AZI); return db }

// starea completa: amprenta (piese + drepturi + proprietari), datele, TOATE politicile Storage, stampilele portilor, bucket-urile
async function stare(db) {
  await db.exec('RESET ROLE'); await db.exec('SET search_path = public, pg_temp')
  await db.exec(bloc(MIG, 'PIESE_CHAT v1') + bloc(MIG, 'AMPRENTA_CHAT v2') + bloc(MIG, 'DATE_CHAT v1'))
  const r = (await db.query(`SELECT pg_temp.chat_web_amprenta() AS a, pg_temp.chat_web_date() AS d,
    (SELECT string_agg(polname || ':' || polcmd::text || ':' || polpermissive::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' | ' ORDER BY polname)
       FROM pg_policy WHERE polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)) AS ps,
    (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ' | ' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti%') AS iz,
    (SELECT string_agg(row(b.*)::text, ' | ' ORDER BY b.id) FROM storage.buckets b) AS bk,
    (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(pg_get_functiondef(p.oid), chr(30) ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p
      WHERE p.oid IN (${SEMN.map(s => `to_regprocedure('public.${s}')`).join(', ')})) AS def,
    public.fn_izo_porti_lipsa()::text AS lipsa`)).rows[0]
  await db.exec('DROP FUNCTION pg_temp.chat_web_amprenta(); DROP FUNCTION pg_temp.chat_web_piese(); DROP FUNCTION pg_temp.chat_web_date(); RESET search_path')
  return r
}

// testul SQL: NOTICE-urile, verdictul; fisierul se termina cu ROLLBACK (la eroare il dam noi)
async function testSql(db) {
  const note = []
  let eroare = null
  try {
    await db.exec('RESET ROLE'); await db.exec("SET clona.da = 'da'")
    await db.exec(TEST, { onNotice: x => note.push(x.message) })
  } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* anulata */ } }
  await db.exec('RESET ROLE'); await db.exec('RESET clona.da')
  const v = note.find(x => x.startsWith('TEST 20270312a: verificari=')) || ''
  const m = v.match(/verificari=(\d+) esec=(\d+)/)
  return { note, eroare, verificari: m ? +m[1] : 0, esecuri: m ? +m[2] : -1, nu: note.filter(x => x.startsWith('NU  ')) }
}
const asteaptaRefuz = async (p, re, m) => { try { await p; ok(false, m + ' (a trecut)') } catch (e) { ok(re.test(e.message), m + ' -> ' + e.message.slice(0, 140)) } }

if (ruleaza('t1')) {
  console.log('--- t1: aplicare + test SQL')
  const db = await bazaCuDate()
  const inainte = await stare(db)
  ok((await defDiferite(db)).length === 0, 't1 scheletul: cele 7 functii de azi = exportul exact, octet cu octet (pg_get_functiondef)')
  // ecranul vechi INAINTE de migrare (forma de azi): crearea directa a unui grup cu RETURNING pica deja pentru un cont care nu e owner
  // (randul nou nu trece politica de citire: nu e inca membru); pentru owner merge. Migrarea nu strica deci o cale care merge azi.
  const creareVeche = async uid => {
    await db.exec('BEGIN')
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', true), set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); SET LOCAL ROLE authenticated`)
    let cod = '00000'
    try { await db.query(`INSERT INTO public.internal_chats (name, chat_type, is_general, avatar_emoji, created_by) VALUES ('vechi', 'group', false, '💬', '${uid}') RETURNING id`) } catch (e) { cod = e.code }
    await db.exec('ROLLBACK'); await db.exec('RESET ROLE')
    return cod
  }
  ok(await creareVeche('d0000000-0000-4000-8000-000000000003') === '42501', 't1 azi (inainte de migrare): crearea veche cu RETURNING pica deja pentru un cont care nu e owner (42501)')
  ok(await creareVeche('d0000000-0000-4000-8000-000000000001') === '00000', 't1 azi (inainte de migrare): crearea veche merge pentru owner')
  ok(JSON.stringify(await stare(db)) === JSON.stringify(inainte), 't1 probele de azi n-au lasat nimic')
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea s-a aplicat (NOTICE: ' + jurnal.length + ')')
  const dupa = await stare(db)
  ok(dupa.d === inainte.d, 't1 datele de azi neatinse (3 chat-uri, 20 membri, 23 mesaje, pozele)')
  ok(inainte.d.startsWith('3:') && /\| 20:/.test(inainte.d) && /\| 23:/.test(inainte.d), 't1 datele sintetice de azi au formele asteptate: ' + inainte.d.replace(/:[0-9a-f]{32}/g, ''))
  ok(dupa.lipsa === '{}', 't1 portile Izometrie verzi dupa')
  const dif1 = await defDiferite(db)
  ok(JSON.stringify(dif1) === JSON.stringify(['fn_chat_mark_read(bigint)']), 't1 dupa aplicare: doar fn_chat_mark_read schimbata, celelalte 6 = exportul exact (' + dif1.join(', ') + ')')
  const r = await testSql(db)
  for (const x of r.nu) console.log('    ' + x)
  if (r.eroare) console.log('    eroare: ' + r.eroare)
  ok(!r.eroare && r.esecuri === 0 && r.verificari >= 100, `t1 testul SQL: verificari=${r.verificari} esec=${r.esecuri}`)
  const dupaTest = await stare(db)
  ok(JSON.stringify(dupaTest) === JSON.stringify(dupa), 't1 testul nu lasa nimic (ROLLBACK)')
  await db.close()
}

if (ruleaza('t2')) {
  console.log('--- t2: revenire, refuzuri, reaplicare')
  {
    const db = await bazaCuDate()
    const inainte = await stare(db)
    await aplica(db)
    const dupa = await stare(db)
    await revino(db)
    const rev = await stare(db)
    for (const k of Object.keys(inainte)) ok(rev[k] === inainte[k], `t2 dupa revenire ${k} = starea de dinainte`)
    const dif2 = await defDiferite(db)
    ok(dif2.length === 0, 't2 dupa revenire: cele 7 functii de azi = exportul exact, octet cu octet' + (dif2.length ? ' (difera: ' + dif2.join(', ') + ')' : ''))
    // a doua revenire: refuzata (migrarea nu mai e aplicata), nimic schimbat
    await asteaptaRefuz(revino(db), /20270312a revenire/, 't2 a doua revenire refuzata')
    ok(JSON.stringify(await stare(db)) === JSON.stringify(rev), 't2 a doua revenire n-a schimbat nimic')
    // reaplicarea: aceeasi stare ca prima aplicare, testul trece din nou
    await aplica(db)
    const re = await stare(db)
    for (const k of ['a', 'd', 'ps', 'iz', 'fn', 'lipsa']) ok(re[k] === dupa[k], `t2 reaplicarea: ${k} = prima aplicare`)
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    ok(!r.eroare && r.esecuri === 0, `t2 testul dupa reaplicare: verificari=${r.verificari} esec=${r.esecuri}`)
    await asteaptaRefuz(aplica(db), /20270312a: /, 't2 a doua aplicare refuzata')
    // L14: un mesaj nou cu client_id = revenirea refuza; la fel cu reply_to_id
    await db.exec(`INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id) VALUES (1, 'd0000000-0000-4000-8000-000000000002', 'nou', 'e0000000-0000-4000-8000-000000000001')`)
    const cuDate = await stare(db)
    await asteaptaRefuz(revino(db), /client_id|reply_to_id/, 't2 revenirea refuza cand exista client_id')
    ok(JSON.stringify(await stare(db)) === JSON.stringify(cuDate), 't2 refuzul (client_id) n-a schimbat nimic')
    await db.exec(`UPDATE public.chat_messages SET content = content WHERE false; DELETE FROM public.chat_messages WHERE content = 'nou'`)
    await db.exec(`INSERT INTO public.chat_messages (chat_id, sender_id, content, reply_to_id) SELECT 1, 'd0000000-0000-4000-8000-000000000002', 'raspuns', min(id) FROM public.chat_messages WHERE chat_id = 1`)
    await asteaptaRefuz(revino(db), /client_id|reply_to_id/, 't2 revenirea refuza cand exista reply_to_id')
    // mesajele de proba au atins updated_at al chat-ului 1 (trigger-ul de azi tg_chat_touch_on_message): se reface valoarea din DATE_AZI
    await db.exec(`DELETE FROM public.chat_messages WHERE content = 'raspuns'; UPDATE public.internal_chats SET updated_at = '2026-12-01' WHERE id = 1`)
    // deriva dupa aplicare: o politica scoasa / o functie schimbata / un drept dat = revenirea refuza
    for (const [nume, sql, undo, re = /20270312a revenire/] of [
      ['politica Storage scoasa', 'DROP POLICY chat_imagini_r_citire ON storage.objects',
        `CREATE POLICY chat_imagini_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated USING ((bucket_id IS DISTINCT FROM 'chat-imagini'::text) OR public.fn_chat_imagine_permis(name, owner_id, 'select'))`],
      ['drept de tabel redat', 'GRANT UPDATE ON public.chat_messages TO authenticated', 'REVOKE UPDATE ON public.chat_messages FROM authenticated; GRANT UPDATE (content, edited_at, deleted) ON public.chat_messages TO authenticated'],
      ['EXECUTE dat lui anon', 'GRANT EXECUTE ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) TO anon', 'REVOKE EXECUTE ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) FROM anon'],
      // deriva doar de antet (corpul, limbajul, DEFINER, volatilitatea si configuratia raman - piesele n-o vad): amprenta cu definitiile complete
      ['antet schimbat (COST) pe fn_chat_mark_read', 'ALTER FUNCTION public.fn_chat_mark_read(bigint) COST 5', 'ALTER FUNCTION public.fn_chat_mark_read(bigint) COST 100', /definitiile functiilor chat-ului s-au schimbat/],
      ['antet schimbat (COST) pe o functie de azi neatinsa', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 5', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 100', /definitiile functiilor chat-ului s-au schimbat/],
      ['antet schimbat (COST) pe o functie noua', 'ALTER FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) COST 5', 'ALTER FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) COST 100', /definitiile functiilor chat-ului s-au schimbat/],
      ['comentariul amprentei sters','COMMENT ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) IS NULL', null],
      ['RLS oprit pe chat_messages', 'ALTER TABLE public.chat_messages DISABLE ROW LEVEL SECURITY', 'ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY']]) {
      const comentariu = (await db.query(`SELECT obj_description('public.fn_chat_creeaza(text,text,text,uuid[])'::regprocedure, 'pg_proc') AS c`)).rows[0].c
      const s0 = await stare(db)
      await db.exec(sql)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), re, `t2 deriva (${nume}): revenirea refuza`)
      ok(JSON.stringify(await stare(db)) === JSON.stringify(s1), `t2 deriva (${nume}): nimic schimbat`)
      await db.exec(undo || `COMMENT ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) IS '${comentariu.replace(/'/g, "''")}'`)
      ok(JSON.stringify(await stare(db)) === JSON.stringify(s0), `t2 deriva (${nume}): starea refacuta pentru pasul urmator`)
    }
    // o revenire care ar reface fn_chat_mark_read altfel decat exportul (fara spatiul de la final de rand = exportul vechi; sau alt antet cu
    // acelasi corp, pe care piesele nu-l vad): POST-ul o refuza, nimic schimbat
    {
      const bun = EXACT['fn_chat_mark_read(bigint)']
      const unic = (t, v, n) => { const k = t.split(v).length - 1; if (k !== 1) throw new Error(`t2: "${v.slice(0, 40)}" apare de ${k} ori`); return t.replace(v, n) }
      for (const [nume, rau, re] of [['corpul fara spatiul de la final de rand', bun.replace(/ +\n/g, '\n'), /revenire post: functii/],
        ['acelasi corp, alt antet (COST)', unic(bun, ' SECURITY DEFINER\n', ' SECURITY DEFINER\n COST 5\n'), /revenire post: definitiile functiilor de azi/]]) {
        ok(rau !== bun, `t2 revenirea mutata (${nume}): definitia e alta`)
        const R2 = unic(unic(REV, b64(bun), b64(rau)), `IF md5(v_def) <> '${md5(bun)}'`, `IF md5(v_def) <> '${md5(rau)}'`)
        const s0 = await stare(db)
        await asteaptaRefuz(revino(db, R2), re, `t2 revenirea mutata (${nume}): refuzata`)
        ok(JSON.stringify(await stare(db)) === JSON.stringify(s0), `t2 revenirea mutata (${nume}): nimic schimbat`)
      }
    }
    // revenirea fara marcaj = refuzata
    await asteaptaRefuz(revino(db, REV, { marcaj: false }), /garda start/, 't2 revenirea fara marcaj refuzata')
    await revino(db)
    const fin = await stare(db)
    for (const k of Object.keys(inainte)) ok(fin[k] === inainte[k], `t2 revenirea finala: ${k} = starea de dinainte` + (fin[k] === inainte[k] ? '' : ` (gasit ${String(fin[k]).slice(0, 200)}; astepta ${String(inainte[k]).slice(0, 200)})`))
    ok((await defDiferite(db)).length === 0, 't2 revenirea finala: cele 7 functii de azi = exportul exact, octet cu octet')
    if (fin.d !== inainte.d) console.log((await db.query(`SELECT string_agg(row(c.*)::text, ' # ' ORDER BY c.id) AS c, (SELECT string_agg(row(o.id, o.name, o.owner_id, o.metadata)::text, ' # ') FROM storage.objects o) AS o FROM public.internal_chats c`)).rows[0])
    await db.close()
  }
  {
    // migrarea fara marcaj / pe o forma de azi diferita = refuzata, nimic schimbat
    const db = await bazaCuDate()
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db, MIG, { marcaj: false }), /garda start/, 't2 aplicarea fara marcaj refuzata')
    await asteaptaRefuz(caRunner(db, 'alt_nume', MIG), /garda start/, 't2 aplicarea cu marcajul altei migrari refuzata')
    ok(JSON.stringify(await stare(db)) === JSON.stringify(s0), 't2 refuzurile garzii n-au schimbat nimic')
    await db.close()
    for (const [nume, sql, re] of [
      // defectul gasit la proba pe clona: corpurile de azi fara spatiile de la final de rand (exportul vechi, prin afisare text)
      ['cele 4 functii cu corpul exportului vechi (fara spatiile de la final de rand)', ['fn_chat_total_unread()', 'fn_enforce_max_3_admins()',
        'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)'].map(s => EXACT[s].replace(/ +\n/g, '\n')).join(';\n'), /functii nu are forma de azi/],
      ['fn_is_chat_member cu un singur spatiu final scos', EXACT['fn_is_chat_member(bigint,uuid)'].replace('chat_members \n', 'chat_members\n'), /functii nu are forma de azi/],
      ['fn_is_app_owner: acelasi corp, alt COST (doar definitia completa il vede)', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 5', /definitiile complete ale functiilor de azi/],
      ['corpul fn_chat_mark_read altul',`CREATE OR REPLACE FUNCTION public.fn_chat_mark_read(p_chat_id bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$ BEGIN NULL; END $f$`, /functii|fn_chat_mark_read/],
      ['alta politica Storage numeste chat-imagini', `CREATE POLICY strain_chat ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat-imagini')`, /alta politica Storage/],
      ['bucket-ul are deja limite', `UPDATE storage.buckets SET file_size_limit = 1 WHERE id = 'chat-imagini'`, /bucket/],
      ['o politica a chat-ului schimbata', `DROP POLICY chats_insert_authenticated ON public.internal_chats; CREATE POLICY chats_insert_authenticated ON public.internal_chats FOR INSERT TO authenticated WITH CHECK (true)`, /politici/],
      ['drepturi pe coloane deja date', 'GRANT UPDATE (content) ON public.chat_messages TO anon', /drepturile authenticated/],
      ['portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie/],
      ['RLS oprit pe chat_messages', 'ALTER TABLE public.chat_messages DISABLE ROW LEVEL SECURITY', /RLS-ul nu e activ/],
      ['RLS oprit pe internal_chats', 'ALTER TABLE public.internal_chats DISABLE ROW LEVEL SECURITY', /RLS-ul nu e activ/]]) {
      const dbx = await bazaCuDate()
      await dbx.exec(sql)
      const s1 = await stare(dbx)
      await asteaptaRefuz(aplica(dbx), re, `t2 PRE: ${nume} -> aplicarea refuzata`)
      ok(JSON.stringify(await stare(dbx)) === JSON.stringify(s1), `t2 PRE: ${nume} -> nimic schimbat`)
      await dbx.close()
    }
  }
}

// mutantii: fiecare slabeste O regula peste starea migrata; testul SQL trebuie sa pice
const fn = nume => {
  const a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); if (a < 0) throw new Error('functie lipsa ' + nume)
  const b = MIG.indexOf('$fn$;', a); return MIG.slice(a, b + 5).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
}
const inloc = (t, vechi, nou) => { const k = t.split(vechi).length - 1; if (k !== 1) throw new Error(`mutant: "${vechi.slice(0, 60)}" apare de ${k} ori`); return t.replace(vechi, nou) }
const MARK_READ = (() => { const a = MIG.indexOf('CREATE OR REPLACE FUNCTION public.fn_chat_mark_read'); return MIG.slice(a, MIG.indexOf('$function$;', a) + 11) })()
const MUTANTI = [
  ['drept de INSERT/UPDATE pe tot chat_messages', () => 'GRANT INSERT, UPDATE ON public.chat_messages TO authenticated'],
  ['garda mesajelor fara edited_at = acum', () => inloc(fn('trg_chat_messages_garda'), "NEW.edited_at := CASE WHEN NEW.content IS DISTINCT FROM OLD.content THEN now() ELSE OLD.edited_at END;", 'NULL;')],
  ['garda mesajelor fara campurile neschimbabile', () => inloc(fn('trg_chat_messages_garda'), "RAISE EXCEPTION 'CHAT_MESAJ_CAMP_IMUABIL' USING ERRCODE = '42501';", 'NULL;')],
  ['garda mesajelor lasa un citat nou', () => inloc(fn('trg_chat_messages_garda'), 'AND NEW.reply_to_id IS NOT NULL', 'AND false')],
  ['garda membrilor scoasa', () => 'DROP TRIGGER tg_chat_members_garda ON public.chat_members'],
  ['membrul isi schimba rolul', () => inloc(fn('trg_chat_members_garda'), "RAISE EXCEPTION 'CHAT_ROL_REFUZAT' USING ERRCODE = '42501';", 'NULL;')],
  ['last_read_at scris direct', () => inloc(fn('trg_chat_members_garda'), "RAISE EXCEPTION 'CHAT_CITIT_DOAR_PRIN_FN_CHAT_MARK_READ' USING ERRCODE = '42501';", 'NULL;')],
  ['setarile altuia', () => inloc(fn('trg_chat_members_garda'), "RAISE EXCEPTION 'CHAT_SETARI_DOAR_ALE_TALE' USING ERRCODE = '42501';", 'NULL;')],
  ['membru mutat in alt chat', () => inloc(fn('trg_chat_members_garda'), "RAISE EXCEPTION 'CHAT_MEMBRU_CAMP_IMUABIL' USING ERRCODE = '42501';", 'NULL;')],
  ['implicitele membrului nou neimpuse', () => inloc(fn('trg_chat_members_garda'), 'NEW.muted := false;', 'NULL;')],
  ['adaugare fara cont activ', () => inloc(fn('fn_chat_membru_nou_verifica'), "RAISE EXCEPTION 'CHAT_MEMBRU_INVALID' USING ERRCODE = 'PT400';", 'NULL;')],
  ['adaugare fara lacat (L01)', () => inloc(fn('fn_chat_membru_nou_verifica'), "IF NOT pg_try_advisory_xact_lock(hashtextextended('chat.membri:' || p_chat_id::text, 0)) THEN", 'IF false THEN')],
  ['promovare fara lacat (L01)', () => inloc(fn('trg_chat_members_garda'), "AND NOT pg_try_advisory_xact_lock(hashtextextended('chat.membri:' || OLD.chat_id::text, 0)) THEN", 'AND false THEN')],
  ['adaugare fara plafon', () => inloc(fn('fn_chat_membru_nou_verifica'), '>= 200', '>= 100000')],
  ['adaugare de catre orice membru', () => {
    const t = fn('fn_chat_membru_nou_verifica'), v = 'NOT (public.fn_is_chat_admin(p_chat_id, v_uid) OR public.fn_is_app_owner(v_uid))'
    if (t.split(v).length !== 3) throw new Error('mutant: conditia de drept nu apare de 2 ori')
    return t.split(v).join('NOT (public.fn_is_chat_member(p_chat_id, v_uid) OR public.fn_is_app_owner(v_uid))')
  }],
  ['cont activ fara banned_until', () => inloc(fn('fn_chat_utilizator_activ'), ' AND (u.banned_until IS NULL OR u.banned_until <= now())', '')],
  ['cont activ fara profil cerut', () => inloc(fn('fn_chat_utilizator_activ'), ' JOIN public.profiles p ON p.id = u.id', '')],
  ['creare cu 201', () => inloc(fn('fn_chat_creeaza'), 'cardinality(v_membri) + 1 > 200', 'cardinality(v_membri) > 200')],
  ['creare fara deduplicare', () => inloc(fn('fn_chat_creeaza'), 'array_agg(DISTINCT x.m ORDER BY x.m)', 'array_agg(x.m)')],
  ['creare cu nume gol', () => inloc(fn('fn_chat_creeaza'), 'BETWEEN 1 AND 100', 'BETWEEN 0 AND 100')],
  ['creare cu membri inactivi', () => inloc(fn('fn_chat_creeaza'), "WHERE public.fn_chat_utilizator_activ(x.m) IS NOT TRUE) THEN", 'WHERE false) THEN')],
  ['creare de catre un cont blocat', () => inloc(fn('fn_chat_creeaza'), 'v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE', 'v_uid IS NULL')],
  ['mark_read inapoi in timp', () => inloc(MARK_READ, 'greatest(cm.last_read_at, now())', 'now()')],
  ['mark_read tacut pentru nemembru', () => inloc(MARK_READ, "RAISE EXCEPTION 'CHAT_NU_ESTI_MEMBRU' USING ERRCODE = '42501';", 'NULL;')],
  ['crearea directa pentru oricine', () => 'DROP POLICY chats_insert_owner ON public.internal_chats; CREATE POLICY chats_insert_owner ON public.internal_chats FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL)'],
  ['Storage fara stratul restrictiv de citire', () => 'DROP POLICY chat_imagini_r_citire ON storage.objects'],
  ['Storage fara stratul restrictiv de incarcare', () => 'DROP POLICY chat_imagini_r_incarcare ON storage.objects'],
  ['Storage fara stratul restrictiv de modificare', () => 'DROP POLICY chat_imagini_r_modificare ON storage.objects'],
  ['Storage fara stratul restrictiv de stergere', () => 'DROP POLICY chat_imagini_r_stergere ON storage.objects'],
  ['Storage incarcare fara forma caii', () => inloc(fn('fn_chat_imagine_permis'), "AND p_name ~ '^[1-9][0-9]{0,17}/[A-Za-z0-9_-]{1,100}[.][a-z0-9]{1,10}$'", '')],
  ['Storage stergere si de owner', () => inloc(fn('fn_chat_imagine_permis'), "RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text;", 'RETURN (p_owner_id IS NOT NULL AND p_owner_id = v_uid::text) OR public.fn_is_app_owner(v_uid);')],
  ['Storage citire pentru orice autentificat', () => inloc(fn('fn_chat_imagine_permis'), 'RETURN coalesce(public.fn_is_app_owner(v_uid), false) OR', 'RETURN true OR')],
  ['Storage incarcare si de owner', () => inloc(fn('fn_chat_imagine_permis'), "AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);\n  ELSIF p_op = 'delete'", "AND (coalesce(public.fn_is_chat_member(v_chat, v_uid), false) OR public.fn_is_app_owner(v_uid));\n  ELSIF p_op = 'delete'")],
  ['raspuns fara garda "acelasi chat"', () => 'ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_reply_to_fkey; ALTER TABLE public.chat_messages ADD CONSTRAINT m_fk FOREIGN KEY (reply_to_id) REFERENCES public.chat_messages (id) ON DELETE SET NULL'],
  ['citatul sters = mesajul sters', () => 'ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_reply_to_fkey; ALTER TABLE public.chat_messages ADD CONSTRAINT m_fk FOREIGN KEY (chat_id, reply_to_id) REFERENCES public.chat_messages (chat_id, id) ON DELETE CASCADE'],
  ['fara unicitatea cheii clientului', () => 'ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_sender_client_key'],
  ['cheia clientului unica global', () => 'ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_sender_client_key; ALTER TABLE public.chat_messages ADD CONSTRAINT m_u UNIQUE (client_id)'],
  ['bucket-ul fara limite', () => "UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL WHERE id = 'chat-imagini'"],
  ['bucket-ul accepta svg', () => "UPDATE storage.buckets SET allowed_mime_types = allowed_mime_types || ARRAY['image/svg+xml'] WHERE id = 'chat-imagini'"],
  ['politica membrilor cu auto-adaugare (si fara garda)', () => "DROP TRIGGER tg_chat_members_garda ON public.chat_members; DROP POLICY chat_members_insert_admin ON public.chat_members; CREATE POLICY chat_members_insert_admin ON public.chat_members FOR INSERT TO authenticated WITH CHECK (fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid()) OR user_id = auth.uid())"],
]

if (ruleaza('t3')) {
  console.log('--- t3: mutanti peste starea migrata (' + MUTANTI.length + ')')
  const db = await bazaCuDate()
  await aplica(db)
  const s0 = await stare(db)
  for (const [nume, f] of MUTANTI) {
    let sql
    try { sql = f() } catch (e) { ok(false, `t3 mutant INVALID (${nume}): ${e.message}`); continue }
    try { await db.exec('BEGIN'); await db.exec(sql) } catch (e) { try { await db.exec('ROLLBACK') } catch { /* */ } ok(false, `t3 mutant INVALID (${nume}): nu se aplica: ${e.message.slice(0, 120)}`); continue }
    // testul ruleaza in tranzactia mutantului (BEGIN-ul lui = avertisment); ROLLBACK-ul final il anuleaza si pe mutant
    const r = await testSql(db)
    try { await db.exec('ROLLBACK') } catch { /* deja anulata */ }
    const prins = r.esecuri > 0 || !!r.eroare
    ok(prins, `t3 prins: ${nume} -> ` + (r.nu.length ? r.nu.slice(0, 2).map(x => x.slice(4, 80)).join(' ; ') : (r.eroare || 'NIMIC').slice(0, 100)))
    const s1 = await stare(db)
    if (JSON.stringify(s1) !== JSON.stringify(s0)) { ok(false, `t3 starea nu s-a refacut dupa mutantul ${nume}`); break }
  }
  // controlul: fara mutant, in aceeasi forma (BEGIN exterior), testul trece
  await db.exec('BEGIN')
  const r = await testSql(db)
  try { await db.exec('ROLLBACK') } catch { /* */ }
  ok(!r.eroare && r.esecuri === 0, `t3 control (fara mutant, aceeasi forma): verificari=${r.verificari} esec=${r.esecuri}`)
  await db.close()
}

// t4: comparatia de stare a probei pe clona (supabase/tests/20270312a_chat_web_stare.sql) vede FIECARE categorie declarata in antetul ei;
// fiecare schimbare ruleaza intr-o tranzactie anulata, pe forma de azi cu datele sintetice
const SCHIMBARI_STARE = [
  ['politica: expresia', `ALTER POLICY chat_imagini_read ON storage.objects USING (false)`],
  ['politica: rolurile', `ALTER POLICY chat_imagini_read ON storage.objects TO authenticated, anon`],
  ['politica: noua pe storage.buckets', `CREATE POLICY t4_x ON storage.buckets FOR SELECT TO authenticated USING (true)`],
  ['politica: pe un tabel al chat-ului', `ALTER POLICY chats_select_member ON public.internal_chats USING (true)`],
  ['functie: corpul', `CREATE OR REPLACE FUNCTION public.fn_chat_mark_read(p_chat_id bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $x$BEGIN END$x$`],
  ['functie: configuratia', `ALTER FUNCTION public.fn_is_app_owner(uuid) SET work_mem = '1MB'`],
  ['functie: DEFINER', `ALTER FUNCTION public.fn_is_app_owner(uuid) SECURITY INVOKER`],
  ['functie: volatilitatea', `ALTER FUNCTION public.fn_is_app_owner(uuid) VOLATILE`],
  ['functie: ACL', `GRANT EXECUTE ON FUNCTION public.fn_is_app_owner(uuid) TO service_role WITH GRANT OPTION`],
  ['coloana: tipul', `ALTER TABLE public.chat_messages ALTER COLUMN imagine_path TYPE varchar(600)`],
  ['coloana: noua', `ALTER TABLE public.chat_members ADD COLUMN t4 integer`],
  ['coloana: implicitul', `ALTER TABLE public.chat_members ALTER COLUMN muted SET DEFAULT true`],
  ['coloana: NOT NULL', `ALTER TABLE public.internal_chats ALTER COLUMN name DROP NOT NULL`],
  ['coloana: ACL', `GRANT UPDATE (muted) ON public.chat_members TO anon`],
  ['coloana: a vederii (ACL)', `DO $x$ BEGIN EXECUTE format('GRANT SELECT (%I) ON public.v_chat_list TO anon WITH GRANT OPTION',
     (SELECT attname FROM pg_attribute WHERE attrelid = 'public.v_chat_list'::regclass AND attnum = 1)); END $x$`],
  ['constrangere', `ALTER TABLE public.chat_messages ADD CONSTRAINT t4_c CHECK (true)`],
  ['index', `CREATE INDEX t4_i ON public.chat_messages (deleted)`],
  ['trigger: activarea', `ALTER TABLE public.chat_messages DISABLE TRIGGER tg_chat_touch_on_message`],
  ['RLS oprit pe chat_messages', `ALTER TABLE public.chat_messages DISABLE ROW LEVEL SECURITY`],
  ['RLS oprit pe storage.objects', `ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY`],
  ['FORCE RLS', `ALTER TABLE public.chat_members FORCE ROW LEVEL SECURITY`],
  ['ACL tabel', `REVOKE SELECT ON public.chat_members FROM authenticated`],
  ['ACL secventa', `GRANT USAGE ON SEQUENCE public.chat_messages_id_seq TO anon WITH GRANT OPTION`],
  ['ACL storage.buckets', `GRANT SELECT ON storage.buckets TO anon WITH GRANT OPTION`],
  ['vederea: optiunile', `ALTER VIEW public.v_chat_list SET (security_invoker = off)`],
  ['vederea: ACL', `REVOKE SELECT ON public.v_chat_list FROM authenticated`],
  ['vederea: definitia', `DO $x$ BEGIN EXECUTE 'CREATE OR REPLACE VIEW public.v_chat_list WITH (security_invoker = on) AS ' || rtrim(rtrim(pg_get_viewdef('public.v_chat_list'::regclass)), ';') || ' LIMIT 1000000'; END $x$`],
  ['bucket: limita', `UPDATE storage.buckets SET file_size_limit = 1 WHERE id = 'chat-imagini'`],
  ['bucket: public', `UPDATE storage.buckets SET public = true WHERE id = 'chat-imagini'`],
  ['bucket: tipurile', `UPDATE storage.buckets SET allowed_mime_types = ARRAY['image/png'] WHERE id = 'chat-imagini'`],
  ['bucket: avif_autodetection', `UPDATE storage.buckets SET avif_autodetection = NOT coalesce(avif_autodetection, false) WHERE id = 'chat-imagini'`],
  ['bucket: owner_id', `UPDATE storage.buckets SET owner_id = 't4' WHERE id = 'chat-imagini'`],
  ['bucket: owner', `UPDATE storage.buckets SET owner = 'd0000000-0000-4000-8000-000000000003' WHERE id = 'chat-imagini'`],
  ['bucket: name', `UPDATE storage.buckets SET name = 'chat-imagini-t4' WHERE id = 'chat-imagini'`],
  ['bucket: created_at', `UPDATE storage.buckets SET created_at = created_at - interval '1 day' WHERE id = 'chat-imagini'`],
  ['bucket: updated_at', `UPDATE storage.buckets SET updated_at = updated_at + interval '1 day' WHERE id = 'chat-imagini'`],
  ['date: internal_chats', `UPDATE public.internal_chats SET archived = true WHERE id = 1`],
  ['date: chat_members', `UPDATE public.chat_members SET muted = true WHERE id = (SELECT min(id) FROM public.chat_members)`],
  ['date: chat_messages', `UPDATE public.chat_messages SET deleted = NOT deleted WHERE id = (SELECT min(id) FROM public.chat_messages)`],
  ['date: metadata unui obiect din bucket', `UPDATE storage.objects SET metadata = '{"x": 1}' WHERE bucket_id = 'chat-imagini' AND name LIKE '3/%'`],
  ['date: user_metadata unui obiect', `UPDATE storage.objects SET user_metadata = '{"t4": 1}' WHERE bucket_id = 'chat-imagini' AND name LIKE '3/%'`],
  ['date: updated_at unui obiect', `UPDATE storage.objects SET updated_at = updated_at + interval '1 day' WHERE bucket_id = 'chat-imagini' AND name LIKE '3/%'`],
  ['date: owner unui obiect', `UPDATE storage.objects SET owner = 'd0000000-0000-4000-8000-000000000003' WHERE bucket_id = 'chat-imagini' AND name LIKE '3/%'`],
  ['date: updated_at unui chat', `UPDATE public.internal_chats SET updated_at = updated_at + interval '1 second' WHERE id = 2`],
  ['date: obiect nou in bucket', `INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', '2/t4.jpg', 'd0000000-0000-4000-8000-000000000002')`],
]
if (ruleaza('t4')) {
  console.log('--- t4: comparatia de stare a probei pe clona (' + SCHIMBARI_STARE.length + ' schimbari)')
  const STARE = citeste('supabase/tests/20270312a_chat_web_stare.sql')
  const db = await bazaCuDate()
  await db.exec('RESET ROLE')
  const h = async () => (await db.query(STARE)).rows[0].stare_312a
  const s0 = await h()
  ok(/^[0-9a-f]{32}$/.test(s0) && s0 === await h(), 't4 starea se citeste si e stabila')
  for (const [nume, sql] of SCHIMBARI_STARE) {
    let s1 = null
    try { await db.exec('BEGIN'); await db.exec(sql); s1 = await h() } catch (e) { ok(false, `t4 schimbare INVALIDA (${nume}): ${e.message.slice(0, 120)}`) }
    try { await db.exec('ROLLBACK') } catch { /* */ }
    if (s1 !== null) ok(s1 !== s0, `t4 vazut: ${nume}`)
  }
  ok(await h() === s0, 't4 starea refacuta dupa schimbari (anulate)')
  // ce NU intra (declarat): valoarea secventelor
  await db.exec(`SELECT nextval('public.chat_messages_id_seq')`)
  ok(await h() === s0, 't4 secventa avansata nu schimba starea (declarat)')
  // ce face proba pe clona: aplicare -> alta stare; revenire -> exact starea de pornire (fara verde fals / rosu fals)
  await aplica(db); await db.exec('RESET ROLE')
  ok(await h() !== s0, 't4 dupa aplicare starea difera')
  await revino(db); await db.exec('RESET ROLE')
  ok(await h() === s0, 't4 aplicare + revenire = exact starea de pornire (fisierul folosit pe clona)')
  await db.close()
}

console.log(`VERDICT ${NUME} local: verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
