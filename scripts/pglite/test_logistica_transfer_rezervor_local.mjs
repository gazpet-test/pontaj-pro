// Proba LOCALĂ a migrării 20270230a (Logistică: transferul de motorină între rezervoare) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge nicio bază reală.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), apoi scheletul
// supabase/tests/20270230a_logistica_transfer_rezervor_schelet.sql (view-ul și funcția de drept cu textul EXACT din extrasele de producție).
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului; md5 al view-ului vechi pe PG17 = cel din producție; refuzurile migrării (marcaj, view / drept / trigger schimbate,
//       a doua aplicare); lock-ul de preflight (ALTER VIEW … OWNER) = doar pe view; aplicarea; md5 al view-ului nou = constanta din revenire
//   t1  drepturile: RPC-urile (anon / service_role = 42501; authenticated fără drept de Logistică = 42501), tabelele (fără scriere directă),
//       citirea registrului, GATE 0e
//   t2  transferul pe toate ramurile: stocuri, aviz, idempotență, refuzuri fără scriere, stoc insuficient / necunoscut cu motiv, capacitate,
//       numerotarea pe an (inclusiv peste 9999), ziua din România, view-ul de consistență
//   t3  anularea: inversare, retrimitere, a doua anulare, cheie folosită, motiv, sub zero, stoc necunoscut
//   t4  revenirea: refuz cu transferuri / contor, refuz cu view schimbat, aplicare → revenire → stare identică → reaplicare → revenire
//   t5  MUTANȚI ai migrării și ai revenirii (fiecare TREBUIE prins: de comportament sau de postcondiții)
// Concurența reală (două sesiuni, NOWAIT, bariere) nu se poate în PGlite (o conexiune): scripts/probe/proba_20270230a_transfer_rezervor.sh (pe clonă).
// Rulare (din rădăcina repo-ului; python3 în PATH pentru validator): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_transfer_rezervor_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270230a_logistica_transfer_rezervor', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const MD5_VECHI = '5c058f5aa1417af9a3b500279151b7c0'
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

const U = { owner: '00000000-0000-4000-8000-000000000001', editor: '00000000-0000-4000-8000-000000000002', activeAdmin: '00000000-0000-4000-8000-000000000003',
  viewer: '00000000-0000-4000-8000-000000000004', altModul: '00000000-0000-4000-8000-000000000005', farăProfil: '00000000-0000-4000-8000-000000000006' }
// rezervoarele: 1 / 2 = Oscar 1 / Oscar 2 (Oscar 2 negativ ca în producție), 3 = stoc NECUNOSCUT, 4 = inactiv, 5 = stație externă, 6 = aproape plin
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T UNU', false), ('${U.activeAdmin}', 'ADMIN_ACTIVE_T', false),
  ('${U.viewer}', 'VIEWER_T', false), ('${U.altModul}', 'ALT_MODUL_T', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.editor}', 'logistica', 'editor'), ('${U.activeAdmin}', 'logistica.active', 'admin'),
  ('${U.viewer}', 'logistica', 'viewer'), ('${U.altModul}', 'magazie', 'admin');
INSERT INTO public.logistica_rezervoare (id, nume, capacitate_litri, stoc_curent_litri, activ, tip) VALUES
  (1, 'Gazpet - Oscar 1', 10000, 0, true, 'rezervor_propriu'), (2, 'Gazpet - Oscar 2', 10000, 0, true, 'rezervor_propriu'),
  (3, 'REZ_T_NECUNOSCUT', 5000, 0, true, 'rezervor_propriu'), (4, 'REZ_T_INACTIV', 5000, 100, false, 'rezervor_propriu'),
  (5, 'STATIE_T_EXT', NULL, 0, true, 'statie_externa'), (6, 'REZ_T_MIC', 1000, 0, true, 'rezervor_propriu');
SELECT setval('public.logistica_rezervoare_id_seq', 100);
-- istoric (trigger-ele de stoc rulează), apoi stocurile puse explicit (ca în producție: stocul raportat ≠ istoricul)
INSERT INTO public.logistica_achizitii_vrac (rezervor_id, data_achizitie, cantitate_litri) VALUES (1, DATE '2026-10-01', 8000), (2, DATE '2026-10-02', 3000), (6, DATE '2026-10-03', 900);
INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id) VALUES (101, DATE '2026-10-05', 1200.5, 1), (102, DATE '2026-10-06', 2000, 2);
UPDATE public.logistica_rezervoare SET stoc_curent_litri = v.s FROM (VALUES (1, 5000::numeric), (2, -46225::numeric), (3, NULL::numeric), (6, 900::numeric)) v(id, s) WHERE logistica_rezervoare.id = v.id;`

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

// aplicarea ca runnerul: READ COMMITTED + marcajul legat de txid, fișierul întreg, COMMIT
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

// o instrucțiune ca rolul aplicației (L25: SET LOCAL ROLE + claim-ul sub, ca PostgREST); întoarce rândurile sau eroarea (cod, mesaj, detaliu)
async function caRol(db, rol, uid, sql, params, { tz } = {}) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};${tz ? ` SET LOCAL timezone = '${tz}';` : ''}`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message, detail: e.detail, hint: e.hint } }
}
const SEMN_T = 'public.fn_logistica_transfer_rezervor($1::uuid, $2::integer, $3::integer, $4::numeric, $5::date, $6::text, $7::text)'
const SEMN_A = 'public.fn_logistica_transfer_rezervor_anuleaza($1::bigint, $2::uuid, $3::text)'
async function transfer(db, p, o = {}) {
  const r = await caRol(db, o.rol || 'authenticated', o.uid === undefined ? U.editor : o.uid, `SELECT ${SEMN_T} AS r`,
    [p.cheie ?? null, p.sursa ?? null, p.dest ?? null, p.litri ?? null, p.data ?? null, p.obs ?? null, p.motiv ?? null], o)
  return r.err ? r : r.rows[0].r
}
async function anuleaza(db, p, o = {}) {
  const r = await caRol(db, o.rol || 'authenticated', o.uid === undefined ? U.editor : o.uid, `SELECT ${SEMN_A} AS r`, [p.id ?? null, p.cheie ?? null, p.motiv ?? null], o)
  return r.err ? r : r.rows[0].r
}
// ziua calendaristică din România, calculată INDEPENDENT de SQL (L25)
const ziuaRO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const plusZile = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const AZI = ziuaRO(), AN = Number(AZI.slice(0, 4))
const stoc = async (db, id) => { const s = await val(db, 'SELECT stoc_curent_litri::text AS s FROM public.logistica_rezervoare WHERE id = $1', [id]); return s === null ? null : Number(s) }
const stocuri = async db => JSON.stringify((await db.query('SELECT id, stoc_curent_litri::text AS s FROM public.logistica_rezervoare ORDER BY id')).rows)
const nrTr = async db => Number(await val(db, 'SELECT count(*)::int AS n FROM public.logistica_transferuri_rezervor'))
const nrContor = async db => Number(await val(db, 'SELECT count(*)::int AS n FROM public.logistica_transferuri_rezervor_contor'))
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'view', (SELECT md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true))),
  'date', (SELECT string_agg(id || '=' || coalesce(stoc_curent_litri::text, 'NULL'), ',' ORDER BY id) FROM public.logistica_rezervoare)) AS s`)).s
const md5View = db => val(db, `SELECT md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true)) AS m`)
const MD5_NOU_REV = (REV.match(/IS DISTINCT FROM '([0-9a-f]{32})'\n     OR NOT EXISTS/) || [])[1]

// ══ comportamentul (grupuri, ca mutanții să poată ținti); întoarce lista abaterilor ══════════════════════════════════════════
async function verifica(db, { doar } = {}) {
  const ab = []
  const vrea = g => !doar || doar.includes(g)
  const cere = (c, m) => { if (!c) ab.push(m) }
  const refuz = (r, sqlstate, cod) => r && r.err === sqlstate && (!cod || r.msg === cod)
  if (vrea('drepturi')) {
    const p = { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: AZI }
    for (const [et, o] of [['anon', { rol: 'anon', uid: null }], ['service_role', { rol: 'service_role', uid: null }]]) {
      const r = await transfer(db, p, o)
      cere(refuz(r, '42501'), `drepturi: ${et} cheamă transferul → ${r.err || JSON.stringify(r)}`)
      const a = await anuleaza(db, { id: 1, cheie: randomUUID(), motiv: 'proba' }, o)
      cere(refuz(a, '42501'), `drepturi: ${et} cheamă anularea → ${a.err || JSON.stringify(a)}`)
    }
    for (const [et, uid] of [['viewer logistica', U.viewer], ['admin pe alt modul', U.altModul], ['cont fără profil', U.farăProfil], ['fără identitate', null]]) {
      const r = await transfer(db, { ...p, cheie: randomUUID() }, { uid })
      cere(refuz(r, '42501'), `drepturi: ${et} → ${r.err || JSON.stringify(r)}`)
    }
    for (const sql of ['INSERT INTO public.logistica_transferuri_rezervor (cheie) VALUES (gen_random_uuid())', 'UPDATE public.logistica_transferuri_rezervor SET observatii = observatii',
      'DELETE FROM public.logistica_transferuri_rezervor', 'SELECT * FROM public.logistica_transferuri_rezervor_contor', 'UPDATE public.logistica_transferuri_rezervor_contor SET ultima = 0',
      'SELECT public.fn_logistica_alocari_poate_scrie()']) {
      const r = await caRol(db, 'authenticated', U.owner, sql)
      cere(refuz(r, '42501'), `drepturi: authenticated (owner-ul aplicației) direct: ${sql.slice(0, 60)} → ${r.err || 'TRECE'}`)
    }
    const s = await caRol(db, 'authenticated', U.viewer, 'SELECT count(*)::int AS n FROM public.logistica_transferuri_rezervor')
    cere(!s.err, `drepturi: authenticated citește registrul → ${s.err || 'ok'}`)
    const sa = await caRol(db, 'anon', null, 'SELECT count(*)::int AS n FROM public.logistica_transferuri_rezervor')
    cere(refuz(sa, '42501'), `drepturi: anon citește registrul → ${sa.err || 'TRECE'}`)
  }
  if (vrea('transfer')) {
    const s1 = await stoc(db, 1), s2 = await stoc(db, 2), n0 = await nrTr(db)
    const k = randomUUID()
    const p = { cheie: k, sursa: 1, dest: 2, litri: 300.5, data: AZI, obs: '  descărcare cu pompa  ' }
    const r = await transfer(db, p, { uid: U.activeAdmin })
    cere(r.ok === true && r.deja === false && /^TR-\d{4}-\d{4,}$/.test(r.numar_aviz || '') && r.numar_aviz.startsWith(`TR-${AN}-`)
      && Number(r.stoc_sursa_dupa) === s1 - 300.5 && Number(r.stoc_destinatie_dupa) === s2 + 300.5 && r.depaseste_capacitate === false,
      `transfer: răspunsul ${JSON.stringify(r)}`)
    cere(await stoc(db, 1) === s1 - 300.5 && await stoc(db, 2) === s2 + 300.5, `transfer: stocurile ${s1}→${await stoc(db, 1)}, ${s2}→${await stoc(db, 2)}`)
    const t = await q1(db, `SELECT cheie::text AS k, numar_aviz AS n, an, secventa, rezervor_sursa_id AS rs, rezervor_destinatie_id AS rd, cantitate_litri::text AS c, data_transfer::text AS d,
      observatii AS o, motiv_stoc AS m, stoc_sursa_inainte::text AS ss, stoc_destinatie_inainte::text AS sd, creat_de::text AS cd, creat_de_nume AS cn, anulat_la FROM public.logistica_transferuri_rezervor WHERE id = $1`, [r.id ?? -1])
    cere(t && t.k === k && t.n === r.numar_aviz && t.an === AN && t.rs === 1 && t.rd === 2 && t.c === '300.50' && t.d === AZI && t.o === 'descărcare cu pompa' && t.m === null
      && Number(t.ss) === s1 && Number(t.sd) === s2 && t.cd === U.activeAdmin && t.cn === 'ADMIN_ACTIVE_T' && t.anulat_la === null, `transfer: rândul ${JSON.stringify(t)}`)
    // idempotența: aceeași cheie + același conținut (observațiile cu alte spații la capete) = același rând, stocurile nu se mai mișcă
    const r2 = await transfer(db, { ...p, obs: 'descărcare cu pompa' }, { uid: U.activeAdmin })
    cere(r2.ok === true && r2.deja === true && r2.id === r.id && r2.numar_aviz === r.numar_aviz && await nrTr(db) === n0 + 1 && await stoc(db, 1) === s1 - 300.5,
      `idempotenta: retrimiterea → ${JSON.stringify(r2)}`)
    // aceeași cheie, alt conținut = CHEIE_ALTA (PT409), nimic scris
    const st = await stocuri(db)
    for (const [et, alt, o] of [['cantitate', { litri: 300.51 }], ['sursa', { sursa: 6 }], ['destinatie', { dest: 6 }], ['data', { data: plusZile(AZI, -1) }],
      ['observatii', { obs: 'alt text' }], ['motiv', { motiv: 'stoc vechi' }], ['alt cont', {}, { uid: U.editor }]]) {
      const r3 = await transfer(db, { ...p, ...alt }, o || { uid: U.activeAdmin })
      cere(refuz(r3, 'PT409', 'CHEIE_ALTA') && JSON.parse(r3.detail || '{}').numar_aviz === r.numar_aviz && await nrTr(db) === n0 + 1 && await stocuri(db) === st,
        `idempotenta: aceeași cheie, alt ${et} → ${r3.err} ${r3.msg} ${r3.detail}`)
    }
  }
  if (vrea('stoc')) {
    const st = await stocuri(db), n0 = await nrTr(db), c0 = await nrContor(db)
    // Oscar 2 e negativ: transferul din el cere motiv; fără motiv = refuz cert, nimic scris (nici contorul anului)
    const a = await transfer(db, { cheie: randomUUID(), sursa: 2, dest: 1, litri: 10, data: plusZile(AZI, -400) })
    cere(refuz(a, 'PT409', 'STOC_INSUFICIENT') && Number(JSON.parse(a.detail || '{}').stoc) < 10, `stoc: insuficient fără motiv → ${a.err} ${a.msg} ${a.detail}`)
    const b = await transfer(db, { cheie: randomUUID(), sursa: 3, dest: 1, litri: 10, data: AZI })
    cere(refuz(b, 'PT409', 'STOC_NECUNOSCUT'), `stoc: necunoscut (NULL) fără motiv → ${b.err} ${b.msg}`)
    const b2 = await transfer(db, { cheie: randomUUID(), sursa: 3, dest: 1, litri: 10, data: AZI, motiv: ' \t ' })
    cere(refuz(b2, 'PT409', 'STOC_NECUNOSCUT'), `stoc: motivul doar din spații = lipsă → ${b2.err} ${b2.msg}`)
    cere(await stocuri(db) === st && await nrTr(db) === n0 && await nrContor(db) === c0, 'stoc: refuzurile nu scriu nimic (stocuri, registru, contor)')
    // cu motiv: trece, motivul e păstrat; stocul necunoscut rămâne necunoscut
    const s1 = await stoc(db, 1)
    const c = await transfer(db, { cheie: randomUUID(), sursa: 3, dest: 1, litri: 10, data: AZI, motiv: '  stoc necitit la pompă  ' })
    const mc = c.ok ? await val(db, 'SELECT motiv_stoc FROM public.logistica_transferuri_rezervor WHERE id = $1', [c.id]) : null
    cere(c.ok === true && mc === 'stoc necitit la pompă' && await stoc(db, 3) === null && await stoc(db, 1) === s1 + 10 && c.stoc_sursa_dupa === null,
      `stoc: necunoscut cu motiv → ${JSON.stringify(c)}, motiv „${mc}”, stoc sursă ${await stoc(db, 3)}`)
    // destinația necunoscută: rămâne necunoscută (NULL + q = NULL, nu q)
    const d = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 3, litri: 5, data: AZI })
    cere(d.ok === true && await stoc(db, 3) === null && d.stoc_destinatie_dupa === null, `stoc: destinația necunoscută rămâne necunoscută → ${JSON.stringify(d)}`)
    // capacitatea: semnalată, nu refuzată (rezervorul 6: 900 / 1000)
    const e = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 6, litri: 200, data: AZI })
    cere(e.ok === true && e.depaseste_capacitate === true && await stoc(db, 6) === 1100, `capacitate: depășirea semnalată, nu refuzată → ${JSON.stringify(e)}`)
  }
  if (vrea('refuzuri')) {
    const st = await stocuri(db), n0 = await nrTr(db), c0 = await nrContor(db)
    const P = { sursa: 1, dest: 2, litri: 1, data: AZI }
    const cazuri = [
      ['fără cheie', { cheie: null }, 'PT400', 'CHEIE_LIPSA'],
      ['fără sursă', { sursa: null }, 'PT400', 'REZERVOR_LIPSA'],
      ['același rezervor', { dest: 1 }, 'PT400', 'ACELASI_REZERVOR'],
      ['cantitate 0', { litri: 0 }, 'PT400', 'CANTITATE_INVALIDA'],
      ['cantitate negativă', { litri: -5 }, 'PT400', 'CANTITATE_INVALIDA'],
      ['cantitate cu 3 zecimale', { litri: 12.345 }, 'PT400', 'CANTITATE_INVALIDA'],
      ['cantitate peste 200.000', { litri: 200000.01 }, 'PT400', 'CANTITATE_INVALIDA'],
      ['data de mâine (România)', { data: plusZile(AZI, 1) }, 'PT400', 'DATA_INVALIDA'],
      ['data înainte de 2020', { data: '2019-12-31' }, 'PT400', 'DATA_INVALIDA'],
      ['fără dată', { data: null }, 'PT400', 'DATA_INVALIDA'],
      ['observații peste 500', { obs: 'x'.repeat(501) }, 'PT400', 'OBSERVATII_INVALIDE'],
      ['motiv de 2 caractere', { motiv: 'ab' }, 'PT400', 'MOTIV_STOC_INVALID'],
      ['rezervor inexistent', { dest: 999 }, 'PT404', 'REZERVOR_INEXISTENT'],
      ['rezervor inactiv', { dest: 4 }, 'PT409', 'REZERVOR_INACTIV'],
      ['stație externă', { dest: 5 }, 'PT409', 'REZERVOR_NU_E_PROPRIU'],
    ]
    for (const [et, alt, sqlstate, cod] of cazuri) {
      const r = await transfer(db, { cheie: randomUUID(), ...P, ...alt })
      cere(refuz(r, sqlstate, cod) && !!r.hint, `refuz: ${et} → ${r.err} ${r.msg} (așteptat ${sqlstate} ${cod})`)
    }
    // limitele acceptate: 200.000 fix și 2 zecimale (cu motiv, sursa nu are atât)
    const lim = await transfer(db, { cheie: randomUUID(), ...P, litri: 200000, motiv: 'proba limitei' })
    cere(lim.ok === true, `limita: 200.000 L cu motiv → ${JSON.stringify(lim)}`)
    if (lim.ok) await db.query(`SELECT 1`)
    const n1 = await nrTr(db)
    cere(n1 === n0 + 1, `refuzuri: doar cazul-limită a scris (${n1 - n0})`)
    // starea de dinainte: anulez cazul-limită ca să nu încurce restul
    if (lim.ok) await anuleaza(db, { id: lim.id, cheie: randomUUID(), motiv: 'proba limitei' })
    cere(await stocuri(db) === st && (await nrContor(db)) >= c0, 'refuzuri: stocurile la loc după anularea cazului-limită')
  }
  if (vrea('zi')) {
    // ziua = România, oricare ar fi fusul sesiunii: la orice oră, unul din fusurile extreme are altă zi decât București
    for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const a = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: AZI }, { tz })
      cere(a.ok === true, `zi: azi (${AZI}) cu sesiunea în ${tz} → ${JSON.stringify(a)}`)
      if (a.ok) await anuleaza(db, { id: a.id, cheie: randomUUID(), motiv: 'proba zilei' })
      const b = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: plusZile(AZI, 1) }, { tz })
      cere(refuz(b, 'PT400', 'DATA_INVALIDA'), `zi: mâine cu sesiunea în ${tz} → ${b.err || JSON.stringify(b)}`)
    }
  }
  if (vrea('numar')) {
    // anul DATEI transferului: un transfer datat anul trecut primește numărul anului trecut; peste 9999 numărul crește (nu se taie la 4 cifre)
    const anTrecut = `${AN - 1}-12-31`
    const a = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: anTrecut })
    const ultimAn = Number(await val(db, 'SELECT max(secventa)::int AS m FROM public.logistica_transferuri_rezervor WHERE an = $1', [AN - 1]))
    cere(a.ok === true && a.numar_aviz === `TR-${AN - 1}-${String(ultimAn).padStart(4, '0')}`, `numar: anul datei → ${JSON.stringify(a)}`)
    await db.exec('RESET ROLE')
    await db.query('UPDATE public.logistica_transferuri_rezervor_contor SET ultima = 9999 WHERE an = $1', [AN])
    const b = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: AZI })
    cere(b.ok === true && b.numar_aviz === `TR-${AN}-10000`, `numar: după 9999 → ${JSON.stringify(b)}`)
    for (const x of [a, b]) if (x.ok) await anuleaza(db, { id: x.id, cheie: randomUUID(), motiv: 'proba numarului' })
  }
  if (vrea('view')) {
    // un transfer neanulat (2 → 6, cu motiv: Oscar 2 e negativ) și unul anulat (1 → 3), ca view-ul să aibă ce deosebi
    const va = await transfer(db, { cheie: randomUUID(), sursa: 2, dest: 6, litri: 12.25, data: AZI, motiv: 'proba view' })
    const vb = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 3, litri: 30, data: AZI })
    const vc = vb.ok ? await anuleaza(db, { id: vb.id, cheie: randomUUID(), motiv: 'proba view' }) : vb
    cere(va.ok === true && vc.ok === true, `view: transferurile probei ${JSON.stringify(va)} ${JSON.stringify(vc)}`)
    // delta, calculată INDEPENDENT (L25): achiziții − alimentări + transferuri neanulate intrate − ieșite, din rândurile brute
    const rows = (await caRol(db, 'authenticated', U.viewer, 'SELECT id, stoc_raportat::text AS s, delta_calc::text AS d, delta_neexplicat_baseline::text AS b, total_achizitii_istoric::text AS ta, total_alimentari_istoric::text AS tl FROM public.v_rezervor_consistenta ORDER BY id')).rows || []
    await db.exec('RESET ROLE')
    const ach = (await db.query('SELECT rezervor_id AS r, cantitate_litri::text AS c FROM public.logistica_achizitii_vrac')).rows
    const ali = (await db.query('SELECT rezervor_id AS r, cantitate_litri::text AS c FROM public.logistica_alimentari WHERE rezervor_id IS NOT NULL')).rows
    const tr = (await db.query('SELECT rezervor_sursa_id AS s, rezervor_destinatie_id AS d, cantitate_litri::text AS c, anulat_la FROM public.logistica_transferuri_rezervor')).rows
    const rez = (await db.query('SELECT id, stoc_curent_litri::text AS s FROM public.logistica_rezervoare WHERE activ ORDER BY id')).rows
    const sum = (l, f) => l.filter(f).reduce((a, x) => a + Math.round(Number(x.c) * 100), 0)
    const dif = []
    for (const z of rez) {
      const d = sum(ach, x => x.r === z.id) - sum(ali, x => x.r === z.id) + sum(tr, x => x.d === z.id && !x.anulat_la) - sum(tr, x => x.s === z.id && !x.anulat_la)
      const v = rows.find(x => x.id === z.id)
      const b = z.s === null ? null : Math.round(Number(z.s) * 100) - d
      if (!v || Math.round(Number(v.d) * 100) !== d || (b === null ? v.b !== null : Math.round(Number(v.b) * 100) !== b)
        || Math.round(Number(v.ta) * 100) !== sum(ach, x => x.r === z.id) || Math.round(Number(v.tl) * 100) !== sum(ali, x => x.r === z.id))
        dif.push(`R${z.id}: view ${JSON.stringify(v)} ≠ delta ${d / 100} / baseline ${b === null ? null : b / 100}`)
    }
    cere(rows.length === rez.length && dif.length === 0 && tr.some(x => x.anulat_la) && tr.some(x => !x.anulat_la),
      `view: delta_calc / delta_neexplicat_baseline = istoricul + transferurile neanulate (${rows.length} rezervoare, ${tr.length} transferuri) ${dif.join(' | ')}`)
    const sr = await caRol(db, 'service_role', null, 'SELECT count(*)::int AS n FROM public.v_rezervor_consistenta')
    cere(!sr.err, `view: service_role îl citește → ${sr.err || 'ok'}`)
  }
  if (vrea('anulare')) {
    const s1 = await stoc(db, 1), s2 = await stoc(db, 2)
    const t = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 40, data: AZI })
    const k = randomUUID()
    const a = await anuleaza(db, { id: t.id, cheie: k, motiv: '  greșit introdus  ' })
    const row = await q1(db, 'SELECT anulat_la IS NOT NULL AS an, anulat_de::text AS ad, anulat_de_nume AS anm, motiv_anulare AS m, cheie_anulare::text AS k, cantitate_litri::text AS c FROM public.logistica_transferuri_rezervor WHERE id = $1', [t.id ?? -1])
    cere(t.ok && a.ok === true && a.deja === false && a.numar_aviz === t.numar_aviz && await stoc(db, 1) === s1 && await stoc(db, 2) === s2
      && row?.an === true && row.ad === U.editor && row.anm === 'EDITOR_T UNU' && row.m === 'greșit introdus' && row.k === k && row.c === '40.00',
      `anulare: stocurile înapoi (${await stoc(db, 1)}, ${await stoc(db, 2)}), rândul păstrat ${JSON.stringify(row)} → ${JSON.stringify(a)}`)
    const a2 = await anuleaza(db, { id: t.id, cheie: k, motiv: 'greșit introdus' })
    cere(a2.ok === true && a2.deja === true && await stoc(db, 1) === s1 && await stoc(db, 2) === s2, `anulare: retrimiterea → ${JSON.stringify(a2)}`)
    for (const [et, p, o] of [['altă cheie', { id: t.id, cheie: randomUUID(), motiv: 'a doua' }], ['aceeași cheie, alt motiv', { id: t.id, cheie: k, motiv: 'alt motiv' }],
      ['aceeași cheie, alt cont', { id: t.id, cheie: k, motiv: 'greșit introdus' }, { uid: U.owner }]]) {
      const r = await anuleaza(db, p, o)
      cere(refuz(r, 'PT409', 'DEJA_ANULAT') && await stoc(db, 1) === s1 && await stoc(db, 2) === s2, `anulare: a doua (${et}) → ${r.err} ${r.msg}`)
    }
    const t2 = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: AZI })
    const r3 = await anuleaza(db, { id: t2.id, cheie: k, motiv: 'cheia altei anulari' })
    cere(refuz(r3, 'PT409', 'CHEIE_ALTA'), `anulare: cheia altei anulări → ${r3.err} ${r3.msg}`)
    for (const [et, p, cod, sqlstate] of [['motiv gol', { id: t2.id, cheie: randomUUID(), motiv: '   ' }, 'MOTIV_ANULARE_INVALID', 'PT400'],
      ['motiv de 2', { id: t2.id, cheie: randomUUID(), motiv: 'ab' }, 'MOTIV_ANULARE_INVALID', 'PT400'], ['fără cheie', { id: t2.id, motiv: 'motiv bun' }, 'CHEIE_LIPSA', 'PT400'],
      ['inexistent', { id: 999999, cheie: randomUUID(), motiv: 'motiv bun' }, 'TRANSFER_INEXISTENT', 'PT404']]) {
      const r = await anuleaza(db, p)
      cere(refuz(r, sqlstate, cod), `anulare: ${et} → ${r.err} ${r.msg}`)
    }
    const r4 = await anuleaza(db, { id: t2.id, cheie: randomUUID(), motiv: 'fara drept' }, { uid: U.viewer })
    cere(refuz(r4, '42501'), `anulare: viewer → ${r4.err}`)
    await anuleaza(db, { id: t2.id, cheie: randomUUID(), motiv: 'curatenie proba' })
    // destinația sub zero după anulare: permisă, semnalată (rezervorul 6 primește 50, consumă 1000 prin alimentare, apoi anulare)
    const t3 = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 6, litri: 50, data: AZI })
    await db.exec('RESET ROLE')
    await db.query('INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id) VALUES (103, $1, 1000, 6)', [AZI])
    const s6 = await stoc(db, 6)
    const a5 = await anuleaza(db, { id: t3.id, cheie: randomUUID(), motiv: 'dupa consum' })
    cere(a5.ok === true && a5.destinatie_sub_zero === (s6 - 50 < 0) && await stoc(db, 6) === s6 - 50, `anulare: destinația coboară (${s6} → ${await stoc(db, 6)}) → ${JSON.stringify(a5)}`)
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
  ok(await md5View(db) === MD5_VECHI, `view-ul din schelet (textul extras) dă pe PG17 md5 ${await md5View(db)} = producția ${MD5_VECHI}`)
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  // view schimbat (o coloană în plus) / fără security_invoker / funcția de drept altfel / trigger pe rezervoare = refuz, nimic creat
  const VIEW = SCHELET.slice(SCHELET.indexOf('CREATE VIEW public.v_rezervor_consistenta'))
  await db.exec(VIEW.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW').replace("  WHERE r.activ = true;", "  WHERE r.activ IS TRUE;"))
  ok(/definitia v_rezervor_consistenta nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'definiția view-ului schimbată = refuz')
  await db.exec(VIEW.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW'))
  await db.exec('ALTER VIEW public.v_rezervor_consistenta SET (security_invoker = off)')
  ok(/security_invoker = on/.test(await eroare(aplicaMig(db)) || ''), 'view fără security_invoker = refuz')
  await db.exec('ALTER VIEW public.v_rezervor_consistenta SET (security_invoker = on)')
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_logistica_alocari_poate_scrie() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$ SELECT auth.uid() IS NOT NULL $fn$`)
  ok(/fn_logistica_alocari_poate_scrie\(\) lipseste sau nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'funcția de drept altfel = refuz')
  await db.exec(SCHELET.slice(SCHELET.indexOf('CREATE FUNCTION public.fn_logistica_alocari_poate_scrie'), SCHELET.indexOf('-- view-ul: textul EXACT')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  await db.exec(`CREATE FUNCTION public.t_strain() RETURNS trigger LANGUAGE plpgsql AS $x$ BEGIN RETURN NEW; END $x$;
    CREATE TRIGGER t_strain BEFORE UPDATE ON public.logistica_rezervoare FOR EACH ROW EXECUTE FUNCTION public.t_strain()`)
  ok(/logistica_rezervoare are trigger-e nerevizuite/.test(await eroare(aplicaMig(db)) || ''), 'un trigger pe logistica_rezervoare = refuz')
  await db.exec('DROP TRIGGER t_strain ON public.logistica_rezervoare; DROP FUNCTION public.t_strain()')
  const s0b = await STARE(db)
  const difS = Object.keys(s0).filter(k => s0[k] !== s0b[k])
  ok(difS.length === 0, 'după refuzuri: starea identică (nimic creat, view-ul și drepturile la loc)' + (difS.length ? ' — diferă: ' + difS.map(k => `${k}: ${s0[k]} ≠ ${s0b[k]}`).join(' | ').slice(0, 900) : ''))
  // lock-ul de preflight: ALTER VIEW … OWNER TO postgres ia ACCESS EXCLUSIVE doar pe view (LOCK TABLE pe view ar lua și tabelele)
  await db.exec('RESET ROLE; BEGIN; ALTER VIEW public.v_rezervor_consistenta OWNER TO postgres;')
  const lk = (await db.query(`SELECT c.relname::text AS r, l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'
    AND c.relname IN ('v_rezervor_consistenta', 'logistica_rezervoare', 'logistica_alimentari', 'logistica_achizitii_vrac') ORDER BY 1, 2`)).rows
  await db.exec('ROLLBACK')
  ok(lk.length === 1 && lk[0].r === 'v_rezervor_consistenta' && lk[0].mode === 'AccessExclusiveLock', `lock-ul de preflight: ${JSON.stringify(lk)}`)
  await db.exec('BEGIN; LOCK TABLE public.v_rezervor_consistenta IN ACCESS EXCLUSIVE MODE;')
  const lk2 = (await db.query(`SELECT c.relname::text AS r FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = pg_backend_pid() AND l.mode = 'AccessExclusiveLock' ORDER BY 1`)).rows.map(x => x.r)
  await db.exec('ROLLBACK')
  ok(lk2.includes('logistica_alimentari'), `(de ce nu LOCK TABLE: pe view blochează recursiv și tabelele: ${lk2.join(', ')})`)
  // aplicarea
  let j = null
  try { j = await aplicaMig(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j), 'aplicarea ca runnerul (postgres NOSUPERUSER, READ COMMITTED, marcaj)')
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare = refuz')
  const nou = await md5View(db)
  console.log(`     md5 al definiției noi (pg_get_viewdef, PG 17.5): ${nou}`)
  ok(MD5_NOU_REV === nou, `revenirea cere exact md5-ul definiției noi (${MD5_NOU_REV})`)
  await db.close()
}

// baza principală (aplicată)
const DB = await bazaNoua()
const S_INAINTE = await STARE(DB)
await aplicaMig(DB)

if (ruleaza('t1')) {
  console.log('t1. drepturile, GATE 0e')
  const ab = await verifica(DB, { doar: ['drepturi'] })
  ok(ab.length === 0, 'drepturi' + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
  const C0E = citeste('scripts/control_0e.sql')
  const g0e = async db => (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`)
  const dbB = await bazaNoua(); const inainte = await g0e(dbB); await dbB.close()
  const dupa = await g0e(DB)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte) && !dupa.some(x => /transfer_rezervor/.test(x)), `GATE 0e (scripts/control_0e.sql): ${inainte.length} → ${dupa.length} rânduri, niciunul al funcțiilor noi`)
  // ștergerea unui rezervor cu transferuri = refuzată (istoricul rămâne); fără transferuri = ca înainte
  const t = await transfer(DB, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 1, data: AZI })
  const del = await caRol(DB, 'authenticated', U.editor, 'DELETE FROM public.logistica_rezervoare WHERE id = 2')
  ok(t.ok && del.err === '23503', `ștergerea unui rezervor cu transferuri → ${del.err || 'TRECE'}`)
  await anuleaza(DB, { id: t.id, cheie: randomUUID(), motiv: 'curatenie t1' })
}

if (ruleaza('t2') || ruleaza('t3')) {
  console.log('t2–t3. transferul și anularea pe toate ramurile')
  const doar = [...(ruleaza('t2') ? ['transfer', 'stoc', 'refuzuri', 'zi', 'numar'] : []), ...(ruleaza('t3') ? ['anulare'] : []), 'view']
  const ab = await verifica(DB, { doar })
  ok(ab.length === 0, `comportamentul (${doar.join(', ')})` + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
}

if (ruleaza('t4')) {
  console.log('t4. revenirea')
  ok(/garda start invalida/.test(await eroare(revino(DB, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(await bazaNoua())) || ''), 'revenirea pe o bază fără migrare = refuz')
  const db = await bazaNoua()
  const s0 = await STARE(db)
  await aplicaMig(db)
  const t = await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 7, data: AZI })
  await anuleaza(db, { id: t.id, cheie: randomUUID(), motiv: 'anulat, dar istoric' })
  const e1 = await eroare(revino(db))
  ok(/exista 1 transferuri si 1 randuri de contor/.test(e1 || ''), `revenirea cu un transfer (anulat) = refuz: ${(e1 || 'TRECE').slice(0, 140)}`)
  await db.exec('RESET ROLE; DELETE FROM public.logistica_transferuri_rezervor')
  const e2 = await eroare(revino(db))
  ok(/exista 0 transferuri si 1 randuri de contor/.test(e2 || ''), `revenirea cu contor = refuz: ${(e2 || 'TRECE').slice(0, 140)}`)
  await db.exec('DELETE FROM public.logistica_transferuri_rezervor_contor')
  const v = await val(db, `SELECT pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true) AS v`)
  await db.exec(`CREATE OR REPLACE VIEW public.v_rezervor_consistenta WITH (security_invoker = on) AS ${v.replace('WHERE r.activ = true', 'WHERE r.activ IS TRUE')}`)
  ok(/nu e definitia pusa de migrare/.test(await eroare(revino(db)) || ''), 'view schimbat după migrare = refuz al revenirii')
  await db.exec(`CREATE OR REPLACE VIEW public.v_rezervor_consistenta WITH (security_invoker = on) AS ${v}`)
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const s1 = await STARE(db)
  const difR = Object.keys(s0).filter(k => s0[k] !== s1[k])
  ok(Array.isArray(jr) && difR.length === 0, 'aplicare → revenire: schema, drepturile, view-ul (md5 vechi, security_invoker) și stocurile = starea de dinainte'
    + (difR.length ? ' — diferă: ' + difR.map(k => `${k}: ${s0[k]} ≠ ${s1[k]}`).join(' | ').slice(0, 900) : ''))
  await aplicaMig(db)
  const ab = await verifica(db, { doar: ['transfer', 'anulare', 'view'] })
  ok(ab.length === 0, 'reaplicarea după revenire: comportamentul' + (ab.length ? ': ' + ab.join(' | ') : ''))
  await db.exec('RESET ROLE; DELETE FROM public.logistica_transferuri_rezervor; DELETE FROM public.logistica_transferuri_rezervor_contor')
  let jr2 = null
  try { jr2 = await revino(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(jr2) && await md5View(db) === MD5_VECHI, 'a doua revenire (după reaplicare): view-ul vechi la loc')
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
    ['fără refuzul stocului insuficient', [['  IF v_src.stoc_curent_litri < p_cantitate AND v_motiv IS NULL THEN', '  IF false THEN']], ['stoc']],
    ['stocul NULL tratat ca suficient', [['  IF v_src.stoc_curent_litri IS NULL AND v_motiv IS NULL THEN', '  IF false THEN']], ['stoc']],
    ['stocul NULL tratat ca 0 (coalesce)', [['  IF v_src.stoc_curent_litri IS NULL AND v_motiv IS NULL THEN', '  IF false THEN'], ['  IF v_src.stoc_curent_litri < p_cantitate AND v_motiv IS NULL THEN', '  IF coalesce(v_src.stoc_curent_litri, 0) < p_cantitate AND v_motiv IS NULL THEN']], ['stoc']],
    ['destinația necunoscută devine număr', [['SET stoc_curent_litri = r.stoc_curent_litri + p_cantitate WHERE r.id = p_destinatie', 'SET stoc_curent_litri = coalesce(r.stoc_curent_litri, 0) + p_cantitate WHERE r.id = p_destinatie']], ['stoc']],
    ['fără verificarea cheii existente', [['  IF FOUND THEN\n    IF v_ex.rezervor_sursa_id', '  IF false THEN\n    IF v_ex.rezervor_sursa_id']], ['transfer']],
    ['cheia comparată fără cantitate', [['AND v_ex.cantitate_litri = p_cantitate\n', '\n']], ['transfer']],
    ['cheia comparată fără cont', [['\n       AND v_ex.creat_de = v_uid THEN', ' THEN']], ['transfer']],
    ['cheia comparată fără motiv', [[' AND v_ex.motiv_stoc IS NOT DISTINCT FROM v_motiv', '']], ['transfer']],
    ['zecimalele în plus rotunjite în tăcere', [[' OR p_cantitate <> round(p_cantitate, 2) THEN', ' THEN']], ['refuzuri']],
    ['rezervorul inactiv acceptat', [['  IF v_src.activ IS NOT TRUE OR v_dst.activ IS NOT TRUE THEN', '  IF false THEN']], ['refuzuri']],
    ['stația externă acceptată', [["  IF v_src.tip IS DISTINCT FROM 'rezervor_propriu' OR v_dst.tip IS DISTINCT FROM 'rezervor_propriu' THEN", '  IF false THEN']], ['refuzuri']],
    ['ziua sesiunii în loc de România', [["  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;\n  v_obs", '  v_azi date := current_date;\n  v_obs']], ['zi']],
    ['numărul tăiat la 4 cifre', [['  v_numar := \'TR-\' || v_an::text || \'-\' || lpad(v_secv::text, greatest(4, length(v_secv::text)), \'0\');', '  v_numar := \'TR-\' || v_an::text || \'-\' || lpad(v_secv::text, 4, \'0\');']], ['numar']],
    ['contorul pe anul de azi, nu pe anul datei', [['  v_an := extract(year FROM p_data)::integer;', '  v_an := extract(year FROM v_azi)::integer;']], ['numar']],
    ['anularea nu dă înapoi destinația', [['  UPDATE public.logistica_rezervoare r SET stoc_curent_litri = r.stoc_curent_litri - v_t.cantitate_litri WHERE r.id = v_t.rezervor_destinatie_id RETURNING r.stoc_curent_litri INTO v_dst_dupa;\n  GET DIAGNOSTICS v_n = ROW_COUNT;\n  IF v_n <> 1 THEN RAISE EXCEPTION \'stocul destinatiei nu s-a putut scrie\'; END IF;\n\n  RETURN jsonb_build_object(\'ok\', true, \'deja\', false, \'id\', v_t.id', '  RETURN jsonb_build_object(\'ok\', true, \'deja\', false, \'id\', v_t.id']], ['anulare']],
    ['a doua anulare acceptată', [['  IF v_t.anulat_la IS NOT NULL THEN\n    -- retrimiterea', '  IF false THEN\n    -- retrimiterea']], ['anulare']],
    ['anularea fără verificarea cheii altei anulări', [['  IF EXISTS (SELECT 1 FROM public.logistica_transferuri_rezervor t WHERE t.cheie_anulare = p_cheie) THEN', '  IF false THEN']], ['anulare']],
    ['view-ul numără și transferurile anulate (destinația)', [['      FROM logistica_transferuri_rezervor t\n      WHERE t.anulat_la IS NULL\n      UNION ALL', '      FROM logistica_transferuri_rezervor t\n      UNION ALL']], ['view']],
    ['view-ul cu semnul ieșirilor inversat', [['COALESCE(sum(x.iesiri), 0::numeric) AS total_tr_out', '(-COALESCE(sum(x.iesiri), 0::numeric)) AS total_tr_out']], ['view']],
    ['RPC-urile lăsate la anon', [['  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) FROM PUBLIC, anon, authenticated, service_role;', '  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) FROM PUBLIC, authenticated, service_role;']], ['drepturi']],
    ['scriere directă lăsată (fără REVOKE pe tabele)', [['REVOKE ALL ON TABLE public.logistica_transferuri_rezervor, public.logistica_transferuri_rezervor_contor FROM PUBLIC, anon, authenticated, service_role;\n', '']], ['drepturi']],
    ['dreptul de Logistică neverificat', [["  IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN RAISE EXCEPTION 'fara drept de scriere in Logistica' USING ERRCODE = 'insufficient_privilege'; END IF;\n  -- forma", '  -- forma']], ['drepturi']],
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
  // revenirea fără garda de date: trebuie să refuze cu transferuri
  {
    const text = aplica(REV, [['  IF v_t > 0 OR v_c > 0 THEN', '  IF false THEN']])
    const db = await bazaNoua()
    await aplicaMig(db)
    await transfer(db, { cheie: randomUUID(), sursa: 1, dest: 2, litri: 3, data: AZI })
    const e = await eroare(revino(db, text))
    // verificarea din t4 („revenirea cu un transfer = refuz, cu mesajul gărzii”) pică pe mutant → prins
    ok(!/exista \d+ transferuri si \d+ randuri de contor/.test(e || ''), `mutantul revenirii „fără garda de date” e prins de verificarea t4 (revenirea mutantă: ${(e || 'a trecut și a șters registrul cu transferuri').slice(0, 100)})`)
    await db.close()
  }
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
