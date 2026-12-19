// Proba LOCALA a migrarii 20270304a (HR: securizarea hr_cereri_concediu) pe PGlite 0.4.x (PostgreSQL 17.5) — NU atinge nicio baza reala.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub, apoi claims), postgres NOSUPERUSER si FARA BYPASSRLS ca proprietar al tabelelor
// (dovada ca functiile DEFINER ale cron-ului scapa de RLS doar fiindca sunt ale proprietarului si tabelul nu are FORCE), privilegiile
// implicite ca pe Supabase, apoi scheletul supabase/tests/20270304a_hr_cereri_concediu_schelet.sql si testele
// supabase/tests/hr_cereri_concediu_securizare.test.sql (acelasi text ruleaza si in psql, in scripts/test_hr_cereri_concediu_securizare.sh).
// Sectiuni (--sectiune t0,t1,…; implicit toate):
//   t0  validatorul runnerului (migrare + revenire); refuzurile preflight (fara marcaj + 9 abateri de stare), starea identica dupa refuzuri;
//       aplicarea ca runnerul; datele cererilor neschimbate de aplicare; a doua aplicare refuzata
//   t1  testele SQL (catalog, non-HR, anon, service_role, HR editor / admin / owner, jurnal, cron) + GATE 0e (scripts/control_0e.sql)
//   t2  revenirea: refuzuri (fara marcaj, fara migrare, politica / drepturi / functie schimbate dupa migrare); jurnal gol → starea EXACTA de
//       dinainte (politici, drepturi, functii, trigger-e, date) → reaplicare → testele din nou; jurnal cu randuri → arhiva → reaplicare →
//       a doua revenire cu randuri refuzata (arhiva exista)
//   t3  MUTANTI ai migrarii si ai revenirii (fiecare TREBUIE prins: de teste, de postconditii sau de verificarea revenirii)
// Concurenta reala (doua sesiuni pe aceeasi cerere) nu se poate in PGlite (o conexiune): scripts/test_hr_cereri_concediu_securizare.sh (PG17).
// Rulare (din radacina repo-ului; python3 in PATH pentru validator):
//   npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_hr_cereri_concediu_securizare_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270304a_hr_cereri_concediu_securizare', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const SCHELET = citeste('supabase/tests/20270304a_hr_cereri_concediu_schelet.sql')
const TESTE = citeste('supabase/tests/hr_cereri_concediu_securizare.test.sql')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// interpretorul: PYTHON din mediu, altfel python3 (Linux / CI) sau „py -3” (Windows, unde python3 poate fi doar alias-ul magazinului)
const PY = (() => {
  if (process.env.PYTHON) return [process.env.PYTHON]
  for (const c of [['python3'], ['py', '-3'], ['python']]) {
    try { if (/^Python 3\./.test(execFileSync(c[0], [...c.slice(1), '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim())) return c } catch { /* urmatorul */ }
  }
  return ['python3']
})()
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync(PY[0], [...PY.slice(1), join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.stdout || e.message).trim() } }
}

// ── baza: postgres NOSUPERUSER NOBYPASSRLS (oid 10 redenumit supabase_admin, ca pe Supabase), rolurile API, auth.uid() ──
const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB NOBYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']

async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS b, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false || r.b !== false || r.boot !== 'supabase_admin') throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER NOBYPASSRLS: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  return db
}
async function caRunner(db, nume, text, { marcaj = true, prep = '' } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    if (prep) await db.exec(prep)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulata */ } e.jurnal = jurnal; throw e }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const val = async (db, sql, p) => { await db.exec('RESET ROLE'); const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }

// testele SQL: intoarce { ok: nr. verificari, ab: [abateri] }
async function teste(db) {
  const note = []
  await db.exec('RESET ROLE')
  try { await db.exec(TESTE, { onNotice: n => note.push(n.message) }) }
  catch (e) { try { await db.exec('RESET ROLE') } catch { /* */ } return { ok: note.filter(x => x.startsWith('OK')).length, ab: [e.message] } }
  await db.exec('RESET ROLE')
  const fin = note.includes('TESTE SQL: TOATE OK')
  return { ok: note.filter(x => x.startsWith('OK')).length, ab: fin ? [] : ['testele nu au ajuns la final'] }
}

// fotografia catalogului + datelor (pentru „revenirea = starea de dinainte” si „refuzul nu schimba nimic”)
const STARE = async db => (await val(db, `SELECT jsonb_build_object(
  'tab', (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity || ':' || c.relforcerowsecurity || ':' || coalesce(c.relacl::text, '-') || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname)
          FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped),
  'pol', (SELECT string_agg(s.k, ',' ORDER BY s.k) FROM (SELECT p.polrelid::regclass::text || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive || ':' || p.polroles::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-') AS k FROM pg_policy p) s),
  'fn', (SELECT string_agg(s.k, ',' ORDER BY s.k) FROM (SELECT p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proconfig::text, '-') AS k
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) s),
  'trg', (SELECT string_agg(s.k, ',' ORDER BY s.k) FROM (SELECT t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text AS k FROM pg_trigger t WHERE NOT t.tgisinternal) s),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'date', (SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c)) AS s`))
const diferente = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).map(k => `${k}: ${String(a[k]).slice(0, 300)} ≠ ${String(b[k]).slice(0, 300)}`)
const C0E = citeste('scripts/control_0e.sql')
const g0e = async db => { await db.exec('RESET ROLE'); return (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`) }

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul runnerului, refuzurile preflight, aplicarea')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f), '--fara-plafon')
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul (fara plafon): ${v.out.slice(0, 200)}`)
  }
  for (const [f, text] of [[F_MIG, MIG], [F_REV, REV]]) {
    // eslint-disable-next-line no-control-regex
    ok(!/[^\x09\x0a\x20-\x7e]/.test(text), `${f}: doar ASCII (fara diacritice / caractere de control)`)
  }
  const db = await bazaNoua()
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fara marcajul runnerului = refuz')
  const ABATERI = [
    ['politica de citire schimbata', 'ALTER POLICY hr_cereri_sel ON public.hr_cereri_concediu USING (true)', /politicile hr_cereri_concediu nu sunt cele citite/],
    ['o politica DELETE in plus', 'CREATE POLICY hr_cereri_del ON public.hr_cereri_concediu FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL)', /politicile hr_cereri_concediu nu sunt cele citite/],
    ['TRUNCATE dat lui authenticated', 'GRANT TRUNCATE ON public.hr_cereri_concediu TO authenticated', /drepturile authenticated \/ anon \/ PUBLIC/],
    ['SELECT pe o coloana pentru anon', 'GRANT SELECT (pdf_path) ON public.hr_cereri_concediu TO anon', /drepturile authenticated \/ anon \/ PUBLIC/],
    ['FORCE ROW LEVEL SECURITY', 'ALTER TABLE public.hr_cereri_concediu FORCE ROW LEVEL SECURITY', /RLS activ fara FORCE/],
    ['un trigger in plus', "CREATE FUNCTION public.t_strain() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'; CREATE TRIGGER t_strain BEFORE INSERT ON public.hr_cereri_concediu FOR EACH ROW EXECUTE FUNCTION public.t_strain()", /alte trigger-e/],
    ['un view peste tabel', 'CREATE VIEW public.v_strain AS SELECT id, status FROM public.hr_cereri_concediu', /view-uri \/ reguli/],
    ['o functie noua care citeste tabelul', "CREATE FUNCTION public.fn_strain() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM public.hr_cereri_concediu'", /alte functii numesc hr_cereri_concediu/],
    ['functia cron-ului devenita INVOKER', 'ALTER FUNCTION public.fn_concediu_reconciliere() SECURITY INVOKER', /_reconciliere \/ _autogen lipsesc sau nu sunt DEFINER/],
    ['tipul unei coloane', 'ALTER TABLE public.hr_cereri_concediu ALTER COLUMN employee_id TYPE bigint', /coloanele hr_cereri_concediu nu au forma asteptata/],
  ]
  for (const [et, prep, re] of ABATERI) {
    const e = await eroare(aplicaMig(db, MIG, { prep }))
    ok(re.test(e || ''), `preflight: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  const s0b = await STARE(db)
  const d0 = diferente(s0, s0b)
  ok(d0.length === 0, 'dupa refuzuri: starea identica (nimic creat sau schimbat)' + (d0.length ? ' — ' + d0.join(' | ').slice(0, 900) : ''))
  const date0 = s0.date
  let j = null
  try { j = await aplicaMig(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j), 'aplicarea ca runnerul (postgres NOSUPERUSER NOBYPASSRLS, READ COMMITTED, marcaj)')
  ok((await STARE(db)).date === date0, 'aplicarea nu schimba niciun rand din hr_cereri_concediu')
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare = refuz')
  await db.close()
}

if (ruleaza('t1')) {
  console.log('t1. testele SQL + GATE 0e')
  const db = await bazaNoua()
  const inainte = await g0e(db)
  await aplicaMig(db)
  const dupa = await g0e(db)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte) && !dupa.some(x => /fn_concediu_/.test(x)), `GATE 0e (scripts/control_0e.sql): ${inainte.length} → ${dupa.length} randuri, niciunul al functiilor noi`)
  const r = await teste(db)
  ok(r.ab.length === 0 && r.ok >= 80, `testele SQL: ${r.ok} verificari OK` + (r.ab.length ? ' — ' + r.ab.join(' | ') : ''))
  await db.close()
}

if (ruleaza('t2')) {
  console.log('t2. revenirea')
  {
    const db = await bazaNoua()
    ok(/starea nu e cea pusa de migrare/.test(await eroare(revino(db)) || ''), 'revenirea pe o baza fara migrare = refuz')
    await db.close()
  }
  const db = await bazaNoua()
  const s0 = await STARE(db)
  const ACL_INAINTE = await val(db, "SELECT relacl::text || '|' || relrowsecurity || '|' || relforcerowsecurity FROM pg_class WHERE oid = 'public.hr_cereri_concediu'::regclass")
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenirea fara marcaj = refuz')
  const DRIFT = [
    ['politica schimbata dupa migrare', 'ALTER POLICY hr_cereri_sel_hr ON public.hr_cereri_concediu USING (true)', /politicile hr_cereri_concediu nu sunt cele puse de migrare/],
    ['INSERT redat lui authenticated', 'GRANT INSERT ON public.hr_cereri_concediu TO authenticated', /drepturile pe hr_cereri_concediu nu sunt cele puse de migrare/],
    ['RPC inlocuit cu unul INVOKER', 'ALTER FUNCTION public.fn_concediu_hr_sterge(bigint) SECURITY INVOKER', /fn_concediu_hr_sterge\(bigint\) lipseste sau nu mai e cea pusa/],
    ['predicatul HR folosit de o politica straina', 'CREATE POLICY strain ON public.employees FOR SELECT TO authenticated USING (public.fn_concediu_este_hr())', /folosit de obiecte din afara migrarii/],
    // r1 Jakarinos P1: arhiva pastrata trebuie sa ramana append-only si inchisa clientilor
    ['trigger-ul append-only al jurnalului scos', 'DROP TRIGGER hr_cereri_jurnal_doar_adaugare ON public.hr_cereri_concediu_jurnal', /jurnalul nu mai e cel pus de migrare/],
    ['trigger-ul append-only dezactivat', 'ALTER TABLE public.hr_cereri_concediu_jurnal DISABLE TRIGGER hr_cereri_jurnal_fara_golire', /jurnalul nu mai e cel pus de migrare/],
    ['functia trigger-ului inlocuita', "CREATE OR REPLACE FUNCTION public.fn_concediu_jurnal_doar_adaugare() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $x$ BEGIN RETURN OLD; END $x$", /jurnalul nu mai e cel pus de migrare/],
    ['DELETE pe jurnal dat lui authenticated', 'GRANT DELETE ON public.hr_cereri_concediu_jurnal TO authenticated', /jurnalul nu mai e cel pus de migrare/],
    ['INSERT pe jurnal dat lui service_role', 'GRANT INSERT ON public.hr_cereri_concediu_jurnal TO service_role', /jurnalul nu mai e cel pus de migrare/],
    ['politica de citire a jurnalului relaxata', 'ALTER POLICY hr_cereri_jurnal_sel_hr ON public.hr_cereri_concediu_jurnal USING (true)', /jurnalul nu mai e cel pus de migrare/],
  ]
  for (const [et, prep, re] of DRIFT) {
    const e = await eroare(revino(db, REV, { prep }))
    ok(re.test(e || ''), `revenire: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const s1 = await STARE(db)
  const d1 = diferente(s0, s1)
  ok(Array.isArray(jr) && d1.length === 0, 'jurnal gol: aplicare → revenire = starea EXACTA de dinainte (politici, drepturi, functii, trigger-e, constrangeri, date)'
    + (d1.length ? ' — ' + d1.join(' | ').slice(0, 900) : ''))
  await aplicaMig(db)
  let r = await teste(db)
  ok(r.ab.length === 0, `reaplicare dupa revenire: testele SQL (${r.ok} OK)` + (r.ab.length ? ' — ' + r.ab.join(' | ') : ''))
  // jurnalul are acum randuri: revenirea il pastreaza ca arhiva; cererile raman cum le-au lasat RPC-urile
  const nJ = Number(await val(db, 'SELECT count(*) FROM public.hr_cereri_concediu_jurnal'))
  const dateInainte = (await STARE(db)).date
  let jr2 = null
  try { jr2 = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const arh = await val(db, `SELECT jsonb_build_object('n', (SELECT count(*) FROM public.hr_cereri_concediu_jurnal_arhiva_20270304a),
    'pol', (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.hr_cereri_concediu_jurnal_arhiva_20270304a'::regclass),
    'auth', has_table_privilege('authenticated', 'public.hr_cereri_concediu_jurnal_arhiva_20270304a', 'SELECT'),
    'trg', (SELECT string_agg(tgname, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.hr_cereri_concediu_jurnal_arhiva_20270304a'::regclass AND NOT tgisinternal),
    'fn', to_regprocedure('public.fn_concediu_jurnal_doar_adaugare_arhiva_20270304a()') IS NOT NULL) AS a`)
  ok(Array.isArray(jr2) && jr2.some(x => /pastrat ca/.test(x)) && Number(arh.n) === nJ && nJ > 0 && Number(arh.pol) === 0 && arh.auth === false
    && arh.trg === 'hr_cereri_jurnal_doar_adaugare,hr_cereri_jurnal_fara_golire' && arh.fn === true,
  `jurnal cu ${nJ} randuri: revenirea il pastreaza ca arhiva (fara politica, fara citire authenticated, append-only) → ${JSON.stringify(arh)}`)
  ok((await STARE(db)).date === dateInainte, 'revenirea nu schimba cererile')
  const s2 = await STARE(db)
  const aclCereri = await val(db, "SELECT relacl::text || '|' || relrowsecurity || '|' || relforcerowsecurity FROM pg_class WHERE oid = 'public.hr_cereri_concediu'::regclass")
  ok(s2.pol === s0.pol && aclCereri === ACL_INAINTE && !/fn_concediu_hr_|fn_concediu_este_hr/.test(s2.fn),
    `dupa revenirea cu arhiva: politicile si drepturile cererilor = cele de dinainte, RPC-urile scoase (${aclCereri})`)
  let jr3 = null
  try { jr3 = await aplicaMig(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(jr3), 'reaplicarea langa arhiva (fara ciocniri de nume: tabel, index, secventa, functie)')
  // datele sunt deja atinse de testele anterioare: aici doar ca jurnalul NOU primeste scrierile, iar arhiva ramane neatinsa
  await db.exec("SELECT teste.ca('00000000-0000-4000-8000-0000000000a2')")
  await db.query("SELECT public.fn_concediu_hr_creeaza(203, '2027-02-01', '2027-02-02', 2, 'erp', '00000000-0000-4000-8000-0000000000a2', NULL)")
  const vede = Number((await db.query('SELECT count(*)::int AS n FROM public.hr_cereri_concediu_jurnal')).rows[0].n)
  await db.exec('RESET ROLE')
  const nou = Number(await val(db, 'SELECT count(*) FROM public.hr_cereri_concediu_jurnal'))
  const arh2 = Number(await val(db, 'SELECT count(*) FROM public.hr_cereri_concediu_jurnal_arhiva_20270304a'))
  ok(nou === 1 && vede === 1 && arh2 === nJ, `reaplicare langa arhiva: RPC-ul scrie in jurnalul nou (${nou}, HR vede ${vede}), arhiva neatinsa (${arh2})`)
  const e3 = await eroare(revino(db))
  ok(/exista deja o arhiva a jurnalului/.test(e3 || ''), `a doua revenire cu randuri, cu arhiva existenta = refuz (${(e3 || 'TRECE').slice(0, 100)})`)
  await db.close()
}

if (ruleaza('t3')) {
  console.log('t3. MUTANTI (fiecare trebuie prins de teste / postconditii / verificarea revenirii)')
  const aplica = (text, lista) => {
    let t = text
    for (const [din, in_] of lista) {
      if (t.split(din).length !== 2) throw new Error(`mutantul gaseste textul de ${t.split(din).length - 1} ori: ` + din.slice(0, 90))
      t = t.split(din).join(in_)
    }
    return t
  }
  const MUT = [
    ['politica de citire pentru orice cont logat', [['USING ((SELECT public.fn_concediu_este_hr()));\nREVOKE INSERT', 'USING (auth.uid() IS NOT NULL);\nREVOKE INSERT']]],
    ['HR include viewer', [["u.module = 'hr' AND u.access_level IN ('editor', 'admin')", "u.module = 'hr' AND u.access_level IN ('editor', 'admin', 'viewer')"]]],
    ['HR include hr.*', [["u.module = 'hr' AND", "u.module LIKE 'hr%' AND"]]],
    ['predicatul raspunde si despre alte conturi', [['SELECT p_uid IS NOT NULL AND p_uid IS NOT DISTINCT FROM auth.uid() AND (', 'SELECT p_uid IS NOT NULL AND (']]],
    ['UPDATE ramas lui authenticated', [['REVOKE INSERT, UPDATE, DELETE, TRUNCATE', 'REVOKE INSERT, DELETE, TRUNCATE']]],
    ['FORCE RLS (cron-ul ar pierde randurile)', [['REVOKE ALL ON public.hr_cereri_concediu FROM PUBLIC, anon;', 'REVOKE ALL ON public.hr_cereri_concediu FROM PUBLIC, anon;\nALTER TABLE public.hr_cereri_concediu FORCE ROW LEVEL SECURITY;']]],
    ['semnare MP fara CAS pe stare', [["WHERE c.id = p_id AND c.status = 'depusa' RETURNING * INTO v_nou;", 'WHERE c.id = p_id RETURNING * INTO v_nou;']]],
    ['semnare HR fara CAS pe stare', [["WHERE c.id = p_id AND c.status = 'aprobata_mp' RETURNING * INTO v_nou;", 'WHERE c.id = p_id RETURNING * INTO v_nou;']]],
    ['respingere si din aprobata', [["SET status = 'respinsa', motiv_respingere = v_motiv\n   WHERE c.id = p_id AND c.status IN ('depusa', 'aprobata_mp') AND c.status = v_vechi.status", "SET status = 'respinsa', motiv_respingere = v_motiv\n   WHERE c.id = p_id"]]],
    ['editarea perioadei pe orice stare', [["an = extract(year FROM p_data_start)::integer\n   WHERE c.id = p_id AND c.status IN ('depusa', 'aprobata_mp') AND c.status = v_vechi.status", "an = extract(year FROM p_data_start)::integer\n   WHERE c.id = p_id"]]],
    ['an = anul curent, nu al inceputului', [['VALUES (p_employee_id, extract(year FROM p_data_start)::integer,', 'VALUES (p_employee_id, extract(year FROM now())::integer,']]],
    ['sursa mobil acceptata la creare', [["p_sursa NOT IN ('erp', 'import_scanat')", "p_sursa NOT IN ('erp', 'import_scanat', 'mobil')"]]],
    ['zile peste perioada acceptate', [['OR p_nr_zile > (p_data_sfarsit - p_data_start + 1)', '']]],
    ['calea PDF fara legatura cu cererea', [["OR (p_camp = 'pdf_path' AND p_cale !~ ('^concedii/' || v_vechi.employee_id || '/[0-9]{4}_cerere_' || v_vechi.id || '[.]pdf$'))", '']]],
    ['calea fara prefixul angajatului', [["OR left(p_cale, length('concedii/' || v_vechi.employee_id || '/')) IS DISTINCT FROM 'concedii/' || v_vechi.employee_id || '/'\n", ''],
      ["OR (p_camp = 'pdf_path' AND p_cale !~ ('^concedii/' || v_vechi.employee_id || '/[0-9]{4}_cerere_' || v_vechi.id || '[.]pdf$'))", "OR (p_camp = 'pdf_path' AND p_cale !~ ('/[0-9]{4}_cerere_' || v_vechi.id || '[.]pdf$'))"]]],
    ['stergere fara jurnal', [["  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi) VALUES (p_id, 'sterge', v_uid, to_jsonb(v_vechi), NULL);", '  PERFORM 1;']]],
    ['compensarea importului fara verificarea autorului', [["j.actiune = 'creeaza' AND j.facut_de = v_uid", "j.actiune = 'creeaza'"]]],
    ['compensarea importului fara verificarea randului neatins', [["\n                      AND (j.date_noi - 'updated_at') = (to_jsonb(v_vechi) - 'updated_at')", '']]],
    ['jurnal fara trigger append-only', [['CREATE TRIGGER hr_cereri_jurnal_doar_adaugare BEFORE UPDATE OR DELETE ON public.hr_cereri_concediu_jurnal\n  FOR EACH ROW EXECUTE FUNCTION public.fn_concediu_jurnal_doar_adaugare();\n', '']]],
    ['jurnal lasat la privilegiile implicite', [['REVOKE ALL ON TABLE public.hr_cereri_concediu_jurnal FROM PUBLIC, anon, authenticated, service_role;\n', '']]],
    ['RPC-uri lasate la anon', [['public.fn_concediu_hr_sterge_import_esuat(bigint)\n  FROM PUBLIC, anon, authenticated, service_role;',
      'public.fn_concediu_hr_sterge_import_esuat(bigint)\n  FROM PUBLIC, authenticated, service_role;']]],
  ]
  for (const [nume, lista] of MUT) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua()
    let ab
    try { await aplicaMig(db, text); ab = (await teste(db)).ab } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(ab.length > 0, `mutantul „${nume}” e prins: ${ab.join(' | ').slice(0, 170) || 'NIMIC'}`)
    await db.close()
  }
  // dreptul HR scos dintr-un singur RPC (fiecare RPC are aceeasi gardă: mutantul o scoate din sterge, prin pozitie)
  {
    const garda = "  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN\n    RAISE EXCEPTION 'CONCEDII_FARA_DREPT'"
    const i = MIG.indexOf('CREATE FUNCTION public.fn_concediu_hr_sterge')
    const k = MIG.indexOf(garda, i)
    const text = MIG.slice(0, k) + "  IF v_uid IS NULL THEN\n    RAISE EXCEPTION 'CONCEDII_FARA_DREPT'" + MIG.slice(k + garda.length)
    const db = await bazaNoua()
    let ab
    try { await aplicaMig(db, text); ab = (await teste(db)).ab } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(k > i && ab.length > 0, `mutantul „stergere fara dreptul HR” e prins: ${ab.join(' | ').slice(0, 170) || 'NIMIC'}`)
    await db.close()
  }
  // revenirea: jurnalul sters mereu (si cu randuri) → prins de verificarea arhivei din t2 (aici: arhiva lipseste)
  {
    const text = aplica(REV, [['  IF NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu_jurnal) THEN', '  IF true THEN']])
    const db = await bazaNoua()
    await aplicaMig(db)
    await teste(db)
    let e = null
    try { await revino(db, text) } catch (x) { e = x.message }
    const arh = await val(db, "SELECT to_regclass('public.hr_cereri_concediu_jurnal_arhiva_20270304a') IS NOT NULL AS a")
    ok(e !== null || arh === false, `mutantul revenirii „jurnalul sters si cu randuri” e prins (arhiva ${arh ? 'exista' : 'LIPSESTE'}${e ? ', eroare: ' + e.slice(0, 80) : ''})`)
    await db.close()
  }
  // revenirea fara GRANT-ul vechi → prins de postconditia revenirii
  {
    const text = aplica(REV, [['GRANT INSERT, SELECT, UPDATE, DELETE, REFERENCES, TRIGGER ON public.hr_cereri_concediu TO authenticated;\n', '']])
    const db = await bazaNoua()
    await aplicaMig(db)
    const e = await eroare(revino(db, text))
    ok(/revenire post: drepturile vechi/.test(e || ''), `mutantul revenirii „fara drepturile vechi” e prins (${(e || 'TRECE').slice(0, 80)})`)
    await db.close()
  }
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
