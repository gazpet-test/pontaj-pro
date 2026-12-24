// Proba locala a migrarii 20270313a (Chat Web Gazpet, notificari Web Push) pe PGlite - NU atinge nicio baza reala.
// Rulare: node supabase/tests/pglite/20270313a_chat_web_push_local.mjs [t1|t2|t3|t4 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
//   t1  aplicarea (ca runner-ul) peste 20270312a + date "de azi" sintetice, apoi testul supabase/tests/20270313a_chat_web_push.test.sql
//   t2  revenirea = starea de dinainte; refuzurile revenirii (date in tabelele noi, deriva, fara marcaj, 20270312a schimbata); reaplicarea + testul;
//       refuzurile migrarii (a doua aplicare, fara marcaj, fara secret / secret rau / _VECHI, fn_verifica_secret alta, job cron existent, chat schimbat)
//   t3  mutanti peste starea migrata (fiecare slabeste O regula); testul SQL trebuie sa pice pe fiecare. Un mutant care nu se poate aplica = INVALID
//   t4  SQL-ul probei pe clona (fixture-ul din heredoc, sarcinile comise, fisierul de curatare) pe PostgreSQL, migrarea aplicata si revenita
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { citeste, bazaPush, aplica, revino, caRunner, F_MIG, F_REV, F_TEST, NUME, SECRET_PROBA } from './20270313a_chat_web_push_baza.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message + (e.where ? ' | ' + e.where : '')); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message) + (e && e.where ? ' | ' + e.where : '')); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }
const MIG = citeste(F_MIG), REV = citeste(F_REV), TEST = citeste(F_TEST)
const MIG312 = citeste('supabase/migrations/20270312a_chat_web_baza.sql')
const bloc = (t, nume) => { const a = t.indexOf(`-- >>> ${nume}`), b = t.indexOf(`-- <<< ${nume}`); if (a < 0 || b < a) throw new Error('bloc lipsa ' + nume); return t.slice(a, b) }

// date "de azi" (sintetice, NU reale): 2 chat-uri, 6 membri, 8 mesaje
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 5) i;
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT id, email, 'AZI ' || right(id::text, 2), 'manager_santier', right(id::text, 2) = '01' FROM auth.users WHERE id::text LIKE 'd0000000-%';
INSERT INTO public.internal_chats (id, name, chat_type, is_general, created_by, created_at, updated_at) VALUES
  (1, 'General', 'group', true, 'd0000000-0000-4000-8000-000000000001', '2026-01-01', '2026-12-01'),
  (2, 'Santier', 'group', false, 'd0000000-0000-4000-8000-000000000001', '2026-02-01', '2026-12-02');
SELECT setval('public.internal_chats_id_seq', 2);
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 1, ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END, '2026-01-01', '2026-12-01' FROM generate_series(1, 4) i;
INSERT INTO public.chat_members (chat_id, user_id, member_role, joined_at, last_read_at)
  SELECT 2, ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'member', '2026-02-01', '2026-12-01' FROM generate_series(4, 5) i;
INSERT INTO public.chat_messages (chat_id, sender_id, content, created_at)
  SELECT 1 + (i % 2), ('d0000000-0000-4000-8000-' || lpad((4 + i % 2)::text, 12, '0'))::uuid, 'mesaj ' || i, timestamptz '2026-11-01' + i * interval '1 hour' FROM generate_series(1, 8) i;
UPDATE public.internal_chats SET updated_at = timestamptz '2026-12-01' + (id - 1) * interval '1 day';
`
async function bazaCuDate(o) { const db = await bazaPush(o); await db.exec(DATE_AZI); return db }

// starea completa: amprenta chat-ului 312a (piese + drepturi), datele chat-ului, obiectele din public (tabele + ACL, functii + ACL + definitii),
// triggerele pe chat_messages, joburile cron, secretele (doar numele), comentariile (fn_chat_creeaza + stampilele Izometrie), portile
async function stare(db) {
  await db.exec('RESET ROLE'); await db.exec('SET search_path = public, pg_temp')
  await db.exec(bloc(MIG312, 'PIESE_CHAT v1') + bloc(MIG312, 'AMPRENTA_CHAT v2') + bloc(MIG312, 'DATE_CHAT v1'))
  const r = (await db.query(`SELECT pg_temp.chat_web_amprenta() AS a, pg_temp.chat_web_date() AS d,
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS rel,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ','
       ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND NOT t.tgisinternal) AS tg,
    (SELECT string_agg(conname || ':' || conrelid::regclass::text || ':' || pg_get_constraintdef(oid), ',' ORDER BY conrelid::regclass::text, conname)
       FROM pg_constraint WHERE confrelid = 'public.chat_messages'::regclass OR conrelid = 'public.chat_messages'::regclass) AS fk,
    (SELECT coalesce(string_agg(j.jobname || ':' || j.schedule || ':' || j.command || ':' || j.username || ':' || j.active::text, ',' ORDER BY j.jobname), '-') FROM cron.job j) AS cron,
    (SELECT string_agg(s.name, ',' ORDER BY s.name) FROM vault.decrypted_secrets s) AS vault,
    (SELECT string_agg(y.polname || ':' || y.polrelid::regclass::text, ',' ORDER BY y.polname) FROM pg_policy y) AS pol,
    public.fn_izo_porti_lipsa()::text AS lipsa`)).rows[0]
  await db.exec('DROP FUNCTION pg_temp.chat_web_amprenta(); DROP FUNCTION pg_temp.chat_web_piese(); DROP FUNCTION pg_temp.chat_web_date(); RESET search_path')
  return r
}
const egalStare = (x, y) => JSON.stringify(x) === JSON.stringify(y)

async function testSql(db) {
  const note = []
  let eroare = null
  try {
    await db.exec('RESET ROLE'); await db.exec("SET clona.da = 'da'")
    await db.exec(TEST, { onNotice: x => note.push(x.message) })
  } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* anulata */ } }
  await db.exec('RESET ROLE'); await db.exec('RESET clona.da')
  const v = note.find(x => x.startsWith('TEST 20270313a: verificari=')) || ''
  const m = v.match(/verificari=(\d+) esec=(\d+)/)
  return { note, eroare, verificari: m ? +m[1] : 0, esecuri: m ? +m[2] : -1, nu: note.filter(x => x.startsWith('NU  ')) }
}
const asteaptaRefuz = async (p, re, m) => { try { await p; ok(false, m + ' (a trecut)') } catch (e) { ok(re.test(e.message), m + ' -> ' + e.message.slice(0, 140)) } }

if (ruleaza('t1')) {
  console.log('--- t1: aplicare + test SQL')
  const db = await bazaCuDate()
  const inainte = await stare(db)
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea s-a aplicat (NOTICE: ' + jurnal.length + ')')
  const dupa = await stare(db)
  ok(dupa.d === inainte.d, 't1 datele chat-ului neatinse')
  ok(dupa.lipsa === '{}', 't1 portile Izometrie verzi dupa')
  ok(dupa.cron === "chat_push_plasa:* * * * *:SELECT public.fn_chat_push_plasa():postgres:true", 't1 jobul cron: ' + dupa.cron)
  ok(/^chat_push_20270313a amprenta_312a=[0-9a-f]{32} amprenta_push=[0-9a-f]{32}$/.test((await db.query(`SELECT obj_description('public.chat_push_coada'::regclass, 'pg_class') AS c`)).rows[0].c), 't1 comentariul amprentei pe coada')
  // fara mesaje noi: nicio cerere spre edge; datele de azi nu au produs sarcini
  ok((await db.query('SELECT count(*)::int AS n FROM net.http_request_queue')).rows[0].n === 0, 't1 aplicarea nu a chemat edge-ul')
  const r = await testSql(db)
  for (const x of r.nu) console.log('    ' + x)
  if (r.eroare) console.log('    eroare: ' + r.eroare)
  ok(!r.eroare && r.esecuri === 0 && r.verificari >= 80, `t1 testul SQL: verificari=${r.verificari} esec=${r.esecuri}`)
  const dupaTest = await stare(db)
  ok(egalStare(dupaTest, dupa), 't1 testul nu lasa nimic (ROLLBACK)')
  ok((await db.query('SELECT count(*)::int AS n FROM net.http_request_queue')).rows[0].n === 0, 't1 testul nu lasa cereri pg_net (anulate cu tranzactia)')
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
    for (const k of Object.keys(inainte)) ok(rev[k] === inainte[k], `t2 dupa revenire ${k} = starea de dinainte` + (rev[k] === inainte[k] ? '' : ` (gasit ${String(rev[k]).slice(0, 160)})`))
    await asteaptaRefuz(revino(db), /20270313a revenire: migrarea nu e aplicata/, 't2 a doua revenire refuzata')
    ok(egalStare(await stare(db), rev), 't2 a doua revenire n-a schimbat nimic')
    await aplica(db)
    const re = await stare(db)
    for (const k of Object.keys(dupa)) ok(re[k] === dupa[k], `t2 reaplicarea: ${k} = prima aplicare`)
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    ok(!r.eroare && r.esecuri === 0, `t2 testul dupa reaplicare: verificari=${r.verificari} esec=${r.esecuri}`)
    await asteaptaRefuz(aplica(db), /20270313a: obiectele push exista deja/, 't2 a doua aplicare refuzata')
    // L14: date in tabelele noi = revenirea refuza (abonament, setare, sarcina)
    for (const [nume, sql, undo] of [
      ['un abonament', `INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid) VALUES ('d0000000-0000-4000-8000-000000000002', 'https://fcm.googleapis.com/fcm/send/t2', repeat('A', 87), repeat('a', 22), repeat('K', 87))`,
        'DELETE FROM public.chat_push_abonamente'],
      ['o setare', `INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES ('d0000000-0000-4000-8000-000000000002', true)`, 'DELETE FROM public.chat_push_setari']]) {
      await db.exec(sql)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), /randuri in abonamente/, `t2 revenirea refuza cand exista ${nume}`)
      ok(egalStare(await stare(db), s1), `t2 refuzul (${nume}) n-a schimbat nimic`)
      await db.exec(undo)
    }
    // deriva dupa aplicare = revenirea refuza
    for (const [nume, sql, undo, rx = /deriva/] of [
      ['drept pe coada dat lui authenticated', 'GRANT SELECT ON public.chat_push_coada TO authenticated', 'REVOKE SELECT ON public.chat_push_coada FROM authenticated'],
      ['EXECUTE pe preia dat lui authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_chat_push_preia(uuid, integer, text) TO authenticated', 'REVOKE EXECUTE ON FUNCTION public.fn_chat_push_preia(uuid, integer, text) FROM authenticated'],
      ['antet schimbat (COST) pe plasa', 'ALTER FUNCTION public.fn_chat_push_plasa() COST 5', 'ALTER FUNCTION public.fn_chat_push_plasa() COST 100'],
      ['trigger-ul dezactivat', 'ALTER TABLE public.chat_messages DISABLE TRIGGER tg_chat_push_mesaj_nou', 'ALTER TABLE public.chat_messages ENABLE TRIGGER tg_chat_push_mesaj_nou'],
      ['o politica noua pe abonamente', 'CREATE POLICY t2_x ON public.chat_push_abonamente FOR SELECT TO authenticated USING (true)', 'DROP POLICY t2_x ON public.chat_push_abonamente'],
      ['jobul cron schimbat', `UPDATE cron.job SET schedule = '*/5 * * * *' WHERE jobname = 'chat_push_plasa'`, `UPDATE cron.job SET schedule = '* * * * *' WHERE jobname = 'chat_push_plasa'`],
      ['comentariul amprentei sters', 'COMMENT ON TABLE public.chat_push_coada IS NULL', null, /comentariul amprentei lipseste/],
      ['chat-ul 312a schimbat dupa (COST pe fn_is_app_owner)', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 5', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 100', /amprenta 20270312a|chat-ul nu e exact/],
      ['jobul cron sters', `DELETE FROM cron.job WHERE jobname = 'chat_push_plasa'`, `INSERT INTO cron.job (jobname, schedule, command, username) VALUES ('chat_push_plasa', '* * * * *', 'SELECT public.fn_chat_push_plasa()', 'postgres')`, /jobul cron|deriva/]]) {
      const comentariu = (await db.query(`SELECT obj_description('public.chat_push_coada'::regclass, 'pg_class') AS c`)).rows[0].c
      const s0 = await stare(db)
      await db.exec(sql)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), rx, `t2 deriva (${nume}): revenirea refuza`)
      ok(egalStare(await stare(db), s1), `t2 deriva (${nume}): nimic schimbat`)
      await db.exec(undo || `COMMENT ON TABLE public.chat_push_coada IS '${comentariu.replace(/'/g, "''")}'`)
      const s2 = await stare(db)
      ok(egalStare(s2, s0) || nume === 'jobul cron sters', `t2 deriva (${nume}): starea refacuta pentru pasul urmator`)
    }
    await asteaptaRefuz(revino(db, REV, { marcaj: false }), /garda start/, 't2 revenirea fara marcaj refuzata')
    await revino(db)
    const fin = await stare(db)
    for (const k of Object.keys(inainte)) ok(fin[k] === inainte[k] || (k === 'cron' && fin[k] === inainte[k]), `t2 revenirea finala: ${k} = starea de dinainte` + (fin[k] === inainte[k] ? '' : ` (gasit ${String(fin[k]).slice(0, 160)})`))
    await db.close()
  }
  // refuzurile migrarii (PRE): fiecare pe o baza noua, nimic schimbat
  {
    const db = await bazaCuDate()
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db, MIG, { marcaj: false }), /garda start/, 't2 aplicarea fara marcaj refuzata')
    await asteaptaRefuz(caRunner(db, 'alt_nume', MIG), /garda start/, 't2 aplicarea cu marcajul altei migrari refuzata')
    ok(egalStare(await stare(db), s0), 't2 refuzurile garzii n-au schimbat nimic')
    await db.close()
  }
  for (const [nume, sql, re, o] of [
    ['fara CHAT_PUSH_SECRET', 'SELECT 1', /CHAT_PUSH_SECRET/, { secret: false }],
    ['secretul nu e hex', `UPDATE vault.secrets SET secret = 'scurt' WHERE name = 'CHAT_PUSH_SECRET'`, /CHAT_PUSH_SECRET/],
    ['secretul _VECHI exista', `SELECT vault.create_secret('${'b4'.repeat(32)}', 'CHAT_PUSH_SECRET_VECHI')`, /CHAT_PUSH_SECRET/],
    ['fn_verifica_secret alta (ACL)', 'GRANT EXECUTE ON FUNCTION public.fn_verifica_secret(text, text) TO authenticated', /fn_verifica_secret/],
    ['fn_verifica_secret alta (corp)', `CREATE OR REPLACE FUNCTION public.fn_verifica_secret(p_nume text, p_secret text) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'vault', 'pg_temp' AS $f$ SELECT true $f$`, /fn_verifica_secret/],
    ['un job cron chat_push exista', `INSERT INTO cron.job (jobname, schedule, command, username) VALUES ('chat_push_vechi', '* * * * *', 'SELECT 1', 'postgres')`, /job cron/],
    ['chat-ul schimbat dupa 20270312a', 'ALTER FUNCTION public.fn_is_app_owner(uuid) COST 5', /amprenta/],
    ['RLS oprit pe chat_messages', 'ALTER TABLE public.chat_messages DISABLE ROW LEVEL SECURITY', /RLS-ul nu e activ|amprenta/],
    ['o functie cheama coada pg_net si e a clientilor', `CREATE FUNCTION public.t2_citeste_coada() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $f$ SELECT count(*) FROM net.http_request_queue $f$`, /coada pg_net/],
    ['portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie/]]) {
    const dbx = await bazaCuDate(o)
    if (nume === 'secretul nu e hex') { await dbx.exec('SET SESSION AUTHORIZATION supabase_admin'); await dbx.exec(sql); await dbx.exec('SET SESSION AUTHORIZATION postgres') } else await dbx.exec(sql)
    const s1 = await stare(dbx)
    await asteaptaRefuz(aplica(dbx), re, `t2 PRE: ${nume} -> aplicarea refuzata`)
    ok(egalStare(await stare(dbx), s1), `t2 PRE: ${nume} -> nimic schimbat`)
    await dbx.close()
  }
}

// mutantii: fiecare slabeste O regula peste starea migrata; testul SQL trebuie sa pice
const fn = nume => {
  const a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); if (a < 0) throw new Error('functie lipsa ' + nume)
  const b = MIG.indexOf('$fn$;', a); return MIG.slice(a, b + 5).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
}
const inloc = (t, vechi, nou) => { const k = t.split(vechi).length - 1; if (k !== 1) throw new Error(`mutant: "${vechi.slice(0, 60)}" apare de ${k} ori`); return t.split(vechi).join(nou) }
// scoate textul de la `de` pana la `pana` inclusiv (fiecare o singura data)
const taie = (t, de, pana) => {
  for (const s of [de, pana]) { const k = t.split(s).length - 1; if (k !== 1) throw new Error(`mutant: "${s.slice(0, 60)}" apare de ${k} ori`) }
  const a = t.indexOf(de), b = t.indexOf(pana, a)
  if (b < 0) throw new Error('mutant: capetele in ordine gresita')
  return t.slice(0, a) + t.slice(b + pana.length)
}
const MUTANTI = [
  ['destinatar si cu "fara sunet"', () => inloc(fn('fn_chat_push_destinatar'), 'cm.muted IS FALSE AND ', '')],
  ['destinatar si cu notificarile oprite', () => inloc(fn('fn_chat_push_destinatar'), ' AND cm.notifications_enabled IS TRUE', '')],
  ['destinatar si in chat arhivat', () => inloc(fn('fn_chat_push_destinatar'), '\n                    AND c.archived IS FALSE', '')],
  ['destinatar si cont inactiv', () => inloc(fn('fn_chat_push_destinatar'), '\n     AND public.fn_chat_utilizator_activ(p_user) IS TRUE', '')],
  ['destinatar si autorul', () => inloc(fn('fn_chat_push_destinatar'), ' AND p_user IS DISTINCT FROM p_autor', '')],
  // owner-ul nemembru: trigger-ul pleaca de la membri, deci regula se slabeste in AMBELE locuri (altfel mutantul e echivalent)
  ['destinatar si owner-ul nemembru', () => inloc(inloc(fn('fn_chat_push_destinatar'), 'AND EXISTS (SELECT 1 FROM public.chat_members cm', 'AND (public.fn_is_app_owner(p_user) OR EXISTS (SELECT 1 FROM public.chat_members cm'),
    'AND c.archived IS FALSE)', 'AND c.archived IS FALSE))') + ';\n' +
    inloc(fn('trg_chat_push_mesaj_nou'), 'JOIN public.chat_members cm ON cm.chat_id = m.chat_id\n      JOIN public.chat_push_abonamente a ON a.user_id = cm.user_id AND a.expirat_la IS NULL',
      'JOIN public.chat_push_abonamente a ON a.expirat_la IS NULL CROSS JOIN LATERAL (SELECT a.user_id) cm')],
  ['trigger fara sub-bloc (eroarea strica mesajul)', () => inloc(fn('trg_chat_push_mesaj_nou'), "  EXCEPTION WHEN OTHERS THEN\n    v_n := 0;\n    RAISE WARNING 'chat_push: notificarea nu s-a pus in coada (%)', SQLSTATE;\n", '')],
  // apelul spre edge in ACELASI sub-bloc cu coada: o eroare a apelului anuleaza si sarcinile (constatarea r1)
  ['trigger: apelul in sub-blocul cozii', () => inloc(inloc(fn('trg_chat_push_mesaj_nou'), '    GET DIAGNOSTICS v_n = ROW_COUNT;\n',
    "    GET DIAGNOSTICS v_n = ROW_COUNT;\n    IF v_n > 0 THEN PERFORM public.fn_chat_push_cheama('mesaj'); END IF;\n"),
    "  IF v_n > 0 THEN\n    BEGIN\n      PERFORM public.fn_chat_push_cheama('mesaj');\n    EXCEPTION WHEN OTHERS THEN\n      RAISE WARNING 'chat_push: apelul spre edge ramane pe plasa (%)', SQLSTATE;\n    END;\n  END IF;\n", '')],
  ['trigger: apelul fara sub-bloc propriu', () => inloc(fn('trg_chat_push_mesaj_nou'),
    "    BEGIN\n      PERFORM public.fn_chat_push_cheama('mesaj');\n    EXCEPTION WHEN OTHERS THEN\n      RAISE WARNING 'chat_push: apelul spre edge ramane pe plasa (%)', SQLSTATE;\n    END;\n",
    "    PERFORM public.fn_chat_push_cheama('mesaj');\n")],
  ['trigger si pe abonamente expirate', () => inloc(fn('trg_chat_push_mesaj_nou'), ' AND a.expirat_la IS NULL', '')],
  ['trigger si pe mesaje sterse', () => inloc(fn('trg_chat_push_mesaj_nou'), 'WHERE m.deleted IS FALSE\n       AND ', 'WHERE ')],
  ['trigger cheama si fara sarcini', () => inloc(fn('trg_chat_push_mesaj_nou'), 'IF v_n > 0 THEN', 'IF v_n >= 0 THEN')],
  ['apelul fara secret valid', () => inloc(fn('fn_chat_push_cheama'), "IF v_secret IS NULL OR v_secret !~ '^[0-9a-f]{64}$' THEN", 'IF false THEN')],
  ['abonare pentru cont inactiv', () => inloc(fn('fn_chat_push_aboneaza'), 'v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE', 'v_uid IS NULL')],
  ['abonare fara cheie VAPID verificata', () => inloc(fn('fn_chat_push_aboneaza'), "\n     OR p_cheie IS NULL OR p_cheie !~ '^[A-Za-z0-9_-]{87}$'", '').replace('VALUES (v_uid, p_endpoint, p_p256dh, p_auth, p_cheie)', "VALUES (v_uid, p_endpoint, p_p256dh, p_auth, coalesce(p_cheie, repeat('K', 87)))")],
  ['endpoint-ul altuia preluat cu tot cu sarcini', () => inloc(fn('fn_chat_push_aboneaza'), 'IF FOUND AND v_user IS DISTINCT FROM v_uid THEN', 'IF false THEN')],
  ['abonare fara plafon', () => inloc(fn('fn_chat_push_aboneaza'), 'OFFSET 19', 'OFFSET 1000')],
  ['motiv: mesajul sters tot de trimis', () => inloc(fn('fn_chat_push_motiv'), "WHEN m.id IS NULL OR m.deleted IS DISTINCT FROM false THEN 'mesaj_sters'", "WHEN m.id IS NULL THEN 'mesaj_sters'")],
  ['motiv: fara destinatarul reverificat', () => inloc(fn('fn_chat_push_motiv'), 'WHEN public.fn_chat_push_destinatar(m.chat_id, a.user_id, m.sender_id) IS NOT TRUE', 'WHEN false')],
  ['motiv: cheia veche acceptata', () => inloc(fn('fn_chat_push_motiv'), 'WHEN a.cheie_vapid IS DISTINCT FROM p_cheie', 'WHEN false')],
  ['motiv: abonamentul expirat acceptat', () => inloc(fn('fn_chat_push_motiv'), 'WHEN a.id IS NULL OR a.expirat_la IS NOT NULL', 'WHEN a.id IS NULL')],
  ['preluare fara plafonul de incercari', () => inloc(inloc(inloc(fn('fn_chat_push_preia'), 'CASE WHEN y.incercari >= 5', 'CASE WHEN y.incercari >= 50'),
    'AND (y.incercari >= 5 OR', 'AND (y.incercari >= 50 OR'), 'AND q.incercari < 5', 'AND q.incercari < 50')],
  ['preluare fara lease (ia ce e in lucru)', () => inloc(fn('fn_chat_push_preia'), "(q.stare = 'in_lucru' AND q.preluat_la < now() - interval '2 minutes')", "(q.stare = 'in_lucru' AND q.preluat_la < now() + interval '1 minute')")],
  ['preluare fara lease expirat (nu mai reia)', () => inloc(fn('fn_chat_push_preia'), " OR (q.stare = 'in_lucru' AND q.preluat_la < now() - interval '2 minutes')", '')],
  // pasul 1 lipsa: doar candidatii din lot se inchid, un lot scurt nu mai inseamna coada goala (constatarea r1)
  ['preluare fara inchiderea tuturor scadentelor', () => taie(fn('fn_chat_push_preia'), '  UPDATE public.chat_push_coada q\n     SET stare = CASE WHEN x.motiv', '   WHERE q.id = x.id;\n')],
  // (filtrul motivului din pasul 2 e echivalent cu pasul 1 intr-o singura sesiune; schimbarile dintre preluare si trimitere le opreste verifica)
  // verificarea dinaintea trimiterii (constatarea r1)
  ['verifica mereu da', () => inloc(fn('fn_chat_push_verifica'), '  v_motiv := public.fn_chat_push_motiv(p_id, p_cheie);', '  v_motiv := NULL;')],
  ['verifica fara CAS pe token', () => inloc(fn('fn_chat_push_verifica'), " AND q.stare = 'in_lucru' AND q.token = p_token FOR UPDATE;", " AND q.stare = 'in_lucru' FOR UPDATE;")],
  ['verifica data clientului', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_push_verifica(uuid, bigint, text) TO authenticated'],
  // 404 / 410 cu abonamentul ocupat (constatarea r1)
  ['plasa fara dovada 410 din coada', () => taie(fn('fn_chat_push_plasa'), '\n                        OR EXISTS (SELECT 1 FROM public.chat_push_coada e', 'AND e.terminat_la >= x.actualizat_la)')],
  ['plasa sterge si abonamentul reinnoit dupa 410', () => inloc(fn('fn_chat_push_plasa'), '\n                                      AND e.terminat_la >= x.actualizat_la)', ')')],
  ['rezultate: 410 fara dovada in coada', () => inloc(fn('fn_chat_push_rezultate'), "rezultat = CASE WHEN v_rez = 'abonament_expirat' THEN 'abonament_expirat' ELSE v_cod END", 'rezultat = v_cod')],
  ['rezultate fara CAS pe token', () => inloc(fn('fn_chat_push_rezultate'), " AND q.token = p_token FOR UPDATE", ' FOR UPDATE')],
  ['rezultate fara pauza la reluare', () => inloc(fn('fn_chat_push_rezultate'), 'urmatoarea_la = now() + make_interval', 'urmatoarea_la = now() + 0 * make_interval')],
  ['rezultate fara Retry-After', () => inloc(fn('fn_chat_push_rezultate'), 'greatest(v_dupa, ', 'greatest(0, ')],
  ['rezultate fara plafonul de reluari', () => inloc(fn('fn_chat_push_rezultate'), "v_rez = 'reia' AND v_inc < 5", "v_rez = 'reia'")],
  ['rezultate: 410 nu marcheaza abonamentul', () => inloc(fn('fn_chat_push_rezultate'), 'SET expirat_la = coalesce(a.expirat_la, now())', 'SET expirat_la = a.expirat_la')],
  ['rezultate: element invalid opreste lotul', () => inloc(fn('fn_chat_push_rezultate'), "CONTINUE WHEN jsonb_typeof(e) IS DISTINCT FROM 'object'", "IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'x' USING ERRCODE = 'PT400'; END IF; CONTINUE WHEN false")],
  ['plasa nu sterge abonamentele expirate', () => inloc(fn('fn_chat_push_plasa'), 'WHERE x.expirat_la IS NOT NULL OR ', 'WHERE ')],
  ['plasa nu dezleaga conturile inactive', () => inloc(fn('fn_chat_push_plasa'), ' OR public.fn_chat_utilizator_activ(x.user_id) IS NOT TRUE', '')],
  ['plasa cheama mereu', () => inloc(fn('fn_chat_push_plasa'), 'IF v_n > 0 THEN', 'IF true THEN')],
  ['plasa nu curata coada', () => inloc(fn('fn_chat_push_plasa'), "q.terminat_la < now() - interval '3 days'", "q.terminat_la < now() - interval '30 days'")],
  ['continut cu textul fara setare', () => inloc(fn('fn_chat_push_continut'), 'WHEN coalesce(s.arata_text, false)', 'WHEN true')],
  ['continut fara numarul de necitite', () => inloc(fn('fn_chat_push_continut'), ",\n    'n', least(public.fn_chat_push_necitite(p_user), 999))", ')')],
  ['necitite si din chat-uri "fara sunet"', () => inloc(fn('fn_chat_push_necitite'), ' AND cm.muted = false', '')],
  ['proba fara pauza de 30 s', () => inloc(fn('fn_chat_push_proba'), "AND (a.proba_la IS NULL OR a.proba_la < now() - interval '30 seconds')", '')],
  ['proba pe abonamentul altuia', () => inloc(fn('fn_chat_push_proba'), 'WHERE a.user_id = v_uid AND a.endpoint = p_endpoint AND a.expirat_la IS NULL\n       AND', 'WHERE a.endpoint = p_endpoint AND a.expirat_la IS NULL\n       AND')],
  ['proba_expirat pe abonamentul altuia', () => inloc(fn('fn_chat_push_proba_expirat'), 'WHERE a.id = p_id AND a.user_id = v_uid AND', 'WHERE a.id = p_id AND')],
  ['proba_expirat fara versiune', () => inloc(fn('fn_chat_push_proba_expirat'), ' AND a.actualizat_la = p_versiune;', ';')],
  ['proba_expirat data edge-ului (service_role)', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_push_proba_expirat(bigint, timestamptz) TO service_role'],
  // plasa care curata si o dovada 404 / 410 inca valabila (constatarea r2): testul SQL L3 simuleaza abonamentul sarit cu un trigger de proba
  ['plasa curata dovada 404 / 410 inca valabila', () => taie(fn('fn_chat_push_plasa'), "\n       AND NOT (q.stare = 'esuat' AND q.rezultat = 'abonament_expirat'", 'q.terminat_la >= x.actualizat_la))')],
  ['setare NULL acceptata', () => inloc(fn('fn_chat_push_setari'), 'IF p_arata_text IS NULL THEN', 'IF false THEN').replace('VALUES (v_uid, p_arata_text)', 'VALUES (v_uid, coalesce(p_arata_text, false))')],
  ['prenume = tot numele', () => inloc(fn('fn_chat_push_prenume'), "CASE WHEN strpos(x.n, ' ') > 0 THEN substr(x.n, strpos(x.n, ' ') + 1) ELSE x.n END", 'x.n')],
  ['coada citita de authenticated', () => 'GRANT SELECT ON public.chat_push_coada TO authenticated'],
  ['abonament scris direct de client', () => 'GRANT INSERT ON public.chat_push_abonamente TO authenticated'],
  ['abonamentele tuturor vizibile', () => 'DROP POLICY chat_push_abonamente_citire ON public.chat_push_abonamente; CREATE POLICY chat_push_abonamente_citire ON public.chat_push_abonamente FOR SELECT TO authenticated USING (true)'],
  ['abonamentele altora sterse', () => 'DROP POLICY chat_push_abonamente_stergere ON public.chat_push_abonamente; CREATE POLICY chat_push_abonamente_stergere ON public.chat_push_abonamente FOR DELETE TO authenticated USING (true)'],
  ['setarile tuturor vizibile', () => 'DROP POLICY chat_push_setari_citire ON public.chat_push_setari; CREATE POLICY chat_push_setari_citire ON public.chat_push_setari FOR SELECT TO authenticated USING (true)'],
  ['preluarea data clientului', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_push_preia(uuid, integer, text) TO authenticated'],
  ['abonarea data lui anon', () => 'GRANT EXECUTE ON FUNCTION public.fn_chat_push_aboneaza(text, text, text, text) TO anon'],
  ['fara unicitatea (mesaj, abonament)', () => 'ALTER TABLE public.chat_push_coada DROP CONSTRAINT chat_push_coada_mesaj_abonament_key; CREATE UNIQUE INDEX t3_u ON public.chat_push_coada (mesaj_id, abonament_id, creat_la)'],
  ['endpoint fara lista de servicii (CHECK + functie)', () => 'ALTER TABLE public.chat_push_abonamente DROP CONSTRAINT chat_push_abonamente_endpoint_check; ' +
    inloc(fn('fn_chat_push_aboneaza'), "OR p_endpoint !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]{1,63}[.]notify[.]windows[.]com|web[.]push[.]apple[.]com)/[!-~]+$'", "OR p_endpoint !~ '^https://'")],
  ['coada fara stergere in cascada la mesaj', () => 'ALTER TABLE public.chat_push_coada DROP CONSTRAINT chat_push_coada_mesaj_id_fkey'],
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
    const r = await testSql(db)
    try { await db.exec('ROLLBACK') } catch { /* deja anulata */ }
    const prins = r.esecuri > 0 || !!r.eroare
    ok(prins, `t3 prins: ${nume} -> ` + (r.nu.length ? r.nu.slice(0, 2).map(x => x.slice(4, 80)).join(' ; ') : (r.eroare || 'NIMIC').slice(0, 100)))
    const s1 = await stare(db)
    if (!egalStare(s1, s0)) { ok(false, `t3 starea nu s-a refacut dupa mutantul ${nume}`); break }
  }
  await db.exec('BEGIN')
  const r = await testSql(db)
  try { await db.exec('ROLLBACK') } catch { /* */ }
  ok(!r.eroare && r.esecuri === 0, `t3 control (fara mutant, aceeasi forma): verificari=${r.verificari} esec=${r.esecuri}`)
  await db.close()
}

// t4: SQL-ul scriptului de clona rulat pe PostgreSQL (PGlite), cu variabilele inlocuite ca in bash: fixture-ul (heredoc), sarcinile comise
// fara apel spre edge (comise) si fisierul de curatare - cu migrarea aplicata si dupa revenire (tabelele push absente)
if (ruleaza('t4')) {
  console.log('--- t4: SQL-ul probei pe clona (fixture, sarcini comise, curatare)')
  const CLONA = citeste('supabase/tests/20270313a_chat_web_push_clona.sh')
  const CURATA = citeste('supabase/tests/20270313a_chat_web_push_clona_curata.sql')
  const heredoc = dupa => { const i = CLONA.indexOf(dupa); if (i < 0) throw new Error('heredoc lipsa: ' + dupa); const a = CLONA.indexOf('\n', i) + 1; return CLONA.slice(a, CLONA.indexOf('\nSQL\n', a)) }
  const RUN = 'abc123', CONC = 'c313a000-0000-4000-8003-' + RUN
  const uid = k => CONC + k.toString(16).padStart(6, '0')
  const V = { '$(uid 1)': uid(1), '$(uid 2)': uid(2), '$UIDS': `('${uid(1)}'::uuid, '${uid(2)}'::uuid)`, '$NGRUP': 'TEST-CHAT-313A-' + RUN,
    '$EP': 'https://fcm.googleapis.com/fcm/send/c313a-' + RUN, '$RUN': RUN }
  const inlocuieste = (t, extra = {}) => {
    let s = t
    for (const [k, v] of Object.entries({ ...V, ...extra })) s = s.split(k).join(v)
    if (s.includes('$')) throw new Error('variabila neinlocuita: ' + s.slice(s.indexOf('$'), s.indexOf('$') + 20))
    return s
  }
  // valoarea ultimului SELECT (ca psql -At la "-f -": ultima linie tiparita); COMMIT-ul de la final nu are coloane
  const val = async sql => { const u = (await db.exec(sql)).filter(x => x.fields && x.fields.length).pop(); return u && u.rows.length ? Object.values(u.rows[0])[0] : null }
  const nr = async sql => Number((await db.query(sql)).rows[0].n)
  const curata = async (grup = V.$NGRUP) => {
    await db.exec(`SELECT set_config('c313a.ep', '${V.$EP}', false), set_config('c313a.u1', '${uid(1)}', false), set_config('c313a.u2', '${uid(2)}', false),
      set_config('c313a.grup', '${grup}', false), set_config('c313a.mail', 'c313a-${RUN}-%@example.invalid', false)`)
    await db.exec(CURATA)
  }
  const urme = async push => (await nr(`SELECT ((SELECT count(*) FROM auth.users WHERE id IN ('${uid(1)}', '${uid(2)}')) + (SELECT count(*) FROM public.profiles WHERE id IN ('${uid(1)}', '${uid(2)}'))
    + (SELECT count(*) FROM public.internal_chats WHERE name = '${V.$NGRUP}')
    + (SELECT count(*) FROM public.chat_messages m JOIN public.internal_chats c ON c.id = m.chat_id WHERE c.name = '${V.$NGRUP}')`
    + (push ? ` + (SELECT count(*) FROM public.chat_push_abonamente WHERE endpoint = '${V.$EP}') + (SELECT count(*) FROM public.chat_push_setari WHERE user_id IN ('${uid(1)}', '${uid(2)}'))
    + (SELECT count(*) FROM public.chat_push_coada)` : '') + ')::int AS n'))
  const db = await bazaCuDate()
  await aplica(db)
  const s0 = await stare(db)
  const FIX = heredoc('IDS=$($Q -1 -f - <<SQL'), COMISE = heredoc('comise(){ $Q -1 -f - <<SQL')
  const [cg, ab] = String(await val('BEGIN; ' + inlocuieste(FIX) + ' COMMIT;')).split(' ')
  ok(/^[0-9]+$/.test(cg) && /^[0-9]+$/.test(ab), `t4 fixture-ul scriptului (heredoc) pe PostgreSQL: grup ${cg}, abonament ${ab}`)
  await db.exec(`INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES ('${uid(2)}', true)`)
  const ids = await val('BEGIN; ' + inlocuieste(COMISE, { $CG: cg, $AB: ab, $1: '2', $2: "'de_trimis', NULL::uuid, NULL::timestamptz, 0" }) + ' COMMIT;')
  ok(/^[0-9]+ [0-9]+$/.test(String(ids)), 't4 comise: doua sarcini comise -> ' + ids)
  ok(await nr('SELECT count(*)::int AS n FROM net.http_request_queue') === 0, 't4 comise: niciun apel spre edge (abonamentul expirat doar in tranzactia mesajelor)')
  ok(await nr(`SELECT count(*)::int AS n FROM public.chat_push_abonamente WHERE id = ${ab} AND expirat_la IS NULL`) === 1, 't4 comise: abonamentul ramane activ dupa tranzactie')
  ok(await urme(true) > 0, 't4 urmele rularii exista inainte de curatare')
  await asteaptaRefuz(curata('General'), /parametrii rularii/, 't4 curatarea refuza un grup care nu e al rularii')
  ok(await urme(true) > 0, 't4 refuzul nu a sters nimic')
  await curata()
  ok(await urme(true) === 0, 't4 curatarea (migrarea aplicata): zero urme ale rularii, coada goala')
  ok(egalStare(await stare(db), s0), 't4 curatarea nu a atins altceva (starea = cea de dupa aplicare)')
  // dupa revenire (tabelele push absente): fixture-ul fara liniile push, apoi aceeasi curatare
  await revino(db)
  const s1 = await stare(db)
  await db.exec('BEGIN; ' + inlocuieste(FIX.split('\n').filter(l => !l.includes('chat_push')).join('\n')) + ' COMMIT;')
  ok(await urme(false) > 0, 't4 fixture fara push (migrarea revenita)')
  await curata()
  ok(await urme(false) === 0, 't4 curatarea cu migrarea revenita: zero urme, fara eroare')
  ok(egalStare(await stare(db), s1), 't4 curatarea (revenita) nu a atins altceva')
  await db.close()
}

console.log(`VERDICT ${NUME} local: verificari=${n} esec=${esec}` + (SECRET_PROBA ? '' : ''))
process.exit(esec ? 1 : 0)
