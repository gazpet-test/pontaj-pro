// Proba LOCALĂ a migrării 20270401a (Execuție / lucrare: tichetele de șantier) pe PGlite (PostgreSQL 17) — NU atinge nicio bază reală.
// Baza: rolurile Supabase (anon / authenticated / service_role BYPASSRLS, privilegiile implicite ALL pe tabele / secvențe / funcții noi, ca
// pe Supabase), auth.uid() din claim-ul sub, postgres NOSUPERUSER ca proprietar, scheletul supabase/tests/20270401a_executie_tichete_proiect_schelet.sql
// (cu Storage în forma Supabase și o politică largă a „altui modul”) + lanțul de drept copiat VERBATIM din 20261209a + date SINTETICE.
// Conturile: owner; mp / rte / rts / sef (rolurile lucrării 1, cu modulul Execuție ca viewer); viewer (vede, fără rol; angajatul lui e
// responsabilul unui tichet); restrans (doar lucrarea 2; MP pe lucrarea 4); fara (MP pe lucrarea 3, fără modulul Execuție); strain (doar lucrarea 2).
// Secțiuni (--sectiune t0,t1,t4,t5,t6; implicit toate):
//   t0  aplicarea: refuzurile (fără marcaj, lanțul de drept schimbat, coloană lipsă, bucket existent, RLS oprit pe Storage), aplicarea, a doua
//       aplicare refuzată, amprentele (revenire + clonă), blocurile comune, quote_all_identifiers, un drept strecurat = refuz
//   t1  comportamentul ca utilizator: drepturile pe fiecare cont, deschiderea (idempotentă), validările, gestiunea (deschis de / responsabil /
//       MP / owner), CAS, închiderea cu explicație sau dovadă, redeschiderea, comentariile, Storage (politicile, straturile RESTRICTIVE peste
//       politica largă), atașarea (tipul / mărimea din Storage), istoricul, lista (ordinea, plafonul de 1.000, ultimele 100 închise), televizorul,
//       scrierile directe
//   t4  revenirea: refuz fără migrare / fără marcaj / cu o funcție schimbată / cu derive de structură / cu date / cu un fișier; pe baza goală:
//       catalogul identic cu cel dinainte; re-aplicarea
//   t5  MUTANȚI ai migrării (fiecare TREBUIE prins de postcondiții sau de comportament)
//   t6  proba pentru clonă (supabase/tests/20270401a_executie_tichete_proiect_clona.sql), rulată pe PGlite + mutanți
// Rulare (din rădăcina repo-ului): node supabase/tests/pglite/20270401a_executie_tichete_proiect_local.mjs --pglite <folder cu node_modules/@electric-sql/pglite>
//   (sau PGLITE_DIR=<folder>; implicit .tmp/pglite)
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const PGLITE_DIR = arg('--pglite') ? resolve(arg('--pglite')) : process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270401a_executie_tichete_proiect', NUME_REV = NUME + '_ROLLBACK'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME_REV}.sql`)
const SCHELET = citeste(`supabase/tests/${NUME}_schelet.sql`)
const CLONA = citeste(`supabase/tests/${NUME}_clona.sql`)
const ACCES = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql')
const SECTIUNI = (arg('--sectiune') || 't0,t1,t4,t5,t6').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// lanțul de drept, VERBATIM din 20261209a (CREATE [OR REPLACE] FUNCTION … până la primul „$f$;”)
const bloc = nume => {
  const m = ACCES.match(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${nume}\\(`))
  if (!m) throw new Error('lipsește din 20261209a: ' + nume)
  const i = m.index, j = ACCES.indexOf('$f$;', ACCES.indexOf('$f$', i) + 3)
  return ACCES.slice(i, j + 4).replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION')
}
const LANT = ['fn_executie_acces_nerestrans_cont', 'fn_executie_acces_lista_cont', 'fn_executie_acces_nerestrans', 'fn_executie_acces_lista',
  'fn_executie_proiect_permis', 'fn_executie_nod_drept'].map(bloc).join('\n') + `
REVOKE ALL ON FUNCTION public.fn_executie_acces_nerestrans_cont(uuid), public.fn_executie_acces_lista_cont(uuid, boolean),
  public.fn_executie_acces_nerestrans(), public.fn_executie_acces_lista(boolean), public.fn_executie_proiect_permis(bigint, boolean),
  public.fn_executie_nod_drept(bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_acces_nerestrans(), public.fn_executie_proiect_permis(bigint, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_executie_nod_drept(bigint, boolean) TO authenticated, service_role;`

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres',
  // ca pe Supabase: tot ce creează postgres în public primește implicit ALL pentru rolurile aplicației (migrarea trebuie să le retragă)
  'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role',
  'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role',
  'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role']

const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const U = { owner: uid(1), mp: uid(2), rte: uid(3), rts: uid(4), sef: uid(5), viewer: uid(6), restrans: uid(7), fara: uid(8), strain: uid(9) }
const DATE = `
INSERT INTO public.employees (id, name, active) SELECT g, 'ANGAJAT_' || g, g <> 29 FROM generate_series(1, 30) g;
SELECT setval(pg_get_serial_sequence('public.employees', 'id'), 100);
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES
  ('${U.owner}', 'OWNER_T', true, NULL), ('${U.mp}', 'MP_T', false, 11), ('${U.rte}', 'RTE_T', false, 12), ('${U.rts}', 'RTS_T', false, 13),
  ('${U.sef}', 'SEF_T', false, 14), ('${U.viewer}', 'VIEWER_T', false, 15), ('${U.restrans}', 'RESTRANS_T', false, 20), ('${U.fara}', 'FARA_T', false, 17),
  ('${U.strain}', 'STRAIN_T', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
  ('${U.mp}', 'executie', 'viewer'), ('${U.rte}', 'executie', 'viewer'), ('${U.rts}', 'executie', 'viewer'), ('${U.sef}', 'executie', 'viewer'),
  ('${U.viewer}', 'executie', 'viewer'), ('${U.restrans}', 'executie', 'editor'), ('${U.fara}', 'logistica', 'admin'), ('${U.strain}', 'executie', 'editor');
INSERT INTO public.executie_proiecte (id, nume, mp_employee_id, rte_employee_id, rts_employee_id, sef_santier_employee_id) OVERRIDING SYSTEM VALUE VALUES
  (1, 'LUCRARE_TEST_A', 11, 12, 13, 14), (2, 'LUCRARE_TEST_B', 18, 16, NULL, NULL), (3, 'LUCRARE_TEST_C', 17, NULL, NULL, NULL),
  (4, 'LUCRARE_TEST_D', 20, NULL, NULL, NULL);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.restrans}', 2, 'editor'), ('${U.strain}', 2, 'editor');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) OVERRIDING SYSTEM VALUE VALUES (1, 1, 'T1'), (2, 1, 'T2'), (3, 2, 'T9');`

async function caRunner(db, nume, text, { marcaj = true } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows[0] }
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
async function caRol(db, rol, u, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; ${rol ? `SET LOCAL ROLE ${rol};` : ''}`)
  if (u) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows, n: r.affectedRows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message, hint: e.hint, detail: e.detail } }
}
// un RPC ca un cont: {r} sau {err, hint, msg}
const rpc = async (db, u, expr, params, rol = 'authenticated') => {
  const x = await caRol(db, rol, u, `SELECT ${expr} AS r`, params)
  return x.err ? x : { r: x.rows[0].r }
}
const lista = (db, u, p, rol) => rpc(db, u, 'public.fn_executie_tichete_lista($1::bigint)', [p], rol)
const detalii = (db, u, t) => rpc(db, u, 'public.fn_executie_tichet_detalii($1::bigint)', [t])
const deschide = (db, u, k, d, rol) => rpc(db, u, 'public.fn_executie_tichet_deschide($1::uuid, $2::jsonb)', [k, JSON.stringify(d)], rol)
const modifica = (db, u, t, v, d) => rpc(db, u, 'public.fn_executie_tichet_modifica($1::bigint, $2::bigint, $3::jsonb)', [t, v, JSON.stringify(d)])
const inchide = (db, u, t, v, e) => rpc(db, u, 'public.fn_executie_tichet_inchide($1::bigint, $2::bigint, $3::text)', [t, v, e])
const redeschide = (db, u, t, v, m) => rpc(db, u, 'public.fn_executie_tichet_redeschide($1::bigint, $2::bigint, $3::text)', [t, v, m])
const comenteaza = (db, u, t, k, x) => rpc(db, u, 'public.fn_executie_tichet_comenteaza($1::bigint, $2::uuid, $3::text)', [t, k, x])
const ataseaza = (db, u, t, c, n, r) => rpc(db, u, 'public.fn_executie_tichet_ataseaza($1::bigint, $2::text, $3::text, $4::text)', [t, c, n, r])
const incarca = (db, u, cale, meta, { rol = 'authenticated', owner = u, bucket = 'executie-tichete' } = {}) =>
  caRol(db, rol, u, 'INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES ($1, $2, $3, $4::jsonb)', [bucket, cale, owner, JSON.stringify(meta)])
async function caSuper(db, sql) { await db.exec('RESET ROLE; SET SESSION AUTHORIZATION supabase_admin'); try { await db.exec(sql) } finally { await db.exec('SET SESSION AUTHORIZATION postgres') } }
// operatorul (postgres) cu claim-ul unui cont (o scriere directă, în afara RPC-urilor)
const caOperator = (db, u, sql, params) => caRol(db, null, u, sql, params)
// starea completă a tichetelor + fișierele bucket-ului (pentru „nimic schimbat”)
const FOTO = db => val(db, `SELECT md5(concat_ws('#',
  (SELECT string_agg(to_jsonb(t)::text, ';' ORDER BY t.id) FROM public.executie_tichete t),
  (SELECT string_agg(to_jsonb(c)::text, ';' ORDER BY c.id) FROM public.executie_tichete_comentarii c),
  (SELECT string_agg(to_jsonb(a)::text, ';' ORDER BY a.id) FROM public.executie_tichete_atasamente a),
  (SELECT string_agg(to_jsonb(h)::text, ';' ORDER BY h.id) FROM public.executie_tichete_istoric h),
  (SELECT string_agg(o.name, ';' ORDER BY o.name) FROM storage.objects o WHERE o.bucket_id = 'executie-tichete'))) AS f`)
// catalogul (pentru „revenirea lasă starea identică”), inclusiv politicile și bucket-urile Storage
const CATALOG = db => val(db, `SELECT md5(jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace IN ('public'::regnamespace, 'storage'::regnamespace) AND a.attnum > 0 AND NOT a.attisdropped),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || c.relrowsecurity, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace IN ('public'::regnamespace, 'storage'::regnamespace)),
  'fn', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',' ORDER BY p.polname) FROM pg_policy p),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t),
  'bucket', (SELECT string_agg(to_jsonb(b)::text, ',' ORDER BY b.id) FROM (SELECT id, name, public, file_size_limit, allowed_mime_types FROM storage.buckets) b),
  'con', (SELECT string_agg(k.conname, ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace))::text) AS c`)

async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  await db.exec(LANT)
  await db.exec(DATE)
  return db
}

// ══ comportamentul (după 20270401a), ca utilizator; întoarce lista abaterilor ═══════════════════════════════════════════════════════
let nrVerificari = 0
async function verifica(db) {
  const ab = []
  nrVerificari = 0
  try { await verificaPasi(db, ab) } catch (e) { ab.push('excepție în probă: ' + String(e?.stack || e).slice(0, 300)) }
  return ab
}
async function verificaPasi(db, ab) {
  const cere = (c, m) => { nrVerificari++; if (!c) ab.push(m) }
  const j = x => JSON.stringify(x).slice(0, 220)
  const areRefuz = (x, hint, m) => cere(x && x.hint === hint, `${m}: refuz ${hint}, primit ${j(x)}`)
  const bun = (x, m) => { cere(x && x.r && x.r.ok === true, `${m}: reușit, primit ${j(x)}`); return x?.r || {} }
  const D = (o = {}) => ({ proiect_id: 1, tip: 'drum_blocat', titlu: 'Drum blocat la km 3', urgenta: 'urgenta', ...o })

  // ── 1. lista: cine vede lucrarea și cine poate deschide ──
  for (const [c, pd] of [['owner', true], ['mp', true], ['rte', true], ['rts', true], ['sef', true], ['viewer', false]]) {
    const x = await lista(db, U[c], 1)
    cere(x.r?.ok === true && x.r.poate_deschide === pd && x.r.deschise === 0, `lista lucrării 1 ca ${c}: vede, poate_deschide = ${pd} (${j(x)})`)
  }
  for (const c of ['restrans', 'fara', 'strain']) areRefuz(await lista(db, U[c], 1), 'TICHET_FARA_DREPT', `lista lucrării 1 ca ${c}`)
  cere((await lista(db, U.restrans, 2)).r?.poate_deschide === false, 'contul restrâns vede lucrarea 2, fără rol pe ea: nu poate deschide')
  cere((await lista(db, null, 1, 'anon')).err === '42501' && (await lista(db, null, 1, 'service_role')).err === '42501', 'anon / service_role: fără EXECUTE')
  areRefuz(await lista(db, null, 1), 'TICHET_FARA_CONT', 'authenticated fără sub')
  areRefuz(await lista(db, U.owner, 999), 'TICHET_FARA_DREPT', 'lucrare inexistentă: același refuz ca fără drept')

  // ── 2. deschiderea ──
  const f0 = await FOTO(db)
  for (const [c, p] of [['viewer', 1], ['restrans', 1], ['restrans', 4], ['fara', 3], ['strain', 1], ['strain', 2], ['owner', 999]])
    areRefuz(await deschide(db, U[c], randomUUID(), D({ proiect_id: p })), 'TICHET_FARA_DREPT', `deschidere ca ${c} pe lucrarea ${p}`)
  areRefuz(await deschide(db, null, randomUUID(), D()), 'TICHET_FARA_CONT', 'deschidere fără cont')
  cere((await deschide(db, null, randomUUID(), D(), 'anon')).err === '42501', 'deschidere ca anon: fără EXECUTE')
  const invalide = [
    ['titlu gol', { titlu: '' }], ['titlu cu două spații', { titlu: 'Drum  blocat' }], ['titlu cu spațiu la capăt', { titlu: 'Drum ' }],
    ['titlu de 121 de caractere', { titlu: 'x'.repeat(121) }], ['titlu cu rând nou', { titlu: 'a\nb' }], ['tip necunoscut', { tip: 'incendiu' }],
    ['urgență necunoscută', { urgenta: 'mare' }], ['termen inexistent', { termen: '2027-02-30' }], ['termen în alt format', { termen: '01.02.2027' }],
    ['termen număr', { termen: 20270201 }], ['tronson text', { tronson_id: '1' }], ['tronson zecimal', { tronson_id: 1.5 }],
    ['responsabil negativ', { responsabil_employee_id: -1 }], ['descriere doar spații', { descriere: '   ' }], ['descriere de 4.001 caractere', { descriere: 'y'.repeat(4001) }],
    ['proiect text', { proiect_id: '1' }]]
  for (const [m, o] of invalide) areRefuz(await deschide(db, U.owner, randomUUID(), D(o)), 'TICHET_CAMP_INVALID', `deschidere: ${m}`)
  areRefuz(await deschide(db, U.owner, randomUUID(), { ...D(), x: 1 }), 'TICHET_CERERE_INVALIDA', 'deschidere: câmp necunoscut')
  areRefuz(await deschide(db, U.owner, randomUUID(), { ...D(), stare: 'inchis' }), 'TICHET_CERERE_INVALIDA', 'deschidere: starea nu se trimite')
  const { titlu: _t, ...faraTitlu } = D()
  areRefuz(await deschide(db, U.owner, randomUUID(), faraTitlu), 'TICHET_CERERE_INVALIDA', 'deschidere fără titlu')
  areRefuz(await deschide(db, U.owner, randomUUID(), D({ tronson_id: 3 })), 'TICHET_TRONSON', 'deschidere cu tronsonul altei lucrări')
  areRefuz(await deschide(db, U.owner, randomUUID(), D({ tronson_id: 77 })), 'TICHET_TRONSON', 'deschidere cu un tronson inexistent')
  areRefuz(await deschide(db, U.owner, randomUUID(), D({ responsabil_employee_id: 29 })), 'TICHET_RESPONSABIL', 'responsabil inactiv')
  areRefuz(await deschide(db, U.owner, randomUUID(), D({ responsabil_employee_id: 9999 })), 'TICHET_RESPONSABIL', 'responsabil inexistent')
  cere(await FOTO(db) === f0, 'toate refuzurile deschiderii: nimic scris')

  const k1 = randomUUID()
  const d1 = D({ tronson_id: 1, responsabil_employee_id: 15, termen: '2027-02-01', descriere: 'Apa pe drum.\nNu trec utilajele.' })
  const o1 = bun(await deschide(db, U.owner, k1, d1), 'owner deschide t1')
  const t1 = o1.id
  cere(o1.versiune === 1 && o1.duplicat === false, 'prima deschidere: versiunea 1, nu e duplicat')
  const o1b = bun(await deschide(db, U.owner, k1, Object.fromEntries(Object.entries(d1).reverse())), 'retrimitere cu cheile în altă ordine')
  cere(o1b.id === t1 && o1b.duplicat === true, 'retrimiterea (aceeași cerere, altă ordine a cheilor): același tichet, duplicat')
  const f1 = await FOTO(db)
  areRefuz(await deschide(db, U.owner, k1, { ...d1, titlu: 'Alt titlu' }), 'TICHET_CHEIE_FOLOSITA', 'aceeași cheie, altă cerere')
  areRefuz(await deschide(db, U.mp, k1, d1), 'TICHET_CHEIE_FOLOSITA', 'aceeași cheie, alt cont')
  cere(await FOTO(db) === f1, 'cheia folosită: nimic scris')
  const r1 = await q1(db, 'SELECT * FROM public.executie_tichete WHERE id = $1', [t1])
  cere(r1.deschis_de === U.owner && r1.modificat_de === U.owner && r1.stare === 'deschis' && Number(r1.tronson_id) === 1,
    'rândul t1: deschis de owner (din cont), starea deschis, tronsonul 1')
  const ids = {}
  for (const c of ['mp', 'rte', 'rts', 'sef']) {
    const x = bun(await deschide(db, U[c], randomUUID(), D({ tip: 'lipsa_material', titlu: `Lipsă material ${c}`, urgenta: 'normala' })), `${c} deschide pe lucrarea lui`)
    ids[c] = x.id
  }
  const t2 = ids.mp, t3 = ids.rte

  // ── 3. cine gestionează ──
  // t1: deschis de owner, responsabil = angajatul 15 (viewer); t2: deschis de MP; t3: deschis de RTE
  const f2 = await FOTO(db)
  areRefuz(await modifica(db, U.rte, t2, 1, { urgenta: 'urgenta' }), 'TICHET_FARA_DREPT', 'RTE pe tichetul MP-ului (nu l-a deschis, nu e responsabil, nu e MP)')
  areRefuz(await modifica(db, U.sef, t1, 1, { urgenta: 'normala' }), 'TICHET_FARA_DREPT', 'șeful de șantier pe tichetul owner-ului')
  areRefuz(await inchide(db, U.rts, t3, 1, 'x'), 'TICHET_FARA_DREPT', 'RTS închide tichetul RTE-ului')
  areRefuz(await modifica(db, U.viewer, t2, 1, { urgenta: 'urgenta' }), 'TICHET_FARA_DREPT', 'viewer pe un tichet unde nu e responsabil')
  areRefuz(await modifica(db, U.fara, t1, 1, { urgenta: 'normala' }), 'TICHET_NEGASIT', 'cont fără drept pe lucrare: TICHET_NEGASIT')
  areRefuz(await modifica(db, U.strain, t1, 1, { urgenta: 'normala' }), 'TICHET_NEGASIT', 'cont restrâns pe altă lucrare: TICHET_NEGASIT')
  areRefuz(await modifica(db, U.owner, 987654, 1, { urgenta: 'normala' }), 'TICHET_NEGASIT', 'tichet inexistent: TICHET_NEGASIT')
  cere(await FOTO(db) === f2, 'refuzurile gestiunii: nimic scris')
  let x = bun(await modifica(db, U.viewer, t1, 1, { stare: 'in_lucru' }), 'responsabilul (viewer) pune t1 în lucru')
  cere(x.versiune === 2 && x.neschimbat === false, 'versiunea 2 după schimbarea stării')
  x = bun(await modifica(db, U.mp, t1, 2, { urgenta: 'urgenta', titlu: 'Drum inundat la km 3' }), 'MP-ul modifică tichetul owner-ului')
  cere(x.versiune === 3, 'versiunea 3')
  bun(await modifica(db, U.rte, t3, 1, { termen: '2027-03-01' }), 'RTE își modifică tichetul')
  bun(await modifica(db, U.owner, t3, 2, { termen: null }), 'owner-ul modifică orice tichet (termen șters)')
  x = bun(await modifica(db, U.owner, t1, 3, { urgenta: 'urgenta' }), 'cerere fără nicio schimbare')
  cere(x.neschimbat === true && x.versiune === 3, 'cererea fără schimbare: neschimbat, versiunea rămâne 3')
  const f3 = await FOTO(db)
  areRefuz(await modifica(db, U.owner, t1, 2, { urgenta: 'normala' }), 'TICHET_VERSIUNE', 'versiune veche (CAS)')
  areRefuz(await modifica(db, U.owner, t1, 3, { stare: 'inchis' }), 'TICHET_CAMP_INVALID', 'închiderea prin modificare')
  areRefuz(await modifica(db, U.owner, t1, 3, {}), 'TICHET_CERERE_INVALIDA', 'modificare goală')
  areRefuz(await modifica(db, U.owner, t1, 3, { proiect_id: 2 }), 'TICHET_CERERE_INVALIDA', 'mutarea pe altă lucrare')
  areRefuz(await modifica(db, U.owner, t1, 3, { tronson_id: 3 }), 'TICHET_TRONSON', 'tronsonul altei lucrări la modificare')
  areRefuz(await modifica(db, U.owner, t1, 3, { responsabil_employee_id: 29 }), 'TICHET_RESPONSABIL', 'responsabil inactiv la modificare')
  cere(await FOTO(db) === f3, 'refuzurile modificării: nimic scris')

  // ── 4. închiderea / redeschiderea ──
  areRefuz(await inchide(db, U.owner, t1, 3, null), 'TICHET_INCHIDERE_FARA_DOVADA', 'închidere fără explicație și fără dovadă')
  areRefuz(await inchide(db, U.owner, t1, 3, ' \n\t '), 'TICHET_INCHIDERE_FARA_DOVADA', 'închidere cu explicație din spații')
  areRefuz(await inchide(db, U.owner, t1, 3, 'z'.repeat(2001)), 'TICHET_CAMP_INVALID', 'explicație de 2.001 caractere')
  cere(await FOTO(db) === f3, 'refuzurile închiderii: nimic scris')
  x = bun(await inchide(db, U.viewer, t1, 3, '  Apa s-a retras, drumul e liber.  '), 'responsabilul închide t1 cu explicație')
  const r1i = await q1(db, 'SELECT * FROM public.executie_tichete WHERE id = $1', [t1])
  cere(x.versiune === 4 && r1i.stare === 'inchis' && r1i.inchis_de === U.viewer && r1i.inchis_la && r1i.inchidere_explicatie === 'Apa s-a retras, drumul e liber.'
       && r1i.inchidere_dovezi === 0, 'închis: cine / când de la server, explicația curățată, 0 dovezi: ' + j(r1i))
  areRefuz(await modifica(db, U.owner, t1, 4, { urgenta: 'normala' }), 'TICHET_INCHIS', 'un tichet închis nu se modifică')
  areRefuz(await inchide(db, U.owner, t1, 4, 'iar'), 'TICHET_INCHIS', 'un tichet închis nu se mai închide')
  areRefuz(await redeschide(db, U.owner, t1, 4, '  '), 'TICHET_REDESCHIDERE_FARA_MOTIV', 'redeschidere fără motiv')
  areRefuz(await redeschide(db, U.owner, t2, 1, 'motiv'), 'TICHET_NU_E_INCHIS', 'redeschiderea unui tichet deschis')
  areRefuz(await redeschide(db, U.sef, t1, 4, 'motiv'), 'TICHET_FARA_DREPT', 'redeschidere de către cine nu gestionează')
  x = bun(await redeschide(db, U.owner, t1, 4, 'A plouat iar.'), 'owner redeschide t1')
  const r1r = await q1(db, 'SELECT * FROM public.executie_tichete WHERE id = $1', [t1])
  cere(x.versiune === 5 && r1r.stare === 'deschis' && r1r.nr_redeschideri === 1 && r1r.redeschidere_motiv === 'A plouat iar.' && r1r.inchis_de === null
       && r1r.inchidere_explicatie === null && r1r.inchidere_dovezi === null, 'redeschis: deschis, 1 redeschidere, motivul, închiderea ștearsă de pe rând: ' + j(r1r))

  // ── 5. comentariile ──
  const kc = randomUUID()
  x = bun(await comenteaza(db, U.viewer, t1, kc, ' Am trecut pe acolo azi. '), 'viewer comentează')
  cere(x.duplicat === false, 'comentariu nou')
  cere((await comenteaza(db, U.viewer, t1, kc, 'Am trecut pe acolo azi.')).r?.duplicat === true, 'retrimiterea comentariului: duplicat')
  areRefuz(await comenteaza(db, U.viewer, t1, kc, 'Alt text'), 'TICHET_CHEIE_FOLOSITA', 'aceeași cheie, alt text')
  areRefuz(await comenteaza(db, U.owner, t1, kc, 'Am trecut pe acolo azi.'), 'TICHET_CHEIE_FOLOSITA', 'aceeași cheie, alt autor')
  areRefuz(await comenteaza(db, U.viewer, t2, kc, 'Am trecut pe acolo azi.'), 'TICHET_CHEIE_FOLOSITA', 'aceeași cheie, alt tichet')
  areRefuz(await comenteaza(db, U.fara, t1, randomUUID(), 'x'), 'TICHET_NEGASIT', 'comentariu fără drept')
  areRefuz(await comenteaza(db, U.viewer, t1, randomUUID(), '   '), 'TICHET_CAMP_INVALID', 'comentariu gol')
  areRefuz(await comenteaza(db, U.viewer, t1, randomUUID(), 'c'.repeat(2001)), 'TICHET_CAMP_INVALID', 'comentariu de 2.001 caractere')
  areRefuz(await comenteaza(db, U.viewer, t1, randomUUID(), 'a' + String.fromCharCode(7) + 'b'), 'TICHET_CAMP_INVALID', 'comentariu cu caracter de control')
  bun(await comenteaza(db, U.sef, t1, randomUUID(), 'Linia 1\nLinia 2'), 'comentariu pe mai multe rânduri')
  const rc = await q1(db, 'SELECT autor, text FROM public.executie_tichete_comentarii WHERE cheie = $1', [kc])
  cere(rc.autor === U.viewer && rc.text === 'Am trecut pe acolo azi.', 'comentariul: autorul din cont, textul curățat')

  // ── 6. Storage + atașamentele ──
  const cale = (p, t, ext = 'jpg') => `${p}/${t}/${randomUUID()}.${ext}`
  const JPG = n => ({ mimetype: 'image/jpeg', size: n }), PDF = n => ({ mimetype: 'application/pdf', size: n })
  const cV = cale(1, t1)
  let s = await incarca(db, U.viewer, cV, JPG(5000))
  cere(!s.err && s.n === 1, 'viewer încarcă o poză în dosarul t1 (politica Storage): ' + j(s))
  for (const [m, u, c, o] of [
    ['cont fără drept', U.fara, cale(1, t1), {}], ['cont restrâns pe altă lucrare', U.strain, cale(1, t1), {}],
    ['proprietar fals', U.viewer, cale(1, t1), { owner: U.owner }], ['tichet inexistent', U.owner, cale(1, 987654), {}],
    ['tichetul în altă lucrare', U.owner, cale(2, t1), {}], ['cale fără uuid', U.owner, `1/${t1}/poza.jpg`, {}], ['extensie png', U.owner, cale(1, t1, 'png'), {}],
    ['subdosar', U.owner, `1/${t1}/x/${randomUUID()}.jpg`, {}], ['anon', null, cale(1, t1), { rol: 'anon', owner: null }]]) {
    s = await incarca(db, u, c, JPG(10), o)
    cere(s.err === '42501', `încărcare refuzată: ${m} (${s.err || 'TRECE'})`)
  }
  // straturile RESTRICTIVE peste politica largă a altui modul: fără drept = 0 fișiere ale tichetelor, dar bucket-urile altora rămân
  await caSuper(db, `INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('alt-bucket', 'x/1.jpg', '${U.fara}')`)
  const nr = async (u, rol = 'authenticated', b = 'executie-tichete') => (await caRol(db, rol, u, 'SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = $1', [b])).rows?.[0]?.n
  cere(await nr(U.fara) === 0 && await nr(U.strain) === 0 && await nr(null, 'anon') === 0, 'fișierele tichetelor: 0 pentru cont fără drept / restrâns / anon (peste politica largă)')
  cere(await nr(U.viewer) === 1 && await nr(U.owner) === 1 && await nr(U.mp) === 1, 'fișierele tichetelor: vizibile celor care văd tichetul')
  cere(await nr(U.fara, 'authenticated', 'alt-bucket') === 1, 'straturile tichetelor nu ating alte bucket-uri (politica largă a altui modul funcționează acolo)')
  s = await caRol(db, 'authenticated', U.viewer, "UPDATE storage.objects SET name = name || 'x' WHERE bucket_id = 'executie-tichete'")
  cere(!s.err && s.n === 0, 'modificarea unui fișier al tichetelor din client: 0 rânduri')
  s = await caRol(db, 'authenticated', U.viewer, "SELECT set_config('storage.allow_delete_query', 'true', true); DELETE FROM storage.objects WHERE bucket_id = 'executie-tichete'")
  cere(await nr(U.owner) === 1, 'ștergerea unui fișier al tichetelor din client: nimic șters')
  // atașarea
  const f6 = await FOTO(db)
  areRefuz(await ataseaza(db, U.owner, t1, cV, 'poza.jpg', 'poza'), 'TICHET_FISIER_ALTCUIVA', 'atașarea fișierului încărcat de altcineva')
  areRefuz(await ataseaza(db, U.viewer, t1, cale(1, t1), 'poza.jpg', 'poza'), 'TICHET_FISIER_LIPSA', 'fișier neîncărcat')
  areRefuz(await ataseaza(db, U.viewer, t2, cV, 'poza.jpg', 'poza'), 'TICHET_CALE', 'calea altui tichet')
  areRefuz(await ataseaza(db, U.viewer, t1, `1/${t1}/poza.jpg`, 'poza.jpg', 'poza'), 'TICHET_CALE', 'cale în altă formă')
  areRefuz(await ataseaza(db, U.viewer, t1, cV, 'poza.jpg', 'coperta'), 'TICHET_CERERE_INVALIDA', 'rol necunoscut')
  areRefuz(await ataseaza(db, U.fara, t1, cV, 'poza.jpg', 'poza'), 'TICHET_NEGASIT', 'atașare fără drept')
  for (const [m, meta, ext, cod] of [['PDF sub extensia jpg', PDF(100), 'jpg', 'TICHET_FISIER_TIP'], ['JPEG sub extensia pdf', JPG(100), 'pdf', 'TICHET_FISIER_TIP'],
    ['fără tip', { size: 100 }, 'jpg', 'TICHET_FISIER_TIP'], ['PNG', { mimetype: 'image/png', size: 100 }, 'jpg', 'TICHET_FISIER_TIP'],
    ['gol', JPG(0), 'jpg', 'TICHET_FISIER_MARIME'], ['peste 10 MB', JPG(10485761), 'jpg', 'TICHET_FISIER_MARIME'], ['mărime text', { mimetype: 'image/jpeg', size: 'mult' }, 'jpg', 'TICHET_FISIER_MARIME']]) {
    const c = cale(1, t1, ext)
    await caSuper(db, `INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES ('executie-tichete', '${c}', '${U.viewer}', '${JSON.stringify(meta)}'::jsonb)`)
    areRefuz(await ataseaza(db, U.viewer, t1, c, 'f.' + ext, 'poza'), cod, `atașare: ${m}`)
  }
  const nAt0 = await val(db, 'SELECT count(*)::int FROM public.executie_tichete_atasamente')
  cere(nAt0 === 0, 'refuzurile atașării: niciun atașament scris')
  x = bun(await ataseaza(db, U.viewer, t1, cV, 'Poză' + String.fromCharCode(1) + '   drum.jpg', 'poza'), 'viewer atașează poza încărcată')
  const at1 = await q1(db, 'SELECT * FROM public.executie_tichete_atasamente WHERE id = $1', [x.id])
  cere(at1.tip_mime === 'image/jpeg' && Number(at1.marime) === 5000 && at1.nume_fisier === 'Poză drum.jpg' && at1.incarcat_de === U.viewer && at1.rol === 'poza',
    'atașamentul: tipul / mărimea din Storage, numele curățat, autorul din cont: ' + j(at1))
  cere((await ataseaza(db, U.viewer, t1, cV, 'alt nume.jpg', 'poza')).r?.duplicat === true, 'retrimiterea atașării (aceeași cale): duplicat')
  areRefuz(await ataseaza(db, U.viewer, t1, cV, 'poza.jpg', 'dovada'), 'TICHET_CHEIE_FOLOSITA', 'aceeași cale cu alt rol')
  const cLung = cale(1, t1, 'pdf')
  cere(!(await incarca(db, U.owner, cLung, PDF(2048))).err, 'owner încarcă un PDF')
  x = bun(await ataseaza(db, U.owner, t1, cLung, 'n'.repeat(300), 'poza'), 'numele de 300 de caractere')
  cere((await val(db, 'SELECT char_length(nume_fisier) FROM public.executie_tichete_atasamente WHERE id = $1', [x.id])) === 200, 'numele fișierului tăiat la 200')
  const cGol = cale(1, t1, 'pdf'); await incarca(db, U.owner, cGol, PDF(10))
  cere((await val(db, 'SELECT nume_fisier FROM public.executie_tichete_atasamente WHERE id = $1', [bun(await ataseaza(db, U.owner, t1, cGol, '  ', 'poza'), 'nume gol').id])) === 'fisier',
    'numele gol devine „fisier”')
  // închiderea DOAR cu dovada (fără explicație)
  const vT1 = Number(await val(db, 'SELECT versiune FROM public.executie_tichete WHERE id = $1', [t1]))
  areRefuz(await inchide(db, U.owner, t1, vT1, null), 'TICHET_INCHIDERE_FARA_DOVADA', 'pozele obișnuite (rol poza) nu sunt dovadă')
  const cD = cale(1, t1); await incarca(db, U.mp, cD, JPG(700))
  bun(await ataseaza(db, U.mp, t1, cD, 'dovada.jpg', 'dovada'), 'MP atașează dovada')
  x = bun(await inchide(db, U.mp, t1, vT1, ''), 'MP închide t1 doar cu dovada')
  const r1d = await q1(db, 'SELECT * FROM public.executie_tichete WHERE id = $1', [t1])
  cere(r1d.stare === 'inchis' && r1d.inchidere_dovezi === 1 && r1d.inchidere_explicatie === null && r1d.inchis_de === U.mp, 'închis cu o dovadă, fără explicație: ' + j(r1d))
  bun(await comenteaza(db, U.rts, t1, randomUUID(), 'Confirm, drum liber.'), 'comentariu pe un tichet închis')

  // ── 7. istoricul și detaliile ──
  const ist = (await q1(db, `SELECT array_agg(actiune ORDER BY id) AS a, array_agg(autor::text ORDER BY id) AS u, bool_and(autor IS NOT NULL) AS ok
    FROM public.executie_tichete_istoric WHERE tichet_id = $1`, [t1]))
  cere(JSON.stringify(ist.a) === JSON.stringify(['deschis', 'stare', 'modificat', 'inchis', 'redeschis', 'atasament', 'atasament', 'atasament', 'atasament', 'inchis']),
    'istoricul t1, în ordine: ' + JSON.stringify(ist.a))
  cere(ist.u[0] === U.owner && ist.u[1] === U.viewer && ist.u[2] === U.mp && ist.u[3] === U.viewer && ist.u[4] === U.owner && ist.u[9] === U.mp, 'istoricul: autorul fiecărei schimbări = contul')
  const h2 = await val(db, `SELECT detalii FROM public.executie_tichete_istoric WHERE tichet_id = $1 AND actiune = 'modificat'`, [t1])
  cere(h2.titlu?.[0] === 'Drum blocat la km 3' && h2.titlu?.[1] === 'Drum inundat la km 3' && Object.keys(h2).length === 1,
    'istoricul modificării: titlul vechi → nou: ' + j(h2))
  const h4 = await val(db, `SELECT detalii FROM public.executie_tichete_istoric WHERE tichet_id = $1 AND actiune = 'redeschis'`, [t1])
  cere(h4.stare?.[1] === 'deschis' && h4.redeschidere_motiv?.[1] === 'A plouat iar.' && h4.inchidere_explicatie?.[0] === 'Apa s-a retras, drumul e liber.',
    'istoricul redeschiderii păstrează explicația închiderii și motivul: ' + j(h4))
  const dV = await detalii(db, U.viewer, t1)
  cere(dV.r?.ok && dV.r.tichet.stare === 'inchis' && dV.r.tichet.inchis_de_nume === 'MP_T' && dV.r.tichet.responsabil_nume === 'ANGAJAT_15' && dV.r.tichet.tronson_cod === 'T1'
       && dV.r.comentarii_total === 3 && dV.r.atasamente_total === 4 && dV.r.istoric_total === 10 && dV.r.tichet.poate_gestiona === true
       && dV.r.atasamente.every(a => a.cale && a.incarcat_de_nume), 'detaliile ca viewer (responsabil): numele, totalurile, căile: ' + j(dV.r?.tichet))
  cere((await detalii(db, U.sef, t1)).r?.tichet.poate_gestiona === false, 'detaliile ca șef de șantier: nu gestionează t1')
  areRefuz(await detalii(db, U.fara, t1), 'TICHET_NEGASIT', 'detalii fără drept')
  areRefuz(await detalii(db, U.owner, 987654), 'TICHET_NEGASIT', 'detalii: tichet inexistent')

  // ── 8. lista: ordinea, câmpurile, televizorul ──
  bun(await modifica(db, U.sef, ids.sef, 1, { urgenta: 'urgenta', termen: '2027-01-20' }), 'șeful face urgent tichetul lui')
  const L1 = (await lista(db, U.mp, 1)).r
  const ord = L1.tichete.map(t => t.id)
  cere(L1.deschise === 4 && L1.inchise_total === 1 && L1.tichete.length === 5 && ord[0] === ids.sef && ord[4] === t1, 'lista: urgentele întâi, închisele la coadă: ' + JSON.stringify(L1.tichete.map(t => [t.id, t.urgenta, t.stare])))
  const e1 = L1.tichete.find(t => t.id === t1)
  cere(e1.poate_gestiona === true && e1.nr_comentarii === 3 && e1.nr_atasamente === 4 && e1.deschis_de_nume === 'OWNER_T' && /^\d{4}-\d{2}-\d{2}$/.test(L1.azi),
    'lista: drepturile, numărătorile, numele, „azi”: ' + j(e1))
  const tvV = await caRol(db, 'authenticated', U.viewer, "SELECT id, titlu FROM public.executie_tichete WHERE proiect_id = 1 AND urgenta = 'urgenta' AND stare <> 'inchis' ORDER BY id")
  cere(tvV.rows?.length === 1 && tvV.rows[0].titlu === `Lipsă material sef`, 'televizorul (citire directă, RLS): urgentele deschise ale lucrării, doar titlul')
  const tvF = await caRol(db, 'authenticated', U.fara, 'SELECT count(*)::int AS n FROM public.executie_tichete')
  cere(tvF.rows?.[0]?.n === 0, 'televizorul fără drept: 0 tichete')
  cere((await caRol(db, 'anon', null, 'SELECT count(*) FROM public.executie_tichete')).err === '42501', 'anon: fără SELECT pe tichete')
  const tvS = await caRol(db, 'authenticated', U.strain, 'SELECT count(*)::int AS n FROM public.executie_tichete_istoric')
  cere(tvS.rows?.[0]?.n === 0, 'istoricul prin RLS: contul restrâns pe lucrarea 2 nu vede lucrarea 1')

  // ── 9. scrierile directe ──
  for (const rol of ['authenticated', 'anon', 'service_role']) {
    for (const t of ['executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric']) {
      const y = await caRol(db, rol, U.owner, `DELETE FROM public.${t}`)
      cere(y.err === '42501', `${rol}: DELETE direct pe ${t} refuzat (${y.err})`)
    }
    const y = await caRol(db, rol, U.owner, `UPDATE public.executie_tichete SET titlu = 'x'`)
    cere(y.err === '42501', `${rol}: UPDATE direct refuzat`)
    const z = await caRol(db, rol, U.owner, `INSERT INTO public.executie_tichete (proiect_id, tip, titlu, urgenta, deschis_de, cheie, amprenta, modificat_de) VALUES (1, 'altul', 'x', 'normala', '${U.owner}', gen_random_uuid(), md5('x'), '${U.owner}')`)
    cere(z.err === '42501', `${rol}: INSERT direct refuzat`)
  }
  // operatorul: fără cont nu scrie; cu cont, trigger-ele păstrează regulile (stările, identitatea, doar adăugare)
  let y = await caOperator(db, null, `UPDATE public.executie_tichete SET titlu = 'x' WHERE id = ${t2}`)
  cere(y.hint === 'TICHET_FARA_CONT', 'operatorul fără cont: UPDATE refuzat de trigger')
  y = await caOperator(db, U.owner, `UPDATE public.executie_tichete SET stare = 'inchis' WHERE id = ${t2}`)
  cere(y.hint === 'TICHET_INCHIDERE_FARA_DOVADA', 'operatorul: închidere fără dovadă refuzată de trigger (' + (y.hint || y.err) + ')')
  y = await caOperator(db, U.owner, `UPDATE public.executie_tichete SET deschis_de = '${U.fara}' WHERE id = ${t2}`)
  cere(y.hint === 'TICHET_IDENTITATE', 'operatorul: autorul deschiderii nu se schimbă')
  y = await caOperator(db, U.owner, `UPDATE public.executie_tichete SET stare = 'in_lucru' WHERE id = ${t1}`)
  cere(y.hint === 'TICHET_REDESCHIDERE_FARA_MOTIV', 'operatorul: un tichet închis nu trece direct în lucru')
  y = await caOperator(db, U.owner, `INSERT INTO public.executie_tichete (proiect_id, tip, titlu, urgenta, stare, deschis_de, cheie, amprenta, modificat_de, inchis_de, inchis_la, inchidere_dovezi, inchidere_explicatie)
    VALUES (1, 'altul', 'x', 'normala', 'inchis', '${U.owner}', gen_random_uuid(), md5('x'), '${U.owner}', '${U.owner}', now(), 0, 'x')`)
  cere(y.hint === 'TICHET_STARE_INVALIDA', 'operatorul: un tichet nou nu pornește închis')
  y = await caOperator(db, U.owner, `INSERT INTO public.executie_tichete (proiect_id, tip, titlu, urgenta, deschis_de, cheie, amprenta, modificat_de) VALUES (1, 'altul', 'x', 'normala', '${U.fara}', gen_random_uuid(), md5('x'), '${U.fara}')`)
  cere(!y.err && (await val(db, `SELECT deschis_de::text FROM public.executie_tichete WHERE titlu = 'x'`)) === U.owner, 'operatorul cu cont: autorul pus de trigger (nu din cerere)')
  for (const t of ['executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric']) {
    y = await caOperator(db, U.owner, `DELETE FROM public.${t}`)
    const w = await caOperator(db, U.owner, `TRUNCATE public.${t} CASCADE`)
    cere(y.hint === 'TICHET_IMUABIL' && w.hint === 'TICHET_IMUABIL', `${t}: DELETE / TRUNCATE refuzate și pentru operator`)
  }
  y = await caOperator(db, U.owner, `UPDATE public.executie_tichete_comentarii SET text = 'altul'`)
  cere(y.hint === 'TICHET_IMUABIL', 'comentariile: UPDATE refuzat și pentru operator')

  // ── 10. lista mare: peste 1.000 deschise = refuz vizibil; ultimele 100 închise ──
  await caOperator(db, U.owner, `INSERT INTO public.executie_tichete (proiect_id, tip, titlu, urgenta, deschis_de, cheie, amprenta, modificat_de)
    SELECT 4, 'altul', 'Tichet ' || g, 'normala', '${U.owner}', gen_random_uuid(), md5(g::text), '${U.owner}' FROM generate_series(1, 1001) g`)
  areRefuz(await lista(db, U.owner, 4), 'TICHET_PREA_MULTE', '1.001 tichete deschise: refuz vizibil (nu o listă tăiată)')
  await caOperator(db, U.owner, `UPDATE public.executie_tichete SET stare = 'inchis', inchidere_explicatie = 'rezolvat', inchidere_dovezi = 0
    WHERE id IN (SELECT id FROM public.executie_tichete WHERE proiect_id = 4 ORDER BY id LIMIT 150)`)
  const L4 = (await lista(db, U.owner, 4)).r
  cere(L4?.deschise === 851 && L4.inchise_total === 150 && L4.inchise_afisate === 100 && L4.tichete.length === 951
       && L4.tichete.filter(t => t.stare === 'inchis').length === 100, 'lista mare: 851 deschise întregi + ultimele 100 închise din 150: ' + j(L4 && { d: L4.deschise, i: L4.inchise_total, n: L4.tichete.length }))
}

// ══ RULAREA ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const NR_FN = 26
const FUNCTII = `SELECT p.oid::regprocedure::text AS s, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
  AND (p.proname LIKE 'fn\\_executie\\_tichet%' OR p.proname LIKE 'trg\\_executie\\_tichet%') ORDER BY 1`
if (ruleaza('t0')) {
  console.log('t0 — aplicarea')
  const db = await bazaNoua()
  const lantMd5 = await db.query(`SELECT p.proname, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.proname IN ('fn_executie_nod_drept', 'fn_executie_proiect_permis',
    'fn_executie_acces_nerestrans', 'fn_executie_acces_nerestrans_cont', 'fn_executie_acces_lista', 'fn_executie_acces_lista_cont') ORDER BY 1`)
  ok(lantMd5.rows.length === 6 && lantMd5.rows.every(r => MIG.includes(`'${r.m}'`)), 'lanțul copiat din 20261209a are amprentele din migrare: ' + lantMd5.rows.map(r => r.proname + '=' + r.m).join(' '))
  const catInainte = await CATALOG(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runner-ului: refuz')
  await caSuper(db, `CREATE OR REPLACE FUNCTION public.fn_executie_acces_lista_cont(p_profile uuid, p_scriere boolean) RETURNS bigint[] LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT '{}'::bigint[] $f$`)
  ok(/lantul de drept \(inainte\)/.test(await eroare(aplicaMig(db)) || ''), 'lanțul de drept schimbat: refuz')
  await caSuper(db, bloc('fn_executie_acces_lista_cont').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  for (const [t, c] of [['executie_proiecte', 'rts_employee_id'], ['profiles', 'employee_id'], ['executie_tronsoane', 'cod'], ['employees', 'active']]) {
    await caSuper(db, `ALTER TABLE public.${t} RENAME COLUMN ${c} TO ${c}_x`)
    ok(new RegExp(`public\\.${t}\\.${c} lipseste`).test(await eroare(aplicaMig(db)) || ''), `coloană citită lipsă (${t}.${c}): refuz cu numele ei`)
    await caSuper(db, `ALTER TABLE public.${t} RENAME COLUMN ${c}_x TO ${c}`)
  }
  await caSuper(db, `ALTER TABLE storage.objects RENAME COLUMN metadata TO metadata_x`)
  ok(/storage\.objects\.metadata lipseste/.test(await eroare(aplicaMig(db)) || ''), 'coloana metadata lipsă pe storage.objects: refuz')
  await caSuper(db, `ALTER TABLE storage.objects RENAME COLUMN metadata_x TO metadata`)
  await caSuper(db, `INSERT INTO storage.buckets (id, name) VALUES ('executie-tichete', 'executie-tichete')`)
  ok(/bucket-ul executie-tichete .* exista deja/.test(await eroare(aplicaMig(db)) || ''), 'bucket-ul există deja: refuz')
  await caSuper(db, `DELETE FROM storage.buckets WHERE id = 'executie-tichete'`.replace('DELETE', "SELECT set_config('storage.allow_delete_query', 'true', false); DELETE"))
  await caSuper(db, `ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY`)
  ok(/RLS-ul nu e activ pe storage\.objects/.test(await eroare(aplicaMig(db)) || ''), 'RLS oprit pe storage.objects: refuz')
  await caSuper(db, `ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; SELECT set_config('storage.allow_delete_query', '', false)`)
  ok(await CATALOG(db) === catInainte, 'refuzurile n-au lăsat nimic în catalog')
  const jr = await aplicaMig(db)
  ok(Array.isArray(jr), 'aplicarea cu marcajul runner-ului: OK')
  ok(/exista deja \(reaplicare\)/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare: refuz')
  const md5 = (await db.query(FUNCTII)).rows
  ok(md5.length === NR_FN, NR_FN + ' funcții')
  const lipsa = md5.filter(r => !REV.includes(`'${r.m}'`)), lipsaC = md5.filter(r => !CLONA.includes(`'${r.m}'`))
  ok(lipsa.length === 0, 'revenirea cere exact corpurile din migrare (md5 fără CR): ' + (lipsa.length ? lipsa.map(r => r.s + '=' + r.m).join(' ') : 'toate ' + NR_FN))
  ok(lipsaC.length === 0, 'proba pentru clonă (S0) cere aceleași corpuri: ' + (lipsaC.length ? lipsaC.map(r => r.s + '=' + r.m).join(' ') : 'toate ' + NR_FN))
  const felie = (t, a, b) => t.slice(t.indexOf(a), t.indexOf(b) + b.length)
  const STR = felie(MIG, '-- >>> STRUCTURA_20270401a', '-- <<< STRUCTURA_20270401a'), LNT = felie(MIG, '-- >>> LANT_DREPT_20270401a', '-- <<< LANT_DREPT_20270401a')
  ok(STR.length > 200 && REV.includes(STR) && LNT.length > 200 && REV.includes(LNT), 'blocurile STRUCTURA și LANT_DREPT sunt identice în migrare și în revenire')
  await db.exec(STR)
  const mS = await val(db, 'SELECT md5(pg_temp.structura_20270401a()) AS m')
  await db.exec('DROP FUNCTION pg_temp.structura_20270401a()')
  ok(MIG.split(`'${mS}'`).length === 2 && REV.split(`'${mS}'`).length === 2, 'amprenta structurii (migrare + revenire) = cea calculată: ' + mS)
  // totul în forma cerută de CLAUDE.md pct. 4: RLS pe tabele, funcțiile cu search_path fix, fără EXECUTE pentru anon
  ok(await val(db, `SELECT bool_and(p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT bool_or(has_function_privilege('anon', p.oid, 'EXECUTE'))
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE '%executie\\_tichet%'`) === true, 'toate funcțiile: search_path fix, fără EXECUTE pentru anon')
  db.close()
  // un drept strecurat înaintea postcondițiilor = refuz (amprenta), și fără amprentă (verificarea drepturilor)
  {
    const db2 = await bazaNoua()
    const mGo = MIG.replace('-- ── 10. Postconditii', 'GRANT SELECT ON public.executie_tichete_istoric TO anon;\n-- ── 10. Postconditii')
    ok(mGo !== MIG && /20270401a post: structura tichetelor difera/.test(await eroare(aplicaMig(db2, mGo)) || ''), 'aplicare cu SELECT pentru anon: refuz în postcondiție (amprenta)')
    db2.close()
    const db3 = await bazaNoua()
    const fara = mGo.replace(/IF md5\(s\) IS DISTINCT FROM '[0-9a-f]{32}' THEN/, 'IF false THEN')
    ok(fara !== mGo && /20270401a post: tabelul executie_tichete_istoric nu are/.test(await eroare(aplicaMig(db3, fara)) || ''), 'aplicare cu SELECT pentru anon, fără amprentă: refuz în verificarea drepturilor')
    db3.close()
  }
  // quote_all_identifiers al sesiunii nu schimbă amprenta
  {
    const db4 = await bazaNoua()
    await db4.exec('SET quote_all_identifiers = on')
    let pas = 'aplicare'
    try { await aplicaMig(db4); pas = 'revenire'; await revino(db4); pas = 're-aplicare'; await aplicaMig(db4); pas = 'gata' } catch (e) { pas += ': ' + e.message.slice(0, 160) }
    ok(pas === 'gata', 'sesiune cu quote_all_identifiers = on: aplicare → revenire → re-aplicare trec (' + pas + ')')
    db4.close()
  }
}
if (ruleaza('t1')) {
  console.log('t1 — comportamentul')
  const db = await bazaNoua(); await aplicaMig(db)
  const t = Date.now()
  const ab = await verifica(db)
  ok(ab.length === 0 && nrVerificari > 150, `comportamentul (${nrVerificari} verificări, ${Math.round((Date.now() - t) / 1000)} s): ` + (ab.length ? ab.join(' | ') : 'toate trec'))
  db.close()
}
if (ruleaza('t4')) {
  console.log('t4 — revenirea')
  const db = await bazaNoua()
  const cat0 = await CATALOG(db)
  ok(/tabelele tichetelor lipsesc/.test(await eroare(revino(db)) || ''), 'revenire fără migrare: refuz')
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenire fără marcaj: refuz')
  const catAplicat = await CATALOG(db)
  // un corp de funcție schimbat (aceleași proprietăți): refuz prin amprenta corpului
  const corp = await val(db, `SELECT pg_get_functiondef('public.fn_executie_tichet_curata(text)'::regprocedure)`)
  await caSuper(db, corp.replace("SELECT nullif", "SELECT  nullif"))
  ok(/functia public\.fn_executie_tichet_curata\(text\) nu e cea pusa/.test(await eroare(revino(db)) || ''), 'revenire cu o funcție schimbată: refuz')
  await caSuper(db, corp)
  ok(await CATALOG(db) === catAplicat, 'corpul pus la loc')
  for (const [nume, strica, repara] of [
    ['un trigger dezactivat', 'ALTER TABLE public.executie_tichete DISABLE TRIGGER executie_tichete_garda', 'ALTER TABLE public.executie_tichete ENABLE TRIGGER executie_tichete_garda'],
    ['o politică extinsă la anon', 'ALTER POLICY executie_tichete_citire ON public.executie_tichete TO authenticated, anon', 'ALTER POLICY executie_tichete_citire ON public.executie_tichete TO authenticated'],
    ['RLS oprit pe istoric', 'ALTER TABLE public.executie_tichete_istoric DISABLE ROW LEVEL SECURITY', 'ALTER TABLE public.executie_tichete_istoric ENABLE ROW LEVEL SECURITY'],
    ['INSERT acordat pe comentarii', 'GRANT INSERT ON public.executie_tichete_comentarii TO authenticated', 'REVOKE INSERT ON public.executie_tichete_comentarii FROM authenticated'],
    ['drept pe o secvență', 'GRANT USAGE ON SEQUENCE public.executie_tichete_id_seq TO anon', 'REVOKE USAGE ON SEQUENCE public.executie_tichete_id_seq FROM anon'],
    ['o funcție internă făcută DEFINER', 'ALTER FUNCTION public.fn_executie_tichet_valideaza(jsonb, boolean) SECURITY DEFINER', 'ALTER FUNCTION public.fn_executie_tichet_valideaza(jsonb, boolean) SECURITY INVOKER'],
    ['EXECUTE pe nucleu pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_executie_tichet_blocheaza(bigint, bigint) TO authenticated', 'REVOKE EXECUTE ON FUNCTION public.fn_executie_tichet_blocheaza(bigint, bigint) FROM authenticated'],
    ['lock_timeout scos de pe deschidere', 'ALTER FUNCTION public.fn_executie_tichet_deschide(uuid, jsonb) RESET lock_timeout', "ALTER FUNCTION public.fn_executie_tichet_deschide(uuid, jsonb) SET lock_timeout = '2s'"],
    ['bucket-ul făcut public', 'UPDATE storage.buckets SET public = true WHERE id = \'executie-tichete\'', 'UPDATE storage.buckets SET public = false WHERE id = \'executie-tichete\''],
    ['politica Storage relaxată', 'ALTER POLICY executie_tichete_obiect_r_citire ON storage.objects USING (true)',
      "ALTER POLICY executie_tichete_obiect_r_citire ON storage.objects USING ((bucket_id IS DISTINCT FROM 'executie-tichete'::text) OR public.fn_executie_tichet_obiect_permis(name))"],
    ['o politică Storage în plus cu același prefix', "CREATE POLICY executie_tichete_obiect_x ON storage.objects FOR SELECT TO anon USING (bucket_id = 'executie-tichete')", 'DROP POLICY executie_tichete_obiect_x ON storage.objects'],
    ['o regulă pe istoric', 'CREATE RULE proba_fara_istoric AS ON INSERT TO public.executie_tichete_istoric DO INSTEAD NOTHING', 'DROP RULE proba_fara_istoric ON public.executie_tichete_istoric'],
    ['o coloană în plus', 'ALTER TABLE public.executie_tichete ADD COLUMN proba_x integer', 'ALTER TABLE public.executie_tichete DROP COLUMN proba_x'],
  ]) {
    await caSuper(db, strica)
    const cs = await CATALOG(db)
    const e = await eroare(revino(db)) || ''
    const neatins = (await CATALOG(db)) === cs
    await caSuper(db, repara)
    const reparat = (await CATALOG(db)) === catAplicat
    ok(/structura tichetelor nu e cea pusa de 20270401a/.test(e) && neatins && reparat, `revenire cu ${nume}: refuz, nimic șters${reparat ? '' : ', REPARAREA PROBEI INCOMPLETĂ'} (${e.slice(0, 90) || 'TRECE'})`)
  }
  // un fișier în bucket, fără niciun rând: refuz
  await caSuper(db, `INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('executie-tichete', '1/1/${randomUUID()}.jpg', '${U.owner}')`)
  ok(/exista tichete de santier/.test(await eroare(revino(db)) || ''), 'revenire cu un fișier rămas în bucket: refuz')
  await caSuper(db, "SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.objects WHERE bucket_id = 'executie-tichete'; SELECT set_config('storage.allow_delete_query', '', false)")
  await revino(db)
  ok(await CATALOG(db) === cat0, 'apply → revenire: catalogul identic cu cel dinainte (tabele, funcții, politici Storage, bucket)')
  await aplicaMig(db)
  const ab = await verifica(db)
  ok(ab.length === 0, 're-aplicare: același comportament ' + (ab.length ? ab.join(' | ') : ''))
  const f = await FOTO(db)
  ok(/exista tichete de santier/.test(await eroare(revino(db)) || ''), 'revenire cu tichete: refuz')
  ok(await FOTO(db) === f, 'refuzul revenirii: tichetele și fișierele neatinse')
  db.close()
}
if (ruleaza('t5')) {
  console.log('t5 — mutanți ai migrării')
  const MUT = [
    ['deschiderea fără rol pe lucrare', '    AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)\n         OR EXISTS (SELECT 1 FROM public.executie_proiecte e JOIN',
      '    AND (true\n         OR EXISTS (SELECT 1 FROM public.executie_proiecte e JOIN'],
    ['deschiderea fără dreptul de citire', '    AND coalesce(public.fn_executie_nod_drept(p_proiect, false), false)\n    AND (EXISTS', '    AND (EXISTS'],
    ['șeful de șantier scos dintre cei care deschid', ', e.rts_employee_id::bigint,\n                                                     e.sef_santier_employee_id::bigint)))', ', e.rts_employee_id::bigint)))'],
    ['gestiunea fără responsabil', '                                     AND (p.employee_id::bigint = t.responsabil_employee_id::bigint\n                                          OR p.employee_id::bigint = e.mp_employee_id::bigint))))))',
      '                                     AND (p.employee_id::bigint = e.mp_employee_id::bigint))))))'],
    ['gestiunea fără MP', '                                          OR p.employee_id::bigint = e.mp_employee_id::bigint))))))', '                                          OR false))))))'],
    ['gestiunea pentru oricine vede', '  IF public.fn_executie_tichet_poate_gestiona(p_tichet) IS NOT TRUE THEN', '  IF false THEN'],
    ['fără CAS pe versiune (blocarea și UPDATE-ul)', '  IF v_t.versiune IS DISTINCT FROM p_versiune THEN', '  IF false THEN',
      '   WHERE t.id = p_tichet AND t.versiune = p_versiune\n  RETURNING t.versiune INTO v_ver;', '   WHERE t.id = p_tichet\n  RETURNING t.versiune INTO v_ver;'],
    ['amprenta cererii ignorată', 'IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid OR v_t.amprenta IS DISTINCT FROM v_amp THEN', 'IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid THEN'],
    ['cheia altui cont acceptată', 'IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid OR v_t.amprenta IS DISTINCT FROM v_amp THEN', 'IF NOT FOUND OR v_t.amprenta IS DISTINCT FROM v_amp THEN'],
    ['comentariu fără dreptul de citire', "  SELECT t.proiect_id INTO v_proiect FROM public.executie_tichete t WHERE t.id = p_tichet;\n  IF v_proiect IS NULL OR coalesce(public.fn_executie_nod_drept(v_proiect, false), false) IS NOT TRUE THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  INSERT INTO public.executie_tichete_comentarii",
      "  SELECT t.proiect_id INTO v_proiect FROM public.executie_tichete t WHERE t.id = p_tichet;\n  IF v_proiect IS NULL THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  INSERT INTO public.executie_tichete_comentarii"],
    ['lista fără drept', "  IF p_proiect IS NULL OR coalesce(public.fn_executie_nod_drept(p_proiect, false), false) IS NOT TRUE THEN\n    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_DREPT', 'Nu ai acces",
      "  IF p_proiect IS NULL THEN\n    PERFORM public.fn_executie_tichet_refuz('42501', 'TICHET_FARA_DREPT', 'Nu ai acces"],
    ['detalii fără drept', "  IF NOT v_gasit OR coalesce(public.fn_executie_nod_drept(v_t.proiect_id, false), false) IS NOT TRUE THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  RETURN jsonb_build_object(",
      "  IF NOT v_gasit THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  RETURN jsonb_build_object("],
    ['fișierele fără dreptul pe lucrare', '  RETURN coalesce(public.fn_executie_nod_drept(v_proiect, false), false);', '  RETURN true;'],
    ['fișierul altcuiva atașat', '  IF v_owner IS DISTINCT FROM v_uid::text THEN', '  IF false THEN'],
    ['tipul fișierului din client', "  IF v_mime IS NULL OR v_mime NOT IN ('image/jpeg', 'application/pdf')\n     OR (v_mime = 'image/jpeg') IS DISTINCT FROM (p_cale LIKE '%.jpg') THEN",
      "  IF v_mime IS NULL THEN"],
    ['închiderea fără dovadă (RPC și trigger)', "  IF v_expl IS NULL AND v_dovezi = 0 THEN", '  IF false THEN',
      "      IF NEW.inchidere_explicatie IS NULL AND coalesce(NEW.inchidere_dovezi, 0) = 0 THEN", '      IF false THEN'],
    ['pozele obișnuite numărate ca dovadă', "WHERE a.tichet_id = p_tichet AND a.rol = 'dovada';", 'WHERE a.tichet_id = p_tichet;'],
    ['redeschiderea fără motiv', "  IF v_motiv IS NULL OR NOT public.fn_executie_tichet_text_lung_ok(v_motiv, 1000) THEN", "  IF false THEN",
      "      IF NEW.stare IS DISTINCT FROM 'deschis' OR NEW.redeschidere_motiv IS NULL THEN", "      IF NEW.stare IS DISTINCT FROM 'deschis' THEN"],
    ['istoricul clasifică greșit redeschiderea', "                  WHEN OLD.stare = 'inchis' AND NEW.stare <> 'inchis' THEN 'redeschis'\n", ''],
    ['istoricul cu autorul deschiderii', '  VALUES (NEW.id, NEW.proiect_id, v_act, v_dif, NEW.modificat_de);', '  VALUES (NEW.id, NEW.proiect_id, v_act, v_dif, NEW.deschis_de);'],
    ['tronsonul neverificat', '  IF NEW.tronson_id IS NOT NULL AND (TG_OP = \'INSERT\' OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id)', '  IF false AND (TG_OP = \'INSERT\' OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id)'],
    ['titlul cu spații duble acceptat', "p ~ '^[^[:space:][:cntrl:]]+( [^[:space:][:cntrl:]]+)*$'", "p ~ '[^[:space:]]'"],
    ['plafonul listei scos', '  IF v_deschise > 1000 THEN', '  IF false THEN'],
    ['RLS USING(true) pe istoric', 'ON public.executie_tichete_istoric FOR SELECT TO authenticated\n  USING (public.fn_executie_nod_drept(proiect_id, false));', 'ON public.executie_tichete_istoric FOR SELECT TO authenticated\n  USING (true);'],
    ['stratul RESTRICTIVE de citire scos', "CREATE POLICY executie_tichete_obiect_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated\n  USING ((bucket_id IS DISTINCT FROM 'executie-tichete'::text) OR public.fn_executie_tichet_obiect_permis(name));\n", ''],
    ['INSERT direct pentru authenticated', 'GRANT SELECT ON TABLE public.executie_tichete, public.executie_tichete_comentarii', 'GRANT SELECT, INSERT ON TABLE public.executie_tichete, public.executie_tichete_comentarii'],
    ['bucket-ul public', "VALUES ('executie-tichete', 'executie-tichete', false, 10485760", "VALUES ('executie-tichete', 'executie-tichete', true, 10485760"],
  ]
  for (const [nume, din, in_, din2, in2] of MUT) {
    if (!MIG.includes(din) || (din2 && !MIG.includes(din2))) { ok(false, `mutantul „${nume}”: textul de înlocuit lipsește din migrare`); continue }
    const db = await bazaNoua()
    let prins
    try { const mut = MIG.replace(din, in_); await aplicaMig(db, din2 ? mut.replace(din2, in2) : mut); const ab = await verifica(db); prins = ab.length ? 'comportament: ' + ab[0] : null }
    catch (e) { prins = 'aplicare refuzată: ' + e.message.slice(0, 120) }
    ok(!!prins, `mutantul „${nume}” e prins (${(prins || 'NU').slice(0, 200)})`)
    db.close()
  }
}
// t6: proba pentru CLONĂ rulată aici, pe baza sintetică: forma ei SQL e validă, trece pe migrarea livrată și prinde mutanți
const MD5_S0 = "OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.m"
async function rulClona(db, sursa = CLONA) {
  const note = []
  const text = sursa.replace(/^\\set ON_ERROR_STOP 1\n/m, '')
  try {
    await db.exec('RESET ROLE')
    const rez = await db.exec(text, { onNotice: n => note.push(n.message) })
    const fin = rez.flatMap(r => r.rows || []).map(r => r.rezultat).filter(Boolean)
    return { note, fin: fin[fin.length - 1] || null }
  } catch (e) {
    await db.exec('ROLLBACK').catch(() => {})
    return { note, err: e.message }
  }
}
if (ruleaza('t6')) {
  console.log('t6 — proba pentru clonă, rulată pe PGlite')
  ok(CLONA.split(MD5_S0).length === 2, 'proba pentru clonă: S0 compară amprenta corpurilor (o dată)')
  {
    const db = await bazaNoua(); await aplicaMig(db)
    const f0 = await FOTO(db), c0 = await CATALOG(db)
    const r = await rulClona(db)
    for (const n of r.note.filter(n => /^(OK|NEACOPERIT) S/.test(n))) console.log('    · ' + n.slice(0, 200))
    ok(!r.err && /^PROBA_20270401a_GATA neacoperite=\d+$/.test(r.fin || ''), 'proba pentru clonă: trece pe migrarea livrată ' + (r.err || r.fin))
    ok(r.note.filter(n => /^OK S\d+[a-z]?:/.test(n)).length >= 8, 'proba pentru clonă: toate scenariile raportate')
    ok(await FOTO(db) === f0 && await CATALOG(db) === c0, 'proba pentru clonă: nimic rămas după ROLLBACK')
    await revino(db)
    ok(true, 'revenirea trece după proba pentru clonă (tabelele și bucket-ul goale)')
    db.close()
  }
  for (const [nume, din, in_, din2, in2] of [
    ['deschiderea fără rol pe lucrare', '    AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)\n         OR EXISTS (SELECT 1 FROM public.executie_proiecte e JOIN',
      '    AND (true\n         OR EXISTS (SELECT 1 FROM public.executie_proiecte e JOIN'],
    ['fără CAS pe versiune (blocarea și UPDATE-ul)', '  IF v_t.versiune IS DISTINCT FROM p_versiune THEN', '  IF false THEN',
      '   WHERE t.id = p_tichet AND t.versiune = p_versiune\n  RETURNING t.versiune INTO v_ver;', '   WHERE t.id = p_tichet\n  RETURNING t.versiune INTO v_ver;'],
    ['amprenta cererii ignorată', 'IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid OR v_t.amprenta IS DISTINCT FROM v_amp THEN', 'IF NOT FOUND OR v_t.deschis_de IS DISTINCT FROM v_uid THEN'],
    ['fișierele fără dreptul pe lucrare', '  RETURN coalesce(public.fn_executie_nod_drept(v_proiect, false), false);', '  RETURN true;'],
    ['gestiunea pentru oricine vede', '  IF public.fn_executie_tichet_poate_gestiona(p_tichet) IS NOT TRUE THEN', '  IF false THEN'],
    ['RLS USING(true) pe istoric', 'ON public.executie_tichete_istoric FOR SELECT TO authenticated\n  USING (public.fn_executie_nod_drept(proiect_id, false));', 'ON public.executie_tichete_istoric FOR SELECT TO authenticated\n  USING (true);'],
    ['detalii fără drept', "  IF NOT v_gasit OR coalesce(public.fn_executie_nod_drept(v_t.proiect_id, false), false) IS NOT TRUE THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  RETURN jsonb_build_object(",
      "  IF NOT v_gasit THEN\n    PERFORM public.fn_executie_tichet_negasit();\n  END IF;\n  RETURN jsonb_build_object("],
  ]) {
    if (!MIG.includes(din) || (din2 && !MIG.includes(din2))) { ok(false, `mutantul clonei „${nume}”: textul de înlocuit lipsește din migrare`); continue }
    const db = await bazaNoua()
    let prins = null
    try {
      const mut = MIG.replace(din, in_)
      await aplicaMig(db, (din2 ? mut.replace(din2, in2) : mut).replace(/\nDO \$post\$[\s\S]*?\nEND \$post\$;\n/, '\n'))
      const r = await rulClona(db, CLONA.replace(MD5_S0, 'OR false'))
      prins = r.err ? r.err.slice(0, 110) : null
    } catch (e) { prins = 'aplicare refuzată (nu se vede proba): ' + e.message.slice(0, 80) }
    ok(!!prins && !/^aplicare/.test(prins), `proba pentru clonă prinde mutantul „${nume}” (${prins || 'NU'})`)
    db.close()
  }
}
console.log(`\n${nrOk} OK, ${esec} NU`)
if (esec) process.exit(1)
