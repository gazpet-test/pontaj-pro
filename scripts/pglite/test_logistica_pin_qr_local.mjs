// Proba LOCALĂ a migrării 20270210a (Logistica: dreptul separat pentru PIN-urile QR ale șoferilor) pe PGlite — NU atinge nicio bază reală.
// Baza = fixture-ul probei 20261117a (scripts/test_employees_pii_fixture.sql, exclusiv fictiv; app_modules cu coloanele reale din
//   supabase/tests/conturi_schelet_supabase.sql) + migrarea 20261117a REALĂ (aplicată pe producție), apoi privilegiile implicite Supabase (EXECUTE pe
//   funcțiile noi pentru anon / authenticated / service_role — revocările migrării trebuie să le scoată). 20270210a rulează ca runnerul: plafonul
//   STANDARD 5000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Forma: validatorul runnerului, fișierele LF fără BOM, detectorul porților Izometrie, LOCK-ul static, corpul gărzii = 20261117a VERBATIM în afara
//    blocului marcat (migrare) și EXACT (revenire), amprentele scrise = corpurile din text, fără SQL dinamic / mutatori în corpuri.
// 1. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI;
//    livrarea aprobată; poarta 0e (scripts/control_0e.sql) = 0 rânduri înainte și după.
// 2. Comportamentul (așteptatul scris de mână din cerere, L25; apelurile ca rolul authenticated cu JWT-ul contului): matricea citire / scriere,
//    coloanele listei (fără CNP / IBAN / telefon …), validarea, CAS, reluarea, dublurile (indexul pe toate căile), fișa inactivă, căile directe
//    neschimbate, marcajul de proveniență (fals / scurs în afara RPC-ului = refuz).
// 3. Paritatea UI ↔ BD (L19): dreptPinQr (src/lib/pinQrDrept.js) = fn_pin_qr_drept pe aceeași matrice; PIN_NOU = regex-ul din BD.
// 4. Refuzurile migrării / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare.
// 5. MUTANȚI pe corpurile migrării și pe revenire — fiecare TREBUIE să pice o probă.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_logistica_pin_qr_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte rescrie lista revizuită)
// r4 (07.12.2026): TOTUL rulează ca rolul de livrare din producție — postgres NOSUPERUSER (CREATEROLE, CREATEDB, BYPASSRLS), membru al rolurilor API;
//   superuser-ul bootstrap (oid 10) e redenumit supabase_admin, ca pe Supabase (pgliteNou). Așa s-a ratat r3: clauza SET gazpet.* a funcției trecea
//   doar ca superuser; aici ea pică 42501 (canarul din secțiunea 1). Doar manipulările de fixture care cer superuser trec prin caSuper.
//   PGLITE_DIR cu @electric-sql/pglite@0.4.x (PostgreSQL 17.5, ca producția). NU 0.3.x: acolo un non-superuser nu poate citi pg_am / pg_opclass /
//   pg_opfamily / pg_amop / pg_amproc / pg_tablespace (deși ACL-ul o permite), deci pașii L15 ai runnerului pică (pe PG real și pe clonă merg).
// Limită: PGlite are o singură conexiune: concurența (două scrieri pe același PIN / angajat) se sprijină pe indexul unic (garanția PostgreSQL) +
//   rândul angajatului FOR UPDATE; proba cu două sesiuni pe clonă = pașii din raport (coordonatorul).
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { dreptPinQr, PIN_NOU } = await import(pathToFileURL(join(ROOT, 'src/lib/pinQrDrept.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'pinqr_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270210a_logistica_pin_qr_drept', NUME_REV = NUME + '_ROLLBACK', NUME_PII = '20261117a_employees_pii'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_PREVIEW = `supabase/tests/${NUME}_preview.sql`, F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_TEST = 'scripts/pglite/test_logistica_pin_qr_local.mjs'
const F_LIB = 'src/lib/pinQrDrept.js'
const MIG = citeste(F_MIG), REV = citeste(F_REV), PII = citeste(`supabase/migrations/${NUME_PII}.sql`)
const SCHELET_CONTURI = citeste('supabase/tests/conturi_schelet_supabase.sql')
const FIXTURE = (() => {
  const f = citeste('scripts/test_employees_pii_fixture.sql')
  const vechi = 'CREATE TABLE public.app_modules(key text PRIMARY KEY);\n'
  if (f.split(vechi).length !== 2) throw new Error('fixture: app_modules nu se găsește o dată')
  const i = SCHELET_CONTURI.indexOf('CREATE TABLE public.app_modules ('), j = SCHELET_CONTURI.indexOf(');\n', i) + 3
  return f.replace(vechi, SCHELET_CONTURI.slice(i, j)).replace("INSERT INTO app_modules VALUES('magazie'),('logistica');", "INSERT INTO app_modules (key, name, is_active) VALUES ('magazie', 'magazie', true), ('logistica', 'logistica', true);")
})()
const ROLURI = `DO $r$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
END $r$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;`
// privilegiile implicite Supabase (producție), puse DUPĂ 20261117a: funcțiile / tabelele noi primesc implicit totul pentru rolurile API
const IMPLICITE = `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;`

// rolul de livrare ca în producție (L25): oid 10 = supabase_admin (superuser); postgres = rol obișnuit NOSUPERUSER, proprietarul obiectelor
const BOOT_NOSUPER = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  // baza e a lui postgres (ca pe Supabase); GRANT … ON DATABASE pică în PGlite („tuple concurrently deleted”), ALTER DATABASE … OWNER merge
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres']
async function pgliteNou() {
  const db = await PGlite.create()
  for (const s of BOOT_NOSUPER) await db.exec(s)
  await db.exec(ROLURI)
  await db.exec('GRANT anon, authenticated, service_role TO postgres')
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, session_user::text AS su, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.su !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('pgliteNou: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  return db
}
// o manipulare de fixture care cere superuser (ex. ALTER ROLE … SET gazpet.*); sesiunea revine MEREU la postgres
async function caSuper(db, sql) {
  await db.exec('SET SESSION AUTHORIZATION supabase_admin')
  try { return await db.exec(sql) } finally { await db.exec('SET SESSION AUTHORIZATION postgres') }
}

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) {
    const n = t.split(din).length - 1
    if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100))
    t = t.split(din).join(in_)
  }
  return t
}
const intre = (t, a, b) => { const i = t.indexOf(a); if (i < 0) return null; const j = t.indexOf(b, i + a.length); return j < 0 ? null : t.slice(i + a.length, j) }
// corpul (prosrc) al unei funcții din text: între „AS $tag$” și „$tag$;” (antetul dat)
const corpTxt = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1] + ';', a)) }
const BLOC_A = '  -- >>> 20270210a: excepția PIN QR.', BLOC_B = '  -- <<< 20270210a\n'
const fara20270210a = c => { const i = c.indexOf(BLOC_A), j = c.indexOf(BLOC_B); return i < 0 || j < 0 ? null : c.slice(0, i) + c.slice(j + BLOC_B.length) }

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })

async function livreaza(db, text, { nume: n = NUME, plafon = PLAFON_STANDARD, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${n}:' || txid_current(), true);` : '',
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
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })

// ── conturile și datele (scrise de mână; exclusiv fictive) ──
const uid = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
// fixture: 1 nimic, 2 owner, 3 HR modificare + personal, 4 HR doar modificare, 5 doar personal, 6/7/8 magazie viewer/editor/admin, 9 logistica admin
const U = { NIMIC: uid(1), OWNER: uid(2), HRMP: uid(3), HRM: uid(4), HRP: uid(5), MAGV: uid(6), MAGE: uid(7), MAGA: uid(8), LOGA: uid(9),
  PINE: uid(10), PINA: uid(11), PINV: uid(12), PINMAG: uid(13) }
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.PINE}'), ('${U.PINA}'), ('${U.PINV}'), ('${U.PINMAG}');
INSERT INTO public.profiles (id) VALUES ('${U.PINE}'), ('${U.PINA}'), ('${U.PINV}'), ('${U.PINMAG}');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.PINMAG}', 'magazie', 'editor'), ('${U.PINE}', 'logistica', 'editor'),
  ('${U.PINV}', 'logistica', 'viewer');
INSERT INTO public.employees (name, department, functie, active, qr_pin, qr_pin_active, telefon, cnp) VALUES
  ('SOFER DOI', 'LOG', 'Sofer', true, '111111', true, '0700000002', 'FICTIV2'),
  ('SOFER TREI', 'LOG', 'Sofer', true, NULL, false, '0700000003', 'FICTIV3'),
  ('FOST SOFER', 'LOG', 'Sofer', false, '222222', true, '0700000004', 'FICTIV4'),
  ('SOFER CINCI', 'LOG', 'Sofer', true, '333333', false, '0700000005', 'FICTIV5'),
  ('FOST INACTIV', 'LOG', 'Sofer', false, '444444', false, '0700000006', 'FICTIV6');`
// dreptul îl acordă coordonatorul DUPĂ migrare (cheia există doar după ea) — aici, ca postgres
const ACORDA = `INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
  ('${U.PINE}', 'pin_qr_soferi', 'editor'), ('${U.PINA}', 'pin_qr_soferi', 'admin'), ('${U.PINV}', 'pin_qr_soferi', 'viewer'), ('${U.PINMAG}', 'pin_qr_soferi', 'editor');`
// așteptatul (din cerere): owner + date personale + cheia (viewer = doar citire); restul nimic (HR doar-modificare, magazie, logistica = nu)
const ASTEPTAT = {
  NIMIC: [false, false], OWNER: [true, true], HRMP: [true, true], HRM: [false, false], HRP: [true, true], MAGV: [false, false], MAGE: [false, false],
  MAGA: [false, false], LOGA: [false, false], PINE: [true, true], PINA: [true, true], PINV: [true, false], PINMAG: [true, true],
}
// lista: angajații activi (1, 2, 3, 5) + fostul angajat cu PIN-ul încă activ (4); fără 6 (inactiv, PIN inactiv)
const LISTA_IDS = [1, 2, 3, 4, 5]
const COLOANE_LISTA = ['id', 'name', 'functie', 'activ', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la']

async function bazaNoua({ cuDate = true } = {}) {
  const db = await pgliteNou()
  await db.exec(FIXTURE)
  await db.exec('BEGIN ISOLATION LEVEL READ COMMITTED;')
  await db.query(`SELECT set_config('gazpet.livrare_migrare', '${NUME_PII}:' || txid_current(), true)`)
  try { await db.exec(PII + '\nCOMMIT;') } catch (e) { await db.exec('ROLLBACK'); throw new Error('20261117a nu se aplică pe fixture: ' + e.message) }
  await db.exec(IMPLICITE)
  if (cuDate) await db.exec(DATE)
  return db
}
async function bazaCuMigrare({ acorda = true } = {}) {
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  if (!a.ok) throw new Error('20270210a nu se aplică pe bază: ' + a.eroare)
  if (acorda) await db.exec(ACORDA)
  return db
}
// apel ca un cont, în tranzacția lui (COMMIT, sau ROLLBACK la proba = true): { rows } / { code, message }
async function ca(db, cont, sql, params = [], { proba = false, rol = 'authenticated', inainte = '' } = {}) {
  const u = U[cont]
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol};` + (u ? ` SELECT set_config('request.jwt.claim.sub', '${u}', true); SELECT set_config('request.jwt.claims', '{"sub": "${u}", "role": "${rol}"}', true);` : '') + inainte)
  let r
  try { r = await db.query(sql, params) } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows, fields: r.fields?.map(f => f.name) } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
const LISTA = 'SELECT * FROM public.fn_pin_qr_lista()'
const SCRIE = 'SELECT public.fn_pin_qr_scrie($1, $2, $3, $4, $5) AS r'
const pinuri = async db => Object.fromEntries((await db.query('SELECT id, qr_pin, qr_pin_active, qr_pin_creat_la IS NOT NULL AS are_data FROM public.employees ORDER BY id')).rows.map(r => [r.id, `${r.qr_pin ?? '-'}|${r.qr_pin_active}|${r.are_data}`]))
const randAngajat = async (db, id) => (await db.query('SELECT to_jsonb(e) - ARRAY[\'qr_pin\',\'qr_pin_active\',\'qr_pin_creat_la\'] AS rest FROM public.employees e WHERE id = $1', [id])).rows[0].rest
// starea de catalog + date atinse de migrare (pentru „nimic schimbat” și pentru revenire = starea de dinainte)
const Q_STARE = `SELECT
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
     || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
  (SELECT string_agg(t.tgname::text || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgnargs, ',' ORDER BY t.tgname::text)
     FROM pg_trigger t WHERE t.tgrelid = 'public.employees'::regclass AND NOT t.tgisinternal) AS tg,
  (SELECT string_agg(pol.polname::text || ':' || pol.polcmd::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '-') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '-'), ',' ORDER BY pol.polname::text)
     FROM pg_policy pol WHERE pol.polrelid = 'public.employees'::regclass) AS pol,
  (SELECT string_agg(i.indexname || ':' || i.indexdef, ',' ORDER BY i.indexname) FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'employees') AS idx,
  (SELECT coalesce(c.relacl::text, '-') FROM pg_class c WHERE c.oid = 'public.employees'::regclass) AS acl,
  (SELECT string_agg(a.attname || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = 'public.employees'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS acl_col,
  (SELECT string_agg((to_jsonb(m) - 'created_at')::text, '|' ORDER BY m.key) FROM public.app_modules m) AS module,
  (SELECT string_agg((to_jsonb(u) - 'id' - 'granted_at')::text, '|' ORDER BY u.profile_id, u.module) FROM public.user_module_access u) AS acces,
  (SELECT md5(string_agg(to_jsonb(e)::text, '|' ORDER BY e.id)) FROM public.employees e) AS ang`
const stare = async db => JSON.stringify((await db.query(Q_STARE)).rows[0])
const CONTROL_0E = citeste('scripts/control_0e.sql')
const poarta0e = async db => (await db.query(CONTROL_0E.replace(/;\s*$/, ''))).rows

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. forma: validatorul runnerului, fișierele, detectorul porților, LOCK-ul static, corpul gărzii VERBATIM, amprentele scrise')
const LOCK = 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
const ANTET_GARDA = 'CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger'
const CORP_PII = corpTxt(PII, 'CREATE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger')
const CORP_MIG = corpTxt(MIG, ANTET_GARDA), CORP_REV = corpTxt(REV, ANTET_GARDA)
const CORPURI = {
  drept: corpTxt(MIG, 'CREATE FUNCTION public.fn_pin_qr_drept(p_scriere boolean)'),
  lista: corpTxt(MIG, 'CREATE FUNCTION public.fn_pin_qr_lista()'),
  scrie: corpTxt(MIG, 'CREATE FUNCTION public.fn_pin_qr_scrie('),
}
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_STANDARD} (standard): ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD), '--plafon-extins')
  ok(!vx.ok && /PLAFON_(EXTINS_)?DIFERIT/.test(vx.out), 'migrarea cu --plafon-extins = refuz (nu declară opțiunea): ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  for (const f of [F_MIG, F_REV, F_OBIECTE, F_PREVIEW, F_CONC, F_TEST, F_LIB].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  for (const [nume, t] of [['migrarea', MIG], ['revenirea', REV]]) {
    const linii = t.split('\n').filter(l => /^\s*LOCK /.test(l))
    ok(linii.length === 1 && linii[0] === LOCK && t.indexOf(LOCK) > t.indexOf('END $pre$;') && t.indexOf(LOCK) < t.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(t),
      `${nume}: UN LOCK static pe employees, la nivelul de sus, după $pre$ și ÎNAINTEA verificărilor de stare`)
  }
  ok(CORP_PII && CORP_MIG && fara20270210a(CORP_MIG) === CORP_PII, 'garda din migrare = corpul 20261117a VERBATIM + DOAR blocul marcat „>>> 20270210a”')
  ok(CORP_REV === CORP_PII, 'garda din revenire = corpul 20261117a EXACT')
  // amprentele scrise în migrare / revenire = md5 al corpurilor din text (sursă independentă: textul, nu catalogul)
  const amp = { GARDA: md5(CORP_PII), GARDA_NOUA: md5(CORP_MIG), DREPT: md5(CORPURI.drept), LISTA: md5(CORPURI.lista), SCRIE: md5(CORPURI.scrie) }
  ok(!/DE_CALCULAT/.test(MIG) && !/DE_CALCULAT/.test(REV), 'nicio amprentă necompletată (DE_CALCULAT) în migrare / revenire')
  const inMig = s => MIG.includes(`'${s}'`), inRev = s => REV.includes(`'${s}'`)
  ok(inMig(amp.GARDA) && inMig(amp.GARDA_NOUA) && inMig(amp.SCRIE) && inRev(amp.GARDA) && inRev(amp.GARDA_NOUA) && inRev(amp.DREPT) && inRev(amp.LISTA) && inRev(amp.SCRIE),
    `amprentele din text: garda 20261117a ${amp.GARDA}, garda nouă ${amp.GARDA_NOUA}, drept ${amp.DREPT}, listă ${amp.LISTA}, scriere ${amp.SCRIE}`)
  const rele = Object.entries({ ...CORPURI, garda: CORP_MIG }).filter(([, c]) => /(\bexecute\b|set_config|search_path|request\.jwt)/i.test(c)).map(([k]) => k)
  ok(!rele.length, 'corpurile noi / garda nu conțin SQL dinamic, set_config, search_path sau request.jwt (poarta 0e, mutatorii E2): ' + (rele.join(', ') || '-'))
  // r4: marcajul NU mai stă în configurația funcției (clauza SET gazpet.* cere superuser); îl pune DOAR SET LOCAL static, în blocul UPDATE-ului, golit după
  ok(MIG.includes("CREATE FUNCTION public.fn_pin_qr_scrie(p_employee_id bigint, p_actiune text, p_pin text, p_pin_citit text, p_activ_citit boolean) RETURNS jsonb\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\n")
    && !/^(LANGUAGE|CREATE)[^\n]* SET gazpet\./m.test(MIG) && !/SET gazpet\./.test(MIG.replace(/SET LOCAL gazpet\.pin_qr_scriere/g, '')),
    'marcajul de proveniență NU e în configurația vreunei funcții (fn_pin_qr_scrie are doar search_path)')
  ok(CORPURI.scrie.split('gazpet.pin_qr_scriere').length === 3
    && /\n  BEGIN\n    --[^\n]*\n    SET LOCAL gazpet\.pin_qr_scriere = 'fn_pin_qr_scrie';\n    UPDATE public\.employees e\n[^;]*RETURNING e\.qr_pin_active, e\.qr_pin_creat_la INTO v_rez;\n    SET LOCAL gazpet\.pin_qr_scriere = '';\n  EXCEPTION WHEN unique_violation THEN\n/.test(CORPURI.scrie)
    && ['drept', 'lista'].every(k => !CORPURI[k].includes('pin_qr_scriere')),
    'corpul RPC-ului: marcajul = 2 × SET LOCAL static, imediat înainte / după UPDATE, ÎN blocul cu EXCEPTION (eroarea îl anulează); altundeva nicăieri')
  // blocurile comune (L19): verificarea exactă a triggerelor gărzii = același text în $stare$ / $post$ ale migrării și în revenire (+ preview: aceeași condiție);
  // rândul cheii = același text în $post$, în revenire și în INSERT
  const blocuri = (t, nume) => t.split(`-- >>> ${nume}`).slice(1).map(b => b.slice(b.indexOf('\n') + 1, b.indexOf(`-- <<< ${nume}`)))
  const tg = [...blocuri(MIG, 'TRIGGERE GARDA 20261117a'), ...blocuri(REV, 'TRIGGERE GARDA 20261117a')]
  ok(tg.length === 3 && tg.every(b => b === tg[0]) && /tgenabled = 'O'/.test(tg[0]) && /tgqual IS NULL/.test(tg[0]) && /tgargs, 'hex'/.test(tg[0]) && /tgattr/.test(tg[0]),
    `blocul TRIGGERE GARDA: același text de 3 ori (migrare $stare$ / $post$, revenire), cu stare / WHEN / argumente / coloane (${tg.length})`)
  const condPrev = s => s.replace(/\s+/g, ' ').match(/AND \(\(t\.tgname = 'trg_employees_zz_pii_write_personal'.*?cardinality\(t\.tgattr::int2\[\]\) = 0\)\)\)/)?.[0]
  ok(condPrev(citeste(F_PREVIEW)) && condPrev(citeste(F_PREVIEW)) === condPrev(tg[0]), 'preview: aceeași condiție pe triggere ca blocul comun')
  const rc = [...blocuri(MIG, 'RAND CHEIE 20270210a'), ...blocuri(REV, 'RAND CHEIE 20270210a')]
  const desc = (rc[0] || '').match(/description = '([^']+)'/)?.[1]
  ok(rc.length === 2 && rc[0] === rc[1] && desc && MIG.includes(`VALUES ('pin_qr_soferi', NULL, 'PIN-uri QR șoferi', '🔑',\n        '${desc}',\n        true, false);`),
    'blocul RAND CHEIE: același text în $post$ și în revenire, iar descrierea = cea din INSERT')
  // scriptul de concurență (clonă): sintaxa bash + extragerea lui Python rulată pe fișierele reale; SQL-ul extras se aplică pe PGlite (fixture → 20261117a →
  // 20270210a de la LOCK, cu marcaj → revenirea de la LOCK), iar amprentele gărzii din script = cele din text
  const CONC = citeste(F_CONC)
  let sint
  try { execFileSync('bash', ['-n', join(ROOT, F_CONC)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); sint = '' } catch (e) { sint = String(e.stderr || e.message) }
  ok(sint === '', 'concurența: bash -n trece ' + sint.slice(0, 160))
  const py = intre(CONC, "<<'PY'\n", '\nPY\n')
  const dc = mkdtempSync(join(TMP, 'conc_'))
  writeFileSync(join(dc, 'extrage.py'), py)
  let ext
  try {
    ext = execFileSync('bash', ['-c', 'exec python3 -X utf8 "$@"', '_', join(dc, 'extrage.py'), join(ROOT, 'scripts/test_employees_pii_fixture.sql'), join(ROOT, 'supabase/tests/conturi_schelet_supabase.sql'),
      join(ROOT, 'supabase/migrations/20261117a_employees_pii.sql'), join(ROOT, F_MIG), join(ROOT, F_REV), dc], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) { ext = 'EROARE ' + (e.stderr || e.message) }
  ok(/^ +extras: schelet \d+, 20261117a \d+, 20270210a \d+, revenirea \d+ caractere/.test(ext), 'concurența: extragerea Python pe fișierele reale ' + ext.trim().slice(0, 140))
  const g1 = (CONC.match(/^GARDA_VECHE=([0-9a-f]{32})$/m) || [])[1], g2 = (CONC.match(/^GARDA_NOUA=([0-9a-f]{32})$/m) || [])[1]
  ok(g1 === md5(CORP_PII) && g2 === md5(CORP_MIG), `concurența: amprentele gărzii din script = cele din text (${g1} / ${g2})`)
  if (/^ +extras/.test(ext)) {
    const db = await pgliteNou()
    const f = n => readFileSync(join(dc, n), 'utf8')
    let pas = 'roluri'
    try {
      pas = 'schelet'; await db.exec('BEGIN;\n' + f('schelet.sql') + '\nCOMMIT;')
      pas = '20261117a'; await db.exec('BEGIN;\n' + f('pii.sql') + '\nCOMMIT;')
      pas = 'date'; await db.exec(IMPLICITE + DATE)
      pas = '20270210a'; await db.exec(`BEGIN;\nSELECT set_config('gazpet.livrare_migrare', '${NUME}:' || txid_current(), true);\n` + f('mig.sql') + '\nCOMMIT;')
      const dupa = (await db.query("SELECT (SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\\_pin\\_qr\\_%')::int AS n")).rows[0].n
      pas = 'revenirea'; await db.exec(`BEGIN;\nSELECT set_config('gazpet.livrare_migrare', '${NUME_REV}:' || txid_current(), true);\n` + f('rev.sql') + '\nCOMMIT;')
      const rev = (await db.query("SELECT (SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\\_pin\\_qr\\_%')::int AS n")).rows[0].n
      ok(dupa === 3 && rev === 0, `concurența: SQL-ul extras se aplică (fixture → 20261117a → 20270210a → revenirea): ${dupa} funcții, apoi ${rev}`)
      // r4 (Jak r4-1 P2): verificarea rolului și canarul din script, rulate ca postgres NOSUPERUSER: rezultatul = așteptarea scrisă în script
      const lr = CONC.match(/^astept "([^"]+)" "\$\(q "(SELECT current_user [^\n]*?)"\)" "conexiunile probei/m)
      const rr = lr ? (await db.query(lr[2])).rows[0] : null
      ok(lr && rr && Object.values(rr)[0] === lr[1], `concurența: verificarea rolului din script dă exact așteptarea ei (${lr?.[1]} / ${rr ? Object.values(rr)[0] : '-'})`)
      const lc = CONC.match(/^CANAR="\$\(psql [^\n]*? -c "([^"]+)" 2>&1\)"\ncontine '([^']+)'/m)
      let rc = 'TRECUT'
      if (lc) { try { await db.exec('BEGIN;\n' + lc[1] + '\nCOMMIT;') } catch (e) { rc = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } } }
      ok(lc && rc.includes(lc[2]), `concurența: canarul din script pică exact cu mesajul așteptat (${rc.slice(0, 90)})`)
    } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } ok(false, `concurența: SQL-ul extras pică la ${pas}: ${e.message}`) } finally { await db.close() }
  }
}

console.log('1. livrarea L15 v2: manifestul (ROLLBACK) = lista revizuită; GLOBAL greșit / manifest incomplet = refuzul runnerului; livrarea aprobată; poarta 0e')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  // canarul harness-ului (r4): sesiunea e postgres NOSUPERUSER, iar forma din r3 (clauza SET gazpet.* pe funcție) pică exact ca pe clonă
  const rol = (await b.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, has_parameter_privilege('postgres', 'gazpet.pin_qr_scriere', 'SET') AS p")).rows[0]
  let canar
  try { await b.exec("CREATE FUNCTION public.canar_r3() RETURNS int LANGUAGE sql SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie' AS $c$ SELECT 1 $c$"); canar = 'CREAT' } catch (e) { canar = `${e.code} ${e.message}` }
  ok(rol.cu === 'postgres' && rol.s === false && rol.p === false && /^42501 permission denied to set parameter "gazpet\.pin_qr_scriere"/.test(canar),
    `harness: postgres NOSUPERUSER, fără SET pe parametru; clauza SET gazpet.* a funcției (forma r3) = ${canar}`)
  const r3 = await livreaza(b, aplica(MIG, [["LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_e record;", "LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie' AS $f$\nDECLARE v_e record;"]]))
  ok(!r3.ok && /permission denied to set parameter "gazpet\.pin_qr_scriere"/.test(r3.eroare), 'migrarea în forma r3 (marcaj în configurația funcției) pică ca pe clonă: ' + (r3.eroare || 'APLICATA').slice(0, 120))
  const s0 = await stare(b)
  const z0 = await poarta0e(b)
  ok(z0.length === 0, 'poarta 0e pe baza de dinainte: 0 rânduri ' + JSON.stringify(z0).slice(0, 200))
  // preview-ul de producție (doar citire) pe baza de dinainte: comenzile psql = doar „\echo”; valorile așteptate scrise de mână
  const PREV = citeste(F_PREVIEW)
  const meta = PREV.split('\n').filter(l => l.startsWith('\\'))
  ok(meta.length === 6 && meta.every(l => /^\\echo === \d\. [^\\]+$/.test(l)), `preview: comenzile psql = 6 × „\\echo === N. …” (${meta.length})`)
  const rp = await b.exec(PREV.split('\n').filter(l => !l.startsWith('\\')).join('\n'))
  const sel = rp.filter(r => r.fields?.length)
  const [p0, p1, p2a, p2b, p3, p4, p5] = sel.map(r => r.rows)
  ok(sel.length === 7 && p0[0].versiunea_folosita === false && Number(p0[0].functii_noi_astepta_0) === 0 && p0[0].index_exista_astepta_f === false
    && Number(p0[0].cheia_astepta_0) === 0 && Object.values(p1[0]).every(v => v === true) && p2a.length === 0 && p2b[0].qr_pin_active_not_null === true
    && Number(p3[0].pin_active) === 3 && Number(p3[0].pin_inactive) === 2 && Number(p3[0].pin_alt_format_decat_6_cifre) === 1 && Number(p3[0].fise_inactive_cu_pin_activ) === 1
    && Number(p3[0].randuri_in_lista_noua) === 5 && Number(p4[0].owner) === 1 && Number(p4[0].date_personale) === 2 && Number(p4[0].date_personale_fara_modifica_angajati_scriu_acum_prin_rpc) === 1
    && Number(p5[0].lock_scriere_employees) === 0 && await stare(b) === s0,
    'preview pe baza de dinainte: versiune liberă, obiecte absente, garda = 20261117a (toate t), 0 dubluri, PIN-urile numărate (3 active / 2 inactive / 1 alt format / 1 fișă inactivă cu PIN activ / 5 în listă), conturile, nimic scris')
  await b.exec("UPDATE public.employees SET qr_pin = '111111', qr_pin_active = true WHERE id = 5")
  const dub = (await b.exec(PREV.split('\n').filter(l => !l.startsWith('\\')).join('\n'))).filter(r => r.fields?.length)[2].rows
  ok(dub.length === 1 && Number(dub[0].angajati) === 2 && JSON.stringify(dub[0].id_angajati.map(Number)) === '[2,5]' && !JSON.stringify(dub).includes('111111'),
    'preview cu o dublură: grupul cu id-urile angajaților [2,5], fără valoarea PIN-ului')
  await b.exec("UPDATE public.employees SET qr_pin = '333333', qr_pin_active = false WHERE id = 5")
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270210a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(revizuit.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier — 3 funcții CREATE, garda SCHIMBATĂ, indexul (relație) CREAT; nimic șters; nicio politică / trigger nou
  const fn = revizuit.filter(x => x.startsWith('functie\t'))
  const asteptFn = ['functie\tfunctie public.fn_employees_pii_write_guard()\tschimbat', 'functie\tfunctie public.fn_pin_qr_drept(boolean)\tcreat',
    'functie\tfunctie public.fn_pin_qr_lista()\tcreat', 'functie\tfunctie public.fn_pin_qr_scrie(bigint,text,text,text,boolean)\tcreat']
  ok(JSON.stringify(fn) === JSON.stringify(asteptFn) && revizuit.some(x => /^relatie\trelatie public\.employees_qr_pin_activ_uq\tcreat$/.test(x)) && revizuit.length === 5
    && !revizuit.some(x => /\tsters$/.test(x)) && !revizuit.some(x => /^(politica|trigger|acl_implicit|rol|membru)\t/.test(x))
    && revizuit.every(x => /employees_qr_pin_activ_uq|fn_pin_qr_|fn_employees_pii_write_guard|public\.employees$/.test(x)),
    `lista revizuită: 3 funcții create, garda schimbată, indexul creat; nimic șters; nicio politică / trigger / rol (${revizuit.length} rânduri: ${revizuit.map(x => x.split('\t').slice(0, 2).join(' ')).join('; ').slice(0, 300)})`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/employees_qr_pin_activ_uq/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără indexul unic = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_STANDARD} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
    `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_STANDARD}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const z1 = await poarta0e(b)
  ok(z1.length === 0, 'poarta 0e după livrare: 0 rânduri (RPC-urile expuse nu scriu GUC-uri de identitate, fără SQL dinamic) ' + JSON.stringify(z1).slice(0, 200))
  const det = (await b.query(`SELECT p.oid::regprocedure::text AS f, md5(replace(p.prosrc, chr(13), '')) AS h FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\\_pin\\_qr\\_%' OR p.proname = 'fn_employees_pii_write_guard') ORDER BY 1`)).rows
  ok(JSON.stringify(det.map(r => r.h)) === JSON.stringify([md5(CORP_MIG), md5(CORPURI.drept), md5(CORPURI.lista), md5(CORPURI.scrie)]),
    'catalogul: corpurile aplicate = corpurile din textul migrării (garda, drept, listă, scriere)')
  await b.close()
}

console.log('2. comportamentul: matricea, coloanele, validarea, CAS, reluarea, dublurile, fișa inactivă, căile directe, marcajul')
{
  const b = await bazaCuMigrare()
  // 2a. lista: cine o vede, ce coloane, ce rânduri
  for (const [cont, [cit]] of Object.entries(ASTEPTAT)) {
    const r = await ca(b, cont, LISTA, [], { proba: true })
    if (cit) ok(r.rows && JSON.stringify(r.fields) === JSON.stringify(COLOANE_LISTA) && JSON.stringify(r.rows.map(x => Number(x.id))) === JSON.stringify(LISTA_IDS),
      `${cont}: vede lista — DOAR coloanele [${r.fields?.join(',')}], angajații ${JSON.stringify(r.rows?.map(x => Number(x.id)))}`)
    else ok(r.code === '42501', `${cont}: lista refuzată 42501 (${r.code})`)
  }
  const anon = await ca(b, null, LISTA, [], { proba: true, rol: 'anon' })
  ok(anon.code === '42501', `anon: lista refuzată 42501 (${anon.code})`)
  const sr = await ca(b, null, LISTA, [], { proba: true, rol: 'service_role' })
  ok(sr.code === '42501', `service_role fără cont: lista refuzată 42501 (${sr.code})`)
  const l = (await ca(b, 'PINV', LISTA, [], { proba: true })).rows
  const r4 = l.find(x => Number(x.id) === 4), r1 = l.find(x => Number(x.id) === 1)
  ok(r4?.activ === false && r4?.qr_pin === '222222' && r4?.qr_pin_active === true && r1?.qr_pin === '9876' && r1?.activ === true,
    'lista: fostul angajat cu PIN activ apare (activ = false, de dezactivat); PIN-ul vechi de 4 cifre apare neschimbat')
  // contul doar cu dreptul PIN NU citește alte date personale (nici direct, nici prin RPC-ul de date personale)
  const dCnp = await ca(b, 'PINE', 'SELECT cnp FROM public.employees LIMIT 1', [], { proba: true })
  const dTel = await ca(b, 'PINE', 'SELECT telefon, iban FROM public.employees LIMIT 1', [], { proba: true })
  const dPin = await ca(b, 'PINE', 'SELECT qr_pin FROM public.employees LIMIT 1', [], { proba: true })
  const dRpc = await ca(b, 'PINE', 'SELECT * FROM public.fn_employees_personal(NULL)', [], { proba: true })
  ok(dCnp.code === '42501' && dTel.code === '42501' && dPin.code === '42501' && dRpc.code === '42501',
    `PINE: CNP / telefon / IBAN / PIN direct = 42501 (${dCnp.code}/${dTel.code}/${dPin.code}); fn_employees_personal = 42501 (${dRpc.code})`)
  const dDrept = await ca(b, 'PINE', 'SELECT public.fn_pin_qr_drept(true)', [], { proba: true })
  ok(dDrept.code === '42501', `fn_pin_qr_drept nu e expusă clienților (42501: ${dDrept.code})`)

  // 2b. scrierea: matricea (setare pe angajatul 3, fără PIN; ROLLBACK)
  for (const [cont, [, scr]] of Object.entries(ASTEPTAT)) {
    const r = await ca(b, cont, SCRIE, [3, 'seteaza', '555555', null, false], { proba: true })
    if (scr) ok(r.rows?.[0]?.r?.schimbat === true && Number(r.rows[0].r.id) === 3, `${cont}: setează PIN-ul (schimbat: ${r.rows?.[0]?.r?.schimbat ?? r.code + ' ' + r.message})`)
    else ok(r.code === '42501', `${cont}: setarea refuzată 42501 (${r.code})`)
  }
  ok((await ca(b, null, SCRIE, [3, 'seteaza', '555555', null, false], { proba: true, rol: 'anon' })).code === '42501', 'anon: setarea refuzată 42501')
  // 2c. validarea (contul cu drept): 6 cifre exact, acțiuni pe listă, PIN doar la setare, angajat inexistent
  const p0 = await pinuri(b)
  for (const [pin, acti, cod, desc] of [['12345', 'seteaza', '22023', '5 cifre'], ['1234567', 'seteaza', '22023', '7 cifre'], ['12a456', 'seteaza', '22023', 'literă'],
    [' 12345', 'seteaza', '22023', 'spațiu'], ['123456\n', 'seteaza', '22023', 'linie nouă la final'], ['１２３４５６', 'seteaza', '22023', 'cifre Unicode lățime întreagă'],
    [null, 'seteaza', '22023', 'PIN lipsă'], ['123456', 'activeaza', '22023', 'PIN la activare'], [null, 'sterge', '22023', 'acțiune necunoscută']]) {
    const r = await ca(b, 'PINE', SCRIE, [3, acti, pin, null, false])
    ok(r.code === cod, `validare (${desc}): ${cod} (${r.code})`)
  }
  ok((await ca(b, 'PINE', SCRIE, [999, 'seteaza', '123456', null, false])).code === 'P0002', 'angajat inexistent = P0002')
  ok(JSON.stringify(await pinuri(b)) === JSON.stringify(p0), 'după refuzurile de validare: niciun PIN schimbat')
  // 2d. setarea reală + reluarea (răspuns pierdut) + CAS
  const s1 = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '555555', null, false])
  const rest3 = await randAngajat(b, 3)
  const s1b = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '555555', null, false])
  ok(s1.rows?.[0]?.r?.schimbat === true && s1b.rows?.[0]?.r?.schimbat === false && (await pinuri(b))[3] === '555555|true|true',
    'setarea: schimbat = true; aceeași cerere din nou (reluare) = schimbat false, nimic scris; PIN activ cu dată')
  const c1 = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '666666', null, false])
  ok(c1.code === 'PT409' && (await pinuri(b))[3] === '555555|true|true', `CAS: valoarea citită veche (fără PIN) = PT409, nimic schimbat (${c1.code})`)
  const c2 = await ca(b, 'PINE', SCRIE, [3, 'dezactiveaza', null, '555555', false])
  ok(c2.code === 'PT409', `CAS: starea „activ” citită greșit = PT409 (${c2.code})`)
  const c3 = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '666666', '555555', true])
  ok(c3.rows?.[0]?.r?.schimbat === true && (await pinuri(b))[3] === '666666|true|true', 'CAS: valoarea citită corectă = PIN schimbat')
  ok(JSON.stringify(await randAngajat(b, 3)) === JSON.stringify(rest3), 'RPC-ul nu schimbă nimic în afara celor 3 coloane PIN (restul rândului identic)')
  // 2e. dezactivare / activare
  const d1 = await ca(b, 'PINV', SCRIE, [3, 'dezactiveaza', null, '666666', true])
  const d2 = await ca(b, 'PINA', SCRIE, [3, 'dezactiveaza', null, '666666', true])
  const d3 = await ca(b, 'PINA', SCRIE, [3, 'activeaza', null, '666666', false])
  ok(d1.code === '42501' && d2.rows?.[0]?.r?.schimbat === true && d3.rows?.[0]?.r?.schimbat === true && (await pinuri(b))[3] === '666666|true|true',
    'viewer nu dezactivează (42501); admin dezactivează și reactivează același PIN')
  ok((await ca(b, 'PINE', SCRIE, [1, 'dezactiveaza', null, '9876', true])).rows?.[0]?.r?.schimbat === true
    && (await ca(b, 'PINE', SCRIE, [1, 'activeaza', null, '9876', false])).rows?.[0]?.r?.schimbat === true,
    'PIN-ul vechi de 4 cifre: se dezactivează și se reactivează (formatul vechi rămâne valabil)')
  // 2f. dublurile: PIN-ul activ al altuia = 23505; PIN-ul INACTIV al altuia = permis, apoi reactivarea aceluia = 23505
  const u1 = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '111111', '666666', true])
  ok(u1.code === '23505' && /deja folosit/.test(u1.message) && (await pinuri(b))[3] === '666666|true|true', `PIN activ al altui angajat = 23505 cu mesaj clar, nimic schimbat (${u1.code})`)
  const u2 = await ca(b, 'PINE', SCRIE, [3, 'seteaza', '333333', '666666', true])
  const u3 = await ca(b, 'PINE', SCRIE, [5, 'activeaza', null, '333333', false])
  ok(u2.rows?.[0]?.r?.schimbat === true && u3.code === '23505' && (await pinuri(b))[5] === '333333|false|false',
    `PIN-ul INACTIV al altuia se poate folosi; reactivarea celui vechi devine 23505 (${u3.code})`)
  // 2g. fișa inactivă: doar dezactivare
  const i1 = await ca(b, 'PINE', SCRIE, [4, 'seteaza', '777777', '222222', true])
  const i2 = await ca(b, 'PINE', SCRIE, [4, 'dezactiveaza', null, '222222', true])
  const i3 = await ca(b, 'PINE', SCRIE, [4, 'activeaza', null, '222222', false])
  ok(i1.code === '22023' && i2.rows?.[0]?.r?.schimbat === true && i3.code === '22023', `fișa inactivă: setare 22023, dezactivare OK, reactivare 22023 (${i1.code}/${i3.code})`)
  ok((await ca(b, 'PINE', SCRIE, [6, 'activeaza', null, '444444', false])).code === '22023'
    && (await ca(b, 'PINE', SCRIE, [2, 'activeaza', null, '111111', true])).rows?.[0]?.r?.schimbat === false, 'activare pe fișă inactivă = 22023; activarea unui PIN deja activ = reluare (schimbat false)')
  const fp = await b.query("INSERT INTO public.employees (name, department, active) VALUES ('FARA PIN', 'LOG', true) RETURNING id")
  ok((await ca(b, 'PINE', SCRIE, [fp.rows[0].id, 'activeaza', null, null, false])).code === '22023', 'activare fără PIN = 22023')
  // 2h. căile directe: neschimbate, iar indexul unic le acoperă (L07)
  const dirPine = await ca(b, 'PINE', "UPDATE public.employees SET qr_pin = '888888' WHERE id = 2 RETURNING id")
  ok((dirPine.rows?.length === 0 || dirPine.code === '42501') && (await pinuri(b))[2] === '111111|true|false', `PINE: UPDATE direct pe employees = nimic (RLS: ${dirPine.code || dirPine.rows?.length + ' rânduri'})`)
  const dirMag = await ca(b, 'PINMAG', "UPDATE public.employees SET qr_pin = '888888' WHERE id = 2 RETURNING id")
  ok(dirMag.code === '42501' && (await pinuri(b))[2] === '111111|true|false', `PINMAG (are UPDATE prin politica Magazie): UPDATE direct pe PIN = 42501 (garda neschimbată) (${dirMag.code})`)
  const dirOwn = await ca(b, 'OWNER', "UPDATE public.employees SET qr_pin = '999999', qr_pin_active = true WHERE id = 3 RETURNING id")
  const dirDub = await ca(b, 'OWNER', "UPDATE public.employees SET qr_pin = '111111' WHERE id = 3 RETURNING id")
  ok(dirOwn.rows?.length === 1 && dirDub.code === '23505', `owner: UPDATE direct merge ca azi; dublura activă pe calea directă = 23505 (indexul, ${dirDub.code})`)
  const dirSr = await ca(b, null, "UPDATE public.employees SET qr_pin = '111111', qr_pin_active = true WHERE id = 5", [], { rol: 'service_role' })
  ok(dirSr.code === '23505', `service_role: dublura activă = 23505 (${dirSr.code})`)
  // 2i. marcajul de proveniență: fals (pus de mână) = nimic pentru cine nu are dreptul PIN / în afara coloanelor PIN; scurs după RPC = nimic
  const FALS = " SET LOCAL gazpet.pin_qr_scriere = 'fn_pin_qr_scrie';"
  const f1 = await ca(b, 'MAGE', "UPDATE public.employees SET qr_pin = '121212' WHERE id = 2 RETURNING id", [], { inainte: FALS })
  ok(f1.code === '42501', `marcaj fals, cont fără dreptul PIN (Magazie editor) = 42501 (${f1.code})`)
  const f2 = await ca(b, 'PINMAG', "UPDATE public.employees SET qr_pin = '121212', name = 'ALT NUME' WHERE id = 2 RETURNING id", [], { inainte: FALS })
  ok(f2.code === '42501', `marcaj fals, cont cu dreptul PIN, dar și altă coloană = 42501 (${f2.code})`)
  const f3 = await ca(b, 'PINMAG', "UPDATE public.employees SET telefon = '0711111111' WHERE id = 2 RETURNING id", [], { inainte: FALS })
  ok(f3.code === '42501', `marcaj fals, cont cu dreptul PIN, doar telefon = 42501 (${f3.code})`)
  const f4 = await ca(b, 'PINMAG', "WITH x AS (SELECT public.fn_pin_qr_scrie(3, 'dezactiveaza', NULL, '999999', true) AS r) UPDATE public.employees SET qr_pin = '131313' FROM x WHERE id = 2 RETURNING current_setting('gazpet.pin_qr_scriere', true) AS m")
  ok(f4.code === '42501' && (await pinuri(b))[2] === '111111|true|false', `marcajul NU rămâne după RPC: UPDATE direct în aceeași cerere = 42501 (${f4.code})`)
  const m = await ca(b, 'PINE', "SELECT current_setting('gazpet.pin_qr_scriere', true) AS m", [], { inainte: " SELECT public.fn_pin_qr_scrie(3, 'dezactiveaza', NULL, '999999', true);" })
  ok(m.rows && (m.rows[0].m ?? '') === '' && (await pinuri(b))[3] === '999999|false|true', `după RPC (comis), în aceeași tranzacție, marcajul e gol ('${m.rows?.[0]?.m}')`)
  // r4: calea de EROARE — RPC-ul pică pe indexul unic (23505), apelantul prinde eroarea și încearcă un UPDATE direct în aceeași tranzacție: marcajul
  // NU rămâne (anularea subtranzacțiilor îl readuce: blocul UPDATE-ului și blocul apelantului), deci garda refuză
  const ERR_PRINS = `DO $d$ DECLARE v text; BEGIN
    BEGIN PERFORM public.fn_pin_qr_scrie(3, 'seteaza', '111111', '999999', false); EXCEPTION WHEN unique_violation THEN v := 'prins'; END;
    IF v IS DISTINCT FROM 'prins' THEN RAISE EXCEPTION 'PRECONDITIE: RPC-ul trebuia sa pice pe indexul unic'; END IF;
    IF coalesce(current_setting('gazpet.pin_qr_scriere', true), '') <> '' THEN RAISE EXCEPTION 'MARCAJ_RAMAS %', current_setting('gazpet.pin_qr_scriere', true); END IF;
    UPDATE public.employees SET qr_pin = '141414' WHERE id = 2;
  END $d$`
  const e1 = await ca(b, 'PINMAG', ERR_PRINS, [], { proba: true })
  ok(e1.code === '42501' && /Acces refuzat/.test(e1.message) && (await pinuri(b))[2] === '111111|true|false', `RPC picat (23505) + eroarea prinsă + UPDATE direct în aceeași tranzacție = 42501 (marcajul nu rămâne) (${e1.code} ${String(e1.message).slice(0, 80)})`)
  // 2i'. expresia din scriptul de concurență (scrie_sql) întoarce BOOLEAN (psql tipărește t / f, cum așteaptă scriptul), nu textul „true” / „false”
  {
    const tpl = citeste(F_CONC).match(/^scrie_sql\(\) \{ printf "([^"]+)"/m)?.[1]
    const umple = (t, a) => { let k = 0; return t.replace(/%s/g, () => String(a[k++])) }
    const r = tpl ? await ca(b, 'PINA', `SELECT pg_typeof(x.rez)::text AS tip, x.rez FROM (${umple(tpl, [fp.rows[0].id, 'seteaza', "'979797'", 'NULL', 'false'])}) x`, [], { proba: true }) : {}
    ok(r.rows?.[0]?.tip === 'boolean' && r.rows[0].rez === true, `concurența: scrie_sql întoarce boolean (${r.rows?.[0]?.tip ?? r.code + ' ' + r.message})`)
  }
  // 2j. dreptul retras = refuz imediat
  await b.exec(`DELETE FROM public.user_module_access WHERE profile_id = '${U.PINE}' AND module = 'pin_qr_soferi'`)
  ok((await ca(b, 'PINE', LISTA, [], { proba: true })).code === '42501' && (await ca(b, 'PINE', SCRIE, [3, 'activeaza', null, '999999', false], { proba: true })).code === '42501',
    'dreptul retras: lista și scrierea = 42501')
  await b.close()
}

console.log('3. paritatea UI ↔ BD (L19): dreptPinQr = fn_pin_qr_drept pe aceeași matrice; PIN_NOU = regex-ul din BD')
{
  const b = await bazaCuMigrare()
  const rau = []
  for (const cont of Object.keys(ASTEPTAT)) {
    const p = (await b.query(`SELECT p.is_owner, p.can_access_personal_data, coalesce((SELECT jsonb_object_agg(u.module, u.access_level) FROM public.user_module_access u WHERE u.profile_id = p.id), '{}') AS niv
      FROM public.profiles p WHERE p.id = $1`, [U[cont]])).rows[0]
    const ui = dreptPinQr({ is_owner: p.is_owner, can_access_personal_data: p.can_access_personal_data, module_access_levels: p.niv })
    await b.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
    const bd = (await b.query('SELECT public.fn_pin_qr_drept(false) AS c, public.fn_pin_qr_drept(true) AS s')).rows[0]
    await b.exec('ROLLBACK')
    if (ui.citire !== bd.c || ui.scriere !== bd.s || bd.c !== ASTEPTAT[cont][0] || bd.s !== ASTEPTAT[cont][1]) rau.push(`${cont}: ui ${ui.citire}/${ui.scriere} bd ${bd.c}/${bd.s} așteptat ${ASTEPTAT[cont]}`)
  }
  ok(!rau.length, `13 conturi: UI = BD = așteptatul scris de mână ${rau.join('; ')}`)
  ok(dreptPinQr(null).citire === false && dreptPinQr({ module_access_levels: { 'logistica.pin_qr_soferi': 'admin', logistica: 'admin' } }).citire === false,
    'UI: fără profil = nimic; cheia cu prefix / Logistica admin NU dau dreptul (cheia exactă)')
  const cazuri = ['123456', '000000', '12345', '1234567', '12a456', ' 123456', '123456 ', '123456\n', '１２３４５６', '١٢٣٤٥٦', '', '+12345', '12345.']
  const rauR = []
  for (const c of cazuri) {
    const bd = (await b.query("SELECT $1::text ~ '^[0-9]{6}$' AS v", [c])).rows[0].v
    if (bd !== PIN_NOU.test(c)) rauR.push(JSON.stringify(c))
  }
  ok(!rauR.length, `PIN_NOU (UI) = '^[0-9]{6}$' (BD) pe ${cazuri.length} cazuri ${rauR.join(', ')}`)
  await b.close()
}

console.log('4. refuzurile migrării / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte) → reaplicare')
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const r1 = await livreaza(b, MIG, { ag: false })
  ok(!r1.ok && /AMPRENTA_GLOBALA_LIPSA/.test(r1.eroare) && await stare(b) === s0, 'fără pasul L15 v2 al runnerului = AMPRENTA_GLOBALA_LIPSA, nimic schimbat')
  const r2 = await livreaza(b, MIG, { marcaj: false })
  ok(!r2.ok && /garda start invalida/.test(r2.eroare) && await stare(b) === s0, 'fără marcajul runnerului = refuz, nimic schimbat')
  const r3 = await livreaza(b, MIG, { plafon: 2000, marcajPlafon: 2000 })
  ok(!r3.ok && /PLAFON_TRANZACTIE/.test(r3.eroare) && await stare(b) === s0, 'alt plafon (2000) = PLAFON_TRANZACTIE, nimic schimbat')
  // dubluri existente între PIN-urile active
  await b.exec("UPDATE public.employees SET qr_pin = '111111', qr_pin_active = true WHERE id = 5")
  const sD = await stare(b)
  const r4 = await livreaza(b, MIG)
  ok(!r4.ok && /DUBLURI_PIN: 1 PIN-uri active/.test(r4.eroare) && !/111111/.test(r4.eroare) && await stare(b) === sD, 'PIN-uri active dublate = DUBLURI_PIN cu numărul (fără valori), nimic schimbat')
  await b.exec("UPDATE public.employees SET qr_pin = '333333', qr_pin_active = false WHERE id = 5")
  // garda schimbată între timp (alt corp)
  await b.exec(`CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $g$${CORP_PII.replace('RETURN NEW;\nEND ', 'RETURN NEW; -- deriva\nEND ')}$g$;`)
  const r5 = await livreaza(b, MIG)
  ok(!r5.ok && /garda fn_employees_pii_write_guard nu e cea din 20261117a: corp_md5/.test(r5.eroare), 'garda cu alt corp decât 20261117a = refuz (corp_md5), nimic schimbat')
  await b.exec(`CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $epi_write_guard$${CORP_PII}$epi_write_guard$;`)
  await b.exec('GRANT EXECUTE ON FUNCTION public.fn_employees_pii_write_guard() TO authenticated')
  const r6 = await livreaza(b, MIG)
  ok(!r6.ok && /acl: are/.test(r6.eroare), 'garda cu EXECUTE pentru authenticated = refuz (acl)')
  await b.exec('REVOKE EXECUTE ON FUNCTION public.fn_employees_pii_write_guard() FROM authenticated')
  await b.exec('ALTER TABLE public.employees DISABLE TRIGGER trg_employees_zz_pii_write_personal')
  const r7 = await livreaza(b, MIG)
  ok(!r7.ok && /triggerele garzii/.test(r7.eroare), 'trigger-ul gărzii dezactivat = refuz')
  await b.exec('ALTER TABLE public.employees ENABLE TRIGGER trg_employees_zz_pii_write_personal')
  // trigger-ul gărzii recreat cu mai puține coloane (UPDATE OF cnp) / cu WHEN: același nume, aceeași funcție, același tgtype — tot refuz
  const TG_PERS = "CREATE TRIGGER trg_employees_zz_pii_write_personal BEFORE UPDATE OF cnp,iban,adresa,data_nasterii,telefon,email,observatii_hr,qr_pin,qr_pin_active,qr_pin_creat_la ON public.employees FOR EACH ROW EXECUTE FUNCTION public.fn_employees_pii_write_guard('addressed')"
  for (const [desc, alt] of [
    ['doar UPDATE OF cnp', "CREATE TRIGGER trg_employees_zz_pii_write_personal BEFORE UPDATE OF cnp ON public.employees FOR EACH ROW EXECUTE FUNCTION public.fn_employees_pii_write_guard('addressed')"],
    ['cu WHEN (false)', "CREATE TRIGGER trg_employees_zz_pii_write_personal BEFORE UPDATE OF cnp,iban,adresa,data_nasterii,telefon,email,observatii_hr,qr_pin,qr_pin_active,qr_pin_creat_la ON public.employees FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_employees_pii_write_guard('addressed')"],
    ['alt argument', "CREATE TRIGGER trg_employees_zz_pii_write_personal BEFORE UPDATE OF cnp,iban,adresa,data_nasterii,telefon,email,observatii_hr,qr_pin,qr_pin_active,qr_pin_creat_la ON public.employees FOR EACH ROW EXECUTE FUNCTION public.fn_employees_pii_write_guard('altceva')"],
  ]) {
    await b.exec('DROP TRIGGER trg_employees_zz_pii_write_personal ON public.employees; ' + alt)
    const r = await livreaza(b, MIG)
    ok(!r.ok && /nu sunt exact cele din 20261117a/.test(r.eroare), `trigger-ul gărzii ${desc} (același nume / funcție / moment) = refuz`)
    await b.exec('DROP TRIGGER trg_employees_zz_pii_write_personal ON public.employees; ' + TG_PERS)
  }
  // marcajul de proveniență folosit deja de altcineva = refuz
  for (const [desc, pune, scoate] of [
    ['o funcție cu marcajul în configurație', "CREATE FUNCTION public.alta_cu_marcaj() RETURNS int LANGUAGE sql SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie' AS $f$ SELECT 1 $f$", 'DROP FUNCTION public.alta_cu_marcaj()'],
    ['o funcție (altă schemă) care numește marcajul', "CREATE SCHEMA altsch; CREATE FUNCTION altsch.f() RETURNS text LANGUAGE sql AS $f$ SELECT current_setting('gazpet.pin_qr_scriere', true) $f$", 'DROP SCHEMA altsch CASCADE'],
    ['o funcție cu corp SQL standard (RETURN …, prosqlbody)', "CREATE FUNCTION public.citeste_marcaj() RETURNS text LANGUAGE sql RETURN current_setting('gazpet.pin_qr_scriere', true)", 'DROP FUNCTION public.citeste_marcaj()'],
    ['o funcție BEGIN ATOMIC', "CREATE FUNCTION public.citeste_marcaj2() RETURNS text LANGUAGE sql BEGIN ATOMIC SELECT current_setting('gazpet.pin_qr_scriere', true); END", 'DROP FUNCTION public.citeste_marcaj2()'],
    ['o setare persistentă pe rolul authenticated', "ALTER ROLE authenticated SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie'", 'ALTER ROLE authenticated RESET gazpet.pin_qr_scriere'],
  ]) {
    await caSuper(b, pune)   // obiectul „străin” îl pune superuser-ul (clauza / setarea pe gazpet.* cere superuser); migrarea rulează ca postgres
    const r = await livreaza(b, MIG)
    ok(!r.ok && /marcajul gazpet\.pin_qr_scriere e deja folosit/.test(r.eroare), `marcajul folosit deja (${desc}) = refuz`)
    await caSuper(b, scoate)
  }
  ok(await stare(b) === s0, 'starea readusă (pentru restul probei) = starea de dinainte')
  // aplicare → reaplicare refuzată → revenire → reaplicare
  const a1 = await livreaza(b, MIG)
  const sDupa = await stare(b)
  const a2 = await livreaza(b, MIG)
  ok(a1.ok && !a2.ok && /reaplicare/.test(a2.eroare) && await stare(b) === sDupa, 'aplicarea OK; reaplicarea = refuz, nimic schimbat' + (a1.ok ? '' : ': ' + a1.eroare))
  // revenirea: refuzuri
  await b.exec(ACORDA)
  const v1 = await revino(b)
  ok(!v1.ok && /dreptul pin_qr_soferi e acordat/.test(v1.eroare), 'revenirea cu dreptul acordat = refuz, nimic schimbat')
  await b.exec("DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'")
  const sA = await stare(b)
  ok(sA === sDupa, 'drepturile scoase: starea = cea de după migrare')
  const v2 = await revino(b, REV, { marcaj: false })
  ok(!v2.ok && /garda invalida/.test(v2.eroare) && await stare(b) === sA, 'revenirea fără marcaj = refuz')
  const v3 = await revino(b, REV, { plafon: 5000, marcajPlafon: 5000 })
  ok(!v3.ok && /PLAFON_TRANZACTIE/.test(v3.eroare) && await stare(b) === sA, 'revenirea cu alt plafon = refuz')
  for (const [desc, strica, repara, motiv] of [
    ['EXECUTE pe fn_pin_qr_drept pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_pin_qr_drept(boolean) TO authenticated', 'REVOKE EXECUTE ON FUNCTION public.fn_pin_qr_drept(boolean) FROM authenticated', /fn_pin_qr_drept.*acl/],
    ['EXECUTE pe lista pentru anon', 'GRANT EXECUTE ON FUNCTION public.fn_pin_qr_lista() TO anon', 'REVOKE EXECUTE ON FUNCTION public.fn_pin_qr_lista() FROM anon', /fn_pin_qr_lista.*acl/],
    ['corpul RPC-ului de scriere schimbat', `CREATE OR REPLACE FUNCTION public.fn_pin_qr_scrie(p_employee_id bigint, p_actiune text, p_pin text, p_pin_citit text, p_activ_citit boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${CORPURI.scrie} $f$`,
      `CREATE OR REPLACE FUNCTION public.fn_pin_qr_scrie(p_employee_id bigint, p_actiune text, p_pin text, p_pin_citit text, p_activ_citit boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${CORPURI.scrie}$f$`, /fn_pin_qr_scrie.*corp_md5/],
    ['indexul înlocuit cu altul (NULLS NOT DISTINCT)', 'DROP INDEX public.employees_qr_pin_activ_uq; CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees (qr_pin) NULLS NOT DISTINCT WHERE qr_pin_active',
      'DROP INDEX public.employees_qr_pin_activ_uq; CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active', /indexul employees_qr_pin_activ_uq/],
    ['rândul cheii schimbat (afișat pe pagina de start)', "UPDATE public.app_modules SET show_on_homepage = true WHERE key = 'pin_qr_soferi'", "UPDATE public.app_modules SET show_on_homepage = false WHERE key = 'pin_qr_soferi'", /rândul cheii/],
    ['o funcție fn_pin_qr_ în plus', 'CREATE FUNCTION public.fn_pin_qr_alta() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$', 'DROP FUNCTION public.fn_pin_qr_alta()', /alte functii fn_pin_qr_/],
    ['trigger-ul gărzii dezactivat', 'ALTER TABLE public.employees DISABLE TRIGGER trg_employees_zz_pii_write_personal', 'ALTER TABLE public.employees ENABLE TRIGGER trg_employees_zz_pii_write_personal', /nu sunt exact cele din 20261117a/],
    ['trigger-ul gărzii cu WHEN (false)', "DROP TRIGGER trg_employees_zz_pii_write ON public.employees; CREATE TRIGGER trg_employees_zz_pii_write BEFORE INSERT OR UPDATE ON public.employees FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.fn_employees_pii_write_guard()",
      'DROP TRIGGER trg_employees_zz_pii_write ON public.employees; CREATE TRIGGER trg_employees_zz_pii_write BEFORE INSERT OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.fn_employees_pii_write_guard()', /nu sunt exact cele din 20261117a/],
    ['descrierea cheii schimbată (sufixul păstrat)', "UPDATE public.app_modules SET description = 'Altceva. 20270210a.' WHERE key = 'pin_qr_soferi'",
      `UPDATE public.app_modules SET description = '${MIG.match(/AND description = '([^']+)'/)[1]}' WHERE key = 'pin_qr_soferi'`, /rândul cheii/],
  ]) {
    await b.exec(strica)
    const sS = await stare(b)
    const v = await revino(b)
    ok(!v.ok && motiv.test(v.eroare) && await stare(b) === sS, `revenirea pe o stare derivată (${desc}) = refuz, nimic schimbat` + (v.ok ? '' : ' — ' + v.eroare.slice(0, 120)))
    await b.exec(repara)
  }
  ok(await stare(b) === sA, 'starea readusă după probele de derivă')
  // PIN-urile scrise între timp rămân
  await b.exec(ACORDA)
  await ca(b, 'PINE', SCRIE, [3, 'seteaza', '424242', null, false])
  await b.exec("DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'")
  const pinDupa = await pinuri(b)
  const v4 = await revino(b)
  const sR = JSON.parse(await stare(b)), s0j = JSON.parse(s0)
  ok(v4.ok && JSON.stringify({ ...sR, ang: null }) === JSON.stringify({ ...s0j, ang: null }) && JSON.stringify(await pinuri(b)) === JSON.stringify(pinDupa),
    'revenirea: catalogul = starea de dinainte EXACT (funcții, triggere, politici, indexuri, ACL, module, acces); PIN-urile scrise rămân' + (v4.ok ? '' : ': ' + v4.eroare))
  const gR = (await b.query(`SELECT md5(replace(prosrc, chr(13), '')) AS h FROM pg_proc WHERE oid = 'public.fn_employees_pii_write_guard()'::regprocedure`)).rows[0].h
  ok(gR === md5(CORP_PII), 'după revenire: garda = corpul 20261117a')
  const dupaRev = await ca(b, 'OWNER', 'SELECT * FROM public.fn_pin_qr_lista()', [], { proba: true })
  ok(dupaRev.code === '42883', `după revenire: RPC-ul nu mai există (42883 → PGRST202 în ecran: calea de azi) (${dupaRev.code})`)
  const a3 = await livreaza(b, MIG)
  ok(a3.ok && JSON.stringify({ ...JSON.parse(await stare(b)), ang: null }) === JSON.stringify({ ...JSON.parse(sDupa), ang: null }), 'reaplicarea după revenire: aceeași stare ca prima aplicare' + (a3.ok ? '' : ': ' + a3.eroare))
  await b.close()
}

console.log('5. mutanții — fiecare TREBUIE să pice o probă')
// aplică un mutant pe migrare (corpul gărzii mutat → amprenta „garda nouă” din postcondiție se pune pe corpul mutat) și rulează proba dată
// r4: la fel amprenta corpului RPC-ului de scriere (postcondiția marcajului), ca mutantul să fie prins de COMPORTAMENT, nu de amprentă
const ANTET_SCRIE = 'CREATE FUNCTION public.fn_pin_qr_scrie('
const cuAmprentaGarda = t => t.split(md5(CORP_MIG)).join(md5(corpTxt(t, ANTET_GARDA))).split(md5(CORPURI.scrie)).join(md5(corpTxt(t, ANTET_SCRIE)))
// proba(b, rev) întoarce true = comportamentul mutantului diferă de cel corect (mutant PRINS). Migrarea mutată refuzată = prins, cu excepția
// cazului în care refuzul corect e chiar cel așteptat (refuzCorect: același motiv = NU prins).
async function mutant(desc, lista, proba, { tinta = 'mig', inainte = '', refuzCorect = null } = {}) {
  let b
  try {
    const text = tinta === 'mig' ? cuAmprentaGarda(aplica(MIG, lista)) : MIG
    b = await bazaNoua()
    if (inainte) await caSuper(b, inainte)   // starea „străină” de pornire (poate cere superuser: ALTER ROLE … SET gazpet.*); migrarea rulează ca postgres
    const a = await livreaza(b, text)
    if (!a.ok) { ok(!(refuzCorect && refuzCorect.test(a.eroare)), `mutant „${desc}”: prins (migrarea refuză altfel: ${a.eroare.slice(0, 100)})`); return }
    await b.exec(ACORDA)
    const rev = tinta === 'rev' ? aplica(REV, lista) : null
    ok(await proba(b, rev), `mutant „${desc}”: prins de probă`)
  } catch (e) { ok(false, `mutant „${desc}”: eroare de probă ${e.message}`) } finally { if (b) await b.close() }
}
const FALS = " SET LOCAL gazpet.pin_qr_scriere = 'fn_pin_qr_scrie';"
await mutant('excepția gărzii fără dreptul PIN', [["     AND public.fn_pin_qr_drept(true) THEN\n    RETURN NEW;", '     THEN\n    RETURN NEW;']],
  async b => (await ca(b, 'MAGE', "UPDATE public.employees SET qr_pin = '121212' WHERE id = 2 RETURNING id", [], { inainte: FALS })).code !== '42501')
await mutant('excepția gărzii fără verificarea coloanelor', [["     AND (to_jsonb(NEW) - ARRAY['qr_pin','qr_pin_active','qr_pin_creat_la']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['qr_pin','qr_pin_active','qr_pin_creat_la'])\n", '']],
  async b => (await ca(b, 'PINMAG', "UPDATE public.employees SET telefon = '0711111111' WHERE id = 2 RETURNING id", [], { inainte: " SET LOCAL gazpet.pin_qr_scriere = 'fn_pin_qr_scrie';" })).code !== '42501')
await mutant('excepția gărzii doar fără date personale (HR fără „Modifică angajați” refuzat)', [["  IF TG_OP = 'UPDATE' AND current_setting", "  IF NOT personal AND TG_OP = 'UPDATE' AND current_setting"]],
  async b => (await ca(b, 'HRP', SCRIE, [3, 'seteaza', '555555', null, false], { proba: true })).rows?.[0]?.r?.schimbat !== true)
await mutant('excepția gărzii pe orice cale (fără marcaj)', [["current_setting('gazpet.pin_qr_scriere', true) IS NOT DISTINCT FROM 'fn_pin_qr_scrie'\n     AND ", '']],
  async b => (await ca(b, 'PINMAG', "UPDATE public.employees SET qr_pin = '121212' WHERE id = 2 RETURNING id")).code !== '42501')
// r4: marcajul = SET LOCAL static în blocul UPDATE-ului. Lista postcondiției cere ambele funcții; mutanții care scot / mută marcajul o ajustează
const LISTA_MARCAJ = "ARRAY['fn_employees_pii_write_guard()', 'fn_pin_qr_scrie(bigint,text,text,text,boolean)']"
const SET_MARCAJ = "    SET LOCAL gazpet.pin_qr_scriere = 'fn_pin_qr_scrie';\n", GOL_MARCAJ = "    SET LOCAL gazpet.pin_qr_scriere = '';\n"
await mutant('RPC-ul fără marcajul de proveniență', [[SET_MARCAJ, ''], [GOL_MARCAJ, ''], [LISTA_MARCAJ, "ARRAY['fn_employees_pii_write_guard()']"]],
  async b => (await ca(b, 'PINE', SCRIE, [3, 'seteaza', '555555', null, false], { proba: true })).rows?.[0]?.r?.schimbat !== true)
await mutant('RPC-ul nu golește marcajul după UPDATE', [[GOL_MARCAJ, '']],
  async b => (await ca(b, 'PINMAG', "WITH x AS (SELECT public.fn_pin_qr_scrie(3, 'seteaza', '151515', NULL, false) AS r) UPDATE public.employees SET qr_pin = '131313' FROM x WHERE id = 2 RETURNING id")).code !== '42501')
// Notă: „marcajul pus în afara blocului cu EXCEPTION” e un mutant ECHIVALENT pe calea de eroare — o eroare prinsă de apelant anulează subtranzacția
// apelantului, deci și SET LOCAL-ul din RPC (proba ERR_PRINS din secțiunea 2 o arată pe codul corect); forma (în bloc) o fixează verificarea din secțiunea 0.
await mutant('RPC-ul fără CAS', [["  IF v_e.qr_pin IS DISTINCT FROM p_pin_citit OR v_e.qr_pin_active IS DISTINCT FROM p_activ_citit THEN\n", '  IF false THEN\n']],
  async b => (await ca(b, 'PINE', SCRIE, [3, 'seteaza', '666666', '000000', true], { proba: true })).code !== 'PT409')
await mutant('RPC-ul cu 4–6 cifre', [["p_pin !~ '^[0-9]{6}$'", "p_pin !~ '^[0-9]{4,6}$'"]],
  async b => (await ca(b, 'PINE', SCRIE, [3, 'seteaza', '12345', null, false], { proba: true })).code !== '22023')
await mutant('RPC-ul fără fișa activă', [['  IF v_activ AND v_e.active IS NOT TRUE THEN\n', '  IF false THEN\n']],
  async b => (await ca(b, 'PINE', SCRIE, [4, 'seteaza', '777777', '222222', true], { proba: true })).code !== '22023')
await mutant('regula cu viewer la scriere', [["(u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE AND u.access_level = 'viewer'))", "u.access_level IN ('viewer', 'editor', 'admin')"]],
  async b => (await ca(b, 'PINV', SCRIE, [3, 'seteaza', '555555', null, false], { proba: true })).code !== '42501')
await mutant('regula pe prefix (LIKE)', [["u.module = 'pin_qr_soferi'", "u.module LIKE 'pin%'"]],
  async b => { await b.exec("INSERT INTO public.app_modules (key, name, is_active) VALUES ('pin_alt', 'pin_alt', true); INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('" + U.NIMIC + "', 'pin_alt', 'admin')"); return (await ca(b, 'NIMIC', LISTA, [], { proba: true })).code !== '42501' })
await mutant('lista cu telefonul', [['RETURNS TABLE (id bigint, name text, functie text, activ boolean, qr_pin text, qr_pin_active boolean, qr_pin_creat_la timestamptz)', 'RETURNS TABLE (id bigint, name text, functie text, activ boolean, qr_pin text, qr_pin_active boolean, qr_pin_creat_la timestamptz, telefon text)'],
  ['e.qr_pin, e.qr_pin_active, e.qr_pin_creat_la\n    FROM', 'e.qr_pin, e.qr_pin_active, e.qr_pin_creat_la, e.telefon\n    FROM']],
  async b => JSON.stringify((await ca(b, 'PINV', LISTA, [], { proba: true })).fields) !== JSON.stringify(COLOANE_LISTA))
await mutant('lista fără fostul angajat cu PIN activ', [['WHERE e.active IS TRUE OR e.qr_pin_active IS TRUE ORDER BY e.id', 'WHERE e.active IS TRUE ORDER BY e.id']],
  async b => JSON.stringify((await ca(b, 'PINV', LISTA, [], { proba: true })).rows?.map(x => Number(x.id))) !== JSON.stringify(LISTA_IDS))
await mutant('indexul fără predicatul „activ”', [['CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active;', 'CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin);']],
  async () => false)
await mutant('fără REVOKE pe regulă (EXECUTE implicit pentru clienți)', [['REVOKE ALL ON FUNCTION public.fn_pin_qr_drept(boolean) FROM PUBLIC, anon, authenticated, service_role;\n', '']],
  async () => false)
await mutant('fără preflight-ul de dubluri (eroarea indexului, fără numărul dublurilor)', [['  IF v_dubluri > 0 THEN\n', '  IF false THEN\n']],
  async () => false, { inainte: "UPDATE public.employees SET qr_pin = '111111', qr_pin_active = true WHERE id = 5", refuzCorect: /DUBLURI_PIN: 1 PIN-uri active/ })
// revenirea: mutanți pe gărzile ei (proba = revenirea mutată pe starea migrării, cu dreptul acordat / scos)
const corectRevenit = async b => (await b.query(`SELECT md5(replace(prosrc, chr(13), '')) AS h FROM pg_proc WHERE oid = 'public.fn_employees_pii_write_guard()'::regprocedure`)).rows[0].h === md5(CORP_PII)
await mutant('revenirea fără verificarea dreptului acordat', [["  IF EXISTS (SELECT 1 FROM public.user_module_access WHERE module = 'pin_qr_soferi') THEN\n    RAISE EXCEPTION '20270210a revenire: dreptul", "  IF false THEN\n    RAISE EXCEPTION '20270210a revenire: dreptul"]],
  async (b, rev) => (await revino(b, rev)).ok, { tinta: 'rev' })
await mutant('revenirea fără readucerea gărzii', [[intre(REV, '-- >>> GARDA 20261117a (copiată identic din supabase/migrations/20261117a_employees_pii.sql)\n', '-- <<< GARDA 20261117a\n'), '']],
  async (b, rev) => { await b.exec("DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'"); const v = await revino(b, rev); return !(v.ok && await corectRevenit(b)) }, { tinta: 'rev' })
await mutant('revenirea cu triggerele numărate (forma din runda 1)', [[intre(REV, '-- >>> TRIGGERE GARDA 20261117a (același bloc în verificarea de stare și în postcondițiile migrării)\n', '  -- <<< TRIGGERE GARDA 20261117a'),
  "  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()') AND NOT t.tgisinternal) <> 2 THEN\n    RAISE EXCEPTION 'numarate';\n  END IF;\n"]],
  async (b, rev) => {
    await b.exec("DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'; ALTER TABLE public.employees DISABLE TRIGGER trg_employees_zz_pii_write_personal")
    return (await revino(b, rev)).ok
  }, { tinta: 'rev' })
await mutant('migrarea fără exclusivitatea marcajului în $stare$', [["  IF EXISTS (SELECT 1 FROM pg_proc p WHERE coalesce(p.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') ILIKE '%pin\\_qr\\_scriere%'\n                                         OR array_to_string(p.proconfig, ' ') ILIKE '%pin\\_qr\\_scriere%')\n     OR EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE c ILIKE '%pin\\_qr\\_scriere%') THEN\n    RAISE EXCEPTION '20270210a: marcajul",
  "  IF false THEN\n    RAISE EXCEPTION '20270210a: marcajul"]],
  async () => false, { inainte: "ALTER ROLE authenticated SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie'", refuzCorect: /marcajul gazpet\.pin_qr_scriere e deja folosit/ })
await mutant('exclusivitatea marcajului doar pe prosrc (fără corpul SQL standard)', [["  IF EXISTS (SELECT 1 FROM pg_proc p WHERE coalesce(p.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') ILIKE '%pin\\_qr\\_scriere%'\n",
  "  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.prosrc ILIKE '%pin\\_qr\\_scriere%'\n"],
  ["       WHERE coalesce(p.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') ILIKE '%pin\\_qr\\_scriere%')", "       WHERE p.prosrc ILIKE '%pin\\_qr\\_scriere%')"]],
  // migrarea mutată se aplică deși o funcție citește marcajul (cea corectă refuză: secțiunea 4)
  async b => (await b.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fn_pin_qr_scrie'")).rows[0].n === 1,
  { inainte: "CREATE FUNCTION public.citeste_marcaj() RETURNS text LANGUAGE sql RETURN current_setting('gazpet.pin_qr_scriere', true)", refuzCorect: /marcajul gazpet\.pin_qr_scriere e deja folosit/ })
await mutant('revenirea fără verificarea detaliului (corp schimbat acceptat)', [["    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270210a revenire: starea nu e cea lasata", "    IF false THEN\n      RAISE EXCEPTION '20270210a revenire: starea nu e cea lasata"]],
  async (b, rev) => {
    await b.exec("DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'; GRANT EXECUTE ON FUNCTION public.fn_pin_qr_drept(boolean) TO authenticated")
    return (await revino(b, rev)).ok
  }, { tinta: 'rev' })

console.log(`\n${esec ? 'EȘEC' : 'TOTUL OK'}: ${nrOk} verificări trecute, ${esec} picate`)
process.exit(esec ? 1 : 0)
