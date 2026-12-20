// Proba LOCALĂ a migrării 20270306c (Logistică: legarea EXACTĂ a trackerelor EvoGPS) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge nicio bază
// reală. Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), scheletul 20270306a +
// scheletul suplimentar 20270306c (coloanele complete ale telemetriei, 20270302a), apoi migrarea 20270306a aplicată ca runnerul.
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului; constantele md5; refuzurile (fără marcaj, fără 20270306a, drept / trigger-e / coloane schimbate, a doua aplicare)
//   t1  drepturile: anon nimic; authenticated doar SELECT pe tabele / view; scrierea directă refuzată; RPC-urile doar cu drept (owner / admin)
//   t2  comportamentul: poarta importului (legat / de legat / nume dublu / fără nume / versiuni / utilajul ales de import ignorat), legarea cu
//       reluarea zilelor, idempotența, suprapunerile, numele comun (jurnal + istoric), închiderea / anularea, UPDATE-urile, FleetLink neatins,
//       citirea „sigur” în v_active_km_ore_bord, paritatea JS (src/lib/evogpsLegare.js) cu BD
//   t3  revenirea: refuz fără migrare / cu date / cu dependent străin; aplicare → revenire → catalog identic → reaplicare
//   t4  MUTANȚI (fiecare TREBUIE prins de comportament, cu postcondițiile md5 rescrise pe textul mutat)
// Rulare (din rădăcina repo-ului; python3 în PATH pentru validator):
//   npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_evogps_legare_local.mjs
//   --md5 = tipărește md5-urile obiectelor noi (aplică migrarea fără postcondiții)
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { legaturaPentru, numeTracker, continutZi } = await import(pathToFileURL(join(ROOT, 'src/lib/evogpsLegare.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME_A = '20270306a_logistica_km_ore_bord'
const NUME = '20270306c_logistica_evogps_legare', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG_A = citeste(`supabase/migrations/${NUME_A}.sql`)
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const SCHELET = citeste(`supabase/tests/${NUME_A}_schelet.sql`) + '\n' + citeste(`supabase/tests/${NUME}_schelet.sql`)
const MD5_BORD_A = 'd001fdd1996455b4993bc4a6fe606438'
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const validator = (fisier) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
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
// conturile de probă: OWNER (is_owner), ADMIN (admin pe 'logistica'), IMPORT (rol admin_logistica: poate scrie telemetrie, NU poate lega),
// VIEWER (viewer pe 'logistica': nici import, nici legare)
const OWNER = '00000000-0000-4000-8000-000000000001', ADMIN = '00000000-0000-4000-8000-000000000002'
const IMPORT = '00000000-0000-4000-8000-000000000003', VIEWER = '00000000-0000-4000-8000-000000000004'
const CONTURI = `INSERT INTO public.profiles (id, name, is_owner, role) VALUES ('${OWNER}', 'O', true, 'manager'), ('${ADMIN}', 'A', false, 'manager'),
  ('${IMPORT}', 'I', false, 'admin_logistica'), ('${VIEWER}', 'V', false, 'manager');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${ADMIN}', 'logistica', 'admin'), ('${VIEWER}', 'logistica', 'viewer');`

async function caRunner(db, nume, text, { marcaj = true } = {}) {
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text)
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } throw e }
}
async function bazaNoua(date = '', { cuA = true } = {}) {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER')
  await db.exec(SCHELET)
  await db.exec(CONTURI)
  if (cuA) await caRunner(db, NUME_A, MIG_A)
  if (date) await db.exec(date)
  return db
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const pg = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
const val = async (db, sql, p) => { const r = (await pg(db, sql, p))[0]; return r ? Object.values(r)[0] : undefined }
// o instrucțiune ca rolul dat, cu identitatea dată (L25: ca apelantul real, nu ca proprietar)
async function caRol(db, rol, sql, uid = null) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
  try { const r = await db.query(sql); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}

const md5Obiecte = db => pg(db, `SELECT md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) AS bord,
  (SELECT md5(pg_get_viewdef(to_regclass('public.v_evogps_trackere'), true))) AS trackere,
  (SELECT string_agg(p.proname || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
          || ':' || array_to_string(p.proconfig, ';'), ',' ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_evogps%' OR p.proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma'))) AS functii,
  (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_fleetlink_drept(uuid)'::regprocedure) AS drept,
  (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint k
     WHERE k.conrelid = to_regclass('public.logistica_evogps_legaturi') AND k.contype = 'x') AS excl,
  (SELECT string_agg(p.tablename || ':' || p.policyname || ':' || p.cmd || ':' || array_to_string(p.roles, ';') || ':' || coalesce(p.qual, '-') || ':' || coalesce(p.with_check, '-'), ',' ORDER BY p.tablename)
     FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename LIKE 'logistica_evogps_%') AS politici`).then(r => r[0])
const stareCatalog = db => pg(db, `SELECT
  (SELECT md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true))) AS bord, (SELECT relacl::text FROM pg_class WHERE oid = 'public.v_active_km_ore_bord'::regclass) AS acl,
  (SELECT reloptions::text FROM pg_class WHERE oid = 'public.v_active_km_ore_bord'::regclass) AS opt,
  (SELECT obj_description('public.v_active_km_ore_bord'::regclass, 'pg_class')) AS com,
  (SELECT md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true))) AS km_ore, (SELECT relacl::text FROM pg_class WHERE oid = 'public.v_active_km_ore'::regclass) AS acl_km,
  (SELECT string_agg(tgname || pg_get_triggerdef(oid), '|' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT tgisinternal) AS trg,
  (SELECT string_agg(indexrelid::regclass::text, ',' ORDER BY indexrelid::regclass::text) FROM pg_index WHERE indrelid = 'public.logistica_telemetrie_zilnica'::regclass) AS idx,
  (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE '%evogps%' AND relname <> 'evogps_alias' AND relname NOT LIKE 'evogps_alias%') AS obiecte_noi,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'fn_evogps%' OR proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma'))) AS functii_noi`).then(r => r[0])

const SQL_POLITICI = `SELECT md5(string_agg(p.policyname || ':' || p.cmd || ':' || p.permissive || ':' || array_to_string(p.roles, ';') || ':' || coalesce(p.qual, '-')
  || ':' || coalesce(p.with_check, '-'), ' | ' ORDER BY p.policyname)) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'logistica_telemetrie_zilnica'`
// postcondițiile migrării / revenirii au md5-urile ca nume simbolice până le calculează harness-ul (--md5)
const FARA_POST = t => t.split('-- ─── 5. Postcondiții')[0]
if (process.argv.includes('--md5')) {
  const db = await bazaNoua()
  const drept = await val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_fleetlink_drept(uuid)'::regprocedure`)
  const garda = await val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_telemetrie_fleetlink_garda()'::regprocedure`)
  const politici = await val(db, SQL_POLITICI)
  console.log('fn_fleetlink_drept (schelet = 20270302a):', drept)
  console.log('fn_telemetrie_fleetlink_garda:', garda)
  console.log('politicile telemetriei:', politici)
  const fara = FARA_POST(MIG).replace(/= '[0-9a-f]{32}'\) THEN\n    RAISE EXCEPTION '20270306c: fn_fleetlink_drept/, `= '${drept}') THEN\n    RAISE EXCEPTION '20270306c: fn_fleetlink_drept`)
    .replace(/= '(MD5_GARDA|[0-9a-f]{32})'\)\n     OR NOT EXISTS \(SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km/, `= '${garda}')\n     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km`)
    .replace(/IS DISTINCT FROM '(MD5_POLITICI|[0-9a-f]{32})' THEN\n    RAISE EXCEPTION '20270306c: politicile/, `IS DISTINCT FROM '${politici}' THEN\n    RAISE EXCEPTION '20270306c: politicile`)
  await aplicaMig(db, fara)
  console.log(JSON.stringify(await md5Obiecte(db), null, 1))
  process.exit(0)
}

// ── date de probă: zilele relative la azi în Europe/Bucharest (Z(n) = acum n zile) ──
const Z = n => `((now() AT TIME ZONE 'Europe/Bucharest')::date - ${n})`
const ziText = async (db, n) => val(db, `SELECT ${Z(n)}::text`)
// rândul EvoGPS așa cum îl trimite importul (asset_id = ce a ales importul; poarta îl ignoră)
const randEvo = (asset, zi, { total = null, km = null, ore = null, nume, match = 'exact', viteza = null } = {}) =>
  `(${asset === null ? 'NULL' : asset}, ${Z(zi)}, ${km ?? 'NULL'}, ${total ?? 'NULL'}, ${ore ?? 'NULL'}, ${viteza ?? 'NULL'}, 'evogps', ${nume === undefined ? 'NULL' : `jsonb_build_object('evogps_name', ${nume === null ? 'NULL' : `'${nume}'`}, 'match_type', '${match}')`})`
const insEvo = (...randuri) => `INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, km_sfarsit_zi, total_km_zi, ore_motor_secunde, viteza_maxima_kmh, sursa, raw_data) VALUES ${randuri.join(', ')}`
const upsertEvo = (...randuri) => insEvo(...randuri) + ` ON CONFLICT (asset_id, data, sursa) DO UPDATE SET km_sfarsit_zi = EXCLUDED.km_sfarsit_zi, total_km_zi = EXCLUDED.total_km_zi,
  ore_motor_secunde = EXCLUDED.ore_motor_secunde, viteza_maxima_kmh = EXCLUDED.viteza_maxima_kmh, raw_data = EXCLUDED.raw_data`
const alim = (asset, zi, { km = null, ore = null } = {}) => `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, km_la_alimentare, ore_la_alimentare) VALUES (${asset}, ${Z(zi)}, 50, ${km ?? 'NULL'}, ${ore ?? 'NULL'});`
const activ = (id, et) => `INSERT INTO public.logistica_active (id, marca, model) VALUES (${id}, 'TEST', '${et}');`
const leaga = (cheie, tracker, asset, deLa, panaLa = null, dovada = 'proba de legare') =>
  `SELECT public.fn_evogps_legatura_adauga('${cheie}'::uuid, '${tracker}', ${asset}, ${deLa}, ${panaLa === null ? 'NULL' : panaLa}, '${dovada}') AS r`
const inchide = (id, citit, pana, anuleaza = false, motiv = null) =>
  `SELECT public.fn_evogps_legatura_inchide(${id}, ${citit === null ? 'NULL' : citit}, ${pana === null ? 'NULL' : pana}, ${anuleaza}, ${motiv === null ? 'NULL' : `'${motiv}'`}) AS r`
const U = n => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`

// Datele inițiale (istoricul de dinaintea migrării; valorile așteptate sunt calculate de mână):
//  activele 1–12; alimentări = ancore de bord (km): 1 → 100.000 acum 10 zile; 2 → 50.000 acum 10 zile; 3 → 70.000 acum 10 zile
//  istoric EvoGPS (pus „pe ghicite” înainte de migrare):
//   'TRK A' pe activul 1, acum 9 și 8 zile (20 + 30 km) — numele corect al activului 1
//   'EXCAVATOR Z /' pe activele 2 ȘI 3 acum 9 zile cu conținut DIFERIT (două trackere cu același nume) și pe 2 acum 5 zile
//   'TRK DUP' pe activele 4 și 5 acum 9 zile cu ACELAȘI conținut (un tracker importat de două ori: nu e nume comun)
const DATE = [
  ...Array.from({ length: 12 }, (_, i) => i + 1).map(i => activ(i, `A${i}`)),
  alim(1, 10, { km: 100000 }), alim(2, 10, { km: 50000 }), alim(3, 10, { km: 70000 }), alim(6, 10, { km: 10000 }),
].join('\n') + ';\n' + insEvo(randEvo(1, 9, { total: 20, nume: 'TRK A' }), randEvo(1, 8, { total: 30, nume: 'TRK A' }),
  randEvo(2, 9, { total: 11, nume: 'EXCAVATOR Z /', match: 'fuzzy' }), randEvo(3, 9, { total: 99, nume: 'EXCAVATOR Z /', match: 'fuzzy' }),
  randEvo(2, 5, { total: 7, nume: 'EXCAVATOR Z /', match: 'fuzzy' }), randEvo(3, 4, { total: 13, nume: 'EXCAVATOR Z /', match: 'fuzzy' }),
  randEvo(4, 9, { total: 5, nume: 'TRK DUP' }), randEvo(5, 9, { total: 5, nume: 'TRK DUP' })) + ';'

const bord = async (db, id, tip = 'km') => (await pg(db, `SELECT * FROM public.v_active_km_ore_bord WHERE activ_id = $1 AND tip = $2`, [id, tip]))[0]
const tel = async (db, cond) => pg(db, `SELECT asset_id, data::text AS zi, total_km_zi::float8 AS km, raw_data FROM public.logistica_telemetrie_zilnica WHERE sursa = 'evogps' AND ${cond} ORDER BY asset_id, data`)
const primiri = async (db, nume) => pg(db, `SELECT p.data::text AS zi, p.stare, p.legatura_id, (p.randul ->> 'total_km_zi')::float8 AS km FROM public.logistica_evogps_primiri p
  JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id WHERE k.nume = $1 ORDER BY p.data, p.id`, [nume])
const trk = async (db, nume) => (await pg(db, `SELECT *, prima_zi_de_legat::text AS prima_zi_de_legat, ultima_zi_de_legat::text AS ultima_zi_de_legat,
  ultima_zi_nume_comun::text AS ultima_zi_nume_comun FROM public.v_evogps_trackere WHERE nume = $1`, [nume]))[0]
const nr = v => v == null ? null : Number(v)

// verificările de comportament (folosite și de mutanți: întoarce lista abaterilor). Pornesc dintr-o bază cu migrarea aplicată și DATE.
async function verificaComportament(db, { tacut = false, abateri = [] } = {}) {
  const e = (cond, msg) => { if (!cond) abateri.push(msg); if (!tacut) ok(cond, msg) }
  const caAdmin = sql => caRol(db, 'authenticated', sql, ADMIN)
  const caImport = sql => caRol(db, 'authenticated', sql, IMPORT)

  // 1. înainte de orice legare: istoricul nu mai e „sigur” (fără legături) → activul 1 = doar bordul
  e(nr((await bord(db, 1)).valoare_curenta) === 100000 && nr((await bord(db, 1)).randuri_evogps_nesigure) === 2, '1 fără legare, rândurile vechi EvoGPS nu se adună (100.000, 2 nesigure)')

  // 2. import al unui tracker NELEGAT, cu utilajul ales de import (1): nu se scrie, rămâne „de legat”
  let r = await caImport(insEvo(randEvo(1, 3, { total: 40, nume: 'TRK A' }), randEvo(1, 2, { total: 15, nume: 'TRK A' })))
  e(!r.err, `2 importul unui tracker nelegat nu dă eroare (${r.msg || ''})`)
  e((await tel(db, `asset_id = 1 AND data >= ${Z(3)}`)).length === 0, '2 rândurile trackerului nelegat NU ajung în telemetrie (nici pe activul ales de import)')
  const p2 = await primiri(db, 'TRK A')
  e(p2.length === 2 && p2.every(x => x.stare === 'de_legat'), `2 primirile sunt „de legat” în jurnal (${JSON.stringify(p2)})`)
  const t2 = await trk(db, 'TRK A')
  e(nr(t2?.zile_de_legat) === 2 && t2?.prima_zi_de_legat === await ziText(db, 3) && nr(t2?.activ_ales_de_import) === 1 && t2?.legatura_azi_id == null,
    '2 v_evogps_trackere: 2 zile de legat, prima zi, utilajul ales de import (informativ), fără legătură azi')

  // 3. legarea (admin): reia zilele de legat ale perioadei pe utilajul legăturii, atomic
  r = await caAdmin(leaga(U(1), 'TRK A', 1, Z(9)))
  e(!r.err && nr(r.rows?.[0]?.r?.reluate) === 2 && r.rows[0].r.duplicat === false, `3 legarea reia cele 2 zile de legat (${r.msg || JSON.stringify(r.rows?.[0]?.r)})`)
  const t3 = await tel(db, `asset_id = 1 AND data >= ${Z(3)}`)
  e(t3.length === 2 && t3.every(x => x.raw_data.legatura_id != null && x.raw_data.primire_id != null), '3 zilele reluate sunt în telemetrie pe activul legăturii, cu legatura_id / primire_id')
  e((await primiri(db, 'TRK A')).every(x => x.stare === 'legat'), '3 primirile reluate sunt „legat”')
  e(nr((await trk(db, 'TRK A')).zile_de_legat) === 0 && nr((await trk(db, 'TRK A')).activ_azi_id) === 1, '3 v_evogps_trackere: nimic de legat, legătura de azi pe activul 1')
  // bord 100.000 (acum 10) + istoric legat 20 + 30 + reluate 40 + 15 = 100.105
  e(nr((await bord(db, 1)).valoare_curenta) === 100105 && nr((await bord(db, 1)).randuri_evogps_nesigure) === 0, '3 după legare se adună istoricul confirmat + zilele reluate (100.105)')

  // 4. idempotența: aceeași cheie + aceleași date = rezultatul de atunci; aceeași cheie + alte date = refuz
  r = await caAdmin(leaga(U(1), 'TRK A', 1, Z(9)))
  e(!r.err && r.rows[0].r.duplicat === true && nr(r.rows[0].r.legatura_id) === nr(t3[0].raw_data.legatura_id), '4 retrimiterea cu aceeași cheie întoarce aceeași legătură (duplicat)')
  r = await caAdmin(leaga(U(1), 'TRK A', 2, Z(9)))
  e(r.err === 'PT409' && /EVOGPS_CHEIE_REFOLOSITA/.test(r.msg), `4 aceeași cheie cu alt utilaj = refuz (${r.err})`)
  r = await caAdmin(leaga(U(1), 'TRK A', 1, Z(9), Z(1)))
  e(r.err === 'PT409' && /EVOGPS_CHEIE_REFOLOSITA/.test(r.msg), `4 aceeași cheie cu alt sfârșit de perioadă = refuz (${r.err})`)
  r = await caAdmin(leaga(U(1), 'TRK A', 1, Z(9), null, 'alta dovada'))
  e(r.err === 'PT409' && /EVOGPS_CHEIE_REFOLOSITA/.test(r.msg), `4 aceeași cheie cu altă dovadă = refuz (${r.err})`)
  r = await caRol(db, 'authenticated', leaga(U(1), 'TRK A', 1, Z(9)), OWNER)
  e(r.err === 'PT409' && /EVOGPS_CHEIE_REFOLOSITA/.test(r.msg), `4 aceeași cheie trimisă de alt utilizator = refuz, nu „duplicat” (${r.err})`)
  r = await caRol(db, 'authenticated', leaga(U(40), 'TRK C', 9, Z(9)), VIEWER)
  e(r.err === '42501', `4 fără drept (viewer pe Logistică) legarea e refuzată (${r.err})`)

  // 5. suprapunerile: același tracker / același activ în aceeași perioadă = refuz
  r = await caAdmin(leaga(U(2), 'TRK A', 6, Z(1)))
  e(r.err === 'PT409' && /SUPRAPUNERE_TRACKER/.test(r.msg), `5 același tracker pe alt utilaj în perioada deschisă = refuz (${r.err})`)
  r = await caAdmin(leaga(U(3), 'TRK B', 1, Z(1)))
  e(r.err === 'PT409' && /SUPRAPUNERE_ACTIV/.test(r.msg), `5 alt tracker pe același utilaj în aceeași perioadă = refuz (${r.err})`)
  const ex = await eroare(pg(db, `INSERT INTO public.logistica_evogps_legaturi (cheie, amprenta_cerere, tracker_id, asset_id, valabil_de_la, dovada, creata_de)
    SELECT '${U(99)}', md5('x'), k.id, 7, ${Z(1)}, 'ocolire', '${OWNER}' FROM public.logistica_evogps_trackere k WHERE k.nume = 'TRK A'`))
  e(/logistica_evogps_legaturi_tracker_excl/.test(ex || ''), `5 plasa din BD: EXCLUDE refuză suprapunerea și pe scrierea directă a proprietarului (${ex})`)

  // 6. importul unui tracker LEGAT cu alt utilaj ales de import → rândul ajunge pe activul legăturii
  r = await caImport(insEvo(randEvo(7, 1, { total: 25, nume: 'TRK A' })))
  e(!r.err && (await tel(db, `data = ${Z(1)} AND asset_id = 7`)).length === 0 && (await tel(db, `data = ${Z(1)} AND asset_id = 1`)).length === 1,
    `6 utilajul ales de import (7) e ignorat: rândul e pe activul legăturii (1) (${r.msg || ''})`)
  // 6b. retrimiterea identică = aceeași primire; o versiune nouă a zilei înlocuiește (upsert), vechea primire = „inlocuita”
  r = await caImport(upsertEvo(randEvo(7, 1, { total: 25, nume: 'TRK A' })))
  const ieri = await ziText(db, 1)
  const p6 = (await primiri(db, 'TRK A')).filter(x => x.zi === ieri)
  e(!r.err && p6.length === 1 && p6[0].stare === 'legat', `6b retrimiterea identică nu creează altă primire (${r.msg || JSON.stringify(p6)})`)
  r = await caImport(upsertEvo(randEvo(null, 1, { total: 26, nume: 'TRK A' })))
  const p6b = (await primiri(db, 'TRK A')).filter(x => x.zi === p6[0].zi)
  e(!r.err && p6b.map(x => x.stare).join(',') === 'inlocuita,legat' && (await tel(db, `data = ${Z(1)} AND asset_id = 1`))[0]?.km === 26,
    `6b versiunea nouă a zilei înlocuiește: telemetria = 26 km, vechea primire „inlocuita” (${r.msg || JSON.stringify(p6b)})`)

  // 7. nume comun în ACELAȘI import (două conținute ale aceleiași zile): ziua „nume_dublu”, nu contează la parcurs
  r = await caImport(insEvo(randEvo(null, 0, { total: 3, nume: 'TRK A' }), randEvo(null, 0, { total: 300, nume: 'TRK A' })))
  const p7 = await primiri(db, 'TRK A')
  const azi = await ziText(db, 0)
  e(!r.err && p7.filter(x => x.zi === azi).every(x => x.stare === 'nume_dublu') && p7.filter(x => x.zi === azi).length === 2,
    `7 două conținute ale aceleiași zile în același import = „nume_dublu” pe amândouă (${r.msg || ''})`)
  const sigurAzi = await val(db, `SELECT count(*) FROM public.logistica_telemetrie_zilnica t WHERE t.asset_id = 1 AND t.data = ${Z(0)}`)
  // primul rând al zilei a ajuns în telemetrie (scris înainte să se vadă dublura), dar nu se adună: rămâne 100.105 + 26 (ziua de ieri)
  e(nr(sigurAzi) === 1 && nr((await bord(db, 1)).valoare_curenta) === 100131 && nr((await bord(db, 1)).randuri_evogps_nesigure) === 1,
    `7 ziua cu nume dublu nu se adună (100.131, 1 rând nesigur) (${nr(sigurAzi)} / ${nr((await bord(db, 1)).valoare_curenta)})`)
  // conținut IDENTIC de două ori în același import pe un tracker nelegat: aceeași primire, nu e dublură
  r = await caImport(insEvo(randEvo(null, 4, { total: 8, nume: 'TRK C' }), randEvo(null, 4, { total: 8, nume: 'TRK C' })))
  const p7c = await primiri(db, 'TRK C')
  e(!r.err && p7c.length === 1 && p7c[0].stare === 'de_legat', `7 același conținut de două ori = o singură primire „de legat” (${r.msg || JSON.stringify(p7c)})`)

  // 8. nume comun în ISTORIC ('EXCAVATOR Z /' pe 2 și 3 acum 9 zile, conținut diferit) → legarea pe o perioadă care cuprinde ziua = refuz
  r = await caAdmin(leaga(U(4), 'EXCAVATOR Z /', 2, Z(20)))
  e(r.err === 'PT409' && /EVOGPS_NUME_COMUN/.test(r.msg), `8 numele comun în istoric = refuz (${r.err})`)
  const t8 = await trk(db, 'EXCAVATOR Z /')
  e(nr(t8?.zile_nume_comun) === 1 && t8?.ultima_zi_nume_comun === await ziText(db, 9), `8 v_evogps_trackere: 1 zi cu nume comun (acum 9 zile) (${t8?.zile_nume_comun} / ${t8?.ultima_zi_nume_comun})`)
  r = await caAdmin(leaga(U(5), 'EXCAVATOR Z /', 2, Z(8)))
  e(!r.err, `8 legarea de după ultima zi cu nume comun e permisă (${r.msg || ''})`)
  // activul 2: bord 50.000 (acum 10); rândul de acum 9 (nume comun, înaintea legăturii) nu se adună; cel de acum 5 (7 km) da → 50.007
  e(nr((await bord(db, 2)).valoare_curenta) === 50007 && nr((await bord(db, 3)).valoare_curenta) === 70000 && nr((await bord(db, 3)).randuri_evogps_nesigure) === 2,
    '8 doar zilele din perioada legăturii, pe activul legăturii, se adună (50.007); rândurile vechi ale numelui pe activul 3 (acum 9 și 4) nu contează (70.000, 2 nesigure)')
  // același conținut pe două active (un tracker importat de două ori) NU e nume comun
  e(nr((await trk(db, 'TRK DUP'))?.zile_nume_comun ?? 0) === 0 || (await trk(db, 'TRK DUP')) == null, '8 același conținut pe două active nu e nume comun')
  r = await caAdmin(leaga(U(6), 'TRK DUP', 4, Z(30)))
  e(!r.err, `8 trackerul importat de două ori identic se poate lega (${r.msg || ''})`)

  // 9. închiderea (trackerul mutat): zilele de după ultima zi redevin „de legat”; legarea pe alt activ de a doua zi le reia acolo
  const idA = nr(await val(db, `SELECT l.id FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id WHERE k.nume = 'TRK A' AND l.anulata_la IS NULL`))
  r = await caAdmin(inchide(idA, Z(0), Z(3)))
  e(r.err === 'PT409' && /SCHIMBATA/.test(r.msg), `9 CAS: sfârșitul citit greșit = refuz (${r.err})`)
  r = await caAdmin(inchide(idA, null, Z(3)))
  e(!r.err && nr(r.rows[0].r.zile_de_legat) === 2, `9 închiderea la acum 3 zile: zilele legate de după (acum 2 și 1) redevin „de legat” (${r.msg || JSON.stringify(r.rows?.[0]?.r)})`)
  e(nr((await trk(db, 'TRK A')).zile_de_legat) === 2, '9 v_evogps_trackere: 2 zile de legat după închidere')
  // telemetria rămâne pe 1 (istoric), dar nu mai contează: 100.000 + 20 + 30 + 40 (acum 3) = 100.090
  e(nr((await bord(db, 1)).valoare_curenta) === 100090, `9 zilele de după închidere nu se mai adună pe activul 1 (100.090 / ${nr((await bord(db, 1)).valoare_curenta)})`)
  // azi e zi cu nume dublu (pasul 7): o legare deschisă (care cuprinde azi) e refuzată; cea până ieri trece
  r = await caAdmin(leaga(U(7), 'TRK A', 6, Z(2)))
  e(r.err === 'PT409' && /EVOGPS_NUME_COMUN/.test(r.msg), `9 legarea deschisă care cuprinde ziua cu nume dublu (azi) = refuz (${r.err})`)
  r = await caAdmin(leaga(U(17), 'TRK A', 6, Z(2), Z(1)))
  e(!r.err && nr(r.rows[0].r.reluate) === 2 && (await tel(db, `asset_id = 6`)).length === 2, `9 legarea pe activul 6 (acum 2 → ieri) reia cele 2 zile acolo (${r.msg || ''})`)
  e((await trk(db, 'TRK A')).activ_azi_id == null && nr((await trk(db, 'TRK A')).zile_de_legat) === 0, '9 azi trackerul nu e legat (legătura lui 6 s-a terminat ieri), nimic de legat')
  // activul 6: bord 10.000 (acum 10) + 15 (acum 2) + 26 (ieri) = 10.041
  e(nr((await bord(db, 6)).zile_evogps) === 2 && nr((await bord(db, 6)).valoare_curenta) === 10041, `9 pe activul 6 se adună cele 2 zile reluate (10.041 / ${nr((await bord(db, 6)).valoare_curenta)})`)
  r = await caAdmin(inchide(idA, Z(3), Z(1)))
  e(r.err === 'PT400', `9 închiderea nu poate prelungi o legătură (${r.err})`)

  // 10. anularea (legătură greșită): toate zilele ei redevin „de legat”; telemetria rămâne, dar nu mai contează
  const id6 = nr(await val(db, `SELECT l.id FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id WHERE k.nume = 'TRK A' AND l.asset_id = 6`))
  r = await caAdmin(inchide(id6, Z(1), null, true, 'x'))
  e(r.err === 'PT400', `10 anularea fără motiv (min. 3 caractere) = refuz (${r.err})`)
  r = await caAdmin(inchide(id6, Z(1), null, true, 'tracker gresit'))
  e(!r.err && nr(r.rows[0].r.zile_de_legat) === 2, `10 anularea pune zilele înapoi „de legat” (${r.msg || ''})`)
  e(nr((await bord(db, 6)).zile_evogps) === 0, '10 rândurile scrise prin legătura anulată rămân în telemetrie, dar nu mai contează')
  r = await caAdmin(inchide(id6, Z(1), null, true, 'a doua oara'))
  e(r.err === 'PT409', `10 a doua anulare = refuz (${r.err})`)
  // după anulare, o versiune nouă a unei zile din perioada anulată NU mai ajunge pe activul 6 (legătura anulată nu contează în poartă)
  r = await caImport(upsertEvo(randEvo(6, 2, { total: 17, nume: 'TRK A' })))
  const z2 = await ziText(db, 2)
  e(!r.err && (await tel(db, `asset_id = 6 AND data = ${Z(2)}`))[0]?.km === 15 && (await primiri(db, 'TRK A')).filter(x => x.zi === z2 && x.stare === 'de_legat').map(x => x.km).join() === '17',
    `10 după anulare, ziua nouă a trackerului rămâne „de legat” (nu ajunge pe activul legăturii anulate) (${r.msg || ''})`)
  r = await caAdmin(leaga(U(8), 'TRK A', 8, Z(2), Z(1)))
  e(!r.err && nr(r.rows[0].r.reluate) === 2, `10 după anulare, alt activ poate primi trackerul pe aceeași perioadă (${r.msg || ''})`)

  // 10b (r1 P1-5): relegarea + o corectură ulterioară lasă două versiuni ale zilei pe două active (6 = vechea, 8 = nouă), dar NU e „nume comun”
  r = await caImport(upsertEvo(randEvo(null, 1, { total: 27, nume: 'TRK A' })))
  e(!r.err && (await tel(db, `asset_id = 8 AND data = ${Z(1)}`))[0]?.km === 27 && (await tel(db, `asset_id = 6 AND data = ${Z(1)}`))[0]?.km === 26,
    `10b corectura ajunge pe activul legăturii noi (8 = 27 km); rândul vechi rămâne pe 6 (${r.msg || ''})`)
  e(nr((await trk(db, 'TRK A')).zile_nume_comun) === 1, `10b relegarea + corectura nu fabrică „nume comun” (rămâne doar ziua dublă de azi) (${(await trk(db, 'TRK A')).zile_nume_comun})`)
  // 10c (r1 P1-2): UPDATE direct autorizat pe un rând legat = versiunea curentă a zilei în jurnal; anulare + relegare reia valoarea corectată
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 30 WHERE asset_id = 8 AND sursa = 'evogps' AND data = ${Z(1)}`)
  const zi1 = await ziText(db, 1)
  const curente = (await primiri(db, 'TRK A')).filter(x => x.zi === zi1 && (x.stare === 'legat' || x.stare === 'de_legat'))
  e(!r.err && curente.length === 1 && curente[0].km === 30 && curente[0].stare === 'legat', `10c UPDATE-ul direct devine SINGURA versiune curentă a zilei (${r.msg || JSON.stringify(curente)})`)
  const id8 = nr(await val(db, `SELECT l.id FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id WHERE k.nume = 'TRK A' AND l.asset_id = 8`))
  r = await caAdmin(inchide(id8, Z(1), null, true, 'proba corectura'))
  e(!r.err, `10c anularea legăturii pe 8 (${r.msg || ''})`)
  r = await caAdmin(leaga(U(9), 'TRK A', 9, Z(2), Z(1)))
  e(!r.err && (await tel(db, `asset_id = 9 AND data = ${Z(1)}`))[0]?.km === 30, `10c relegarea pe 9 reia valoarea CORECTATĂ (30 km), nu cea veche (${r.msg || JSON.stringify(await tel(db, 'asset_id = 9'))})`)
  // 10d (r1 P2-10): retrimiterea cererii INIȚIALE după ce legătura a fost închisă de altcineva = „duplicat”, nu „cheie refolosită”
  r = await caAdmin(leaga(U(1), 'TRK A', 1, Z(9)))
  e(!r.err && r.rows[0].r.duplicat === true, `10d retrimiterea identică după închiderea legăturii = duplicat (${r.err || ''} ${r.msg || ''})`)
  // 10e (r1 P1-1): un cont fără drept de import nu lasă nimic în jurnal (nici primire, nici tracker), nici pe tracker nelegat, nici pe legat
  const nPrim = nr(await val(db, 'SELECT count(*) FROM public.logistica_evogps_primiri')), nTrk = nr(await val(db, 'SELECT count(*) FROM public.logistica_evogps_trackere'))
  r = await caRol(db, 'authenticated', insEvo(randEvo(null, 3, { total: 5, nume: 'TRK INTRUS' })), VIEWER)
  const r2 = await caRol(db, 'authenticated', insEvo(randEvo(null, 3, { total: 5, nume: 'TRK DUP' })), VIEWER)
  e(r.err === '42501' && r2.err === '42501' && nr(await val(db, 'SELECT count(*) FROM public.logistica_evogps_primiri')) === nPrim
    && nr(await val(db, 'SELECT count(*) FROM public.logistica_evogps_trackere')) === nTrk, `10e viewer-ul nu poate importa și nu lasă primiri / trackere (${r.err} / ${r2.err})`)
  r = await caRol(db, 'authenticated', `UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 1 WHERE asset_id = 9 AND sursa = 'evogps'`, VIEWER)
  e(nr((await tel(db, `asset_id = 9 AND data = ${Z(1)}`))[0]?.km) === 30, `10e viewer-ul nu poate modifica rândurile (${r.err || 'fără rânduri vizibile'})`)
  // 10f: ziua cu nume dublu a unui tracker LEGAT: primul rând a ajuns pe activ, dar nu se mai poate modifica
  r = await caAdmin(leaga(U(41), 'TRK E', 11, Z(5)))
  r = await caImport(insEvo(randEvo(null, 4, { total: 3, nume: 'TRK E' }), randEvo(null, 4, { total: 4, nume: 'TRK E' })))
  e(!r.err && (await tel(db, `asset_id = 11 AND data = ${Z(4)}`)).length === 1, `10f nume dublu pe tracker legat: primul rând e pe activ (${r.msg || ''})`)
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 2 WHERE asset_id = 11 AND sursa = 'evogps' AND data = ${Z(4)}`)
  e(r.err === '23514' && /EVOGPS_ZI_NUME_DUBLU/.test(r.msg), `10f UPDATE pe ziua cu nume dublu = refuz (${r.err})`)
  // 10g (r2 P1-1): ziua / trackerul unui rând nu se schimbă prin UPDATE direct (jurnalul ar relua-o de două ori)
  const n9 = nr(await val(db, `SELECT count(*) FROM public.logistica_telemetrie_zilnica WHERE asset_id = 9 AND sursa = 'evogps'`))
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET data = ${Z(3)} WHERE asset_id = 9 AND sursa = 'evogps' AND data = ${Z(1)}`)
  e(r.err === '42501' && /EVOGPS_CHEIE_SCHIMBATA/.test(r.msg), `10g UPDATE care mută ziua = refuz (${r.err})`)
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET raw_data = raw_data || '{"evogps_name": "TRK G"}' WHERE asset_id = 9 AND sursa = 'evogps' AND data = ${Z(1)}`)
  e(r.err === '42501' && /EVOGPS_CHEIE_SCHIMBATA/.test(r.msg) && nr(await val(db, `SELECT count(*) FROM public.logistica_telemetrie_zilnica WHERE asset_id = 9 AND sursa = 'evogps'`)) === n9,
    `10g UPDATE care schimbă trackerul = refuz (${r.err})`)
  // 10h: calea legitimă — importul (upsert) peste un rând vechi al ALTUI nume pe utilajul legăturii, aceeași zi, trece
  r = await caAdmin(leaga(U(42), 'TRK G', 5, Z(9), Z(9)))
  r = await caImport(upsertEvo(randEvo(null, 9, { total: 6, nume: 'TRK G' })))
  const g9 = (await tel(db, `asset_id = 5 AND data = ${Z(9)}`))[0]
  e(!r.err && g9?.raw_data?.evogps_name === 'TRK G' && g9?.km === 6, `10h importul suprascrie rândul vechi al altui nume pe utilajul legăturii (${r.msg || JSON.stringify(g9)})`)
  // 10i (r3 P1-2): o scriere care NU ajunge în telemetrie (ON CONFLICT DO NOTHING / DO UPDATE … WHERE false) nu devine versiunea curentă
  r = await caImport(insEvo(randEvo(null, 9, { total: 7, nume: 'TRK G' })) + ' ON CONFLICT (asset_id, data, sursa) DO NOTHING')
  const r8 = await caImport(insEvo(randEvo(null, 9, { total: 8, nume: 'TRK G' })) + ' ON CONFLICT (asset_id, data, sursa) DO UPDATE SET total_km_zi = EXCLUDED.total_km_zi WHERE false')
  const pg9 = (await primiri(db, 'TRK G')).map(x => `${x.km}:${x.stare}`).join(',')
  e(!r.err && !r8.err && (await tel(db, `asset_id = 5 AND data = ${Z(9)}`))[0]?.km === 6 && pg9 === '6:legat,7:nescrisa,8:nescrisa',
    `10i scrierile neefectuate rămân „nescrisa”, versiunea curentă = cea din telemetrie (${r.msg || r8.msg || pg9})`)
  const idG = nr(await val(db, `SELECT l.id FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id WHERE k.nume = 'TRK G'`))
  r = await caAdmin(inchide(idG, Z(9), null, true, 'proba nescrisa'))
  r = await caAdmin(leaga(U(43), 'TRK G', 12, Z(9), Z(9)))
  e(!r.err && (await tel(db, `asset_id = 12 AND data = ${Z(9)}`))[0]?.km === 6, `10i relegarea reia versiunea SCRISĂ (6 km), nu pe cea nescrisă (${r.msg || JSON.stringify(await tel(db, 'asset_id = 12'))})`)

  // 11. UPDATE direct pe rânduri EvoGPS: fără legătură = refuz; cu legătură = rămâne pe activul legăturii; schimbarea sursei = refuz
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 1 WHERE asset_id = 3 AND sursa = 'evogps'`)
  e(r.err === '23514' && /EVOGPS_TRACKER_NELEGAT/.test(r.msg), `11 UPDATE pe un rând al unui tracker nelegat = refuz (${r.err})`)
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET asset_id = 9 WHERE asset_id = 1 AND sursa = 'evogps' AND data = ${Z(8)}`)
  e(!r.err && (await tel(db, `asset_id = 9 AND data = ${Z(8)}`)).length === 0, `11 mutarea unui rând legat pe alt activ e anulată de poartă (rămâne pe 1) (${r.msg || ''})`)
  r = await caImport(`UPDATE public.logistica_telemetrie_zilnica SET sursa = 'manual' WHERE asset_id = 1 AND sursa = 'evogps' AND data = ${Z(8)}`)
  e(r.err === '42501' && /EVOGPS_SURSA_SCHIMBATA/.test(r.msg), `11 schimbarea sursei dinspre evogps = refuz (${r.err})`)

  // 12. fără nume de tracker: păstrat în jurnal („fara_nume”), nescris; sursa 'manual' trece neatinsă; FleetLink neatins
  r = await caImport(insEvo(randEvo(10, 2, { total: 9 })))
  e(!r.err && (await tel(db, 'asset_id = 10')).length === 0 && nr(await val(db, `SELECT count(*) FROM public.logistica_evogps_primiri WHERE stare = 'fara_nume'`)) === 1,
    `12 rândul fără nume de tracker nu se scrie, rămâne „fara_nume” (${r.msg || ''})`)
  r = await caImport(`INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, total_km_zi, sursa) VALUES (10, ${Z(2)}, 9, 'manual')`)
  e(!r.err && nr(await val(db, `SELECT count(*) FROM public.logistica_telemetrie_zilnica WHERE asset_id = 10 AND sursa = 'manual'`)) === 1, `12 sursa 'manual' nu trece prin poartă (${r.msg || ''})`)
  r = await caImport(`INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (11, ${Z(2)}, 3600, 'fleetlink')`)
  e(r.err === '42501' && /FLEETLINK/.test(r.msg), `12 garda FleetLink rămâne activă (${r.err})`)

  // 13. calea funcției de mail (service_role, fără identitate): aceeași poartă
  r = await caRol(db, 'service_role', insEvo(randEvo(12, 2, { total: 4, nume: 'TRK SERVICE' })))
  e(!r.err && (await tel(db, `asset_id = 12 AND data = ${Z(2)}`)).length === 0 && (await primiri(db, 'TRK SERVICE')).length === 1, `13 service_role (funcția de mail) trece prin aceeași poartă (${r.msg || ''})`)

  // 14. paritatea JS (src/lib/evogpsLegare.js legaturaPentru) cu poarta din BD, pe toate legăturile și zilele de probă
  const leg = await pg(db, `SELECT l.id, k.nume AS tracker_nume, l.asset_id, l.valabil_de_la::text AS valabil_de_la, l.valabil_pana_la::text AS valabil_pana_la, l.anulata_la
    FROM public.logistica_evogps_legaturi l JOIN public.logistica_evogps_trackere k ON k.id = l.tracker_id`)
  const cazuri = await pg(db, `SELECT k.nume, d::date::text AS zi,
      (SELECT l.asset_id FROM public.logistica_evogps_legaturi l WHERE l.tracker_id = k.id AND l.anulata_la IS NULL AND l.valabil_de_la <= d::date
         AND (l.valabil_pana_la IS NULL OR d::date <= l.valabil_pana_la)) AS activ
    FROM public.logistica_evogps_trackere k, generate_series(${Z(35)}, ${Z(-2)}, interval '1 day') d`)
  const dif = cazuri.filter(c => (legaturaPentru(leg, c.nume, c.zi)?.asset_id ?? null) !== (c.activ ?? null))
  e(cazuri.length > 100 && dif.length === 0, `14 paritate JS / BD pe ${cazuri.length} perechi (tracker, zi) (${dif.length} diferențe)`)
  e(numeTracker('   ') === null && numeTracker('A  B') === 'A  B', '14 cheia JS = numele exact (fără normalizare), golul POSIX = fără nume')
  // 15 (r5 P2): „același conținut” în JS (continutZi, după rotunjirea coloanelor) = aceeași amprentă în BD după scrierea în tabel
  const baza = { data: '2026-12-01', ora_inceput: '07:00:00', ora_sfarsit: '16:00:00', timp_miscare_secunde: 100, timp_stationare_secunde: 50,
    timp_total_secunde: 150, total_km_zi: 10, km_sfarsit_zi: 1000, viteza_maxima_kmh: 60, consum_total_normat_l: 5, ore_motor_secunde: 3600 }
  const PER = [[{ total_km_zi: 1.231 }, { total_km_zi: 1.232 }], [{ total_km_zi: 1.005 }, { total_km_zi: 1.01 }], [{ total_km_zi: 1.004 }, { total_km_zi: 1.01 }],
    [{ km_sfarsit_zi: 99.995 }, { km_sfarsit_zi: 100 }], [{ consum_total_normat_l: 0.004 }, { consum_total_normat_l: 0 }], [{ viteza_maxima_kmh: 60 }, { viteza_maxima_kmh: 61 }],
    [{ ore_motor_secunde: 3600 }, { ore_motor_secunde: 3601 }], [{ ora_inceput: '07:01:32' }, { ora_inceput: '07:01:33' }],
    [{ total_km_zi: null }, { total_km_zi: 0 }], [{ total_km_zi: -2.345 }, { total_km_zi: -2.35 }], [{ km_sfarsit_zi: 1000.004 }, { km_sfarsit_zi: 1000 }]]
  // (coloanele integer nu primesc zecimale: PostgreSQL refuză „2.5” la scriere, deci nu există două variante care să devină egale acolo)
  await db.exec(`RESET ROLE; CREATE TEMP TABLE t_par (LIKE public.logistica_telemetrie_zilnica);`)
  const ampr = async o => { await db.exec('RESET ROLE; TRUNCATE t_par')
    await db.query(`INSERT INTO t_par SELECT * FROM jsonb_populate_record(NULL::t_par, $1::jsonb)`, [JSON.stringify({ ...baza, ...o, id: 1, asset_id: 1, sursa: 'evogps' })])
    return val(db, `SELECT public.fn_evogps_amprenta(to_jsonb(x)) FROM t_par x`) }
  const difPar = []
  for (const [a, b] of PER) {
    const js = continutZi({ ...baza, ...a }) === continutZi({ ...baza, ...b }), bd = (await ampr(a)) === (await ampr(b))
    if (js !== bd) difPar.push(`${JSON.stringify(a)}/${JSON.stringify(b)}: JS ${js}, BD ${bd}`)
  }
  e(difPar.length === 0, `15 paritate JS / BD „același conținut” pe ${PER.length} perechi (rotunjirea coloanelor) ${difPar.join('; ')}`)
  return abateri
}

let total = 0
async function sectiune(nume, fn) { if (!ruleaza(nume)) return; console.log(`\n[${nume}]`); total++; await fn() }

await sectiune('t0', async () => {
  const v1 = validator(join(ROOT, F_MIG)), v2 = validator(join(ROOT, F_REV))
  ok(v1.ok, `validatorul runnerului acceptă migrarea ${v1.ok ? '' : v1.out}`)
  ok(v2.ok, `validatorul runnerului acceptă revenirea ${v2.ok ? '' : v2.out}`)
  ok(!/MD5_(BORD_NOU|TRACKERE|FUNCTII)/.test(MIG + REV), 'constantele md5 sunt completate în migrare și revenire')
  const db = await bazaNoua(DATE)
  const m = await md5Obiecte(db)
  ok(m.bord === MD5_BORD_A, `baza de probă are 20270306a aplicată (md5 v_active_km_ore_bord ${m.bord})`)
  ok(MIG.includes(`= '${m.drept}'`), `scheletul reproduce fn_fleetlink_drept din 20270302a, cu md5-ul din migrare (${m.drept})`)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false }))), 'refuz fără marcajul runnerului')
  const db1 = await bazaNoua('', { cuA: false })
  ok(/lipsesc obiectele de baza/.test(await eroare(aplicaMig(db1))), 'refuz fără 20270306a')
  const db2 = await bazaNoua()
  await db2.exec(`CREATE OR REPLACE FUNCTION public.fn_fleetlink_drept(p_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$ SELECT p_uid IS NOT NULL $fn$;`)
  ok(/fn_fleetlink_drept nu e cea revizuita/.test(await eroare(aplicaMig(db2))), 'refuz când regula dreptului (fn_fleetlink_drept) e alta')
  const db3 = await bazaNoua()
  await db3.exec(`CREATE FUNCTION public.fn_x() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
    CREATE TRIGGER trg_x BEFORE INSERT ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION public.fn_x();`)
  ok(/trigger-ele de pe logistica_telemetrie_zilnica/.test(await eroare(aplicaMig(db3))), 'refuz când telemetria are alt trigger')
  const db4 = await bazaNoua()
  await db4.exec(`ALTER TABLE public.logistica_telemetrie_zilnica ADD COLUMN noua text;`)
  ok(/coloanele logistica_telemetrie_zilnica/.test(await eroare(aplicaMig(db4))), 'refuz când telemetria are o coloană în plus (reluarea n-ar scrie-o)')
  const db5 = await bazaNoua()
  await db5.exec(`ALTER TABLE public.logistica_telemetrie_zilnica DROP CONSTRAINT uq_telemetrie_asset_data_sursa;`)
  ok(/UNIQUE \(asset_id, data, sursa\)/.test(await eroare(aplicaMig(db5))), 'refuz fără UNIQUE (asset_id, data, sursa)')
  const db8 = await bazaNoua()
  await db8.exec(`CREATE OR REPLACE FUNCTION public.fn_telemetrie_fleetlink_garda() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$ BEGIN RETURN NEW; END $fn$;`)
  ok(/functiile trigger-elor de pe telemetrie/.test(await eroare(aplicaMig(db8))), 'refuz când corpul gărzii FleetLink e altul (L15)')
  const db9 = await bazaNoua()
  await db9.exec(`CREATE OR REPLACE FUNCTION public.fn_update_km_actuali_din_telemetrie() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ BEGIN RETURN NEW; END; $$;`)
  ok(/functiile trigger-elor de pe telemetrie/.test(await eroare(aplicaMig(db9))), 'refuz când funcția de ore a telemetriei e alta (L15)')
  const db10 = await bazaNoua()
  await db10.exec(`DROP POLICY logistica_telemetrie_insert_authorized ON public.logistica_telemetrie_zilnica;
    CREATE POLICY logistica_telemetrie_insert_authorized ON public.logistica_telemetrie_zilnica FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);`)
  ok(/politicile logistica_telemetrie_zilnica/.test(await eroare(aplicaMig(db10))), 'refuz când politica de import a telemetriei e alta (regula dreptului copiată în trigger)')
  const db11 = await bazaNoua(DATE + '\n' + insEvo(randEvo(1, 3, { total: 1, nume: 'TRK X' })).replace("'match_type', 'exact')", "'match_type', 'exact', 'legatura_id', 5)") + ';')
  ok(/istoricul EvoGPS are deja chei legatura_id/.test(await eroare(aplicaMig(db11))), 'refuz când istoricul are deja cheia legatura_id (ar ascunde dovezi de nume comun)')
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
  ok(dupa.acl === inainte.acl && dupa.opt === inainte.opt && dupa.acl_km === inainte.acl_km && dupa.km_ore === inainte.km_ore,
    'v_active_km_ore_bord / v_active_km_ore: drepturi, opțiuni, definiția dependentului neschimbate')
  for (const t of ['logistica_evogps_trackere', 'logistica_evogps_legaturi', 'logistica_evogps_primiri', 'v_evogps_trackere']) {
    ok((await caRol(db, 'anon', `SELECT 1 FROM public.${t} LIMIT 1`)).err === '42501', `anon nu citește ${t}`)
    const r = await caRol(db, 'authenticated', `SELECT count(*)::int AS n FROM public.${t}`, VIEWER)
    ok(!r.err, `authenticated (viewer) citește ${t}`)
  }
  const sc = [
    [`INSERT INTO public.logistica_evogps_trackere (nume) VALUES ('X')`, 'trackere INSERT'],
    [`INSERT INTO public.logistica_evogps_legaturi (cheie, tracker_id, asset_id, valabil_de_la, dovada, creata_de) VALUES ('${U(50)}', 1, 1, now()::date, 'abc', '${OWNER}')`, 'legături INSERT'],
    [`UPDATE public.logistica_evogps_legaturi SET asset_id = 2`, 'legături UPDATE'],
    [`DELETE FROM public.logistica_evogps_primiri`, 'primiri DELETE'],
    [`INSERT INTO public.logistica_evogps_primiri (tracker_id, data, amprenta, randul, stare, ultim_import_tx) VALUES (NULL, now()::date, md5('x'), '{}', 'fara_nume', 1)`, 'primiri INSERT'],
  ]
  for (const [sql, et] of sc) {
    const r = await caRol(db, 'authenticated', sql, OWNER)
    ok(r.err === '42501', `scrierea directă refuzată chiar și pentru owner (${et}: ${r.err})`)
  }
  const rv = await caRol(db, 'authenticated', leaga(U(60), 'TRK A', 1, Z(5)), VIEWER)
  ok(rv.err === '42501' && /EVOGPS_FARA_DREPT/.test(rv.msg), `viewer-ul (fără admin pe Logistică) nu poate lega (${rv.err})`)
  const ri = await caRol(db, 'authenticated', leaga(U(61), 'TRK A', 1, Z(5)), IMPORT)
  ok(ri.err === '42501', `rolul admin_logistica FĂRĂ intrare explicită în user_module_access nu poate lega (acces dual) (${ri.err})`)
  const rn = await caRol(db, 'authenticated', leaga(U(62), 'TRK A', 1, Z(5)), null)
  ok(rn.err === '42501', `fără identitate (auth.uid() NULL) = refuz (${rn.err})`)
  const rs = await caRol(db, 'service_role', leaga(U(63), 'TRK A', 1, Z(5)))
  ok(rs.err === '42501', `service_role nu are EXECUTE pe RPC-ul de legare (${rs.err})`)
  const ra = await caRol(db, 'anon', leaga(U(64), 'TRK A', 1, Z(5)))
  ok(ra.err === '42501', `anon nu are EXECUTE (${ra.err})`)
  const ro = await caRol(db, 'authenticated', leaga(U(65), 'TRK A', 1, Z(5)), OWNER)
  ok(!ro.err, `owner-ul poate lega (${ro.msg || ''})`)
  ok(await val(db, `SELECT creata_de::text FROM public.logistica_evogps_legaturi WHERE cheie = '${U(65)}'`) === OWNER, 'autorul legăturii = auth.uid() (nu un parametru)')
  ok(await val(db, `SELECT has_function_privilege('authenticated', 'public.fn_telemetrie_evogps_legare()', 'EXECUTE')`) === false, 'funcția porții nu e executabilă de clienți')
})

await sectiune('t2', async () => {
  const db = await bazaNoua(DATE)
  await aplicaMig(db)
  await verificaComportament(db)
})

await sectiune('t3', async () => {
  const db = await bazaNoua(DATE)
  const inainte = await stareCatalog(db)
  ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(db))), 'revenirea fără migrare e refuzată')
  await aplicaMig(db)
  await db.exec(`RESET ROLE; CREATE VIEW public.v_strain WITH (security_invoker = on) AS SELECT nume FROM public.logistica_evogps_trackere;`)
  ok(/alti dependenti/.test(await eroare(revino(db))), 'revenirea refuză când un alt view depinde de tabelele noi')
  await db.exec(`RESET ROLE; DROP VIEW public.v_strain;`)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false }))), 'revenirea refuză fără marcaj')
  await revino(db)
  const dupa = await stareCatalog(db)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte), `aplicare → revenire = catalogul identic (view, ACL, comentariu, trigger-e, indexuri, obiecte) ${JSON.stringify(dupa) === JSON.stringify(inainte) ? '' : JSON.stringify([inainte, dupa])}`)
  await aplicaMig(db)
  ok(true, 'reaplicarea după revenire merge')
  // cu date (o primire de la un import) = refuz
  await caRol(db, 'service_role', insEvo(randEvo(1, 2, { total: 4, nume: 'TRK R' })))
  ok(/date noi/.test(await eroare(revino(db))), 'revenirea refuză când există primiri (zilele „de legat” s-ar pierde)')
  ok(nr(await val(db, `SELECT count(*) FROM public.logistica_evogps_primiri`)) === 1, 'refuzul nu a schimbat nimic (primirea e acolo)')
})

await sectiune('t4', async () => {
  const MUT = [
    ['poarta ignoră anularea', 'WHERE l.tracker_id = v_tid AND l.anulata_la IS NULL AND l.valabil_de_la <= NEW.data', 'WHERE l.tracker_id = v_tid AND l.valabil_de_la <= NEW.data'],
    ['poarta fără sfârșitul perioadei', "AND (l.valabil_pana_la IS NULL OR NEW.data <= l.valabil_pana_la);\n  END IF;", "AND true;\n  END IF;"],
    ['poarta păstrează utilajul importului', 'NEW.asset_id := v_activ;                     -- utilajul LEGĂTURII, orice ar fi ales importul', 'NEW.asset_id := coalesce(NEW.asset_id, v_activ);'],
    ['trackerul nelegat se scrie totuși', "SET stare = 'de_legat', legatura_id = NULL WHERE q.id = v_pid;\n    RETURN NULL;", "SET stare = 'de_legat', legatura_id = NULL WHERE q.id = v_pid;\n    RETURN NEW;"],
    ['fără detectarea dublurii în același import', "(q.stare = 'nume_dublu' OR (q.ultim_import_tx = v_tx AND q.stare <> 'inlocuita'))", "(q.stare = 'nume_dublu')"],
    ['UPDATE fără legătură permis', "    IF v_leg IS NULL THEN\n      RAISE EXCEPTION 'EVOGPS_TRACKER_NELEGAT'", "    IF false THEN\n      RAISE EXCEPTION 'EVOGPS_TRACKER_NELEGAT'"],
    ['schimbarea sursei permisă', "IF TG_OP = 'UPDATE' AND (OLD.sursa = 'evogps') IS DISTINCT FROM (NEW.sursa = 'evogps') THEN", "IF false THEN"],
    ['legarea fără drept', 'IF public.fn_fleetlink_drept(v_uid) IS NOT TRUE THEN\n    RAISE EXCEPTION \'EVOGPS_FARA_DREPT\' USING ERRCODE = \'42501\', HINT = \'Doar owner-ul sau un administrator al Logisticii leagă trackerele.\';\n  END IF;\n  IF p_cheie IS NULL', 'IF p_cheie IS NULL'],
    ['legarea nu verifică numele comun', 'IF v_amb IS NOT NULL THEN', 'IF false THEN'],
    ['zilele ambigue fără compararea conținutului', 'AND public.fn_evogps_amprenta(to_jsonb(t1)) IS DISTINCT FROM public.fn_evogps_amprenta(to_jsonb(t2))) z', ') z'],
    // (ordinea ultima_primire DESC din reluare e doar departajare: poarta lasă cel mult o primire „de_legat” pe zi — versiunile vechi devin
    // „inlocuita” — deci mutantul „prima primire” e echivalent și nu e în listă)
    ['reluarea lipsește', "     ORDER BY p.data, p.ultima_primire DESC, p.id DESC\n  LOOP", "       AND false\n     ORDER BY p.data, p.ultima_primire DESC, p.id DESC\n  LOOP"],
    ['idempotența ignoră datele (doar cheia)', 'IF v_l.amprenta_cerere = v_cerere THEN', 'IF true THEN'],
    ['fără verificarea suprapunerii pe activ (doar EXCLUDE)', "IF EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi l WHERE l.anulata_la IS NULL AND l.asset_id = p_asset_id", "IF false AND EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi l WHERE l.anulata_la IS NULL AND l.asset_id = p_asset_id"],
    ['închiderea fără CAS', 'IF v_l.anulata_la IS NOT NULL OR v_l.valabil_pana_la IS DISTINCT FROM p_pana_la_citit THEN', 'IF v_l.anulata_la IS NOT NULL THEN'],
    ['închiderea nu eliberează zilele', "WHERE p.legatura_id = v_l.id AND p.stare = 'legat' AND p.data > p_pana_la;", "WHERE false;"],
    ['anularea nu eliberează zilele', "UPDATE public.logistica_evogps_primiri p SET stare = 'de_legat', legatura_id = NULL WHERE p.legatura_id = v_l.id AND p.stare = 'legat';\n  ELSE", "PERFORM 1;\n  ELSE"],
    ['citirea „sigur” fără legătură (orice rând)', 'AND l.asset_id = t.asset_id AND k.nume = (t.raw_data', 'AND k.nume = (t.raw_data'],
    ['citirea „sigur” ignoră ziua dublă', "WHERE q.stare = 'nume_dublu' AND q.data = t.data AND k2.nume", "WHERE false AND q.data = t.data AND k2.nume"],
    ['citirea „sigur” ignoră perioada', 'AND l.valabil_de_la <= t.data AND (l.valabil_pana_la IS NULL OR t.data <= l.valabil_pana_la))', ')'],
    ['citirea „sigur” acceptă legături anulate', 'WHERE l.anulata_la IS NULL AND l.asset_id = t.asset_id', 'WHERE l.asset_id = t.asset_id'],
    ['UPDATE-ul poate muta ziua (r2 P1-1)', 'IF NEW.data IS DISTINCT FROM OLD.data\n       OR ((CASE', 'IF false\n       OR ((CASE'],
    ['UPDATE-ul poate schimba trackerul (r2 P1-1)', 'IS DISTINCT FROM v_nume\n           AND NOT EXISTS', 'IS DISTINCT FROM v_nume\n           AND false AND NOT EXISTS'],
    ['upsert-ul peste rândul altui nume refuzat (calea legitimă)', "AND q.ultim_import_tx = v_tx AND q.stare = 'nescrisa' AND q.legatura_id IS NOT DISTINCT FROM v_leg)) THEN", "AND false)) THEN"],
    ['versiunile vechi nu se înlocuiesc la confirmare (r1 P1-2)', "AND q.stare IN ('legat', 'de_legat', 'nescrisa');\n  UPDATE public.logistica_evogps_primiri q SET stare = 'legat'", "AND false;\n  UPDATE public.logistica_evogps_primiri q SET stare = 'legat'"],
    ['„legat” pus înaintea scrierii (r3 P1-2)', "SET stare = CASE WHEN q.stare = 'legat' AND q.legatura_id = v_leg THEN 'legat' ELSE 'nescrisa' END, legatura_id = v_leg", "SET stare = 'legat', legatura_id = v_leg"],
    ['dreptul de import ignorat (r1 P1-1)', "AND current_user NOT IN ('postgres', 'service_role')", 'AND false'],
    ['istoricul scris prin poartă tratat ca dovadă de nume comun (r1 P1-5)', "AND (t1.raw_data ->> 'legatura_id') IS NULL AND (t2.raw_data ->> 'legatura_id') IS NULL", 'AND true'],
    ['idempotența fără autor (r1 P2-10)', 'p_pana_la, p_dovada, v_uid)::text);', 'p_pana_la, p_dovada)::text);'],
    ['view-ul fără zilele de legat', "count(DISTINCT p.data) FILTER (WHERE p.stare = 'de_legat') AS zile_de_legat", "0::bigint AS zile_de_legat"],
  ]
  // md5-urile corecte (pentru rescrierea postcondițiilor pe textul mutat)
  const m0 = await (async () => { const d = await bazaNoua(); await aplicaMig(d, FARA_POST(MIG)); return md5Obiecte(d) })()
  for (const [nume, din, in_] of MUT) {
    const n = MIG.split(din).length - 1
    if (n !== 1) { ok(false, `mutantul „${nume}”: textul de înlocuit apare de ${n} ori (trebuie exact o dată)`); continue }
    const mutat = MIG.replace(din, in_)
    const dbm = await bazaNoua()
    const errPre = await eroare(aplicaMig(dbm, FARA_POST(mutat)))
    if (errPre) { ok(false, `mutantul „${nume}” e SQL invalid (nu se numără ca prins): ${errPre}`); continue }
    const mm = await md5Obiecte(dbm)
    const cuPost = mutat.replace(m0.bord, mm.bord).replace(m0.trackere, mm.trackere).replace(m0.functii, mm.functii)
    const db = await bazaNoua(DATE)
    const err = await eroare(aplicaMig(db, cuPost))
    if (err) { ok(false, `mutantul „${nume}” nu s-a putut aplica (invalid, nu prins): ${err}`); continue }
    let abateri
    abateri = []
    // o excepție DUPĂ cel puțin o abatere înregistrată = mutantul a fost deja prins de comportament; fără abateri = infrastructură, nu prins
    try { await verificaComportament(db, { tacut: true, abateri }) } catch (e) { if (!abateri.length) { ok(false, `mutantul „${nume}”: eroare de infrastructură (nu se numără ca prins): ${e.message}`); continue } }
    ok(abateri.length > 0, `mutantul „${nume}” prins de comportament (${abateri.length}: ${abateri[0] || ''})`)
  }
})

console.log(`\n${esec ? 'ESEC' : 'OK'}: ${nrOk} verificări trecute, ${esec} picate (${total} secțiuni)`)
process.exit(esec ? 1 : 0)
