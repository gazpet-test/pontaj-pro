// Proba LOCALĂ a migrării 20270328a (Execuție / fila „Echipe”: planul echipelor, preluat de pe o zi pe alta) pe PGlite (PostgreSQL 17) — NU atinge
// nicio bază reală. Baza: rolurile Supabase (anon / authenticated / service_role BYPASSRLS, privilegiile implicite ALL pe tabele / secvențe /
// funcții noi, ca pe Supabase), auth.uid() din claim-ul sub, postgres NOSUPERUSER ca proprietar, scheletul
// supabase/tests/20270328a_executie_plan_echipe_schelet.sql + lanțul de drept copiat VERBATIM din 20261209a + date SINTETICE.
// „Azi” e fixat de probă (fn_executie_plan_azi înlocuită de superuser cu o dată fixă, apoi pusă la loc înainte de revenire): miercuri 2027-01-06.
// Logica de referință a ecranului: src/echipePlan/echipePlanLogica.js (diferente / aplicaDiferente / echipeSchimbate / preiaPlan), cu bifa
// „completă” din PR #1561 (îmbinat; contractul bifei = decizia owner-ului 30.12.2026); opțional --logica <cale> pentru altă versiune.
// Secțiuni (--sectiune t0,t1,t2,t4,t5,t6; implicit toate):
//   t0  aplicarea: refuzurile (fără marcaj, lanțul de drept schimbat, coloană lipsă), aplicarea, a doua aplicare refuzată, amprentele, derivele
//   t1  comportamentul ca utilizator: drepturi, preluarea (citirea nu scrie; materializarea la prima salvare; sursa veche = refuz; weekend, sărbători,
//       săptămână nouă, lună fără plan, excepție nepreluată, două sesiuni), zilele trecute, sarcina fixată, bifa „completă”, refuzurile lui
//       aplicaDiferente (și ale serverului), listele (pontaj, alimentări), disponibilitatea, date sensibile absente, atomicitate, jurnal,
//       ECHIVALENȚA cu echipePlanLogica.js pe secvențe aleatoare (aceleași diferențe prin JS și prin RPC = același plan)
//   t2  volume: 200 de utilaje, 100 de oameni pe zi, 12 luni de pontaj și alimentări; o săptămână plină (2.100 de mutări) cronometrată
//   t4  revenirea: refuz cu planuri salvate / fără marcaj / cu o funcție schimbată; pe baza goală: starea identică cu cea dinainte; re-aplicarea
//   t5  MUTANȚI ai migrării (fiecare TREBUIE prins de postcondiții sau de comportament)
//   t6  proba pentru clonă (supabase/tests/20270328a_executie_plan_echipe_clona.sql), rulată pe PGlite + mutanți
// Rulare (din rădăcina repo-ului): node supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs --pglite <folder cu node_modules/@electric-sql/pglite>
//   (sau PGLITE_DIR=<folder>); opțional --logica <echipePlanLogica.js>
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const PGLITE_DIR = arg('--pglite') ? resolve(arg('--pglite')) : process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270328a_executie_plan_echipe', NUME_REV = NUME + '_ROLLBACK'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME_REV}.sql`)
const SCHELET = citeste('supabase/tests/20270328a_executie_plan_echipe_schelet.sql')
const CLONA = citeste('supabase/tests/20270328a_executie_plan_echipe_clona.sql')
const ACCES = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql')
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t4,t5,t6').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// ── logica ecranului (referința) ──
const LOGICA = arg('--logica') ? resolve(arg('--logica')) : join(ROOT, 'src/echipePlan/echipePlanLogica.js')
const L = await import(pathToFileURL(LOGICA).href)
const { norm } = await import(pathToFileURL(join(dirname(LOGICA), '..', 'lib', 'diacritice.js')).href)
const ARE_BIFA = typeof L.marcheazaCompleta === 'function'
// JSON cu cheile sortate (jsonb își ordonează cheile după lungime: comparațiile se fac pe forma canonică)
const canon = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(q => [q, v[q]])) : v))
console.log(`logica ecranului: ${LOGICA}${ARE_BIFA ? '' : ' (FĂRĂ bifa „completă” din #1561)'}`)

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
const zi = (luni, k) => { const d = new Date(luni + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) }
// WP = săptămâna trecută (conține 1–2 ianuarie, sărbători), W0 = săptămâna curentă (luni, marți trecute), W1..W5 viitoare
const WP = '2026-12-28', W0 = '2027-01-04', W1 = '2027-01-11', W2 = '2027-01-18', W3 = '2027-01-25', W4 = '2027-02-01', W8 = '2027-03-01'
let nCheie = 0
const cheie = () => `0000000c-0000-4000-8000-${String(++nCheie).padStart(12, '0')}`
const SECRETE = ['CNP_SECRET', 'SALARIU_SECRET', 'MOTIV_MEDICAL_SECRET', 'TIP_CONCEDIU_SECRET', 'AUT_NR_SECRET', 'DIAGNOSTIC_SECRET', 'PDF_SECRET',
  'FISIER_AUT_SECRET', '987654321', 'CO_SECRET', 'CM_SECRET', 'CARD_SECRET', 'SOFER_SECRET', '55555.5']
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T', false), ('${U.viewer}', 'VIEWER_T', false),
  ('${U.fara}', 'FARA_T', false), ('${U.restrans}', 'RESTRANS_T', false), ('${U.strain}', 'STRAIN_T', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.editor}', 'executie', 'editor'), ('${U.viewer}', 'executie', 'viewer'),
  ('${U.restrans}', 'executie', 'editor'), ('${U.fara}', 'logistica', 'admin'), ('${U.strain}', 'executie', 'editor');
INSERT INTO public.executie_proiecte (id, nume, site_id) OVERRIDING SYSTEM VALUE VALUES (1, 'PROIECT_TEST_A', 101), (2, 'PROIECT_ASCUNS_B', 102),
  (3, 'PROIECT_TEST_C', NULL), (4, 'PROIECT_TEST_D', 104);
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
  (1, 14, 'AUT_NR_SECRET', DATE '2028-01-01', false, NULL), (1, 15, 'AUT_NR_SECRET', DATE '2020-01-01', false, NULL);
-- pontajul șantierului 101 (proiectul 1): joi 31.12 prezenți 30 (07:10), 31 (07:05); sâmbătă 02.01 doar o absență (nu e zi de referință);
-- luni 04.01: 20 (08:00), 21 (07:30) prezenți, 22 absent; marți 05.01: 21 (06:30), 20 (06:45), 23 (fără oră = la coadă); alt șantier: 40
INSERT INTO public.pontaj_records (employee_id, site_id, date, norma, ore, created_at) VALUES
  (30, 101, DATE '2026-12-31', NULL, 8, TIMESTAMPTZ '2026-12-31 07:10+02'), (31, 101, DATE '2026-12-31', '', 8, TIMESTAMPTZ '2026-12-31 07:05+02'),
  (30, 101, DATE '2027-01-02', 'CO_SECRET', NULL, TIMESTAMPTZ '2027-01-02 07:00+02'),
  (20, 101, DATE '2027-01-04', NULL, 8, TIMESTAMPTZ '2027-01-04 08:00+02'), (21, 101, DATE '2027-01-04', '  ', 8, TIMESTAMPTZ '2027-01-04 07:30+02'),
  (22, 101, DATE '2027-01-04', 'CM_SECRET', NULL, TIMESTAMPTZ '2027-01-04 07:00+02'),
  (21, 101, DATE '2027-01-05', NULL, 8, TIMESTAMPTZ '2027-01-05 06:30+02'), (20, 101, DATE '2027-01-05', NULL, 8, TIMESTAMPTZ '2027-01-05 06:45+02'),
  (23, 101, DATE '2027-01-05', NULL, 8, NULL), (40, 102, DATE '2027-01-05', NULL, 8, TIMESTAMPTZ '2027-01-05 06:00+02');
-- alimentările: 1 aici 03.01 + alt șantier 05.01 (mai recent); 2 aici 04.01 + alt șantier 20.12 (mai vechi); 3 doar fără șantier 02.01;
-- 5 aici 01.10 + alt șantier 05.10 (în afara ferestrei de 60 de zile)
INSERT INTO public.logistica_alimentari (active_id, site_id, data_alimentare, litri, pret_litru, card_nr, sofer_nume) VALUES
  (1, 101, DATE '2027-01-03', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'), (1, 102, DATE '2027-01-05', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'),
  (2, 101, DATE '2027-01-04', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'), (2, 102, DATE '2026-12-20', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'),
  (3, NULL, DATE '2027-01-02', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'),
  (5, 101, DATE '2026-10-01', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'), (5, 102, DATE '2026-10-05', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET'),
  (9, 101, DATE '2027-01-12', 55555.5, 7.77, 'CARD_SECRET', 'SOFER_SECRET');`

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

// ── punțile ecran ↔ server (ce va face adaptorul ecranului în PR 3) ──
const interval = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k)
const RES = [...interval(1, 60).map(i => ({ cheie: 'o:' + i })), ...interval(1, 20).map(i => ({ cheie: 'u:' + i }))]
const cheieDin = a => (a.employee_id != null ? 'o:' + a.employee_id : 'u:' + a.active_id)
const sId = x => (x === null || x === undefined ? null : String(x))
// starea citită (salvată sau preluată) → planul ecranului (id-urile echipelor ca text, toate resursele listei)
function planDin(st, resurse = RES) {
  const zile = L.zileSaptamana(st.luni), al = {}, bz = {}
  for (const a of st.alocari) {
    const c = cheieDin(a), i = zile.indexOf(a.data)
    if (i < 0) throw new Error('alocare în afara săptămânii: ' + JSON.stringify(a))
    ;(al[c] ||= Array(7).fill(null))[i] = sId(a.echipa_id)
    ;(bz[c] ||= Array(7).fill(null))[i] = sId(a.echipa_baza_id)
  }
  const r = L.creeazaPlan({ saptamana: st.luni, resurse, echipe: st.echipe.map(e => ({ id: String(e.id), nume: e.nume, sarcina: e.sarcina, completa: e.completa })),
    alocare: al, baza: bz, preluatDin: st.preluat_din })
  if (r.corectii.length) throw new Error('planDin: corecții ' + JSON.stringify(r.corectii.slice(0, 3)))
  return r.plan
}
const cerereDin = (st, ini, cur, k = cheie()) => ({ proiect_id: st.proiect_id, luni: st.luni, versiune: st.versiune, cheie: k, sursa: st.sursa, diferente: L.diferente(ini, cur) })
// id-urile ecranului → id-urile serverului după salvare (echipele noi + echipele preluate la materializare)
const hartaDin = rez => Object.fromEntries([...Object.entries(rez.echipe_noi || {}), ...Object.entries(rez.echipe_preluate || {})].map(([k, v]) => [k, String(v)]))
// același plan? (echipele în ordine: id, nume, sarcină, bifa; fiecare resursă × zi: ce se vede și baza)
function comparaPlanuri(srv, js, harta = {}) {
  const t = x => (x === null ? null : (harta[x] ?? x))
  const ej = JSON.stringify(js.echipe.map(e => [t(e.id), e.nume, e.sarcina, e.completa === true]))
  const es = JSON.stringify(srv.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa === true]))
  if (ej !== es) return `echipe: js ${ej.slice(0, 300)} ≠ server ${es.slice(0, 300)}`
  for (const c of new Set([...js.ordine, ...srv.ordine])) for (let i = 0; i < 7; i++) {
    const a = t(js.alocare[c]?.[i] ?? null), b = srv.alocare[c]?.[i] ?? null, ab = t(js.baza[c]?.[i] ?? null), bb = srv.baza[c]?.[i] ?? null
    if (a !== b || ab !== bb) return `${c} ziua ${i}: js ${a}/${ab} ≠ server ${b}/${bb}`
  }
  return null
}
const pas = (rez, m) => { if (!rez.ok) throw new Error(`pasul ecranului „${m}” refuzat: ${rez.motiv}`); return rez.plan }
// un pas aleator al ecranului (mutare / echipă nouă / redenumire / sarcină / dizolvare / bifă); refuzurile logicii lasă planul neschimbat
function pasAleator(rnd, p, azi, k) {
  const alege = a => a[Math.floor(rnd() * a.length)]
  const y = rnd(), ech = p.echipe
  if (y < 0.55 || !ech.length) {
    const n = 1 + Math.floor(rnd() * 4), chei = [...new Set(Array.from({ length: n }, () => alege(p.ordine)))]
    const tinta = rnd() < 0.2 || !ech.length ? null : alege(ech).id
    return L.muta(p, chei, tinta, { mod: alege(['de_la', 'de_la', 'zi', 'saptamana']), zi: alege(p.zile), azi })
  }
  if (y < 0.64) return ech.length >= 14 ? { plan: p, ok: false } : L.echipaNoua(p, alege(['Echipa ', 'Echipă Ștefan ', 'Sudură ']) + k, rnd() < 0.5 ? null : { tip: alege(L.TIPURI_SARCINA), valoare: 'Sarcina ' + k }, { azi })
  if (y < 0.70) return L.redenumeste(p, alege(ech).id, alege(['Redenumita ', 'Țeavă ']) + k, { azi })
  if (y < 0.77) return L.seteazaSarcina(p, alege(ech).id, rnd() < 0.2 ? null : { tip: alege(L.TIPURI_SARCINA), valoare: 'S' + k }, { azi })
  if (y < 0.83) return L.dizolva(p, alege(ech).id, { azi })
  if (ARE_BIFA) return L.marcheazaCompleta(p, alege(ech).id, rnd() < 0.7, { azi })
  return { plan: p, ok: false }
}

// ══ comportamentul (după 20270328a), ca utilizator; întoarce lista abaterilor ═══════════════════════════════════════════════════════
// o excepție în probă (ex. un mutant care lasă să treacă o scriere refuzată, iar pașii următori nu mai găsesc starea așteptată) se
// adaugă DUPĂ abaterile deja găsite: raportul mutanților arată prima verificare căzută, nu căderea probei
let nrVerificari = 0
async function verifica(db, opt = {}) {
  const ab = []
  nrVerificari = 0
  try { await verificaPasi(db, ab, opt) } catch (e) { ab.push('excepție în probă: ' + String(e?.message || e).slice(0, 160)) }
  return ab
}
async function verificaPasi(db, ab, { echivalenta = 4 } = {}) {
  const cere = (c, m) => { nrVerificari++; if (!c) ab.push(m) }
  const st = async (uid, proiect, luni, res = null) => { const x = await citire(db, uid, proiect, luni, res); if (!x.r) throw new Error(`citire ${proiect}/${luni}: ${x.err} ${x.hint || ''} ${x.msg || ''}`); return x.r }
  // salvarea + verificarea echivalenței: planul serverului după salvare = aplicaDiferente(inițial, diferențe) = planul ecranului
  const salveazaEchiv = async (uid, s0, ini, cur, m) => {
    const c = cerereDin(s0, ini, cur)
    let js = null; try { js = L.aplicaDiferente(ini, c.diferente) } catch (e) { throw new Error(`${m}: aplicaDiferente refuză: ${e.message}`) }
    const x = await salveaza(db, uid, c)
    if (!x.r) { cere(false, `${m}: serverul refuză ce JS acceptă: ${x.hint || x.err} ${String(x.msg || '').slice(0, 140)}`); return { x, c } }
    const srv = planDin(x.r.stare), h = hartaDin(x.r)
    const d1 = comparaPlanuri(srv, js, h), d2 = comparaPlanuri(srv, cur, h)
    cere(!d1 && !d2, `${m}: planul serverului = aplicaDiferente = ecranul (${d1 || d2 || ''})`)
    return { x, c, srv, h }
  }
  // ── 1. săptămâna trecută WP salvată cu „azi” = lunea ei (proiectul 1, prima salvare fără sursă) ──
  await seteazaAzi(db, WP)
  const sP0 = (await st(U.editor, 1, WP)).stare
  cere(sP0.versiune === 0 && sP0.sursa === null && sP0.preluat_din === null && sP0.echipe.length === 0 && sP0.alocari.length === 0,
    'proiect fără niciun plan: versiunea 0, fără sursă, gol: ' + JSON.stringify(sP0).slice(0, 160))
  const iP = planDin(sP0)
  let p = iP, r
  r = L.echipaNoua(p, 'Echipa A', { tip: 'tronson', valoare: 'T1' }); p = pas(r, 'A'); const nA = r.id
  r = L.echipaNoua(p, 'Echipa B'); p = pas(r, 'B'); const nB = r.id
  p = pas(L.muta(p, ['o:20', 'o:21', 'u:1'], nA, { mod: 'saptamana' }), 'muta A')
  p = pas(L.muta(p, ['o:22', 'o:27'], nB, { mod: 'saptamana' }), 'muta B')
  p = pas(L.muta(p, ['o:23'], nA, { mod: 'zi', zi: zi(WP, 6) }), 'excepție „doar ziua” duminică (nu se preia)')
  p = pas(L.muta(p, ['o:27'], null, { mod: 'zi', zi: zi(WP, 6) }), 'o:27 liber doar duminică (baza B se preia)')
  p = pas(L.muta(p, ['o:21'], nB, { mod: 'zi', zi: zi(WP, 6) }), 'o:21 doar duminică în B (baza A se preia)')
  p = pas(L.muta(p, ['o:28'], nA, { mod: 'de_la', zi: zi(WP, 0) }), 'o:28 în A')
  p = pas(L.muta(p, ['o:28'], null, { mod: 'de_la', zi: zi(WP, 5) }), 'o:28 scos de sâmbătă (weekend: nu se preia)')
  const eP = await salveazaEchiv(U.editor, sP0, iP, p, 'WP prima salvare')
  cere(eP.x.r?.versiune === 1 && eP.x.r.modificari.materializata === true && eP.x.r.preluat_din === null && eP.x.r.modificari.alocari_preluate === 0,
    'WP prima salvare: versiunea 1, fără sursă: ' + JSON.stringify(eP.x.r?.modificari || eP.x))
  const idA = eP.h[nA], idB = eP.h[nB]
  const planWP = eP.srv
  await seteazaAzi(db, AZI)
  const fotoWP = JSON.stringify((await st(U.editor, 1, WP)).stare)

  // ── 2. drepturile la citire + citirea preluată NU scrie ──
  const f0 = await FOTO(db)
  const cOwner = await st(U.owner, 1, W0)
  cere(cOwner.ok && cOwner.poate_scrie === true && cOwner.azi === AZI, 'owner citește proiectul 1, poate scrie, azi = ' + AZI)
  const cView = await citire(db, U.viewer, 1, W0)
  cere(cView.r && cView.r.poate_scrie === false, 'viewer citește, fără drept de scriere')
  cere((await citire(db, U.fara, 1, W0)).err === '42501', 'cont fără modulul Execuție: citire refuzată (42501)')
  cere((await citire(db, U.restrans, 2, W0)).err === '42501', 'cont restrâns pe proiectul 1: proiectul 2 refuzat (42501)')
  cere((await citire(db, U.restrans, 1, W0)).r?.ok === true, 'cont restrâns: proiectul lui se citește')
  cere((await citire(db, U.editor, 999, W0)).err === '42501', 'proiect inexistent = același refuz ca fără drept (42501)')
  cere((await citire(db, null, 1, W0, null, 'anon')).err === '42501', 'anon: fără EXECUTE (42501)')
  cere((await citire(db, null, 1, W0, null, 'service_role')).err === '42501', 'service_role: fără EXECUTE (42501)')
  cere((await citire(db, U.editor, 1, '2027-01-05')).hint === 'PLAN_LUNI_INVALIDA', 'o zi care nu e luni: PLAN_LUNI_INVALIDA')
  // W0 nu are plan propriu: se preia din duminica lui WP (03.01, după sărbătorile de 1–2 ianuarie), din componenta de BAZĂ
  const s0 = cOwner.stare
  cere(s0.versiune === 0 && s0.saptamana_id === null && s0.preluat_din === zi(WP, 6) && JSON.stringify(s0.sursa) === JSON.stringify({ zi: zi(WP, 6), versiune: 1 }),
    'W0 preluată din duminica WP (sursa = {zi, versiune}): ' + JSON.stringify({ v: s0.versiune, p: s0.preluat_din, s: s0.sursa }))
  cere(s0.echipe.map(e => [String(e.id), e.nume, e.completa, e.prima_zi].join('|')).join(',') === `${idA}|Echipa A|false|${W0},${idB}|Echipa B|false|${W0}`,
    'W0 preluată: aceleași echipe (id-urile sursei), nebifate, prima zi = luni')
  const jsW0 = L.preiaPlan({ sursa: L.ziPlanificata(planWP, 6), saptamana: W0, resurse: RES }).plan
  const pW0 = planDin(s0)
  cere(!comparaPlanuri(pW0, jsW0), 'W0 preluată = preiaPlan(ziPlanificata(WP, duminică)) din ecran: ' + (comparaPlanuri(pW0, jsW0) || ''))
  cere(!pW0.alocare['o:23'].some(Boolean) && pW0.alocare['o:27'].every(x => x === String(idB)) && pW0.alocare['o:21'].every(x => x === String(idA)) && !pW0.alocare['o:28'].some(Boolean),
    'excepțiile de duminică nu se preiau (o:23 nicăieri, o:21 în A nu în B); baza de sub excepție (o:27 în B) se preia; cel scos din weekend (o:28) nu')
  // o lună fără plan / o săptămână lipsă: W3 și W8 se preiau tot din ultima zi planificată (duminica WP)
  const s3 = (await st(U.editor, 1, W3)).stare, s8 = (await st(U.editor, 1, W8)).stare
  cere(s3.preluat_din === zi(WP, 6) && s8.preluat_din === zi(WP, 6) && !comparaPlanuri(planDin(s8), L.preiaPlan({ sursa: L.ziPlanificata(planWP, 6), saptamana: W8, resurse: RES }).plan),
    'săptămână / lună fără plan: preluarea din ultima zi planificată, oricât de departe')
  cere((await st(U.editor, 1, '2026-12-21')).stare.sursa === null, 'înaintea primului plan: nimic de preluat')
  cere(await FOTO(db) === f0, 'citirile (inclusiv cele preluate) n-au scris NIMIC')

  // ── 3. DML direct refuzat (orice tabel, orice rol al aplicației) ──
  for (const rol of ['authenticated', 'anon', 'service_role']) {
    for (const t of ['executie_plan_saptamani', 'executie_plan_alocari', 'executie_plan_operatii', 'executie_plan_jurnal']) {
      const x = await caRol(db, rol, U.owner, `DELETE FROM public.${t}`)
      cere(x.err === '42501', `${rol}: DELETE direct pe ${t} refuzat (42501), primit ${x.err}`)
    }
    const x = await caRol(db, rol, U.owner, `INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (1, '${W4}', '${U.owner}', '${U.owner}')`)
    cere(x.err === '42501', `${rol}: INSERT direct refuzat (42501)`)
  }
  cere((await caRol(db, 'anon', null, 'SELECT count(*) FROM public.executie_plan_alocari')).err === '42501', 'anon: fără SELECT pe alocări')
  cere((await caRol(db, 'authenticated', U.owner, 'SELECT count(*) FROM public.executie_plan_operatii')).err === '42501', 'authenticated: fără SELECT pe operații')

  // ── 4. prima salvare în W0 = materializarea (azi miercuri: luni, marți trecute) ──
  let p0 = pW0
  r = L.echipaNoua(p0, 'Echipa C', null, { azi: AZI }); p0 = pas(r, 'C'); const nC = r.id
  p0 = pas(L.muta(p0, ['o:24'], String(idB), { mod: 'de_la', zi: AZI, azi: AZI }), 'o:24 în B de azi')
  p0 = pas(L.muta(p0, ['o:21'], nC, { mod: 'zi', zi: zi(W0, 3), azi: AZI }), 'o:21 doar joi în C (excepție)')
  p0 = pas(L.seteazaSarcina(p0, String(idA), { tip: 'text', valoare: 'T2' }, { azi: AZI }), 'sarcina A schimbată miercuri')
  p0 = pas(L.redenumeste(p0, String(idB), 'Echipa Beta', { azi: AZI }), 'B redenumită')
  const c0 = cerereDin(s0, pW0, p0)
  // drepturi la scriere
  cere((await salveaza(db, U.viewer, c0)).err === '42501', 'viewer: salvare refuzată (42501)')
  cere((await salveaza(db, U.fara, c0)).err === '42501', 'fără modul: salvare refuzată (42501)')
  cere((await salveaza(db, U.restrans, { ...c0, proiect_id: 2 })).err === '42501', 'restrâns: salvare pe alt proiect refuzată (42501)')
  cere((await salveaza(db, null, c0, 'anon')).err === '42501', 'anon: salvare refuzată')
  // sursa: lipsă / altă versiune / la o săptămână cu plan = refuz
  cere((await salveaza(db, U.editor, { ...c0, cheie: cheie(), sursa: null })).hint === 'PLAN_VERSIUNE', 'materializare fără sursa văzută (null): PLAN_VERSIUNE')
  cere((await salveaza(db, U.editor, { ...c0, cheie: cheie(), sursa: { zi: zi(WP, 6), versiune: 7 } })).hint === 'PLAN_VERSIUNE', 'sursa cu altă versiune: PLAN_VERSIUNE')
  cere((await salveaza(db, U.editor, { ...c0, cheie: cheie(), sursa: { zi: zi(WP, 5), versiune: 1 } })).hint === 'PLAN_CERERE_INVALIDA', 'sursa pe o zi care nu e duminică: refuz de formă')
  // o mutare pe marți (trecut), făcută de un ecran fără „azi”: serverul refuză (regula zilelor trecute e a serverului)
  const pTr = pas(L.muta(pW0, ['o:25'], String(idA), { mod: 'zi', zi: zi(W0, 1) }), 'o:25 marți (fără azi)')
  cere((await salveaza(db, U.editor, cerereDin(s0, pW0, pTr))).hint === 'PLAN_ZI_TRECUTA', 'mutare pe marți (trecut): PLAN_ZI_TRECUTA')
  cere(await FOTO(db) === f0, 'refuzurile dinaintea materializării: nimic scris (nici antetul săptămânii)')
  // două sesiuni care materializează aceeași săptămână: a doua (aceeași versiune 0, aceeași sursă) = PLAN_VERSIUNE, nimic scris
  const cB = cerereDin(s0, pW0, pas(L.muta(pW0, ['o:29'], String(idA), { mod: 'de_la', zi: AZI, azi: AZI }), 'sesiunea B'))
  const e0 = await salveazaEchiv(U.editor, s0, pW0, p0, 'W0 materializare')
  const m0 = e0.x.r?.modificari || {}
  cere(e0.x.r?.versiune === 1 && m0.materializata === true && m0.alocari_preluate === 5 * 7 && e0.x.r.preluat_din === zi(WP, 6)
       && Object.keys(e0.x.r.echipe_preluate).sort().join() === [String(idA), String(idB)].sort().join() && m0.sarcini_zi_fixate === 2,
    'W0 materializată: versiunea 1, 35 de alocări preluate, echipele sursei mapate, 2 zile cu sarcina fixată: ' + JSON.stringify(e0.x.r ? { m0, p: e0.x.r.preluat_din, e: e0.x.r.echipe_preluate } : e0.x))
  const f1 = await FOTO(db)
  const xB = await salveaza(db, U.owner, cB)
  cere(xB.hint === 'PLAN_VERSIUNE' && await FOTO(db) === f1, 'a doua sesiune care materializa aceeași săptămână: PLAN_VERSIUNE, nimic scris')
  // retry cu aceeași cheie (răspuns pierdut); aceeași cheie cu alt conținut; aceeași cheie la alt autor
  const xR = await salveaza(db, U.editor, e0.c)
  cere(xR.r?.deja === true && xR.r.versiune === 1 && JSON.stringify(xR.r.echipe_preluate) === JSON.stringify(e0.x.r?.echipe_preluate) && await FOTO(db) === f1,
    'retry cu aceeași cheie: deja = true, același rezultat, nimic în plus')
  cere((await salveaza(db, U.editor, { ...cB, cheie: e0.c.cheie })).hint === 'PLAN_CHEIE_ALT_CONTINUT', 'aceeași cheie, alt conținut: PLAN_CHEIE_ALT_CONTINUT')
  cere((await salveaza(db, U.owner, e0.c)).hint === 'PLAN_VERSIUNE', 'aceeași cheie la alt autor: cerere nouă (aici: versiune veche)')
  const sW0 = (await st(U.editor, 1, W0)).stare
  const hA = e0.h[String(idA)], hB = e0.h[String(idB)]
  const eA0 = sW0.echipe.find(e => String(e.id) === hA)
  cere(sW0.sursa === null && sW0.preluat_din === zi(WP, 6) && eA0?.sarcina?.valoare === 'T2'
       && JSON.stringify(eA0.zile) === JSON.stringify([{ data: zi(W0, 0), sarcina: { tip: 'tronson', valoare: 'T1' } }, { data: zi(W0, 1), sarcina: { tip: 'tronson', valoare: 'T1' } }]),
    'W0 salvată: preluat_din păstrat, sarcina nouă T2, luni / marți fixate pe T1 (trecutul nu se schimbă): ' + JSON.stringify(eA0))
  const pS = planDin(sW0)
  cere(pS.alocare['o:20'][0] === hA && pS.alocare['o:20'][1] === hA && !pS.alocare['o:24'][0] && !pS.alocare['o:24'][1] && pS.alocare['o:24'][2] === hB,
    'zilele trecute ale W0 = preluarea (o:20 în A luni / marți), o:24 doar de azi')
  cere(JSON.stringify((await st(U.editor, 1, WP)).stare) === fotoWP, 'WP (sursa) neschimbată de materializare')
  const jM = await val(db, `SELECT jsonb_build_object('p', preluare, 'z', sarcini_zi, 'e', echipe) AS j FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
  cere(jM && jM.p.din === zi(WP, 6) && jM.p.alocari === 35 && jM.z.fixate.length === 2 && jM.e.redenumite[0]?.de === 'Echipa B' && jM.e.redenumite[0]?.la === 'Echipa Beta'
       && jM.e.sarcini[0]?.de?.valoare === 'T1' && jM.e.noi[0]?.ref === nC,
    'jurnalul materializării: preluarea (din, alocări), sarcinile fixate, redenumirea, sarcina înainte / după, echipa nouă cu ref: ' + JSON.stringify(jM).slice(0, 200))
  // versiune veche după materializare; sursa dată la o săptămână cu plan
  cere((await salveaza(db, U.editor, { ...cerereDin(sW0, pS, pS), versiune: 0, sursa: s0.sursa })).hint === 'PLAN_VERSIUNE', 'versiune 0 pe o săptămână deja salvată: PLAN_VERSIUNE')
  cere((await salveaza(db, U.editor, { ...cerereDin(sW0, pS, pS), sursa: s0.sursa })).hint === 'PLAN_CERERE_INVALIDA', 'sursă trimisă la o săptămână cu plan: refuz de formă')

  // ── 5. W1 se preia din duminica W0 (după schimbările de azi): numele nou, sarcina nouă, baza; excepția de joi nu ──
  const s1 = (await st(U.editor, 1, W1)).stare
  cere(s1.preluat_din === zi(W0, 6) && JSON.stringify(s1.sursa) === JSON.stringify({ zi: zi(W0, 6), versiune: 1 })
       && !comparaPlanuri(planDin(s1), L.preiaPlan({ sursa: L.ziPlanificata(pS, 6), saptamana: W1, resurse: RES }).plan),
    'W1 preluată din duminica W0 = preiaPlan din ecran')

  // ── 6. bifa „Echipă completă” (forma din PR #1561) ──
  let pB = pS, sB = sW0
  const salvB = async (cur, m) => { const e = await salveazaEchiv(U.editor, sB, planDin(sB), cur, m); sB = e.x.r?.stare || sB; pB = planDin(sB); return e }
  if (!ARE_BIFA) ab.push('logica ecranului nu are bifa „completă” (PR #1561): rulează cu --logica <echipePlanLogica.js din #1561>')
  else {
    const eb1 = await salvB(pas(L.marcheazaCompleta(pB, hB, true, { azi: AZI }), 'bifă B'), 'bifă pusă')
    const eB1 = sB.echipe.find(e => String(e.id) === hB)
    cere(eb1.c.diferente.complete.length === 1 && eB1?.completa === true && eB1.completa_de === U.editor && eB1.completa_de_nume === 'EDITOR_T' && !!eB1.completa_la,
      'bifa pusă: completa, cine (din cont, nu din cerere), numele, când: ' + JSON.stringify(eB1))
    const jB = await val(db, `SELECT echipe -> 'complete' AS c FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
    cere(canon(jB) === canon([{ id: Number(hB), de: false, la: true, explicit: true }]), 'jurnalul: bifa de / la (explicită): ' + JSON.stringify(jB))
    cere((await st(U.editor, 1, W1)).stare.echipe.every(e => e.completa === false && e.completa_de === null), 'W1 preluată: bifa NU se preia')
    // bifă cu „de” greșit = refuz; {true, true} pe o echipă NESCHIMBATĂ = refuz de formă (JS și server)
    const cRau = cerereDin(sB, pB, pB); cRau.diferente = { ...cRau.diferente, complete: [{ id: hB, de: false, la: true }], gol: false }
    let jsRau = false; try { L.aplicaDiferente(pB, cRau.diferente) } catch { jsRau = true }
    cere(jsRau && (await salveaza(db, U.editor, cRau)).hint === 'PLAN_DIFERENTA_INVALIDA', 'bifă care nu pornește din plan: refuz în JS și pe server (PLAN_DIFERENTA_INVALIDA)')
    const cTT = cerereDin(sB, pB, pB); cTT.diferente = { ...cTT.diferente, complete: [{ id: hB, de: true, la: true }], gol: false }
    let jsTT = false; try { L.aplicaDiferente(pB, cTT.diferente) } catch { jsTT = true }
    cere(jsTT && (await salveaza(db, U.editor, cTT)).hint === 'PLAN_ECHIPA_INVALIDA', '{de: true, la: true} pe o echipă neschimbată: refuz în JS și pe server (PLAN_ECHIPA_INVALIDA)')
    // o mutare în echipa bifată: diferența NU are intrare pentru ea; serverul îi scoate bifa (regula serverului, decizia owner-ului 30.12)
    const laB = sB.echipe.find(e => String(e.id) === hB).completa_la
    const eb2 = await salvB(pas(L.muta(pB, ['o:25'], hB, { mod: 'de_la', zi: zi(W0, 3), azi: AZI }), 'o:25 în B'), 'mutare în echipa bifată')
    const eB2 = sB.echipe.find(e => String(e.id) === hB)
    cere(eB2?.completa === false && eB2.completa_de === null && eB2.completa_la === null && eb2.c.diferente.complete.length === 0 && eb2.x.r?.modificari.complete_scoase === 1,
      'mutarea în echipa bifată, fără intrare în `complete`: serverul scoate bifa: ' + JSON.stringify(eb2.c.diferente.complete))
    const jB2 = await val(db, `SELECT echipe -> 'complete' AS c FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
    cere(canon(jB2) === canon([{ id: Number(hB), de: true, la: false, explicit: false }]), 'jurnalul: bifa scoasă de server (explicit = false): ' + JSON.stringify(jB2))
    // o mutare DOAR pe componenta de bază (ce se vede rămâne, de = la) nu schimbă echipa: bifa lui C rămâne, cu cine / când-ul ei
    const hC = e0.h[nC]
    await salvB(pas(L.marcheazaCompleta(pB, hC, true, { azi: AZI }), 'bifă C'), 'bifă C')
    const laC = sB.echipe.find(e => String(e.id) === hC)?.completa_la
    cere(pB.alocare['o:21'][3] === hC && pB.baza['o:21'][3] === hA, 'o:21 joi: se vede în C, baza A (excepția din pasul 4)')
    const dBaza = { echipeNoi: [], echipeDizolvate: [], redenumite: [], sarcini: [], complete: [], gol: false,
      mutari: [{ cheie: 'o:21', zi: zi(W0, 3), de: hC, la: hC, deBaza: hA, laBaza: hC, exceptie: false }] }
    let jsBaza = null; try { jsBaza = L.aplicaDiferente(pB, dBaza) } catch (e) { jsBaza = e.message }
    const xBaza = await salveaza(db, U.editor, { ...cerereDin(sB, pB, pB), diferente: dBaza })
    const eCb = xBaza.r?.stare.echipe.find(e => String(e.id) === hC)
    cere(jsBaza?.echipe?.find(e => e.id === hC)?.completa === true && eCb?.completa === true && eCb.completa_la === laC && L.echipeSchimbate(dBaza).size === 0,
      'mutare doar pe bază (de = la): echipa nu e schimbată, bifa rămâne (JS și server): ' + JSON.stringify({ js: typeof jsBaza === 'string' ? jsBaza : 'ok', srv: eCb || xBaza }))
    if (xBaza.r) { sB = xBaza.r.stare; pB = planDin(sB) }
    // bifată din nou, apoi în același lot: o mutare (scoate bifa) + rebifare = intrare explicită {true, true}; rămâne bifată, cine / când = acum
    await salvB(pas(L.marcheazaCompleta(pB, hB, true, { azi: AZI }), 'rebifă'), 'rebifare')
    const la2 = sB.echipe.find(e => String(e.id) === hB).completa_la
    let pR = pas(L.muta(pB, ['o:26'], hB, { mod: 'de_la', zi: AZI, azi: AZI }), 'o:26 în B')
    pR = pas(L.marcheazaCompleta(pR, hB, true, { azi: AZI }), 'rebifă în același lot')
    const eb3 = await salvB(pR, 'mutare + rebifare în același lot')
    const eB3 = sB.echipe.find(e => String(e.id) === hB)
    cere(canon(eb3.c.diferente.complete) === canon([{ id: hB, de: true, la: true }]) && eB3?.completa === true && eB3.completa_la !== la2 && la2 !== laB
         && eB3.completa_de === U.editor && eb3.x.r?.modificari.complete_puse === 0 && eb3.x.r?.modificari.complete_scoase === 0,
      'mutare + rebifare în același lot: {de: true, la: true}, rămâne bifată, cine / când = rebifarea: ' + JSON.stringify(eb3.c.diferente.complete))
    // redenumire fără rebifare: bifa scoasă
    await salvB(pas(L.redenumeste(pB, hB, 'Echipa Beta 2', { azi: AZI }), 'redenumire B'), 'redenumire echipă bifată')
    cere(sB.echipe.find(e => String(e.id) === hB)?.completa === false, 'redenumirea echipei bifate (fără rebifare): bifa scoasă')
    await salvB(pas(L.redenumeste(pB, hB, 'Echipa Beta', { azi: AZI }), 'numele înapoi'), 'numele înapoi')
    // echipă nouă bifată în același lot; apoi dizolvată (jurnalul păstrează bifa)
    r = L.echipaNoua(pB, 'Echipa Delta', null, { azi: AZI }); let pD = pas(r, 'D'); const nD = r.id
    pD = pas(L.marcheazaCompleta(pD, nD, true, { azi: AZI }), 'bifă D')
    const eb4 = await salvB(pD, 'echipă nouă bifată')
    const hD = eb4.h?.[nD]
    cere(sB.echipe.find(e => String(e.id) === hD)?.completa === true, 'echipa nouă bifată în același lot: bifată')
    const eb5 = await salvB(pas(L.dizolva(pB, hD, { azi: AZI }), 'dizolvă D'), 'dizolvare echipă bifată')
    const jD = await val(db, `SELECT echipe -> 'dizolvate' -> 0 AS e FROM public.executie_plan_jurnal ORDER BY id DESC LIMIT 1`)
    cere(eb5.x.r?.modificari.echipe_dizolvate === 1 && jD?.nume === 'Echipa Delta' && jD.completa === true, 'dizolvarea: jurnalul păstrează echipa (nume, bifa): ' + JSON.stringify(jD))
  }

  // ── 7. refuzurile lui aplicaDiferente (aceleași pe server) + regulile serverului; nimic scris ──
  const fR = await FOTO(db)
  const refuz = async (m, dif, cod, { jsRefuza = true } = {}) => {
    let jsErr = null; try { L.aplicaDiferente(pB, dif) } catch (e) { jsErr = e.message }
    const x = await salveaza(db, U.editor, { ...cerereDin(sB, pB, pB), diferente: dif })
    cere((jsRefuza ? !!jsErr : !jsErr) && x.hint === cod, `${m}: JS ${jsErr ? 'refuză' : 'acceptă'}, serverul ${x.hint || x.err || 'acceptă'} (așteptat ${cod})`)
  }
  const D = (cur, f = d => d) => { const d = f(structuredClone(L.diferente(pB, cur))); d.gol = !['echipeNoi', 'echipeDizolvate', 'redenumite', 'sarcini', 'complete', 'mutari'].some(k => (d[k] || []).length); if (!d.complete) d.complete = []; return d }
  const cuEchipa = hA
  await refuz('dizolvare cu mutări lipsă', D(pas(L.dizolva(pB, cuEchipa, { azi: AZI }), 'dizolvă A'), d => ({ ...d, echipeDizolvate: [{ id: cuEchipa, nume: 'x' }], mutari: [] })), 'PLAN_DIZOLVARE_INCOMPLETA')
  const pM = pas(L.muta(pB, ['o:30'], hA, { mod: 'de_la', zi: AZI, azi: AZI }), 'o:30')
  await refuz('mutare care nu pornește din plan (de)', D(pM, d => (d.mutari[0].de = hA, d)), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('mutare care nu pornește din plan (deBaza)', D(pM, d => (d.mutari[0].deBaza = hA, d)), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('mutare spre o echipă necunoscută', D(pM, d => (d.mutari.forEach(m => { m.la = 'n99'; m.laBaza = 'n99' }), d)), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('excepție contradictorie', D(pM, d => (d.mutari[0].exceptie = true, d)), 'PLAN_EXCEPTIE_CONTRADICTORIE')
  await refuz('dizolvarea unei echipe necunoscute', D(pB, d => ({ ...d, echipeDizolvate: [{ id: '999999', nume: 'x' }] })), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('redenumire care nu pornește din plan', D(pB, d => ({ ...d, redenumite: [{ id: hA, de: 'Alt nume', la: 'Nou' }] })), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('sarcină care nu pornește din plan', D(pB, d => ({ ...d, sarcini: [{ id: hA, de: null, la: null }] })), 'PLAN_DIFERENTA_INVALIDA')
  await refuz('echipă nouă cu id existent', D(pB, d => ({ ...d, echipeNoi: [{ id: hA, nume: 'Dublura', sarcina: null }] })), 'PLAN_ECHIPA_INVALIDA')
  await refuz('nume dublu (forma canonică: „ECHIPĂ beta”)', D(pB, d => ({ ...d, echipeNoi: [{ id: 'n90', nume: 'ECHIPĂ beta', sarcina: null }] })), 'PLAN_NUME_DUBLU')
  await refuz('resursă necunoscută', D(pM, d => (d.mutari[0].cheie = 'o:99999', d)), 'PLAN_RESURSA_NECUNOSCUTA')
  await refuz('același utilaj de două ori în aceeași zi (u: și m:)', D(pas(L.muta(pB, ['u:2'], hA, { mod: 'zi', zi: AZI, azi: AZI }), 'u:2'),
    d => ({ ...d, mutari: [...d.mutari, { ...d.mutari[0], cheie: 'm:2' }] })), 'PLAN_MUTARE_DUBLA')
  await refuz('numele rezervat „Nealocați” (regula serverului)', D(pB, d => ({ ...d, echipeNoi: [{ id: 'n91', nume: 'Nealocați', sarcina: null }] })), 'PLAN_ECHIPA_INVALIDA', { jsRefuza: false })
  const cGol = cerereDin(sB, pB, pB)
  cere((await salveaza(db, U.editor, { ...cGol, extra: 1 })).hint === 'PLAN_CERERE_INVALIDA', 'cheie necunoscută în cerere: refuz')
  cere((await salveaza(db, U.editor, { ...cGol, cheie: 'ABCDEF00-0000-4000-8000-000000000001' })).hint === 'PLAN_CERERE_INVALIDA', 'cheie UUID cu majuscule: refuz')
  cere((await salveaza(db, U.editor, { ...cGol, diferente: { ...cGol.diferente, gol: false } })).hint === 'PLAN_CERERE_INVALIDA', '„gol” nepotrivit cu listele: refuz')
  const { complete: _c, ...faraComplete } = cGol.diferente
  cere((await salveaza(db, U.editor, { ...cGol, diferente: faraComplete })).hint === 'PLAN_CERERE_INVALIDA', 'diferențe fără „complete” (forma fără #1561): refuz')
  const mult = { ...cGol.diferente, mutari: Array.from({ length: 2101 }, (_, k) => ({ cheie: 'o:' + (1 + Math.floor(k / 7)), zi: zi(W0, k % 7), de: null, la: null, deBaza: null, laBaza: null, exceptie: false })), gol: false }
  cere((await salveaza(db, U.editor, { ...cGol, diferente: mult })).hint === 'PLAN_PREA_MULTE_MUTARI', '2.101 mutări: PLAN_PREA_MULTE_MUTARI')
  cere((await salveaza(db, U.editor, cerereDin((await st(U.editor, 1, WP)).stare, planWP, planWP))).hint === 'PLAN_SAPTAMANA_TRECUTA', 'săptămână încheiată: PLAN_SAPTAMANA_TRECUTA')
  const sDep = (await st(U.editor, 1, '2028-02-07')).stare
  cere((await salveaza(db, U.editor, cerereDin(sDep, planDin(sDep), planDin(sDep)))).hint === 'PLAN_PREA_DEPARTE', 'peste un an: PLAN_PREA_DEPARTE')
  // jak r9: doar READ COMMITTED (alegerea sursei cere un snapshot nou după lacătul pe proiect); o cerere validă altfel = refuz, nimic scris
  for (const iz of ['REPEATABLE READ', 'SERIALIZABLE']) {
    await db.exec(`RESET ROLE; BEGIN ISOLATION LEVEL ${iz}; SET LOCAL ROLE authenticated;`)
    let xi
    try {
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [U.editor])
      await db.query('SELECT public.fn_executie_plan_salveaza_lot($1::jsonb) AS r', [JSON.stringify(cerereDin(sB, pB, pas(L.muta(pB, ['o:30'], hA, { mod: 'de_la', zi: AZI, azi: AZI }), 'o:30')))])
      xi = { ok: true }
    } catch (e) { xi = { err: e.code, hint: e.hint } }
    await db.exec('ROLLBACK')
    cere(xi.err === 'PT400' && xi.hint === 'PLAN_IZOLARE', `salvare sub ${iz}: refuz PLAN_IZOLARE (${JSON.stringify(xi)})`)
  }
  cere(await FOTO(db) === fR, 'toate refuzurile: nimic scris')
  // redenumirea în cruce (A ↔ Beta) într-un lot: trece (unicitatea verificată la final); înapoi la fel
  const nA0 = pB.echipe.find(e => e.id === hA).nume, nB0 = pB.echipe.find(e => e.id === hB).nume
  let pX = pas(L.redenumeste(pB, hA, 'Temporar', { azi: AZI }), 'tmp'); pX = pas(L.redenumeste(pX, hB, nA0, { azi: AZI }), 'B→A'); pX = pas(L.redenumeste(pX, hA, nB0, { azi: AZI }), 'A→B')
  await salvB(pX, 'redenumire în cruce')
  pX = pas(L.redenumeste(pB, hA, 'Temporar', { azi: AZI }), 'tmp'); pX = pas(L.redenumeste(pX, hB, nB0, { azi: AZI }), 'B'); pX = pas(L.redenumeste(pX, hA, nA0, { azi: AZI }), 'A')
  await salvB(pX, 'redenumire în cruce, înapoi')
  // un nume eliberat în aceeași salvare (jak r8): echipa nouă ia numele unei echipe redenumite; apoi al uneia dizolvate; la final înapoi
  pX = pas(L.redenumeste(pB, hA, 'Echipa Mutată', { azi: AZI }), 'A→Mutată'); r = L.echipaNoua(pX, nA0, null, { azi: AZI }); pX = pas(r, 'nouă cu numele vechi al lui A')
  const eLib = await salvB(pX, 'echipă nouă cu numele unei echipe redenumite în aceeași salvare')
  const idLib = String(eLib.h?.[r.id] ?? '')
  cere(!!idLib && pB.echipe.some(e => e.id === idLib && e.nume === nA0), 'echipa nouă are numele eliberat: ' + JSON.stringify(pB.echipe.map(e => e.nume)))
  pX = pas(L.dizolva(pB, idLib, { azi: AZI }), 'dizolvă echipa nouă'); r = L.echipaNoua(pX, nA0, null, { azi: AZI }); pX = pas(r, 'altă nouă cu același nume')
  const eLib2 = await salvB(pX, 'echipă nouă cu numele unei echipe dizolvate în aceeași salvare')
  const idLib2 = String(eLib2.h?.[r.id] ?? '')
  pX = pas(L.dizolva(pB, idLib2, { azi: AZI }), 'dizolvă'); pX = pas(L.redenumeste(pX, hA, nA0, { azi: AZI }), 'A înapoi')
  await salvB(pX, 'echipă redenumită cu numele unei echipe dizolvate în aceeași salvare (înapoi la planul de dinainte)')
  cere(pB.echipe.find(e => e.id === hA)?.nume === nA0 && !pB.echipe.some(e => e.id === idLib || e.id === idLib2), 'planul revenit: ' + JSON.stringify(pB.echipe.map(e => e.nume)))
  // salvare fără nicio schimbare: versiunea rămâne, operația se înregistrează
  const vAinte = sB.versiune
  const eG = await salvB(pB, 'salvare goală')
  cere(eG.x.r?.versiune === vAinte, 'salvare fără schimbări: versiunea rămâne ' + vAinte)

  // ── 8. listele: pontajul și alimentările șantierului 101 (proiectul 1), fără coduri de absență / litri / carduri / șoferi ──
  const lW0 = await st(U.editor, 1, W0, { employee_ids: [], active_ids: [3] })
  const pz = lW0.pontaj, al = lW0.alimentari
  const refAst = { [zi(W0, 0)]: '2026-12-31', [zi(W0, 1)]: zi(W0, 0) }
  for (let k = 2; k < 7; k++) refAst[zi(W0, k)] = zi(W0, 1)
  cere(pz?.stare === 'ok' && pz.fereastra_zile === 45 && canon(pz.referinte) === canon(refAst) && pz.ultima_zi_cu_prezenti === zi(W0, 1),
    'pontaj: ziua de referință pe fiecare zi (sâmbăta cu doar absențe sărită), ultima zi cu prezenți: ' + JSON.stringify(pz).slice(0, 260))
  cere(canon(pz?.zile) === canon({ '2026-12-31': { prezenti: [31, 30], absenti: [] }, [zi(W0, 0)]: { prezenti: [21, 20], absenti: [22] }, [zi(W0, 1)]: { prezenti: [21, 20, 23], absenti: [] } }),
    'pontaj: prezenți în ordinea pontării (fără oră la coadă), absenți fără cod, alt șantier exclus: ' + JSON.stringify(pz?.zile))
  const act = Object.fromEntries((al?.active || []).map(a => [a.active_id, a]))
  cere(al?.stare === 'ok' && JSON.stringify(al.zile_cu_alimentari) === JSON.stringify([zi(W0, 0), '2027-01-03', '2026-10-01']),
    'alimentări: zilele cu alimentări pe șantier (fără cea de după duminică): ' + JSON.stringify(al?.zile_cu_alimentari))
  cere(act[1]?.ultima_aici === '2027-01-03' && act[1].alt_santier === true && act[2]?.ultima_aici === zi(W0, 0) && act[2].alt_santier === false
       && act[3]?.ultima_aici === null && act[3].alt_santier === true && act[5]?.alt_santier === false && !act[9],
    'alimentări: ultima aici + „mai recent pe alt șantier” (fără șantier = alt șantier; în afara ferestrei = nu): ' + JSON.stringify(al?.active))
  cere(JSON.stringify(Object.keys(act[1] || {}).sort()) === '["active_id","alt_santier","ultima_aici"]', 'alimentări: doar id, ultima aici, alt șantier (fără litri / preț / card / șofer)')
  const l3 = await st(U.owner, 3, W0)
  cere(l3.pontaj?.stare === 'fara_santier' && l3.alimentari?.stare === 'fara_santier', 'proiect fără șantier: listele „fara_santier”')
  // salvarea NU refuză oameni nepontați (o:45 nu are pontaj): doar avertisment pe ecran
  const eN = await salvB(pas(L.muta(pB, ['o:45'], hA, { mod: 'de_la', zi: AZI, azi: AZI }), 'o:45 nepontat'), 'om nepontat')
  cere(eN.x.r?.ok === true, 'om fără pontaj: salvarea trece (verdictul e doar avertisment)')

  // ── 9. disponibilitatea (avertismente), inclusiv planul PRELUAT al altui proiect ──
  const s2W1 = (await citire(db, U.owner, 2, W1)).r.stare
  const rQ = L.echipaNoua(planDin(s2W1), 'Echipa Q')
  const p2b = pas(L.muta(pas(rQ, 'Q'), ['o:10', 'u:1'], rQ.id, { mod: 'saptamana' }), 'Q membri')
  const sp2 = await salveaza(db, U.owner, cerereDin(s2W1, planDin(s2W1), p2b))
  cere(sp2.r?.ok === true, 'proiectul 2: același om / utilaj ca proiectul 1 = PERMIS (între proiecte doar avertisment)')
  const cand = { employee_ids: [10, 11, 12, 6, 7, 8, 13, 14, 15], active_ids: [1, 2, 3, 4, 5, 6, 7, 8] }
  const dEd = await st(U.editor, 1, W1, cand), dRe = await st(U.restrans, 1, W1, cand)
  const g = (x, res, id, tip) => (x?.disponibilitate || []).filter(s => s.resursa === res && s.id === id && s.tip === tip)
  const altEd = g(dEd, 'persoana', 10, 'alt_proiect'), altRe = g(dRe, 'persoana', 10, 'alt_proiect')
  cere(altEd.length === 7 && altEd[0].proiecte.length === 1 && altEd[0].proiecte[0].nume === 'PROIECT_ASCUNS_B' && altEd[0].si_altele === false && altEd[0].de_la === W1,
    'alt proiect (editor nerestrâns): numele proiectului 2, pe fiecare zi')
  cere(altRe.length === 7 && altRe[0].proiecte.length === 0 && altRe[0].si_altele === true, 'alt proiect (cont restrâns): „planificat și pe alt proiect”, fără nume')
  cere(!JSON.stringify(dRe).includes('PROIECT_ASCUNS_B'), 'contul restrâns: numele proiectului 2 nu apare nicăieri în răspuns')
  const dW2 = await st(U.editor, 1, W2, { employee_ids: [10] })
  cere(g(dW2, 'persoana', 10, 'alt_proiect').length === 7, 'alt proiect din planul PRELUAT al proiectului 2 (W2 fără plan propriu): semnalat')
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
  cere((await citire(db, U.editor, 1, W1, { employee_ids: ['10'] })).hint === 'PLAN_RESURSE_INVALIDE', 'candidați cu id text: refuz')
  const tot = JSON.stringify([lW0, dEd, dRe, dW2, sp2.r, eN.x.r, sB])
  for (const s of SECRETE) cere(!tot.includes(s), `date sensibile absente din răspunsuri: ${s}`)
  for (const k of ['observatii', 'diagnostic', 'numar_autorizatie', 'cnp', 'salariu', 'pdf', 'fisier', 'motiv', 'litri', 'pret', 'card', 'sofer', 'norma', '"name"'])
    cere(!tot.toLowerCase().includes(k), `nicio cheie „${k}” în răspunsuri`)

  // ── 10. atomicitate: o eroare la ULTIMA scriere (jurnalul, după materializare + echipe + mutări + operație) = zero modificări ──
  const s2 = (await st(U.editor, 1, W2)).stare
  await caSuper(db, `ALTER TABLE public.executie_plan_jurnal ADD CONSTRAINT proba_eroare_ultima CHECK (versiune_dupa < 0) NOT VALID`)
  const fA = await FOTO(db)
  let pAt = planDin(s2); r = L.echipaNoua(pAt, 'Noua'); pAt = pas(L.muta(pas(r, 'noua'), ['o:33'], r.id, { mod: 'saptamana' }), 'o:33')
  const xA = await salveaza(db, U.editor, cerereDin(s2, planDin(s2), pAt))
  cere(xA.err === '23514' && await FOTO(db) === fA, 'eroare la ultima scriere: apelul pică (23514), ZERO modificări (nici materializarea, nici antetul)')
  await caSuper(db, 'ALTER TABLE public.executie_plan_jurnal DROP CONSTRAINT proba_eroare_ultima')

  // ── 11. jurnal / operații: doar adăugare, chiar și pentru proprietar; RLS pe jurnal ──
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; UPDATE public.executie_plan_jurnal SET luni = luni')) || ''), 'jurnalul: UPDATE refuzat (și pentru postgres)')
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; DELETE FROM public.executie_plan_operatii')) || ''), 'operațiile: DELETE refuzat (și pentru postgres)')
  cere(/nu se modifică/.test(await eroare(db.exec('RESET ROLE; TRUNCATE public.executie_plan_jurnal')) || ''), 'jurnalul: TRUNCATE refuzat')
  const nJ = await val(db, 'SELECT count(*)::int AS n FROM public.executie_plan_jurnal'), nO = await val(db, 'SELECT count(*)::int AS n FROM public.executie_plan_operatii')
  cere(nJ === nO && nJ >= 10, `un rând de jurnal pe fiecare operație (${nJ} / ${nO})`)
  const jr = await caRol(db, 'authenticated', U.restrans, 'SELECT DISTINCT proiect_id::int AS p FROM public.executie_plan_jurnal ORDER BY 1')
  cere(jr.rows && jr.rows.map(x => x.p).join() === '1', 'jurnalul prin RLS: contul restrâns vede doar proiectul 1')
  const jf = await caRol(db, 'authenticated', U.fara, 'SELECT count(*)::int AS n FROM public.executie_plan_alocari')
  cere(jf.rows && jf.rows[0].n === 0, 'fără modul: SELECT direct pe alocări = 0 rânduri (RLS)')

  // ── 12. ECHIVALENȚA pe secvențe aleatoare (proiectul 4): aceleași diferențe prin aplicaDiferente și prin RPC = același plan, săptămână de
  //        săptămână, cu preluarea între ele (W0 curentă cu zile trecute, W1, W2, sare W3, W4 preluată din W2) ──
  if (echivalenta > 0) {
    const rnd = L.prng(20270330)
    let k = 0, salvari = 0, refuzuriJs = 0
    let ultim = null
    for (const luni of [W0, W1, W2, W4]) {
      for (let runda = 0; runda < echivalenta; runda++) {
        const s = (await st(U.owner, 4, luni)).stare
        const ini = planDin(s)
        if (runda === 0 && ultim) {
          const dif = comparaPlanuri(ini, L.preiaPlan({ sursa: L.ziPlanificata(ultim, 6), saptamana: luni, resurse: RES }).plan)
          cere(!dif, `echivalență: ${luni} preluată = preiaPlan din ultima zi planificată (${dif || ''})`)
        }
        let cur = ini
        for (let i = 0; i < 25; i++) { const x = pasAleator(rnd, cur, AZI, ++k); if (x.ok) cur = x.plan; else refuzuriJs++ }
        const e = await salveazaEchiv(U.owner, s, ini, cur, `echivalență ${luni} runda ${runda}`)
        if (e.x.r) { salvari++; ultim = e.srv }
      }
    }
    cere(salvari === 4 * echivalenta, `echivalență: ${salvari} salvări aleatoare egale cu logica ecranului (${refuzuriJs} pași refuzați de ecran)`)
  }
  await seteazaAzi(db, null)
}

// ══ volume (t2): 200 de utilaje, 100 de oameni pe zi, 12 luni de istoric ══════════════════════════════════════════════════════
async function volume(db) {
  await seteazaAzi(db, AZI)
  await caSuper(db, `
    INSERT INTO public.logistica_active (id, cod_intern, stare) SELECT g, 'V' || g, 'Functional' FROM generate_series(1001, 1200) g;
    -- 100 de oameni pe zi pe șantierul 101 și alți 100 pe 102, 365 de zile; 5% absențe
    INSERT INTO public.pontaj_records (employee_id, site_id, date, norma, created_at)
      SELECT e, CASE WHEN e <= 300 THEN 101 ELSE 102 END, d::date, CASE WHEN (e + extract(doy FROM d)::int) % 20 = 0 THEN 'CO' END,
             d + make_interval(mins => 360 + (e * 7) % 120)
        FROM generate_series(201, 400) e, generate_series(DATE '2026-01-06', DATE '2027-01-05', '1 day') d;
    -- fiecare utilaj alimentat la 3 zile, pe 5 șantiere prin rotație, 12 luni
    INSERT INTO public.logistica_alimentari (active_id, site_id, data_alimentare, litri)
      SELECT a, 101 + ((a + k) % 5), DATE '2026-01-06' + k * 3 + (a % 3), 50
        FROM generate_series(1001, 1200) a, generate_series(0, 121) k;`)
  const nP = await val(db, 'SELECT count(*)::int FROM public.pontaj_records'), nA = await val(db, 'SELECT count(*)::int FROM public.logistica_alimentari')
  ok(nP > 70000 && nA > 24000, `volume: ${nP} rânduri de pontaj, ${nA} alimentări`)
  const RESV = [...interval(201, 300).map(i => ({ cheie: 'o:' + i })), ...interval(1001, 1200).map(i => ({ cheie: 'u:' + i }))]
  let t = Date.now()
  const c1 = await citire(db, U.owner, 1, W1)
  const tC1 = Date.now() - t
  ok(!!c1.r, `citirea unei săptămâni goale cu listele (12 luni de istoric): ${tC1} ms`)
  // o săptămână plină: 10 echipe, 100 de oameni + 200 de utilaje toată săptămâna = 2.100 de mutări (plafonul)
  const ini = planDin(c1.r.stare, RESV)
  let p = ini; const ids = []
  for (let e = 0; e < 10; e++) { const r = L.echipaNoua(p, 'Echipa V' + e); p = pas(r, 'V' + e); ids.push(r.id) }
  RESV.forEach((x, i) => { p = pas(L.muta(p, [x.cheie], ids[i % 10], { mod: 'saptamana' }), 'v') })
  const cer = cerereDin(c1.r.stare, ini, p)
  ok(cer.diferente.mutari.length === 2100, 'săptămâna plină = 2.100 de mutări')
  t = Date.now(); const s1 = await salveaza(db, U.owner, cer); const tS1 = Date.now() - t
  ok(s1.r?.ok && s1.r.modificari.mutari === 2100, `salvarea a 2.100 de mutări (+ răspunsul cu listele): ${tS1} ms ${s1.r ? '' : (s1.hint || s1.err) + ' ' + s1.msg}`)
  t = Date.now(); const c2 = await citire(db, U.owner, 1, W1); const tC2 = Date.now() - t
  ok(c2.r?.stare.alocari.length === 2100 && c2.r.alimentari.active.length >= 200, `citirea săptămânii pline (2.100 de alocări, 200 de utilaje, pontaj): ${tC2} ms`)
  t = Date.now(); const c3 = await citire(db, U.owner, 1, W2); const tC3 = Date.now() - t
  ok(c3.r?.stare.alocari.length === 2100 && c3.r.stare.preluat_din === zi(W1, 6), `citirea săptămânii următoare (preluată, 2.100 de alocări): ${tC3} ms`)
  const ini2 = planDin(c3.r.stare, RESV)
  let p2 = ini2
  for (let i = 0; i < 300; i++) p2 = pas(L.muta(p2, [RESV[i].cheie], String(ini2.echipe[(i + 1) % 10].id), { mod: 'de_la', zi: zi(W2, 2) }), 'm')
  t = Date.now(); const s2 = await salveaza(db, U.owner, cerereDin(c3.r.stare, ini2, p2)); const tS2 = Date.now() - t
  ok(s2.r?.ok && s2.r.modificari.alocari_preluate === 2100 && s2.r.modificari.mutari === 1500, `materializarea (2.100 preluate) + 300 de resurse mutate pe 5 zile: ${tS2} ms ${s2.r ? '' : (s2.hint || s2.err) + ' ' + s2.msg}`)
  console.log(`  i   PGlite (WASM, un fir): citire goală ${tC1} ms; salvare 2.100 ${tS1} ms; citire plină ${tC2} ms; citire preluată ${tC3} ms; materializare + 1.500 mutări ${tS2} ms`)
  await seteazaAzi(db, null)
}

// ══ RULAREA ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const NR_FN = 19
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
  // coloane citite lipsă: refuz (cu numele lor)
  for (const [t, c] of [['logistica_documente', 'active_id'], ['executie_proiecte', 'site_id'], ['pontaj_records', 'norma'], ['logistica_alimentari', 'data_alimentare'], ['profiles', 'name']]) {
    await caSuper(db, `ALTER TABLE public.${t} RENAME COLUMN ${c} TO ${c}_x`)
    ok(new RegExp(`${t}\\.${c} lipseste`).test(await eroare(aplicaMig(db)) || ''), `coloană citită lipsă (${t}.${c}): refuz cu numele ei`)
    await caSuper(db, `ALTER TABLE public.${t} RENAME COLUMN ${c}_x TO ${c}`)
  }
  ok(await CATALOG(db) === catInainte, 'refuzurile n-au lăsat nimic în catalog')
  const j = await aplicaMig(db)
  ok(Array.isArray(j), 'aplicarea cu marcajul runner-ului: OK')
  ok(/exista deja \(reaplicare\)/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare: refuz')
  ok((await val(db, `SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_executie\\_plan\\_%' OR proname LIKE 'trg\\_executie\\_plan\\_%'`)) === NR_FN, NR_FN + ' funcții')
  ok(!(await val(db, `SELECT count(*)::int FROM pg_proc WHERE proname = 'fn_executie_plan_copiaza_saptamana'`)), 'copierea săptămânii nu mai există (preluarea o înlocuiește)')
  // amprentele corpurilor (pentru revenire)
  const md5 = await db.query(`SELECT p.oid::regprocedure::text AS s, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.proname LIKE 'fn\\_executie\\_plan\\_%' OR p.proname LIKE 'trg\\_executie\\_plan\\_%' ORDER BY 1`)
  const lipsa = md5.rows.filter(r => !REV.includes(`'${r.m}'`))
  ok(lipsa.length === 0, 'revenirea cere exact corpurile din migrare (md5 fără CR): ' + (lipsa.length ? lipsa.map(r => r.s + '=' + r.m).join(' ') : 'toate ' + NR_FN))
  const lipsaClona = md5.rows.filter(r => !CLONA.includes(`'${r.m}'`))
  ok(lipsaClona.length === 0, 'proba pentru clonă (S0) cere aceleași corpuri: ' + (lipsaClona.length ? lipsaClona.map(r => r.s + '=' + r.m).join(' ') : 'toate ' + NR_FN))
  // amprenta structurii: blocul identic în migrare și revenire, iar valoarea din ambele = cea calculată pe tabelele create
  const STR = MIG.slice(MIG.indexOf('-- >>> STRUCTURA_20270328a'), MIG.indexOf('-- <<< STRUCTURA_20270328a'))
  ok(STR.length > 200 && REV.includes(STR), 'blocul STRUCTURA e identic în migrare și în revenire')
  await db.exec(STR)
  const mS = await val(db, 'SELECT md5(pg_temp.structura_20270328a()) AS m')
  await db.exec('DROP FUNCTION pg_temp.structura_20270328a()')
  ok(MIG.split(`'${mS}'`).length === 2 && REV.split(`'${mS}'`).length === 2, 'amprenta structurii tabelelor (migrare + revenire): ' + mS)
  // forma canonică a numelor = norm() din ecran (lib/diacritice.js)
  const can = await db.query(`SELECT x, public.fn_executie_plan_canonic(x) AS c FROM unnest(ARRAY['Echipă Ștefan', 'ȚEAVĂ â î', 'Nealocați', 'Ãñ ő']) x`)
  ok(can.rows.every(r => r.c === norm(r.x)), 'forma canonică a numelor = norm() din ecran: ' + can.rows.map(r => r.c).join(' / '))
  // structura schimbată (o coloană în plus): revenirea refuză
  await caSuper(db, 'ALTER TABLE public.executie_plan_jurnal ADD COLUMN proba_x integer')
  ok(/structura tabelelor planului nu e cea pusa/.test(await eroare(revino(db)) || ''), 'revenire pe o structură schimbată (coloană adăugată): refuz')
  await caSuper(db, 'ALTER TABLE public.executie_plan_jurnal DROP COLUMN proba_x')
  // deriva de securitate pe tabele goale: revenirea refuză ÎNAINTE de DROP, catalogul rămâne neschimbat
  const catAplicat = await CATALOG(db)
  for (const [nume, strica, repara] of [
    ['un trigger dezactivat', 'ALTER TABLE public.executie_plan_jurnal DISABLE TRIGGER executie_plan_jurnal_imuabil', 'ALTER TABLE public.executie_plan_jurnal ENABLE TRIGGER executie_plan_jurnal_imuabil'],
    ['o politică extinsă la anon', 'ALTER POLICY executie_plan_jurnal_citire ON public.executie_plan_jurnal TO authenticated, anon', 'ALTER POLICY executie_plan_jurnal_citire ON public.executie_plan_jurnal TO authenticated'],
    ['RLS oprit pe alocări', 'ALTER TABLE public.executie_plan_alocari DISABLE ROW LEVEL SECURITY', 'ALTER TABLE public.executie_plan_alocari ENABLE ROW LEVEL SECURITY'],
    ['FORCE RLS pe săptămâni', 'ALTER TABLE public.executie_plan_saptamani FORCE ROW LEVEL SECURITY', 'ALTER TABLE public.executie_plan_saptamani NO FORCE ROW LEVEL SECURITY'],
    ['INSERT acordat pe alocări', 'GRANT INSERT ON public.executie_plan_alocari TO authenticated', 'REVOKE INSERT ON public.executie_plan_alocari FROM authenticated'],
    ['SELECT WITH GRANT OPTION', 'GRANT SELECT ON public.executie_plan_saptamani TO authenticated WITH GRANT OPTION', 'REVOKE GRANT OPTION FOR SELECT ON public.executie_plan_saptamani FROM authenticated'],
    ['drept pe o coloană', 'GRANT UPDATE (sarcina_valoare) ON public.executie_plan_echipe TO authenticated', 'REVOKE UPDATE (sarcina_valoare) ON public.executie_plan_echipe FROM authenticated'],
    ['drept pe o secvență', 'GRANT USAGE ON SEQUENCE public.executie_plan_alocari_id_seq TO anon', 'REVOKE USAGE ON SEQUENCE public.executie_plan_alocari_id_seq FROM anon'],
    ['volatilitatea unei funcții', 'ALTER FUNCTION public.fn_executie_plan_stare(bigint, date) VOLATILE', 'ALTER FUNCTION public.fn_executie_plan_stare(bigint, date) STABLE'],
    ['o funcție internă făcută DEFINER', 'ALTER FUNCTION public.fn_executie_plan_valideaza(jsonb) SECURITY DEFINER', 'ALTER FUNCTION public.fn_executie_plan_valideaza(jsonb) SECURITY INVOKER'],
    ['EXECUTE cu grant option', 'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb) TO authenticated WITH GRANT OPTION', 'REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb) FROM authenticated'],
    ['lock_timeout scos de pe salvare', 'ALTER FUNCTION public.fn_executie_plan_salveaza_lot(jsonb) RESET lock_timeout', "ALTER FUNCTION public.fn_executie_plan_salveaza_lot(jsonb) SET lock_timeout = '1s'"],
    ['trigger-ul imuabil restrâns la UPDATE OF mutari',
      'DROP TRIGGER executie_plan_jurnal_imuabil ON public.executie_plan_jurnal; CREATE TRIGGER executie_plan_jurnal_imuabil BEFORE UPDATE OF mutari OR DELETE ON public.executie_plan_jurnal FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare()',
      'DROP TRIGGER executie_plan_jurnal_imuabil ON public.executie_plan_jurnal; CREATE TRIGGER executie_plan_jurnal_imuabil BEFORE UPDATE OR DELETE ON public.executie_plan_jurnal FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare()'],
    ['cheile străine ale alocărilor dezactivate', 'ALTER TABLE public.executie_plan_alocari DISABLE TRIGGER ALL', 'ALTER TABLE public.executie_plan_alocari ENABLE TRIGGER ALL'],
    ['cheia străină dezactivată pe capătul referit', 'ALTER TABLE public.executie_plan_echipe DISABLE TRIGGER ALL', 'ALTER TABLE public.executie_plan_echipe ENABLE TRIGGER ALL'],
    ['o regulă ON INSERT DO INSTEAD NOTHING pe jurnal', 'CREATE RULE proba_fara_jurnal AS ON INSERT TO public.executie_plan_jurnal DO INSTEAD NOTHING', 'DROP RULE proba_fara_jurnal ON public.executie_plan_jurnal'],
    ['un tabel copil care moștenește săptămânile', 'CREATE TABLE public.proba_copil_saptamani () INHERITS (public.executie_plan_saptamani)', 'DROP TABLE public.proba_copil_saptamani'],
    ['identitatea de replicare schimbată', 'ALTER TABLE public.executie_plan_alocari REPLICA IDENTITY FULL', 'ALTER TABLE public.executie_plan_alocari REPLICA IDENTITY DEFAULT'],
    ['valoarea implicită a argumentului din refuz',
      `DO $m$ BEGIN EXECUTE replace(pg_get_functiondef('public.fn_executie_plan_refuz(text, text, text, jsonb)'::regprocedure), 'DEFAULT NULL::jsonb', 'DEFAULT ''{"x": 1}''::jsonb'); END $m$`,
      `DO $m$ BEGIN EXECUTE replace(pg_get_functiondef('public.fn_executie_plan_refuz(text, text, text, jsonb)'::regprocedure), 'DEFAULT ''{"x": 1}''::jsonb', 'DEFAULT NULL::jsonb'); END $m$`],
    ['secvența echipelor cu MAXVALUE 2 CYCLE', 'ALTER SEQUENCE public.executie_plan_echipe_id_seq MAXVALUE 2 CYCLE', 'ALTER SEQUENCE public.executie_plan_echipe_id_seq NO MAXVALUE NO CYCLE'],
    ['secvența alocărilor cu INCREMENT 2', 'ALTER SEQUENCE public.executie_plan_alocari_id_seq INCREMENT BY 2', 'ALTER SEQUENCE public.executie_plan_alocari_id_seq INCREMENT BY 1'],
    ['o secvență străină OWNED BY o coloană a planului',
      'CREATE SEQUENCE public.contor_extern; ALTER SEQUENCE public.contor_extern OWNER TO postgres; ALTER SEQUENCE public.contor_extern OWNED BY public.executie_plan_echipe.ordine',
      'DROP SEQUENCE public.contor_extern'],
    ['colația „default” dintr-o altă schemă',
      'CREATE SCHEMA proba_audit; CREATE COLLATION proba_audit."default" FROM "C"; ALTER TABLE public.executie_plan_echipe ALTER COLUMN sarcina_valoare TYPE text COLLATE proba_audit."default"',
      'ALTER TABLE public.executie_plan_echipe ALTER COLUMN sarcina_valoare TYPE text COLLATE pg_catalog."default"; DROP COLLATION proba_audit."default"; DROP SCHEMA proba_audit'],
  ]) {
    await caSuper(db, strica)
    const cs = await CATALOG(db)
    const e = await eroare(revino(db)) || ''
    const neatins = (await CATALOG(db)) === cs
    await caSuper(db, repara)
    const reparat = (await CATALOG(db)) === catAplicat
    ok(/structura tabelelor planului nu e cea pusa de 20270328a/.test(e) && neatins && reparat, `revenire cu ${nume}: refuz, nimic șters${reparat ? '' : ', REPARAREA PROBEI INCOMPLETĂ'} (${e.slice(0, 90) || 'TRECE'})`)
  }
  ok(await CATALOG(db) === catAplicat, 'după reparările probelor de derivă, catalogul e cel aplicat')
  db.close()
  // aplicarea: un drept cu grant option strecurat înaintea postcondițiilor = refuz (postcondiția compară și grant option)
  {
    const db2 = await bazaNoua()
    const mGo = MIG.replace('-- ── 7. Postconditii', 'GRANT SELECT ON public.executie_plan_alocari TO authenticated WITH GRANT OPTION;\n-- ── 7. Postconditii')
    ok(mGo !== MIG && /20270328a post: structura tabelelor planului difera/.test(await eroare(aplicaMig(db2, mGo)) || ''), 'aplicare cu SELECT WITH GRANT OPTION: refuz în postcondiție (amprenta)')
    db2.close()
    const db3 = await bazaNoua()
    const fara = mGo.replace(/IF md5\(s\) IS DISTINCT FROM '[0-9a-f]{32}' THEN/, 'IF false THEN')
    ok(fara !== mGo && /20270328a post: tabelul executie_plan_alocari nu are/.test(await eroare(aplicaMig(db3, fara)) || ''), 'aplicare cu SELECT WITH GRANT OPTION, fără amprentă: refuz în verificarea drepturilor')
    db3.close()
  }
  // setarea sesiunii quote_all_identifiers nu schimbă amprenta (fixată în ambele scripturi și în funcția comună)
  {
    const QAI = '-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma\nSET LOCAL quote_all_identifiers = off;\n'
    const QAF = ' SET quote_all_identifiers = off AS $str$'
    ok(MIG.split(QAI).length === 2 && REV.split(QAI).length === 2 && MIG.split(QAF).length === 2 && REV.split(QAF).length === 2, 'quote_all_identifiers fixat o dată în fiecare script și în funcția comună')
    const db4 = await bazaNoua()
    await db4.exec('SET quote_all_identifiers = on')
    let pas_ = 'aplicare'
    try { await aplicaMig(db4); pas_ = 'revenire'; await revino(db4); pas_ = 're-aplicare'; await aplicaMig(db4); pas_ = 'gata' } catch (e) { pas_ += ': ' + e.message.slice(0, 120) }
    ok(pas_ === 'gata', 'sesiune cu quote_all_identifiers = on: aplicare → revenire → re-aplicare trec (' + pas_ + ')')
    db4.close()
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
  const t = Date.now()
  const ab = await verifica(db, { echivalenta: 4 })
  ok(ab.length === 0 && nrVerificari > 150, `comportamentul (${nrVerificari} verificări, ${Math.round((Date.now() - t) / 1000)} s): ` + (ab.length ? ab.join(' | ') : 'toate trec'))
  db.close()
}
if (ruleaza('t2')) {
  console.log('t2 — volume')
  const db = await bazaNoua(); await aplicaMig(db)
  await volume(db)
  db.close()
}
if (ruleaza('t4')) {
  console.log('t4 — revenirea')
  const db = await bazaNoua()
  const cat0 = await CATALOG(db)
  ok(/tabelele planului lipsesc/.test(await eroare(revino(db)) || ''), 'revenire fără migrare: refuz')
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenire fără marcaj: refuz')
  await caSuper(db, `CREATE OR REPLACE FUNCTION public.fn_executie_plan_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$ SELECT DATE '2027-01-06' $fn$`)
  ok(/nu e cea pusa de 20270328a/.test(await eroare(revino(db)) || ''), 'revenire cu o funcție schimbată: refuz')
  await seteazaAzi(db, null)
  await revino(db)
  ok(await CATALOG(db) === cat0, 'apply → revenire: catalogul identic cu cel dinainte')
  await aplicaMig(db)
  const ab = await verifica(db, { echivalenta: 1 })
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
    ['sursa preluării neverificată', "IF (p -> 'sursa') IS DISTINCT FROM v_sursa THEN", 'IF false THEN'],
    ['fără garda zilelor trecute', 'IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_m) q(zi date) WHERE q.zi < v_azi) THEN', 'IF false THEN'],
    ['retry ignorat', "      RETURN r_op.rezultat || jsonb_build_object('deja', true);", '      NULL;'],
    ['amprenta ignorată (aceeași cheie, alt conținut acceptat)', 'IF r_op.amprenta IS DISTINCT FROM p_amprenta THEN', 'IF false THEN'],
    ['de / deBaza neverificate', 'WHERE q.de IS DISTINCT FROM (v_invers ->> c.echipa_id::text) OR q.deb IS DISTINCT FROM (v_invers ->> c.echipa_baza_id::text);', 'WHERE false;'],
    ['excepția preluată la materializare', 'SELECT v_proiect, r_s.id, v_luni, v_luni + g.k, a.employee_id, a.active_id, (v_harta ->> a.echipa_baza_id::text)::bigint,',
      'SELECT v_proiect, r_s.id, v_luni, v_luni + g.k, a.employee_id, a.active_id, (v_harta ->> coalesce(a.echipa_id, a.echipa_baza_id)::text)::bigint,'],
    ['excepția preluată la citire', 'SELECT a.proiect_id, a.saptamana_id, p_luni + g.k, a.employee_id, a.active_id, a.echipa_baza_id, a.echipa_baza_id, a.ordine, true',
      'SELECT a.proiect_id, a.saptamana_id, p_luni + g.k, a.employee_id, a.active_id, coalesce(a.echipa_id, a.echipa_baza_id), a.echipa_baza_id, a.ordine, true'],
    ['preluarea din prima zi a sursei (nu duminica)', '    FROM w JOIN public.executie_plan_alocari a ON a.saptamana_id = w.sid AND a.data = w.sl + 6 AND a.echipa_baza_id IS NOT NULL',
      '    FROM w JOIN public.executie_plan_alocari a ON a.saptamana_id = w.sid AND a.data = w.sl AND a.echipa_baza_id IS NOT NULL'],
    ['versiunea nu crește la materializare', '    IF v_mat OR jsonb_array_length(v_j_noi)', '    IF jsonb_array_length(v_j_noi)'],
    ['bifa preluată în săptămâna următoare', "'completa', e.proprie AND e.completa,", "'completa', e.completa,"],
    ['cine a bifat = altcineva', 'completa_de = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN v_uid ELSE e.completa_de END,',
      "completa_de = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN '00000000-0000-4000-8000-000000000001'::uuid ELSE e.completa_de END,"],
    ['bifa: „de” neverificat', 'WHERE NOT q.id = ANY (v_fin) OR coalesce(e.completa, false) IS DISTINCT FROM q.de) THEN', 'WHERE NOT q.id = ANY (v_fin)) THEN'],
    ['bifa: echipa schimbată își păstrează bifa', 'coalesce(t.explicit, CASE WHEN t.schimbata THEN false ELSE e.completa END)', 'coalesce(t.explicit, e.completa)'],
    // ambele capete (de și la) citite din componenta de bază: mutarea o:21 joi (de = la = C, baza A → C) ar scoate bifa lui C
    ['bifa: mutarea doar pe bază schimbă echipa',
      'UNION SELECT q.de FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.de IS NOT NULL\n' +
      '                 UNION SELECT q.la FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.la IS NOT NULL),',
      'UNION SELECT q.deb FROM jsonb_to_recordset(v_m) q(deb text, lab text) WHERE q.deb IS DISTINCT FROM q.lab AND q.deb IS NOT NULL\n' +
      '                 UNION SELECT q.lab FROM jsonb_to_recordset(v_m) q(deb text, lab text) WHERE q.deb IS DISTINCT FROM q.lab AND q.lab IS NOT NULL),'],
    ['bifa: {true, true} pe echipă neschimbată acceptată', "              WHERE (e.x -> 'de') = (e.x -> 'la')\n                AND NOT", "              WHERE false\n                AND NOT"],
    ['bifa: rebifarea nu reîmprospătează cine / când', 'completa_la = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN now() ELSE e.completa_la END,',
      'completa_la = CASE WHEN NOT cur.la THEN NULL ELSE coalesce(e.completa_la, now()) END,'],
    ['sarcina zilelor trecute nefixată', 'WHERE v_luni + g.k < v_azi AND v_luni + g.k >= e.prima_zi', 'WHERE false'],
    ['dizolvare fără verificarea mutărilor lipsă', "IF v_rau IS NOT NULL THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_DIZOLVARE_INCOMPLETA',", "IF false THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_DIZOLVARE_INCOMPLETA',"],
    ['numele dublu prins doar de constrângere', "IF v_rau IS NOT NULL THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_NUME_DUBLU',", "IF false THEN\n      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_NUME_DUBLU',"],
    ['pontaj: ordinea pontării ignorată', 'ORDER BY om.t NULLS LAST, om.i', 'ORDER BY om.employee_id'],
    ['pontaj: zilele doar cu absențe = referință', 'cu AS (SELECT DISTINCT pz.d FROM pz WHERE NOT pz.absent),', 'cu AS (SELECT DISTINCT pz.d FROM pz),'],
    ['alimentări: fără șantier ≠ alt șantier', 'WHERE a.site_id IS DISTINCT FROM pr.s AND', 'WHERE a.site_id <> pr.s AND'],
    ['numele proiectului ascuns scurs', 'WHERE pr.id IN (SELECT DISTINCT alt.proiect_id FROM alt) AND public.fn_executie_nod_drept(pr.id, false)),', 'WHERE pr.id IN (SELECT DISTINCT alt.proiect_id FROM alt)),'],
    ['alt proiect doar din planuri salvate (nu preluate)', '            FROM public.fn_executie_plan_membri(p_luni, p_proiect, true, p_emp, p_act) m\n           WHERE m.echipa_id IS NOT NULL),',
      '            FROM public.fn_executie_plan_membri(p_luni, p_proiect, true, p_emp, p_act) m\n           WHERE m.echipa_id IS NOT NULL AND NOT m.preluat),'],
    ['citire fără drept', '  IF public.fn_executie_nod_drept(p_proiect, false) IS NOT TRUE THEN', '  IF false THEN'],
    ['scriere cu dreptul de citire', "  IF public.fn_executie_nod_drept((p_cerere ->> 'proiect_id')::bigint, true) IS NOT TRUE THEN", "  IF public.fn_executie_nod_drept((p_cerere ->> 'proiect_id')::bigint, false) IS NOT TRUE THEN"],
    ['INSERT direct pentru authenticated', 'GRANT SELECT ON TABLE public.executie_plan_saptamani,', 'GRANT SELECT, INSERT ON TABLE public.executie_plan_saptamani,'],
    ['EXECUTE pe nucleu pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb) TO authenticated;',
      'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb), public.fn_executie_plan_aplica(jsonb, text) TO authenticated;'],
    ['concediul: și motivul', "'avertisment',\n           c.data_start, c.data_sfarsit, NULL::jsonb", "'avertisment',\n           c.data_start, c.data_sfarsit, jsonb_build_object('motiv', c.observatii)"],
    ['ITP lipsă = valabil', "CASE WHEN i.exp IS NULL THEN 'necunoscut' ELSE 'avertisment' END", "'avertisment'"],
    ['unicitatea pe zi scoasă', 'CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq', 'CREATE INDEX executie_plan_alocari_om_zi_uq'],
    ['unicitatea numelui neamânabilă (redenumirea în cruce pică)', 'UNIQUE (saptamana_id, denumire_canonica) DEFERRABLE INITIALLY IMMEDIATE', 'UNIQUE (saptamana_id, denumire_canonica)'],
    // (textul apare și în preflight-ul migrării: ținta = verificarea din salvare, cu refuzul ei)
    ['salvare sub REPEATABLE READ acceptată', "IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN\n    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_IZOLARE',",
      "IF false THEN\n    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_IZOLARE',"],
    // forma de dinainte de jak r8: amânarea abia după inserarea echipelor noi (redenumirea în cruce trece, numele eliberat nu)
    ['unicitatea amânată după echipele noi', '    SET CONSTRAINTS public.executie_plan_echipe_nume_uq DEFERRED;\n    -- 7a.', '    -- 7a.',
      '    -- 7b. redenumirile\n', '    -- 7b. redenumirile\n    SET CONSTRAINTS public.executie_plan_echipe_nume_uq DEFERRED;\n'],
  ]
  for (const [nume, din, in_, din2, in2] of MUT) {
    if (!MIG.includes(din) || (din2 && !MIG.includes(din2))) { ok(false, `mutantul „${nume}”: textul de înlocuit lipsește din migrare`); continue }
    const db = await bazaNoua()
    let prins
    try { const mut = MIG.replace(din, in_); await aplicaMig(db, din2 ? mut.replace(din2, in2) : mut); const ab = await verifica(db, { echivalenta: 1 }); prins = ab.length ? 'comportament: ' + ab[0] : null }
    catch (e) { prins = 'aplicare refuzată: ' + e.message.slice(0, 120) }
    ok(!!prins, `mutantul „${nume}” e prins (${(prins || 'NU').slice(0, 200)})`)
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
    ok(r.note.filter(n => /^OK S\d+[a-z]?:/.test(n)).length + r.note.filter(n => /^NEACOPERIT S/.test(n)).length >= 10, 'proba pentru clonă: toate scenariile raportate')
    ok(await FOTO(db) === f0, 'proba pentru clonă: nimic rămas după ROLLBACK')
    db.close()
  }
  {
    // clona fără coloanele opționale citite de S5b: ramura NEACOPERIT, nu eroare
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
    ['sursa preluării neverificată', "IF (p -> 'sursa') IS DISTINCT FROM v_sursa THEN", 'IF false THEN'],
    ['retry ignorat', "      RETURN r_op.rezultat || jsonb_build_object('deja', true);", '      NULL;'],
    ['concediul: și motivul', "'avertisment',\n           c.data_start, c.data_sfarsit, NULL::jsonb", "'avertisment',\n           c.data_start, c.data_sfarsit, jsonb_build_object('motiv', c.observatii)"],
    ['EXECUTE pe nucleu pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb) TO authenticated;',
      'GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb), public.fn_executie_plan_aplica(jsonb, text) TO authenticated;'],
    ['excepția preluată la citire', 'SELECT a.proiect_id, a.saptamana_id, p_luni + g.k, a.employee_id, a.active_id, a.echipa_baza_id, a.echipa_baza_id, a.ordine, true',
      'SELECT a.proiect_id, a.saptamana_id, p_luni + g.k, a.employee_id, a.active_id, coalesce(a.echipa_id, a.echipa_baza_id), a.echipa_baza_id, a.ordine, true'],
    ['bifa preluată în săptămâna următoare', "'completa', e.proprie AND e.completa,", "'completa', e.completa,"],
    ['excepția preluată la materializare', 'SELECT v_proiect, r_s.id, v_luni, v_luni + g.k, a.employee_id, a.active_id, (v_harta ->> a.echipa_baza_id::text)::bigint,',
      'SELECT v_proiect, r_s.id, v_luni, v_luni + g.k, a.employee_id, a.active_id, (v_harta ->> coalesce(a.echipa_id, a.echipa_baza_id)::text)::bigint,'],
    ['bifa: echipa schimbată își păstrează bifa', 'coalesce(t.explicit, CASE WHEN t.schimbata THEN false ELSE e.completa END)', 'coalesce(t.explicit, e.completa)'],
    ['pontaj: norma din spații = absent', "(r.norma IS NOT NULL AND btrim(r.norma) <> '') AS absent", '(r.norma IS NOT NULL) AS absent'],
    ['alimentări: alt șantier inversat', "coalesce(alt.u > coalesce(loc.u, '-infinity'::date), false)", "coalesce(alt.u < coalesce(loc.u, '-infinity'::date), false)"],
    ['RLS USING(true) pe alocări', 'ON public.executie_plan_alocari FOR SELECT TO authenticated\n  USING (public.fn_executie_nod_drept(proiect_id, false));', 'ON public.executie_plan_alocari FOR SELECT TO authenticated\n  USING (true);'],
  ]) {
    if (!MIG.includes(din)) { ok(false, `mutantul clonei „${nume}”: textul de înlocuit lipsește din migrare`); continue }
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
