// Proba LOCALĂ a migrării 20270306a (Logistică: km / ore curente din BORD + parcursul EvoGPS) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge
// nicio bază reală. Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), apoi scheletul
// supabase/tests/20270306a_logistica_km_ore_bord_schelet.sql (view-ul și funcțiile cu textul EXACT din dump).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului; md5 vechi = constantele din migrare; refuzurile (fără marcaj, view / funcție schimbate, a doua aplicare); aplicarea
//   t1  drepturile view-urilor noi (anon nu, authenticated doar SELECT), ACL / proprietar / coloane / dependent păstrate pe v_active_km_ore
//   t2  calculul: ancora de bord, greșelile de tastare respinse, ajustarea manuală, rândurile EvoGPS sigure / nesigure, FleetLink, fallback,
//       ziua în Europe/Bucharest, citirile din viitor, trigger-ul de telemetrie (km_actuali nu mai urcă, orele da), paritatea pragurilor cu JS
//   t3  revenirea: refuz cu dependent străin / fără migrare; aplicare → revenire → stare identică → reaplicare
//   t4  MUTANȚI ai view-urilor (fiecare TREBUIE prins de comportament, cu postcondițiile md5 rescrise pe textul mutat)
// Rulare (din rădăcina repo-ului; python3 în PATH pentru validator):
//   npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_km_ore_bord_local.mjs
//   --md5 = doar tipărește md5-urile obiectelor noi (aplică migrarea fără postcondiții)
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { PRAG_CITIRI } = await import(pathToFileURL(join(ROOT, 'src/lib/citiriBord.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270306a_logistica_km_ore_bord', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MD5_KM_ORE_VECHI = '2ed497be75fd2d1f74200f0d693bfbdc', MD5_FN_VECHI = '4dd19f90f3117ab5898dd0f9acaa74b5'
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
async function caRol(db, rol, sql) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [UID])
  try { const r = await db.query(sql); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const md5Obiecte = db => pg(db, `SELECT md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) AS km_ore,
  (SELECT md5(pg_get_viewdef(to_regclass('public.v_km_ore_citiri_bord'), true))) AS citiri, (SELECT md5(pg_get_viewdef(to_regclass('public.v_active_km_ore_bord'), true))) AS bord,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure) AS fn,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_km_ore_praguri()')) AS praguri,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_km_ore_ajustare_aplica()')) AS ajustare`).then(r => r[0])
const stareCatalog = db => pg(db, `SELECT
  (SELECT md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true))) AS def, (SELECT relacl::text FROM pg_class WHERE oid = 'public.v_active_km_ore'::regclass) AS acl,
  (SELECT reloptions::text FROM pg_class WHERE oid = 'public.v_active_km_ore'::regclass) AS opt, (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.v_active_km_ore'::regclass) AS own,
  (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.v_active_km_ore'::regclass AND attnum > 0) AS col,
  (SELECT md5(replace(prosrc, chr(13), '')) || proacl::text || array_to_string(proconfig, ';') || prosecdef || obj_description(oid, 'pg_proc') FROM pg_proc WHERE oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure) AS fn,
  (SELECT string_agg(tgname || pg_get_triggerdef(oid), '|' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT tgisinternal) AS trg,
  (SELECT md5(pg_get_viewdef('public.v_test_dependent_km_ore'::regclass, true))) AS dep,
  to_regclass('public.v_km_ore_citiri_bord') IS NULL AND to_regclass('public.v_active_km_ore_bord') IS NULL AND to_regprocedure('public.fn_km_ore_praguri()') IS NULL AND to_regprocedure('public.fn_km_ore_ajustare_aplica()') IS NULL
    AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT tgisinternal) AS fara_noi`).then(r => r[0])

// postcondițiile migrării / revenirii au md5-urile obiectelor noi ca nume simbolice până le calculează harness-ul (--md5)
const FARA_POST = t => t.split('-- ─── 5. Postcondiții')[0]
if (process.argv.includes('--md5')) {
  const db = await bazaNoua()
  await aplicaMig(db, FARA_POST(MIG))
  console.log(await md5Obiecte(db))
  process.exit(0)
}

// ── date de probă (zilele relative la azi în Europe/Bucharest: Z(n) = acum n zile) ──
const Z = n => `((now() AT TIME ZONE 'Europe/Bucharest')::date - ${n})`
const tel = (asset, zi, { km = null, total = null, ore = null, nume, match = 'exact', sursa = 'evogps' } = {}) =>
  `INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, km_sfarsit_zi, total_km_zi, ore_motor_secunde, sursa, raw_data) VALUES (${asset}, ${Z(zi)}, ${km ?? 'NULL'}, ${total ?? 'NULL'}, ${ore ?? 'NULL'}, '${sursa}', ${nume === undefined ? 'NULL' : `jsonb_build_object('evogps_name', '${nume}', 'match_type', ${match === null ? 'NULL' : `'${match}'`})`});`
const alim = (asset, zi, { km = null, ore = null } = {}) => `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare, ore_la_alimentare) VALUES (${asset}, ${Z(zi)}, 50, ${km ?? 'NULL'}, ${ore ?? 'NULL'});`
const fisa = (asset, zi, { km = null, ore = null } = {}) => `INSERT INTO public.logistica_service_fise (activ_id, data_fisei, km_intrare, ore_intrare) VALUES (${asset}, ${Z(zi)}, ${km ?? 'NULL'}, ${ore ?? 'NULL'});`
const ajust = (asset, ts, { km = null, ore = null } = {}) => `INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou, ore_nou, created_at) VALUES (${asset}, ${km ?? 'NULL'}, ${ore ?? 'NULL'}, ${ts});`
const activ = (id, et) => `INSERT INTO public.logistica_active (id, marca, model) VALUES (${id}, 'TEST', '${et}');`

// Activele de probă (fiecare un caz; valorile așteptate sunt calculate de mână, nu din view):
//  1 offset EvoGPS +1.900 față de bord: bord 225.815 acum 3 zile; EvoGPS după: 120 + 80 km (sigur) → 226.015
//  2 ultima citire = greșeală de tastare (12.345 după 372.000 / 372.400) → respinsă; ancora 372.400 (acum 5 zile) + 300 km → 372.700
//  3 cifră lipsă (47.000 după 470.000 / 471.000) → respinsă; ancora 471.000 + 0 → 471.000
//  4 două citiri contradictorii (277, apoi 277.364): ambele respinse → fallback maximul surselor (GREATEST = 277.364 din alimentări și 290.000 EvoGPS)
//  5 trei citiri: 277 (greșit), 277.364, 277.900 → 277 respinsă; ancora 277.900
//  6 ajustare manuală în jos (200.000, acum 2 zile) după alimentări de 260.000 → ancora = ajustarea; + 50 km EvoGPS după → 200.050
//  7 ajustare în aceeași zi cu o alimentare mai mare → ajustarea câștigă (ancora 150.000, nu 151.000)
//  8 utilaj: ore bord 7.590 acum 4 zile; EvoGPS după cu potrivire fuzzy (nesigur) → parcurs 0, 2 rânduri nesigure → 7.590
//  9 ca 8, dar numele trackerului are alias explicit pe utilaj → parcurs 6 + 4 h → 7.600
// 10 + 11: același nume de tracker pe două active (potrivire exact pe ambele) → nesigur pe amândouă: 10 rămâne 100.000
// 12 zi imposibilă (1.500 km într-o zi) nu se adună: 50.000 + 100 → 50.100, 1 rând nesigur
// 13 citire cu data în viitor (+5 zile, 999.999) ignorată; ancora 80.000
// 14 FleetLink: ore cumulate 3.083 h acum 2 zile (ancoră), EvoGPS după 5 h (sigur) → 3.088; alimentarea veche de 2.900 h nu contează
// 15 fără nicio citire de bord: fallback = maximul surselor (km_actuali 1.000, EvoGPS 5.000) → 5.000
// 16 rândul EvoGPS din ziua ancorei NU se adună (doar zilele de după): bord 10.000 azi-3, EvoGPS azi-3 = 400 km, azi-2 = 100 → 10.100
// 17 două alimentări în aceeași zi (1.000 și 1.200) → ancora 1.200
// 18 fișă de service (ore) cu data în viitor → ignorată; ancora = fișa trecută de 500 h
// 19 ajustare făcută la 23:30 UTC = ziua următoare la București: EvoGPS din ziua UTC a ajustării nu se adună
// 20 telemetrie inserată după migrare: km_actuali NU urcă la EvoGPS; ore_actuale_evogps urcă
// 21 rânduri EvoGPS fără nume de tracker → nesigure
// 22 scădere de 5.500 km (peste pragul de 2.000, sub 20.000) → respinsă; ancora 100.500
// 23 aceeași greșeală scrisă de două ori (12345, 12345 după 370.900) → amândouă respinse; ancora 370.900
// 24 greșeală în sus în fereastra permisă (58.000 după 50.400 în 10 zile) urmată de două citiri bune (51.000, 51.400): șirul bun e mai lung → respinsă
// 28 umplutură scrisă de 6 ori (1234) după un șir real scurt (300.000, 301.000, 302.000) → umplutura respinsă; ancora 302.000
// 29 ajustare greșită „245.097” (punct de mii = 245 km) urmată de un șir real → ajustarea respinsă; ancora 248.200
// 30 utilaj oprit: 1222 h de 4 ori, apoi o greșeală (9.000) → șirul egal câștigă; ancora 1.222
// 31 două ajustări în aceeași zi: 260.000 la 09:00, corectată la 200.000 la 10:00 → contează ultima (ora), nu valoarea mai mare
// 32 contor de ore înlocuit: ajustare la 0 h după 7.590 h → ancora 0
// 27 ajustare (200.000) urmată de două greșeli care se potrivesc între ele (20.000, 20.100) → șirul trece prin ajustare; ancora 200.000
// 26 cel mai lung șir: 100.000, 110.000, 120.000; 105.000 (se potrivește doar cu prima) → respinsă; ancora 120.000
// 25 ca 24, dar cu O SINGURĂ citire de după (51.000): două șiruri la egalitate → câștigă valoarea mai mare (58.000), 51.000 apare respinsă
const DATE = [
  ...Array.from({ length: 32 }, (_, i) => i + 1).map(i => activ(i, `A${i}`)),
  alim(1, 20, { km: 222000 }), alim(1, 10, { km: 224000 }), alim(1, 3, { km: 225815 }),
  tel(1, 3, { km: 227700, total: 300, nume: 'TRK 1' }), tel(1, 2, { km: 227820, total: 120, nume: 'TRK 1' }), tel(1, 1, { km: 227900, total: 80, nume: 'TRK 1' }),
  alim(2, 9, { km: 372000 }), alim(2, 5, { km: 372400 }), alim(2, 1, { km: 12345 }), tel(2, 3, { total: 300, km: 1, nume: 'TRK 2' }),
  alim(3, 9, { km: 470000 }), alim(3, 5, { km: 471000 }), alim(3, 2, { km: 47000 }),
  alim(4, 9, { km: 277 }), alim(4, 5, { km: 277364 }), tel(4, 2, { km: 290000, total: 10, nume: 'TRK 4' }),
  alim(5, 9, { km: 277 }), alim(5, 5, { km: 277364 }), alim(5, 3, { km: 277900 }),
  alim(6, 9, { km: 259000 }), alim(6, 5, { km: 260000 }), ajust(6, `(${Z(2)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '10 hours'`, { km: 200000 }), tel(6, 1, { km: 9, total: 50, nume: 'TRK 6' }),
  alim(7, 9, { km: 149000 }), alim(7, 2, { km: 151000 }), ajust(7, `(${Z(2)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '8 hours'`, { km: 150000 }),
  alim(8, 20, { ore: 7500 }), alim(8, 4, { ore: 7590 }), tel(8, 3, { ore: 6 * 3600, nume: 'EXCAVATOR X /', match: 'fuzzy' }), tel(8, 2, { ore: 4 * 3600, nume: 'EXCAVATOR X /', match: 'fuzzy' }),
  alim(9, 20, { ore: 7500 }), alim(9, 4, { ore: 7590 }), tel(9, 3, { ore: 6 * 3600, nume: 'EXCAVATOR Y /', match: 'fuzzy' }), tel(9, 2, { ore: 4 * 3600, nume: 'EXCAVATOR Y /', match: 'fuzzy' }),
  `INSERT INTO public.evogps_alias (evogps_name, asset_id) VALUES ('excavator y /', 9);`,
  alim(10, 4, { km: 100000 }), tel(10, 2, { total: 70, nume: 'DUBLU' }), alim(11, 4, { km: 5000 }), tel(11, 2, { total: 30, nume: 'DUBLU' }),
  alim(12, 4, { km: 50000 }), tel(12, 3, { total: 1500, nume: 'TRK 12' }), tel(12, 2, { total: 100, nume: 'TRK 12' }),
  alim(13, 6, { km: 80000 }), `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare) VALUES (13, ${Z(-5)}, 50, 999999);`,
  alim(14, 30, { ore: 2900 }), `INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (14, ${Z(2)}, 3083 * 3600, 'fleetlink');`, tel(14, 1, { ore: 5 * 3600, nume: 'TRK 14' }),
  `UPDATE public.logistica_active SET km_actuali = 1000 WHERE id = 15;`, tel(15, 1, { km: 5000, total: 10, nume: 'TRK 15' }),
  alim(16, 3, { km: 10000 }), tel(16, 3, { km: 1, total: 400, nume: 'TRK 16' }), tel(16, 2, { km: 2, total: 100, nume: 'TRK 16' }),
  alim(17, 2, { km: 1000 }), alim(17, 2, { km: 1200 }),
  fisa(18, 10, { ore: 500 }), `INSERT INTO public.logistica_service_fise (activ_id, data_fisei, ore_intrare) VALUES (18, ${Z(-3)}, 999);`,
  alim(19, 9, { km: 30000 }), ajust(19, `(${Z(3)}::timestamp + interval '23 hours 30 minutes') AT TIME ZONE 'UTC'`, { km: 30500 }),
  tel(19, 3, { total: 40, nume: 'TRK 19' }), tel(19, 2, { total: 60, nume: 'TRK 19' }), tel(19, 1, { total: 25, nume: 'TRK 19' }),
  alim(20, 5, { km: 64000 }),
  alim(21, 4, { km: 9000 }), tel(21, 2, { total: 33 }),
  alim(22, 9, { km: 100000 }), alim(22, 5, { km: 100500 }), alim(22, 2, { km: 95000 }),
  alim(23, 20, { km: 370000 }), alim(23, 12, { km: 370900 }), alim(23, 6, { km: 12345 }), alim(23, 2, { km: 12345 }),
  alim(24, 30, { km: 50000 }), alim(24, 20, { km: 50400 }), alim(24, 10, { km: 58000 }), alim(24, 5, { km: 51000 }), alim(24, 3, { km: 51400 }),
  alim(27, 9, { km: 259000 }), ajust(27, `(${Z(6)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '9 hours'`, { km: 200000 }), alim(27, 4, { km: 20000 }), alim(27, 2, { km: 20100 }),
  alim(28, 30, { km: 300000 }), alim(28, 25, { km: 301000 }), alim(28, 20, { km: 302000 }), ...[18, 16, 14, 12, 10, 8].map(z => alim(28, z, { km: 1234 })),
  alim(29, 20, { km: 240000 }), ajust(29, `(${Z(15)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '9 hours'`, { km: 245.097 }),
  alim(29, 12, { km: 246000 }), alim(29, 9, { km: 24797 }), alim(29, 6, { km: 247500 }), alim(29, 3, { km: 248200 }),
  ...[20, 16, 12, 8].map(z => alim(30, z, { ore: 1222 })), alim(30, 4, { ore: 9000 }),
  alim(31, 9, { km: 259000 }), ajust(31, `(${Z(1)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '9 hours'`, { km: 260000 }),
  ajust(31, `(${Z(1)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '10 hours'`, { km: 200000 }),
  alim(32, 9, { ore: 7500 }), alim(32, 5, { ore: 7590 }), ajust(32, `(${Z(2)}::timestamp AT TIME ZONE 'Europe/Bucharest') + interval '9 hours'`, { ore: 0 }),
  alim(26, 30, { km: 100000 }), alim(26, 20, { km: 110000 }), alim(26, 10, { km: 120000 }), alim(26, 1, { km: 105000 }),
  alim(25, 30, { km: 50000 }), alim(25, 20, { km: 50400 }), alim(25, 10, { km: 58000 }), alim(25, 5, { km: 51000 }),
].join('\n')

const bord = async (db, id, tip) => (await pg(db, `SELECT *, bord_data::text AS bord_zi FROM public.v_active_km_ore_bord WHERE activ_id = $1 AND tip = $2`, [id, tip]))[0]
const live = async (db, id) => (await pg(db, `SELECT km_live::numeric AS km, ore_live AS ore FROM public.v_active_km_ore WHERE activ_id = $1`, [id]))[0]
const nr = v => v == null ? null : Number(v)

// verificările de comportament (folosite și de mutanți: întoarce lista abaterilor)
async function verificaCalcul(db, { tacut = false } = {}) {
  const abateri = []
  const e = (cond, msg) => { if (!cond) abateri.push(msg); if (!tacut) ok(cond, msg) }
  const k = async id => nr((await live(db, id)).km), o = async id => nr((await live(db, id)).ore)
  e(await k(1) === 226015, '1 offset EvoGPS: km_live = bordul de acum 3 zile + parcursul EvoGPS de după (226.015), nu kilometrajul EvoGPS (227.900)')
  const b1 = await bord(db, 1, 'km')
  e(nr(b1.bord_val) === 225815 && b1.bord_sursa === 'alimentare' && nr(b1.parcurs_evogps) === 200 && nr(b1.zile_evogps) === 2, '1 ancora = alimentarea, parcurs 200 km din 2 zile')
  e(await k(2) === 372700 && nr((await bord(db, 2, 'km')).citiri_respinse) === 1, '2 greșeala de tastare 12.345 respinsă: ancora 372.400 + 300 km')
  e(await k(3) === 471000, '3 cifra lipsă 47.000 respinsă: ancora 471.000')
  const b4 = await bord(db, 4, 'km')
  e(b4.bord_val == null && nr(b4.citiri_respinse) === 2 && await k(4) === 290000, '4 două citiri contradictorii: fără ancoră, fallback = maximul surselor (290.000), 2 respinse')
  e(await k(5) === 277900 && nr((await bord(db, 5, 'km')).citiri_respinse) === 1, '5 prima citire greșită (277) respinsă, ancora 277.900')
  const b6 = await bord(db, 6, 'km')
  e(await k(6) === 200050 && b6.bord_sursa === 'ajustare', '6 ajustarea manuală în jos devine ancora (200.000 + 50 km EvoGPS)')
  e(await k(7) === 150000 && (await bord(db, 7, 'km')).bord_sursa === 'ajustare', '7 ajustarea câștigă în aceeași zi în fața alimentării mai mari')
  const b8 = await bord(db, 8, 'ore')
  e(await o(8) === 7590 && nr(b8.randuri_evogps_nesigure) === 2 && nr(b8.parcurs_evogps) === 0, '8 orele EvoGPS potrivite fuzzy nu se adună (2 rânduri nesigure)')
  e(await o(9) === 7600 && nr((await bord(db, 9, 'ore')).randuri_evogps_nesigure) === 0, '9 cu alias explicit pe utilaj, orele EvoGPS se adună (7.590 + 10)')
  e(await k(10) === 100000 && await k(11) === 5000 && nr((await bord(db, 10, 'km')).randuri_evogps_nesigure) === 1, '10/11 același nume de tracker pe două active: nesigur pe amândouă')
  e(await k(12) === 50100 && nr((await bord(db, 12, 'km')).randuri_evogps_nesigure) === 1, '12 ziua cu 1.500 km nu se adună')
  e(await k(13) === 80000, '13 citirea cu data în viitor e ignorată')
  const b14 = await bord(db, 14, 'ore')
  e(await o(14) === 3088 && b14.bord_sursa === 'fleetlink', '14 FleetLink cumulat = ancora orelor (3.083 + 5 h EvoGPS)')
  e(await k(15) === 5000 && (await bord(db, 15, 'km')).bord_val == null, '15 fără citire de bord: fallback = maximul surselor')
  e(await k(16) === 10100, '16 rândul EvoGPS din ziua ancorei nu se adună (doar zilele de după)')
  e(await k(17) === 1200, '17 două alimentări în aceeași zi: ancora = cea mai mare')
  e(await o(18) === 500, '18 fișa de service cu data în viitor e ignorată')
  const b19 = await bord(db, 19, 'km')
  e(await k(19) === 30525 && b19.bord_zi === (await val(db, `SELECT ${Z(2)}::text`)), '19 ajustarea de la 23:30 UTC e pe ziua următoare la București: se adună doar EvoGPS de după (25 km)')
  e(await k(21) === 9000 && nr((await bord(db, 21, 'km')).randuri_evogps_nesigure) === 1, '21 rândul EvoGPS fără nume de tracker e nesigur')
  e(await k(22) === 100500, '22 scăderea de 5.500 km (peste pragul de 2.000) e respinsă')
  e(await k(23) === 370900 && nr((await bord(db, 23, 'km')).citiri_respinse) === 2, '23 aceeași greșeală scrisă de două ori nu se confirmă singură: ancora 370.900, 2 respinse')
  e(await k(24) === 51400 && nr((await bord(db, 24, 'km')).citiri_respinse) === 1, '24 greșeala în sus contrazisă de două citiri de după e respinsă: ancora 51.400')
  e(await k(27) === 200000 && nr((await bord(db, 27, 'km')).citiri_respinse) === 2, '27 șirul trece obligatoriu prin ajustare: două greșeli care se potrivesc între ele nu o înving')
  const nejud = await pg(db, `SELECT string_agg(val::int::text || ':' || coalesce(acceptata::text, 'null'), ',' ORDER BY data, val) AS s FROM public.v_km_ore_citiri_bord WHERE activ_id = 6 AND tip = 'km'`)
  e(nejud[0].s === '259000:null,260000:null,200000:true', `6 citirile dinaintea ajustării rămân nejudecate (NULL), nu respinse (${nejud[0].s})`)
  e(await k(28) === 302000 && nr((await bord(db, 28, 'km')).citiri_respinse) === 6, '28 umplutura repetată (1234 × 6) nu întrece un șir real scurt')
  e(await k(29) === 248200 && (await bord(db, 29, 'km')).bord_sursa === 'alimentare', '29 ajustarea greșită (245 km) pierde în fața șirului real: ancora 248.200')
  e(await o(30) === 1222, '30 utilajul oprit (aceeași citire de 4 ori) câștigă în fața unei greșeli izolate')
  e(await k(31) === 200000, '31 două ajustări în aceeași zi: contează cea salvată ultima (10:00, 200.000), nu valoarea mai mare')
  e(await o(32) === 0 && (await bord(db, 32, 'ore')).bord_sursa === 'ajustare', '32 ajustarea la 0 (contor înlocuit) devine ancora')
  e(await k(26) === 120000, '26 citirea se compară cu ultima acceptată (120.000), nu cu prima: 105.000 respinsă')
  e(await k(25) === 58000 && nr((await bord(db, 25, 'km')).citiri_respinse) === 1, '25 o singură citire de după nu ajunge să respingă: rămâne 58.000, 51.000 respinsă (de verificat)')
  const dep = (await pg(db, 'SELECT km_live::numeric AS km FROM public.v_test_dependent_km_ore WHERE activ_id = 1'))[0]
  e(nr(dep.km) === 226015, 'dependentul view-ului citește noua valoare')
  return abateri
}

let total = 0
async function sectiune(nume, fn) { if (!ruleaza(nume)) return; console.log(`\n[${nume}]`); total++; await fn() }

await sectiune('t0', async () => {
  const v1 = validator(join(ROOT, F_MIG)), v2 = validator(join(ROOT, F_REV))
  ok(v1.ok, `validatorul runnerului acceptă migrarea ${v1.ok ? '' : v1.out}`)
  ok(v2.ok, `validatorul runnerului acceptă revenirea ${v2.ok ? '' : v2.out}`)
  ok(!/MD5_(KM_ORE_NOU|CITIRI|BORD|FN_NOU|PRAGURI|AJUSTARE)/.test(MIG + REV), 'constantele md5 sunt completate în migrare și revenire')
  const db = await bazaNoua(DATE)
  const m = await md5Obiecte(db)
  ok(m.km_ore === MD5_KM_ORE_VECHI, `scheletul reproduce md5-ul view-ului din producție (${m.km_ore})`)
  ok(m.fn === MD5_FN_VECHI, `scheletul reproduce md5-ul funcției din producție (${m.fn})`)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false }))), 'refuz fără marcajul runnerului')
  // view-ul cu altă opțiune → refuz în preflight
  const db2 = await bazaNoua()
  await db2.exec(`ALTER VIEW public.v_active_km_ore SET (security_barrier = true)`)
  ok(/coloanele \/ optiunile v_active_km_ore/.test(await eroare(aplicaMig(db2))), 'refuz când view-ul are alte opțiuni')
  const db3 = await bazaNoua()
  await db3.exec(`CREATE OR REPLACE FUNCTION public.fn_update_km_actuali_din_telemetrie() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ BEGIN RETURN NEW; END; $$;`)
  ok(/fn_update_km_actuali_din_telemetrie nu e cea revizuita/.test(await eroare(aplicaMig(db3))), 'refuz când funcția de telemetrie e alta')
  const db4 = await bazaNoua()
  await db4.exec(`DROP VIEW public.v_test_dependent_km_ore; DROP VIEW public.v_active_km_ore; CREATE VIEW public.v_active_km_ore WITH (security_invoker='on') AS SELECT a.id AS activ_id FROM public.logistica_active a;`)
  ok(/definitia v_active_km_ore nu e cea revizuita/.test(await eroare(aplicaMig(db4))), 'refuz când definiția view-ului e alta')
  const db5 = await bazaNoua()
  await db5.exec(`DROP INDEX public.uq_evogps_alias_name;`)
  ok(/uq_evogps_alias_name/.test(await eroare(aplicaMig(db5))), 'refuz fără indexul unic al alias-urilor')
  const db6 = await bazaNoua()
  await db6.exec(`ALTER TABLE public.logistica_telemetrie_zilnica ALTER COLUMN total_km_zi TYPE numeric;`)
  ok(/coloanele tabelelor-sursa/.test(await eroare(aplicaMig(db6))), 'refuz când o coloană citită are alt tip')
  const db7 = await bazaNoua()
  await aplicaMig(db7)
  ok(true, 'aplicarea ca runnerul (postgres NOSUPERUSER, READ COMMITTED, marcaj), cu postcondiții')
  ok(/exista deja/.test(await eroare(aplicaMig(db7))), 'a doua aplicare e refuzată')
})

await sectiune('t1', async () => {
  const db = await bazaNoua(DATE)
  const inainte = await stareCatalog(db)
  await aplicaMig(db)
  const dupa = await stareCatalog(db)
  ok(dupa.acl === inainte.acl && dupa.opt === inainte.opt && dupa.own === inainte.own && dupa.col === inainte.col, 'v_active_km_ore: drepturi, opțiuni, proprietar, coloane neschimbate')
  ok(dupa.dep === inainte.dep, 'dependentul v_active_km_ore a rămas (aceeași definiție)')
  ok(dupa.trg === inainte.trg, 'trigger-ele de pe telemetrie neschimbate')
  ok((await caRol(db, 'anon', 'SELECT 1 FROM public.v_active_km_ore_bord LIMIT 1')).err === '42501', 'anon nu citește v_active_km_ore_bord')
  ok((await caRol(db, 'anon', 'SELECT 1 FROM public.v_km_ore_citiri_bord LIMIT 1')).err === '42501', 'anon nu citește v_km_ore_citiri_bord')
  const r = await caRol(db, 'authenticated', 'SELECT count(*)::int AS n FROM public.v_active_km_ore_bord')
  ok(!r.err && r.rows[0].n === 32 * 2, 'authenticated citește v_active_km_ore_bord (un rând pe activ și tip)')
  const rk = await caRol(db, 'authenticated', 'SELECT km_live::numeric AS km FROM public.v_active_km_ore WHERE activ_id = 1')
  ok(!rk.err && Number(rk.rows[0].km) === 226015, 'authenticated (RLS, security_invoker) vede aceeași valoare ca proprietarul')
  const drepturi = await val(db, `SELECT string_agg(r || ':' || o || ':' || p, ',' ORDER BY r, o, p) FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
    unnest(ARRAY['public.v_active_km_ore_bord', 'public.v_km_ore_citiri_bord']) o, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
    WHERE has_table_privilege(r, o, p)`)
  ok(drepturi === 'authenticated:public.v_active_km_ore_bord:SELECT,authenticated:public.v_km_ore_citiri_bord:SELECT,service_role:public.v_active_km_ore_bord:SELECT,service_role:public.v_km_ore_citiri_bord:SELECT',
    `view-urile noi: doar SELECT pentru authenticated / service_role, nimic pentru anon (${drepturi})`)
  ok(await val(db, `SELECT has_function_privilege('authenticated', 'public.fn_km_ore_praguri()', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.fn_km_ore_praguri()', 'EXECUTE')`) === true,
    'fn_km_ore_praguri: EXECUTE pentru authenticated (view-urile invoker o cheamă), nu pentru anon')
  ok(await val(db, `SELECT has_function_privilege('authenticated', 'public.fn_update_km_actuali_din_telemetrie()', 'EXECUTE')`) === false, 'funcția de trigger rămâne fără EXECUTE pentru clienți')
})

await sectiune('t2', async () => {
  const db = await bazaNoua(DATE)
  // înainte: km_actuali urcă la EvoGPS (bug-ul), km_live = maximul
  ok(nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 1')) === 227900, 'înainte de migrare: trigger-ul urcă km_actuali la kilometrajul EvoGPS (227.900)')
  ok(nr((await live(db, 1)).km) === 227900, 'înainte de migrare: km_live = maximul surselor (EvoGPS)')
  await aplicaMig(db)
  await verificaCalcul(db)
  // trigger-ul după migrare
  await db.exec(`RESET ROLE; ${tel(20, 1, { km: 70000, total: 80, ore: 7200, nume: 'TRK 20' })}`)
  ok(nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 20')) === 64000, '20 după migrare: telemetria nu mai urcă km_actuali (rămâne bordul 64.000)')
  ok(nr(await val(db, 'SELECT ore_actuale_evogps FROM public.logistica_active WHERE id = 20')) === 2, '20 după migrare: ore_actuale_evogps se scrie ca înainte')
  ok(nr((await live(db, 20)).km) === 64080, '20 km_live = 64.000 + 80 km EvoGPS de după')
  await db.exec(`RESET ROLE; UPDATE public.logistica_telemetrie_zilnica SET km_sfarsit_zi = 80000 WHERE asset_id = 20;`)
  ok(nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 20')) === 64000, '20 nici UPDATE-ul telemetriei nu urcă km_actuali')
  await db.exec(`RESET ROLE; ${alim(20, 0, { km: 64500 })}`)
  ok(nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 20')) === 64500, '20 alimentarea urcă în continuare km_actuali (citire de bord)')
  ok(nr((await live(db, 20)).km) === 64500, '20 noua alimentare de azi devine ancora (EvoGPS de ieri nu se mai adună)')
  // jurnalul de ajustări: atomic cu activul (P1 r1), cu drepturile apelantului
  const jurnal = async id => Number(await val(db, `SELECT count(*) FROM public.logistica_active_km_ore_ajustari WHERE activ_id = ${id}`))
  const n17 = await jurnal(17), live17 = nr((await live(db, 17)).km)
  const r1 = await caRol(db, 'authenticated', 'INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou) VALUES (17, 2000000)')
  ok(r1.err === '23514' && await jurnal(17) === n17 && nr((await live(db, 17)).km) === live17, `ajustare refuzată de CHECK-ul activului: nici jurnalul nu se salvează, km_live neschimbat (${r1.err})`)
  const r2 = await caRol(db, 'authenticated', 'INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou) VALUES (17, 245.097)')
  ok(r2.err === '22023' && await jurnal(17) === n17, `ajustare cu zecimale refuzată (${r2.err})`)
  const r3 = await caRol(db, 'authenticated', 'INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou, ore_nou) VALUES (17, 1300, NULL)')
  ok(!r3.err && nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 17')) === 1300 && nr((await live(db, 17)).km) === 1300,
    'ajustarea salvată de un utilizator obișnuit scrie km_actuali în aceeași instrucțiune și devine ancora')
  const r4 = await caRol(db, 'anon', 'INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou) VALUES (17, 1400)')
  ok(!!r4.err && nr(await val(db, 'SELECT km_actuali FROM public.logistica_active WHERE id = 17')) === 1300, `anon nu poate ajusta (${r4.err})`)
  const r5 = await caRol(db, 'authenticated', 'INSERT INTO public.logistica_active_km_ore_ajustari (activ_id, km_nou, ore_nou) VALUES (18, NULL, NULL)')
  ok(!r5.err, 'un rând de jurnal fără valori nu atinge activul și nu dă eroare')
  // citirile respinse se văd cu motivul în view-ul de citiri
  const c2 = await pg(db, `SELECT val::numeric AS v, acceptata FROM public.v_km_ore_citiri_bord WHERE activ_id = 2 AND tip = 'km' ORDER BY data`)
  ok(JSON.stringify(c2.map(x => [Number(x.v), x.acceptata])) === JSON.stringify([[372000, true], [372400, true], [12345, false]]), '2 v_km_ore_citiri_bord arată citirea respinsă')
  // paritatea pragurilor cu JS (L19)
  const prag = await pg(db, 'SELECT tip, regres::float8 AS regres, max_pe_zi::float8 AS max FROM public.fn_km_ore_praguri() ORDER BY tip')
  ok(JSON.stringify(prag) === JSON.stringify([{ tip: 'km', regres: PRAG_CITIRI.km.regres, max: PRAG_CITIRI.km.maxPeZi }, { tip: 'ore', regres: PRAG_CITIRI.ore.regres, max: PRAG_CITIRI.ore.maxPeZi }]),
    'pragurile din BD (fn_km_ore_praguri) = PRAG_CITIRI din src/lib/citiriBord.js (L19)')
  ok((MIG.match(/2000::numeric/g) || []).length === 1 && (MIG.match(/1000::numeric/g) || []).length === 1, 'pragurile apar o singură dată în migrare (doar în fn_km_ore_praguri)')
})

await sectiune('t3', async () => {
  const db = await bazaNoua(DATE)
  const inainte = await stareCatalog(db)
  ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(db))), 'revenirea fără migrare e refuzată')
  await aplicaMig(db)
  await db.exec(`RESET ROLE; CREATE VIEW public.v_strain WITH (security_invoker = on) AS SELECT activ_id FROM public.v_active_km_ore_bord;`)
  ok(/alti dependenti/.test(await eroare(revino(db))), 'revenirea refuză când un alt view depinde de view-urile noi')
  await db.exec(`RESET ROLE; DROP VIEW public.v_strain;`)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false }))), 'revenirea refuză fără marcaj')
  await revino(db)
  const dupa = await stareCatalog(db)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte), 'aplicare → revenire = catalogul identic cu cel de dinainte (view, ACL, coloane, funcție, comentariu, trigger-e, dependent)')
  ok(nr((await live(db, 1)).km) === 227900, 'după revenire: km_live = maximul surselor, ca înainte')
  await aplicaMig(db)
  ok(nr((await live(db, 1)).km) === 226015, 'reaplicarea după revenire merge')
})

await sectiune('t4', async () => {
  // fiecare mutant schimbă comportamentul view-urilor; postcondițiile md5 se rescriu pe textul mutat ca mutantul să treacă de ele —
  // mutantul trebuie prins de verificaCalcul (comportament), nu de md5.
  const MUT = [
    ['toate citirile acceptate', 'ELSE COALESCE((t.ordine - i.de_la + 1)::integer = ANY (sa.ks), false) END AS acceptata', 'ELSE true END AS acceptata'],
    ['potrivirea nu se verifică', 'WHERE s.val >= d.vals[g.k] - d.regres AND s.val <= d.vals[g.k] + d.max_pe_zi * ((s.data - d.datas[g.k]) + 1)', 'WHERE true'],
    ['la egalitate câștigă cel mai recent, nu valoarea mai mare', 'ORDER BY d.lens[g.k] DESC, d.vals[g.k] DESC, g.k DESC', 'ORDER BY d.lens[g.k] DESC, g.k DESC'],
    ['șir de o singură citire acceptat', '(d.lens[e.k] > 1 OR d.n_seg = 1)', 'true'],
    ['segmentul nu începe la ajustare', "GREATEST(COALESCE(max(t.ordine) FILTER (WHERE t.sursa = 'ajustare'), 1), max(t.n_total) - 59)", 'GREATEST(1, max(t.n_total) - 59)'],
    ['ajustările din aceeași zi după valoare, nu după oră', "(c.sursa = 'ajustare'), c.moment, c.val", "(c.sursa = 'ajustare'), c.val, c.moment"],
    ['ajustarea la zero ignorată', 'FROM public.logistica_active_km_ore_ajustari j WHERE j.ore_nou >= 0', 'FROM public.logistica_active_km_ore_ajustari j WHERE j.ore_nou > 0'],
    ['ajustarea fără greutate', "ARRAY[CASE WHEN s.sursa = 'ajustare' THEN 2 ELSE 1 END::numeric]", 'ARRAY[1::numeric]'],
    ['ajustarea obligatorie (greutate 1.000)', "ARRAY[CASE WHEN s.sursa = 'ajustare' THEN 2 ELSE 1 END::numeric]", "ARRAY[CASE WHEN s.sursa = 'ajustare' THEN 1000 ELSE 1 END::numeric]"],
    ['citirile egale cântăresc cât cele crescătoare', 'WHEN s.val = d.vals[g.k] THEN 0.1 ELSE 1 END AS len', 'WHEN s.val = d.vals[g.k] THEN 1 ELSE 1 END AS len'],
    ['segmentul fără limită (citirile dinaintea ajustării judecate)', 'CASE WHEN t.ordine < i.de_la THEN NULL::boolean ELSE', 'CASE WHEN false THEN NULL::boolean ELSE'],
    ['regres 20.000 km', "VALUES ('km'::text, 2000::numeric", "VALUES ('km'::text, 20000::numeric"],
    ['ancora = prima citire, nu ultima', 'ORDER BY c.activ_id, c.tip, c.data DESC', 'ORDER BY c.activ_id, c.tip, c.data ASC'],
    ['rândurile fuzzy contează', "AND (t.raw_data ->> 'match_type') IS DISTINCT FROM 'fuzzy'", ''],
    ['numele pe mai multe active contează', 'AND NOT EXISTS (SELECT 1 FROM nume_multi m WHERE m.nume = (t.raw_data ->> \'evogps_name\'))', ''],
    ['alias-ul ignorat', 'WHERE x.activ AND x.asset_id = t.asset_id AND lower(x.evogps_name)', 'WHERE false AND x.asset_id = t.asset_id AND lower(x.evogps_name)'],
    ['ziua ancorei se adună', 'e.tip = a.tip AND e.data > a.data', 'e.tip = a.tip AND e.data >= a.data'],
    ['fără plafonul pe zi', 'v.val >= 0 AND v.val <= p.max_pe_zi', 'v.val >= 0'],
    ['citirile din viitor intră', 'WHERE c.data <= (SELECT azi.zi FROM azi)', 'WHERE true'],
    ['ziua ajustării în UTC', "(j.created_at AT TIME ZONE 'Europe/Bucharest')::date, 'ajustare'::text, j.id, j.created_at\n    FROM public.logistica_active_km_ore_ajustari j WHERE j.km_nou", "(j.created_at AT TIME ZONE 'UTC')::date, 'ajustare'::text, j.id, j.created_at\n    FROM public.logistica_active_km_ore_ajustari j WHERE j.km_nou"],
    ['FleetLink nu e citire de bord', "FROM public.logistica_telemetrie_zilnica t WHERE t.sursa = 'fleetlink' AND", "FROM public.logistica_telemetrie_zilnica t WHERE false AND"],
    ['km_live fără parcurs', 'max(v_active_km_ore_bord.valoare_curenta) FILTER (WHERE (v_active_km_ore_bord.tip = \'km\'::text)) AS km_curent', 'max(v_active_km_ore_bord.bord_val) FILTER (WHERE (v_active_km_ore_bord.tip = \'km\'::text)) AS km_curent'],
    ['fallback scos (fără ancoră → NULL)', 'ELSE GREATEST((a.km_actuali)::numeric, (ka.km_max)::numeric, (kf.km_max)::numeric, kt.km_max) END AS km_live', 'END AS km_live'],
  ]
  for (const [nume, din, in_] of MUT) {
    const n = MIG.split(din).length - 1
    if (n !== 1) { ok(false, `mutantul „${nume}”: textul de înlocuit apare de ${n} ori (trebuie exact o dată)`); continue }
    const mutat = MIG.replace(din, in_)
    // md5-urile textului mutat, apoi postcondițiile cu ele
    const dbm = await bazaNoua()
    const errPre = await eroare(aplicaMig(dbm, FARA_POST(mutat)))
    if (errPre) { ok(false, `mutantul „${nume}” e SQL invalid (nu se numără ca prins): ${errPre}`); continue }
    const mm = await md5Obiecte(dbm)
    const m0 = await (async () => { const d = await bazaNoua(); await aplicaMig(d, FARA_POST(MIG)); return md5Obiecte(d) })()
    const cuPost = mutat.replace(m0.km_ore, mm.km_ore).replace(m0.citiri, mm.citiri).replace(m0.bord, mm.bord)
      .replace(m0.praguri, mm.praguri).replace(m0.ajustare, mm.ajustare).replace("IS DISTINCT FROM 'km=2000/1000,ore=200/24'", 'IS NULL')
    const db = await bazaNoua(DATE)
    const err = await eroare(aplicaMig(db, cuPost))
    if (err) { ok(false, `mutantul „${nume}” nu s-a putut aplica (invalid, nu prins): ${err}`); continue }
    const abateri = await verificaCalcul(db, { tacut: true })
    ok(abateri.length > 0, `mutantul „${nume}” prins de comportament (${abateri.length}: ${abateri[0] || ''})`)
  }
})

console.log(`\n${esec ? 'ESEC' : 'OK'}: ${nrOk} verificări trecute, ${esec} picate (${total} secțiuni)`)
process.exit(esec ? 1 : 0)
