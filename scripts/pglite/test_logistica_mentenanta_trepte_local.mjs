// Proba LOCALĂ a migrării 20270302c (Logistică: service pe TREPTE) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge nicio bază reală.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), apoi scheletul
// supabase/tests/20270302c_logistica_mentenanta_trepte_schelet.sql (view-urile și funcția de drept cu textul EXACT din dump / extrase).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului; md5 al view-urilor vechi = constantele din migrare; refuzurile migrării; lock-ul de preflight doar pe view; aplicarea;
//       a doua aplicare refuzată; md5 al view-ului nou = constanta din revenire
//   t1  drepturile (RPC-uri, tabele, view-uri, funcții interne), GATE 0e, gărzile șablonului, fișa cu service pe trepte nu se mai șterge
//   t2  calculul: treapta țintă, eticheta (scara 500 / 1000 / 1500 = 500 / …), operațiile așteptate (inclusiv treptele sărite), nivelurile,
//       alertele (un rând pe utilaj, filtrul în cele 3 CTE vechi, „fără bază” fără alertă), declarația tehnică
//   t3  service-ul: propunere → finalizare (fișa, intrările, evidența prin ID), restanțe, idempotență, CAS, refuzuri, rodaj, doar restanțe,
//       asignarea (CAS, înlocuire, doar rodaj, scoatere)
//   t4  revenirea: refuz cu date / view schimbat / fără migrare; aplicare → revenire → stare identică → reaplicare
//   t5  MUTANȚI ai migrării (fiecare TREBUIE prins: de comportament sau de postcondiții)
// Concurența reală (două sesiuni pe același utilaj) nu se poate în PGlite (o conexiune): scripts/probe/proba_20270302c_mentenanta_trepte.sh (pe clonă).
// Rulare (din rădăcina repo-ului; python3 în PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_mentenanta_trepte_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270302c_logistica_mentenanta_trepte', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MD5_VECHI = '23e99915a1f99c1356e70260d041d10a', MD5_KM_ORE = '2ed497be75fd2d1f74200f0d693bfbdc', MD5_DECLARATIE = '8f6ccc095813657bf4345b5474b94ed4'
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

// ── baza: postgres NOSUPERUSER (oid 10 redenumit supabase_admin, ca pe Supabase), rolurile API, auth.uid() din claim-ul sub ──
const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']

const U = { owner: '00000000-0000-4000-8000-000000000001', editor: '00000000-0000-4000-8000-000000000002', mecanic: '00000000-0000-4000-8000-000000000003',
  viewer: '00000000-0000-4000-8000-000000000004', altModul: '00000000-0000-4000-8000-000000000005', faraProfil: '00000000-0000-4000-8000-000000000006' }
// utilajele: 101 plan cu bază 1000 (ore 1200), 102 plan fără bază, 103 fără plan cu alertă veche pe ore, 104 plan cu bază + alertă veche (trebuie să dispară),
// 105 vândut cu plan depășit (fără alertă), 106 plan cu bază dar fără ore cunoscute, 107 / 108 pentru fluxuri izolate
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T', false), ('${U.mecanic}', 'MECANIC_T', false),
  ('${U.viewer}', 'VIEWER_T', false), ('${U.altModul}', 'ALT_MODUL_T', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.editor}', 'logistica', 'editor'), ('${U.mecanic}', 'logistica.service', 'editor'),
  ('${U.viewer}', 'logistica', 'viewer'), ('${U.altModul}', 'magazie', 'admin');
INSERT INTO public.logistica_categorii (id, tip, subcategorie) VALUES (1, 'Utilaj', 'Excavator senile');
INSERT INTO public.logistica_active (id, cod_intern, nr_inmatriculare, categorie_id, marca, model, ore_functionare_actuale, vandut) VALUES
  (101, 'T-EX1', NULL, 1, 'MARCA_T', 'EX1', 1200, false), (102, 'T-EX2', NULL, 1, 'MARCA_T', 'EX2', 3300, false), (103, 'T-EX3', NULL, 1, 'MARCA_T', 'EX3', 900, false),
  (104, 'T-EX4', NULL, 1, 'MARCA_T', 'EX4', 1480, false), (105, 'T-EX5', NULL, 1, 'MARCA_T', 'EX5', 9000, true), (106, 'T-EX6', NULL, 1, 'MARCA_T', 'EX6', NULL, false),
  (107, 'T-EX7', NULL, 1, 'MARCA_T', 'EX7', 480, false), (108, 'T-EX8', NULL, 1, 'MARCA_T', 'EX8', 2600, false);
SELECT setval('public.logistica_active_id_seq', 500);
-- alertele vechi pe fișe (urmatoarea_ore): 103 (fără plan) și 104 (cu plan pe trepte → iese din alertele vechi)
INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status, urmatoarea_ore) VALUES (103, DATE '2026-10-01', 'fisa veche', 'mentenanta', 'finalizat', 950),
  (104, DATE '2026-10-01', 'fisa veche', 'mentenanta', 'finalizat', 1500), (102, DATE '2026-10-01', 'fisa veche', 'mentenanta', 'finalizat', 3350);
INSERT INTO public.logistica_service_itemi_preset (id, grupa, denumire, aplicabil_pt, cantitate_default, ordine) VALUES
  (1, '1. Mentenanță Periodică', 'Ulei motor', 'Utilaj', '25 L', 1), (2, '1. Mentenanță Periodică', 'Filtru ulei motor', 'Utilaj', '1 buc', 2),
  (3, '1. Mentenanță Periodică', 'Filtru hidraulic retur', 'Utilaj', NULL, 3), (4, '1. Mentenanță Periodică', 'Ulei reductor rotire', 'Utilaj', NULL, 4),
  (5, '1. Mentenanță Periodică', 'Ulei reductor marș stânga', 'Utilaj', NULL, 5), (6, '1. Mentenanță Periodică', 'Filtru aer', 'Utilaj', NULL, 6),
  (7, '1. Mentenanță Periodică', 'Ulei hidraulic', 'Utilaj', NULL, 7), (8, '1. Mentenanță Periodică', 'Ulei reductor marș dreapta', 'Utilaj', NULL, 8),
  (9, '2. Altele', 'Preset fara sablon', 'Toate', NULL, 9);
SELECT setval('public.logistica_service_itemi_preset_id_seq', 100);`
// șablonul (calea „seed”: scris de postgres după migrare)
const SABLON = `
INSERT INTO public.logistica_ment_sabloane (clasa, nume, versiune, stare, pas_ore, sursa) VALUES ('Utilaj pe senile', 'SABLON_T', 1, 'orientativ', 500, 'proba');
INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore, cantitate, ordine) SELECT s.id, v.p, v.t, v.i, v.c, v.o
  FROM public.logistica_ment_sabloane s, (VALUES (1, 'ciclic', 500, '25 L', 10), (2, 'ciclic', 500, NULL, 11), (3, 'ciclic', 1000, NULL, 20), (4, 'ciclic', 1000, NULL, 21),
    (5, 'ciclic', 1000, NULL, 22), (6, 'ciclic', 2000, NULL, 30), (7, 'ciclic', 5000, NULL, 40), (5, 'o_singura_data', 250, NULL, 50), (8, 'o_singura_data', 250, NULL, 51))
    v(p, t, i, c, o) WHERE s.nume = 'SABLON_T';`
// operațiile șablonului, independent de SQL (L25): ciclice (preset → interval) și rodaj
const CICLIC = { 1: 500, 2: 500, 3: 1000, 4: 1000, 5: 1000, 6: 2000, 7: 5000 }
const RODAJ = { 5: 250, 8: 250 }
const etichetaJS = h => Math.max(0, ...Object.values(CICLIC).filter(i => h > 0 && h % i === 0)) || null
const asteptateTreapta = (baza, h) => Object.entries(CICLIC).filter(([, i]) => Math.floor(h / i) > Math.floor(baza / i)).map(([p]) => Number(p)).sort((a, b) => a - b)
const tintaJS = (pas, baza, ore) => baza + pas * Math.max(1, Math.floor((ore + 50 - baza) / pas))

async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  await db.exec(DATE)
  return db
}
async function caRunner(db, nume, text, { marcaj = true, final = 'COMMIT' } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec(final)
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => (await db.query(sql, p)).rows[0]
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
const pg = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }

async function caRol(db, rol, uid, sql, params, { tz } = {}) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};${tz ? ` SET LOCAL timezone = '${tz}';` : ''}`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message, detail: e.detail, hint: e.hint } }
}
const SEMN_F = 'public.fn_ment_service_finalizeaza($1::uuid, $2::integer, $3::integer, $4::integer, $5::integer, $6::date, $7::jsonb, $8::text)'
const SEMN_A = 'public.fn_ment_asignare_salveaza($1::integer, $2::bigint, $3::integer, $4::text, $5::integer, $6::integer)'
const SEMN_P = 'public.fn_ment_propunere($1::integer, $2::integer)'
const rez = r => r.err ? r : r.rows[0].r
async function propunere(db, activ, ore, o = {}) { return rez(await caRol(db, o.rol || 'authenticated', o.uid === undefined ? U.mecanic : o.uid, `SELECT ${SEMN_P} AS r`, [activ, ore], o)) }
async function asigneaza(db, p, o = {}) {
  return rez(await caRol(db, o.rol || 'authenticated', o.uid === undefined ? U.editor : o.uid, `SELECT ${SEMN_A} AS r`,
    [p.activ ?? null, p.sablon ?? null, p.baza ?? null, p.sursa ?? null, p.rodaj ?? null, p.versiune ?? null], o))
}
async function finalizeaza(db, p, o = {}) {
  return rez(await caRol(db, o.rol || 'authenticated', o.uid === undefined ? U.mecanic : o.uid, `SELECT ${SEMN_F} AS r`,
    [p.cheie === undefined ? randomUUID() : p.cheie, p.activ ?? null, p.versiune ?? null, p.treapta ?? null, p.ore ?? null, p.data === undefined ? AZI : p.data,
     p.linii === undefined ? null : JSON.stringify(p.linii), p.obs ?? null], o))
}
const ziuaRO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const plusZile = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const AZI = ziuaRO()
const sablonId = db => val(db, "SELECT id FROM public.logistica_ment_sabloane WHERE nume = 'SABLON_T'")
const stare = async (db, activ) => (await caRol(db, 'authenticated', U.viewer, 'SELECT * FROM public.v_ment_trepte_stare WHERE activ_id = $1', [activ])).rows?.[0]
const alerte = async (db, activ) => (await caRol(db, 'authenticated', U.viewer, 'SELECT * FROM public.v_logistica_alerte_globale WHERE asset_id = $1 ORDER BY tip', [activ])).rows || []
const versiune = async (db, activ) => Number(await val(db, 'SELECT versiune FROM public.logistica_ment_asignari WHERE activ_id = $1 AND activa', [activ]))
const linii = ids => ids.map(p => ({ preset_id: p, cantitate: null }))
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'view', (SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) || '/' || md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true))),
  'date', (SELECT count(*)::text FROM public.logistica_service_fise) || '/' || (SELECT count(*)::text FROM public.logistica_service_intrari)) AS s`)).s
const md5View = db => val(db, `SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) AS m`)
const MD5_NOU_REV = (REV.match(/IS DISTINCT FROM '([0-9a-f]{32})'\n     OR NOT EXISTS/) || [])[1]

// ══ comportamentul (grupuri, ca mutanții să poată ținti); întoarce lista abaterilor ══════════════════════════════════════════
async function verifica(db, { doar } = {}) {
  const ab = []
  const vrea = g => !doar || doar.includes(g)
  const cere = (c, m) => { if (!c) ab.push(m) }
  const refuz = (r, sqlstate, cod) => r && r.err === sqlstate && (!cod || r.msg === cod)
  if (!(await sablonId(db))) { await db.exec('RESET ROLE'); await db.exec(SABLON) }
  const S = Number(await sablonId(db))
  // planurile de bază ale probei (idempotent: doar dacă lipsesc)
  const plan = async (activ, baza, sursa = 'fisa de proba', rodaj = null) => {
    if (await val(db, 'SELECT count(*)::int FROM public.logistica_ment_asignari WHERE activ_id = $1 AND activa', [activ])) return
    const r = await asigneaza(db, { activ, sablon: S, baza, sursa: baza == null ? null : sursa, rodaj })
    cere(r.ok === true, `plan ${activ}: ${JSON.stringify(r)}`)
  }
  await plan(101, 1000); await plan(102, null); await plan(104, 1000); await plan(105, 1000); await plan(106, 1000)

  if (vrea('drepturi')) {
    const p = { activ: 101, versiune: await versiune(db, 101), treapta: 1500, ore: 1460, linii: linii([1]) }
    for (const [et, o] of [['anon', { rol: 'anon', uid: null }], ['service_role', { rol: 'service_role', uid: null }]]) {
      cere(refuz(await finalizeaza(db, p, o), '42501'), `drepturi: ${et} cheamă finalizarea`)
      cere(refuz(await asigneaza(db, { activ: 107, sablon: S, baza: 0, sursa: 'utilaj nou' }, o), '42501'), `drepturi: ${et} cheamă asignarea`)
      cere(refuz(await propunere(db, 101, 1200, o), '42501'), `drepturi: ${et} cheamă propunerea`)
    }
    for (const [et, uid] of [['viewer logistica', U.viewer], ['admin pe alt modul', U.altModul], ['cont fără profil', U.faraProfil], ['fără identitate', null]]) {
      cere(refuz(await finalizeaza(db, p, { uid }), '42501'), `drepturi: ${et} finalizează`)
      cere(refuz(await asigneaza(db, { activ: 107, sablon: S, baza: 0, sursa: 'utilaj nou' }, { uid }), '42501'), `drepturi: ${et} asignează`)
    }
    // mecanicul (logistica.service) face service, dar NU pune baza unui utilaj (afirmație despre istoric: logistica / logistica.active)
    cere(refuz(await asigneaza(db, { activ: 107, sablon: S, baza: 0, sursa: 'utilaj nou' }, { uid: U.mecanic }), '42501'), 'drepturi: mecanicul pune baza')
    const pr = await propunere(db, 101, 1200)
    cere(pr && pr.asignare_id > 0, `drepturi: mecanicul cere propunerea → ${JSON.stringify(pr)}`)
    for (const sql of ['INSERT INTO public.logistica_ment_sabloane (clasa, nume, versiune, pas_ore) VALUES (\'x x\', \'y y\', 9, 500)',
      'UPDATE public.logistica_ment_asignari SET baza_treapta_ore = 0', 'DELETE FROM public.logistica_ment_efectuari', 'UPDATE public.logistica_ment_sablon_linii SET interval_ore = 500',
      'INSERT INTO public.logistica_ment_servicii (cheie) VALUES (gen_random_uuid())', 'SELECT public.fn_ment_poate_service()']) {
      const r = await caRol(db, 'authenticated', U.owner, sql)
      cere(refuz(r, '42501'), `drepturi: authenticated (owner-ul aplicației) direct: ${sql.slice(0, 60)} → ${r.err || 'TRECE'}`)
    }
    for (const t of ['logistica_ment_sabloane', 'logistica_ment_asignari', 'v_ment_trepte_stare']) {
      cere(!(await caRol(db, 'authenticated', U.viewer, `SELECT count(*) FROM public.${t}`)).err, `drepturi: authenticated citește ${t}`)
      cere(refuz(await caRol(db, 'anon', null, `SELECT count(*) FROM public.${t}`), '42501'), `drepturi: anon citește ${t}`)
    }
    cere(!(await caRol(db, 'service_role', null, 'SELECT count(*) FROM public.v_logistica_alerte_globale')).err, 'drepturi: service_role (pagina QR) citește alertele')
    cere(!(await caRol(db, 'authenticated', U.viewer, 'SELECT count(*) FROM public.v_declaratie_tehnica_status')).err, 'drepturi: authenticated citește declarația tehnică')
  }
  if (vrea('sablon')) {
    // gărzile șablonului: interval ciclic ne-multiplu de pas, ștergere, stare înapoi, linii pe șablon confirmat
    const e1 = await eroare(pg(db, 'INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore) VALUES ($1, 9, \'ciclic\', 750)', [S]))
    cere(/INTERVAL_NU_E_TREAPTA/.test(e1 || ''), `sablon: interval 750 pe pas 500 → ${e1 || 'TRECE'}`)
    const e1b = await eroare(pg(db, 'INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore) VALUES ($1, 9, \'o_singura_data\', 250)', [S]))
    cere(e1b === null, `sablon: o singură dată la 250 h (nu cere multiplu de pas) → ${e1b || 'ok'}`)
    if (e1b === null) await pg(db, 'DELETE FROM public.logistica_ment_sablon_linii WHERE sablon_id = $1 AND preset_id = 9', [S])
    cere(/SABLON_NU_SE_STERGE/.test(await eroare(pg(db, 'DELETE FROM public.logistica_ment_sabloane WHERE id = $1', [S])) || ''), 'sablon: ștergerea refuzată')
    cere(/SABLON_IMUABIL/.test(await eroare(pg(db, 'UPDATE public.logistica_ment_sabloane SET pas_ore = 250 WHERE id = $1', [S])) || ''), 'sablon: pasul nu se schimbă')
    const s2 = Number(await val(db, "INSERT INTO public.logistica_ment_sabloane (clasa, nume, versiune, stare, pas_ore) VALUES ('Clasa proba', 'SABLON_T2', 1, 'orientativ', 500) RETURNING id"))
    await pg(db, 'INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore) VALUES ($1, 1, \'ciclic\', 500)', [s2])
    await pg(db, "UPDATE public.logistica_ment_sabloane SET stare = 'confirmat', confirmat_la = now(), confirmat_de_nume = 'sef parc' WHERE id = $1", [s2])
    cere(/SABLON_INGHETAT/.test(await eroare(pg(db, 'UPDATE public.logistica_ment_sablon_linii SET interval_ore = 1000 WHERE sablon_id = $1', [s2])) || ''), 'sablon: linia unui șablon confirmat nu se schimbă')
    cere(/SABLON_INGHETAT/.test(await eroare(pg(db, 'INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore) VALUES ($1, 2, \'ciclic\', 500)', [s2])) || ''), 'sablon: linie nouă pe șablon confirmat')
    cere(/SABLON_INGHETAT/.test(await eroare(pg(db, 'DELETE FROM public.logistica_ment_sablon_linii WHERE sablon_id = $1', [s2])) || ''), 'sablon: ștergerea liniei unui șablon confirmat')
    cere(/SABLON_STARE/.test(await eroare(pg(db, "UPDATE public.logistica_ment_sabloane SET stare = 'orientativ', confirmat_la = NULL, confirmat_de_nume = NULL WHERE id = $1", [s2])) || ''), 'sablon: confirmat → orientativ refuzat')
    await pg(db, "UPDATE public.logistica_ment_sabloane SET stare = 'retras' WHERE id = $1", [s2])
    const r = await asigneaza(db, { activ: 107, sablon: s2, baza: 0, sursa: 'utilaj nou' })
    cere(refuz(r, 'PT409', 'SABLON_RETRAS'), `sablon: asignarea pe un șablon retras → ${r.err} ${r.msg}`)
    // presetul folosit în șablon nu se mai poate șterge din catalog (ștergerea e permisă oricui e logat)
    cere((await caRol(db, 'authenticated', U.viewer, 'DELETE FROM public.logistica_service_itemi_preset WHERE id = 1')).err === '23503', 'sablon: ștergerea presetului folosit → 23503')
  }
  if (vrea('calcul')) {
    // treapta țintă și eticheta, față de calculul independent
    for (const [baza, ore] of [[1000, 1200], [1000, 1460], [1000, 1440], [1500, 2600], [1500, 2440], [0, 0], [0, 480], [4500, 5100], [1000, 900], [2000, 1999]]) {
      const t = Number(await val(db, 'SELECT public.fn_ment_treapta_tinta(500, $1, $2)', [baza, ore]))
      cere(t === tintaJS(500, baza, ore), `calcul: tinta(500, ${baza}, ${ore}) = ${t}, așteptat ${tintaJS(500, baza, ore)}`)
    }
    const scara = { 500: 500, 1000: 1000, 1500: 500, 2000: 2000, 2500: 500, 3000: 1000, 4000: 2000, 5000: 5000, 6000: 2000, 10000: 5000 }
    for (const [h, e] of Object.entries(scara)) {
      const v = Number(await val(db, 'SELECT public.fn_ment_eticheta($1, $2)', [S, Number(h)]))
      cere(v === e && v === etichetaJS(Number(h)), `calcul: eticheta ${h} h = ${v} (owner: ${e}, JS ${etichetaJS(Number(h))})`)
    }
    for (const [baza, h] of [[1000, 1500], [1500, 2500], [0, 500], [1500, 2000], [3500, 5000], [1000, 3000]]) {
      const got = (await pg(db, `SELECT e.preset_id::int AS p FROM public.fn_ment_asteptate((SELECT id FROM public.logistica_ment_asignari WHERE activ_id = 101 AND activa), $1) e
        WHERE e.motiv = 'treapta' ORDER BY 1`, [h])).map(x => x.p)
      // asignarea 101 are baza 1000: pentru alte baze se folosește 108 (fără plan) cu o asignare temporară
      if (baza === 1000) cere(JSON.stringify(got) === JSON.stringify(asteptateTreapta(1000, h)), `calcul: așteptate (baza 1000, ${h}) = ${got} vs ${asteptateTreapta(1000, h)}`)
    }
    // nivelurile din view
    const s101 = await stare(db, 101), s102 = await stare(db, 102), s106 = await stare(db, 106)
    cere(s101?.nivel === 'ok' && s101.urmatoarea_treapta_ore === 1500 && s101.eticheta_ore === 500 && s101.ore_ramase === 300 && s101.nr_restante === 0,
      `calcul: 101 (baza 1000, ore 1200) → ${JSON.stringify(s101)}`)
    cere(s102?.nivel === 'fara_baza' && s102.urmatoarea_treapta_ore === null, `calcul: 102 fără bază → ${s102?.nivel}`)
    cere(s106?.nivel === 'fara_ore' && s106.ore_live === null, `calcul: 106 fără ore → ${s106?.nivel}`)
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1450 WHERE id = 101')
    cere((await stare(db, 101))?.nivel === 'aproape', 'calcul: 101 la 1450 h (50 h rămase) → aproape')
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1449 WHERE id = 101')
    cere((await stare(db, 101))?.nivel === 'ok', 'calcul: 101 la 1449 h (51 h rămase) → ok')
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1501 WHERE id = 101')
    cere((await stare(db, 101))?.nivel === 'depasit', 'calcul: 101 la 1501 h → depășit')
    // alertele: 101 depășit = UN rând 'revizie_ore' critic; 104 (plan cu bază) NU mai are alerta veche pe fișă; 103 (fără plan) o păstrează;
    // 102 (fără bază) păstrează alerta veche, fără alertă nouă; 105 vândut = nimic; 106 fără ore = nimic
    const a101 = await alerte(db, 101), a103 = await alerte(db, 103), a104 = await alerte(db, 104), a102 = await alerte(db, 102), a105 = await alerte(db, 105), a106 = await alerte(db, 106)
    cere(a101.length === 1 && a101[0].tip === 'revizie_ore' && a101[0].nivel === 'critic' && Number(a101[0].km_ramase) === -1 && /^Service 500 h: MARCA_T .*depășit cu 1 h, treapta 1500 h/.test(a101[0].mesaj),
      `alerte: 101 → ${JSON.stringify(a101)}`)
    cere(a103.length === 1 && a103[0].mesaj.startsWith('Revizie ore:'), `alerte: 103 (fără plan) păstrează alerta veche → ${JSON.stringify(a103)}`)
    cere(a104.length === 1 && a104[0].mesaj.startsWith('Service 500 h') && a104[0].nivel === 'urgent', `alerte: 104 (plan cu bază) doar alerta nouă (aproape) → ${JSON.stringify(a104)}`)
    cere(a102.length === 1 && a102[0].mesaj.startsWith('Revizie ore:'), `alerte: 102 (fără bază) păstrează alerta veche, fără „roșu” nou → ${JSON.stringify(a102)}`)
    cere(a105.length === 0 && a106.length === 0, `alerte: 105 vândut / 106 fără ore → ${a105.length} / ${a106.length}`)
    // filtrul e în TOATE cele 3 CTE vechi: o fișă cu km și dată pe 104 tot nu dă alertă veche
    await pg(db, "INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status, urmatoarea_km, urmatoarea_data, km_iesire) VALUES (104, DATE '2026-11-01', 'km si data', 'mentenanta', 'finalizat', 1000, $1::date, 900)", [plusZile(AZI, 3)])
    await pg(db, "INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status, urmatoarea_km, urmatoarea_data, km_iesire) VALUES (103, DATE '2026-11-01', 'km si data', 'mentenanta', 'finalizat', 1000, $1::date, 900)", [plusZile(AZI, 3)])
    const a104b = await alerte(db, 104), a103b = await alerte(db, 103)
    cere(a104b.length === 1 && a104b[0].mesaj.startsWith('Service'), `alerte: 104 cu fișă km + dată → doar alerta pe trepte (${a104b.map(x => x.tip).join(',')})`)
    cere(a103b.map(x => x.tip).join(',') === 'revizie_data,revizie_km', `alerte: 103 cu fișă km + dată → km și dată (${a103b.map(x => x.tip).join(',')})`)
    // declarația tehnică: 101 depășit = service_ok false; 107 fără nimic = true
    const d = (await caRol(db, 'authenticated', U.viewer, 'SELECT activ_id, service_ok FROM public.v_declaratie_tehnica_status WHERE activ_id IN (101, 107) ORDER BY 1')).rows || []
    cere(d.length === 2 && d[0].service_ok === false && d[1].service_ok === true, `declarație: 101 depășit blochează, 107 nu → ${JSON.stringify(d)}`)
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1200 WHERE id = 101')
  }
  if (vrea('service')) {
    // 108: utilaj nou (baza 0, ore 2600) — fluxul complet pe un utilaj izolat
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 520 WHERE id = 108')
    let r = await asigneaza(db, { activ: 108, sablon: S, baza: 0, sursa: 'utilaj nou din fabrica' })
    cere(r.ok === true && r.versiune === 1, `service: plan 108 → ${JSON.stringify(r)}`)
    let pr = await propunere(db, 108, 520)
    const ids = l => (l?.linii || []).map(x => Number(x.preset_id)).sort((a, b) => a - b)
    cere(pr.treapta_ore === 500 && pr.eticheta_ore === 500 && JSON.stringify(ids(pr)) === '[1,2]' && pr.linii.find(x => x.preset_id === 1)?.cantitate === '25 L',
      `service: propunerea la 520 h → ${JSON.stringify(pr)}`)
    // finalizarea parțială: 1 făcut, 2 nebifat → restanță
    const f0 = Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_fise')), i0 = Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_intrari'))
    const k1 = randomUUID()
    const p1 = { cheie: k1, activ: 108, versiune: pr.asignare_versiune, treapta: 500, ore: 520, linii: [{ preset_id: 1, cantitate: '  24 L ' }], obs: ' prima ' }
    r = await finalizeaza(db, p1)
    cere(r.ok === true && r.deja === false && r.facute === 1 && r.nefacute === 1 && r.urmatoarea_treapta_ore === 1000 && r.eticheta_ore === 500, `service: finalizare 500 h → ${JSON.stringify(r)}`)
    const fisa = await q1(db, 'SELECT activ_id, titlu, tip, status, ore_iesire, created_by::text AS cb, finalizat_by::text AS fb, observatii, data_fisei::text AS d FROM public.logistica_service_fise WHERE id = $1', [r.fisa_id ?? -1])
    cere(fisa && Number(fisa.activ_id) === 108 && fisa.status === 'finalizat' && fisa.tip === 'mentenanta' && fisa.ore_iesire === 520 && fisa.cb === U.mecanic && fisa.fb === U.mecanic
      && fisa.observatii === 'prima' && fisa.d === AZI && /^Service 500 h/.test(fisa.titlu), `service: fișa creată → ${JSON.stringify(fisa)}`)
    const ef = await pg(db, `SELECT e.preset_id::int AS p, e.stare, e.motiv, e.treapta_ore AS t, e.intrare_id, i.denumire, i.cantitate, i.fisa_id::int AS fi FROM public.logistica_ment_efectuari e
      LEFT JOIN public.logistica_service_intrari i ON i.id = e.intrare_id WHERE e.serviciu_id = $1 ORDER BY e.preset_id`, [r.serviciu_id ?? -1])
    cere(ef.length === 2 && ef[0].p === 1 && ef[0].stare === 'facut' && ef[0].denumire === 'Ulei motor' && ef[0].cantitate === '24 L' && ef[0].fi === r.fisa_id
      && ef[1].p === 2 && ef[1].stare === 'nefacut' && ef[1].intrare_id === null && ef[1].t === 500, `service: evidența (legată prin ID de intrare) → ${JSON.stringify(ef)}`)
    const sv = await q1(db, 'SELECT versiune_asignare AS v, linii FROM public.logistica_ment_servicii WHERE id = $1', [r.serviciu_id ?? -1])
    cere(sv && sv.v === pr.asignare_versiune && JSON.stringify(sv.linii) === '{"1":"24 L"}', `service: intenția păstrată pe rând (versiune + bife) → ${JSON.stringify(sv)}`)
    cere(Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_fise')) === f0 + 1 && Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_intrari')) === i0 + 1,
      'service: o fișă și o intrare (doar operația făcută)')
    let st = await stare(db, 108)
    cere(st.nivel === 'depasit' && st.nr_restante === 1 && st.restante[0].preset_id === 2 && st.baza_treapta_ore === 500 && st.urmatoarea_treapta_ore === 1000,
      `service: restanța 2 face utilajul depășit → ${JSON.stringify(st)}`)
    let al = await alerte(db, 108)
    cere(al.length === 1 && al[0].nivel === 'critic' && /restanțe: Filtru ulei motor/.test(al[0].mesaj), `service: alerta cu lista restanțelor → ${JSON.stringify(al)}`)
    // idempotența: aceeași cheie + aceeași intenție (spații diferite la capete) = același rând, nimic nou
    const r2 = await finalizeaza(db, { ...p1, linii: [{ preset_id: 1, cantitate: '24 L' }], obs: 'prima' })
    cere(r2.ok === true && r2.deja === true && r2.serviciu_id === r.serviciu_id && Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_fise')) === f0 + 1,
      `service: retrimiterea → ${JSON.stringify(r2)}`)
    for (const [et, alt, o] of [['ore', { ore: 521 }], ['bife', { linii: linii([1, 2]) }], ['cantitate', { linii: [{ preset_id: 1, cantitate: '25 L' }] }], ['data', { data: plusZile(AZI, -1) }],
      ['observatii', { obs: 'alta' }], ['alt cont', {}, { uid: U.editor }]]) {
      const r3 = await finalizeaza(db, { ...p1, ...alt }, o)
      cere(refuz(r3, 'PT409', 'CHEIE_ALTA'), `service: aceeași cheie, alt ${et} → ${r3.err} ${r3.msg}`)
    }
    // CAS: versiunea veche (după finalizare a crescut)
    r = await finalizeaza(db, { activ: 108, versiune: pr.asignare_versiune, treapta: 1000, ore: 990, linii: linii([1]) })
    cere(refuz(r, 'PT409', 'VERSIUNE_SCHIMBATA'), `service: versiunea veche → ${r.err} ${r.msg}`)
    // treapta trimisă ≠ cea calculată din ore
    let v = await versiune(db, 108)
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1500, ore: 990, linii: linii([1]) })
    cere(refuz(r, 'PT409', 'TREAPTA_SCHIMBATA'), `service: treapta greșită → ${r.err} ${r.msg}`)
    // operație neașteptată (presetul 6 = 2000 h nu e cerut la 1000 h)
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1000, ore: 990, linii: linii([6]) })
    cere(refuz(r, 'PT400', 'OPERATIE_NEASTEPTATA'), `service: operație din afara treptei → ${r.err} ${r.msg}`)
    // orele scad față de service-ul anterior
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1000, ore: 510, linii: linii([1]) })
    cere(refuz(r, 'PT409', 'ORE_REGRES') || refuz(r, 'PT409', 'TREAPTA_SCHIMBATA'), `service: ore mai mici decât la service-ul anterior → ${r.err} ${r.msg}`)
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: null, ore: 510, linii: linii([2]) })
    cere(refuz(r, 'PT409', 'ORE_REGRES'), `service: doar restanțe, ore în regres → ${r.err} ${r.msg}`)
    // forma listei
    for (const [et, l, cod] of [['listă goală', [], 'LINII_INVALIDE'], ['nu e listă', { preset_id: 1 }, 'LINII_INVALIDE'], ['cheie străină', [{ preset_id: 1, x: 1 }], 'LINII_INVALIDE'],
      ['id text', [{ preset_id: '1' }], 'LINII_INVALIDE'], ['id zecimal', [{ preset_id: 1.5 }], 'LINII_INVALIDE'], ['dublură', [{ preset_id: 1 }, { preset_id: 1 }], 'LINII_INVALIDE'],
      ['cantitate număr', [{ preset_id: 1, cantitate: 5 }], 'LINII_INVALIDE'], ['cantitate lungă', [{ preset_id: 1, cantitate: 'x'.repeat(61) }], 'CANTITATE_INVALIDA']]) {
      const rr = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1000, ore: 990, linii: l })
      cere(refuz(rr, 'PT400', cod), `service: ${et} → ${rr.err} ${rr.msg}`)
    }
    for (const [et, alt, cod] of [['fără cheie', { cheie: null }, 'CHEIE_LIPSA'], ['fără utilaj', { activ: null }, 'UTILAJ_LIPSA'], ['ore negative', { ore: -1 }, 'ORE_INVALIDE'],
      ['ore 100000', { ore: 100000 }, 'ORE_INVALIDE'], ['data de mâine', { data: plusZile(AZI, 1) }, 'DATA_INVALIDA'], ['data 2019', { data: '2019-12-31' }, 'DATA_INVALIDA'],
      ['observații 501', { obs: 'x'.repeat(501) }, 'OBSERVATII_INVALIDE'], ['fără versiune', { versiune: null }, 'VERSIUNE_INVALIDA']]) {
      const rr = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1000, ore: 990, linii: linii([1]), ...alt })
      cere(refuz(rr, 'PT400', cod) && !!rr.hint, `service: ${et} → ${rr.err} ${rr.msg}`)
    }
    // ziua din România, oricare ar fi fusul sesiunii
    for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const rr = await finalizeaza(db, { activ: 108, versiune: v, treapta: 1000, ore: 990, linii: linii([1]), data: plusZile(AZI, 1) }, { tz })
      cere(refuz(rr, 'PT400', 'DATA_INVALIDA'), `service: mâine cu sesiunea în ${tz} → ${rr.err} ${rr.msg}`)
    }
    cere(Number(await val(db, 'SELECT count(*)::int FROM public.logistica_service_fise')) === f0 + 1 && await versiune(db, 108) === v, 'service: refuzurile nu scriu nimic')
    // doar restanțe: rezolvă presetul 2, baza nu se mișcă
    pr = await propunere(db, 108, null)
    cere(pr.treapta_ore === null && JSON.stringify(ids(pr)) === '[2]' && pr.linii[0].motiv === 'restanta', `service: propunerea „doar restanțe” → ${JSON.stringify(pr)}`)
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: null, ore: 600, linii: linii([2]) })
    st = await stare(db, 108)
    cere(r.ok === true && r.treapta_ore === null && st.baza_treapta_ore === 500 && st.nr_restante === 0 && st.nivel !== 'depasit', `service: restanța rezolvată → ${JSON.stringify(r)} / ${st?.nivel}`)
    // treaptă sărită: la 2600 h (baza 500), ținta = 2500 și include 1000 / 2000 (sărite)
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 2600 WHERE id = 108')
    pr = await propunere(db, 108, 2600)
    cere(pr.treapta_ore === 2500 && pr.eticheta_ore === 2000 && JSON.stringify(ids(pr)) === JSON.stringify(asteptateTreapta(500, 2500)), `service: 2600 h după 500 → ${JSON.stringify({ t: pr.treapta_ore, e: pr.eticheta_ore, l: ids(pr) })}`)
    v = await versiune(db, 108)
    r = await finalizeaza(db, { activ: 108, versiune: v, treapta: 2500, ore: 2600, linii: linii(ids(pr)) })
    st = await stare(db, 108)
    cere(r.ok === true && r.nefacute === 0 && st.baza_treapta_ore === 2500 && st.urmatoarea_treapta_ore === 3000 && st.eticheta_ore === 1000 && st.nivel === 'ok',
      `service: 2500 (cu 1000 / 2000 sărite) → ${JSON.stringify(r)} / ${JSON.stringify(st)}`)
    // ore sub baza cu mai mult de un pas = contor înlocuit: refuz (pe 101, baza 1000)
    v = await versiune(db, 101)
    r = await finalizeaza(db, { activ: 101, versiune: v, treapta: 1500, ore: 400, linii: linii([1]) })
    cere(refuz(r, 'PT409', 'ORE_SUB_BAZA') || refuz(r, 'PT409', 'TREAPTA_SCHIMBATA'), `service: ore mult sub bază → ${r.err} ${r.msg}`)
    r = await finalizeaza(db, { activ: 102, versiune: await versiune(db, 102), treapta: 500, ore: 3300, linii: linii([1]) })
    cere(refuz(r, 'PT409', 'FARA_BAZA'), `service: utilaj fără bază → ${r.err} ${r.msg}`)
    r = await finalizeaza(db, { activ: 103, versiune: 1, treapta: 500, ore: 900, linii: linii([1]) })
    cere(refuz(r, 'PT404', 'FARA_PLAN'), `service: utilaj fără plan → ${r.err} ${r.msg}`)
    // dovada (r1 P1): fișa / intrarea legate nu se mai redeschid / redenumesc; factura, observațiile, codul piesei da; o fișă obișnuită — neatinsă
    const iF = Number(await val(db, 'SELECT intrare_id FROM public.logistica_ment_efectuari WHERE serviciu_id = $1 AND stare = \'facut\' LIMIT 1', [r2.serviciu_id ?? -1]))
    for (const [et, sql, cod] of [['redeschiderea fișei', `UPDATE public.logistica_service_fise SET status = 'in_lucru' WHERE id = ${r2.fisa_id}`, 'PT409'],
      ['orele fișei', `UPDATE public.logistica_service_fise SET ore_iesire = 9999 WHERE id = ${r2.fisa_id}`, 'PT409'],
      ['utilajul fișei', `UPDATE public.logistica_service_fise SET activ_id = 103 WHERE id = ${r2.fisa_id}`, 'PT409'],
      ['denumirea intrării', `UPDATE public.logistica_service_intrari SET denumire = 'altceva' WHERE id = ${iF}`, 'PT409'],
      ['starea intrării', `UPDATE public.logistica_service_intrari SET status = 'programat' WHERE id = ${iF}`, 'PT409'],
      ['mutarea intrării în altă fișă', `UPDATE public.logistica_service_intrari SET fisa_id = (SELECT min(id) FROM public.logistica_service_fise) WHERE id = ${iF}`, 'PT409'],
      ['factura fișei', `UPDATE public.logistica_service_fise SET numar_factura = 'F-1', observatii = 'ok' WHERE id = ${r2.fisa_id}`, null],
      ['codul piesei', `UPDATE public.logistica_service_intrari SET cod_piesa = 'X1', cantitate = '23 L' WHERE id = ${iF}`, null],
      ['o fișă obișnuită (fără trepte)', "UPDATE public.logistica_service_fise SET status = 'in_lucru' WHERE activ_id = 103", null]]) {
      const rr = await caRol(db, 'authenticated', U.editor, sql)
      cere(cod ? rr.err === cod && rr.msg === 'DOVADA_TREPTE' : !rr.err, `dovada: ${et} → ${rr.err || 'ok'} ${rr.msg || ''}`)
    }
    cere(await val(db, 'SELECT status FROM public.logistica_service_fise WHERE id = $1', [r2.fisa_id ?? -1]) === 'finalizat', 'dovada: fișa a rămas finalizată')
    // fișa cu service pe trepte nu se mai șterge (istoricul rămâne): 23503
    const del = await caRol(db, 'authenticated', U.editor, 'DELETE FROM public.logistica_service_fise WHERE id = $1', [r2.fisa_id ?? -1])
    cere(del.err === '23503', `service: ștergerea fișei cu service pe trepte → ${del.err || 'TRECE'}`)
  }
  if (vrea('rodaj')) {
    // 107: utilaj nou cu rodaj de la 0 h: 250 h o singură dată pentru presetele 5 și 8
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 210 WHERE id = 107')
    let r = await asigneaza(db, { activ: 107, sablon: S, baza: 0, sursa: 'utilaj nou', rodaj: 0 })
    let st = await stare(db, 107)
    cere(r.ok === true && st.rodaj.length === 2 && st.rodaj_ramase_ore === 40 && st.nivel === 'aproape', `rodaj: la 210 h (scadent 250) → ${JSON.stringify(st)}`)
    const al0 = await alerte(db, 107)
    cere(al0.length === 1 && al0[0].nivel === 'urgent' && Number(al0[0].km_ramase) === 40 && /; rodaj în 40 h$/.test(al0[0].mesaj),
      `rodaj: alerta aproape arată scadența rodajului (40 h), nu a treptei (290 h) → ${JSON.stringify(al0)}`)
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 260 WHERE id = 107')
    st = await stare(db, 107)
    const al = await alerte(db, 107)
    cere(st.nivel === 'depasit' && al.length === 1 && al[0].nivel === 'critic' && Number(al[0].km_ramase) === -10 && /rodaj depășit cu 10 h/.test(al[0].mesaj), `rodaj: la 260 h → ${st.nivel} / ${JSON.stringify(al)}`)
    const pr = await propunere(db, 107, null)
    cere(JSON.stringify(pr.linii.map(x => [x.preset_id, x.motiv, x.treapta_ore])) === '[[5,"rodaj",250],[8,"rodaj",250]]', `rodaj: propunerea → ${JSON.stringify(pr.linii)}`)
    // doar presetul 5 făcut: 8 rămâne în rodaj, nefăcutul de rodaj NU devine restanță de treaptă
    r = await finalizeaza(db, { activ: 107, versiune: await versiune(db, 107), treapta: null, ore: 260, linii: linii([5]) })
    st = await stare(db, 107)
    cere(r.ok === true && r.nefacute === 0 && st.rodaj.length === 1 && st.rodaj[0].preset_id === 8 && st.nr_restante === 0, `rodaj: 5 făcut, 8 rămas → ${JSON.stringify(st)}`)
    // doar rodajul se schimbă (după reparația reductoarelor): același plan, versiunea crește, rodajul repornește pentru AMBELE
    const v = await versiune(db, 107)
    r = await asigneaza(db, { activ: 107, sablon: S, baza: 0, sursa: 'utilaj nou', rodaj: 255, versiune: v })
    st = await stare(db, 107)
    cere(r.ok === true && r.versiune === v + 1 && r.asignare_id === st.asignare_id && st.rodaj.length === 2 && st.rodaj_ramase_ore === 245, `rodaj: repornit după reparație → ${JSON.stringify(r)} / ${JSON.stringify(st)}`)
  }
  if (vrea('asignare')) {
    // CAS: versiunea veche / lipsă cu plan existent = refuz; fără plan cu versiune = refuz
    const v = await versiune(db, 101)
    for (const [et, p, cod, sqlstate] of [['versiune veche', { activ: 101, sablon: S, baza: 1000, sursa: 'fisa de proba', versiune: v - 1 || 99 }, 'VERSIUNE_SCHIMBATA', 'PT409'],
      ['fără versiune pe plan existent', { activ: 101, sablon: S, baza: 1000, sursa: 'fisa de proba' }, 'VERSIUNE_SCHIMBATA', 'PT409'],
      ['versiune pe utilaj fără plan', { activ: 103, sablon: S, baza: 500, sursa: 'fisa de proba', versiune: 1 }, 'VERSIUNE_SCHIMBATA', 'PT409'],
      ['baza nu e treaptă', { activ: 103, sablon: S, baza: 750, sursa: 'fisa de proba' }, 'BAZA_NU_E_TREAPTA', 'PT400'],
      ['baza fără sursă', { activ: 103, sablon: S, baza: 500, sursa: '  ' }, 'BAZA_SURSA_INVALIDA', 'PT400'],
      ['șablon inexistent', { activ: 103, sablon: 999999, baza: 500, sursa: 'fisa de proba' }, 'SABLON_INEXISTENT', 'PT404'],
      ['utilaj inexistent', { activ: 999999, sablon: S, baza: 500, sursa: 'fisa de proba' }, 'UTILAJ_INEXISTENT', 'PT404'],
      ['scoate fără plan', { activ: 103, sablon: null }, 'FARA_PLAN', 'PT404']]) {
      const r = await asigneaza(db, p)
      cere(refuz(r, sqlstate, cod), `asignare: ${et} → ${r.err} ${r.msg}`)
    }
    // aceeași cerere = deja (nimic schimbat)
    let r = await asigneaza(db, { activ: 101, sablon: S, baza: 1000, sursa: 'fisa de proba', versiune: v })
    cere(r.ok === true && r.deja === true && await versiune(db, 101) === v, `asignare: aceeași cerere → ${JSON.stringify(r)}`)
    // o restanță pe 101 (baza devine 1500), apoi baza reafirmată 2000 = rând nou, restanțele NU se mai urmăresc, versiunea continuă
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1490 WHERE id = 101')
    const f = await finalizeaza(db, { activ: 101, versiune: v, treapta: 1500, ore: 1490, linii: linii([1]) })
    const st0 = await stare(db, 101)
    r = await asigneaza(db, { activ: 101, sablon: S, baza: 2000, sursa: 'inventar fizic', versiune: v + 1 })
    const st1 = await stare(db, 101)
    const vechi = await q1(db, 'SELECT activa, inchisa_la IS NOT NULL AS i, inchisa_de::text AS d FROM public.logistica_ment_asignari WHERE id = $1', [st0?.asignare_id ?? -1])
    cere(f.ok === true && st0.nr_restante === 1 && r.ok === true && r.versiune === v + 2 && r.inlocuit === st0.asignare_id && st1.asignare_id !== st0.asignare_id && st1.nr_restante === 0
      && vechi.activa === false && vechi.i === true && vechi.d === U.editor, `asignare: baza reafirmată → ${JSON.stringify(r)} / restanțe ${st0?.nr_restante}→${st1?.nr_restante}`)
    // scoaterea din plan: alerta pe trepte dispare, alertele vechi pe fișe revin (filtrul cere plan ACTIV)
    r = await asigneaza(db, { activ: 104, sablon: null, versiune: await versiune(db, 104) })
    const a104 = await alerte(db, 104)
    cere(r.ok === true && r.scos === true && !(await stare(db, 104)) && a104.length >= 1 && a104.every(x => x.mesaj.startsWith('Revizie')), `asignare: scos din plan → ${JSON.stringify(a104.map(x => x.mesaj.slice(0, 20)))}`)
    // pune la loc: versiunea CONTINUĂ peste rândul închis (r1 P1), deci o cerere deschisă pe planul vechi nu se potrivește cu cel nou
    const vVechi = Number(await val(db, 'SELECT max(versiune) FROM public.logistica_ment_asignari WHERE activ_id = 104'))
    r = await asigneaza(db, { activ: 104, sablon: S, baza: 1000, sursa: 'fisa de proba' })
    cere(r.ok === true && r.versiune === vVechi + 1, `asignare: plan pus la loc → versiunea ${r.versiune} (închisă: ${vVechi})`)
    const fv = await finalizeaza(db, { activ: 104, versiune: vVechi, treapta: 1500, ore: 1480, linii: linii([1]) })
    cere(refuz(fv, 'PT409', 'VERSIUNE_SCHIMBATA'), `asignare: cererea de pe planul scos → ${fv.err} ${fv.msg}`)
    const av = await asigneaza(db, { activ: 104, sablon: S, baza: 1500, sursa: 'fisa de proba', versiune: vVechi })
    cere(refuz(av, 'PT409', 'VERSIUNE_SCHIMBATA'), `asignare: planul salvat cu versiunea planului scos → ${av.err} ${av.msg}`)
    await pg(db, 'UPDATE public.logistica_active SET ore_functionare_actuale = 1200 WHERE id = 101')
  }
  return ab
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul runnerului, md5 vechi, refuzurile migrării, lock-ul de preflight, aplicarea')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f), '--fara-plafon')
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul (fără plafon): ${v.out}`)
  }
  const db = await bazaNoua()
  ok(await md5View(db) === MD5_VECHI, `v_logistica_alerte_globale din schelet (dump-ul clonei 177) dă pe PG17 md5 ${await md5View(db)} = constanta migrării`)
  ok(await val(db, `SELECT md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true))`) === MD5_DECLARATIE, 'v_declaratie_tehnica_status din schelet = md5 producției după 20270229d (același deparser)')
  ok(await val(db, `SELECT md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true))`) === MD5_KM_ORE, 'v_active_km_ore din schelet = constanta migrării')
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  const VIEW = SCHELET.slice(SCHELET.indexOf('CREATE VIEW public.v_logistica_alerte_globale'), SCHELET.indexOf('-- VIEW_ALERTE_SFARSIT'))
  // schelet = textul pg_get_viewdef al definiției FleetLink (20270302a): HAVING-ul telemetriei fără paranteze; mutația TREBUIE să schimbe textul
  const VIEW_MUTAT = VIEW.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW').replace('> 7\n        )', '> 8\n        )')
  if (VIEW_MUTAT === VIEW.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW')) throw new Error('mutatia view-ului nu a schimbat nimic (textul scheletului s-a schimbat)')
  await db.exec(VIEW_MUTAT)
  ok(/definitia v_logistica_alerte_globale nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'definiția view-ului de alerte schimbată = refuz')
  await db.exec(VIEW.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW'))
  await db.exec('ALTER VIEW public.v_logistica_alerte_globale SET (security_invoker = off)')
  ok(/security_invoker = on/.test(await eroare(aplicaMig(db)) || ''), 'view fără security_invoker = refuz')
  await db.exec('ALTER VIEW public.v_logistica_alerte_globale SET (security_invoker = on)')
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_logistica_alocari_poate_scrie() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$ SELECT auth.uid() IS NOT NULL $fn$`)
  ok(/fn_logistica_alocari_poate_scrie\(\) lipseste sau nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'funcția de drept altfel = refuz')
  await db.exec(SCHELET.slice(SCHELET.indexOf('CREATE FUNCTION public.fn_logistica_alocari_poate_scrie'), SCHELET.indexOf('-- ── view-urile')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  await db.exec(`CREATE FUNCTION public.t_strain() RETURNS trigger LANGUAGE plpgsql AS $x$ BEGIN RETURN NEW; END $x$;
    CREATE TRIGGER t_strain BEFORE INSERT ON public.logistica_service_intrari FOR EACH ROW EXECUTE FUNCTION public.t_strain()`)
  ok(/trigger-e nerevizuite/.test(await eroare(aplicaMig(db)) || ''), 'un trigger nou pe logistica_service_intrari = refuz')
  await db.exec('DROP TRIGGER t_strain ON public.logistica_service_intrari; DROP FUNCTION public.t_strain()')
  await db.exec('ALTER TABLE public.logistica_service_fise DROP CONSTRAINT logistica_service_fise_status_check')
  ok(/CHECK-urile logistica_service_fise/.test(await eroare(aplicaMig(db)) || ''), 'CHECK-ul de status al fișei lipsă = refuz')
  await db.exec("ALTER TABLE public.logistica_service_fise ADD CONSTRAINT logistica_service_fise_status_check CHECK ((status = ANY (ARRAY['programat'::text, 'in_lucru'::text, 'finalizat'::text])))")
  const s0b = await STARE(db)
  const difS = Object.keys(s0).filter(k => s0[k] !== s0b[k])
  ok(difS.length === 0, 'după refuzuri: starea identică (nimic creat, view-urile și drepturile la loc)' + (difS.length ? ' — diferă: ' + difS.map(k => `${k}: ${s0[k]} ≠ ${s0b[k]}`).join(' | ').slice(0, 900) : ''))
  await db.exec('RESET ROLE; BEGIN; ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;')
  const lk = (await db.query(`SELECT c.relname::text AS r, l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'
    AND c.relname IN ('v_logistica_alerte_globale', 'logistica_active', 'logistica_service_fise', 'v_active_km_ore') ORDER BY 1, 2`)).rows
  await db.exec('ROLLBACK')
  ok(lk.length === 1 && lk[0].r === 'v_logistica_alerte_globale' && lk[0].mode === 'AccessExclusiveLock', `lock-ul de preflight: ${JSON.stringify(lk)}`)
  let j = null
  try { j = await aplicaMig(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j), 'aplicarea ca runnerul (postgres NOSUPERUSER, READ COMMITTED, marcaj)')
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare = refuz')
  const nou = await md5View(db)
  console.log(`     md5 al definiției noi (pg_get_viewdef, PG 17.5): ${nou}`)
  ok(MD5_NOU_REV === nou, `revenirea cere exact md5-ul definiției noi (${MD5_NOU_REV})`)
  ok(await val(db, `SELECT md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true))`) === MD5_DECLARATIE, 'v_declaratie_tehnica_status neatins după aplicare')
  await db.close()
}

const DB = await bazaNoua()
const S_INAINTE = await STARE(DB)
await aplicaMig(DB)

if (ruleaza('t1')) {
  console.log('t1. drepturile, gărzile șablonului, GATE 0e')
  const ab = await verifica(DB, { doar: ['drepturi', 'sablon'] })
  ok(ab.length === 0, 'drepturi + șablon' + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
  const C0E = citeste('scripts/control_0e.sql')
  const g0e = async db => (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`)
  const dbB = await bazaNoua(); const inainte = await g0e(dbB); await dbB.close()
  await DB.exec('RESET ROLE')
  const dupa = await g0e(DB)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte) && !dupa.some(x => /fn_ment_/.test(x)), `GATE 0e (scripts/control_0e.sql): ${inainte.length} → ${dupa.length} rânduri, niciunul al funcțiilor noi`)
}
if (ruleaza('t2')) {
  console.log('t2. calculul, nivelurile, alertele, declarația')
  const ab = await verifica(DB, { doar: ['calcul'] })
  ok(ab.length === 0, 'calcul' + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
}
if (ruleaza('t3')) {
  console.log('t3. service-ul, rodajul, asignarea')
  const ab = await verifica(DB, { doar: ['service', 'rodaj', 'asignare'] })
  ok(ab.length === 0, 'service + rodaj + asignare' + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
}

if (ruleaza('t4')) {
  console.log('t4. revenirea')
  ok(/garda start invalida/.test(await eroare(revino(DB, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(await bazaNoua())) || ''), 'revenirea pe o bază fără migrare = refuz')
  const db = await bazaNoua()
  const s0 = await STARE(db)
  await aplicaMig(db)
  await db.exec('RESET ROLE'); await db.exec(SABLON)
  const e1 = await eroare(revino(db))
  ok(/exista date in tabelele noi \(sabloane=1, linii=9\)/.test(e1 || ''), `revenirea cu șablon = refuz: ${(e1 || 'TRECE').slice(0, 160)}`)
  await db.exec('ALTER TABLE public.logistica_ment_sabloane DISABLE TRIGGER lms_garda; ALTER TABLE public.logistica_ment_sablon_linii DISABLE TRIGGER lmsl_garda')
  await db.exec('DELETE FROM public.logistica_ment_sablon_linii; DELETE FROM public.logistica_ment_sabloane')
  await db.exec('ALTER TABLE public.logistica_ment_sabloane ENABLE TRIGGER lms_garda; ALTER TABLE public.logistica_ment_sablon_linii ENABLE TRIGGER lmsl_garda')
  const v = await val(db, `SELECT pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)`)
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v.replace("'urgent'::text", "'urgent2'::text")}`)
  ok(/nu e definitia pusa de migrare/.test(await eroare(revino(db)) || ''), 'view schimbat după migrare = refuz al revenirii')
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v}`)
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const s1 = await STARE(db)
  const difR = Object.keys(s0).filter(k => s0[k] !== s1[k])
  ok(Array.isArray(jr) && difR.length === 0, 'aplicare → revenire: schema, drepturile, view-urile (md5 vechi) și datele = starea de dinainte'
    + (difR.length ? ' — diferă: ' + difR.map(k => `${k}: ${s0[k]} ≠ ${s1[k]}`).join(' | ').slice(0, 900) : ''))
  await aplicaMig(db)
  const ab = await verifica(db, { doar: ['service', 'calcul'] })
  ok(ab.length === 0, 'reaplicarea după revenire: comportamentul' + (ab.length ? ': ' + ab.join(' | ') : ''))
  ok(JSON.stringify(S_INAINTE) === JSON.stringify(s0), 'starea de dinainte e aceeași pe două baze noi (determinism)')
  await db.close()
}

if (ruleaza('t5')) {
  console.log('t5. MUTANȚI (comportament; postcondițiile rămân — un mutant refuzat la aplicare e tot prins)')
  const aplica = (text, lista) => {
    let t = text
    for (const [din, in_] of lista) {
      if (t.split(din).length !== 2) throw new Error(`mutantul găsește textul de ${t.split(din).length - 1} ori: ` + din.slice(0, 90))
      t = t.split(din).join(in_)
    }
    return t
  }
  const MUT = [
    ['fără nefăcut pe treaptă (restanțele dispar)', [["    ELSIF v_r.motiv = 'treapta' THEN", "    ELSIF false THEN"]], ['service']],
    ['treapta sărită nu intră (doar ultima treaptă)', [['       AND p_h / l.interval_ore > x.baza_treapta_ore / l.interval_ore', '       AND p_h % l.interval_ore = 0']], ['service']],
    ['restanța nu dă „depășit”', [['    WHEN r.nr_restante > 0 OR x.baza_treapta_ore + s.pas_ore - k.ore_live < 0', '    WHEN x.baza_treapta_ore + s.pas_ore - k.ore_live < 0']], ['service']],
    ['„fără bază” dă alertă (nivel depășit)', [["    WHEN x.baza_treapta_ore IS NULL THEN 'fara_baza'\n", '']], ['calcul']],
    ['pragul aproape 100 h', [['CREATE FUNCTION public.fn_ment_prag_ore() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$ SELECT 50 $fn$;', 'CREATE FUNCTION public.fn_ment_prag_ore() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$ SELECT 100 $fn$;']], ['calcul']],
    ['eticheta = cel mai mic interval', [['  SELECT max(l.interval_ore) FROM public.logistica_ment_sablon_linii l\n   WHERE l.sablon_id = p_sablon', '  SELECT min(l.interval_ore) FROM public.logistica_ment_sablon_linii l\n   WHERE l.sablon_id = p_sablon']], ['calcul']],
    ['filtrul lipsă în revizii_data', [["            WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30) AND ((uf.urm_data - CURRENT_DATE) > '-365'::integer))\n              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))",
      "            WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30) AND ((uf.urm_data - CURRENT_DATE) > '-365'::integer))"]], ['calcul']],
    ['filtrul pe orice plan (și fără bază)', [['            WHERE x.activa AND x.baza_treapta_ore IS NOT NULL\n', '            WHERE x.activa\n']], ['calcul']],
    ['alerta nouă și pentru vândute', [["            WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text])) AND (a.vandut = false) AND", "            WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text])) AND"]], ['calcul']],
    ['fără verificarea treptei recalculate', [['    IF v_h IS DISTINCT FROM p_treapta_ore THEN', '    IF false THEN']], ['service']],
    ['fără CAS pe versiune (finalizare)', [['  IF v_x.versiune <> p_asignare_versiune THEN', '  IF false THEN']], ['service']],
    ['bife din afara celor așteptate acceptate', [["    RAISE EXCEPTION 'OPERATIE_NEASTEPTATA'", "    NULL; -- RAISE EXCEPTION 'OPERATIE_NEASTEPTATA'"]], ['service']],
    ['amprenta fără bife', [["'obs', v_obs, 'linii', v_bif, 'uid', v_uid);", "'obs', v_obs, 'uid', v_uid);"]], ['service']],
    ['amprenta fără cont', [["'obs', v_obs, 'linii', v_bif, 'uid', v_uid);", "'obs', v_obs, 'linii', v_bif);"]], ['service']],
    ['fără refuzul orelor în regres', [['  IF v_ore_max IS NOT NULL AND p_ore_contor < v_ore_max THEN', '  IF false THEN']], ['service']],
    ['ziua sesiunii în loc de România', [["  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;", '  v_azi date := current_date;']], ['service']],
    ['FK fișă cu CASCADE (istoricul dispare cu fișa)', [['  CONSTRAINT fk_lmsv_fisa FOREIGN KEY (fisa_id) REFERENCES public.logistica_service_fise(id),', '  CONSTRAINT fk_lmsv_fisa FOREIGN KEY (fisa_id) REFERENCES public.logistica_service_fise(id) ON DELETE CASCADE,']], ['service']],
    ['rodajul nefăcut devine restanță de treaptă', [["    ELSIF v_r.motiv = 'treapta' THEN", "    ELSIF v_r.motiv IN ('treapta', 'rodaj') THEN"]], ['rodaj']],
    ['rodajul satisfăcut de efectuări dinainte de pornire', [['AND s.creat_la >= x.rodaj_setat_la)', ')']], ['rodaj']],
    ['schimbarea bazei păstrează asignarea (restanțele rămân)', [['  IF v_x.id IS NOT NULL AND v_x.sablon_id = p_sablon AND v_x.baza_treapta_ore IS NOT DISTINCT FROM p_baza THEN', '  IF v_x.id IS NOT NULL AND v_x.sablon_id = p_sablon THEN']], ['asignare']],
    ['fără CAS pe asignare', [['    IF p_versiune IS DISTINCT FROM v_x.versiune THEN', '    IF false THEN']], ['asignare']],
    ['mecanicul poate pune baza', [['  IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN RAISE EXCEPTION \'fara drept de scriere in Logistica\' USING ERRCODE = \'insufficient_privilege\'; END IF;\n  IF p_activ IS NULL THEN RAISE EXCEPTION \'UTILAJ_LIPSA\' USING ERRCODE = \'PT400\', HINT = \'Alege utilajul.\'; END IF;\n  IF p_baza IS NOT NULL AND (p_baza < 0',
      '  IF public.fn_ment_poate_service() IS NOT TRUE THEN RAISE EXCEPTION \'fara drept de scriere in Logistica\' USING ERRCODE = \'insufficient_privilege\'; END IF;\n  IF p_activ IS NULL THEN RAISE EXCEPTION \'UTILAJ_LIPSA\' USING ERRCODE = \'PT400\', HINT = \'Alege utilajul.\'; END IF;\n  IF p_baza IS NOT NULL AND (p_baza < 0']], ['drepturi']],
    ['RPC-urile lăsate la anon', [['  public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;', '  public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text) FROM PUBLIC, authenticated, service_role;']], ['drepturi']],
    ['versiunea pornește de la planul activ (nu de la utilaj)', [['            (SELECT coalesce(max(a.versiune), 0) + 1 FROM public.logistica_ment_asignari a WHERE a.activ_id = p_activ), v_uid, v_nume)', '            coalesce(v_x.versiune, 0) + 1, v_uid, v_nume)'],
      ['CREATE UNIQUE INDEX ux_lma_activ_versiune ON public.logistica_ment_asignari (activ_id, versiune);\n', ''], ['<> 13 THEN', '<> 12 THEN']], ['asignare']],
    ['fișa redeschisă fără gardă', [['  IF (NEW.id IS DISTINCT FROM OLD.id OR NEW.activ_id IS DISTINCT FROM OLD.activ_id OR NEW.tip IS DISTINCT FROM OLD.tip OR NEW.status IS DISTINCT FROM OLD.status\n', '  IF (NEW.id IS DISTINCT FROM OLD.id OR NEW.activ_id IS DISTINCT FROM OLD.activ_id OR NEW.tip IS DISTINCT FROM OLD.tip\n']], ['service']],
    ['intrarea redenumită fără gardă', [['      OR NEW.status IS DISTINCT FROM OLD.status OR NEW.data IS DISTINCT FROM OLD.data OR NEW.denumire IS DISTINCT FROM OLD.denumire\n', '      OR NEW.status IS DISTINCT FROM OLD.status OR NEW.data IS DISTINCT FROM OLD.data\n']], ['service']],
    ['alerta cu orele treptei, nu ale rodajului', [['              (LEAST(t.ore_ramase, t.rodaj_ramase_ore))::numeric AS km_ramase,', '              (t.ore_ramase)::numeric AS km_ramase,']], ['rodaj']],
    ['interval ciclic ne-multiplu acceptat', [['  IF NEW.tip = \'ciclic\' AND NEW.interval_ore % v_s.pas_ore <> 0 THEN', '  IF false THEN']], ['sablon']],
    ['liniile șablonului confirmat se pot schimba', [["    IF FOUND AND v_s.stare IS DISTINCT FROM 'orientativ' THEN", '    IF false THEN']], ['sablon']],
  ]
  for (const [nume, lista, grupuri] of MUT) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua()
    let ab
    try { await aplicaMig(db, text); ab = await verifica(db, { doar: grupuri }) } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(ab.length > 0, `mutantul „${nume}” e prins (${ab.length}): ${ab.join(' | ').slice(0, 180) || 'NIMIC'}`)
    await db.close()
  }
  {
    const text = aplica(REV, [['  IF v_n IS NOT NULL THEN', '  IF false THEN']])
    const db = await bazaNoua()
    await aplicaMig(db)
    await db.exec('RESET ROLE'); await db.exec(SABLON)
    const e = await eroare(revino(db, text))
    ok(!/exista date in tabelele noi/.test(e || ''), `mutantul revenirii „fără garda de date” e prins de verificarea t4 (revenirea mutantă: ${(e || 'a trecut și a șters șablonul').slice(0, 100)})`)
    await db.close()
  }
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
