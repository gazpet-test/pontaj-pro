// Proba LOCALĂ a migrării 20270302a (Logistică: FleetLink faza 1, orele) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge nicio bază reală.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), apoi scheletul
// supabase/tests/20270302a_logistica_fleetlink_schelet.sql (telemetria, trigger-ul de ore, v_active_km_ore și v_logistica_alerte_globale cu
// textul EXACT din dump-ul clonei 177).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  refuzurile migrării (marcaj, view / trigger / funcție schimbate, a doua aplicare); aplicarea; md5 al view-ului nou = constanta din revenire
//   t1  drepturile: RPC-urile (anon / authenticated = 42501, doar service_role), poate_porni (owner / admin da; editor / viewer / fără profil nu),
//       tabelele noi (fără scriere directă), garda telemetriei (rânduri 'fleetlink' din aplicație = 42501; EvoGPS neatins)
//   t2  rularea: o singură rulare în curs, prea des, abandonată, legarea seriei (exactă, canonică, vândut, ambiguă, nelegată), judecata
//       (validă, scade, ritm, plafon, viitor, veche), idempotența (repetată, conflict), telemetria + ore_actuale_evogps + ore_live, rezultat invalid,
//       eroare raportată, scriere eșuată (nimic scris), închidere dublă, alerta „telemetrie veche” doar pe EvoGPS, paritatea seriei JS ↔ SQL
//   t3  revenirea: refuz cu date, revenire → stare identică cu cea dinainte → reaplicare → revenire
//   t4  MUTANȚI ai migrării (fiecare TREBUIE prins de comportament sau de postcondiții)
// Concurența reală (două sesiuni) nu se poate în PGlite (o conexiune): scripts/probe/proba_20270302a_fleetlink.sh (pe clonă).
// Rulare (din rădăcina repo-ului): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_fleetlink_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { serieCanonica } = await import(pathToFileURL(join(ROOT, 'supabase/functions/_shared/fleetlink.mjs')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270302a_logistica_fleetlink', NUME_REV = NUME + '_ROLLBACK'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME_REV}.sql`), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MD5_VECHI = 'f4abd58fbf7db4c9da09eb17300e5a78'
const MD5_NOU = (REV.match(/IS DISTINCT FROM '([0-9a-f]{32})'\n     OR NOT EXISTS/) || [])[1]
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']

const U = { owner: '00000000-0000-4000-8000-000000000001', admin: '00000000-0000-4000-8000-000000000002', adminActive: '00000000-0000-4000-8000-000000000003',
  editor: '00000000-0000-4000-8000-000000000004', viewer: '00000000-0000-4000-8000-000000000005', rolVechi: '00000000-0000-4000-8000-000000000006',
  faraProfil: '00000000-0000-4000-8000-000000000007' }
// activele: 1 / 2 = compresoarele Y35 (seria scrisă cu spații / litere mici în ERP), 3 = uscătorul, 4 = activ VÂNDUT cu seria 'TST900099',
// 5 + 6 = aceeași serie pe două active (ambiguă), 7 = activ fără serie
const DATE = `
INSERT INTO public.profiles (id, name, is_owner, role) VALUES ('${U.owner}', 'OWNER_T', true, NULL), ('${U.admin}', 'ADMIN_LOG_T', false, NULL),
  ('${U.adminActive}', 'ADMIN_ACTIVE_T', false, NULL), ('${U.editor}', 'EDITOR_T', false, NULL), ('${U.viewer}', 'VIEWER_T', false, NULL),
  ('${U.rolVechi}', 'ROL_VECHI_T', false, 'admin_logistica');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.admin}', 'logistica', 'admin'), ('${U.adminActive}', 'logistica.active', 'admin'),
  ('${U.editor}', 'logistica', 'editor'), ('${U.viewer}', 'logistica', 'viewer'), ('${U.rolVechi}', 'magazie', 'admin');
INSERT INTO public.logistica_active (id, cod_intern, marca, model, serie_sasiu, vandut, ore_functionare_actuale) VALUES
  (1, 'UT-C1', 'Atlas Copco', 'Y35', ' tst 900001', false, 1400), (2, 'UT-C2', 'Atlas Copco', 'Y35', 'TST900002', false, NULL),
  (3, 'UT-U1', 'Atlas Copco', 'CDR+ 980', 'tst-cdr-980', NULL, NULL), (4, 'UT-V', 'Atlas Copco', 'Y35', 'TST900099', true, NULL),
  (5, 'UT-D1', 'Atlas Copco', 'Y35', 'TST900055', false, NULL), (6, 'UT-D2', 'Atlas Copco', 'Y35', 'tst900055', false, NULL),
  (7, 'UT-F', 'Atlas Copco', 'Y35', NULL, false, NULL);`

async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER')
  await db.exec(SCHELET)
  await db.exec(DATE)
  return db
}
async function caRunner(db, nume, text, { marcaj = true } = {}) {
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text)
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } throw e }
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const val = async (db, sql, p) => { const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }
// ca postgres (proprietarul): cu parametri = o instrucțiune (query); fără = oricâte (exec), rândurile ultimei
const caPostgres = async (db, sql, p) => {
  await db.exec('RESET ROLE')
  if (p !== undefined) return (await db.query(sql, p)).rows
  const r = await db.exec(sql)
  return r.length ? r[r.length - 1].rows : []
}

// o instrucțiune ca rolul aplicației (L25: SET LOCAL ROLE + claim-ul sub, ca PostgREST); întoarce rândurile sau eroarea
async function caRol(db, rol, uid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const porneste = async (db, apelant, user, rol = 'service_role') => {
  const r = await caRol(db, rol, null, 'SELECT public.fn_fleetlink_rulare_porneste($1, $2::uuid) AS r', [apelant, user])
  return r.err ? r : r.rows[0].r
}
const inchide = async (db, rulare, rez, rol = 'service_role') => {
  const r = await caRol(db, rol, null, 'SELECT public.fn_fleetlink_rulare_inchide($1::bigint, $2::jsonb) AS r', [rulare, JSON.stringify(rez)])
  return r.err ? r : r.rows[0].r
}
// o rulare completă ca funcția edge (cron); readuce pornit_la în trecut ca „prea des” să nu se aplice între cazuri
const rez = (citiri, extra = {}) => ({ eroare: null, pagini: 1, utilaje_citite: citiri.length, fara_ore: 0, invalide: 0, campuri: ['CumulativeOperatingHours'], citiri, ...extra })
async function rulare(db, citiri, extra) {
  const p = await porneste(db, 'cron', null)
  if (!p.ok) throw new Error('porneste: ' + JSON.stringify(p))
  const r = await inchide(db, p.rulare, rez(citiri, extra))
  await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour' WHERE stare <> 'in_curs'")
  return r
}
const ISO = ms => new Date(ms).toISOString()
const ACUM = Date.now(), ORA = 3600000, ZI = 24 * ORA
const ziRO = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const citire = async (db, serie, la) => (await caPostgres(db, 'SELECT stare, motiv, activ_id, ore::text AS ore, ref_ore::text AS ref_ore FROM public.logistica_fleetlink_citiri WHERE serie = $1 AND citit_la = $2::timestamptz', [serie, la]))[0]
const telem = async (db, activ) => (await caPostgres(db, "SELECT data::text AS data, ore_motor_secunde AS s FROM public.logistica_telemetrie_zilnica WHERE asset_id = $1 AND sursa = 'fleetlink' ORDER BY data", [activ]))
const STARE = async db => (await caPostgres(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'view', (SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true))),
  'dep', (SELECT md5(pg_get_viewdef('public.v_proba_dependent_alerte'::regclass, true))),
  'date', (SELECT string_agg(id || '=' || coalesce(ore_actuale_evogps::text, 'NULL'), ',' ORDER BY id) FROM public.logistica_active)) AS s`))[0].s
const md5View = async db => { await db.exec("RESET ROLE; SET search_path = public, pg_temp"); return val(db, "SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) AS m") }

// ══ comportamentul (grupuri, ca mutanții să poată ținti); întoarce lista abaterilor ══════════════════════════════════════════
async function verifica(db, { doar } = {}) {
  const ab = []
  const vrea = g => !doar || doar.includes(g)
  const cere = (c, m) => { if (!c) ab.push(m) }
  if (vrea('drepturi')) {
    for (const rol of ['authenticated', 'anon']) {
      const p = await porneste(db, 'cron', null, rol); cere(p.err === '42501', `${rol} porneste: ${JSON.stringify(p)}`)
      const i = await inchide(db, 1, rez([]), rol); cere(i.err === '42501', `${rol} inchide: ${JSON.stringify(i)}`)
    }
    const drept = async uid => { const r = await caRol(db, 'authenticated', uid, 'SELECT public.fn_fleetlink_poate_porni() AS r'); return r.err ? r.err : r.rows[0].r }
    cere(await drept(U.owner) === true, 'owner poate porni'); cere(await drept(U.admin) === true, 'admin logistica poate porni')
    cere(await drept(U.adminActive) === true, 'admin logistica.active poate porni')
    for (const u of [U.editor, U.viewer, U.rolVechi, U.faraProfil, null]) cere(await drept(u) === false, `fara drept: ${u}`)
    cere((await caRol(db, 'anon', null, 'SELECT public.fn_fleetlink_poate_porni() AS r')).err === '42501', 'anon poate_porni')
    for (const [rol, uid] of [['authenticated', U.owner], ['service_role', null]]) {
      for (const sql of ["INSERT INTO public.logistica_fleetlink_rulari (apelant) VALUES ('cron')", 'UPDATE public.logistica_fleetlink_rulari SET stare = stare',
        'DELETE FROM public.logistica_fleetlink_citiri', 'SELECT public.fn_fleetlink_drept($1::uuid)']) {
        const r = await caRol(db, rol, uid, sql, sql.includes('$1') ? [U.owner] : undefined); cere(r.err === '42501', `${rol}: ${sql} → ${JSON.stringify(r)}`)
      }
    }
    // service_role nu citește tabelele noi; authenticated da
    cere((await caRol(db, 'service_role', null, 'SELECT count(*) FROM public.logistica_fleetlink_rulari')).err === '42501', 'service_role citeste rularile')
    cere(!(await caRol(db, 'authenticated', U.viewer, 'SELECT count(*) FROM public.logistica_fleetlink_citiri')).err, 'authenticated citeste citirile')
    // garda telemetriei: 'fleetlink' din aplicație = 42501 (owner, rol vechi, service_role); EvoGPS din aplicație merge în continuare
    for (const [rol, uid] of [['authenticated', U.owner], ['authenticated', U.rolVechi], ['service_role', null]]) {
      const r = await caRol(db, rol, uid, "INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (7, DATE '2026-01-05', 3600, 'fleetlink')")
      cere(r.err === '42501' && /TELEMETRIE_FLEETLINK/.test(r.msg), `garda insert ${rol}: ${JSON.stringify(r)}`)
    }
    const ev = await caRol(db, 'authenticated', U.owner, "INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (7, DATE '2026-01-06', 7200, 'evogps') RETURNING id")
    cere(!ev.err, `insert evogps owner: ${JSON.stringify(ev)}`)
    if (!ev.err) await caPostgres(db, 'DELETE FROM public.logistica_telemetrie_zilnica WHERE id = $1', [ev.rows[0].id])
  }
  if (vrea('rulare')) {
    await caPostgres(db, 'DELETE FROM public.logistica_telemetrie_zilnica WHERE sursa = \'fleetlink\'; DELETE FROM public.logistica_fleetlink_citiri; DELETE FROM public.logistica_fleetlink_rulari; UPDATE public.logistica_active SET ore_actuale_evogps = NULL')
    // o singură rulare în curs; butonul fără drept = 42501; apelant invalid = PT400
    const p1 = await porneste(db, 'cron', null); cere(p1.ok === true, 'porneste cron')
    const p2 = await porneste(db, 'buton', U.owner); cere(p2.ok === false && p2.motiv === 'ocupat' && p2.rulare === p1.rulare, `ocupat: ${JSON.stringify(p2)}`)
    cere((await porneste(db, 'buton', U.editor)).err === '42501', 'buton fara drept')
    cere((await porneste(db, 'buton', null)).err === 'PT400', 'buton fara utilizator')
    cere((await porneste(db, 'cron', U.owner)).err === 'PT400', 'cron cu utilizator')
    cere((await porneste(db, 'altul', null)).err === 'PT400', 'apelant necunoscut')
    // prima rulare: 3 legate (canonic: ' tst 900001' / 'tst-cdr-980'), vândutul = nelegat, ambiguă, nelegată
    const t0 = ACUM - 3 * ZI
    const r1 = await inchide(db, p1.rulare, rez([
      { serie: 'TST900001', citit_la: ISO(t0), ore: 1500 }, { serie: 'TST900002', citit_la: ISO(t0), ore: 800.25 },
      { serie: 'TST-CDR-980', citit_la: ISO(t0), ore: 400 }, { serie: 'TST900099', citit_la: ISO(t0), ore: 10 },
      { serie: 'TST900055', citit_la: ISO(t0), ore: 20 }, { serie: 'NECUNOSCUT1', citit_la: ISO(t0), ore: 30 }]))
    cere(r1.ok === true && r1.legate === 3 && r1.nelegate === 2 && r1.ambigue === 1 && r1.noi_valide === 3 && r1.suspecte === 0, `r1: ${JSON.stringify(r1)}`)
    cere((await citire(db, 'TST900099', ISO(t0)))?.stare === 'nelegata', 'activul vandut nu se leaga')
    cere((await citire(db, 'TST900055', ISO(t0)))?.stare === 'ambigua', 'serie pe doua active = ambigua')
    cere((await citire(db, 'TST900001', ISO(t0)))?.activ_id === 1, 'serie canonica legata de activul 1')
    const tz1 = await telem(db, 1)
    cere(tz1.length === 1 && tz1[0].data === ziRO(t0) && tz1[0].s === 1500 * 3600, `telemetria activului 1: ${JSON.stringify(tz1)}`)
    cere(Number(await val(db, 'SELECT ore_actuale_evogps AS v FROM public.logistica_active WHERE id = 2')) === 800, 'trigger-ul existent a urcat ore_actuale_evogps')
    cere(Number(await val(db, 'SELECT ore_live AS v FROM public.v_active_km_ore WHERE activ_id = 1')) === 1500, 'ore_live = maximul (FleetLink 1500 > manual 1400)')
    const rr = await caPostgres(db, 'SELECT stare, legate, nelegate, ambigue, noi_valide, campuri FROM public.logistica_fleetlink_rulari WHERE id = $1', [p1.rulare])
    cere(rr[0].stare === 'ok' && rr[0].nelegate === 2 && JSON.stringify(rr[0].campuri) === '["CumulativeOperatingHours"]', `jurnalul r1: ${JSON.stringify(rr)}`)
    // închidere dublă = deja, nimic schimbat
    const dbl = await inchide(db, p1.rulare, rez([{ serie: 'TST900001', citit_la: ISO(t0 + ZI), ore: 1510 }]))
    cere(dbl.ok === false && dbl.deja === true && !(await citire(db, 'TST900001', ISO(t0 + ZI))), `inchidere dubla: ${JSON.stringify(dbl)}`)
    // prea des: butonul la < 2 minute de ultima pornire
    const pd = await porneste(db, 'buton', U.admin); cere(pd.ok === false && pd.motiv === 'prea_des', `prea des: ${JSON.stringify(pd)}`)
    await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour'")
    // a doua rulare: repetată (aceleași ore), conflict (alte ore, același moment), scade, ritm, plafon, viitor, veche, validă
    const t1 = t0 + ZI
    const r2 = await rulare(db, [
      { serie: 'TST900001', citit_la: ISO(t0), ore: 1500 },                // repetată
      { serie: 'TST900002', citit_la: ISO(t0), ore: 801 },                 // conflict
      { serie: 'TST900001', citit_la: ISO(t1), ore: 1490 },                // scade
      { serie: 'TST900002', citit_la: ISO(t1), ore: 800.25 + 49 },         // ritm: 49 h > (1 + 1) × 24 = 48
      { serie: 'TST-CDR-980', citit_la: ISO(t0 - ZI), ore: 390 },          // veche (înaintea referinței)
      { serie: 'NECUNOSCUT1', citit_la: ISO(t1), ore: 40 }])
    cere(r2.ok && r2.repetate === 1 && r2.conflicte === 1 && r2.suspecte === 3 && r2.noi_valide === 0 && r2.nelegate === 1, `r2: ${JSON.stringify(r2)}`)
    cere((await citire(db, 'TST900001', ISO(t1)))?.motiv === 'scade' && (await citire(db, 'TST900001', ISO(t1)))?.ref_ore === '1500.00', 'scade, cu referinta')
    cere((await citire(db, 'TST900002', ISO(t1)))?.motiv === 'ritm', 'ritm')
    cere((await citire(db, 'TST-CDR-980', ISO(t0 - ZI)))?.motiv === 'veche', 'veche')
    cere((await citire(db, 'TST900002', ISO(t0)))?.ore === '800.25', 'conflictul nu suprascrie')
    cere((await telem(db, 1)).length === 1 && (await telem(db, 1))[0].s === 1500 * 3600, 'suspecta nu se scrie in telemetrie')
    cere(Number(await val(db, 'SELECT ore_actuale_evogps AS v FROM public.logistica_active WHERE id = 1')) === 1500, 'orele nu scad')
    // a treia: suspectele NU devin referință — 1530 după 1500 (validă, +30 h în 2 zile), 48 h exact = validă (marginea), plafon, viitor
    const t2 = t0 + 2 * ZI
    const r3 = await rulare(db, [
      { serie: 'TST900001', citit_la: ISO(t2), ore: 1530 }, { serie: 'TST900002', citit_la: ISO(t1 + ORA), ore: 800.25 + 48 },
      { serie: 'TST-CDR-980', citit_la: ISO(t2), ore: 50000.01 }, { serie: 'TST-CDR-980', citit_la: ISO(ACUM + ORA), ore: 401 }])
    cere(r3.ok && r3.noi_valide === 2 && r3.suspecte === 2, `r3: ${JSON.stringify(r3)}`)
    cere((await citire(db, 'TST-CDR-980', ISO(t2)))?.motiv === 'plafon', 'plafon')
    cere((await citire(db, 'TST-CDR-980', ISO(ACUM + ORA)))?.motiv === 'viitor', 'viitor')
    cere((await citire(db, 'TST900001', ISO(t2)))?.stare === 'valida', 'validă după o suspectă (referința = ultima VALIDĂ)')
    cere(Number(await val(db, 'SELECT ore_live AS v FROM public.v_active_km_ore WHERE activ_id = 1')) === 1530, 'ore_live urcă la 1530')
    // aceeași zi, moment mai nou: același rând de telemetrie, actualizat
    const r4 = await rulare(db, [{ serie: 'TST900001', citit_la: ISO(t2 + 1000), ore: 1530.5 }])
    const tz = await telem(db, 1)
    cere(r4.noi_valide === 1 && tz.length === 2 && tz[1].s === Math.round(1530.5 * 3600), `aceeasi zi, rand actualizat: ${JSON.stringify(tz)}`)
    // rezultat invalid: nimic din citiri înregistrat; cazuri de formă
    const nrC = async () => Number(await val(db, 'SELECT count(*)::int AS n FROM public.logistica_fleetlink_citiri'))
    const inainte = await nrC()
    for (const [nume, bad] of [
      ['cheie necunoscuta', { ...rez([]), altceva: 1 }],
      ['ore cu 3 zecimale', rez([{ serie: 'TST900001', citit_la: ISO(t2 + ZI), ore: 1531.123 }])],
      ['ore text', rez([{ serie: 'TST900001', citit_la: ISO(t2 + ZI), ore: '1531' }])],
      ['serie necanonica', rez([{ serie: 'tst900001', citit_la: ISO(t2 + ZI), ore: 1531 }])],
      ['moment cu fus', rez([{ serie: 'TST900001', citit_la: '2026-12-17T07:00:00+02:00', ore: 1531 }])],
      // r2 (Jakarinos r1 P2-3): trec regex-ul, dar conversia aruncă → rularea se ÎNCHIDE cu rezultat_invalid (nu rămâne „în curs”)
      ['30 februarie', rez([{ serie: 'TST900001', citit_la: '2026-02-30T00:00:00Z', ore: 1531 }])],
      ['ora 25', rez([{ serie: 'TST900001', citit_la: '2026-12-17T25:00:00Z', ore: 1531 }])],
      ['ore text nenumeric', rez([{ serie: 'TST900001', citit_la: ISO(t2 + ZI), ore: 'abc' }])],
      ['contor text', rez([], { pagini: 'x' })],
      ['campuri nu e lista', rez([], { campuri: 'x' })],
      ['camp in plus pe citire', rez([{ serie: 'TST900001', citit_la: ISO(t2 + ZI), ore: 1531, x: 1 }])],
      ['contor lipsa', (({ pagini, ...x }) => x)(rez([]))],
      ['contor negativ', rez([], { invalide: -1 })],
      ['campuri invalide', rez([], { campuri: ['a b'] })],
      ['eroare necunoscuta', { eroare: 'altceva' }],
      ['eroare de BD trimisa de edge', { eroare: 'scriere_bd' }],
      ['eroare cu citiri', { eroare: 'token_refuzat', citiri: [{ serie: 'TST900001', citit_la: ISO(t2 + ZI), ore: 1531 }] }],
      ['nu e obiect', [1, 2]],
    ]) {
      const p = await porneste(db, 'cron', null)
      const r = await inchide(db, p.rulare, bad)
      const st = (await caPostgres(db, 'SELECT stare, eroare FROM public.logistica_fleetlink_rulari WHERE id = $1', [p.rulare]))[0]
      cere(r.ok === false && st.stare === 'eroare' && st.eroare === 'rezultat_invalid', `${nume}: ${JSON.stringify(r)} / ${JSON.stringify(st)}`)
      await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour'")
    }
    cere(await nrC() === inainte, 'rezultatele invalide nu au inregistrat citiri')
    // eroarea raportată de funcția edge (token refuzat, 401)
    const pe = await porneste(db, 'cron', null)
    const re = await inchide(db, pe.rulare, { eroare: 'token_refuzat', http_status: 401 })
    const se = (await caPostgres(db, 'SELECT stare, eroare, http_status FROM public.logistica_fleetlink_rulari WHERE id = $1', [pe.rulare]))[0]
    cere(re.ok === false && se.stare === 'eroare' && se.eroare === 'token_refuzat' && se.http_status === 401, `eroare edge: ${JSON.stringify(se)}`)
    await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour'")
    // scriere eșuată: rândul zilei are (pe altă cale, ca postgres) ore MAI MARI → toată rularea anulată, 'scriere_bd', nimic scris
    const t3 = t2 + ZI
    await caPostgres(db, `INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (2, '${ziRO(t3)}', 3599996, 'fleetlink')`)
    const nrInainte = await nrC()
    const rs = await rulare(db, [{ serie: 'TST900001', citit_la: ISO(t3), ore: 1540 }, { serie: 'TST900002', citit_la: ISO(t3), ore: 850 }])
    const ss = (await caPostgres(db, "SELECT stare, eroare, eroare_sqlstate FROM public.logistica_fleetlink_rulari ORDER BY id DESC LIMIT 1"))[0]
    cere(rs.ok === false && ss.eroare === 'scriere_bd' && ss.eroare_sqlstate === 'P0001' && await nrC() === nrInainte && !(await citire(db, 'TST900001', ISO(t3))),
      `scriere esuata = nimic scris: ${JSON.stringify(rs)} / ${JSON.stringify(ss)}`)
    await caPostgres(db, `DELETE FROM public.logistica_telemetrie_zilnica WHERE asset_id = 2 AND data = '${ziRO(t3)}'`)
    // rularea rămasă „în curs” peste 15 minute = abandonată la următoarea pornire; închiderea ei = deja
    const pa = await porneste(db, 'cron', null)
    await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = now() - interval '16 minutes' WHERE id = $1", [pa.rulare])
    const pb = await porneste(db, 'cron', null)
    const sa = await val(db, 'SELECT stare AS s FROM public.logistica_fleetlink_rulari WHERE id = $1', [pa.rulare])
    cere(pb.ok === true && sa === 'abandonata', `abandonata: ${sa} / ${JSON.stringify(pb)}`)
    cere((await inchide(db, pa.rulare, rez([]))).deja === true, 'inchiderea unei abandonate = deja')
    cere((await inchide(db, pb.rulare, rez([]))).ok === true, 'rularea noua se inchide')
    cere((await inchide(db, 999999, rez([]))).err === 'PT404', 'rulare inexistenta = PT404')
    await caPostgres(db, "UPDATE public.logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour' WHERE stare <> 'in_curs'")
  }
  if (vrea('alerta')) {
    // „telemetrie veche” = doar EvoGPS: EvoGPS acum 10 zile + FleetLink azi → alerta rămâne
    await caPostgres(db, `DELETE FROM public.logistica_telemetrie_zilnica WHERE sursa = 'evogps'; INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, km_sfarsit_zi, sursa) VALUES (7, CURRENT_DATE - 10, 1000, 'evogps')`)
    await rulare(db, [{ serie: 'TST900001', citit_la: ISO(ACUM - 60000), ore: 1560 }])
    const al = await caRol(db, 'authenticated', U.viewer, "SELECT nivel, km_ramase::int AS z FROM public.v_logistica_alerte_globale WHERE tip = 'telemetrie_veche'")
    cere(!al.err && al.rows.length === 1 && al.rows[0].z === 10 && al.rows[0].nivel === 'urgent', `alerta EvoGPS ramane: ${JSON.stringify(al)}`)
    await caPostgres(db, "DELETE FROM public.logistica_telemetrie_zilnica WHERE sursa = 'evogps'")
    const al2 = await caRol(db, 'authenticated', U.viewer, "SELECT count(*)::int AS n FROM public.v_logistica_alerte_globale WHERE tip = 'telemetrie_veche'")
    cere(!al2.err && al2.rows[0].n === 0, 'fara EvoGPS deloc: nicio alerta (ca inainte)')
  }
  if (vrea('paritate')) {
    // forma canonică a seriei: JS (funcția edge) ↔ SQL (BD), pe același tabel de cazuri (L19)
    const cazuri = [' tst 900001', 'app\t570\r\n190', 'TST-CDR-980', 'cai-812.5/x_1', '', '   ', '-ABC', 'ABĂ1', 'straße', 'A'.repeat(64), 'A'.repeat(65),
      'A B?', 'TST' + String.fromCharCode(160) + '1', 'x' + String.fromCharCode(11) + 'y', 'ı1', 'ﬁ1', '9', '._', 'Z.9']
    for (const s of cazuri) {
      const sql = await caPostgres(db, 'SELECT public.fn_fleetlink_serie_canonica($1) AS v', [s])
      cere(sql[0].v === serieCanonica(s), `paritate „${JSON.stringify(s)}”: SQL ${sql[0].v} / JS ${serieCanonica(s)}`)
    }
  }
  await db.exec('RESET ROLE')
  return ab
}

const raport = (ab, eticheta) => { ok(ab.length === 0, `${eticheta}${ab.length ? ' — ' + ab.slice(0, 6).join(' | ') : ''}`) }

if (ruleaza('t0')) {
  console.log('t0 — refuzurile și aplicarea')
  let db = await bazaNoua()
  ok(await md5View(db) === MD5_VECHI, `md5 al view-ului vechi pe PG17 = ${MD5_VECHI}`)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  await db.exec("CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS SELECT 'x'::text AS tip, NULL::integer AS asset_id, NULL::text AS nr_inmatriculare, NULL::text AS marca, NULL::text AS model, NULL::numeric AS km_ramase, NULL::text AS nivel, NULL::text AS mesaj")
  ok(/definitia v_logistica_alerte_globale nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'view schimbat = refuz')
  db = await bazaNoua()
  await db.exec("CREATE FUNCTION public.t_x() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$; CREATE TRIGGER t_x BEFORE INSERT ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION public.t_x()")
  ok(/trigger-ele de pe logistica_telemetrie_zilnica nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'trigger în plus = refuz')
  db = await bazaNoua()
  await db.exec("ALTER TABLE public.logistica_telemetrie_zilnica DISABLE TRIGGER trg_update_km_actuali_din_telemetrie")
  ok(/trigger-ele de pe logistica_telemetrie_zilnica nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'trigger dezactivat = refuz')
  db = await bazaNoua()
  await db.exec("CREATE OR REPLACE FUNCTION public.fn_update_km_actuali_din_telemetrie() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ BEGIN RETURN NEW; END; $$")
  ok(/fn_update_km_actuali_din_telemetrie nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'funcția de ore schimbată = refuz')
  db = await bazaNoua()
  await db.exec("ALTER TABLE public.logistica_telemetrie_zilnica DROP CONSTRAINT uq_telemetrie_asset_data_sursa")
  ok(/constrangerile logistica_telemetrie_zilnica nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'UNIQUE lipsă = refuz')
  db = await bazaNoua()
  const st0 = await STARE(db)
  ok(await eroare(aplicaMig(db)) === null, 'aplicarea')
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare = refuz')
  ok(MD5_NOU && await md5View(db) === MD5_NOU, `md5 al view-ului nou = constanta din revenire (${MD5_NOU})`)
  ok(JSON.stringify(st0) !== JSON.stringify(await STARE(db)), 'starea s-a schimbat după aplicare')
}

let dbA
if (ruleaza('t1') || ruleaza('t2')) { dbA = await bazaNoua(); await aplicaMig(dbA) }
if (ruleaza('t1')) { console.log('t1 — drepturile'); raport(await verifica(dbA, { doar: ['drepturi'] }), 'drepturi + garda telemetriei') }
if (ruleaza('t2')) {
  console.log('t2 — rularea')
  raport(await verifica(dbA, { doar: ['rulare'] }), 'rularea: legare, judecată, idempotență, telemetrie, erori')
  raport(await verifica(dbA, { doar: ['alerta'] }), 'alerta telemetrie veche = doar EvoGPS')
  raport(await verifica(dbA, { doar: ['paritate'] }), 'paritatea seriei JS ↔ SQL')
}

if (ruleaza('t3')) {
  console.log('t3 — revenirea')
  const db = await bazaNoua()
  const st0 = await STARE(db)
  await aplicaMig(db)
  await verifica(db, { doar: ['rulare'] })
  ok(/revenirea cere decizie separata/.test(await eroare(revino(db)) || ''), 'revenirea cu rulări / telemetrie fleetlink = refuz')
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  await caPostgres(db, "DELETE FROM public.logistica_telemetrie_zilnica WHERE sursa = 'fleetlink'; DELETE FROM public.logistica_fleetlink_citiri; DELETE FROM public.logistica_fleetlink_rulari; UPDATE public.logistica_active SET ore_actuale_evogps = NULL")
  ok(await eroare(revino(db)) === null, 'revenirea (fără date)')
  const st1 = await STARE(db)
  const dif = Object.keys(st0).filter(k => st0[k] !== st1[k])
  ok(dif.length === 0, 'starea după revenire = starea dinainte (coloane, constrângeri, indexuri, trigger-e, politici, ACL, funcții, view-uri)' + (dif.length ? ' — diferă: ' + dif.join(', ') : ''))
  ok(await eroare(aplicaMig(db)) === null, 'reaplicarea')
  ok(await eroare(revino(db)) === null && JSON.stringify(await STARE(db)) === JSON.stringify(st0), 'a doua revenire = aceeași stare')
}

if (ruleaza('t4')) {
  console.log('t4 — mutanți (fiecare trebuie PRINS)')
  const mutanti = [
    ['fără garda telemetriei', s => s.replace("CREATE TRIGGER trg_telemetrie_fleetlink_garda BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica\n  FOR EACH ROW EXECUTE FUNCTION public.fn_telemetrie_fleetlink_garda();", '')],
    ['garda DEFINER', s => s.replace("CREATE FUNCTION public.fn_telemetrie_fleetlink_garda() RETURNS trigger\nLANGUAGE plpgsql SET", "CREATE FUNCTION public.fn_telemetrie_fleetlink_garda() RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET")],
    ['inchide pentru authenticated', s => s.replace("GRANT EXECUTE ON FUNCTION public.fn_fleetlink_poate_porni() TO authenticated;", "GRANT EXECUTE ON FUNCTION public.fn_fleetlink_poate_porni() TO authenticated;\nGRANT EXECUTE ON FUNCTION public.fn_fleetlink_rulare_inchide(bigint, jsonb) TO authenticated;")],
    ['fără regula „scade”', s => s.replace("WHEN v_ref_la IS NOT NULL AND c.ore < v_ref_ore THEN 'scade'", "WHEN false THEN 'scade'")],
    ['ritm fără +1 zi', s => s.replace("(v_ref_la AT TIME ZONE 'Europe/Bucharest')::date) + 1) * 24", "(v_ref_la AT TIME ZONE 'Europe/Bucharest')::date) + 0) * 24")],
    ['referința = orice citire (și suspecte)', s => s.replace("WHERE f.activ_id = c.activ_id AND f.stare = 'valida' ORDER BY", "WHERE f.activ_id = c.activ_id ORDER BY")],
    ['vândutul se leagă', s => s.replace("WHERE la.id = ANY (v_blocate) AND la.vandut IS NOT TRUE),", "WHERE la.id = ANY (v_blocate)),")],
    ['dreptul include editor', s => s.replace("AND u.access_level = 'admin'))", "AND u.access_level IN ('admin', 'editor')))")],
    ['fără prea_des', s => s.replace("IF p_apelant = 'buton' AND EXISTS (SELECT 1 FROM public.logistica_fleetlink_rulari r WHERE r.pornit_la > now() - interval '2 minutes') THEN", "IF false THEN")],
    ['alerta nefiltrată', s => s.replace("'          WHERE logistica_telemetrie_zilnica.sursa = ''evogps''::text' || chr(10)\n", "''\n")],
    ['validarea fără subtranzacție (r1 P2-3)', s => {
      const a = s.replace("  BEGIN\n  IF p_rezultat IS NULL OR jsonb_typeof(p_rezultat) <> 'object'", "  IF p_rezultat IS NULL OR jsonb_typeof(p_rezultat) <> 'object'")
      const b = a.replace("  EXCEPTION WHEN OTHERS THEN\n    v_err := 'rezultat_invalid'; v_eroare_edge := NULL;\n    v_http := NULL; v_pagini := NULL; v_citite := NULL; v_fara_ore := NULL; v_invalide := NULL; v_campuri := NULL;\n  END;\n", '')
      return a === s || b === a ? s : b
    }],
    ['zecimale în plus acceptate', s => s.replace("OR (e ->> 'ore')::numeric <> round((e ->> 'ore')::numeric, 2)) THEN", ") THEN")],
    ['conflictul suprascrie', s => s.replace("IF v_ex_ore = c.ore THEN n_rep := n_rep + 1; ELSE n_conf := n_conf + 1; END IF;\n          CONTINUE;", "IF v_ex_ore = c.ore THEN n_rep := n_rep + 1; CONTINUE; END IF;\n          DELETE FROM public.logistica_fleetlink_citiri f WHERE f.serie = c.serie AND f.citit_la = c.citit_la;")],
  ]
  for (const [nume, f] of mutanti) {
    const text = f(MIG)
    if (text === MIG) { ok(false, `mutantul „${nume}” nu s-a aplicat (textul nu s-a găsit)`); continue }
    const db = await bazaNoua()
    const e = await eroare(aplicaMig(db, text))
    // prins de postcondiții = DOAR o eroare proprie a migrării (mesajele ei încep cu „20270302a”); sintaxă / altceva = mutant invalid
    if (e) { ok(/^20270302a/.test(e), `„${nume}” — ${/^20270302a/.test(e) ? 'prins de postcondiții' : 'MUTANT INVALID'} (${e.slice(0, 90)})`); continue }
    const ab = await verifica(db)
    ok(ab.length > 0, `„${nume}” — prins de comportament${ab.length ? ' (' + ab[0].slice(0, 90) + ')' : ''}`)
  }
}

console.log(`\n${esec === 0 ? 'VERDE' : 'ROȘU'}: ${nrOk} ok, ${esec} eșecuri`)
process.exit(esec === 0 ? 0 : 1)
