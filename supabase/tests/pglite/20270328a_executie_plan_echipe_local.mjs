// Proba LOCALĂ a migrării 20270328a (Execuție / fila „Echipe”: planul săptămânal) pe PGlite (PostgreSQL 17) — NU atinge nicio bază reală.
// Baza: rolurile Supabase (anon / authenticated / service_role BYPASSRLS, privilegiile implicite ALL pe tabele / secvențe / funcții noi, ca pe
// Supabase), auth.uid() din claim-ul sub, postgres NOSUPERUSER ca proprietar, scheletul supabase/tests/20270328a_executie_plan_echipe_schelet.sql
// + lanțul de drept copiat VERBATIM din 20261209a (amprentele trebuie să iasă cele revizuite) + date SINTETICE.
// „Azi” e fixat de probă (fn_executie_plan_azi înlocuită de superuser cu o dată fixă, apoi pusă la loc înainte de revenire): miercuri 2027-01-06.
// Secțiuni (--sectiune t0,t1,t4,t5; implicit toate):
//   t0  aplicarea: refuzurile (fără marcaj, lanțul de drept schimbat, coloană lipsă), aplicarea, a doua aplicare refuzată, postcondițiile
//   t1  comportamentul ca utilizator: matricea de drepturi (owner / editor / viewer / fără modul / restrâns pe proiect / anon / service_role),
//       DML direct refuzat, salvare + retry (aceeași cheie) + cheie cu alt conținut, versiune veche, zilele trecute, săptămâna încheiată,
//       echipe noi / șterse / redenumite, copierea, avertismentele (alt proiect cu / fără drept de citire, concediu, angajare, autorizație,
//       ITP, service, stare), date sensibile absente din răspunsuri, 2.100 de alocări (limita) + 300 de mutări cronometrate, eroare la
//       ultima scriere = zero modificări, jurnalul / operațiile doar adăugare
//   t4  revenirea: refuz cu planuri salvate / fără marcaj / cu o funcție schimbată; pe baza goală: starea identică cu cea dinainte;
//       re-aplicarea → același comportament
//   t5  MUTANȚI ai migrării (fiecare TREBUIE prins de postcondiții sau de comportament)
// Rulare (din rădăcina repo-ului): PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> node supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs
//   (sau: node … --pglite <folder>)
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const iPg = process.argv.indexOf('--pglite')
const PGLITE_DIR = iPg > 0 ? resolve(process.argv[iPg + 1]) : process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270328a_executie_plan_echipe', NUME_REV = NUME + '_ROLLBACK'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME_REV}.sql`)
const SCHELET = citeste('supabase/tests/20270328a_executie_plan_echipe_schelet.sql')
const CLONA = citeste('supabase/tests/20270328a_executie_plan_echipe_clona.sql')
const ACCES = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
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

const U = { owner: '00000000-0000-4000-8000-000000000001', editor: '00000000-0000-4000-8000-000000000002', viewer: '00000000-0000-4000-8000-000000000003',
  fara: '00000000-0000-4000-8000-000000000004', restrans: '00000000-0000-4000-8000-000000000005', strain: '00000000-0000-4000-8000-000000000006' }
const AZI = '2027-01-06'                       // miercuri
const W0 = '2027-01-04', WP = '2026-12-28', W1 = '2027-01-11', W2 = '2027-01-18', W3 = '2027-01-25'
const zi = (luni, k) => { const d = new Date(luni + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) }
let nCheie = 0
const cheie = () => `0000000c-0000-4000-8000-${String(++nCheie).padStart(12, '0')}`
const SECRETE = ['CNP_SECRET', 'SALARIU_SECRET', 'MOTIV_MEDICAL_SECRET', 'TIP_CONCEDIU_SECRET', 'AUT_NR_SECRET', 'DIAGNOSTIC_SECRET', 'PDF_SECRET',
  'FISIER_AUT_SECRET', '987654321']
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T', false), ('${U.viewer}', 'VIEWER_T', false),
  ('${U.fara}', 'FARA_T', false), ('${U.restrans}', 'RESTRANS_T', false), ('${U.strain}', 'STRAIN_T', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.editor}', 'executie', 'editor'), ('${U.viewer}', 'executie', 'viewer'),
  ('${U.restrans}', 'executie', 'editor'), ('${U.fara}', 'logistica', 'admin'), ('${U.strain}', 'executie', 'editor');
INSERT INTO public.executie_proiecte (id, nume) OVERRIDING SYSTEM VALUE VALUES (1, 'PROIECT_TEST_A'), (2, 'PROIECT_ASCUNS_B'), (3, 'PROIECT_TEST_C');
-- contul restrâns: doar proiectul 1 (editor); „strain”: doar proiectul 2
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.restrans}', 1, 'editor'), ('${U.strain}', 2, 'editor');
INSERT INTO public.employees (id, name, active, hire_date, termination_date, cnp, salariu_brut)
  SELECT g, 'ANGAJAT_' || g, true, DATE '2020-01-01', NULL, 'CNP_SECRET_' || g, 987654321 FROM generate_series(1, 400) g;
UPDATE public.employees SET active = false WHERE id = 6;
UPDATE public.employees SET termination_date = DATE '2027-01-08' WHERE id = 7;
UPDATE public.employees SET hire_date = DATE '2027-01-13' WHERE id = 8;
SELECT setval(pg_get_serial_sequence('public.employees', 'id'), 1000);
INSERT INTO public.logistica_active (id, cod_intern, stare, vandut, deep_sleep, comodat_data_sfarsit)
  SELECT g, 'UT' || g, 'Functional', false, false, NULL FROM generate_series(1, 20) g;
UPDATE public.logistica_active SET stare = 'Defect' WHERE id = 4;
UPDATE public.logistica_active SET deep_sleep = true WHERE id = 6;
UPDATE public.logistica_active SET comodat_data_sfarsit = DATE '2027-01-07' WHERE id = 7;
INSERT INTO public.logistica_tipuri_documente (id, nume) VALUES (1, 'ITP'), (2, 'RCA');
INSERT INTO public.logistica_documente (tip_id, data_expirare, entitate_tip, entitate_id, active_id, pdf_url) VALUES
  (1, DATE '2027-12-31', 'activ', 1, NULL, 'PDF_SECRET_1'),
  (1, DATE '2027-01-05', 'altceva', 999, 2, 'PDF_SECRET_2'),
  (2, DATE '2030-01-01', 'activ', 3, NULL, 'PDF_SECRET_3'),
  (1, DATE '2027-12-31', 'activ', 4, NULL, NULL), (1, DATE '2027-12-31', 'activ', 5, NULL, NULL), (1, DATE '2027-12-31', 'activ', 6, NULL, NULL),
  (1, DATE '2027-12-31', 'activ', 7, NULL, NULL), (1, DATE '2027-12-31', 'activ', 8, NULL, NULL);
INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, status, diagnostic_lucrari) VALUES
  (5, DATE '2027-01-13', 'Revizie', 'programat', 'DIAGNOSTIC_SECRET'), (8, DATE '2026-12-20', 'Reparatie', 'in_lucru', 'DIAGNOSTIC_SECRET'),
  (9, DATE '2026-12-20', 'Gata', 'finalizat', 'DIAGNOSTIC_SECRET');
INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, observatii, tip) VALUES
  (10, 2027, DATE '2027-01-07', DATE '2027-01-12', 4, 'aprobata', 'MOTIV_MEDICAL_SECRET', 'TIP_CONCEDIU_SECRET'),
  (11, 2027, DATE '2027-01-13', DATE '2027-01-13', 1, 'depusa', 'MOTIV_MEDICAL_SECRET', 'TIP_CONCEDIU_SECRET'),
  (12, 2027, DATE '2027-01-13', DATE '2027-01-13', 1, 'respinsa', 'MOTIV_MEDICAL_SECRET', 'TIP_CONCEDIU_SECRET');
INSERT INTO public.hr_autorizatii_tipuri (id, cod, denumire) OVERRIDING SYSTEM VALUE VALUES (1, 'SUD', 'Sudor');
INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, data_expirare, fara_expirare, fisier_path) VALUES
  (1, 13, 'AUT_NR_SECRET', DATE '2027-01-08', false, 'FISIER_AUT_SECRET'),
  (1, 14, 'AUT_NR_SECRET', DATE '2028-01-01', false, NULL), (1, 15, 'AUT_NR_SECRET', DATE '2020-01-01', false, NULL);`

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
async function caRol(db, rol, uid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message, hint: e.hint, detail: e.detail } }
}
const citire = async (db, uid, proiect, luni, resurse = null, rol = 'authenticated') => {
  const x = await caRol(db, rol, uid, 'SELECT public.fn_executie_plan_citeste($1::bigint, $2::date, $3::jsonb) AS r', [proiect, luni, resurse === null ? null : JSON.stringify(resurse)])
  return x.err ? x : { r: x.rows[0].r }
}
const salveaza = async (db, uid, cerere, rol = 'authenticated') => {
  const x = await caRol(db, rol, uid, 'SELECT public.fn_executie_plan_salveaza_lot($1::jsonb) AS r', [JSON.stringify(cerere)])
  return x.err ? x : { r: x.rows[0].r }
}
const copiaza = async (db, uid, cerere) => {
  const x = await caRol(db, 'authenticated', uid, 'SELECT public.fn_executie_plan_copiaza_saptamana($1::jsonb) AS r', [JSON.stringify(cerere)])
  return x.err ? x : { r: x.rows[0].r }
}
// starea completă a datelor planului (pentru „nimic schimbat”)
const FOTO = db => val(db, `SELECT md5(concat_ws('#',
  (SELECT string_agg(to_jsonb(s)::text, ';' ORDER BY s.id) FROM public.executie_plan_saptamani s),
  (SELECT string_agg(to_jsonb(e)::text, ';' ORDER BY e.id) FROM public.executie_plan_echipe e),
  (SELECT string_agg(to_jsonb(z)::text, ';' ORDER BY z.echipa_id, z.data) FROM public.executie_plan_echipe_zile z),
  (SELECT string_agg(to_jsonb(a)::text, ';' ORDER BY a.id) FROM public.executie_plan_alocari a),
  (SELECT string_agg(to_jsonb(o)::text, ';' ORDER BY o.id) FROM public.executie_plan_operatii o),
  (SELECT string_agg(to_jsonb(j)::text, ';' ORDER BY j.id) FROM public.executie_plan_jurnal j))) AS f`)
// catalogul (pentru „revenirea lasă starea identică”)
const CATALOG = db => val(db, `SELECT md5(jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || c.relrowsecurity, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'trg', (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t),
  'con', (SELECT string_agg(k.conname, ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace))::text) AS c`)
// „azi” fixat de probă (superuser); null = definiția migrării
const DEF_AZI = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_executie_plan_azi()'), MIG.indexOf('$fn$;', MIG.indexOf('CREATE FUNCTION public.fn_executie_plan_azi()')) + 5)
async function seteazaAzi(db, d) {
  await db.exec('RESET ROLE; SET SESSION AUTHORIZATION supabase_admin')
  if (d) await db.exec(`CREATE OR REPLACE FUNCTION public.fn_executie_plan_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$ SELECT DATE '${d}' $fn$`)
  else await db.exec(DEF_AZI.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  await db.exec('SET SESSION AUTHORIZATION postgres')
}
async function caSuper(db, sql) { await db.exec('RESET ROLE; SET SESSION AUTHORIZATION supabase_admin'); try { await db.exec(sql) } finally { await db.exec('SET SESSION AUTHORIZATION postgres') } }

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
const ech = (o) => ({ id: null, ref: null, denumire: 'Echipa', ordine: 0, sarcina: null, zile: [], alocari: [], ...o })
const om = (data, id) => ({ data, employee_id: id })
const ut = (data, id) => ({ data, active_id: id })
const cerere = (proiect, luni, versiune, echipe, k = cheie()) => ({ proiect_id: proiect, luni, versiune, cheie: k, echipe })
// echipele din starea citită → forma cererii (cum le trimite ecranul)
const dinStare = st => st.echipe.map(e => ({ id: e.id, ref: null, denumire: e.denumire, ordine: e.ordine, sarcina: e.sarcina, zile: e.zile, alocari: e.alocari }))

// ══ comportamentul (după 20270328a), ca utilizator; întoarce lista abaterilor ═══════════════════════════════════════════════════════
// o excepție în probă (ex. un mutant care lasă să treacă o scriere refuzată, iar pașii următori nu mai găsesc starea așteptată) se
// adaugă DUPĂ abaterile deja găsite: raportul mutanților arată prima verificare căzută, nu căderea probei
async function verifica(db, opt = {}) {
  const ab = []
  try { return await verificaPasi(db, ab, opt) } catch (e) { ab.push('excepție în probă: ' + String(e?.message || e).slice(0, 120)); return ab }
}
async function verificaPasi(db, ab, { masoara = false } = {}) {
  const cere = (c, m) => { if (!c) ab.push(m) }
  await seteazaAzi(db, AZI)
  // ── matricea de drepturi, citire ──
  const cOwner = await citire(db, U.owner, 1, W0)
  cere(cOwner.r && cOwner.r.ok && cOwner.r.poate_scrie === true && cOwner.r.stare.versiune === 0 && cOwner.r.azi === AZI, 'owner citește proiectul 1 (versiunea 0, poate scrie, azi = ' + AZI + '): ' + JSON.stringify(cOwner).slice(0, 200))
  const cView = await citire(db, U.viewer, 1, W0)
  cere(cView.r && cView.r.poate_scrie === false, 'viewer citește, fără drept de scriere')
  cere((await citire(db, U.fara, 1, W0)).err === '42501', 'cont fără modulul Execuție: citire refuzată (42501)')
  cere((await citire(db, U.restrans, 2, W0)).err === '42501', 'cont restrâns pe proiectul 1: proiectul 2 refuzat (42501)')
  cere((await citire(db, U.restrans, 1, W0)).r?.ok === true, 'cont restrâns: proiectul lui se citește')
  cere((await citire(db, U.editor, 999, W0)).err === '42501', 'proiect inexistent = același refuz ca fără drept (42501)')
  cere((await citire(db, null, 1, W0, null, 'anon')).err === '42501', 'anon: fără EXECUTE (42501)')
  cere((await citire(db, null, 1, W0, null, 'service_role')).err === '42501', 'service_role: fără EXECUTE (42501)')
  cere((await citire(db, U.editor, 1, '2027-01-05')).hint === 'PLAN_LUNI_INVALIDA', 'o zi care nu e luni: PLAN_LUNI_INVALIDA')
  // ── DML direct refuzat (orice tabel, orice rol al aplicației) ──
  for (const rol of ['authenticated', 'anon', 'service_role']) {
    for (const t of ['executie_plan_saptamani', 'executie_plan_alocari', 'executie_plan_operatii', 'executie_plan_jurnal']) {
      const x = await caRol(db, rol, U.owner, `DELETE FROM public.${t}`)
      cere(x.err === '42501', `${rol}: DELETE direct pe ${t} refuzat (42501), primit ${x.err}`)
    }
    const x = await caRol(db, rol, U.owner, `INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (1, '${W3}', '${U.owner}', '${U.owner}')`)
    cere(x.err === '42501', `${rol}: INSERT direct refuzat (42501)`)
  }
  cere((await caRol(db, 'anon', null, 'SELECT count(*) FROM public.executie_plan_alocari')).err === '42501', 'anon: fără SELECT pe alocări')
  cere((await caRol(db, 'authenticated', U.owner, 'SELECT count(*) FROM public.executie_plan_operatii')).err === '42501', 'authenticated: fără SELECT pe operații')
  // ── scrierea: matricea ──
  const eA = [ech({ ref: 'a', denumire: 'Echipa A', ordine: 1, sarcina: 'Sudura tronson 1', zile: [{ data: zi(W0, 2), sarcina: 'Proba de presiune' }],
                    alocari: [om(zi(W0, 2), 20), om(zi(W0, 3), 20), om(zi(W0, 2), 21), ut(zi(W0, 2), 1)] }),
              ech({ ref: 'b', denumire: 'Echipa B', ordine: 2, alocari: [om(zi(W0, 2), 22)] })]
  cere((await salveaza(db, U.viewer, cerere(1, W0, 0, eA))).err === '42501', 'viewer: salvare refuzată (42501)')
  cere((await salveaza(db, U.fara, cerere(1, W0, 0, eA))).err === '42501', 'fără modul: salvare refuzată (42501)')
  cere((await salveaza(db, U.restrans, cerere(2, W0, 0, eA))).err === '42501', 'restrâns: salvare pe alt proiect refuzată (42501)')
  cere((await salveaza(db, null, cerere(1, W0, 0, eA), 'anon')).err === '42501', 'anon: salvare refuzată')
  const f0 = await FOTO(db)
  // ── prima salvare ──
  const k1 = cheie(), c1 = cerere(1, W0, 0, eA, k1)
  const s1 = await salveaza(db, U.editor, c1)
  cere(s1.r && s1.r.ok && s1.r.deja === false && s1.r.versiune === 1 && Object.keys(s1.r.echipe_noi).sort().join() === 'a,b'
       && s1.r.modificari.alocari_adaugate === 5 && s1.r.modificari.echipe_noi === 2, 'prima salvare: versiunea 1, echipele a / b create, 5 alocări: ' + JSON.stringify(s1).slice(0, 300))
  cere(s1.r && s1.r.stare.echipe.length === 2 && s1.r.stare.echipe[0].denumire === 'Echipa A' && s1.r.stare.echipe[0].zile.length === 1, 'răspunsul conține starea completă (echipele în ordine, zilele)')
  cere(await FOTO(db) !== f0, 'prima salvare a scris')
  // retry cu aceeași cheie și același conținut (răspuns pierdut): rezultatul anterior, nimic în plus
  const f1 = await FOTO(db)
  const s1b = await salveaza(db, U.editor, c1)
  cere(s1b.r && s1b.r.deja === true && s1b.r.versiune === 1 && JSON.stringify(s1b.r.echipe_noi) === JSON.stringify(s1.r?.echipe_noi), 'retry cu aceeași cheie: deja = true, aceeași versiune, aceleași id-uri de echipe')
  cere(await FOTO(db) === f1, 'retry: nimic scris în plus')
  // aceeași cheie, alt conținut
  const alt = cerere(1, W0, 0, [ech({ ref: 'x', denumire: 'Alta' })], k1)
  cere((await salveaza(db, U.editor, alt)).hint === 'PLAN_CHEIE_ALT_CONTINUT', 'aceeași cheie, alt conținut: PLAN_CHEIE_ALT_CONTINUT')
  // aceeași cheie, alt AUTOR: cheile sunt per autor (nu se lovesc)
  const sOwnerK1 = await salveaza(db, U.owner, cerere(1, W0, 0, eA, k1))
  cere(sOwnerK1.hint === 'PLAN_VERSIUNE', 'aceeași cheie la alt autor: nu e retry, ci o cerere nouă (aici: versiune veche)')
  // versiune veche = refuz, nimic schimbat
  cere((await salveaza(db, U.editor, cerere(1, W0, 0, eA))).hint === 'PLAN_VERSIUNE', 'versiune veche: PLAN_VERSIUNE (PT409)')
  cere(await FOTO(db) === f1, 'versiune veche: nimic schimbat')
  // ── forma cererii ──
  const st1 = (await citire(db, U.editor, 1, W0)).r.stare
  const dup = cerere(1, W0, 1, dinStare(st1).map((e, i) => i === 1 ? { ...e, alocari: [...e.alocari, om(zi(W0, 2), 20)] } : e))
  const xd = await salveaza(db, U.editor, dup)
  cere(xd.hint === 'PLAN_RESURSA_DE_DOUA_ORI' && /dubluri/.test(xd.detail || ''), 'același om de două ori în aceeași zi (în echipe diferite): PLAN_RESURSA_DE_DOUA_ORI, cu dublurile în detaliu')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [...dinStare(st1), ech({ ref: 'n', alocari: [om(zi(W0, 4), 99999)] })]))).hint === 'PLAN_RESURSA_NECUNOSCUTA', 'om inexistent: PLAN_RESURSA_NECUNOSCUTA')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ ref: 'n', alocari: [om(zi(W1, 0), 30)] })]))).hint === 'PLAN_ALOCARE_INVALIDA', 'alocare în afara săptămânii: PLAN_ALOCARE_INVALIDA')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ ref: 'n', alocari: [{ data: zi(W0, 4), employee_id: 30, active_id: 1 }] })]))).hint === 'PLAN_ALOCARE_INVALIDA', 'om + utilaj în aceeași alocare: refuz')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ ref: 'n', alocari: [{ data: zi(W0, 4), employee_id: 30.5 }] })]))).hint === 'PLAN_ALOCARE_INVALIDA', 'id zecimal: refuz')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ ref: 'n', zile: [{ data: '2027-02-30', sarcina: 'x' }] })]))).hint === 'PLAN_ZI_INVALIDA', 'zi inexistentă (30 februarie): refuz curat')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ id: 1, ref: 'a' })]))).hint === 'PLAN_ECHIPA_INVALIDA', 'echipă cu id ȘI ref: refuz')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [ech({ ref: 'n', denumire: ' cu spatiu' })]))).hint === 'PLAN_ECHIPA_INVALIDA', 'denumire cu spațiu la început: refuz')
  cere((await salveaza(db, U.editor, { ...cerere(1, W0, 1, []), extra: 1 })).hint === 'PLAN_CERERE_INVALIDA', 'cheie necunoscută în cerere: refuz')
  cere((await salveaza(db, U.editor, cerere(1, W0, 1, [], 'ABCDEF00-0000-4000-8000-000000000001'))).hint === 'PLAN_CERERE_INVALIDA', 'cheie UUID cu majuscule: refuz (forma canonică)')
  const echipaStraina = (await citire(db, U.editor, 1, W0)).r.stare.echipe[0].id
  cere((await salveaza(db, U.owner, cerere(3, W1, 0, [ech({ id: echipaStraina, denumire: 'Furt' })]))).hint === 'PLAN_ECHIPA_NECUNOSCUTA', 'echipa altei săptămâni / altui proiect: PLAN_ECHIPA_NECUNOSCUTA')
  cere(await FOTO(db) === f1, 'refuzurile de formă: nimic schimbat')
  // ── zilele trecute (azi = miercuri; luni și marți sunt trecute) ──
  const trecut = cerere(1, W0, 1, dinStare(st1).map((e, i) => i === 0 ? { ...e, alocari: [...e.alocari, om(zi(W0, 1), 25)] } : e))
  cere((await salveaza(db, U.editor, trecut)).hint === 'PLAN_ZI_TRECUTA', 'alocare nouă pe marți (trecut): PLAN_ZI_TRECUTA')
  const sTrecutTura = await salveaza(db, U.editor, cerere(1, W0, 1, dinStare(st1).map((e, i) => i === 0 ? { ...e, zile: [...e.zile, { data: zi(W0, 0), sarcina: 'Luni' }] } : e)))
  cere(sTrecutTura.hint === 'PLAN_ZI_TRECUTA', 'sarcină pe luni (trecut): PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cerere(1, WP, 0, [ech({ ref: 'n', alocari: [om(zi(WP, 4), 30)] })]))).hint === 'PLAN_SAPTAMANA_TRECUTA', 'săptămână încheiată: PLAN_SAPTAMANA_TRECUTA')
  cere((await citire(db, U.editor, 1, WP)).r?.ok === true, 'săptămâna încheiată rămâne de citit')
  cere((await salveaza(db, U.editor, cerere(1, '2028-02-07', 0, []))).hint === 'PLAN_PREA_DEPARTE', 'peste un an: PLAN_PREA_DEPARTE')
  // azi se poate schimba
  const s2 = await salveaza(db, U.editor, cerere(1, W0, 1, dinStare(st1).map((e, i) => i === 0 ? { ...e, alocari: [...e.alocari, om(AZI, 26)] } : e)))
  cere(s2.r && s2.r.versiune === 2 && s2.r.modificari.alocari_adaugate === 1, 'alocare pe azi: acceptată (versiunea 2)')
  // ── mutări: om 20 (azi) din A în B; redenumire A; ștergerea echipei B → mută-i oamenii în A ──
  const st2 = s2.r.stare
  const mut = dinStare(st2).map((e, i) => i === 0 ? { ...e, denumire: 'Echipa A1', alocari: e.alocari.filter(a => !(a.employee_id === 20 && a.data === AZI)) }
                                         : { ...e, alocari: [...e.alocari, om(AZI, 20)] })
  const s3 = await salveaza(db, U.editor, cerere(1, W0, 2, mut))
  cere(s3.r && s3.r.versiune === 3 && s3.r.modificari.alocari_mutate === 1 && s3.r.modificari.echipe_modificate === 1, 'mutare + redenumire: o mutare, o echipă modificată: ' + JSON.stringify(s3.r?.modificari || s3))
  // fără nicio schimbare: versiunea NU crește, operația e înregistrată
  const s4 = await salveaza(db, U.editor, cerere(1, W0, 3, dinStare(s3.r.stare)))
  cere(s4.r && s4.r.versiune === 3, 'salvare fără schimbări: versiunea rămâne 3')
  const st4 = s4.r.stare
  const faraB = dinStare(st4).filter((e, i) => i === 0).map(e => ({ ...e, alocari: [...e.alocari, ...st4.echipe[1].alocari] }))
  const s5 = await salveaza(db, U.editor, cerere(1, W0, 3, faraB))
  cere(s5.r && s5.r.modificari.echipe_sterse === 1 && s5.r.stare.echipe.length === 1, 'ștergerea echipei B cu oamenii mutați în A: acceptată')
  // o echipă cu alocări în trecut nu se poate șterge (ar șterge trecutul): pune întâi ceva pe marți direct (superuser simulează planul de ieri)
  await caSuper(db, `INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, echipa_id, data, employee_id, creat_de)
    SELECT 1, e.saptamana_id, e.luni, e.id, DATE '${zi(W0, 1)}', 40, '${U.owner}' FROM public.executie_plan_echipe e WHERE e.saptamana_id = ${s5.r?.saptamana_id || 0}`)
  const st5 = (await citire(db, U.editor, 1, W0)).r.stare
  cere((await salveaza(db, U.editor, cerere(1, W0, st5.versiune, []))).hint === 'PLAN_ZI_TRECUTA', 'ștergerea unei echipe cu plan pe marți (trecut): PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cerere(1, W0, st5.versiune, dinStare(st5).map(e => ({ ...e, denumire: 'Echipa A2' }))))).r?.ok === true, 'redenumirea echipei cu trecut: acceptată (trecutul neschimbat)')
  // jurnalul echipei șterse (B): denumirea, ordinea, sarcina și prima zi păstrate
  const jB = await val(db, `SELECT j.echipe -> 'sterse' -> 0 AS e FROM public.executie_plan_jurnal j WHERE jsonb_array_length(j.echipe -> 'sterse') > 0 ORDER BY j.id LIMIT 1`)
  cere(jB && jB.denumire === 'Echipa B' && jB.ordine === 2 && jB.sarcina === null && jB.prima_zi === AZI, 'jurnalul păstrează echipa ștearsă (denumire, ordine, sarcină, prima zi): ' + JSON.stringify(jB))
  // ── sarcina EFECTIVĂ a zilelor trecute (jak r1, P1): echipa există de luni (simulat), sarcina săptămânii acoperă luni și marți ──
  await caSuper(db, `UPDATE public.executie_plan_echipe SET prima_zi = DATE '${W0}' WHERE saptamana_id = ${s5.r?.saptamana_id || 0}`)
  const st6 = (await citire(db, U.editor, 1, W0)).r.stare
  const sarV = st6.echipe[0]?.sarcina
  cere(st6.echipe[0]?.prima_zi === W0 && sarV === 'Sudura tronson 1', 'echipa A: prima zi luni, sarcina săptămânii „Sudura tronson 1”')
  const f6 = await FOTO(db)
  const cu = fn => cerere(1, W0, st6.versiune, dinStare(st6).map((e, i) => i === 0 ? fn(e) : e))
  cere((await salveaza(db, U.editor, cu(e => ({ ...e, sarcina: 'Alta sarcina' })))).hint === 'PLAN_ZI_TRECUTA', 'sarcina săptămânii schimbată fără fixarea zilelor trecute: PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cu(e => ({ ...e, sarcina: null })))).hint === 'PLAN_ZI_TRECUTA', 'sarcina săptămânii ștearsă (luni / marți ar rămâne fără): PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cu(e => ({ ...e, sarcina: 'Alta sarcina', zile: [...e.zile, { data: zi(W0, 0), sarcina: sarV }] })))).hint === 'PLAN_ZI_TRECUTA', 'fixată doar lunea (marțea s-ar schimba): PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cu(e => ({ ...e, sarcina: 'Alta sarcina', zile: [...e.zile, { data: zi(W0, 0), sarcina: sarV }, { data: zi(W0, 1), sarcina: 'Altceva' }] })))).hint === 'PLAN_ZI_TRECUTA', 'fixarea trecutului cu alt text: PLAN_ZI_TRECUTA')
  cere((await salveaza(db, U.editor, cerere(1, W0, st6.versiune, [...dinStare(st6), ech({ ref: 'nz', denumire: 'Noua cu trecut', zile: [{ data: zi(W0, 1), sarcina: 'Ieri' }] })]))).hint === 'PLAN_ZI_TRECUTA', 'echipă nouă cu sarcină pe marți (trecut): PLAN_ZI_TRECUTA')
  cere(await FOTO(db) === f6, 'refuzurile sarcinii efective: nimic schimbat')
  const s6 = await salveaza(db, U.editor, cu(e => ({ ...e, sarcina: 'Alta sarcina', zile: [...e.zile, { data: zi(W0, 0), sarcina: sarV }, { data: zi(W0, 1), sarcina: sarV }] })))
  const eA6 = s6.r?.stare.echipe[0]
  cere(eA6 && eA6.sarcina === 'Alta sarcina' && eA6.zile.filter(z => z.data < AZI).map(z => z.sarcina).join('|') === sarV + '|' + sarV, 'sarcina nouă cu luni / marți fixate pe cea veche: acceptată, trecutul are aceeași sarcină efectivă')
  const j6 = await val(db, `SELECT jsonb_build_object('e', echipe, 'z', sarcini_zi) AS j FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
  cere(j6 && j6.e.modificate.length === 1 && j6.e.modificate[0].inainte.sarcina === sarV && j6.e.modificate[0].dupa.sarcina === 'Alta sarcina'
       && j6.z.scrise.length === 2 && j6.z.scrise.every(x => x.inainte === null && x.dupa === sarV), 'jurnalul: sarcina săptămânii înainte / după + sarcinile pe zi scrise (înainte = nimic)')
  cere((await salveaza(db, U.editor, cerere(1, W0, s6.r?.versiune, dinStare(s6.r.stare).map((e, i) => i === 0 ? { ...e, zile: e.zile.filter(z => z.data !== zi(W0, 0)) } : e)))).hint === 'PLAN_ZI_TRECUTA', 'scoaterea sarcinii fixate pe luni (ar lua sarcina nouă): PLAN_ZI_TRECUTA')
  // o echipă nouă în mijlocul săptămânii, cu sarcina săptămânii: prima zi = azi, trecutul neatins
  const s7 = await salveaza(db, U.editor, cerere(1, W0, s6.r?.versiune, [...dinStare(s6.r.stare), ech({ ref: 'mij', denumire: 'Echipa Miercuri', ordine: 5, sarcina: 'Montaj' })]))
  const eM = s7.r?.stare.echipe.find(e => e.denumire === 'Echipa Miercuri')
  cere(eM && eM.prima_zi === AZI, 'echipă nouă miercuri cu sarcina săptămânii: acceptată, prima zi = azi: ' + JSON.stringify(s7.r?.stare.echipe.map(e => e.prima_zi) || s7))
  const j7 = await val(db, `SELECT echipe -> 'noi' -> 0 AS e FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
  cere(j7 && j7.ref === 'mij' && j7.id === eM?.id && j7.sarcina === 'Montaj' && j7.prima_zi === AZI, 'jurnalul: echipa nouă cu ref, id, sarcina și prima zi')
  // ștergerea sarcinii pe zi de azi (nu trecut): acceptată, textul scos rămâne în jurnal
  const s8 = await salveaza(db, U.editor, cerere(1, W0, s7.r?.versiune, dinStare(s7.r.stare).map((e, i) => i === 0 ? { ...e, zile: e.zile.filter(z => z.data !== AZI) } : e)))
  const j8 = await val(db, `SELECT sarcini_zi -> 'scoase' AS z FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
  cere(s8.r?.ok && j8 && j8.length === 1 && j8[0].data === AZI && j8[0].sarcina === 'Proba de presiune', 'sarcina pe zi de azi scoasă: acceptată, textul ei în jurnal: ' + JSON.stringify(j8 || s8))
  // ── tranziția „fără sarcină” → text în mijlocul săptămânii (jak r2, P2): echipa există de luni (simulat), sarcina săptămânii NULL ──
  await caSuper(db, `UPDATE public.executie_plan_echipe SET prima_zi = DATE '${W0}', sarcina = NULL WHERE id = ${eM?.id || 0}`)
  const st9 = (await citire(db, U.editor, 1, W0)).r.stare
  const e9 = st9.echipe.find(e => e.id === eM?.id)
  cere(e9 && e9.sarcina === null && e9.prima_zi === W0 && e9.zile.length === 0, 'echipa Miercuri: de luni, fără sarcină, fără sarcini pe zi')
  const f9 = await FOTO(db)
  const cu9 = fn => cerere(1, W0, st9.versiune, dinStare(st9).map(e => e.id === eM?.id ? fn(e) : e))
  cere((await salveaza(db, U.editor, cu9(e => ({ ...e, sarcina: 'Montaj nou' })))).hint === 'PLAN_ZI_TRECUTA' && await FOTO(db) === f9,
    'sarcina săptămânii pusă miercuri pe o echipă fără sarcină (luni / marți ar lua-o): PLAN_ZI_TRECUTA, nimic schimbat')
  const zileViit = [2, 3, 4, 5, 6].map(g => ({ data: zi(W0, g), sarcina: 'Montaj nou' }))
  const s9 = await salveaza(db, U.editor, cu9(e => ({ ...e, sarcina: null, zile: zileViit })))
  const e9b = s9.r?.stare.echipe.find(e => e.id === eM?.id)
  cere(e9b && e9b.sarcina === null && e9b.zile.map(z => z.data).join(',') === zileViit.map(z => z.data).join(',') && e9b.zile.every(z => z.sarcina === 'Montaj nou'),
    'calea ecranului: sarcina săptămânii rămâne goală, sarcina pe zile de azi înainte: acceptată, luni / marți tot fără sarcină ' + (s9.hint || ''))
  // ── avertismentele + date sensibile ──
  const W1e = [ech({ ref: 'p', denumire: 'Echipa P', alocari: [om(zi(W1, 0), 10), om(zi(W1, 0), 11), om(zi(W1, 0), 6), om(zi(W1, 0), 7), om(zi(W1, 0), 8), om(zi(W1, 0), 13),
    om(zi(W1, 0), 14), om(zi(W1, 0), 15), ut(zi(W1, 0), 1), ut(zi(W1, 0), 2), ut(zi(W1, 0), 3), ut(zi(W1, 0), 4), ut(zi(W1, 0), 5), ut(zi(W1, 0), 6), ut(zi(W1, 0), 7), ut(zi(W1, 0), 8)] })]
  const sw = await salveaza(db, U.editor, cerere(1, W1, 0, W1e))
  cere(sw.r?.ok === true, 'săptămâna viitoare salvată (avertismentele nu blochează)')
  // proiectul 2 (ascuns pentru contul restrâns): același om 10 + utilaj 1, aceeași zi
  const sp2 = await salveaza(db, U.owner, cerere(2, W1, 0, [ech({ ref: 'q', denumire: 'Echipa Q', alocari: [om(zi(W1, 0), 10), ut(zi(W1, 0), 1)] })]))
  cere(sp2.r?.ok === true, 'proiectul 2: același om / utilaj în aceeași zi = PERMIS (între proiecte doar avertisment)')
  const dEd = (await citire(db, U.editor, 1, W1)).r
  const dRe = (await citire(db, U.restrans, 1, W1)).r
  const g = (r, res, id, tip) => (r?.disponibilitate || []).filter(s => s.resursa === res && s.id === id && s.tip === tip)
  const altEd = g(dEd, 'persoana', 10, 'alt_proiect')[0], altRe = g(dRe, 'persoana', 10, 'alt_proiect')[0]
  cere(altEd && altEd.proiecte.length === 1 && altEd.proiecte[0].nume === 'PROIECT_ASCUNS_B' && altEd.si_altele === false && altEd.de_la === zi(W1, 0), 'alt proiect (editor nerestrâns): numele proiectului 2, ziua')
  cere(altRe && altRe.proiecte.length === 0 && altRe.si_altele === true, 'alt proiect (cont restrâns): „planificat și pe alt proiect”, fără nume')
  cere(!JSON.stringify(dRe).includes('PROIECT_ASCUNS_B'), 'contul restrâns: numele proiectului 2 nu apare nicăieri în răspuns')
  cere(g(dEd, 'utilaj', 1, 'alt_proiect').length === 1, 'utilajul 1: alt proiect')
  const co = g(dEd, 'persoana', 10, 'concediu')[0]
  cere(co && co.de_la === '2027-01-07' && co.pana_la === '2027-01-12' && co.nivel === 'avertisment', 'concediu aprobat: perioada exactă, nivel avertisment')
  cere(g(dEd, 'persoana', 11, 'concediu_cerut').length === 1 && g(dEd, 'persoana', 12, 'concediu').length === 0 && g(dEd, 'persoana', 12, 'concediu_cerut').length === 0, 'cerere depusă = concediu_cerut; respinsă = nimic')
  cere(g(dEd, 'persoana', 6, 'angajare')[0]?.de_la === null, 'angajat inactiv: angajare (fără perioadă)')
  cere(g(dEd, 'persoana', 7, 'angajare')[0]?.de_la === '2027-01-09', 'contract încetat pe 08.01: angajare din 09.01')
  cere(g(dEd, 'persoana', 8, 'angajare')[0]?.pana_la === '2027-01-12', 'angajat din 13.01: problemă până pe 12.01')
  cere(g(dEd, 'persoana', 13, 'autorizatie')[0]?.de_la === '2027-01-09', 'autorizație expirată pe 08.01: semnal din 09.01')
  cere(g(dEd, 'persoana', 14, 'autorizatie').length === 0 && g(dEd, 'persoana', 15, 'autorizatie').length === 0, 'autorizație valabilă / expirată de peste un an: fără semnal')
  cere(g(dEd, 'utilaj', 1, 'itp').length === 0, 'ITP valabil (entitate activ): fără semnal')
  cere(g(dEd, 'utilaj', 2, 'itp')[0]?.de_la === '2027-01-06' && g(dEd, 'utilaj', 2, 'itp')[0]?.nivel === 'avertisment', 'ITP expirat (legătura veche active_id): avertisment din 06.01')
  cere(g(dEd, 'utilaj', 3, 'itp')[0]?.nivel === 'necunoscut', 'fără document ITP: NECUNOSCUT (nu „valabil”)')
  cere(g(dEd, 'utilaj', 4, 'utilaj_stare').length === 1 && g(dEd, 'utilaj', 6, 'utilaj_stare').length === 1, 'utilaj defect / deep sleep: utilaj_stare')
  cere(g(dEd, 'utilaj', 5, 'service')[0]?.de_la === '2027-01-13' && g(dEd, 'utilaj', 5, 'service')[0]?.pana_la === null, 'service programat: din ziua fișei, durată necunoscută')
  cere(g(dEd, 'utilaj', 8, 'service').length === 1, 'service în lucru (început înainte): semnal')
  cere(g(dEd, 'utilaj', 7, 'comodat')[0]?.de_la === '2027-01-08', 'comodat terminat pe 07.01: din 08.01')
  // candidații (resurse încă neplanificate)
  const dCand = (await citire(db, U.editor, 1, W1, { employee_ids: [10, 300], active_ids: [3] })).r
  cere(g(dCand, 'persoana', 10, 'concediu').length === 1, 'citirea cu candidați: disponibilitatea lor')
  cere((await citire(db, U.editor, 1, W1, { employee_ids: ['10'] })).hint === 'PLAN_RESURSE_INVALIDE', 'candidați cu id text: refuz')
  const tot = JSON.stringify([dEd, dRe, dCand, sw.r, sp2.r])
  for (const s of SECRETE) cere(!tot.includes(s), `date sensibile absente din răspunsuri: ${s}`)
  for (const k of ['observatii', 'diagnostic', 'numar_autorizatie', 'cnp', 'salariu', 'pdf', 'fisier', 'motiv', '"name"']) cere(!tot.toLowerCase().includes(k), `nicio cheie „${k}” în răspunsuri`)
  // ── copierea ──
  const cp = await copiaza(db, U.editor, { proiect_id: 1, luni_sursa: W1, luni_tinta: W2, versiune: 0, cheie: cheie() })
  cere(cp.r && cp.r.ok && cp.r.tip === 'copiaza' && cp.r.stare.echipe.length === 1 && cp.r.stare.echipe[0].alocari.length === 16 && cp.r.stare.echipe[0].alocari[0].data === zi(W2, 0), 'copiere W1 → W2: echipa + 16 alocări mutate cu 7 zile')
  cere((await copiaza(db, U.editor, { proiect_id: 1, luni_sursa: W1, luni_tinta: W2, versiune: 1, cheie: cheie() })).hint === 'PLAN_TINTA_NEGOALA', 'copiere într-o săptămână cu echipe: PLAN_TINTA_NEGOALA')
  cere((await copiaza(db, U.viewer, { proiect_id: 1, luni_sursa: W1, luni_tinta: W3, versiune: 0, cheie: cheie() })).err === '42501', 'viewer: copiere refuzată')
  cere((await copiaza(db, U.editor, { proiect_id: 1, luni_sursa: W3, luni_tinta: zi(W3, 7), versiune: 0, cheie: cheie() })).hint === 'PLAN_SURSA_GOALA', 'sursă goală: refuz')
  // copiere în săptămâna curentă (parțial trecută) a proiectului 3: zilele trecute se sar
  await salveaza(db, U.owner, cerere(3, W1, 0, [ech({ ref: 'c', denumire: 'C', alocari: [om(zi(W1, 0), 50), om(zi(W1, 1), 50), om(zi(W1, 2), 50), om(zi(W1, 4), 50)] })]))
  const ccTr = { proiect_id: 3, luni_sursa: W1, luni_tinta: W0, versiune: 0, cheie: cheie() }
  const cpTr = await copiaza(db, U.owner, ccTr)
  cere(cpTr.r && cpTr.r.alocari_sarite_trecut === 2 && cpTr.r.stare.echipe[0].alocari.length === 2, 'copiere în săptămâna curentă: luni + marți sărite (2), miercuri + vineri copiate')
  cere(cpTr.r && cpTr.r.stare.echipe[0].prima_zi === AZI, 'echipa copiată în săptămâna curentă începe azi (sarcina ei nu acoperă zilele trecute)')
  // retry-ul copierii după ce sursa a fost golită între timp (răspuns pierdut): rezultatul păstrat, nu PLAN_SURSA_GOALA (jak r1, P1)
  const stSrc = (await citire(db, U.owner, 3, W1)).r.stare
  const gol = await salveaza(db, U.owner, cerere(3, W1, stSrc.versiune, []))
  cere(gol.r?.ok && gol.r.stare.echipe.length === 0, 'sursa copierii golită după copiere')
  const fTr = await FOTO(db)
  const cpTr2 = await copiaza(db, U.owner, ccTr)
  cere(cpTr2.r?.deja === true && cpTr2.r.alocari_sarite_trecut === 2 && cpTr2.r.versiune === cpTr.r?.versiune && cpTr2.r.saptamana_id === cpTr.r?.saptamana_id,
       'copiere retrimisă după golirea sursei: deja = true, același rezultat (inclusiv alocari_sarite_trecut = 2): ' + JSON.stringify(cpTr2).slice(0, 160))
  cere(await FOTO(db) === fTr, 'retry-ul copierii după golirea sursei: nimic scris')
  cere((await copiaza(db, U.owner, { ...ccTr, cheie: cheie() })).hint === 'PLAN_SURSA_GOALA', 'aceeași copiere cu o cheie NOUĂ, sursa goală: PLAN_SURSA_GOALA')
  cere((await copiaza(db, U.owner, { ...ccTr, luni_tinta: W2 })).hint === 'PLAN_CHEIE_ALT_CONTINUT', 'cheia copierii refolosită pentru altă țintă: PLAN_CHEIE_ALT_CONTINUT')
  const kc = cheie(), cc = { proiect_id: 1, luni_sursa: W1, luni_tinta: W3, versiune: 0, cheie: kc }
  const cp1 = await copiaza(db, U.editor, cc), fcp = await FOTO(db)
  const cp2 = await copiaza(db, U.editor, cc)
  cere(cp1.r?.ok && cp2.r?.deja === true && await FOTO(db) === fcp, 'copiere retrimisă cu aceeași cheie: deja = true, nimic în plus')
  // ── atomicitate: o eroare la ULTIMA scriere (inserarea alocărilor, după ștergeri și echipe noi) = zero modificări ──
  const stA = (await citire(db, U.editor, 1, W1)).r.stare
  await caSuper(db, `ALTER TABLE public.executie_plan_alocari ADD CONSTRAINT proba_eroare_ultima CHECK (employee_id IS DISTINCT FROM 399) NOT VALID`)
  const fA = await FOTO(db)
  const xA = await salveaza(db, U.editor, cerere(1, W1, stA.versiune, [ech({ ref: 'z', denumire: 'Noua' }), ...dinStare(stA).map(e => ({ ...e, alocari: [...e.alocari.slice(1), om(zi(W1, 5), 399)] }))]))
  cere(xA.err === '23514', 'eroare forțată la ultima inserare: apelul pică (23514)')
  cere(await FOTO(db) === fA, 'eroare la ultima scriere: ZERO modificări (echipa nouă, ștergerile, jurnalul — toate anulate)')
  await caSuper(db, 'ALTER TABLE public.executie_plan_alocari DROP CONSTRAINT proba_eroare_ultima')
  // ── jurnal / operații: doar adăugare, chiar și pentru proprietar ──
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; UPDATE public.executie_plan_jurnal SET tip = tip')) || ''), 'jurnalul: UPDATE refuzat (și pentru postgres)')
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; DELETE FROM public.executie_plan_operatii')) || ''), 'operațiile: DELETE refuzat (și pentru postgres)')
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; TRUNCATE public.executie_plan_jurnal')) || ''), 'jurnalul: TRUNCATE refuzat')
  const nJ = await val(db, 'SELECT count(*)::int AS n FROM public.executie_plan_jurnal'), nO = await val(db, 'SELECT count(*)::int AS n FROM public.executie_plan_operatii')
  cere(nJ === nO && nJ >= 8, `un rând de jurnal pe fiecare operație (${nJ} / ${nO})`)
  // jurnalul: citit prin RLS doar pe proiectele permise
  const jr = await caRol(db, 'authenticated', U.restrans, 'SELECT DISTINCT proiect_id::int AS p FROM public.executie_plan_jurnal ORDER BY 1')
  cere(jr.rows && jr.rows.map(r => r.p).join() === '1', 'jurnalul prin RLS: contul restrâns vede doar proiectul 1')
  const jf = await caRol(db, 'authenticated', U.fara, 'SELECT count(*)::int AS n FROM public.executie_plan_alocari')
  cere(jf.rows && jf.rows[0].n === 0, 'fără modul: SELECT direct pe alocări = 0 rânduri (RLS)')
  // ── limita de 2.100 de alocări + 300 de mutări cronometrate ──
  const zilePl = [0, 1, 2, 3, 4, 5, 6].map(k => zi(W2, k))
  const mare = (n, inB) => [ech({ ref: 'm1', denumire: 'M1', alocari: [] }), ech({ ref: 'm2', denumire: 'M2', alocari: [] })]
  const e2101 = mare(); for (let i = 1; i <= 301; i++) for (const d of zilePl) e2101[0].alocari.push(om(d, i))
  cere((await salveaza(db, U.owner, cerere(3, W2, 0, e2101))).hint === 'PLAN_PREA_MULTE_ALOCARI', '2.107 alocări: PLAN_PREA_MULTE_ALOCARI')
  const e2100 = mare(); for (let i = 1; i <= 300; i++) for (const d of zilePl) e2100[0].alocari.push(om(d, i))
  let t = Date.now(); const sm = await salveaza(db, U.owner, cerere(3, W2, 0, e2100)); const tInc = Date.now() - t
  cere(sm.r && sm.r.modificari.alocari_adaugate === 2100, `2.100 de alocări într-o salvare (${tInc} ms pe PGlite)`)
  const stM = sm.r.stare
  const muta = dinStare(stM); muta[1].alocari = muta[0].alocari.filter(a => a.data === zi(W2, 2)); muta[0].alocari = muta[0].alocari.filter(a => a.data !== zi(W2, 2))
  t = Date.now(); const s300 = await salveaza(db, U.owner, cerere(3, W2, stM.versiune, muta)); const t300 = Date.now() - t
  cere(s300.r && s300.r.modificari.alocari_mutate === 300 && s300.r.modificari.alocari_adaugate === 0 && s300.r.modificari.alocari_scoase === 0, `300 de mutări într-un apel: ${t300} ms pe PGlite (WASM, un fir; pe clonă se măsoară cap-coadă)`)
  if (masoara) console.log(`  i   PGlite: 2.100 alocări noi = ${tInc} ms; 300 de mutări (din 2.100) = ${t300} ms`)
  // eroare de formă la ULTIMA alocare din 300 de mutări: nimic schimbat
  const fM = await FOTO(db)
  // (înlocuiește ultima dintre cele 300 de alocări mutate: totalul rămâne 2.100, sub plafon)
  const rau = dinStare(s300.r.stare); const iM = rau.findIndex(e => e.alocari.length === 300)
  rau[iM].alocari = rau[iM].alocari.slice(0, -1).concat([{ data: zi(W2, 2), employee_id: 0 }])
  const xr = await salveaza(db, U.owner, cerere(3, W2, s300.r.versiune, rau))
  cere(xr.hint === 'PLAN_ALOCARE_INVALIDA' && await FOTO(db) === fM, 'ultima alocare invalidă: refuz, nimic schimbat ' + (xr.hint || '') + ' ' + (xr.err || '') + ' ' + String(xr.msg || '').slice(0, 160))
  rau[iM].alocari = rau[iM].alocari.slice(0, -1).concat([{ data: zi(W2, 2), employee_id: 99999 }])
  const xn = await salveaza(db, U.owner, cerere(3, W2, s300.r.versiune, rau))
  cere(xn.hint === 'PLAN_RESURSA_NECUNOSCUTA' && await FOTO(db) === fM, 'ultima mutare cu un om inexistent: refuz, nimic schimbat ' + (xn.hint || xn.err || ''))
  await seteazaAzi(db, null)
  return ab
}

// ══ RULAREA ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0 — aplicarea')
  const db = await bazaNoua()
  const lantMd5 = await db.query(`SELECT p.proname, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.proname IN ('fn_executie_nod_drept', 'fn_executie_proiect_permis',
    'fn_executie_acces_nerestrans', 'fn_executie_acces_nerestrans_cont', 'fn_executie_acces_lista', 'fn_executie_acces_lista_cont') ORDER BY 1`)
  const asteptat = { fn_executie_nod_drept: '1f0faa030d0459412aafb6e1a024beff', fn_executie_proiect_permis: 'bd4320f76e9f36f492c7186c0a982155',
    fn_executie_acces_nerestrans: 'b863c5324684dbf4eb9af81474fbc4e1', fn_executie_acces_nerestrans_cont: '9a07e0089139e54ba5c6a0cfaaf093cc',
    fn_executie_acces_lista: 'd9e123a46b83530a7203d4a24da5cf9b', fn_executie_acces_lista_cont: 'e7cf9b852002a1c1cbe781772c33bf0c' }
  ok(lantMd5.rows.length === 6 && lantMd5.rows.every(r => asteptat[r.proname] === r.m), 'lanțul copiat din 20261209a are amprentele revizuite (aceleași ca 20261225a): ' + lantMd5.rows.map(r => r.proname + '=' + r.m).join(' '))
  const catInainte = await CATALOG(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runner-ului: refuz')
  // lanțul schimbat: refuz
  await caSuper(db, `CREATE OR REPLACE FUNCTION public.fn_executie_acces_lista_cont(p_profile uuid, p_scriere boolean) RETURNS bigint[] LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT '{}'::bigint[] $f$`)
  ok(/lantul de drept \(inainte\)/.test(await eroare(aplicaMig(db)) || ''), 'lanțul de drept schimbat: refuz')
  await caSuper(db, bloc('fn_executie_acces_lista_cont').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  // o coloană lipsă: refuz
  await caSuper(db, 'ALTER TABLE public.logistica_documente RENAME COLUMN active_id TO active_id_x')
  ok(/logistica_documente\.active_id lipseste/.test(await eroare(aplicaMig(db)) || ''), 'coloană citită lipsă: refuz cu numele ei')
  await caSuper(db, 'ALTER TABLE public.logistica_documente RENAME COLUMN active_id_x TO active_id')
  ok(await CATALOG(db) === catInainte, 'refuzurile n-au lăsat nimic în catalog')
  const j = await aplicaMig(db)
  ok(Array.isArray(j), 'aplicarea cu marcajul runner-ului: OK')
  ok(/exista deja \(reaplicare\)/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare: refuz')
  ok((await val(db, `SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_executie\\_plan\\_%' OR proname LIKE 'trg\\_executie\\_plan\\_%'`)) === 14, '14 funcții')
  // amprentele corpurilor (pentru revenire)
  const md5 = await db.query(`SELECT p.oid::regprocedure::text AS s, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.proname LIKE 'fn\\_executie\\_plan\\_%' OR p.proname LIKE 'trg\\_executie\\_plan\\_%' ORDER BY 1`)
  const lipsa = md5.rows.filter(r => !REV.includes(`'${r.m}'`))
  ok(lipsa.length === 0, 'revenirea cere exact corpurile din migrare (md5 fără CR): ' + (lipsa.length ? lipsa.map(r => r.s + '=' + r.m).join(' ') : 'toate 14'))
  const lipsaClona = md5.rows.filter(r => !CLONA.includes(`'${r.m}'`))
  ok(lipsaClona.length === 0, 'proba pentru clonă (S0) cere aceleași corpuri: ' + (lipsaClona.length ? lipsaClona.map(r => r.s + '=' + r.m).join(' ') : 'toate 14'))
  // amprenta structurii: blocul identic în migrare și revenire, iar valoarea din ambele = cea calculată pe tabelele create
  const STR = MIG.slice(MIG.indexOf('-- >>> STRUCTURA_20270328a'), MIG.indexOf('-- <<< STRUCTURA_20270328a'))
  ok(STR.length > 200 && REV.includes(STR), 'blocul STRUCTURA e identic în migrare și în revenire')
  await db.exec(STR)
  const mS = await val(db, 'SELECT md5(pg_temp.structura_20270328a()) AS m')
  await db.exec('DROP FUNCTION pg_temp.structura_20270328a()')
  ok(MIG.split(`'${mS}'`).length === 2 && REV.split(`'${mS}'`).length === 2, 'amprenta structurii tabelelor (migrare + revenire): ' + mS)
  // structura schimbată (o coloană în plus): revenirea refuză
  await caSuper(db, 'ALTER TABLE public.executie_plan_jurnal ADD COLUMN proba_x integer')
  ok(/structura tabelelor planului nu e cea pusa/.test(await eroare(revino(db)) || ''), 'revenire pe o structură schimbată (coloană adăugată): refuz')
  await caSuper(db, 'ALTER TABLE public.executie_plan_jurnal DROP COLUMN proba_x')
  // deriva de securitate pe tabele goale (Jakarinos r1 P2-4 + r2 P2-1): revenirea refuză ÎNAINTE de DROP, catalogul rămâne neschimbat
  const catAplicat = await CATALOG(db)
  for (const [nume, strica, repara] of [
    ['un trigger dezactivat', 'ALTER TABLE public.executie_plan_jurnal DISABLE TRIGGER executie_plan_jurnal_imuabil', 'ALTER TABLE public.executie_plan_jurnal ENABLE TRIGGER executie_plan_jurnal_imuabil'],
    ['o politică extinsă la anon', 'ALTER POLICY executie_plan_jurnal_citire ON public.executie_plan_jurnal TO authenticated, anon', 'ALTER POLICY executie_plan_jurnal_citire ON public.executie_plan_jurnal TO authenticated'],
    ['RLS oprit pe alocări', 'ALTER TABLE public.executie_plan_alocari DISABLE ROW LEVEL SECURITY', 'ALTER TABLE public.executie_plan_alocari ENABLE ROW LEVEL SECURITY'],
    ['FORCE RLS pe săptămâni', 'ALTER TABLE public.executie_plan_saptamani FORCE ROW LEVEL SECURITY', 'ALTER TABLE public.executie_plan_saptamani NO FORCE ROW LEVEL SECURITY'],
    ['INSERT acordat pe alocări', 'GRANT INSERT ON public.executie_plan_alocari TO authenticated', 'REVOKE INSERT ON public.executie_plan_alocari FROM authenticated'],
    ['SELECT WITH GRANT OPTION', 'GRANT SELECT ON public.executie_plan_saptamani TO authenticated WITH GRANT OPTION', 'REVOKE GRANT OPTION FOR SELECT ON public.executie_plan_saptamani FROM authenticated'],
    ['drept pe o coloană', 'GRANT UPDATE (sarcina) ON public.executie_plan_echipe TO authenticated', 'REVOKE UPDATE (sarcina) ON public.executie_plan_echipe FROM authenticated'],
    ['drept pe o secvență', 'GRANT USAGE ON SEQUENCE public.executie_plan_alocari_id_seq TO anon', 'REVOKE USAGE ON SEQUENCE public.executie_plan_alocari_id_seq FROM anon'],
    ['volatilitatea unei funcții', 'ALTER FUNCTION public.fn_executie_plan_stare(bigint, date) VOLATILE', 'ALTER FUNCTION public.fn_executie_plan_stare(bigint, date) STABLE'],
    ['o funcție internă făcută DEFINER', 'ALTER FUNCTION public.fn_executie_plan_valideaza(jsonb) SECURITY DEFINER', 'ALTER FUNCTION public.fn_executie_plan_valideaza(jsonb) SECURITY INVOKER'],
    ['EXECUTE cu grant option', 'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb) TO authenticated WITH GRANT OPTION', 'REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb) FROM authenticated'],
    ['lock_timeout scos de pe salvare', 'ALTER FUNCTION public.fn_executie_plan_salveaza_lot(jsonb) RESET lock_timeout', "ALTER FUNCTION public.fn_executie_plan_salveaza_lot(jsonb) SET lock_timeout = '1s'"],
    // jak r3 P2-2: trigger-ul imuabil restrâns la UPDATE OF tip (tgtype / funcția / argumentele identice, doar coloanele evenimentului)
    ['trigger-ul imuabil restrâns la UPDATE OF tip',
      'DROP TRIGGER executie_plan_jurnal_imuabil ON public.executie_plan_jurnal; CREATE TRIGGER executie_plan_jurnal_imuabil BEFORE UPDATE OF tip OR DELETE ON public.executie_plan_jurnal FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare()',
      'DROP TRIGGER executie_plan_jurnal_imuabil ON public.executie_plan_jurnal; CREATE TRIGGER executie_plan_jurnal_imuabil BEFORE UPDATE OR DELETE ON public.executie_plan_jurnal FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare()'],
    // jak r3 P2-2: trigger-ele interne ale cheilor străine dezactivate (alocări nu are trigger-e utilizator)
    ['cheile străine ale alocărilor dezactivate', 'ALTER TABLE public.executie_plan_alocari DISABLE TRIGGER ALL', 'ALTER TABLE public.executie_plan_alocari ENABLE TRIGGER ALL'],
    ['cheia străină dezactivată pe capătul referit', 'ALTER TABLE public.executie_plan_echipe DISABLE TRIGGER ALL', 'ALTER TABLE public.executie_plan_echipe ENABLE TRIGGER ALL'],
    // jak r4 P2: o regulă care suprimă scrierea jurnalului; plus moștenirea și identitatea de replicare (aceeași clasă de derivă administrativă)
    ['o regulă ON INSERT DO INSTEAD NOTHING pe jurnal', 'CREATE RULE proba_fara_jurnal AS ON INSERT TO public.executie_plan_jurnal DO INSTEAD NOTHING', 'DROP RULE proba_fara_jurnal ON public.executie_plan_jurnal'],
    ['un tabel copil care moștenește săptămânile', 'CREATE TABLE public.proba_copil_saptamani () INHERITS (public.executie_plan_saptamani)', 'DROP TABLE public.proba_copil_saptamani'],
    ['identitatea de replicare schimbată', 'ALTER TABLE public.executie_plan_alocari REPLICA IDENTITY FULL', 'ALTER TABLE public.executie_plan_alocari REPLICA IDENTITY DEFAULT'],
    // jak r5 P2: doar valoarea implicită a unui argument schimbată (corpul, proprietarul, ACL-ul identice: CREATE OR REPLACE)
    ['valoarea implicită a argumentului din refuz',
      `DO $m$ BEGIN EXECUTE replace(pg_get_functiondef('public.fn_executie_plan_refuz(text, text, text, jsonb)'::regprocedure), 'DEFAULT NULL::jsonb', 'DEFAULT ''{"x": 1}''::jsonb'); END $m$`,
      `DO $m$ BEGIN EXECUTE replace(pg_get_functiondef('public.fn_executie_plan_refuz(text, text, text, jsonb)'::regprocedure), 'DEFAULT ''{"x": 1}''::jsonb', 'DEFAULT NULL::jsonb'); END $m$`],
    // jak r6 P2-1..3: parametrii secvențelor, o secvență străină legată de o coloană a planului, colația cu același nume din altă schemă
    ['secvența echipelor cu MAXVALUE 2 CYCLE', 'ALTER SEQUENCE public.executie_plan_echipe_id_seq MAXVALUE 2 CYCLE', 'ALTER SEQUENCE public.executie_plan_echipe_id_seq NO MAXVALUE NO CYCLE'],
    ['secvența alocărilor cu INCREMENT 2', 'ALTER SEQUENCE public.executie_plan_alocari_id_seq INCREMENT BY 2', 'ALTER SEQUENCE public.executie_plan_alocari_id_seq INCREMENT BY 1'],
    ['o secvență străină OWNED BY o coloană a planului',
      'CREATE SEQUENCE public.contor_extern; ALTER SEQUENCE public.contor_extern OWNER TO postgres; ALTER SEQUENCE public.contor_extern OWNED BY public.executie_plan_echipe.ordine',
      'DROP SEQUENCE public.contor_extern'],
    ['colația „default” dintr-o altă schemă',
      'CREATE SCHEMA proba_audit; CREATE COLLATION proba_audit."default" FROM "C"; ALTER TABLE public.executie_plan_echipe ALTER COLUMN denumire TYPE text COLLATE proba_audit."default"',
      'ALTER TABLE public.executie_plan_echipe ALTER COLUMN denumire TYPE text COLLATE pg_catalog."default"; DROP COLLATION proba_audit."default"; DROP SCHEMA proba_audit'],
  ]) {
    await caSuper(db, strica)
    const cs = await CATALOG(db)
    const e = await eroare(revino(db)) || ''
    const neatins = (await CATALOG(db)) === cs
    await caSuper(db, repara)
    ok(/structura tabelelor planului nu e cea pusa de 20270328a/.test(e) && neatins, `revenire cu ${nume}: refuz, nimic șters (${e.slice(0, 90) || 'TRECE'})`)
  }
  ok(await CATALOG(db) === catAplicat, 'după reparările probelor de derivă, catalogul e cel aplicat')
  db.close()
  // aplicarea: un drept cu grant option strecurat înaintea postcondițiilor = refuz (postcondiția compară și grant option)
  {
    const db2 = await bazaNoua()
    const mGo = MIG.replace('-- ── 6. Postconditii', 'GRANT SELECT ON public.executie_plan_alocari TO authenticated WITH GRANT OPTION;\n-- ── 6. Postconditii')
    ok(mGo !== MIG && /20270328a post: structura tabelelor planului difera/.test(await eroare(aplicaMig(db2, mGo)) || ''), 'aplicare cu SELECT WITH GRANT OPTION: refuz în postcondiție (amprenta)')
    db2.close()
    // și verificarea explicită a drepturilor, singură (amprenta neutralizată), vede grant option
    const db3 = await bazaNoua()
    const fara = mGo.replace(/IF md5\(s\) IS DISTINCT FROM '[0-9a-f]{32}' THEN/, 'IF false THEN')
    ok(fara !== mGo && /20270328a post: tabelul executie_plan_alocari nu are/.test(await eroare(aplicaMig(db3, fara)) || ''), 'aplicare cu SELECT WITH GRANT OPTION, fără amprentă: refuz în verificarea drepturilor')
    db3.close()
  }
  // jak r3 P2-1: setarea sesiunii quote_all_identifiers nu schimbă amprenta (fixată în ambele scripturi și în funcția comună)
  {
    const QAI = '-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma\nSET LOCAL quote_all_identifiers = off;\n'
    const QAF = ' SET quote_all_identifiers = off AS $str$'
    ok(MIG.split(QAI).length === 2 && REV.split(QAI).length === 2 && MIG.split(QAF).length === 2 && REV.split(QAF).length === 2, 'quote_all_identifiers fixat o dată în fiecare script și în funcția comună')
    const db4 = await bazaNoua()
    await db4.exec('SET quote_all_identifiers = on')
    let pas = 'aplicare'
    try { await aplicaMig(db4); pas = 'revenire'; await revino(db4); pas = 're-aplicare'; await aplicaMig(db4); pas = 'gata' } catch (e) { pas += ': ' + e.message.slice(0, 120) }
    ok(pas === 'gata', 'sesiune cu quote_all_identifiers = on: aplicare → revenire → re-aplicare trec (' + pas + ')')
    db4.close()
    // mutantul: fără fixare, aplicarea cu off și revenirea cu on = refuz pe nedrept (dovada că fixarea e cea care contează)
    const db5 = await bazaNoua()
    const fixOff = t => t.split(QAI).join('').split(QAF).join(' AS $str$')
    await aplicaMig(db5, fixOff(MIG))
    await db5.exec('SET quote_all_identifiers = on')
    ok(/structura tabelelor planului nu e cea pusa/.test(await eroare(revino(db5, fixOff(REV))) || ''), 'mutantul fără fixare: revenirea cu quote_all_identifiers = on refuză (deci fixarea e necesară)')
    db5.close()
  }
}
if (ruleaza('t1')) {
  console.log('t1 — comportamentul')
  const db = await bazaNoua(); await aplicaMig(db)
  const ab = await verifica(db, { masoara: true })
  ok(ab.length === 0, 'comportamentul: ' + (ab.length ? ab.join(' | ') : 'toate verificările trec'))
  db.close()
}
if (ruleaza('t4')) {
  console.log('t4 — revenirea')
  const db = await bazaNoua()
  const cat0 = await CATALOG(db)
  ok(/tabelele planului lipsesc/.test(await eroare(revino(db)) || ''), 'revenire fără migrare: refuz')
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenire fără marcaj: refuz')
  // o funcție schimbată: refuz
  await caSuper(db, `CREATE OR REPLACE FUNCTION public.fn_executie_plan_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$ SELECT DATE '2027-01-06' $fn$`)
  ok(/nu e cea pusa de 20270328a/.test(await eroare(revino(db)) || ''), 'revenire cu o funcție schimbată: refuz')
  await seteazaAzi(db, null)
  // pe baza goală: catalog identic cu cel dinainte
  await revino(db)
  ok(await CATALOG(db) === cat0, 'apply → revenire: catalogul identic cu cel dinainte')
  await aplicaMig(db)
  const ab = await verifica(db)
  ok(ab.length === 0, 're-aplicare: același comportament ' + (ab.length ? ab.join(' | ') : ''))
  const fPlan = await FOTO(db)
  ok(/exista planuri de echipe salvate/.test(await eroare(revino(db)) || ''), 'revenire cu planuri salvate: refuz')
  ok(await FOTO(db) === fPlan, 'refuzul revenirii: planurile neatinse')
  db.close()
}
if (ruleaza('t5')) {
  console.log('t5 — mutanți ai migrării')
  const MUT = [
    ['fără CAS pe versiune', 'IF r_s.versiune IS DISTINCT FROM v_versiune THEN', 'IF false THEN'],
    ['fără garda zilelor trecute', "    IF v_n > 0 THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_ZI_TRECUTA',", "    IF false THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_ZI_TRECUTA',"],
    ['retry verificat DUPĂ versiune (cheia ignorată)', "      RETURN r_op.rezultat || jsonb_build_object('deja', true);", '      NULL;'],
    ['amprenta ignorată (aceeași cheie, alt conținut acceptat)', 'IF r_op.amprenta IS DISTINCT FROM p_amprenta OR r_op.tip IS DISTINCT FROM p_tip THEN', 'IF false THEN'],
    ['numele proiectului ascuns scurs', 'WHERE pr.id IN (SELECT DISTINCT alt.proiect_id FROM alt) AND public.fn_executie_nod_drept(pr.id, false)),', 'WHERE pr.id IN (SELECT DISTINCT alt.proiect_id FROM alt)),'],
    ['citire fără drept', "  IF public.fn_executie_nod_drept(p_proiect, false) IS NOT TRUE THEN", '  IF false THEN'],
    ['scriere cu dreptul de citire', "  IF public.fn_executie_nod_drept((p_cerere ->> 'proiect_id')::bigint, true) IS NOT TRUE THEN", "  IF public.fn_executie_nod_drept((p_cerere ->> 'proiect_id')::bigint, false) IS NOT TRUE THEN"],
    ['INSERT direct pentru authenticated', 'GRANT SELECT ON TABLE public.executie_plan_saptamani,', 'GRANT SELECT, INSERT ON TABLE public.executie_plan_saptamani,'],
    ['EXECUTE pe nucleu pentru authenticated', '  public.fn_executie_plan_copiaza_saptamana(jsonb) TO authenticated;', '  public.fn_executie_plan_copiaza_saptamana(jsonb), public.fn_executie_plan_aplica(jsonb, text, text, date, jsonb) TO authenticated;'],
    ['concediul: și motivul', "'avertisment',\n           c.data_start, c.data_sfarsit, NULL::jsonb", "'avertisment',\n           c.data_start, c.data_sfarsit, jsonb_build_object('motiv', c.observatii)"],
    ['ITP lipsă = valabil', "CASE WHEN i.exp IS NULL THEN 'necunoscut' ELSE 'avertisment' END", "'avertisment'"],
    ['unicitatea pe zi scoasă', 'CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq', 'CREATE INDEX executie_plan_alocari_om_zi_uq'],
    // jak r1: P1 (copiere retrimisă, sarcina efectivă) + P2 (jurnalul înainte / după)
    ['copierea retrimisă recunoscută abia după citirea sursei', '  IF v_gasit THEN', '  IF false THEN'],
    ['alocari_sarite_trecut nepăstrat în operație', "jsonb_build_object('alocari_sarite_trecut', v_sarite));", 'NULL);'],
    ['sarcina efectivă a trecutului ignorată', '         + (SELECT count(*) FROM ((SELECT * FROM efcur WHERE s IS NOT NULL', '         + 0 * (SELECT count(*) FROM ((SELECT * FROM efcur WHERE s IS NOT NULL'],
    ['sarcina pe zi trecută a unei echipe noi permisă', '         + (SELECT count(*) FROM cerz LEFT JOIN ech', '         + 0 * (SELECT count(*) FROM cerz LEFT JOIN ech'],
    ['echipa nouă începe lunea (sarcina acoperă trecutul)', 'r.sar, greatest(v_luni, v_azi), v_uid, v_uid)', 'r.sar, v_luni, v_uid, v_uid)'],
    ['jurnalul: „înainte” = „după”', "'sarcina', upd.s0)", "'sarcina', upd.s1)"],
    ['jurnalul: sarcina pe zi scoasă fără text', "jsonb_build_object('echipa_id', del.echipa_id, 'data', del.data, 'sarcina', del.sarcina)", "jsonb_build_object('echipa_id', del.echipa_id, 'data', del.data)"],
  ]
  for (const [nume, din, in_] of MUT) {
    if (!MIG.includes(din)) { ok(false, `mutantul „${nume}”: textul de înlocuit lipsește din migrare`); continue }
    const db = await bazaNoua()
    let prins
    try { await aplicaMig(db, MIG.replace(din, in_)); const ab = await verifica(db); prins = ab.length ? 'comportament: ' + ab[0] : null }
    catch (e) { prins = 'aplicare refuzată: ' + e.message.slice(0, 120) }
    ok(!!prins, `mutantul „${nume}” e prins (${prins || 'NU'})`)
    db.close()
  }
}
// t6: proba pentru CLONĂ (supabase/tests/20270328a_executie_plan_echipe_clona.sql) rulată aici, pe baza sintetică, cu „azi” real: forma ei
// SQL e validă, trece pe migrarea livrată și prinde câțiva mutanți (pe clonă o rulează coordonatoarea)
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
    const f0 = await FOTO(db)
    const r = await rulClona(db)
    for (const n of r.note.filter(n => /^(OK|NEACOPERIT) S/.test(n))) console.log('    · ' + n)
    ok(!r.err && /^PROBA_20270328a_GATA neacoperite=\d+$/.test(r.fin || ''), 'proba pentru clonă: trece pe migrarea livrată ' + (r.err || r.fin))
    ok(r.note.filter(n => /^OK S\d+:/.test(n)).length + r.note.filter(n => /^NEACOPERIT S/.test(n)).length >= 10, 'proba pentru clonă: toate scenariile S0..S9 raportate')
    ok(await FOTO(db) === f0, 'proba pentru clonă: nimic rămas după ROLLBACK')
    db.close()
  }
  {
    // clona fără coloanele opționale citite de S5b: ramura NEACOPERIT, nu eroare (Jakarinos r2 P2-4)
    const db = await bazaNoua(); await aplicaMig(db)
    await db.exec('RESET ROLE; ALTER TABLE public.hr_cereri_concediu DROP COLUMN observatii; ALTER TABLE public.hr_autorizatii DROP COLUMN numar_autorizatie;')
    const r = await rulClona(db)
    const n5b = r.note.filter(n => /^NEACOPERIT S5b:/.test(n)).length
    ok(!r.err && /^PROBA_20270328a_GATA neacoperite=\d+$/.test(r.fin || '') && n5b === 2,
      `proba pentru clonă fără coloanele opționale: trece, S5b NEACOPERIT de 2 ori (${r.err || r.fin}; ${n5b})`)
    db.close()
  }
  for (const [nume, din, in_] of [
    ['fără CAS pe versiune', 'IF r_s.versiune IS DISTINCT FROM v_versiune THEN', 'IF false THEN'],
    ['retry ignorat', "      RETURN r_op.rezultat || jsonb_build_object('deja', true);", '      NULL;'],
    ['concediul: și motivul', "'avertisment',\n           c.data_start, c.data_sfarsit, NULL::jsonb", "'avertisment',\n           c.data_start, c.data_sfarsit, jsonb_build_object('motiv', c.observatii)"],
    ['EXECUTE pe nucleu pentru authenticated', '  public.fn_executie_plan_copiaza_saptamana(jsonb) TO authenticated;', '  public.fn_executie_plan_copiaza_saptamana(jsonb), public.fn_executie_plan_aplica(jsonb, text, text, date, jsonb) TO authenticated;'],
    ['copierea retrimisă recunoscută abia după citirea sursei', '  IF v_gasit THEN', '  IF false THEN'],
    ['sarcina efectivă a trecutului ignorată', '         + (SELECT count(*) FROM ((SELECT * FROM efcur WHERE s IS NOT NULL', '         + 0 * (SELECT count(*) FROM ((SELECT * FROM efcur WHERE s IS NOT NULL'],
    ['RLS USING(true) pe alocări', 'ON public.executie_plan_alocari FOR SELECT TO authenticated\n  USING (public.fn_executie_nod_drept(proiect_id, false));', 'ON public.executie_plan_alocari FOR SELECT TO authenticated\n  USING (true);'],
    ['jurnalul: „înainte” = „după”', "'sarcina', upd.s0)", "'sarcina', upd.s1)"],
  ]) {
    const db = await bazaNoua()
    let prins = null
    try {
      // fără postcondițiile migrării (altfel mutantul de drepturi e refuzat la aplicare și proba de clonă nu se mai vede)
      await aplicaMig(db, MIG.replace(din, in_).replace(/\nDO \$post\$[\s\S]*?\nEND \$post\$;\n/, '\n'))
      // fără amprentele corpurilor din S0 (altfel orice mutant de corp e „prins” doar de amprentă): prinderea trebuie să vină din comportament
      const r = await rulClona(db, CLONA.replace(MD5_S0, 'OR false'))
      prins = r.err ? r.err.slice(0, 110) : null
    } catch (e) { prins = 'aplicare refuzată (nu se vede proba): ' + e.message.slice(0, 80) }
    ok(!!prins && !/^aplicare/.test(prins), `proba pentru clonă prinde mutantul „${nume}” (${prins || 'NU'})`)
    db.close()
  }
}
console.log(`\n${nrOk} OK, ${esec} NU`)
if (esec) process.exit(1)
