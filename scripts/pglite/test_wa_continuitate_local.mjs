// Proba LOCALĂ a migrării 20270209a (WhatsApp: starea conversațiilor în BD) pe PGlite — NU atinge nicio bază reală.
// Baza = scheletul supabase/tests/20270209a_wa_continuitate_schelet.sql (rolurile Supabase, auth, profiles, employees, privilegiile implicite periculoase)
//   + date sintetice (angajați fictivi, numere fictive, conturi fictive). Migrarea rulează ca runnerul: plafonul extins 15000 + marcajele prologului + pașii REALI L15 v2
//   (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (15000 + --plafon-extins / 2000), fișierele LF fără BOM, detectorul porților Izometrie („neatins” declarat și acceptat), LOCK-urile statice (setul de zi).
// 1. Aplicarea prin pașii runnerului; reaplicarea = refuz, nimic schimbat.
// 2. Comportament, ca rolurile reale: rolul de server (SET SESSION AUTHORIZATION wa_colector), owner / non-owner (authenticated cu JWT), anon, service_role:
//    contacte / fire (RLS + trigger-e: proveniență, versiune CAS, tranziții, imuabilitate, fără DELETE), lista albă, colectarea (dedup, „diferite”, lotul invalid = nimic
//    scris), progresul (doar după persistare, golul), coada (cheie idempotentă, CONFLICT_CHEIE, preluare / lacăt / generație / repreluare după expirare, noaptea,
//    marcare sent cu jurnal atomic, incert → owner rezolvă), prelucrarea mesajelor, retenția (90 de zile), scrierile directe refuzate, vederea.
// 3. Dry-run-ul de pe clonă (supabase/tests/20270209a_wa_continuitate_dryrun.sql): toate blocurile OK, ROLLBACK, nimic rămas.
// 4. Reveniri: aplicare → revenire → starea inițială EXACT → reaplicare; refuzurile (cu date; nearmată; cu o funcție schimbată), nimic schimbat.
// 5. L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte o rescrie); livrarea aprobată cu garda finală reală; --scrie-detalii rescrie blocurile
//    DETALII / STRUCTURA din revenire (apoi proba se reia și le verifică).
// 6. MUTANȚI pe textul migrării (o înlocuire unică fiecare): verificările comportamentale îi prind.
// 7. Paritatea ajutătoarelor cu scripturile Python (supabase/tests/20270209a_wa_paritate.json: numere, hash-uri, noaptea).
// ROLUL DE LIVRARE = postgres NOSUPERUSER, ca pe producție (pregătirea de pe clonă, 07.12.2026): bootstrap-ul PGlite (oid 10) e redenumit supabase_admin,
//   postgres e un rol obișnuit LOGIN CREATEROLE CREATEDB (NU superuser), proprietarul bazei, al tabelelor din schelet și membru în anon / authenticated /
//   service_role (ca pe producție); sesiunea rulează ca postgres (SET SESSION AUTHORIZATION, deci și RESET ROLE revine la postgres). Toate aplicările,
//   revenirile, dry-run-ul, mutanții și citirile „ca postgres” rulează așa; rolul de server = SET LOCAL SESSION AUTHORIZATION wa_colector (sesiune ca la LOGIN).
// Poarta 0e: scripts/control_0e.sql (neschimbat) rulat după aplicare și după revenire = 0 rânduri.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_wa_continuitate_local.mjs [--scrie-obiecte] [--scrie-detalii]
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite)
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'wa_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const sha256 = s => createHash('sha256').update(s, 'utf8').digest('hex')
const N = '20270209a_wa_continuitate'
const F_M = `supabase/migrations/${N}.sql`, F_R = `supabase/revenire/${N}_ROLLBACK.sql`, F_SCHELET = 'supabase/tests/20270209a_wa_continuitate_schelet.sql'
const F_OB = `supabase/tests/${N}.l15.obiecte.tsv`, F_DRY = `supabase/tests/${N}_dryrun.sql`, F_PREV = `supabase/tests/${N}_preview.sql`, F_PAR = 'supabase/tests/20270209a_wa_paritate.json'
const F_TEST = 'scripts/pglite/test_wa_continuitate_local.mjs'
const SCHELET = citeste(F_SCHELET), M = citeste(F_M)
let R = citeste(F_R)
const PLAFON = 15000, PLAFON_REV = 2000   // plafonul EXTINS (acordul owner-ului 08.12.2026), cu --plafon-extins

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { const n = t.split(din).length - 1; if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}
const corpFn = (text, nume) => { const i = text.indexOf(`CREATE FUNCTION ${nume}(`); if (i < 0) throw new Error('lipseste ' + nume); const a = text.indexOf('AS $f$', i) + 'AS $f$'.length; return text.slice(a, text.indexOf('$f$;', a)) }
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try { return { ok: true, out: execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
const ziRelatii = fisier => { try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" - ""', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } } }

const U = { OWNER: '00000000-0000-4000-8000-0000000209a1', NIMIC: '00000000-0000-4000-8000-0000000209a2', OWNER2: '00000000-0000-4000-8000-0000000209a3' }
// angajații fictivi 1 / 2 / 3 (al treilea inactiv); numerele sunt fictive (prefix 4071 + cifre)
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.NIMIC}'), ('${U.OWNER2}');
INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('${U.OWNER}', 'OWNER', 'teren', true), ('${U.NIMIC}', 'NIMIC', 'teren', false), ('${U.OWNER2}', 'OWNER2', 'teren', true);
INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT UNU', 'Executie', true), ('ANGAJAT DOI', 'Logistica', true), ('ANGAJAT TREI', 'HR', false);`

async function livreaza(db, text, { nume = N, plafon = PLAFON, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: m => note.push(m.message) })
    await db.exec(final, { onNotice: m => note.push(m.message) })
    return { ok: true, note }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message) + (e.where ? ' @ ' + String(e.where).slice(0, 160) : ''), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text, o = {}) => livreaza(db, text, { nume: N + '_ROLLBACK', plafon: PLAFON_REV, ag: false, ...o })
// rolurile ca pe producție: bootstrap-ul (oid 10) = supabase_admin; postgres = NOSUPERUSER CREATEROLE CREATEDB, proprietarul bazei
const ROLURI_PROD = `CREATE ROLE boot_tmp SUPERUSER; SET SESSION AUTHORIZATION boot_tmp; ALTER ROLE postgres RENAME TO supabase_admin;
CREATE ROLE postgres LOGIN NOSUPERUSER CREATEROLE CREATEDB INHERIT; SET SESSION AUTHORIZATION supabase_admin; DROP ROLE boot_tmp;
DO $x$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $x$;`
// după schelet (rulat de supabase_admin): proprietarul tabelelor / schemei de istoric = postgres, privilegiile implicite ale LUI postgres în public (cele pe care
// migrarea le revocă), USAGE pe auth + drepturile pe auth.users (pe producție: privilegiile implicite ale supabase_auth_admin în auth dau tot lui postgres; dry-run-ul
// inserează conturi sintetice) și apartenența la rolurile API (ca pe producție); apoi sesiunea devine postgres
const SCHELET_POSTGRES = `DO $x$ DECLARE r record; BEGIN
  FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO postgres', r.relname); END LOOP;
END $x$;
ALTER SCHEMA supabase_migrations OWNER TO postgres; ALTER TABLE supabase_migrations.schema_migrations OWNER TO postgres;
GRANT USAGE ON SCHEMA auth TO postgres;
GRANT ALL ON TABLE auth.users TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
GRANT anon, authenticated, service_role TO postgres;`
async function bazaGoala() {
  const db = await PGlite.create()
  await db.exec(ROLURI_PROD); await db.exec(SCHELET); await db.exec(SCHELET_POSTGRES); await db.exec(DATE)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  return db
}
const POARTA_0E = readFileSync(join(ROOT, 'scripts/control_0e.sql'), 'utf8')
const poarta0e = async db => (await db.query(POARTA_0E)).rows.map(r => `${r.functie} | ${r.motive}`)
async function bazaNoua({ migrare = M } = {}) {
  const db = await bazaGoala()
  const r = await livreaza(db, migrare)
  if (!r.ok) throw new Error('migrarea nu se aplică pe schelet: ' + r.eroare)
  return db
}
// starea structurală (ACL-urile sortate) + rolul + numărătorile vecinilor
const Q_STARE = `SELECT (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C")
      FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'wa%' OR c.relname IN ('employees', 'profiles')) AS pol,
  (SELECT string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
      FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND (c.relname LIKE 'wa%' OR c.relname IN ('employees', 'profiles'))) AS tg,
  (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
       FROM aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ';' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'wa%' OR c.relname LIKE 'v_wa%' OR c.relname IN ('employees', 'profiles')) AND c.relkind IN ('r', 'S', 'v')) AS acl,
  (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attnum)
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'wa%' OR c.relname LIKE 'v_wa%' OR c.relname IN ('employees', 'profiles')) AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped) AS col,
  (SELECT string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY c.relname, k.conname COLLATE "C") FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE (c.relname LIKE 'wa%' OR c.relname IN ('employees', 'profiles')) AND k.contype <> 'n') AS con,
  (SELECT string_agg(i.tablename || '.' || i.indexname || ':' || i.indexdef, ',' ORDER BY i.tablename, i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND (i.tablename LIKE 'wa%' OR i.tablename IN ('employees', 'profiles'))) AS idx,
  (SELECT string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':'
       || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
       || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE (p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa%') OR p.pronamespace = to_regnamespace('wa')) AS fn,
  (SELECT string_agg(r.rolname || ':' || r.rolcanlogin::text || ':' || r.rolinherit::text || ':' || r.rolbypassrls::text || ':' || r.rolconnlimit || ':' || coalesce(array_to_string(r.rolconfig, ';'), '-'), ';') FROM pg_roles r WHERE r.rolname = 'wa_colector') AS rol,
  (SELECT string_agg(n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || coalesce(n.nspacl::text, '-'), ';') FROM pg_namespace n WHERE n.nspname = 'wa') AS sch,
  (SELECT coalesce(pg_get_viewdef(to_regclass('public.v_wa_fire_rezumat')), 'LIPSA')) AS vedere,
  (SELECT count(*) FROM public.employees) AS n_emp, (SELECT count(*) FROM public.profiles) AS n_prof`
const stare = async db => JSON.stringify((await db.query(Q_STARE)).rows[0])
const difera = (a, b) => { const A = JSON.parse(a), B = JSON.parse(b); return Object.keys(A).filter(k => A[k] !== B[k]).map(k => { const x = String(A[k]).split(/[,;]/), y = String(B[k]).split(/[,;]/); return k + ': [' + x.filter(v => !y.includes(v)).slice(0, 3).join(' | ') + '] vs [' + y.filter(v => !x.includes(v)).slice(0, 3).join(' | ') + ']' }) }
// apel ca un cont (authenticated cu JWT pe ambele surse) sau ca anon / service_role (SET LOCAL ROLE, ca PostgREST); COMMIT separat: { c } (prima coloană) sau { code, message }
async function ca(db, rol, cont, sql, { proba = false } = {}) {
  const jwt = cont ? `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true); SELECT set_config('request.jwt.claims', '{"sub": "${U[cont]}", "role": "${rol}"}', true);` : ''
  // rolul de server se conectează cu LOGIN propriu: sesiune nouă (SET LOCAL SESSION AUTHORIZATION, revine la postgres la sfârșitul tranzacției); rolurile API ca
  // PostgREST: SET LOCAL ROLE din sesiunea postgres (membru, ca pe producție)
  await db.exec(`BEGIN; ${rol === 'wa_colector' ? 'SET LOCAL SESSION AUTHORIZATION wa_colector' : `SET LOCAL ROLE ${rol}`}; ${jwt}`)
  let r
  try { r = await db.query(sql) } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows, c: r.rows[0]?.[Object.keys(r.rows[0] || {})[0]] } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
// apel ca rolul de server (SET LOCAL SESSION AUTHORIZATION wa_colector: session_user = current_user = wa_colector, ca o conexiune LOGIN a lui; postgres
// NOSUPERUSER nu poate face SET ROLE wa_colector — are doar ADMIN implicit, fără SET — exact ca pe producție)
const srv = (db, sql) => ca(db, 'wa_colector', null, sql)
const own = (db, sql, cont = 'OWNER') => ca(db, 'authenticated', cont, sql)
const pg = async (db, sql) => { const r = await db.query(sql); return { rows: r.rows, c: r.rows[0]?.[Object.keys(r.rows[0] || {})[0]] } }
const cod = r => r?.c?.cod ?? r?.code ?? (r?.c?.ok === true ? 'OK' : JSON.stringify(r).slice(0, 80))
const J = o => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`
const K = n => `b0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const mesaj = (k, extra = {}) => ({ cheie_sursa: `false_4071000000${k}@c.us_${String(k).padStart(4, '0')}`, directie: 'primit', ora_mesaj: `2026-12-06T10:${String(k % 60).padStart(2, '0')}:00+02:00`, tip: 'text', text: 'mesaj de proba ' + k, ...extra })

// contactele și firele sintetice (owner, prin RLS); întoarce { c1, c2, f1, f2 }
async function fixturi(db) {
  const c1 = (await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '+40 710 000 001', 'Contact Unu') RETURNING id`)).c
  const c2 = (await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (2, '0710000002', 'Contact Doi') RETURNING id`)).c
  const f1 = (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema, acord_text, acord_referinta, intrebare_deschisa, termen_revenire) VALUES (${c1}, 'asistent', 'Cartea tehnica  Lot 1', 'acordul owner-ului pe tema X', 'ref-1', 'Ai primit PV-ul?', now() + interval '2 days') RETURNING id`)).c
  const f2 = (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c2}, 'owner', 'Consum motorina') RETURNING id`)).c
  return { c1, c2, f1, f2 }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-urile statice')
{
  for (const [f, p, x] of [[F_M, PLAFON, ['--plafon-extins']], [F_R, PLAFON_REV, []]]) {
    const v = validator(join(ROOT, f), '--plafon-tranzactie-ms', String(p), ...x)
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul cu ${p}: ${v.out}`)
  }
  const vx = validator(join(ROOT, F_M), '--plafon-tranzactie-ms', '2000')
  ok(!vx.ok && /PLAFON_DIFERIT/.test(vx.out) && !/PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea cu plafon 2000 = refuz PLAFON_DIFERIT (cere 15000)')
  const vs = validator(join(ROOT, F_M), '--plafon-tranzactie-ms', String(PLAFON))
  ok(!vs.ok && /PLAFON_EXTINS_DIFERIT/.test(vs.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT')
  const vf = validator(join(ROOT, F_M), '--fara-plafon')
  ok(!vf.ok && /PLAFON_LIPSA/.test(vf.out), 'migrarea fără plafon = refuz PLAFON_LIPSA')
  for (const f of [F_M, F_R, F_SCHELET, F_OB, F_DRY, F_PREV, F_PAR, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-1)[0].slice(0, 160))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(M) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(R) && !/GRANT[^;]*ON SCHEMA public/i.test(M), 'migrarea și revenirea declară „neatins” și nu dau drepturi pe schema public')
  const locks = t => t.split('\n').filter(l => /^\s*LOCK /.test(l))
  ok(locks(M).length === 1 && /^LOCK TABLE public\.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;$/.test(locks(M)[0]) && M.indexOf(locks(M)[0]) > M.indexOf('END $pre$;') && M.indexOf(locks(M)[0]) < M.indexOf('DO $stare$')
    && locks(R).length === 2 && R.indexOf(locks(R)[0]) > R.indexOf('END $pre$;') && R.indexOf(locks(R)[1]) < R.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(M + R),
    'LOCK-urile statice, la nivelul de sus, câte unul pe linie, ÎNAINTEA verificărilor de stare; nimic dinamic')
  const z = [F_M, F_R].map(f => ziRelatii(join(ROOT, f)))
  ok(z.every(x => x.ok) && z[0].out === 'public.employees' && z[1].out.split('\n').sort().join(',') === 'public.employees,public.wa_colectari,public.wa_contacte,public.wa_fire,public.wa_mesaje,public.wa_trimiteri',
    `verificarea de zi a runnerului citește setul din text: migrarea „${z[0].out}”; revenirea „${z[1].out.replace(/\n/g, ', ')}”`)
  const granturi = M.split('\n').filter(l => /^GRANT /.test(l)).map(l => M.slice(M.indexOf(l), M.indexOf(';', M.indexOf(l))))
  ok(granturi.length > 0 && granturi.every(g => !/\b(service_role|anon|PUBLIC)\b/.test(g)), `service_role / anon / PUBLIC nu primesc niciun drept (${granturi.length} GRANT-uri, doar authenticated / wa_colector)`)
  ok(!/session_user|current_user/.test(M.slice(M.indexOf('CREATE FUNCTION wa.refuz_json'), M.indexOf('-- ─── 8.'))), 'funcțiile de server nu verifică identitatea în corp (poarta = USAGE + EXECUTE, L08)')
}

console.log('1. aplicarea prin pașii runnerului; reaplicarea = refuz')
let S_INITIAL, S_APLICAT
{
  const db = await bazaGoala()
  ok((await pg(db, `SELECT session_user || '|' || current_user || '|' || current_setting('is_superuser') || '|' || (SELECT rolname FROM pg_roles WHERE oid = 10) || '|'
      || (SELECT rolsuper::text || ':' || rolcreaterole::text FROM pg_roles WHERE rolname = 'postgres') v`)).c === 'postgres|postgres|off|supabase_admin|false:true',
    'rolul de livrare = postgres NOSUPERUSER CREATEROLE (sesiune și rol curent), bootstrap-ul = supabase_admin, ca pe producție')
  ok((await pg(db, `SELECT count(*)::int FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname IN ('whatsapp_imports_log', 'whatsapp_messages_processed') AND p.polname LIKE 'wa\\_%'`)).c === 4,
    'baza are cele 4 politici VECHI wa_* de pe tabelele whatsapp_* (ca pe producție)')
  ok((await poarta0e(db)).length === 0, 'poarta 0e (scripts/control_0e.sql) = 0 rânduri înainte')
  S_INITIAL = await stare(db)
  const fara = await livreaza(db, M, { ag: false })
  ok(!fara.ok && /AMPRENTA_GLOBALA_LIPSA/.test(fara.eroare) && await stare(db) === S_INITIAL, 'fără pasul „înainte” al runnerului = refuz AMPRENTA_GLOBALA_LIPSA, nimic schimbat')
  const fm = await livreaza(db, M, { marcaj: false })
  ok(!fm.ok && /garda start invalida/.test(fm.eroare) && await stare(db) === S_INITIAL, 'fără marcajul de livrare = refuz, nimic schimbat')
  const fp = await livreaza(db, M, { plafon: 2000, marcajPlafon: 2000 })
  ok(!fp.ok && /PLAFON_TRANZACTIE lipsa/.test(fp.eroare) && await stare(db) === S_INITIAL, 'cu alt plafon (2000) = refuz, nimic schimbat')
  const ra = await livreaza(db, M)
  ok(ra.ok && ra.note.some(m => /^20270209a: sfarsit la \d+ ms de la BEGIN/.test(m)), 'migrarea aplicată prin pașii runnerului' + (ra.ok ? '' : ': ' + ra.eroare))
  S_APLICAT = await stare(db)
  const g0e = await poarta0e(db)
  ok(g0e.length === 0, 'poarta 0e (scripts/control_0e.sql, neschimbat) după aplicare = 0 rânduri' + (g0e.length ? ': ' + g0e.join('; ') : ''))
  ok((await pg(db, `SELECT string_agg(pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text || ':' || pg_get_userbyid(m.grantor), ',') FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole`)).c
    === 'postgres:true:false:false:supabase_admin', 'apartenența implicită a creatorului NOSUPERUSER: postgres ADMIN (INHERIT / SET false), grantor supabase_admin (rândul „membru” din manifest)')
  const ra2 = await livreaza(db, M)
  ok(!ra2.ok && /obiectele exista deja \(reaplicare\)/.test(ra2.eroare) && await stare(db) === S_APLICAT, 'reaplicarea = refuz, nimic schimbat')
  ok(JSON.parse(S_APLICAT).rol === 'wa_colector:true:false:false:3:statement_timeout=20s;idle_in_transaction_session_timeout=30s', 'rolul: LOGIN, NOINHERIT, NOBYPASSRLS, 3 conexiuni, cele 2 setări: ' + JSON.parse(S_APLICAT).rol)
  await db.close()
}

console.log('2. comportament: roluri, RLS, trigger-e, colectare, coadă, prelucrare, retenție, vedere')
{
  const db = await bazaNoua()
  // 2a. drepturile și gardele
  ok((await ca(db, 'authenticated', 'NIMIC', 'SELECT count(*)::int n FROM public.wa_contacte')).c === 0 && (await ca(db, 'anon', null, 'SELECT count(*)::int n FROM public.wa_contacte')).code === '42501'
    && (await ca(db, 'service_role', null, 'SELECT count(*)::int n FROM public.wa_fire')).code === '42501', 'non-owner vede 0 rânduri; anon / service_role n-au SELECT (42501)')
  ok((await ca(db, 'authenticated', 'NIMIC', `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '0710000009', 'X') RETURNING id`)).code === '42501', 'non-owner nu poate insera contacte (RLS)')
  ok((await ca(db, 'authenticated', 'OWNER', 'SELECT wa.srv_lista_alba() c')).code === '42501' && (await ca(db, 'service_role', null, 'SELECT * FROM wa.srv_lista_alba()')).code === '42501',
    'funcțiile de server nu se apelează ca authenticated / service_role (42501: fără USAGE pe schema wa / EXECUTE)')
  ok((await ca(db, 'anon', null, 'SELECT * FROM wa.srv_lista_alba()')).code === '42501' && (await ca(db, 'authenticated', 'NIMIC', 'SELECT wa.refuz_json(\'a\', \'b\') c')).code === '42501',
    'anon / authenticated nu pot numi schema wa (42501: fără USAGE)')
  ok((await srv(db, 'SELECT count(*)::int n FROM public.wa_contacte')).code === '42501' && (await srv(db, 'SELECT count(*)::int n FROM public.profiles')).code === '42501'
    && (await srv(db, 'SELECT wa.trimitere_pune_intern(NULL, NULL, NULL, NULL, NULL, NULL, NULL) c')).code === '42501' && (await srv(db, 'SELECT wa.curatare_retentie(NULL) c')).code === '42501'
    && (await srv(db, 'SELECT wa.owner_trimitere_rezolva(NULL, NULL, NULL) c')).code === '42501' && (await srv(db, 'SELECT wa.owner_mesaj_prelucrat(NULL, NULL) c')).code === '42501',
    'rolul de server n-are niciun drept direct pe tabele și nu poate chema internele, inclusiv logica RPC-urilor owner (42501)')
  ok((await own(db, 'SELECT wa.owner_trimitere_rezolva(1, \'sent\', \'nota de proba\') c')).code === '42501' && (await own(db, 'SELECT wa.owner_mesaj_prelucrat(1, NULL) c')).code === '42501'
    && (await ca(db, 'service_role', null, 'SELECT wa.owner_mesaj_prelucrat(1, NULL) c')).code === '42501',
    'logica RPC-urilor owner (wa.owner_*, cu marcajul) nu se cheamă direct nici de owner, nici de service_role (42501: fără USAGE pe wa / EXECUTE); doar prin învelișul public')
  ok((await pg(db, `SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\\_owner\\_%' AND p.prosrc ~* 'set_config'`)).c === 0
    && (await pg(db, `SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'wa'::regnamespace AND p.proname LIKE 'owner\\_%' AND p.prosrc ~ 'wa_apelant_owner[(][)]' AND p.prosrc ~ 'set_config'`)).c === 2,
    'RPC-urile owner publice nu conțin set_config; cele 2 funcții interne cer ele însele owner-ul (wa_apelant_owner: auth.uid()) și pun marcajul')
  ok((await srv(db, 'SELECT count(*)::int n FROM wa.srv_lista_alba()')).c === 0, 'lista albă goală la început')
  // 2b. contacte: normalizare, proveniență, versiune, imuabilitate, fără DELETE
  const { c1, c2, f1, f2 } = await fixturi(db)
  const kc = (await pg(db, `SELECT numar || '|' || eticheta_wa || '|' || creat_de || '|' || versiune v FROM public.wa_contacte WHERE id = ${c1}`)).c
  ok(kc === `40710000001|Contact Unu|${U.OWNER}|1` && (await pg(db, `SELECT numar FROM public.wa_contacte WHERE id = ${c2}`)).c === '40710000002', 'contactele: numărul normalizat (+40 / 07xx → 40…), proveniența din auth.uid(), versiunea 1')
  ok((await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '0710000001', 'Dublura') RETURNING id`)).code === '23505', 'același număr (altă formă) = 23505 (UNIQUE pe numărul canonic)')
  ok((await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '12345', 'Scurt') RETURNING id`)).code === '22023', 'număr invalid = 22023')
  ok((await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (99, '0710000099', 'Nimeni') RETURNING id`)).code === '23503', 'angajat inexistent = 23503 (FK)')
  const up0 = await own(db, `UPDATE public.wa_contacte SET eticheta_wa = 'Contact Unu Nou' WHERE id = ${c1} AND versiune = 1 RETURNING versiune`)
  const up1 = await own(db, `UPDATE public.wa_contacte SET eticheta_wa = 'Pierdut' WHERE id = ${c1} AND versiune = 1 RETURNING versiune`)
  ok(up0.c === 2 && up1.rows?.length === 0, 'CAS pe versiune: prima actualizare trece (versiunea 2), a doua pe versiunea veche = 0 rânduri')
  ok((await own(db, `UPDATE public.wa_contacte SET employee_id = 2 WHERE id = ${c1} RETURNING id`)).code === '23514' && (await own(db, `UPDATE public.wa_contacte SET creat_de = '${U.NIMIC}' WHERE id = ${c1} RETURNING id`)).code === '23514',
    'persoana și proveniența contactului sunt imuabile (23514)')
  ok((await own(db, `DELETE FROM public.wa_contacte WHERE id = ${c1} RETURNING id`)).code === '42501' && (await pg(db, `DELETE FROM public.wa_contacte WHERE id = ${c1} RETURNING id`).catch(e => ({ code: e.code }))).code === '42501',
    'DELETE refuzat pentru owner și pentru postgres (trigger)')
  // 2c. fire: tema normalizată, unic deschis, întrebarea / intrebare_la, tranziții, închidere, redeschidere
  const kf = (await pg(db, `SELECT tema || '|' || stare || '|' || (intrebare_la IS NOT NULL)::text || '|' || versiune v FROM public.wa_fire WHERE id = ${f1}`)).c
  ok(kf === 'Cartea tehnica Lot 1|deschis|true|1', 'firul: tema cu spațiile strânse, întrebarea deschisă are ora pusă de server')
  ok((await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c1}, 'asistent', ' cartea  tehnica lot 1 ') RETURNING id`)).code === '23505'
    && (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c1}, 'asistent', 'Cartea tehnica Lot 1') RETURNING id`)).code === '23505'
    && (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c1}, 'owner', 'Cartea tehnica Lot 1') RETURNING id`)).code === undefined, 'al doilea fir deschis pe aceeași cheie (contact, cont, temă fără majuscule / spații) = 23505 (indexul parțial); pe alt cont merge')
  await own(db, `UPDATE public.wa_fire SET stare = 'inchis' WHERE contact_id = ${c1} AND cont = 'owner' RETURNING id`)
  ok((await own(db, `UPDATE public.wa_fire SET stare = 'asteapta' WHERE id = ${f1} AND versiune = 1 RETURNING versiune`)).c === 2, 'deschis → asteapta (versiunea 2)')
  ok((await own(db, `UPDATE public.wa_fire SET inchis_la = now() WHERE id = ${f1} RETURNING id`)).code === '23514', 'inchis_la nu se scrie de client (23514)')
  ok((await own(db, `UPDATE public.wa_fire SET stare = 'inchis', rezumat_decizii = 'PV primit, dosar inchis' WHERE id = ${f1} AND versiune = 2 RETURNING inchis_la IS NOT NULL`)).c === true, 'închiderea pune inchis_la')
  ok((await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c1}, 'asistent', 'Cartea tehnica Lot 1') RETURNING id`)).c > f1, 'după închidere se poate deschide un fir nou pe aceeași temă')
  const f1b = (await pg(db, `SELECT max(id) FROM public.wa_fire`)).c
  ok((await own(db, `UPDATE public.wa_fire SET stare = 'deschis' WHERE id = ${f1} RETURNING inchis_la IS NULL`)).code === '23505', 'redeschiderea celui vechi cât există unul deschis pe aceeași cheie = 23505')
  await own(db, `UPDATE public.wa_fire SET stare = 'inchis' WHERE id = ${f1b} RETURNING id`)
  ok((await own(db, `UPDATE public.wa_fire SET stare = 'deschis' WHERE id = ${f1} RETURNING inchis_la IS NULL`)).c === true, 'redeschiderea unui fir închis (cu conținutul încă prezent) golește inchis_la')
  ok((await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema, stare) VALUES (${c1}, 'asistent', 'Tema cu stare rea', 'gata') RETURNING id`)).code === '23514', 'stare în afara listei = 23514')
  await own(db, `UPDATE public.wa_contacte SET activ = false WHERE id = ${c2} RETURNING id`)
  ok((await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c2}, 'owner', 'Tema pe contact inactiv') RETURNING id`)).code === '23514', 'fir nou pe contact inactiv = 23514')
  await own(db, `UPDATE public.wa_contacte SET activ = true WHERE id = ${c2} RETURNING id`)
  // 2d. lista albă + colectarea
  const la = await srv(db, 'SELECT * FROM wa.srv_lista_alba()')
  const laTxt = (la.rows || []).map(r => r.cont + ':' + r.contact_id + ':' + r.fire_deschise + ':' + r.numar).join(',')
  ok(laTxt === `asistent:${c1}:1:40710000001,owner:${c2}:1:40710000002`, 'lista albă: cele două conversații cu fire nedeschis-închise, cu numărul și eticheta: ' + laTxt)
  ok((await pg(db, `INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (${c1}, 'asistent', 'primit', now(), 'x', 'direct_cheie_000001', 'colector') RETURNING id`).catch(e => ({ code: e.code }))).code === '42501',
    'inserarea directă în mesaje ca postgres, fără marcaj = 42501 (trigger; condiția pe NULL e IS NOT TRUE)')
  const lot = [mesaj(1), mesaj(2, { directie: 'trimis', text: 'raspunsul nostru' }), mesaj(3, { tip: 'poza', text: null, atasament_ref: 'wa_descarcari/x.jpg' })]
  const w1 = await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J(lot)}) c`)
  ok(w1.c?.ok === true && w1.c.inserate === 3 && w1.c.existente === 0, 'lotul de 3 mesaje colectat (text, trimis, poză cu atașament)')
  ok((await pg(db, `SELECT string_agg(right(cheie_sursa, 4), ',' ORDER BY id) FROM public.wa_mesaje WHERE contact_id = ${c1}`)).c === '0001,0002,0003'
    && (await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(12), mesaj(11)])}) c`)).c?.inserate === 2
    && (await pg(db, `SELECT string_agg(right(cheie_sursa, 4), ',' ORDER BY id) FROM public.wa_mesaje WHERE contact_id = ${c1} AND id > (SELECT max(id) - 2 FROM public.wa_mesaje)`)).c === '0011,0012',
    'inserarea în ordinea comună a cheilor (COLLATE "C"), nu în ordinea lotului (r2 P2-4)')
  const w2 = await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([...lot, mesaj(4)])}) c`)
  ok(w2.c?.ok === true && w2.c.inserate === 1 && w2.c.existente === 3 && w2.c.diferite.length === 0, 'fereastra suprapusă: 3 existente, 1 nou (dedup pe cheia sursei)')
  const w3 = await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(1, { text: 'mesaj EDITAT 1' })])}) c`)
  ok(w3.c?.ok === true && w3.c.inserate === 0 && w3.c.existente === 1 && w3.c.diferite.length === 1 && (await pg(db, `SELECT text FROM public.wa_mesaje WHERE cheie_sursa = '${mesaj(1).cheie_sursa}'`)).c === 'mesaj de proba 1',
    'același mesaj cu alt text (editat) = „diferit”, originalul NU se suprascrie')
  for (const [et, l] of [['directie rea', [mesaj(5, { directie: 'x' })]], ['cheie prea scurtă', [mesaj(5, { cheie_sursa: 'abc' })]], ['ora invalidă', [mesaj(5, { ora_mesaj: 'ieri' })]], ['tip necunoscut', [mesaj(5, { tip: 'gif' })]],
    ['cheie dublată în lot', [mesaj(5), mesaj(5)]], ['lot gol', []], ['text prea lung', [mesaj(5, { text: 'x'.repeat(20001) })]]]) {
    const r = await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J(l)}) c`)
    ok(['MESAJ_INVALID', 'LOT_INVALID'].includes(cod(r)) && (await pg(db, `SELECT count(*)::int n FROM public.wa_mesaje`)).c === 6, `lot cu ${et} = refuz (${cod(r)}), nimic scris`)
  }
  ok(cod(await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'altul', ${J([mesaj(6)])}) c`)) === 'CERERE_INVALIDA' && cod(await srv(db, `SELECT wa.srv_mesaje_scrie(999, 'asistent', ${J([mesaj(6)])}) c`)) === 'CONTACT_INVALID', 'cont necunoscut / contact inexistent = refuz')
  ok((await pg(db, `SELECT count(*)::int n FROM public.wa_mesaje WHERE colectat_de = 'colector' AND prelucrat_la IS NULL`)).c === 6, 'mesajele colectate: neprelucrate, proveniența colector')
  // progresul: doar după persistare
  ok(cod(await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', 'inexistent_cheie_000', true, false, 'ok') c`)) === 'REPER_NEPERSISTAT', 'reperul care nu e un mesaj persistat = REPER_NEPERSISTAT')
  const ps = await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', '${mesaj(4).cheie_sursa}', true, false, 'CITIT_OK 4') c`)
  ok(ps.c?.ok === true && (await pg(db, `SELECT reper_cheie || '|' || (reper_ora = '${mesaj(4).ora_mesaj}'::timestamptz)::text || '|' || (ultima_reusita_la IS NOT NULL)::text || '|' || (gol_semnalat_la IS NULL)::text v FROM public.wa_colectari WHERE contact_id = ${c1}`)).c === `${mesaj(4).cheie_sursa}|true|true|true`,
    'progresul salvat pe un reper persistat, cu ora luată din mesaj')
  ok(cod(await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', '${mesaj(1).cheie_sursa}', true, false, 'intarziat') c`)) === 'REPER_VECHI'
    && (await pg(db, `SELECT reper_cheie FROM public.wa_colectari WHERE contact_id = ${c1}`)).c === mesaj(4).cheie_sursa, 'un reper mai vechi (apel întârziat) = REPER_VECHI, progresul nu se dă înapoi')
  ok(cod(await srv(db, `SELECT wa.srv_mesaje_scrie(${c2}, 'owner', ${J([mesaj(1), mesaj(7)])}) c`)) === 'OK' && cod(await srv(db, `SELECT wa.srv_mesaje_scrie(${c2}, 'asistent', ${J([mesaj(1), mesaj(8)])}) c`)) === 'CONFLICT_CHEIE'
    && (await pg(db, `SELECT count(*)::int n FROM public.wa_mesaje WHERE contact_id = ${c2} AND cont = 'asistent'`)).c === 0,
    'aceeași cheie pe alt cont merge (chei pe cont); pe același cont pentru alt contact = CONFLICT_CHEIE, nimic scris din lot')
  ok((await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', NULL, false, true, 'GOL: reperul vechi nu e in fereastra de 60') c`)).c?.ok === true
    && (await pg(db, `SELECT reper_cheie || '|' || (gol_semnalat_la IS NOT NULL)::text || '|' || gol_nota v FROM public.wa_colectari WHERE contact_id = ${c1}`)).c === `${mesaj(4).cheie_sursa}|true|GOL: reperul vechi nu e in fereastra de 60`,
    'golul semnalat: reperul vechi rămâne, gol_semnalat_la + nota')
  ok((await srv(db, `SELECT * FROM wa.srv_lista_alba()`)).rows.find(r => r.contact_id === c1)?.gol_semnalat_la != null, 'lista albă arată golul semnalat')
  // 2e. coada: pune / conflict / preia / lacăt / generație / marcare
  const p1 = await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, E'Buna,\\r\\nai primit PV-ul?  \\n') c`)
  ok(p1.c?.ok === true && p1.c.existent === false && p1.c.stare === 'queued', 'trimiterea pusă în coadă (queued)')
  ok((await pg(db, `SELECT text || '|' || text_hash FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(1)}'`)).c === 'Buna,\nai primit PV-ul?|' + sha256('Buna,\nai primit PV-ul?'), 'textul canonic (CRLF → LF, albul final scos) și hash-ul sha256 (aceeași regulă ca scripturile)')
  const p1b = await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'Buna,\nai primit PV-ul?') c`)
  ok(p1b.c?.ok === true && p1b.c.existent === true, 'aceeași cheie + același text = existent (idempotent)')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'alt text') c`)) === 'CONFLICT_CHEIE' && cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, NULL, 'Buna,\nai primit PV-ul?') c`)) === 'CONFLICT_CHEIE'
    && cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'owner', ${c1}, NULL, 'Buna,\nai primit PV-ul?') c`)) === 'CONFLICT_CHEIE',
    'aceeași cheie cu alt text / alt fir / alt cont = CONFLICT_CHEIE')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(2)}', 'asistent', ${c1}, ${f2}, 'x') c`)) === 'FIR_INVALID' && cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(2)}', 'asistent', ${c1}, NULL, '   ') c`)) === 'CERERE_INVALIDA',
    'fir al altui contact = FIR_INVALID; text gol = CERERE_INVALIDA')
  ok((await pg(db, `INSERT INTO public.wa_trimiteri (cheie_idempotenta, cont, contact_id, text, text_hash, sursa) VALUES ('${K(9)}', 'owner', ${c1}, 'x', repeat('0', 64), 'server') RETURNING id`).catch(e => ({ code: e.code }))).code === '42501',
    'inserarea directă în coadă (chiar ca postgres, fără marcaj) = 42501')
  const ZI = "'2026-12-07T10:00:00+02:00'::timestamptz", NOAPTE = "'2026-12-07T23:00:00+02:00'::timestamptz"
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'executor-a', 300, NULL, ${NOAPTE}) c`)) === 'NOAPTE' && (await pg(db, `SELECT stare FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(1)}'`)).c === 'queued',
    'preluarea noaptea (23:00 ora României) fără acord = NOAPTE, rămâne queued')
  const pn = await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'executor-a', 300, 'acord owner 07.12.2026 pentru mesajul X', ${NOAPTE}) c`)
  ok(pn.c?.ok === true && pn.c.generatie === 1 && pn.c.numar === '40710000001' && pn.c.eticheta_wa === 'Contact Unu Nou' && pn.c.text === 'Buna,\nai primit PV-ul?' && pn.c.repreluata === false,
    'preluarea noaptea CU acord: sending, generația 1, numărul / eticheta / textul pentru executor')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'executor-b', 300, NULL, ${ZI}) c`)) === 'OCUPAT', 'alt executor cât lacătul e viu = OCUPAT')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 0, 'dry_run_ok', 'DRY_RUN_OK', NULL, NULL) c`)) === 'GENERATIE_VECHE', 'marcarea cu generația veche = GENERATIE_VECHE (CAS)')
  ok((await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'dry_run_ok', 'DRY_RUN_OK (ciorna stearsa)', NULL, NULL) c`)).c?.stare === 'dry_run_ok', 'sending → dry_run_ok (ciorna verificată)')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'dry_run_ok', 'x', NULL, NULL) c`)) === 'TRANZITIE' && cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'sent', 'x', NULL, NULL) c`)) === 'TRANZITIE',
    'dry_run_ok → dry_run_ok și dry_run_ok → sent (fără expediere) nu sunt tranziții (TRANZITIE)')
  // lacătul expiră în dry_run_ok (Enter neapăsat): repreluare cu generația 2 (p_acum peste lacăt)
  const re = await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'executor-b', 300, NULL, ${ZI} + interval '1 day') c`)
  ok(re.c?.ok === true && re.c.generatie === 2 && re.c.repreluata === true, 'lacăt expirat în dry_run_ok: repreluare de alt executor, generația 2')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'dry_run_ok', 'x', NULL, NULL) c`)) === 'GENERATIE_VECHE', 'vechiul executor (generația 1) nu mai poate marca')
  ok((await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 2, 'dry_run_ok', NULL, NULL, NULL) c`)).c?.stare === 'dry_run_ok' && (await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 2, 'expediere', 'apas Enter', NULL, NULL) c`)).c?.stare === 'expediere'
    && (await pg(db, `SELECT lacat_pana IS NOT NULL FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(1)}'`)).c === true, 'dry_run_ok → expediere (lacătul rămâne)')
  const s1 = await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 2, 'sent', 'SENT_OK', '2026-12-07T10:05:00+02:00', 'true_4071000000@c.us_SENT1') c`)
  ok(s1.c?.ok === true && s1.c.mesaj_id > 0 && s1.c.cheie_sursa_straina === false && s1.c.cheie_sursa_folosita === 'true_4071000000@c.us_SENT1'
    && (await pg(db, `SELECT m.directie || '|' || m.colectat_de || '|' || m.text || '|' || (t.trimis_la IS NOT NULL)::text || '|' || t.stare || '|' || (t.lacat_pana IS NULL)::text v FROM public.wa_trimiteri t JOIN public.wa_mesaje m ON m.id = t.mesaj_id WHERE t.cheie_idempotenta = '${K(1)}'`)).c === 'trimis|trimitere|Buna,\nai primit PV-ul?|true|sent|true',
    'sent: rândul de jurnal (trimis, proveniența trimitere, cheia sursei dată) scris atomic cu starea; lacătul eliberat')
  // lacăt expirat în EXPEDIERE: nu se repreluă, devine incert
  await srv(db, `SELECT wa.srv_trimitere_pune('${K(5)}', 'asistent', ${c1}, ${f1}, 'mesaj in expediere') c`)
  await srv(db, `SELECT wa.srv_trimitere_preia('${K(5)}', 'executor-a', 300, NULL, ${ZI}) c`)
  await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(5)}', 1, 'dry_run_ok', NULL, NULL, NULL) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(5)}', 1, 'expediere', NULL, NULL, NULL) c`)
  const ex = await srv(db, `SELECT wa.srv_trimitere_preia('${K(5)}', 'executor-b', 300, NULL, ${ZI} + interval '1 hour') c`)
  ok(cod(ex) === 'INCERT_EXPIRAT' && (await pg(db, `SELECT stare || '|' || rezultat || '|' || (lacat_pana IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(5)}'`)).c === 'incert|LACAT_EXPIRAT_IN_EXPEDIERE (executorul executor-a n-a confirmat)|true',
    'lacăt expirat în expediere: NU se repreluă (Enter posibil apăsat) → incert, cu motivul')
  // măturarea lacătelor expirate în expediere (colectorul, la fiecare trecere)
  await srv(db, `SELECT wa.srv_trimitere_pune('${K(6)}', 'asistent', ${c1}, ${f1}, 'alt mesaj in expediere') c`)
  await srv(db, `SELECT wa.srv_trimitere_preia('${K(6)}', 'executor-a', 300, NULL, ${ZI}) c`)
  await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(6)}', 1, 'dry_run_ok', NULL, NULL, NULL) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(6)}', 1, 'expediere', NULL, NULL, NULL) c`)
  const mat0 = await srv(db, `SELECT wa.srv_lacate_expirate(${ZI} + interval '1 minute') c`)
  const mat1 = await srv(db, `SELECT wa.srv_lacate_expirate(${ZI} + interval '1 hour') c`)
  ok(mat0.c?.incerte === 0 && mat1.c?.incerte === 1 && (await pg(db, `SELECT stare FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(6)}'`)).c === 'incert', 'măturarea: lacătul viu rămâne, cel expirat în expediere devine incert')
  // cheia sursei dată la sent, dar a unui mesaj incompatibil (al altui contact / primit) → cheia sintetică, raportat
  await srv(db, `SELECT wa.srv_trimitere_pune('${K(7)}', 'owner', ${c2}, ${f2}, 'mesaj pe owner') c`)
  await srv(db, `SELECT wa.srv_trimitere_preia('${K(7)}', 'executor-a', 300, NULL, ${ZI}) c`)
  await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(7)}', 1, 'dry_run_ok', NULL, NULL, NULL) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(7)}', 1, 'expediere', NULL, NULL, NULL) c`)
  const s7 = await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(7)}', 1, 'sent', 'SENT_OK', NULL, '${mesaj(1).cheie_sursa}') c`)
  ok(s7.c?.ok === true && s7.c.cheie_sursa_straina === true && s7.c.cheie_sursa_folosita === 'trimitere:' + K(7) && (await pg(db, `SELECT text FROM public.wa_mesaje WHERE cheie_sursa = '${mesaj(1).cheie_sursa}' AND cont = 'owner'`)).c === 'mesaj de proba 1',
    'sent cu o cheie a sursei incompatibilă (mesajul primit al altui contact pe același cont) → jurnal pe cheia sintetică, mesajul străin neatins, raportat')
  ok(cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'executor-a', 300, NULL, ${ZI}) c`)) === 'TERMINAL' && cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 2, 'failed', 'x', NULL, NULL) c`)) === 'STARE_INVALIDA',
    'o trimitere sent nu se mai preia (TERMINAL) și nu se mai marchează (STARE_INVALIDA)')
  // deschiderea firului de pe server: idempotentă (a doua = existent, și cu alte majuscule / spații)
  const fd1 = await srv(db, `SELECT wa.srv_fir_deschide(${c1}, 'asistent', 'Tema  de pe server', 'acord', 'ref', 'intrebare?', NULL, NULL) c`)
  const fd2 = await srv(db, `SELECT wa.srv_fir_deschide(${c1}, 'asistent', 'tema de pe SERVER', NULL, NULL, NULL, NULL, NULL) c`)
  ok(fd1.c?.ok === true && fd1.c.existent === false && fd1.c.stare === 'asteapta' && fd2.c?.ok === true && fd2.c.existent === true && fd2.c.id === fd1.c.id, 'fir deschis de pe server: al doilea apel (altă scriere a temei) = existent, același id')
  const fa = await srv(db, `SELECT wa.srv_fir_actualizeaza(${fd1.c.id}, 1, ${J({ stare: 'inchis', rezumat_decizii: 'gata' })}) c`)
  ok(fa.c?.ok === true && fa.c.stare === 'inchis' && fa.c.versiune === 2 && cod(await srv(db, `SELECT wa.srv_fir_actualizeaza(${fd1.c.id}, 1, ${J({ promisiuni: 'x' })}) c`)) === 'CONFLICT', 'actualizarea firului de pe server: CAS pe versiune (versiunea veche = CONFLICT)')
  // incert → owner rezolvă
  await srv(db, `SELECT wa.srv_trimitere_pune('${K(3)}', 'owner', ${c2}, ${f2}, 'Cat motorina ai alimentat azi?') c`)
  await srv(db, `SELECT wa.srv_trimitere_preia('${K(3)}', 'executor-a', 300, NULL, ${ZI}) c`)
  const inc = await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(3)}', 1, 'incert', 'SENT_PENDING (fara bifa dupa 60s)', NULL, NULL) c`)
  ok(inc.c?.stare === 'incert' && cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(3)}', 'executor-a', 300, NULL, ${ZI}) c`)) === 'TERMINAL', 'incert: nu se mai preia (TERMINAL) — owner-ul verifică conversația')
  const tid3 = (await pg(db, `SELECT id FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(3)}'`)).c
  ok(cod(await ca(db, 'authenticated', 'NIMIC', `SELECT public.wa_owner_trimitere_rezolva(${tid3}, 'sent', 'am vazut mesajul in conversatie') c`)) === '42501', 'non-owner nu rezolvă (42501)')
  ok(cod(await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid3}, 'sent', '') c`)) === 'CERERE_INVALIDA', 'rezolvarea fără notă = CERERE_INVALIDA')
  const rz = await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid3}, 'sent', 'am vazut mesajul in conversatie, livrat') c`)
  ok(rz.c?.ok === true && rz.c.mesaj_id > 0 && (await pg(db, `SELECT stare || '|' || rezolvat_de || '|' || (mesaj_id IS NOT NULL)::text v FROM public.wa_trimiteri WHERE id = ${tid3}`)).c === `sent|${U.OWNER}|true`, 'owner-ul rezolvă incert → sent (cu jurnal, cu proveniența rezolvării)')
  ok(cod(await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid3}, 'failed', 'x') c`)) === 'STARE_INVALIDA', 'o trimitere rezolvată nu se mai rezolvă')
  // (r2 P1-1) cheia sintetică ocupată de un mesaj incompatibil → rezolvarea refuză atomic; colectorul nu poate folosi prefixul rezervat
  await srv(db, `SELECT wa.srv_trimitere_pune('${K(8)}', 'owner', ${c2}, ${f2}, 'mesaj opt') c`)
  await srv(db, `SELECT wa.srv_trimitere_preia('${K(8)}', 'executor-a', 300, NULL, ${ZI}) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(8)}', 1, 'incert', 'SENT_PENDING', NULL, NULL) c`)
  ok(cod(await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'owner', ${J([mesaj(9, { cheie_sursa: 'trimitere:' + K(8) })])}) c`)) === 'MESAJ_INVALID', 'colectorul nu poate scrie o cheie cu prefixul rezervat trimitere: (MESAJ_INVALID)')
  await pg(db, `SELECT set_config('wa.op', 'colectare', true)`).catch(() => null)
  await db.exec(`BEGIN; SELECT set_config('wa.op', 'colectare', true); INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (${c1}, 'owner', 'primit', now(), 'strain', 'trimitere:${K(8)}', 'colector'); COMMIT;`)
  const tid8 = (await pg(db, `SELECT id FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(8)}'`)).c
  const rz8 = await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid8}, 'sent', 'verificat') c`)
  ok(cod(rz8) === 'JURNAL_INCOMPATIBIL' && (await pg(db, `SELECT stare || '|' || (mesaj_id IS NULL)::text FROM public.wa_trimiteri WHERE id = ${tid8}`)).c === 'incert|true',
    'rezolvarea cu cheia sintetică ocupată de un mesaj al altui contact = JURNAL_INCOMPATIBIL, nimic scris (rămâne incert)')
  ok((await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid8}, 'failed', 'am verificat: nu a plecat') c`)).c?.ok === true, 'owner-ul o poate închide ca failed (fără jurnal)')
  // owner pune în coadă din ecran
  const po = await own(db, `SELECT public.wa_owner_trimitere_pune('${K(4)}', 'owner', ${c2}, ${f2}, 'Mesaj din ecran') c`)
  ok(po.c?.ok === true && (await pg(db, `SELECT sursa || '|' || creat_de FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(4)}'`)).c === `owner|${U.OWNER}`, 'owner-ul pune în coadă: proveniența owner + auth.uid()')
  ok(cod(await ca(db, 'authenticated', 'NIMIC', `SELECT public.wa_owner_trimitere_pune('${K(5)}', 'owner', ${c2}, ${f2}, 'x') c`)) === '42501', 'non-owner nu pune în coadă (42501)')
  // 2f. prelucrarea mesajelor
  const m1 = (await pg(db, `SELECT id FROM public.wa_mesaje WHERE cheie_sursa = '${mesaj(1).cheie_sursa}'`)).c
  ok(cod(await own(db, `SELECT public.wa_owner_mesaj_prelucrat(${m1}, ${f2}) c`)) === 'FIR_INVALID', 'prelucrarea cu un fir al altui contact = FIR_INVALID')
  const pr = await own(db, `SELECT public.wa_owner_mesaj_prelucrat(${m1}, ${f1}) c`)
  ok(pr.c?.ok === true && (await pg(db, `SELECT fir_id || '|' || prelucrat_de FROM public.wa_mesaje WHERE id = ${m1}`)).c === `${f1}|${U.OWNER}`, 'mesaj prelucrat și legat de fir')
  ok((await own(db, `SELECT public.wa_owner_mesaj_prelucrat(${m1}, ${f1}) c`)).c?.deja === true && (await own(db, `UPDATE public.wa_mesaje SET text = 'x' WHERE id = ${m1} RETURNING id`)).code === '42501',
    'a doua prelucrare = deja; UPDATE direct pe mesaje de owner = 42501 (fără drept)')
  ok((await pg(db, `UPDATE public.wa_mesaje SET text = 'x' WHERE id = ${m1} RETURNING id`).catch(e => ({ code: e.code }))).code === '42501', 'UPDATE direct ca postgres fără marcaj = 42501 (trigger)')
  // 2g. vederea
  const vz = (await own(db, `SELECT id, mesaje_neprelucrate::int mn, trimiteri_incerte::int ti, trimiteri_in_curs::int tc, trimiteri_lacat_expirat::int tl, termen_depasit td, ultimul_primit_la IS NOT NULL up, colectare_gol_la IS NOT NULL g FROM public.v_wa_fire_rezumat WHERE id = ${f1}`)).rows?.[0]
  ok(vz && vz.mn === 4 && vz.ti === 2 && vz.tc === 0 && vz.tl === 0 && vz.td === false && vz.up === true && vz.g === true, `vederea: 4 neprelucrate (din 5 primite, 1 prelucrat), 2 incerte (K5, K6), ultimul primit, golul colectării: ${JSON.stringify(vz)}`)
  ok((await ca(db, 'authenticated', 'NIMIC', 'SELECT count(*)::int n FROM public.v_wa_fire_rezumat')).c === 0, 'vederea (security_invoker): non-owner vede 0 rânduri')
  await own(db, `UPDATE public.wa_fire SET termen_revenire = now() - interval '1 hour' WHERE id = ${f2} RETURNING id`)
  ok((await own(db, `SELECT termen_depasit FROM public.v_wa_fire_rezumat WHERE id = ${f2}`)).c === true, 'termenul depășit e calculat de server')
  // 2h. retenția: nimic sub 90 de zile; după, textul / atașamentul dispar, rândurile și rezumatul rămân; firul se îngheață
  await own(db, `UPDATE public.wa_fire SET stare = 'inchis', rezumat_decizii = 'decizie: PV primit' WHERE id = ${f1} RETURNING id`)
  const r0 = await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '89 days') c`)
  ok(r0.c?.ok === true && r0.c.fire === 0 && r0.c.mesaje === 0 && (await pg(db, `SELECT count(*)::int n FROM public.wa_mesaje WHERE text IS NULL AND tip = 'text'`)).c === 0, 'la 89 de zile: nimic golit')
  const r1 = await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '91 days') c`)
  const dupa = (await pg(db, `SELECT (SELECT count(*) FROM public.wa_mesaje WHERE contact_id = ${c1} AND cont = 'asistent') || '|' || (SELECT count(*) FROM public.wa_mesaje WHERE contact_id = ${c1} AND cont = 'asistent' AND sters_la IS NOT NULL AND text IS NULL AND atasament_ref IS NULL)
    || '|' || (SELECT count(*) FROM public.wa_mesaje m JOIN public.wa_fire f ON f.id = m.fir_id WHERE f.stare <> 'inchis' AND m.text IS NOT NULL)
    || '|' || (SELECT rezumat_decizii || ':' || (continut_sters_la IS NOT NULL)::text || ':' || (intrebare_deschisa IS NULL)::text FROM public.wa_fire WHERE id = ${f1})
    || '|' || (SELECT string_agg(stare || ':' || (text IS NULL)::text, ',' ORDER BY cheie_idempotenta) FROM public.wa_trimiteri WHERE fir_id = ${f1}) v`)).c
  // c1/asistent: 4 colectate (1 legat de f1, 3 fără fir) + jurnalul K1 (f1) + jurnalul K3 e pe c2/f2 (deschis) → cele 5 ale lui c1 golite; trimiterile lui f1: K1 sent golită, K5 / K6 incerte NEgolite
  // fire golite: f1, cel nou pe aceeași temă (închis), cel de pe contul owner (închis), cel deschis de pe server și închis (fd1) → 4
  // mesaje golite: 7 (c1 / asistent: 6 colectate + jurnalul K1) + 2 (c2 / owner, fără fir) + 1 (c1 / owner, mesajul străin pe cheia sintetică, fără fir) = 10; cu text rămân cele 2 jurnale ale firului deschis f2 (K3, K7)
  ok(r1.c?.ok === true && r1.c.fire === 4 && r1.c.trimiteri === 1 && r1.c.mesaje === 10 && dupa === `7|7|2|decizie: PV primit:true:true|sent:true,incert:false,incert:false`, `la 91 de zile: mesajele firului închis și cele fără fir golite, cele ale firului deschis rămân, rezumatul rămâne, doar trimiterea terminală golită (incertele nu): ${dupa} ${JSON.stringify(r1.c)}`)
  ok((await own(db, `UPDATE public.wa_fire SET stare = 'deschis' WHERE id = ${f1} RETURNING id`)).code === '23514' && (await own(db, `UPDATE public.wa_fire SET rezumat_decizii = 'decizie completata' WHERE id = ${f1} RETURNING versiune`)).c > 0,
    'firul cu conținutul șters nu se mai redeschide; rezumatul se poate completa')
  ok((await pg(db, `SELECT count(*)::int n FROM public.wa_trimiteri WHERE stare = 'queued' AND text IS NOT NULL`)).c === 1, 'trimiterea încă queued (din ecran) nu e golită')
  // incert rezolvat DUPĂ golirea firului: textul lui și jurnalul nou se golesc la rularea următoare (Jakarinos r1 P1-3)
  const tid5 = (await pg(db, `SELECT id FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(5)}'`)).c
  const rz5 = await own(db, `SELECT public.wa_owner_trimitere_rezolva(${tid5}, 'sent', 'verificat in conversatie: livrat') c`)
  ok(rz5.c?.ok === true && (await pg(db, `SELECT (t.text IS NOT NULL)::text || '|' || (m.text IS NOT NULL)::text FROM public.wa_trimiteri t JOIN public.wa_mesaje m ON m.id = t.mesaj_id WHERE t.id = ${tid5}`)).c === 'true|true', 'incert rezolvat după golirea firului: are text și jurnal cu text (încă)')
  const r2 = await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '92 days') c`)
  ok(r2.c?.ok === true && r2.c.fire === 0 && r2.c.trimiteri === 1 && r2.c.mesaje === 1 && (await pg(db, `SELECT (t.text IS NULL)::text || '|' || (m.text IS NULL)::text || '|' || (m.sters_la IS NOT NULL)::text FROM public.wa_trimiteri t JOIN public.wa_mesaje m ON m.id = t.mesaj_id WHERE t.id = ${tid5}`)).c === 'true|true|true',
    `rularea următoare golește trimiterea rezolvată și jurnalul ei (firul deja golit nu e sărit): ${JSON.stringify(r2.c)}`)
  ok((await own(db, `SELECT public.wa_owner_curatare_retentie() c`)).c?.ok === true, 'owner-ul poate porni curățarea din ecran')
  await db.close()
}

console.log('3. dry-run-ul de pe clonă: toate blocurile OK, ROLLBACK, nimic rămas')
{
  const db = await bazaNoua()
  const s = await stare(db)
  const inainte = (await db.query('SELECT (SELECT count(*) FROM public.wa_contacte) c, (SELECT count(*) FROM public.wa_mesaje) m, (SELECT count(*) FROM public.employees) e, (SELECT count(*) FROM public.profiles) p')).rows[0]
  const note = []
  let eroare = null
  try { await db.exec(citeste(F_DRY), { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message + ' @ ' + String(e.where || '').slice(0, 200); try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = (await db.query('SELECT (SELECT count(*) FROM public.wa_contacte) c, (SELECT count(*) FROM public.wa_mesaje) m, (SELECT count(*) FROM public.employees) e, (SELECT count(*) FROM public.profiles) p')).rows[0]
  const blocuri = ['fixturi ok', 't_rls OK', 't_colectare OK', 't_coada OK', 't_retentie OK', 'TOTUL OK']
  const lipsa = blocuri.filter(b => !note.some(n => n.startsWith('DRY 20270209a ' + b)))
  ok(!eroare && !lipsa.length && JSON.stringify(inainte) === JSON.stringify(dupa) && await stare(db) === s,
    `dry-run: toate blocurile (${blocuri.length - lipsa.length}/${blocuri.length}), ROLLBACK, numărătorile și structura neschimbate` + (eroare ? ': ' + eroare.slice(0, 300) : '') + (lipsa.length ? ' lipsă: ' + lipsa.join(', ') : '')
    + (note.filter(n => /FAIL/.test(n)).length ? ' | ' + note.filter(n => /FAIL/.test(n)).slice(0, 3).join(' | ').slice(0, 400) : ''))
  const d0 = await bazaGoala()
  let e0 = null
  try { await d0.exec(citeste(F_DRY)) } catch (e) { e0 = e.message; try { await d0.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(e0 && /migrarea 20270209a nu e aplicata/.test(e0), 'dry-run-ul pe baza fără migrare = eșec explicit')
  await d0.close(); await db.close()
}

console.log('4. reveniri: aplicare → revenire → starea inițială EXACT → reaplicare; refuzurile')
{
  const db = await bazaGoala()
  await livreaza(db, M)
  const rn = await revino(db, R, { marcaj: false })
  ok(!rn.ok && /garda invalida/.test(rn.eroare) && await stare(db) === S_APLICAT, 'revenirea nearmată = refuz, nimic schimbat')
  const rp = await revino(db, R, { plafon: PLAFON, marcajPlafon: PLAFON })
  ok(!rp.ok && /PLAFON_TRANZACTIE lipsa/.test(rp.eroare) && await stare(db) === S_APLICAT, 'revenirea cu plafonul migrării (15000) = refuz')
  const rr = await revino(db, R)
  ok(rr.ok && await stare(db) === S_INITIAL, 'revenirea (ca postgres NOSUPERUSER, cu politicile vechi wa_* prezente) = starea inițială EXACT' + (rr.ok ? ` (${difera(await stare(db), S_INITIAL).join(',') || 'identic'})` : ': ' + rr.eroare))
  ok((await pg(db, `SELECT string_agg(c.relname || '.' || p.polname, ',' ORDER BY p.polname) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'whatsapp\\_%'`)).c
    === 'whatsapp_imports_log.wa_imports_modify_owner_or_admin_logistica,whatsapp_imports_log.wa_imports_select_all_authenticated,whatsapp_messages_processed.wa_msgs_modify_owner_or_admin_logistica,whatsapp_messages_processed.wa_msgs_select_all_authenticated',
    'politicile vechi wa_* de pe tabelele whatsapp_* au rămas neatinse după revenire')
  ok((await poarta0e(db)).length === 0, 'poarta 0e după revenire = 0 rânduri')
  const rr2 = await revino(db, R)
  ok(!rr2.ok && /nu e aplicata/.test(rr2.eroare), 'revenirea repetată = refuz')
  const a2 = await livreaza(db, M)
  ok(a2.ok && await stare(db) === S_APLICAT, 'reaplicarea = aceeași stare EXACT' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
  const refuz = async (et, pregatire, re) => {
    const d = await bazaNoua()
    await pregatire(d)
    const s = await stare(d)
    const r = await revino(d, R)
    ok(!r.ok && re.test(r.eroare) && await stare(d) === s, `${et}: refuz (${(r.eroare || '').slice(0, 100).replace(/\n/g, ' ')}), nimic schimbat`)
    await d.close()
  }
  await refuz('revenirea cu un contact salvat', async d => { await fixturi(d) }, /exista \d+ randuri in tabelele wa_/)
  await refuz('revenirea cu o funcție schimbată (migrare ulterioară)', async d => { await d.exec(`CREATE OR REPLACE FUNCTION public.wa_op() RETURNS text LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT nullif(current_setting('wa.op', true), 'nimic') $f$`) }, /starea nu e cea din 20270209a \(public\.wa_op\(\)\)/)
  await refuz('revenirea cu o coloană în plus', async d => { await d.exec(`ALTER TABLE public.wa_fire ADD COLUMN extra text`) }, /structura tabelului wa_fire/)
  await refuz('revenirea cu o vedere străină pe tabele', async d => { await d.exec(`CREATE VIEW public.zz_wa AS SELECT id FROM public.wa_fire`) }, /alte obiecte depind/)
  await refuz('revenirea cu un drept al rolului pe alt obiect', async d => { await d.exec(`GRANT SELECT ON public.employees TO wa_colector`) }, /alte obiecte depind/)
  await refuz('revenirea cu un CHECK înlocuit sub același nume (r1 P2-8)', async d => { await d.exec(`ALTER TABLE public.wa_fire DROP CONSTRAINT wa_fire_tema_ck; ALTER TABLE public.wa_fire ADD CONSTRAINT wa_fire_tema_ck CHECK (tema <> '')`) }, /structura tabelului wa_fire/)
  await refuz('revenirea cu o politică rescrisă sub același nume (r1 P2-8)', async d => { await d.exec(`DROP POLICY wa_mesaje_owner_select ON public.wa_mesaje; CREATE POLICY wa_mesaje_owner_select ON public.wa_mesaje FOR SELECT TO authenticated USING (true)`) }, /structura tabelului wa_mesaje/)
  await refuz('revenirea cu un drept în plus pe tabel (r1 P2-8)', async d => { await d.exec(`GRANT UPDATE ON public.wa_mesaje TO authenticated`) }, /structura tabelului wa_mesaje/)
  await refuz('revenirea cu un index recreat pe alte coloane (r1 P2-8)', async d => { await d.exec(`DROP INDEX public.wa_fire_termen_idx; CREATE INDEX wa_fire_termen_idx ON public.wa_fire (termen_revenire)`) }, /structura tabelului wa_fire/)
  await refuz('revenirea cu un drept în plus pe schema wa', async d => { await d.exec(`GRANT USAGE ON SCHEMA wa TO authenticated`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu un drept pe COLOANĂ (r2 P2-5)', async d => { await d.exec(`GRANT SELECT (text) ON public.wa_mesaje TO wa_colector`) }, /structura tabelului wa_mesaje/)
  await refuz('revenirea cu identitatea coloanei schimbată (r2 P2-5)', async d => { await d.exec(`ALTER TABLE public.wa_fire ALTER COLUMN id SET GENERATED BY DEFAULT`) }, /structura tabelului wa_fire/)
  await refuz('revenirea cu un drept pe secvență (r2 P2-5)', async d => { await d.exec(`GRANT USAGE ON SEQUENCE public.wa_fire_id_seq TO authenticated`) }, /secventele wa_\*/)
  await refuz('revenirea cu limita de conexiuni a rolului schimbată (r2 P2-5)', async d => { await d.exec(`ALTER ROLE wa_colector CONNECTION LIMIT 5`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu o setare a rolului schimbată (r2 P2-5)', async d => { await d.exec(`ALTER ROLE wa_colector SET statement_timeout = '5s'`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu o setare a rolului PE BAZĂ (ALTER ROLE … IN DATABASE, r3 P2-2)', async d => { await d.exec(`DO $x$ BEGIN EXECUTE format('ALTER ROLE wa_colector IN DATABASE %I SET statement_timeout = %L', current_database(), '5s'); END $x$`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu pasul secvenței schimbat (ALTER SEQUENCE … INCREMENT BY 2, r3 P2-3)', async d => { await d.exec(`ALTER SEQUENCE public.wa_fire_id_seq INCREMENT BY 2`) }, /secventele wa_\*/)
  await refuz('revenirea cu un trigger dezactivat (r4 P2: starea activării)', async d => { await d.exec(`ALTER TABLE public.wa_fire DISABLE TRIGGER trg_wa_fire_garda`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu garda contactelor recreată doar pe UPDATE OF numar (r4 P2)', async d => { await d.exec(`DROP TRIGGER trg_wa_contacte_garda ON public.wa_contacte; CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE OF numar ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION public.wa_contacte_garda()`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
  await refuz('revenirea cu un trigger străin cu alt prefix pe un tabel wa (r3 P2-3)', async d => { await d.exec(`CREATE FUNCTION public.zz_tg() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$; CREATE TRIGGER zz_audit BEFORE INSERT ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.zz_tg()`) }, /trigger-ele \/ vederea \/ schema \/ rolul/)
}

console.log('5. L15 v2: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată cu garda finală reală; DETALII / STRUCTURA din revenire')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaGoala()
  const s0 = await stare(b)
  const g = await livreaza(b, M, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifestL15 = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifestL15).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifestL15).length && await stare(b) === s0, `generatorul de manifest: GLOBAL ${G}, ${total} diferențe; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OB), `# ${N}: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OB)) ? listaObiecte(citeste(F_OB)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OB}; lipsă [${lipsa.slice(0, 3).join(' | ')}] în plus [${plus.slice(0, 3).join(' | ')}]`)
  ok(revizuit.every(x => /^(functie|politica|trigger|constrangere|relatie|coloana|tip|rol|membru|setare_rol|regula|acl_schema|acl_relatie|acl_functie|acl_secventa|acl_implicit|secventa|comentariu|schema)\t/.test(x))
    && revizuit.filter(x => x.endsWith('\tsters')).length === 0 && revizuit.some(x => x.startsWith('rol\t')) && revizuit.some(x => x.startsWith('schema\t')),
    `familiile așteptate (inclusiv rolul și schema); nimic șters`)
  const fManifest = join(TMP, `${N}.l15.tsv`)
  writeFileSync(fManifest, manifestL15)
  const gr = await livreaza(b, M, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(N, PLAFON, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const j = await livreaza(b, M, { aprobat: G, manifest: fManifest, final: garda(N, PLAFON, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && j.note.some(m => new RegExp(`^PLAFON_TIMP ${N}: garda trecuta`).test(m)),
    'livrarea aprobată: diferența = manifestul; PLAFON_TIMP' + (j.ok ? '' : ': ' + j.eroare))
  // DETALII (funcții) și STRUCTURA (tabele) pentru revenire, din baza cu migrarea aplicată
  const det = (await b.query(`SELECT p.oid::regprocedure::text AS fn, jsonb_build_object(
             'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
             'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
             'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
             'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                      SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
             'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE (p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\\_%') OR p.pronamespace = 'wa'::regnamespace
      ORDER BY p.oid::regprocedure::text COLLATE "C"`)).rows
  const calificat = fn => fn.includes('.') ? fn : 'public.' + fn   // regprocedure::text lasă public necalificat (e în search_path)
  const detLinii = det.map(r => `      ('${calificat(r.fn)}', jsonb_build_object(${Object.entries(r.d).map(([k, v]) => `'${k}', '${String(v).replace(/'/g, "''")}'`).join(', ')}))`)
  const str = (await b.query(`SELECT c.relname AS t,
      (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
                         || ':' || coalesce(nullif(a.attidentity::text, ''), '-') || ':' || coalesce(nullif(a.attgenerated::text, ''), '-')
                         || ':' || coalesce((SELECT string_agg(x.d, ';' ORDER BY x.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d FROM aclexplode(a.attacl) e) x), '-'), ',' ORDER BY a.attnum)
         FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
      (SELECT string_agg(k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C") FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype <> 'n') AS constrangeri,
      (SELECT string_agg(i.indexname || ':' || i.indexdef, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = c.relname) AS indexuri,
      (SELECT coalesce(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polname COLLATE "C"), '-')
         FROM pg_policy p WHERE p.polrelid = c.oid) AS politici,
      (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
         FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a) AS acl,
      c.relrowsecurity::text || ':' || c.relforcerowsecurity::text AS rls
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'wa\\_%' ORDER BY c.relname COLLATE "C"`)).rows
  const sq = s => String(s).replace(/'/g, "''")
  const secv = (await b.query(`SELECT string_agg(s.relname || ':' || pg_get_userbyid(s.relowner) || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                 SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d FROM aclexplode(coalesce(s.relacl, acldefault('s', s.relowner))) e) a), '-')
               || ':' || coalesce((SELECT t.relname || '.' || at.attname || ':' || dp.deptype::text FROM pg_depend dp JOIN pg_class t ON t.oid = dp.refobjid JOIN pg_attribute at ON at.attrelid = dp.refobjid AND at.attnum = dp.refobjsubid
                                    WHERE dp.classid = 'pg_class'::regclass AND dp.objid = s.oid AND dp.refclassid = 'pg_class'::regclass AND dp.deptype IN ('a', 'i') LIMIT 1), '-')
               || ':' || coalesce((SELECT format_type(q.seqtypid, NULL) || '/' || q.seqstart || '/' || q.seqincrement || '/' || q.seqmin || '/' || q.seqmax || '/' || q.seqcache || '/' || q.seqcycle::text
                                     FROM pg_sequence q WHERE q.seqrelid = s.oid), '-'),
               ',' ORDER BY s.relname COLLATE "C") AS v FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'wa\\_%'`)).rows[0].v
  const strLinii = [...str.map(r => `      ('${r.t}', '${sq(r.coloane)}', '${sq(r.constrangeri)}', '${sq(r.indexuri)}', '${sq(r.politici)}', '${sq(r.acl)}', '${sq(r.rls)}')`),
    `      ('(secvente)', '${sq(secv)}', '-', '-', '-', '-', '-')`]
  const inlocuieste = (text, de, pana, linii) => { const i = text.indexOf(de), j = text.indexOf(pana); if (i < 0 || j < 0) throw new Error('marcaje lipsă: ' + de); const a = text.indexOf('\n', i) + 1; return text.slice(0, a) + linii.join(',\n') + '\n' + text.slice(j) }
  const RNOU = inlocuieste(inlocuieste(R, '-- >>> DETALII 20270209a', '      -- <<< DETALII 20270209a', detLinii), '-- >>> STRUCTURA 20270209a', '      -- <<< STRUCTURA 20270209a', strLinii)
  if (process.argv.includes('--scrie-detalii')) { writeFileSync(join(ROOT, F_R), RNOU); R = RNOU; console.log('  (scrise blocurile DETALII / STRUCTURA în ' + F_R + ')') }
  ok(RNOU === R, `blocurile DETALII (${detLinii.length} funcții) / STRUCTURA (${strLinii.length} tabele) din revenire = starea bazei cu migrarea aplicată (altfel: --scrie-detalii)`)
  // corp_md5 din DETALII = md5 pe corpurile din TEXTUL migrării
  const dinText = det.map(r => { const nume = calificat(r.fn).replace(/\(.*$/, ''); try { return md5(corpFn(M, nume)) === r.d.corp_md5 } catch { return false } })
  ok(dinText.every(Boolean), `corp_md5 al fiecărei funcții din DETALII = md5 pe corpul din textul migrării (${dinText.filter(Boolean).length}/${det.length})`)
  await b.close()
}

console.log('6. mutanți pe textul migrării (o înlocuire unică fiecare): verificările comportamentale îi prind')
const MUTANTI = [
  ['preluarea fără garda de noapte', "  IF public.wa_noapte(v_acum) AND v_acord IS NULL THEN\n    RETURN wa.refuz_json('NOAPTE', 'intre 22:00 si 07:00 (ora Romaniei) nu se trimit mesaje de munca; se reia dupa 07:00 sau cu acordul explicit al owner-ului');\n  END IF;", '',
    async db => { const { c1, f1 } = await fixturi(db); await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'x') c`); return cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'e', 300, NULL, '2026-12-07T23:00:00+02:00'::timestamptz) c`)) }, 'NOAPTE'],
  ['marcarea fără CAS pe generație', "  IF t.lacat_generatie <> p_generatie THEN\n    RETURN jsonb_build_object('ok', false, 'cod', 'GENERATIE_VECHE', 'mesaj', 'lacatul a fost preluat de alt executor (generatia ' || t.lacat_generatie || ')', 'generatie', t.lacat_generatie);\n  END IF;", '',
    async db => { const { c1, f1 } = await fixturi(db); await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'x') c`); await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'e', 300, NULL, '2026-12-07T10:00:00+02:00'::timestamptz) c`); return cod(await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 0, 'sent', 'x', NULL, NULL) c`)) }, 'GENERATIE_VECHE'],
  ['punerea în coadă fără verificarea hash-ului la aceeași cheie', "    IF t.text_hash <> v_hash OR t.cont <> p_cont OR t.contact_id <> p_contact_id OR t.fir_id IS DISTINCT FROM p_fir_id THEN", "    IF false THEN",
    async db => { const { c1, f1 } = await fixturi(db); await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'x') c`); return cod(await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'alt text') c`)) }, 'CONFLICT_CHEIE'],
  ['colectarea care suprascrie textul la cheie existentă', "    ON CONFLICT (cont, cheie_sursa) DO NOTHING\n    RETURNING id INTO v_id;\n    IF v_id IS NULL THEN\n      v_exist := v_exist + 1;", "    ON CONFLICT (cont, cheie_sursa) DO UPDATE SET text = EXCLUDED.text\n    RETURNING id INTO v_id;\n    IF false THEN\n      v_exist := v_exist + 1;",
    // al doilea strat (trigger-ul): UPDATE-ul din ON CONFLICT cu marcajul „colectare” e refuzat 42501 → apelul mutantului pică (originalul: ok, 1 diferit); textul rămâne oricum
    async db => { const { c1 } = await fixturi(db); await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(1)])}) c`); const r = await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(1, { text: 'EDITAT' })])}) c`); return cod(r) + '/' + (await pg(db, `SELECT text FROM public.wa_mesaje WHERE cheie_sursa = '${mesaj(1).cheie_sursa}'`)).c }, 'OK/mesaj de proba 1'],
  ['firul fără incrementarea versiunii', "  NEW.versiune := OLD.versiune + 1; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();\n  RETURN NEW;\nEND $f$;\n-- mesajele", "  NEW.versiune := OLD.versiune; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();\n  RETURN NEW;\nEND $f$;\n-- mesajele",
    async db => { const { f1 } = await fixturi(db); return (await own(db, `UPDATE public.wa_fire SET stare = 'asteapta' WHERE id = ${f1} AND versiune = 1 RETURNING versiune`)).c }, 2],
  ['retenția înainte de 90 de zile', "f.inchis_la + interval '90 days' < v_acum ORDER BY f.id FOR NO KEY UPDATE", "f.inchis_la + interval '9 days' < v_acum ORDER BY f.id FOR NO KEY UPDATE",
    async db => { const { f1 } = await fixturi(db); await own(db, `UPDATE public.wa_fire SET stare = 'inchis' WHERE id = ${f1} RETURNING id`); return (await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '30 days') c`)).c?.fire }, 0],
  ['retenția care sare firele deja golite (bugul r1 P1-3)', "WHERE f.stare = 'inchis' AND f.inchis_la + interval '90 days' < v_acum ORDER BY f.id FOR NO KEY UPDATE", "WHERE f.stare = 'inchis' AND f.continut_sters_la IS NULL AND f.inchis_la + interval '90 days' < v_acum ORDER BY f.id FOR NO KEY UPDATE",
    async db => { const { c1, f1 } = await fixturi(db); await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'x') c`); await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'e', 300, NULL, '2026-12-07T10:00:00+02:00'::timestamptz) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'incert', 'x', NULL, NULL) c`)
      await own(db, `UPDATE public.wa_fire SET stare = 'inchis' WHERE id = ${f1} RETURNING id`); await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '91 days') c`)
      const id = (await pg(db, `SELECT id FROM public.wa_trimiteri WHERE cheie_idempotenta = '${K(1)}'`)).c; await own(db, `SELECT public.wa_owner_trimitere_rezolva(${id}, 'sent', 'verificat') c`)
      await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '92 days') c`); return (await pg(db, `SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE id = ${id}`)).c }, 'true'],
  ['preluarea care repreluă un lacăt expirat în expediere (r1 P1-2)', "  IF t.stare = 'expediere' THEN\n    -- lacăt expirat în expediere: efectul extern poate să fi început → incert, nu repreluare (L05)", "  IF false THEN\n    -- lacăt expirat în expediere: efectul extern poate să fi început → incert, nu repreluare (L05)",
    async db => { const { c1, f1 } = await fixturi(db); const Z = "'2026-12-07T10:00:00+02:00'::timestamptz"; await srv(db, `SELECT wa.srv_trimitere_pune('${K(1)}', 'asistent', ${c1}, ${f1}, 'x') c`); await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'e', 300, NULL, ${Z}) c`)
      await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'dry_run_ok', NULL, NULL, NULL) c`); await srv(db, `SELECT wa.srv_trimitere_marcheaza('${K(1)}', 1, 'expediere', NULL, NULL, NULL) c`)
      return cod(await srv(db, `SELECT wa.srv_trimitere_preia('${K(1)}', 'f', 300, NULL, ${Z} + interval '1 hour') c`)) }, 'INCERT_EXPIRAT'],
  ['colectarea fără verificarea identității cheii înaintea scrierii (r1 P1-5)', "    IF EXISTS (SELECT 1 FROM public.wa_mesaje x WHERE x.cont = p_cont AND x.cheie_sursa = e ->> 'cheie_sursa' AND (x.contact_id <> p_contact_id OR x.directie <> (e ->> 'directie'))) THEN\n      RETURN jsonb_build_object('ok', false, 'cod', 'CONFLICT_CHEIE', 'mesaj', 'cheia sursei e deja folosita de un mesaj al altui contact sau cu alta directie', 'pozitie', i, 'cheie_sursa', e ->> 'cheie_sursa');\n    END IF;", '',
    async db => { const { c1, c2 } = await fixturi(db); await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(1)])}) c`); return cod(await srv(db, `SELECT wa.srv_mesaje_scrie(${c2}, 'asistent', ${J([mesaj(1)])}) c`)) }, 'CONFLICT_CHEIE'],
  ['politica SELECT pe mesaje deschisă (USING true)', "CREATE POLICY wa_mesaje_owner_select ON public.wa_mesaje FOR SELECT TO authenticated USING (public.wa_e_owner());", "CREATE POLICY wa_mesaje_owner_select ON public.wa_mesaje FOR SELECT TO authenticated USING (true);",
    async db => 'APLICAT', 'postconditie'],
  ['progresul salvat pe un reper nepersistat', "    IF v_ora IS NULL THEN RETURN wa.refuz_json('REPER_NEPERSISTAT', 'reperul nu e un mesaj persistat al conversatiei: progresul se salveaza doar dupa persistare'); END IF;", '',
    async db => { const { c1 } = await fixturi(db); return cod(await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', 'inexistent_cheie_000', true, false, 'x') c`)) }, 'REPER_NEPERSISTAT'],
  ['progresul care se dă înapoi (r1 P2-7 / r2 P2-3: monotonia din ramura de conflict)', "   WHERE EXCLUDED.reper_ora IS NULL OR c.reper_ora IS NULL OR EXCLUDED.reper_ora >= c.reper_ora\n  RETURNING c.contact_id INTO v_scris;", "   WHERE true\n  RETURNING c.contact_id INTO v_scris;",
    async db => { const { c1 } = await fixturi(db); await srv(db, `SELECT wa.srv_mesaje_scrie(${c1}, 'asistent', ${J([mesaj(1), mesaj(4)])}) c`); await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', '${mesaj(4).cheie_sursa}', true, false, 'x') c`)
      return cod(await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', '${mesaj(1).cheie_sursa}', true, false, 'x') c`)) }, 'REPER_VECHI'],
  ['un trigger în plus cu alt prefix pe un tabel wa (r3 P2-3: inventarul pe tabele, nu pe nume)', "CREATE TRIGGER trg_wa_fire_garda BEFORE INSERT OR UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_fire_garda();",
    "CREATE TRIGGER trg_wa_fire_garda BEFORE INSERT OR UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_fire_garda();\nCREATE TRIGGER zz_wa_extra BEFORE INSERT ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_fire_garda();",
    async db => 'APLICAT', 'postconditie'],
  ['garda contactelor doar pe UPDATE OF numar (r4 P2: definiția completă a trigger-ului, nu doar tipul)', "CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION public.wa_contacte_garda();",
    "CREATE TRIGGER trg_wa_contacte_garda BEFORE INSERT OR UPDATE OF numar ON public.wa_contacte FOR EACH ROW EXECUTE FUNCTION public.wa_contacte_garda();",
    async db => 'APLICAT', 'postconditie'],
  ['EXECUTE pe funcțiile de server și pentru service_role', "wa.srv_fir_actualizeaza(bigint, integer, jsonb), wa.srv_curatare_retentie(timestamptz) TO wa_colector;",
    "wa.srv_fir_actualizeaza(bigint, integer, jsonb), wa.srv_curatare_retentie(timestamptz) TO wa_colector, service_role;",
    async db => 'APLICAT', 'postconditie'],
  ['RPC-ul owner public cu set_config direct (poarta 0e: migrarea s-ar comite și runnerul ar da cod 30)', "  PERFORM public.wa_apelant_owner();\n  RETURN wa.owner_mesaj_prelucrat(p_id, p_fir_id);",
    "  PERFORM public.wa_apelant_owner();\n  PERFORM set_config('wa.op', '', true);\n  RETURN wa.owner_mesaj_prelucrat(p_id, p_fir_id);",
    async db => 'APLICAT', 'postconditie'],
  ['RPC-ul owner public cu SET ROLE (poarta 0e, alt motiv decât set_config)', "  PERFORM public.wa_apelant_owner();\n  RETURN wa.owner_trimitere_rezolva(p_id, p_stare, p_nota);",
    "  PERFORM public.wa_apelant_owner();\n  SET LOCAL ROLE postgres;\n  RETURN wa.owner_trimitere_rezolva(p_id, p_stare, p_nota);",
    async db => 'APLICAT', 'postconditie'],
  ['logica cu marcaj (wa.owner_*) expusă: EXECUTE pentru authenticated', "wa.srv_fir_actualizeaza(bigint, integer, jsonb), wa.srv_curatare_retentie(timestamptz) TO wa_colector;",
    "wa.srv_fir_actualizeaza(bigint, integer, jsonb), wa.srv_curatare_retentie(timestamptz) TO wa_colector;\nGRANT EXECUTE ON FUNCTION wa.owner_mesaj_prelucrat(bigint, bigint) TO authenticated;",
    async db => 'APLICAT', 'postconditie'],
  ['trigger-ul mesajelor cu condiția pe NULL evaluată cu NOT (bugul găsit de dry-run în r1)', "    IF ((v_op = 'colectare' AND NEW.colectat_de = 'colector') OR (v_op IN ('trimitere', 'rezolvare') AND NEW.colectat_de = 'trimitere')) IS NOT TRUE THEN\n      RAISE EXCEPTION 'wa: mesajele se scriu doar prin functiile de server (colectare / trimitere)' USING ERRCODE = '42501';",
    "    IF NOT ((v_op = 'colectare' AND NEW.colectat_de = 'colector') OR (v_op IN ('trimitere', 'rezolvare') AND NEW.colectat_de = 'trimitere')) THEN\n      RAISE EXCEPTION 'wa: mesajele se scriu doar prin functiile de server (colectare / trimitere)' USING ERRCODE = '42501';",
    async db => { const { c1 } = await fixturi(db); return (await pg(db, `INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (${c1}, 'asistent', 'primit', now(), 'x', 'mutant_cheie_000002', 'colector') RETURNING id`).catch(e => ({ code: e.code }))).code }, '42501'],
  ['trigger-ul mesajelor fără cererea marcajului', "    IF ((v_op = 'colectare' AND NEW.colectat_de = 'colector') OR (v_op IN ('trimitere', 'rezolvare') AND NEW.colectat_de = 'trimitere')) IS NOT TRUE THEN\n      RAISE EXCEPTION 'wa: mesajele se scriu doar prin functiile de server (colectare / trimitere)' USING ERRCODE = '42501';\n    END IF;", '',
    async db => { const { c1 } = await fixturi(db); return (await pg(db, `INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, text, cheie_sursa, colectat_de) VALUES (${c1}, 'asistent', 'primit', now(), 'x', 'mutant_cheie_000001', 'colector') RETURNING id`).catch(e => ({ code: e.code }))).code }, '42501'],
]
for (const [et, din, in_, scenariu, asteptat] of MUTANTI) {
  let mutant
  try { mutant = aplica(M, [[din, in_]]) } catch (e) { ok(false, `${et}: ${e.message}`); continue }
  const db = await bazaGoala()
  const ra = await livreaza(db, mutant)
  if (!ra.ok) { ok(asteptat === 'postconditie' && /postconditie/.test(ra.eroare), `${et}: mutantul nu se aplică (postcondițiile îl prind): ${ra.eroare.slice(0, 120)}`); await db.close(); continue }
  if (asteptat === 'postconditie') { ok(false, `${et}: mutantul S-A APLICAT (postcondițiile nu l-au prins)`); await db.close(); continue }
  const gasit = await scenariu(db)
  ok(gasit !== asteptat, `${et}: prins (original ar fi dat ${JSON.stringify(asteptat)}, mutantul dă ${JSON.stringify(gasit)})`)
  await db.close()
}

console.log('7. paritatea ajutătoarelor cu scripturile Python (tabelul comun de cazuri)')
{
  const par = JSON.parse(citeste(F_PAR))
  const db = await bazaNoua()
  let rau = []
  for (const [in_, out] of par.numere) { const r = (await pg(db, `SELECT public.wa_norm_numar(${in_ === null ? 'NULL' : `'${in_}'`}) c`)).c; if ((r ?? null) !== out) rau.push(`numar ${JSON.stringify(in_)} → ${r} (așteptat ${out})`) }
  for (const [in_, out] of par.hash) { const r = (await pg(db, `SELECT public.wa_text_hash(${J(in_).replace('::jsonb', '::jsonb #>> \'{}\'')}) c`)).c; if (r !== out) rau.push(`hash ${JSON.stringify(in_)} → ${r} (așteptat ${out})`) }
  for (const [in_, out] of par.noapte) { const r = (await pg(db, `SELECT public.wa_noapte('${in_}'::timestamptz) c`)).c; if (r !== out) rau.push(`noapte ${in_} → ${r} (așteptat ${out})`) }
  ok(!rau.length, `SQL = tabelul de paritate (${par.numere.length} numere, ${par.hash.length} hash-uri, ${par.noapte.length} momente)` + (rau.length ? ': ' + rau.slice(0, 3).join('; ') : ''))
  ok(par.hash.every(([i, o]) => sha256(i.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/[ \t\n\r\f\v]+$/, '')) === o), 'tabelul hash-urilor = sha256 pe textul canonic (calculat independent în Node)')
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
