// Proba LOCALA a migrarii 20270316a (lista conturilor ERP de aprobat, doar citire) pe PGlite 0.4.x - NU atinge nicio baza reala.
// Schelet minimal tip Supabase (roluri anon / authenticated / service_role / teren, auth.uid() din request.jwt.claim.sub, auth.users,
// profiles, conturi_tip / conturi_teren / conturi_inchideri_jurnal ca in 20261118a / 20260929d) + fn_cont_aproba_erp VERBATIM din 20261119a.
// Asteptarile vin din brief (cine apare in lista, cine o poate citi) si din conditiile RPC-ului de aprobare (paritatea), nu din functia testata.
// Sectiuni: t0 runner + refuzuri, t1 drepturi, t2 continutul listei, t3 paritatea cu fn_cont_aproba_erp, t4 revenire, t5 mutanti.
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_conturi_neaprobate_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT
const { PGlite } = await import(pathToFileURL(join(DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const NUME = '20270316a_conturi_neaprobate_lista'
const MIG = citeste(`supabase/migrations/${NUME}.sql`)
const REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const M19 = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
const APROBA = M19.slice(M19.indexOf('CREATE FUNCTION public.fn_cont_aproba_erp'), M19.indexOf('CREATE FUNCTION public.fn_portal_revoca_la_plecare'))
if (!APROBA.includes('GRANT EXECUTE ON FUNCTION public.fn_cont_aproba_erp(uuid,text) TO authenticated;')) throw new Error('extragerea fn_cont_aproba_erp a esuat')

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ID = { O: u(1), N: u(2), A: u(10), B: u(11), C: u(12), D: u(13), E: u(14), F: u(15), X: u(16), T1: u(20), T2: u(21), T3: u(22), T4: u(23), T5: u(24) }

const SCHELET = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, teren;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email varchar(255), created_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz,
  raw_app_meta_data jsonb DEFAULT '{}'::jsonb);
REVOKE ALL ON auth.users FROM PUBLIC;
CREATE TABLE public.employees (id integer PRIMARY KEY, name text);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, email text, name text, role text, is_owner boolean DEFAULT false, employee_id integer);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.profiles TO authenticated;
CREATE POLICY p_sel ON public.profiles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE TABLE public.conturi_tip (auth_user_id uuid PRIMARY KEY, tip text NOT NULL CHECK (tip IN ('erp','teren','neaprobat')),
  sursa text NOT NULL, clasificat_de uuid, clasificat_la timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.conturi_teren (auth_user_id uuid PRIMARY KEY, employee_id integer UNIQUE, stare text NOT NULL);
CREATE TABLE public.conturi_inchideri_jurnal (id bigserial PRIMARY KEY, profile_id uuid, restaurat_la timestamptz);
ALTER TABLE public.conturi_tip ENABLE ROW LEVEL SECURITY; ALTER TABLE public.conturi_teren ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conturi_inchideri_jurnal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conturi_tip, public.conturi_teren, public.conturi_inchideri_jurnal FROM PUBLIC, anon, authenticated, service_role, teren;
${APROBA}
`
// [cheie, email, rol profil (null = fara profil), owner, conturi_tip (null = fara rand), meta tip_cont, ban, inchidere, teren]
const CONTURI = [
  ['O', 'owner@gazpet.ro', 'superadmin', true, 'erp'],
  ['N', 'manager@gazpet.ro', 'manager_santier', false, 'erp'],
  ['A', 'nou.a@gazpet.ro', 'manager_santier', false, 'neaprobat'],
  ['B', 'nou.b@gazpet.ro', 'in_asteptare', false, null],
  ['C', 'nou.c@gazpet.ro', 'hr', false, null],
  ['D', 'nou.d@gazpet.ro', null, false, 'neaprobat'],
  ['E', 'nou.e@gazpet.ro', 'gestionar', false, 'neaprobat', null, true],
  ['F', 'nou.f@gazpet.ro', 'contabilitate', false, 'neaprobat', null, false, true],
  ['X', 'aprobat@gazpet.ro', 'hr', false, 'erp'],
  ['T1', 'a.teren@teren.gazpet.ro', 'teren', false, 'teren', 'teren', false, false, true],
  ['T2', 'b@gazpet.ro', 'in_asteptare', false, 'neaprobat', null, false, false, true],
  ['T3', 'c@gazpet.ro', 'in_asteptare', false, 'neaprobat', 'teren'],
  ['T4', 'd@teren.gazpet.ro', 'in_asteptare', false, 'neaprobat'],
  ['T5', 'e@gazpet.ro', 'teren', false, 'neaprobat']
]
const DATE = CONTURI.map(([k, email, rol, owner, tip, meta, ban, inch, ter], i) => [
  `INSERT INTO auth.users VALUES ('${ID[k]}', '${email}', '2026-12-0${(i % 9) + 1} 10:00+00'::timestamptz + interval '${i} minutes', ${k === 'A' ? "'2026-12-20 08:00+00'" : 'NULL'},`
    + ` ${ban ? "now() + interval '10 days'" : 'NULL'}, '${meta ? JSON.stringify({ tip_cont: meta }) : '{}'}');`,
  rol ? `INSERT INTO public.profiles VALUES ('${ID[k]}', '${email}', 'NUME ${k}', '${rol}', ${owner}, NULL);` : '',
  tip ? `INSERT INTO public.conturi_tip(auth_user_id, tip, sursa) VALUES ('${ID[k]}', '${tip}', 'proba');` : '',
  inch ? `INSERT INTO public.conturi_inchideri_jurnal(profile_id) VALUES ('${ID[k]}');` : '',
  ter ? `INSERT INTO public.conturi_teren VALUES ('${ID[k]}', ${100 + i}, 'activ');` : ''
].join('\n')).join('\n')

const runner = async (db, nume, text) => {
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);\n${text}\nCOMMIT;`)
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja inchisa */ } return { ok: false, err: e.message } }
}
const aplica = (db, t = MIG) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
async function baza() { const db = await PGlite.create(); await db.exec(SCHELET); await db.exec(DATE); return db }
// apel ca utilizatorul (rol SQL + sub in JWT), intr-o tranzactie anulata la final
async function ca(db, rol, sub, sql) {
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', true);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } } finally { await db.exec('ROLLBACK') }
}
const lista = async (db, sub = ID.O) => ca(db, 'authenticated', sub, 'SELECT * FROM public.fn_conturi_neaprobate()')
const cheie = id => Object.keys(ID).find(k => ID[k] === id)

console.log('t0 runner + refuzuri')
{
  const db = await baza()
  ok(!(await runner(db, 'alt_nume', MIG)).ok, 'fara marcajul corect = refuz (garda)')
  ok((await aplica(db)).ok, 'aplicare prin runner')
  const a2 = await aplica(db)
  ok(!a2.ok && /exista deja/.test(a2.err), 'a doua aplicare = refuz')
  const db2 = await PGlite.create(); await db2.exec(SCHELET.replace(APROBA, ''))
  const a3 = await aplica(db2)
  ok(!a3.ok && /lipsesc obiectele/.test(a3.err), 'fara fn_cont_aproba_erp = refuz, nimic schimbat')
  ok((await db2.query("SELECT to_regprocedure('public.fn_conturi_neaprobate()') IS NULL AS n")).rows[0].n, '... si functia nu exista')
}

const db = await baza()
await aplica(db)
console.log('t1 drepturi')
{
  const r = await lista(db, ID.N)
  ok(r.code === '42501' && /PORTAL_ACCESS_DENIED/.test(r.err), 'ne-owner (cont ERP aprobat) = 42501, nu lista goala')
  const r2 = await lista(db, '')
  ok(r2.code === '42501', 'fara identitate (auth.uid() NULL) = 42501')
  const r3 = await ca(db, 'anon', ID.O, 'SELECT * FROM public.fn_conturi_neaprobate()')
  ok(r3.code === '42501' && /permission denied/.test(r3.err), 'anon nu poate executa (chiar cu sub de owner)')
  const r4 = await ca(db, 'teren', ID.O, 'SELECT * FROM public.fn_conturi_neaprobate()')
  ok(r4.code === '42501' && /permission denied/.test(r4.err), 'teren nu poate executa')
  const r5 = await ca(db, 'service_role', ID.O, 'SELECT * FROM public.fn_conturi_neaprobate()')
  ok(r5.code === '42501' && /permission denied/.test(r5.err), 'service_role nu poate executa')
  const acl = (await db.query("SELECT proacl::text AS a, prosecdef, provolatile, proconfig FROM pg_proc WHERE oid = 'public.fn_conturi_neaprobate()'::regprocedure")).rows[0]
  ok(/authenticated=X\//.test(acl.a) && !/(^|[{,])=X\//.test(acl.a) && !/anon|teren|service_role/.test(acl.a), 'ACL: doar authenticated (+ owner), fara PUBLIC')
  ok(acl.prosecdef && acl.provolatile === 's' && egal(acl.proconfig, ['search_path=public, pg_temp']), 'DEFINER, STABLE, search_path fix')
  const sc = await ca(db, 'authenticated', ID.O, 'SELECT count(*) FROM public.conturi_tip')
  ok(sc.code === '42501', 'tabelul conturi_tip ramane necitibil direct (fara drepturi noi)')
}

console.log('t2 continutul listei (owner)')
const L = (await lista(db)).rows
{
  ok(egal(L.map(r => cheie(r.auth_user_id)), ['A', 'B', 'C', 'D', 'E', 'F']), 'exact conturile refuzate de hook, fara teren / aprobate (ordinea = creat la)')
  const g = k => L.find(r => r.auth_user_id === ID[k])
  ok(g('A').nume === 'NUME A' && g('A').email === 'nou.a@gazpet.ro' && g('A').rol === 'manager_santier', 'nume, mail, rolul de azi')
  ok(g('A').ultima_intrare instanceof Date && g('B').ultima_intrare === null && g('A').creat_la instanceof Date, 'creat la / ultima intrare')
  ok(g('E').suspendat === true && g('A').suspendat === false, 'suspendat = ban activ')
  ok(g('F').inchis === true && g('A').inchis === false, 'inchis = inchidere nerestaurata')
  ok(g('D').are_profil === false && g('D').nume === null && g('D').email === 'nou.d@gazpet.ro', 'cont fara profil: apare, cu mailul din Auth')
  ok(g('B').clasificat === false && g('A').clasificat === true, 'fara rand in conturi_tip = neclasificat (refuzat si el de hook)')
  ok(egal(L.map(r => r.aprobabil), [true, true, false, false, true, true]), 'aprobabil: A B E F da; C (fara rand, rol hr) si D (fara profil) nu')
}

console.log('t3 paritatea cu fn_cont_aproba_erp (aprobabil <=> RPC-ul reuseste)')
for (const r of L) {
  const a = await ca(db, 'authenticated', ID.O, `SELECT public.fn_cont_aproba_erp('${r.auth_user_id}', 'hr')`)
  ok(r.aprobabil === !a.err, `${cheie(r.auth_user_id)}: aprobabil=${r.aprobabil}, RPC ${a.err ? 'refuza (' + a.err + ')' : 'reuseste'}`)
}
{
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ID.O}', false); SELECT public.fn_cont_aproba_erp('${ID.A}', 'gestionar'); RESET ROLE;`)
  const L2 = (await lista(db)).rows
  ok(!L2.some(r => r.auth_user_id === ID.A) && L2.length === 5, 'dupa aprobare contul dispare din lista')
  ok((await db.query(`SELECT role FROM public.profiles WHERE id = '${ID.A}'`)).rows[0].role === 'gestionar', 'RPC-ul suprascrie rolul cu cel ales')
}

console.log('t4 revenire')
{
  const db3 = await baza()
  await aplica(db3)
  ok((await revino(db3)).ok, 'revenire')
  ok((await db3.query("SELECT to_regprocedure('public.fn_conturi_neaprobate()') IS NULL AS n")).rows[0].n, 'functia stearsa')
  ok(!(await revino(db3)).ok, 'a doua revenire = refuz')
  ok((await aplica(db3)).ok, 'reaplicare dupa revenire')
  ok((await lista(db3)).rows.length === 6, 'reaplicata functioneaza')
  await db3.exec("CREATE OR REPLACE FUNCTION public.fn_conturi_neaprobate() RETURNS TABLE(auth_user_id uuid, nume text, email text, rol text, creat_la timestamptz, ultima_intrare timestamptz, suspendat boolean, inchis boolean, are_profil boolean, clasificat boolean, aprobabil boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $x$ BEGIN RETURN; END $x$")
  const rv = await revino(db3)
  ok(!rv.ok && /nu e cea livrata/.test(rv.err), 'functie schimbata intre timp = revenirea refuza, nimic sters')
  // deriva de drepturi (Jakarinos r1 P2): fiecare = revenirea refuza, functia ramane
  const DERIVE = [
    ['PUBLIC in locul lui authenticated', 'REVOKE EXECUTE ON FUNCTION public.fn_conturi_neaprobate() FROM authenticated; GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO PUBLIC;'],
    ['PUBLIC in plus', 'GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO PUBLIC;'],
    ['authenticated cu optiune de transmitere', 'GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated WITH GRANT OPTION;'],
    ['anon in plus', 'GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO anon;'],
    ['authenticated scos', 'REVOKE EXECUTE ON FUNCTION public.fn_conturi_neaprobate() FROM authenticated;']
  ]
  for (const [nume, sql] of DERIVE) {
    const d = await baza(); await aplica(d); await d.exec(sql)
    const r = await revino(d)
    const ramane = (await d.query("SELECT to_regprocedure('public.fn_conturi_neaprobate()') IS NOT NULL AS e")).rows[0].e
    ok(!r.ok && /nu e cea livrata/.test(r.err) && ramane, `deriva ACL (${nume}) = revenirea refuza, functia ramane`)
  }
  const m = MIG.slice(MIG.indexOf('AS $fn$') + 7, MIG.indexOf('$fn$;', MIG.indexOf('AS $fn$') + 7))
  ok(REV.includes(createHash('md5').update(m).digest('hex')), 'amprenta din revenire = md5 corpului din migrare')
}

console.log('t5 mutanti (fiecare trebuie prins)')
const MUTANTI = [
  ['fara poarta owner', s => s.replace("IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = v_uid AND pr.is_owner IS TRUE) THEN", 'IF false THEN')],
  ['fara filtrul conturi_teren', s => s.replace('AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = u.id)', '')],
  ['fara filtrul tip_cont', s => s.replace("AND (u.raw_app_meta_data ->> 'tip_cont') IS DISTINCT FROM 'teren'", '')],
  ['fara conturile neclasificate', s => s.replace("WHERE (t.auth_user_id IS NULL OR t.tip = 'neaprobat')", "WHERE t.tip = 'neaprobat'")],
  ['aprobabil fara conditia de rol', s => s.replace("(p.id IS NOT NULL AND (p.role IS NOT DISTINCT FROM 'in_asteptare' OR t.tip IS NOT DISTINCT FROM 'neaprobat'))", '(p.id IS NOT NULL)')],
  ['aprobabil cu = (NULL in loc de false)', s => s.replace("(p.role IS NOT DISTINCT FROM 'in_asteptare' OR t.tip IS NOT DISTINCT FROM 'neaprobat')", "(p.role = 'in_asteptare' OR t.tip = 'neaprobat')")],
  ['EXECUTE pentru PUBLIC', s => s.replace('GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated, PUBLIC;')],
  ['EXECUTE cu optiune de transmitere', s => s.replace('GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated WITH GRANT OPTION;')],
  ['INVOKER in loc de DEFINER', s => s.replace('LANGUAGE plpgsql STABLE SECURITY DEFINER', 'LANGUAGE plpgsql STABLE SECURITY INVOKER')]
]
for (const [nume, f] of MUTANTI) {
  const t = f(MIG)
  if (t === MIG) { ok(false, `mutant ${nume}: inlocuirea nu s-a aplicat`); continue }
  const d = await baza()
  const a = await aplica(d, t)
  let prins = !a.ok
  if (!prins) {
    const o = await lista(d), n = await lista(d, ID.N), an = await ca(d, 'anon', ID.O, 'SELECT * FROM public.fn_conturi_neaprobate()')
    prins = !!o.err || n.code !== '42501' || !an.err
      || !egal(o.rows.map(r => cheie(r.auth_user_id)), ['A', 'B', 'C', 'D', 'E', 'F'])
      || !egal(o.rows.map(r => r.aprobabil), [true, true, false, false, true, true])
  }
  ok(prins, `mutant ${nume}: prins (${a.ok ? 'comportament' : 'aplicare refuzata'})`)
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
