// Proba LOCALĂ a migrării 20270308a (Logistică: garda la saltul de km / ore la alimentare, TKT-2026-0413) pe PGlite 0.4.x (PostgreSQL 17.5) —
// NU atinge nicio bază reală. Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), apoi
// scheletul supabase/tests/20270308a_logistica_garda_salt_km_schelet.sql (funcțiile și trigger-ele existente cu textul EXACT din dump).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului; md5 vechi = constanta din migrare; refuzurile (fără marcaj, funcție / trigger schimbate, coloană cu alt tip,
//       a doua aplicare); aplicarea ca runnerul
//   t1  catalogul: funcțiile noi neexpuse clienților, trigger-ele, coloanele, CHECK-ul; drepturile tabelului și politicile neschimbate
//   t2  comportamentul pe toate căile (QR / edge = service_role fără utilizator, birou = authenticated), plasa din sincronizare, rândurile
//       vechi, mutarea pe alt utilaj, paritatea pragurilor și a predicatului cu JS (L19)
//   t3  revenirea: refuz fără migrare / cu marcaje / cu dependent; aplicare → revenire → catalog identic → reaplicare
//   t4  MUTANȚI (fiecare TREBUIE prins de comportament, cu postcondițiile md5 rescrise pe textul mutat)
// Rulare (din rădăcina repo-ului; python3 în PATH pentru validator):
//   npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_garda_salt_km_local.mjs
//   --md5 = doar tipărește md5-urile (aplică migrarea fără postcondiții)
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { GARDA_ACTIV, citireSuspectaFataDeActiv } = await import(pathToFileURL(join(ROOT, 'src/lib/citiriBord.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270308a_logistica_garda_salt_km', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const validator = (fisier) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']
const UID = '00000000-0000-4000-8000-000000000001'
const ALT = '00000000-0000-4000-8000-0000000000ff'

async function bazaNoua(date = '') {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER')
  await db.exec(SCHELET)
  if (date) await db.exec(date)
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
const pg = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await pg(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
// rol = 'authenticated' (biroul, cu utilizator) | 'service_role' (funcțiile edge / QR: fără utilizator în cerere)
async function caRol(db, rol, sql, { uid = rol === 'authenticated' ? UID : null } = {}) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const md5Obiecte = db => pg(db, `SELECT
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure) AS sync,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_alimentari_garda_citire()')) AS garda,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_km_ore_citire_suspecta(integer, integer, integer)')) AS suspecta,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_km_ore_garda_praguri()')) AS praguri`).then(r => r[0])
const stareCatalog = db => pg(db, `SELECT
  (SELECT md5(replace(prosrc, chr(13), '')) || coalesce(proacl::text, '-') || array_to_string(proconfig, ';') || prosecdef || pg_get_userbyid(proowner) || obj_description(oid, 'pg_proc')
     FROM pg_proc WHERE oid = 'public.fn_sync_alimentari_to_active_km_ore()'::regprocedure) AS sync,
  (SELECT string_agg(pg_get_triggerdef(oid) || ':' || tgenabled::text, ' | ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.logistica_alimentari'::regclass AND NOT tgisinternal) AS trg,
  (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.logistica_alimentari'::regclass AND attnum > 0 AND NOT attisdropped) AS col,
  (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ' | ' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.logistica_alimentari'::regclass) AS ck,
  (SELECT relacl::text FROM pg_class WHERE oid = 'public.logistica_alimentari'::regclass) AS acl,
  (SELECT string_agg(polname || ':' || polcmd::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' | ' ORDER BY polname)
     FROM pg_policy WHERE polrelid = 'public.logistica_alimentari'::regclass) AS pol,
  (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('fn_km_ore_garda_praguri', 'fn_km_ore_citire_suspecta', 'fn_alimentari_garda_citire')) AS noi`).then(r => r[0])

// postcondițiile au md5-urile obiectelor noi ca nume simbolice până le calculează harness-ul (--md5)
const FARA_POST = t => t.split('-- ─── 5. Postcondiții')[0]
if (process.argv.includes('--md5')) {
  const db = await bazaNoua()
  const vechi = (await md5Obiecte(db)).sync
  await aplicaMig(db, FARA_POST(MIG).replaceAll('MD5_SYNC_VECHI', vechi))
  console.log({ MD5_SYNC_VECHI: vechi, ...(await md5Obiecte(db)) })
  process.exit(0)
}

// ── date de probă: utilajele (id, km, ore), fiecare un caz; valorile așteptate sunt calculate de mână, nu din funcții ──
const ACTIVE = [
  [1, 226000, null], [2, 226000, null], [3, 226000, null], [4, 226000, null], [5, 226000, null], [6, 226000, null], [7, 226000, null],
  [8, 226000, null], [9, 226000, null], [10, null, 5000], [11, 100000, null], [12, null, null], [13, 226000, 5000], [14, 226000, null],
  [15, null, null], [16, 226000, null], [17, 226000, null], [18, 226000, null], [20, 0, null],
]
const DATE = ACTIVE.map(([id, km, ore]) => `INSERT INTO public.logistica_active (id, marca, model, km_actuali, ore_functionare_actuale) VALUES (${id}, 'TEST', 'A${id}', ${km ?? 'NULL'}, ${ore ?? 'NULL'});`).join('\n')
const RET = 'RETURNING id, citire_bord_stare AS s, citire_bord_motiv AS m, citire_bord_confirmata_de::text AS de, citire_bord_confirmata_la::text AS la, anomalie_confirmata AS an'
const ins = (activ, { km = null, ore = null, stare = null, extra = '' } = {}) =>
  `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare, ore_la_alimentare${stare ? ', citire_bord_stare' : ''}${extra ? ', ' + extra.split('=')[0] : ''})
   VALUES (${activ}, CURRENT_DATE, 50, ${km ?? 'NULL'}, ${ore ?? 'NULL'}${stare ? `, '${stare}'` : ''}${extra ? ', ' + extra.split('=').slice(1).join('=') : ''}) ${RET}`
const upd = (id, set) => `UPDATE public.logistica_alimentari SET ${set} WHERE id = ${id} ${RET}`
const km = async (db, id) => { const v = await val(db, `SELECT km_actuali FROM public.logistica_active WHERE id = ${id}`); return v == null ? null : Number(v) }
const ore = async (db, id) => { const v = await val(db, `SELECT ore_functionare_actuale FROM public.logistica_active WHERE id = ${id}`); return v == null ? null : Number(v) }
const rand = r => (r.err ? { err: r.err, msg: r.msg } : r.rows[0])

// verificările de comportament (folosite și de mutanți: întoarce lista abaterilor). Baza: migrarea aplicată peste DATE + rândul „vechi” #17.
async function verificaComportament(db, { tacut = false } = {}) {
  const abateri = []
  const e = (cond, msg) => { if (!cond) abateri.push(msg); if (!tacut) ok(cond, msg) }
  const Q = (sql, o) => caRol(db, 'service_role', sql, o).then(rand)     // QR / funcții edge: fără utilizator
  const B = (sql, o) => caRol(db, 'authenticated', sql, o).then(rand)    // biroul

  const a = await Q(ins(1, { km: 335298 }))
  e(a.s === 'de_verificat' && /^km 335298 peste 226000 de pe utilaj \(\+109298, prag 3000\)$/.test(a.m || '') && await km(db, 1) === 226000,
    `1 cazul din tichet pe QR: 335.298 față de 226.000 → de_verificat, km_actuali rămâne 226.000 (${a.s} / ${a.m} / ${await km(db, 1)})`)
  const b = await Q(ins(2, { km: 227000 }))
  e(b.s == null && b.m == null && await km(db, 2) === 227000, '2 citire obișnuită pe QR (+1.000) → fără marcaj, km_actuali urcă la 227.000')
  const c = await Q(ins(3, { km: 220000 }))
  e(c.s === 'de_verificat' && /^km 220000 sub 226000 de pe utilaj$/.test(c.m || '') && await km(db, 3) === 226000 && c.an === true,
    '3 sub valoarea de pe utilaj → de_verificat (și trigger-ul vechi de anomalii lucrează în continuare), km_actuali neschimbat')
  const d = await B(ins(4, { km: 240000, stare: 'confirmata' }))
  e(d.s === 'confirmata' && d.de === UID && d.la != null && /^km 240000 peste 226000/.test(d.m || '') && await km(db, 4) === 240000,
    '4 biroul confirmă explicit saltul (+14.000) → confirmata, cine = auth.uid(), km_actuali urcă la 240.000')
  const f5 = await Q(ins(5, { km: 250000, stare: 'confirmata' }))
  e(f5.s === 'de_verificat' && f5.de == null && await km(db, 5) === 226000, '5 confirmarea cerută fără utilizator (QR / service_role) nu contează → de_verificat, km neschimbat (L08)')
  const f6 = await B(ins(6, { km: 227500, stare: 'confirmata' }))
  e(f6.s == null && f6.de == null && await km(db, 6) === 227500, '6 „confirmata” cerut pe o citire obișnuită → fără marcaj (confirmarea nu se păstrează fără motiv)')
  const g = await B(ins(7, { km: 260000, stare: 'confirmata', extra: `citire_bord_confirmata_de, citire_bord_confirmata_la='${ALT}', '2001-01-01'` }))
  e(g.s === 'confirmata' && g.de === UID && String(g.la).slice(0, 4) >= '2026' && await km(db, 7) === 260000,
    `7 cine / când confirmă nu se pot scrie din cerere: pune BD (auth.uid(), now()) (${g.de} / ${g.la})`)

  const h = await B(ins(8, { km: 270000 }))
  e(h.s === 'de_verificat' && await km(db, 8) === 226000, '8 biroul fără confirmare (salvare fără câmp) → de_verificat, km neschimbat')
  const h2 = await B(upd(h.id, `observatii = 'x'`))
  e(h2.s === 'de_verificat' && h2.m === h.m && await km(db, 8) === 226000, '8 editarea altui câmp păstrează marcajul și NU urcă km')
  const h3 = await B(upd(h.id, 'citire_bord_stare = NULL, citire_bord_motiv = NULL'))
  e(h3.s === 'de_verificat' && h3.m === h.m, '8 marcajul nu se poate șterge direct (fără schimbarea citirii)')
  const h4 = await Q(upd(h.id, `citire_bord_stare = 'confirmata'`))
  e(h4.s === 'de_verificat' && await km(db, 8) === 226000, '8 confirmarea fără utilizator (service_role) nu trece')
  const h5 = await B(upd(h.id, `citire_bord_stare = 'confirmata'`))
  e(h5.s === 'confirmata' && h5.de === UID && await km(db, 8) === 270000, '8 biroul confirmă citirea de verificat → confirmata, km_actuali urcă la 270.000')
  const h6 = await B(upd(h.id, `citire_bord_confirmata_de = '${ALT}', citire_bord_confirmata_la = '2001-01-01'`))
  e(h6.de === UID && String(h6.la) === String(h5.la), '8 cine / când a confirmat nu se pot rescrie')
  const h7 = await B(upd(h.id, `observatii = 'y'`))
  e(h7.s === 'confirmata' && String(h7.la) === String(h5.la) && await km(db, 8) === 270000, '8 editarea altui câmp pe rândul confirmat nu schimbă confirmarea')

  const i = await Q(ins(9, { km: 335298 }))
  const i2 = await B(upd(i.id, 'km_la_alimentare = 226500'))
  e(i.s === 'de_verificat' && i2.s == null && i2.m == null && await km(db, 9) === 226500, '9 biroul corectează cifra (226.500) → marcajul dispare, km_actuali urcă la 226.500')

  const j = await Q(ins(10, { ore: 5400 }))
  const j2 = await Q(ins(10, { ore: 5300 }))
  e(j.s === 'de_verificat' && /^ore 5400 peste 5000 de pe utilaj \(\+400, prag 300\)$/.test(j.m || '') && j2.s == null && await ore(db, 10) === 5300,
    '10 ore: +400 h → de_verificat; +300 h (fix pe prag) → obișnuită, orele urcă la 5.300')
  const k = await Q(ins(11, { km: 103000 }))
  const k2 = await Q(ins(11, { km: 106001 }))
  e(k.s == null && await km(db, 11) === 106001 - 3001 && k2.s === 'de_verificat', '11 pragul: +3.000 trece (103.000), +3.001 e de verificat')
  const l = await Q(ins(12, { km: 500000 }))
  e(l.s == null && await km(db, 12) === 500000, '12 utilaj fără km (NULL): prima citire nu se judecă, devine valoarea')
  const l0 = await Q(ins(20, { km: 50000 }))
  e(l0.s == null && await km(db, 20) === 50000, '20 utilaj cu km 0 (contor nou): prima citire nu se judecă')

  // plasa din sincronizare: citirea ajunge nemarcată (trigger-ul gărzii oprit = citire judecată pe o valoare veche) → saltul nu urcă
  await db.exec(`RESET ROLE; BEGIN; ALTER TABLE public.logistica_alimentari DISABLE TRIGGER trg_alimentari_garda_citire;
    INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare, ore_la_alimentare) VALUES (13, CURRENT_DATE, 50, 335298, 5400);
    INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare, ore_la_alimentare) VALUES (13, CURRENT_DATE, 50, 228000, 5200);
    ALTER TABLE public.logistica_alimentari ENABLE TRIGGER trg_alimentari_garda_citire; COMMIT;`)
  e(await km(db, 13) === 228000 && await ore(db, 13) === 5200, `13 plasa: fără marcaj, saltul (335.298 km / 5.400 h) tot nu urcă; citirea obișnuită urcă (${await km(db, 13)} / ${await ore(db, 13)})`)

  // mutarea pe alt utilaj (alocarea „fără QR”): citirea se rejudecă față de utilajul nou
  const m1 = await Q(ins(15, { km: 335298 }))
  const m2 = await B(upd(m1.id, `active_id = 14, citire_bord_stare = 'confirmata'`))
  const m3 = await Q(ins(15, { km: 335400 }))
  const m4 = await B(upd(m3.id, 'active_id = 16'))
  e(m1.s == null && m2.s === 'confirmata' && await km(db, 14) === 335298 && m4.s === 'de_verificat' && await km(db, 16) === 226000,
    '14/16 mutarea pe alt utilaj: confirmată → urcă utilajul nou; neconfirmată → de_verificat, utilajul nou neschimbat')

  // rândul VECHI (dinainte de migrare, fără marcaj) care urcase km_actuali; după corectura coordonatoarei, o editare nu îl mai urcă
  await db.exec(`RESET ROLE; UPDATE public.logistica_active SET km_actuali = 226000 WHERE id = 17;`)
  const vechi = Number(await val(db, `SELECT id FROM public.logistica_alimentari WHERE active_id = 17 AND km_la_alimentare = 335298`))
  const v2 = await B(upd(vechi, `observatii = 'corectat'`))
  e(v2.s == null && await km(db, 17) === 226000, `17 rândul vechi greșit (nemarcat) editat după corectură NU mai urcă km_actuali la 335.298 (${await km(db, 17)})`)

  // un rând de_verificat nu urcă nici după ce utilajul a ajuns aproape de el (rămâne de confirmat la birou)
  const n1 = await Q(ins(18, { km: 270000 }))
  await B(ins(18, { km: 268000, stare: 'confirmata' }))
  await B(upd(n1.id, `observatii = 'z'`))
  e(n1.s === 'de_verificat' && await km(db, 18) === 268000, `18 rândul de verificat nu urcă km la o editare, chiar dacă acum n-ar mai fi suspect (${await km(db, 18)})`)
  return abateri
}

let total = 0
async function sectiune(nume, fn) { if (!ruleaza(nume)) return; console.log(`\n[${nume}]`); total++; await fn() }
const VECHI_17 = `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare) VALUES (17, CURRENT_DATE - 3, 50, 335298);`

await sectiune('t0', async () => {
  const v1 = validator(join(ROOT, F_MIG)), v2 = validator(join(ROOT, F_REV))
  ok(v1.ok, `validatorul runnerului acceptă migrarea ${v1.ok ? '' : v1.out}`)
  ok(v2.ok, `validatorul runnerului acceptă revenirea ${v2.ok ? '' : v2.out}`)
  ok(!/MD5_(SYNC_VECHI|SYNC_NOU|GARDA|SUSPECTA|PRAGURI)/.test(MIG + REV), 'constantele md5 sunt completate în migrare și revenire')
  const db = await bazaNoua(DATE)
  const m = await md5Obiecte(db)
  ok(MIG.includes(`= '${m.sync}')`) && REV.includes(`'${m.sync}')`), `scheletul reproduce md5-ul funcției din producție, cel din migrare / revenire (${m.sync})`)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false }))), 'refuz fără marcajul runnerului')
  const db2 = await bazaNoua()
  await db2.exec(`CREATE OR REPLACE FUNCTION public.fn_sync_alimentari_to_active_km_ore() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ BEGIN RETURN NEW; END; $$;`)
  ok(/fn_sync_alimentari_to_active_km_ore nu e cea revizuita/.test(await eroare(aplicaMig(db2))), 'refuz când funcția de sincronizare e alta')
  const db3 = await bazaNoua()
  await db3.exec(`DROP TRIGGER trg_alimentari_sync_active_km_ore ON public.logistica_alimentari; CREATE TRIGGER trg_alimentari_sync_active_km_ore AFTER INSERT ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION public.fn_sync_alimentari_to_active_km_ore();`)
  ok(/trigger-ul de sincronizare/.test(await eroare(aplicaMig(db3))), 'refuz când trigger-ul de sincronizare e altul')
  const db4 = await bazaNoua()
  await db4.exec(`ALTER TABLE public.logistica_active ALTER COLUMN km_actuali TYPE bigint;`)
  ok(/coloanele citite/.test(await eroare(aplicaMig(db4))), 'refuz când o coloană citită are alt tip')
  const db5 = await bazaNoua()
  await aplicaMig(db5)
  ok(true, 'aplicarea ca runnerul (postgres NOSUPERUSER, READ COMMITTED, marcaj), cu postcondiții')
  ok(/exista deja/.test(await eroare(aplicaMig(db5))), 'a doua aplicare e refuzată')
})

await sectiune('t1', async () => {
  const db = await bazaNoua(DATE)
  const inainte = await stareCatalog(db)
  await aplicaMig(db)
  const dupa = await stareCatalog(db)
  ok(dupa.acl === inainte.acl && dupa.pol === inainte.pol, 'drepturile tabelului și politicile neschimbate')
  ok(dupa.trg === inainte.trg.replace('CREATE TRIGGER trg_alimentari_sync_active_km_ore',
    'CREATE TRIGGER trg_alimentari_garda_citire BEFORE INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION fn_alimentari_garda_citire():O | CREATE TRIGGER trg_alimentari_sync_active_km_ore'),
    'trigger-e: exact unul nou (garda, BEFORE), celelalte neschimbate')
  ok(dupa.col === inainte.col + ',citire_bord_stare:text:false,citire_bord_motiv:text:false,citire_bord_confirmata_de:uuid:false,citire_bord_confirmata_la:timestamp with time zone:false',
    'coloane: exact cele 4 noi, la final, nule permise')
  const ckNoi = dupa.ck.split(' | ').filter(x => !inainte.ck.split(' | ').includes(x))
  ok(ckNoi.length === 1 && ckNoi[0].startsWith('logistica_alimentari_citire_bord_ck:CHECK')
    && dupa.ck.split(' | ').filter(x => x !== ckNoi[0]).join(' | ') === inainte.ck, `CHECK-uri: exact unul nou, celelalte neschimbate (${ckNoi.length})`)
  const expuse = await val(db, `SELECT string_agg(r || ':' || f, ',') FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
    unnest(ARRAY['public.fn_alimentari_garda_citire()', 'public.fn_km_ore_citire_suspecta(integer, integer, integer)', 'public.fn_km_ore_garda_praguri()']) f
    WHERE has_function_privilege(r, f, 'EXECUTE')`)
  ok(expuse == null, `funcțiile noi nu sunt expuse lui anon / authenticated / service_role (${expuse})`)
  const r = await caRol(db, 'authenticated', 'SELECT public.fn_km_ore_garda_praguri()')
  ok(r.err === '42501', `authenticated nu cheamă direct pragurile (${r.err})`)
  ok(await val(db, `SELECT has_function_privilege('authenticated', 'public.fn_sync_alimentari_to_active_km_ore()', 'EXECUTE')`) === false
    && await val(db, `SELECT has_function_privilege('service_role', 'public.fn_sync_alimentari_to_active_km_ore()', 'EXECUTE')`) === true,
    'funcția de sincronizare: drepturile vechi păstrate (CREATE OR REPLACE)')
  // CHECK-ul: forma marcajului ține și fără trigger (o scriere directă a proprietarului cu trigger-ul oprit)
  const ck = await eroare(db.exec(`RESET ROLE; BEGIN; ALTER TABLE public.logistica_alimentari DISABLE TRIGGER trg_alimentari_garda_citire;
    INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, citire_bord_stare, citire_bord_motiv) VALUES (1, CURRENT_DATE, 5, 'confirmata', 'x'); COMMIT;`))
  await db.exec('ROLLBACK').catch(() => {})
  ok(/logistica_alimentari_citire_bord_ck/.test(ck || ''), 'CHECK: „confirmata” fără cine / când e refuzat')
  ok(await val(db, `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_alimentari_garda_citire'`) === 'O', 'trigger-ul gărzii a rămas pornit după proba CHECK-ului (ROLLBACK)')
})

await sectiune('t2', async () => {
  const db = await bazaNoua(DATE)
  // înainte: bug-ul din tichet (orice valoare mai mare urcă utilajul)
  await db.exec(`RESET ROLE; ${VECHI_17}`)
  ok(await km(db, 17) === 335298, 'înainte de migrare: alimentarea cu 335.298 urcă km_actuali la 335.298 (cazul din tichet)')
  await aplicaMig(db)
  await verificaComportament(db)
  // paritatea cu JS (L19): pragurile și predicatul pe același tabel de cazuri
  const prag = await pg(db, 'SELECT tip, salt FROM public.fn_km_ore_garda_praguri() ORDER BY tip')
  ok(JSON.stringify(prag) === JSON.stringify([{ tip: 'km', salt: GARDA_ACTIV.km }, { tip: 'ore', salt: GARDA_ACTIV.ore }]), 'pragurile din BD (fn_km_ore_garda_praguri) = GARDA_ACTIV din src/lib/citiriBord.js')
  const cazuri = []
  for (const n of [null, 0, 1, 2999, 3000, 3001, 99999, 100000, 102999, 103000, 103001, 226000, 229000, 229001, 335298]) {
    for (const a of [null, 0, 1, 100000, 226000]) for (const s of [300, 3000]) cazuri.push([n, a, s])
  }
  const sql = cazuri.map(([n, a, s]) => `SELECT public.fn_km_ore_citire_suspecta(${n ?? 'NULL'}, ${a ?? 'NULL'}, ${s}) AS r`).join(' UNION ALL ')
  const rez = (await pg(db, sql)).map(x => x.r)
  const dif = cazuri.filter((c, i) => rez[i] !== citireSuspectaFataDeActiv(...c))
  ok(dif.length === 0 && rez.length === cazuri.length && rez.some(x => x) && rez.some(x => !x),
    `predicatul din BD = citireSuspectaFataDeActiv din JS pe ${cazuri.length} cazuri (${dif.length} diferențe)`)
  ok((MIG.match(/3000\)/g) || []).length === 1 && (MIG.match(/\('ore'::text, 300\)/g) || []).length === 1, 'pragurile apar o singură dată în migrare (doar în fn_km_ore_garda_praguri)')
})

await sectiune('t3', async () => {
  const db = await bazaNoua(DATE)
  await db.exec(`RESET ROLE; ${VECHI_17}`)
  const inainte = await stareCatalog(db)
  ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(db))), 'revenirea fără migrare e refuzată')
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false }))), 'revenirea refuză fără marcaj')
  await db.exec(`RESET ROLE; CREATE VIEW public.v_strain WITH (security_invoker = on) AS SELECT id, citire_bord_stare FROM public.logistica_alimentari;`)
  ok(/alte obiecte depind/.test(await eroare(revino(db))), 'revenirea refuză când un view depinde de coloanele noi')
  await db.exec(`RESET ROLE; DROP VIEW public.v_strain;`)
  const r = await caRol(db, 'service_role', `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare) VALUES (1, CURRENT_DATE, 5, 335298) RETURNING id`)
  ok(/MARCAJE_EXISTENTE: 1 alimentari/.test(await eroare(revino(db)) || ''), 'revenirea refuză când există marcaje (L14: nu le pierde în tăcere)')
  await db.exec(`RESET ROLE; DELETE FROM public.logistica_alimentari WHERE id = ${r.rows[0].id};`)
  await revino(db)
  const dupa = await stareCatalog(db)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte), 'aplicare → revenire = catalogul identic (funcția, comentariul, ACL, trigger-ele, coloanele, CHECK-urile, politicile)')
  await db.exec(`RESET ROLE; UPDATE public.logistica_active SET km_actuali = 226000 WHERE id = 1; ${`INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare) VALUES (1, CURRENT_DATE, 5, 335298);`}`)
  ok(await km(db, 1) === 335298, 'după revenire: comportamentul vechi (orice valoare mai mare urcă utilajul)')
  await db.exec(`RESET ROLE; DELETE FROM public.logistica_alimentari WHERE active_id = 1;`)
  await aplicaMig(db)
  ok((await stareCatalog(db)).noi === 3, 'reaplicarea după revenire merge')
})

await sectiune('t4', async () => {
  const MUT = [
    ['sincronizarea nu sare peste de_verificat', "  IF NEW.citire_bord_stare IS NOT DISTINCT FROM 'de_verificat' THEN\n    RETURN NEW;\n  END IF;\n  SELECT max(p.salt)", '  SELECT max(p.salt)'],
    ['fără plasa pe km în sincronizare', "      AND (NEW.citire_bord_stare IS NOT DISTINCT FROM 'confirmata'\n           OR NOT public.fn_km_ore_citire_suspecta(NEW.km_la_alimentare, km_actuali, v_salt_km))", ''],
    ['fără plasa pe ore în sincronizare', "      AND (NEW.citire_bord_stare IS NOT DISTINCT FROM 'confirmata'\n           OR NOT public.fn_km_ore_citire_suspecta(NEW.ore_la_alimentare, ore_functionare_actuale, v_salt_ore))", ''],
    ['prag km 30.000', "VALUES ('km'::text, 3000)", "VALUES ('km'::text, 30000)"],
    ['prag ore 3.000', "('ore'::text, 300)", "('ore'::text, 3000)"],
    ['scăderea nu e suspectă', '(p_nou < p_actual OR p_nou - p_actual > p_salt)', '(p_nou - p_actual > p_salt)'],
    ['pragul inclus (>=)', 'p_nou - p_actual > p_salt)', 'p_nou - p_actual >= p_salt)'],
    ['valoarea 0 pe utilaj se judecă', 'p_actual IS NOT NULL AND p_actual > 0 AND', 'p_actual IS NOT NULL AND'],
    ['confirmare fără utilizator', "  ELSIF v_cerere IS NOT DISTINCT FROM 'confirmata' AND v_uid IS NOT NULL THEN", "  ELSIF v_cerere IS NOT DISTINCT FROM 'confirmata' THEN"],
    ['cine a confirmat din cerere', 'NEW.citire_bord_confirmata_de := v_uid;', 'NEW.citire_bord_confirmata_de := coalesce(NEW.citire_bord_confirmata_de, v_uid);'],
    ['UPDATE rejudecă mereu', "  IF TG_OP = 'UPDATE'\n", "  IF false AND TG_OP = 'UPDATE'\n"],
    ['biroul nu poate confirma o citire de verificat', "     AND NOT (OLD.citire_bord_stare IS NOT DISTINCT FROM 'de_verificat' AND v_cerere IS NOT DISTINCT FROM 'confirmata' AND v_uid IS NOT NULL) THEN", '     THEN'],
    ['orele nu se judecă', 'IF public.fn_km_ore_citire_suspecta(NEW.ore_la_alimentare, v_ore, v_salt_ore) THEN', 'IF false THEN'],
    ['mutarea pe alt utilaj nu rejudecă', '     AND NEW.active_id IS NOT DISTINCT FROM OLD.active_id\n', ''],
  ]
  const m0 = await (async () => { const d = await bazaNoua(); await aplicaMig(d, FARA_POST(MIG)); return md5Obiecte(d) })()
  for (const [nume, din, in_] of MUT) {
    const n = MIG.split(din).length - 1
    if (n !== 1) { ok(false, `mutantul „${nume}”: textul de înlocuit apare de ${n} ori (trebuie exact o dată)`); continue }
    const mutat = MIG.replace(din, in_)
    const dbm = await bazaNoua()
    const errPre = await eroare(aplicaMig(dbm, FARA_POST(mutat)))
    if (errPre) { ok(false, `mutantul „${nume}” e SQL invalid (nu se numără ca prins): ${errPre}`); continue }
    const mm = await md5Obiecte(dbm)
    const cuPost = mutat.replace(`'${m0.sync}'`, `'${mm.sync}'`).replace(`'${m0.garda}'`, `'${mm.garda}'`).replace(`'${m0.suspecta}'`, `'${mm.suspecta}'`)
      .replace(`'${m0.praguri}'`, `'${mm.praguri}'`).replace("IS DISTINCT FROM 'km=3000,ore=300'", 'IS NULL')
    const db = await bazaNoua(DATE)
    await db.exec(`RESET ROLE; ${VECHI_17}`)
    const err = await eroare(aplicaMig(db, cuPost))
    if (err) { ok(false, `mutantul „${nume}” nu s-a putut aplica (invalid, nu prins): ${err}`); continue }
    const abateri = await verificaComportament(db, { tacut: true })
    ok(abateri.length > 0, `mutantul „${nume}” prins de comportament (${abateri.length}: ${abateri[0] || ''})`)
  }
  // martorul: migrarea nemutată, pe aceeași cale, are 0 abateri (altfel „prins” n-ar dovedi nimic)
  const db = await bazaNoua(DATE)
  await db.exec(`RESET ROLE; ${VECHI_17}`)
  await aplicaMig(db)
  const martor = await verificaComportament(db, { tacut: true })
  ok(martor.length === 0, `martorul (migrarea nemutată) are 0 abateri (${martor[0] || ''})`)
})

console.log(`\n${esec ? 'ESEC' : 'OK'}: ${nrOk} verificări trecute, ${esec} picate (${total} secțiuni)`)
process.exit(esec ? 1 : 0)
