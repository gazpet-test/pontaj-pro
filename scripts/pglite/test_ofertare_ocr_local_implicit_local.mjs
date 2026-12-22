// Proba LOCALA a migrarii 20270310a (Ofertare: OCR local ca drum IMPLICIT pentru scanate, Faza 2) pe PGlite 0.4.x (PostgreSQL 17) - NU atinge nicio
// baza reala. Baza: postgres NOSUPERUSER ca proprietar (oid 10 redenumit supabase_admin, ca pe Supabase), rolurile API, auth.uid() din claim-ul sub,
// scheletul supabase/tests/20270310a_ofertare_ocr_local_implicit_schelet.sql (tabelele si drepturile din dumpul clonei 176) + functiile existente de
// care depinde migrarea copiate VERBATIM din migrarile lor, apoi drepturile implicite Supabase (ALL pe obiectele noi) - migrarea trebuie sa le retraga.
// Livrarea ca runnerul: tranzactie READ COMMITTED + marcajul gazpet.livrare_migrare legat de txid. Proba pe clona de productie o face coordonatoarea.
// Asteptarile sunt scrise din brief si din regulile casei (Q1 = C: rezervare inaintea fiecarui apel, plafon pe licitatie aprobat de cine trece poarta pe
// cheltuiala, oprire curata la plafon; textul in document cu proveniența ocr_local_neverificat; L03 CAS pe token / sha; L08 identitatea din auth.uid()),
// nu din codul migrarii.
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  forma (validatorul runnerului, LF fara BOM in fisierele noi), amprentele dependentelor = corpurile din migrarile lor (+ paritate cu dumpul daca
//       DUMP_176=<fisier> e dat), aplicarea, a doua aplicare refuzata, refuzurile preflight (starea neschimbata), poarta 0e = 0 randuri
//   t1  comportamentul: pornirea + plafonul, RLS / drepturi, cererea din workerul NAS (garda, idempotenta, sha schimbat), preluarea / termenul,
//       descarcarile, semnul de viata, banii (rezervare / decontare / plafoane / poarta), textul (CAS, partial, depasit), esecul, anularea
//   t2  revenirea: refuzuri (date, deriva), aplicare -> revenire = catalogul EXACT de dinainte, reaplicare
//   t3  MUTANTI (fiecare TREBUIE prins)
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_ofertare_ocr_local_implicit_local.mjs
//   --scrie = completeaza constantele DE_GENERAT / AMPRENTA_* din migrare si revenire (generatorul), apoi ruleaza proba.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citesteBrut = rel => readFileSync(join(ROOT, rel), 'utf8')
const citeste = rel => citesteBrut(rel).replace(/\r/g, '')
const sha256 = s => createHash('sha256').update(s, 'utf8').digest('hex')

const NUME = '20270310a_ofertare_ocr_local_implicit', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// ---- functiile existente, VERBATIM din migrarile lor (de la CREATE pana la sfarsitul corpului) ----
const DEP = [
  ['20260912_ofertare_acces_fara_parametru.sql', 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()', 'public.fn_are_acces_ofertare()', 'AMPRENTA_ACCES'],
  ['20261124a_ofertare_poarta_cheltuiala.sql', 'CREATE FUNCTION public.fn_ofertare_poate_cheltui(', 'public.fn_ofertare_poate_cheltui(bigint, uuid)', 'AMPRENTA_POATE_CHELTUI'],
  ['20261124a_ofertare_poarta_cheltuiala.sql', 'CREATE FUNCTION public.ofertare_coada_porneste(', 'public.ofertare_coada_porneste(text, bigint)', 'AMPRENTA_COADA_PORNESTE'],
  ['20260930k_ofertare_ingest_garda.sql', 'CREATE FUNCTION public.ofertare_ingest_garda_notifica(', 'public.ofertare_ingest_garda_notifica(bigint, text)', 'AMPRENTA_GARDA_NOTIFICA'],
  ['20260930k_ofertare_ingest_garda.sql', 'CREATE FUNCTION public.ofertare_ingest_garda_incearca(', 'public.ofertare_ingest_garda_incearca(bigint, bigint, text, text)', 'AMPRENTA_GARDA_INCEARCA'],
  ['20260930k_ofertare_ingest_garda.sql', 'CREATE FUNCTION public.ofertare_ingest_garda_rezultat(', 'public.ofertare_ingest_garda_rezultat(bigint, uuid, text, text, bigint, text, text, jsonb)', 'AMPRENTA_GARDA_REZULTAT'],
  ['20261031b_ofertare_text_scrie_cas.sql', 'CREATE OR REPLACE FUNCTION public.fn_ofertare_cb_text_scrie(', 'public.fn_ofertare_cb_text_scrie(bigint, text, text, text, text, integer[])', 'AMPRENTA_TEXT_SCRIE'],
  ['20261105a_ai_plafon_lunar.sql', 'CREATE OR REPLACE FUNCTION public.fn_ai_plafon_rezerva(', 'public.fn_ai_plafon_rezerva(text, numeric, numeric, uuid)', 'AMPRENTA_AI_REZERVA'],
  ['20261105a_ai_plafon_lunar.sql', 'CREATE OR REPLACE FUNCTION public.fn_ai_plafon_deconteaza(', 'public.fn_ai_plafon_deconteaza(bigint, numeric)', 'AMPRENTA_AI_DECONTEAZA'],
  ['20261024b_ofertare_loturi_mvp.sql', 'CREATE FUNCTION public.fn_ofertare_eligibilitate(', 'public.fn_ofertare_eligibilitate(bigint, bigint)', 'AMPRENTA_ELIGIBILITATE'],
  ['20261024b_ofertare_loturi_mvp.sql', 'CREATE FUNCTION public.fn_ofertare_document_eligibil(', 'public.fn_ofertare_document_eligibil(bigint)', 'AMPRENTA_ELIGIBIL'],
]
function extrage(fisier, antet) {
  const t = citeste('supabase/migrations/' + fisier)
  const i = t.indexOf(antet)
  if (i < 0 || t.indexOf(antet, i + 1) >= 0) throw new Error(`antetul ${antet} nu apare exact o data in ${fisier}`)
  const m = /\bAS\s+(\$[A-Za-z_]*\$)/.exec(t.slice(i))
  const corp = i + m.index + m[0].length
  const sf = t.indexOf(m[1] + ';', corp)
  return { sql: t.slice(i, sf + m[1].length + 1), prosrc: t.slice(corp, sf) }
}
const FUNCTII = DEP.map(([f, a]) => extrage(f, a))
// (inlocuirea prin functie: corpurile contin „$$”, pe care String.replace l-ar interpreta)
const SCHELET = citeste(F_SCHELET).replace('-- @FUNCTII_DIN_MIGRARI', () => FUNCTII.map(x => x.sql).join('\n\n'))
process.on('unhandledRejection', e => { console.error('EROARE:', e?.message ?? e, e?.where ? '| ' + e.where.split('\n')[0] : ''); process.exit(2) })

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']
const IMPLICITE = `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;`

// identitati sintetice
const U = { OWNER: '00000000-0000-4000-8000-0000000000a1', RESP: '00000000-0000-4000-8000-0000000000a2', EDIT: '00000000-0000-4000-8000-0000000000a3',
  NOMOD: '00000000-0000-4000-8000-0000000000a4', RESPX: '00000000-0000-4000-8000-0000000000a5' }
const LIC1 = 9101, LIC2 = 9102, LIC3 = 9103
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ${Object.entries(U).map(([k, u]) => `('${u}', '${k}', ${k === 'OWNER'})`).join(', ')};
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.RESP}', 'ofertare', 'editor'), ('${U.EDIT}', 'ofertare', 'editor'),
  ('${U.RESPX}', 'ofertare', 'editor');
INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id, responsabil_setat_de, responsabil_numitor_autorizat, stare_loturi) VALUES
  (${LIC1}, 'T-1', 'AUTORITATE TEST', 'conducta de test', '${U.RESP}', '${U.OWNER}', true, 'fara_loturi'),
  (${LIC2}, 'T-2', 'AUTORITATE TEST', 'loturi neinitializate', NULL, NULL, NULL, 'neinitializat'),
  (${LIC3}, 'T-3', 'AUTORITATE TEST', 'responsabil retras ulterior', '${U.RESPX}', '${U.OWNER}', true, 'fara_loturi');
INSERT INTO public.ofertare_documente_atribuire (id, licitatie_id, fisier_path, nume_original, tip) VALUES
  (801, ${LIC1}, '${LIC1}/atribuire/fisa.pdf', 'fisa.pdf', 'fisa_date'),
  (802, ${LIC1}, '${LIC1}/atribuire/caiet.pdf', 'caiet.pdf', 'cs_volum'),
  (803, ${LIC2}, '${LIC2}/atribuire/x.pdf', 'x.pdf', 'alta'),
  (804, ${LIC1}, '${LIC1}/atribuire/mutat.pdf', 'mutat.pdf', 'alta'),
  (805, ${LIC1}, '${LIC1}/atribuire/esec.pdf', 'esec.pdf', 'alta'),
  (806, ${LIC1}, '${LIC1}/atribuire/anulat.pdf', 'anulat.pdf', 'alta'),
  (807, ${LIC3}, '${LIC3}/atribuire/poarta.pdf', 'poarta.pdf', 'alta'),
  (808, ${LIC1}, '${LIC1}/atribuire/termen.pdf', 'termen.pdf', 'alta');
INSERT INTO public.ofertare_documente_atribuire (id, licitatie_id, fisier_path, nume_original, tip, pagina_offset) VALUES
  (809, ${LIC1}, '${LIC1}/atribuire/caiet — p2_pag11-13.pdf', 'caiet — p2_pag11-13.pdf', 'cs_volum', 10);`

async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER')
  await db.exec(SCHELET)
  await db.exec(IMPLICITE)
  await db.exec(DATE)
  return db
}
async function caRunner(db, nume, text, { marcaj = true, final = 'COMMIT' } = {}) {
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text)
    await db.exec(final)
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* anulata */ } return { ok: false, eroare: String(e.message) } }
}
// un apel ca un client: rolul API + JWT-ul (sub) puse ca PostgREST, intr-o tranzactie proprie
async function ca(db, rol, uid, sql, params = []) {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${rol}`)
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid ?? ''])
    const r = await db.query(sql, params)
    await db.exec('COMMIT')
    return { ok: true, rows: r.rows, v: r.rows[0] ? Object.values(r.rows[0])[0] : undefined }
  } catch (e) { await db.exec('ROLLBACK'); return { ok: false, code: e.code, msg: String(e.message) } }
}
const val = async (db, sql, p = []) => { const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }
const AMPRENTA = `SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
  || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) AS v FROM pg_proc p WHERE p.oid = to_regprocedure($1)`
// instantaneul catalogului (functii publice + drepturi, tabele + drepturi + politici + constrangeri), pentru „revenire = starea de dinainte”
const INSTANTANEU = `SELECT md5(concat_ws('#',
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || coalesce(p.proconfig::text, ''), ','
            ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  (SELECT string_agg(po.polname || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), ''), ',' ORDER BY po.polname) FROM pg_policy po),
  (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k
     WHERE k.connamespace = 'public'::regnamespace))) AS v`

const RPC = {
  porneste: (l, p) => [`SELECT public.fn_ofertare_ocrl_porneste($1, $2) AS r`, [l, p]],
  opreste: l => [`SELECT public.fn_ofertare_ocrl_plafon_opreste($1) AS r`, [l]],
  anuleaza: c => [`SELECT public.fn_ofertare_ocrl_anuleaza($1) AS r`, [c]],
  cere: (d, t, s, o, p) => [`SELECT public.fn_ofertare_ocrl_cere($1, $2, $3, $4, $5) AS r`, [d, t, s, o, p]],
  preia: l => [`SELECT public.fn_ofertare_ocrl_preia($1) AS r`, [l]],
  pdf: (c, t) => [`SELECT public.fn_ofertare_ocrl_pdf($1, $2) AS r`, [c, t]],
  hb: (c, t, f) => [`SELECT public.fn_ofertare_ocrl_heartbeat($1, $2, $3) AS r`, [c, t, f]],
  rezerva: (c, t, k, s, sc) => [`SELECT public.fn_ofertare_ocrl_rezerva($1, $2, $3, $4, $5) AS r`, [c, t, k, s, sc]],
  deconteaza: (k, c) => [`SELECT public.fn_ofertare_ocrl_deconteaza($1, $2) AS r`, [k, c]],
  text: (c, t, x, n, p, r) => [`SELECT public.fn_ofertare_ocrl_text_scrie($1, $2, $3, $4, $5, $6) AS r`, [c, t, x, n, p, r]],
  esec: (c, t, m) => [`SELECT public.fn_ofertare_ocrl_esec($1, $2, $3) AS r`, [c, t, m]],
  garda: d => [`SELECT public.ofertare_ingest_garda_incearca($1, NULL, NULL, 'nas:ingest') AS r`, [d]],
}
const srv = (db, [sql, p]) => ca(db, 'service_role', null, sql, p)
const ecran = (db, uid, [sql, p]) => ca(db, 'authenticated', uid, sql, p)
const K = n => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
const SHA_A = 'a'.repeat(64), SHA_B = 'b'.repeat(64)
const TEXT_OK = '⟦PAGINA 1⟧\nFisa de date: termen 30 de zile\n\n⟦PAGINA 2⟧\nGarantie 2%'

// o cerere preluata pe documentul d (garda -> cere -> preia); intoarce { cerere, token }
async function cerereVie(db, d, sha = SHA_A, pagini = 3) {
  const g = await srv(db, RPC.garda(d))
  if (!g.ok || g.v.actiune !== 'continua') throw new Error('garda: ' + JSON.stringify(g))
  const c = await srv(db, RPC.cere(d, g.v.token, sha, 1000, pagini))
  if (!c.ok) throw new Error('cere: ' + c.msg)
  const p = await srv(db, RPC.preia('srv-ai'))
  if (!p.ok || !p.v.cerere || p.v.cerere.id !== c.v.cerere_id) throw new Error('preia: ' + JSON.stringify(p))
  return { cerere: c.v.cerere_id, token: p.v.cerere.token, preia: p.v }
}

// ---- generatorul: amprentele dependentelor (inainte) si ale functiilor livrate (revenirea) ----
const inlocuiesteValoare = (text, cheie, valoare, n = 1) => {
  const re = new RegExp(`("${cheie.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":)"[^"]*"`, 'g')
  const k = (text.match(re) || []).length
  if (k !== n) throw new Error(`generator: ${cheie} apare de ${k} ori (asteptat ${n})`)
  return text.replace(re, `$1"${valoare}"`)
}
const NOI = ['public.fn_ofertare_ocrl_porneste(bigint, numeric)', 'public.fn_ofertare_ocrl_plafon_opreste(bigint)', 'public.fn_ofertare_ocrl_anuleaza(bigint)',
  'public.fn_ofertare_ocrl_cere(bigint, uuid, text, bigint, integer)', 'public.fn_ofertare_ocrl_preia(text)', 'public.fn_ofertare_ocrl_pdf(bigint, uuid)',
  'public.fn_ofertare_ocrl_heartbeat(bigint, uuid, text)', 'public.fn_ofertare_ocrl_rezerva(bigint, uuid, uuid, numeric, text)',
  'public.fn_ofertare_ocrl_deconteaza(uuid, numeric)', 'public.fn_ofertare_ocrl_text_scrie(bigint, uuid, text, integer[], text, jsonb)',
  'public.fn_ofertare_ocrl_esec(bigint, uuid, text)']
async function genereaza() {
  const db = await bazaNoua()
  const ampDep = {}
  for (const [, , sig, marcaj] of DEP) if (marcaj) ampDep[sig] = await val(db, AMPRENTA, [sig])
  let mig = citesteBrut(F_MIG)
  for (const [sig, a] of Object.entries(ampDep)) mig = inlocuiesteValoare(mig, sig, a)
  const r = await caRunner(db, NUME, mig.replace(/\r/g, ''))
  if (!r.ok) throw new Error('generator: migrarea nu se aplica: ' + r.eroare)
  let rev = citesteBrut(F_REV)
  for (const sig of NOI) rev = inlocuiesteValoare(rev, sig, await val(db, AMPRENTA, [sig]))
  await db.close()
  if (/AMPRENTA_[A-Z_]+"|DE_GENERAT/.test(mig + rev)) throw new Error('generator: au ramas constante negenerate')
  writeFileSync(join(ROOT, F_MIG), mig)
  writeFileSync(join(ROOT, F_REV), rev)
  console.log('SCRIS', F_MIG, F_REV)
}
if (process.argv.includes('--scrie')) await genereaza()
const MIG = citeste(F_MIG), REV = citeste(F_REV)
// Fixtura pentru un cluster PostgreSQL REAL si dispensabil (supabase/tests/20270310a_ofertare_ocr_local_implicit_concurenta.sh): aceeasi baza ca
// proba PGlite (rolurile API create doar daca lipsesc, auth.uid(), scheletul cu functiile verbatim, drepturile implicite, datele sintetice) +
// migrarea livrata ca runnerul (READ COMMITTED + marcajul legat de txid). Rulata de superuser-ul `postgres` (garda migrarii cere current_user postgres).
if (arg('--fixtura-pg')) {
  const roluri = `DO $r$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
END $r$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
${BOOT[BOOT.length - 2]};
${BOOT[BOOT.length - 1]};`
  const runner = ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${NUME}:' || txid_current(), true);`, MIG, 'COMMIT;'].join('\n')
  writeFileSync(arg('--fixtura-pg'), [roluri, SCHELET, IMPLICITE, DATE, runner].join('\n'))
  console.log('FIXTURA', arg('--fixtura-pg'))
  process.exit(0)
}
const aplica = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const PY = (() => {
  for (const c of [['python3'], ['py', '-3'], ['python']]) {
    try { if (/^Python 3\./.test(execFileSync(c[0], [...c.slice(1), '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim())) return c } catch { /* urmatorul */ }
  }
  return ['python3']
})()
const validator = fisier => {
  try {
    const o = execFileSync(PY[0], [...PY.slice(1), join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.stdout || e.message).trim() } }
}
const C0E = citeste('scripts/control_0e.sql')
const tabeleNoi = db => val(db, `SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'ofertare\\_ocrl\\_%'`)

// ================================================================================================================================================
if (ruleaza('t0')) {
  console.log('t0. forma, amprentele, aplicarea, refuzurile preflight, poarta 0e')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f))
    ok(v.ok, `validatorul runnerului accepta ${f}: ${v.out.split('\n').pop()}`)
  }
  for (const f of [F_REV, F_SCHELET, 'scripts/pglite/test_ofertare_ocr_local_implicit_local.mjs']) {
    const b = readFileSync(join(ROOT, f))
    ok(b[0] !== 0xef && !b.includes(0x0d), `${f}: LF, fara BOM`)
  }
  ok(!/AMPRENTA_[A-Z_]+"|DE_GENERAT/.test(MIG + REV), 'migrarea si revenirea nu mai au constante negenerate')
  const db = await bazaNoua()
  for (const [, , sig, marcaj] of DEP) {
    if (!marcaj) continue
    const a = await val(db, AMPRENTA, [sig])
    ok(MIG.includes(`"${sig}":"${a}"`), `amprenta ${sig} din migrare = corpul din migrarea ei (${a})`)
  }
  // paritatea corpurilor copiate cu productia (dumpul clonei; fisierul NU e in repo: DUMP_176=<cale>)
  const fDump = arg('--dump') || process.env.DUMP_176
  if (fDump && existsSync(fDump)) {
    const dump = readFileSync(fDump, 'utf8').replace(/\r/g, '')
    for (let i = 0; i < DEP.length; i++) {
      const nume = DEP[i][2].slice('public.'.length, DEP[i][2].indexOf('('))
      const k = dump.indexOf(`\nCREATE FUNCTION public.${nume}(`)
      const m = /\n {4}AS (\$[A-Za-z_]*\$)/.exec(dump.slice(k))
      const a = k + m.index + m[0].length
      const din = dump.slice(a, dump.indexOf(m[1], a))
      ok(din === FUNCTII[i].prosrc, `corpul ${DEP[i][2]} = cel din dumpul productiei`)
    }
  } else console.log('  ..  paritatea cu dumpul productiei sarita (DUMP_176 nedat): o face proba pe clona')
  ok((await aplica(db)).ok, 'migrarea se aplica pe baza de proba')
  ok((await tabeleNoi(db)) === 3, 'cele 3 tabele exista')
  const r2 = await aplica(db)
  ok(!r2.ok && /exista deja/.test(r2.eroare), `a doua aplicare refuzata: ${r2.eroare}`)
  const o0e = await db.query(C0E)
  ok(o0e.rows.length === 0, `poarta 0e dupa aplicare: ${o0e.rows.length} randuri`)
  await db.close()
  // refuzurile preflight: fiecare lasa baza fara obiectele noi
  const refuzuri = [
    ['fara marcajul runnerului', null, { marcaj: false }, /garda start invalida/],
    ['poarta pe cheltuiala schimbata', `CREATE OR REPLACE FUNCTION public.fn_ofertare_poate_cheltui(p_licitatie_id bigint, p_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ SELECT true $x$`, {}, /fn_ofertare_poate_cheltui.*forma revizuita/],
    ['garda cu alt search_path', `ALTER FUNCTION public.ofertare_ingest_garda_rezultat(bigint, uuid, text, text, bigint, text, text, jsonb) SET search_path = public`, {}, /ofertare_ingest_garda_rezultat.*forma revizuita/],
    ['eligibilitatea pe loturi schimbata (chemata indirect)', `ALTER FUNCTION public.fn_ofertare_eligibilitate(bigint, bigint) SET work_mem = '4MB'`, {}, /fn_ofertare_eligibilitate.*forma revizuita/],
    ['plafonul lunar INVOKER',`ALTER FUNCTION public.fn_ai_plafon_rezerva(text, numeric, numeric, uuid) SECURITY INVOKER`, {}, /fn_ai_plafon_rezerva.*forma revizuita/],
    ['20261101b neaplicata', `ALTER TABLE public.ofertare_doc_texte_prov DROP CONSTRAINT ofertare_doc_texte_prov_origine_check; ALTER TABLE public.ofertare_doc_texte_prov ADD CONSTRAINT ofertare_doc_texte_prov_origine_check CHECK (origine = ANY (ARRAY['transcriere', 'sinteza_ai']))`, {}, /20261101b/],
    ['coada NAS in alta forma', `ALTER TABLE public.ofertare_ingest_coada ALTER COLUMN licitatie_id TYPE bigint`, {}, /ofertare_ingest_coada nu au forma/],
    ['documentul in alta forma', `ALTER TABLE public.ofertare_documente_atribuire ALTER COLUMN pagini_necitite TYPE bigint[]`, {}, /ofertare_documente_atribuire nu au forma/],
  ]
  for (const [nume, pre, o, re] of refuzuri) {
    const d = await bazaNoua()
    if (pre) await d.exec(pre)
    const r = await aplica(d, MIG, o)
    ok(!r.ok && re.test(r.eroare) && (await tabeleNoi(d)) === 0, `refuz preflight (${nume}): ${r.ok ? 'APLICATA' : r.eroare}`)
    await d.close()
  }
}

// ================================================================================================================================================
if (ruleaza('t1')) {
  console.log('t1. comportamentul')
  const db = await bazaNoua()
  if (!(await aplica(db)).ok) throw new Error('t1: migrarea nu se aplica')
  // --- pornirea + plafonul (Q1 = C: aprobat de cine trece poarta pe cheltuiala, afisat inainte; L08 identitatea din auth.uid())
  let r = await ecran(db, U.EDIT, RPC.porneste(LIC1, 25))
  ok(!r.ok && r.code === '42501', `editor fara drept de cheltuiala nu porneste: ${r.code}`)
  r = await ca(db, 'anon', null, ...RPC.porneste(LIC1, 25))
  ok(!r.ok && r.code === '42501', `anon nu porneste (fara EXECUTE): ${r.code}`)
  for (const p of [50.01, -1, 1.005, null]) {
    r = await ecran(db, U.RESP, RPC.porneste(LIC1, p))
    ok(!r.ok && r.code === '22023', `plafon invalid ${p} refuzat: ${r.code}`)
  }
  r = await ecran(db, U.RESP, RPC.porneste(LIC1, 25))
  ok(r.ok && r.v.plafon_usd == 25 && r.v.activ === true, `responsabilul numit de owner porneste cu plafon 25: ${JSON.stringify(r.v ?? r.msg)}`)
  ok(await val(db, `SELECT aprobat_de = $1 FROM public.ofertare_ocrl_plafon WHERE licitatie_id = $2`, [U.RESP, LIC1]), 'aprobat_de = auth.uid() al celui care porneste')
  ok(await val(db, `SELECT activ AND cerut_de = $1 FROM public.ofertare_ingest_coada WHERE licitatie_id = $2`, [U.RESP, LIC1]), 'coada NAS pornita in aceeasi tranzactie, cerut_de = el')
  r = await ecran(db, U.OWNER, RPC.porneste(LIC1, 0))
  ok(r.ok && r.v.activ === false, 'plafon 0 = citire locala fara verificare Claude (inactiv)')
  await ecran(db, U.OWNER, RPC.porneste(LIC1, 25))
  // --- RLS / drepturile tabelelor
  r = await ecran(db, U.EDIT, [`SELECT count(*)::int AS n FROM public.ofertare_ocrl_plafon`, []])
  ok(r.ok && r.v === 1, `editorul Ofertare vede plafonul: ${r.v}`)
  r = await ecran(db, U.NOMOD, [`SELECT count(*)::int AS n FROM public.ofertare_ocrl_plafon`, []])
  ok(r.ok && r.v === 0, `fara modulul Ofertare nu vede nimic: ${r.v}`)
  r = await ecran(db, U.OWNER, [`UPDATE public.ofertare_ocrl_plafon SET plafon_usd = 50`, []])
  ok(!r.ok && r.code === '42501', `nici ownerul nu scrie direct plafonul (doar prin RPC): ${r.code}`)
  r = await ecran(db, U.OWNER, [`INSERT INTO public.ofertare_ocrl_cereri (licitatie_id, document_id, cerut_de, fisier_path, pdf_sha256, pdf_octeti, pagini, critic) VALUES (${LIC1}, 802, '${U.OWNER}', 'x', '${SHA_A}', 1, 1, false)`, []])
  ok(!r.ok && r.code === '42501', `inserarea directa a unei cereri refuzata: ${r.code}`)
  r = await ca(db, 'anon', null, `SELECT count(*) FROM public.ofertare_ocrl_cereri`)
  ok(!r.ok && r.code === '42501', `anon nu citeste cererile: ${r.code}`)
  r = await ca(db, 'service_role', null, `UPDATE public.ofertare_ocrl_cereri SET stare = 'scrisa'`)
  ok(!r.ok && r.code === '42501', `service_role nu scrie direct cererile (doar prin RPC): ${r.code}`)
  r = await ca(db, 'service_role', null, `SELECT count(*) FROM public.ofertare_ocrl_rezervari`)
  ok(!r.ok && r.code === '42501', `service_role nu citeste direct rezervarile: ${r.code}`)
  // (r6 P2) secventa cererilor: niciun drept pentru rolurile API (setval / nextval refuzate); cererile se creeaza doar prin functia DEFINER
  for (const rol of ['anon', 'authenticated', 'service_role']) {
    r = await ca(db, rol, U.OWNER, `SELECT setval('public.ofertare_ocrl_cereri_id_seq', 1000000)`)
    ok(!r.ok && r.code === '42501', `${rol}: setval pe secventa cererilor refuzat (${r.code})`)
    ok((await val(db, `SELECT has_sequence_privilege('${rol}', 'public.ofertare_ocrl_cereri_id_seq', 'USAGE') OR has_sequence_privilege('${rol}', 'public.ofertare_ocrl_cereri_id_seq', 'SELECT')
      OR has_sequence_privilege('${rol}', 'public.ofertare_ocrl_cereri_id_seq', 'UPDATE')`)) === false, `${rol}: niciun drept pe secventa`)
  }
  r = await ecran(db, U.RESP, RPC.cere(801, K(1), SHA_A, 10, 1))
  ok(!r.ok && r.code === '42501', `ecranul nu poate crea cereri (functia workerului): ${r.code}`)
  r = await ecran(db, U.RESP, RPC.preia('x'))
  ok(!r.ok && r.code === '42501', `ecranul nu poate prelua cereri: ${r.code}`)
  // --- cererea din workerul NAS (garda = mutexul documentului)
  const g1 = (await srv(db, RPC.garda(801))).v
  r = await srv(db, RPC.cere(801, K(99), SHA_A, 1000, 3))
  ok(!r.ok && r.code === '42501', `tokenul garzii strain refuzat: ${r.code}`)
  r = await srv(db, RPC.cere(801, g1.token, 'XYZ', 1000, 3))
  ok(!r.ok && r.code === '22023', `sha256 invalid refuzat: ${r.code}`)
  r = await srv(db, RPC.cere(801, g1.token, SHA_A, 1000, 3))
  ok(r.ok && r.v.cerere_id > 0, `cererea creata: ${JSON.stringify(r.v ?? r.msg)}`)
  const c1 = r.v.cerere_id
  let doc = (await db.query(`SELECT status_procesare, ocr, eroare, pagini FROM public.ofertare_documente_atribuire WHERE id = 801`)).rows[0]
  ok(doc.status_procesare === 'in_lucru' && doc.ocr === true && doc.pagini === 3 && /citire locala/.test(doc.eroare), `documentul 'in_lucru' cu nota vizibila: ${JSON.stringify(doc)}`)
  ok(await val(db, `SELECT incercare_token IS NULL AND incercari_esuate = 0 FROM public.ofertare_ingest_garda WHERE doc_id = 801`), 'incercarea garzii inchisa „predat” (contoarele neatinse)')
  let cer = (await db.query(`SELECT critic, cerut_de, stare, fisier_path FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c1])).rows[0]
  ok(cer.critic === true && cer.cerut_de === U.OWNER && cer.stare === 'ceruta', `cererea: fisa de date = critica, cerut_de = cine a pornit coada (din BD): ${JSON.stringify(cer)}`)
  const g2 = (await srv(db, RPC.garda(801))).v
  r = await srv(db, RPC.cere(801, g2.token, SHA_A, 1000, 3))
  ok(r.ok && r.v.cerere_id === c1, 'idempotent: acelasi document + acelasi sha = aceeasi cerere')
  const g3 = (await srv(db, RPC.garda(801))).v
  r = await srv(db, RPC.cere(801, g3.token, SHA_B, 1200, 3))
  ok(r.ok && r.v.cerere_id !== c1, 'alt sha = cerere noua')
  const c1b = r.v.cerere_id
  ok((await val(db, `SELECT stare FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c1])) === 'depasita', 'cererea veche devine „depasita”')
  ok((await val(db, `SELECT count(*)::int FROM public.ofertare_ocrl_cereri WHERE document_id = 801 AND stare IN ('ceruta', 'preluata')`)) === 1, 'o singura cerere vie pe document')
  // coada nepornita / document neeligibil
  const g803 = (await srv(db, RPC.garda(803))).v
  r = await srv(db, RPC.cere(803, g803.token, SHA_A, 10, 1))
  ok(!r.ok && r.code === '55000' && /nu e pornita/.test(r.msg), `coada licitatiei nepornita = refuz: ${r.msg}`)
  await ecran(db, U.OWNER, RPC.porneste(LIC2, 5))
  r = await srv(db, RPC.cere(803, g803.token, SHA_A, 10, 1))
  ok(!r.ok && r.code === '55000' && /eligibil/.test(r.msg), `document neeligibil (loturi) = refuz: ${r.msg}`)
  // --- preluarea, descarcarile, semnul de viata
  r = await srv(db, RPC.preia('Srv AI'))
  ok(!r.ok && r.code === '22023', `lucrator invalid refuzat: ${r.code}`)
  r = await srv(db, RPC.preia('srv-ai'))
  ok(r.ok && r.v.cerere?.id === c1b && r.v.cerere.critic === true && r.v.plafon?.disponibil_usd == 25, `preluarea: cererea vie, cu plafonul disponibil: ${JSON.stringify(r.v)}`)
  const k1 = r.v.cerere.token
  r = await srv(db, RPC.preia('srv-ai'))
  ok(r.ok && r.v.cerere === null, 'nimic altceva de preluat (cererea preluata nu se ia de doua ori)')
  for (let i = 1; i <= 5; i++) r = await srv(db, RPC.pdf(c1b, k1))
  ok(r.ok && r.v.rezultat === 'permis' && r.v.fisier_path === `${LIC1}/atribuire/fisa.pdf` && r.v.pdf_sha256 === SHA_B, 'calea PDF-ului: de 5 ori')
  r = await srv(db, RPC.pdf(c1b, k1))
  ok(r.ok && r.v.rezultat === 'limita', 'a 6-a descarcare refuzata (limita)')
  r = await srv(db, RPC.pdf(c1b, K(5)))
  ok(r.ok && r.v.rezultat === 'respins', 'calea PDF-ului cu token strain: respins')
  r = await srv(db, RPC.hb(c1b, k1, 'citire'))
  ok(r.ok && r.v.acceptat === true, 'semnul de viata cu tokenul propriu')
  r = await srv(db, RPC.hb(c1b, K(5), 'citire'))
  ok(r.ok && r.v.acceptat === false, 'semnul de viata cu token strain: neacceptat')
  r = await srv(db, RPC.hb(c1b, k1, 'altceva'))
  ok(!r.ok && r.code === '22023', 'faza invalida refuzata')
  // --- banii (L22: rezervarea inaintea apelului; L04 cheie per apel; decontare o singura data)
  r = await srv(db, RPC.rezerva(c1b, k1, K(11), 0.02, 'arbitraj'))
  ok(r.ok && r.v.ok === true && r.v.existenta === false, `rezervarea: ${JSON.stringify(r.v ?? r.msg)}`)
  r = await srv(db, RPC.rezerva(c1b, k1, K(11), 0.02, 'arbitraj'))
  ok(r.ok && r.v.existenta === true, 'aceeasi cheie + acelasi apel = aceeasi rezervare (idempotent)')
  r = await srv(db, RPC.rezerva(c1b, k1, K(11), 0.03, 'arbitraj'))
  ok(!r.ok && r.code === '22023', 'aceeasi cheie + alta suma = refuz')
  for (const s of [0, 1.5, 0.00001]) {
    r = await srv(db, RPC.rezerva(c1b, k1, K(12), s, 'arbitraj'))
    ok(!r.ok && r.code === '22023', `suma invalida ${s} refuzata`)
  }
  r = await srv(db, RPC.rezerva(c1b, K(5), K(13), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'token', 'rezervare cu token strain: refuz (nimic scris)')
  let pl = (await db.query(`SELECT rezervat_usd::text, consumat_usd::text FROM public.ofertare_ocrl_plafon WHERE licitatie_id = $1`, [LIC1])).rows[0]
  ok(pl.rezervat_usd === '0.0200' && pl.consumat_usd === '0.0000', `plafonul licitatiei: rezervat 0,02: ${JSON.stringify(pl)}`)
  ok((await val(db, `SELECT rezervat_usd::text FROM public.ai_plafon_lunar WHERE cheie = 'ofertare-ocr-local'`)) === '0.020000', 'plafonul lunar general (ofertare-ocr-local): rezervat 0,02')
  r = await srv(db, RPC.deconteaza(K(11), 0.0133))
  ok(r.ok && r.v.cost_usd == 0.0133, 'decontarea cu costul real')
  r = await srv(db, RPC.deconteaza(K(11), 0.0133))
  ok(r.ok && r.v.deja === true, 'aceeasi decontare repetata = idempotenta')
  r = await srv(db, RPC.rezerva(c1b, k1, K(11), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'inchisa' && r.v.existenta === true, `(r1 P1) cheia unei rezervari decontate nu mai autorizeaza un apel: ${JSON.stringify(r.v)}`)
  r = await srv(db, RPC.deconteaza(K(11), 0.01))
  ok(!r.ok && r.code === '55000', 'alta decontare pe aceeasi rezervare = refuz')
  pl = (await db.query(`SELECT rezervat_usd::text, consumat_usd::text FROM public.ofertare_ocrl_plafon WHERE licitatie_id = $1`, [LIC1])).rows[0]
  ok(pl.rezervat_usd === '0.0000' && pl.consumat_usd === '0.0133', `plafonul dupa decontare: ${JSON.stringify(pl)}`)
  ok((await val(db, `SELECT stare || ':' || cost_real::text FROM public.ai_plafon_rezervari`)) === 'decontat:0.013300', 'rezervarea din plafonul lunar decontata la costul real')
  await srv(db, RPC.rezerva(c1b, k1, K(14), 0.02, 'transcriere'))
  r = await srv(db, RPC.deconteaza(K(14), 0.05))
  ok(!r.ok && r.code === '22023', 'costul real peste rezervare = refuz (se deconteaza ca necunoscut)')
  r = await srv(db, RPC.deconteaza(K(14), null))
  ok(r.ok && r.v.cost_usd == 0.02, 'cost necunoscut (NULL) = suma rezervata ramane socotita')
  ok((await val(db, `SELECT stare FROM public.ofertare_ocrl_rezervari WHERE cheie = $1`, [K(14)])) === 'pastrata', 'rezervarea necunoscuta = „pastrata”')
  // plafonul licitatiei atins = oprire curata (refuz, nimic scris)
  r = await ecran(db, U.OWNER, RPC.porneste(LIC1, 0.03))
  ok(!r.ok && r.code === '22023', 'plafonul nu poate cobori sub ce s-a cheltuit (0,0333)')
  r = await ecran(db, U.OWNER, RPC.porneste(LIC1, 0.05))
  ok(r.ok, 'plafonul coborat la 0,05 (peste cheltuit)')
  r = await srv(db, RPC.rezerva(c1b, k1, K(15), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'plafon', `plafonul licitatiei atins = refuz curat: ${JSON.stringify(r.v)}`)
  ok((await val(db, `SELECT count(*)::int FROM public.ofertare_ocrl_rezervari WHERE cheie = $1`, [K(15)])) === 0, 'refuzul nu scrie nicio rezervare')
  // oprirea verificarii: oricine cu acces Ofertare (siguranta ocoleste poarta pe cheltuiala, L20)
  await ecran(db, U.OWNER, RPC.porneste(LIC1, 25))
  r = await srv(db, RPC.rezerva(c1b, k1, K(21), 0.02, 'arbitraj'))
  ok(r.ok && r.v.ok === true, 'o rezervare deschisa inainte de oprire')
  r = await ecran(db, U.NOMOD, RPC.opreste(LIC1))
  ok(!r.ok && r.code === '42501', 'fara modulul Ofertare nu opreste')
  r = await ecran(db, U.EDIT, RPC.opreste(LIC1))
  ok(r.ok && r.v.oprite === 1, 'editorul Ofertare opreste verificarea Claude')
  r = await srv(db, RPC.rezerva(c1b, k1, K(16), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'plafon_oprit', 'dupa oprire: rezervarea refuzata (plafon_oprit)')
  r = await srv(db, RPC.rezerva(c1b, k1, K(21), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'plafon_oprit' && r.v.existenta === true, `(r1 P1) aceeasi cheie, rezervare deschisa, dupa oprire: refuz (nu „ok”): ${JSON.stringify(r.v)}`)
  r = await srv(db, RPC.deconteaza(K(21), 0))
  ok(r.ok && r.v.cost_usd == 0, 'apelantul, care n-a facut apelul, inchide rezervarea refuzata cu cost 0')
  await ecran(db, U.OWNER, RPC.porneste(LIC1, 25))
  // plafonul lunar general atins
  await db.exec(`UPDATE public.ai_plafon_lunar SET plafon_usd = consumat_usd + rezervat_usd + 0.01 WHERE cheie = 'ofertare-ocr-local'`)
  r = await srv(db, RPC.rezerva(c1b, k1, K(17), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'plafon_lunar', `plafonul lunar atins = refuz curat: ${JSON.stringify(r.v ?? r.msg)}`)
  await db.exec(`UPDATE public.ai_plafon_lunar SET plafon_usd = 100 WHERE cheie = 'ofertare-ocr-local'`)
  // poarta: cel care a aprobat plafonul nu mai e responsabil = cheltuiala oprita
  await ecran(db, U.RESPX, RPC.porneste(LIC3, 10))
  const c807 = await cerereVie(db, 807)
  r = await srv(db, RPC.rezerva(c807.cerere, c807.token, K(18), 0.02, 'arbitraj'))
  ok(r.ok && r.v.ok === true, 'responsabilul LIC3 a aprobat plafonul: rezervarea trece')
  await db.exec(`UPDATE public.ofertare_licitatii SET responsabil_id = NULL WHERE id = ${LIC3}`)
  r = await srv(db, RPC.rezerva(c807.cerere, c807.token, K(19), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'poarta', `responsabilitatea retrasa = refuz (poarta): ${JSON.stringify(r.v)}`)
  r = await srv(db, RPC.rezerva(c807.cerere, c807.token, K(18), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'poarta' && r.v.existenta === true, `(r1 P1) aceeasi cheie deschisa, responsabilitatea retrasa: refuz: ${JSON.stringify(r.v)}`)
  r = await srv(db, RPC.rezerva(c807.cerere, K(5), K(18), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'token' && r.v.existenta === true, `(r1 P1) aceeasi cheie deschisa, alt token: refuz: ${JSON.stringify(r.v)}`)
  // --- textul (L03: tokenul propriu + documentul inca cel cererii)
  const bad = [['fara marcaj de pagina', 'text fara marcaj', 'ocr-local-lighton-mineru'], ['producator invalid', TEXT_OK, 'laborator'],
    ['producator cu majuscule', TEXT_OK, 'ocr-local-LightOn'], ['producator in afara gramaticii', TEXT_OK, 'ocr-local-lighton-mineru-claude-x'],
    ['sufixe in alta ordine', TEXT_OK, 'ocr-local-lighton-mineru-transcriere-claude']]
  for (const [n, t, p] of bad) {
    r = await srv(db, RPC.text(c1b, k1, t, [], p, null))
    ok(!r.ok && r.code === '22023', `text_scrie: ${n} refuzat`)
  }
  r = await srv(db, RPC.text(c1b, k1, TEXT_OK, [9], 'ocr-local-lighton-mineru', null))
  ok(!r.ok && r.code === '22023', 'pagini necitite in afara documentului refuzate')
  r = await srv(db, RPC.text(c1b, K(5), TEXT_OK, [], 'ocr-local-lighton-mineru', null))
  ok(!r.ok && r.code === '42501', 'text_scrie cu token strain refuzat')
  ok((await val(db, `SELECT text_extras IS NULL FROM public.ofertare_documente_atribuire WHERE id = 801`)) === true, 'refuzurile nu ating documentul')
  r = await srv(db, RPC.text(c1b, k1, TEXT_OK, [], 'ocr-local-lighton-mineru-claude', { pagini: 3, dezacorduri: 10, arbitrate: 8 }))
  ok(r.ok && r.v.ok === true && r.v.status === 'procesat' && r.v.text_sha256 === sha256(TEXT_OK), `textul scris: ${JSON.stringify(r.v ?? r.msg)}`)
  doc = (await db.query(`SELECT status_procesare, text_extras, ocr, eroare, pagini_procesate, pagini_necitite, procesat_de FROM public.ofertare_documente_atribuire WHERE id = 801`)).rows[0]
  ok(doc.status_procesare === 'procesat' && doc.text_extras === TEXT_OK && doc.ocr === true && doc.pagini_procesate === 3 && doc.procesat_de === U.OWNER,
    `documentul: text, procesat, procesat_de = cine a pornit: ${JSON.stringify({ ...doc, text_extras: undefined })}`)
  ok(/doi cititori/.test(doc.eroare) && /diferentele verificate automat/.test(doc.eroare) && /NEVERIFICAT de om/.test(doc.eroare) && !/Claude|LightOn|MinerU/.test(doc.eroare),
    `nota documentului (fara nume de AI): ${doc.eroare}`)
  const prov = (await db.query(`SELECT origine, producator, completitudine, sha256 FROM public.ofertare_doc_texte_prov WHERE document_id = 801`)).rows
  ok(prov.length === 1 && prov[0].origine === 'ocr_local_neverificat' && prov[0].producator === 'ocr-local-lighton-mineru-claude' && prov[0].completitudine === 'integral'
    && prov[0].sha256 === sha256(TEXT_OK), `proveniența: ${JSON.stringify(prov)}`)
  ok(await val(db, `SELECT incercare_token IS NULL AND ingerat_hash = $1 FROM public.ofertare_ingest_garda WHERE doc_id = 801`, [SHA_B]), 'garda: incercarea inchisa „succes” cu amprenta PDF-ului')
  cer = (await db.query(`SELECT stare, token, text_sha256, rezumat FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c1b])).rows[0]
  ok(cer.stare === 'scrisa' && cer.token === null && cer.text_sha256 === sha256(TEXT_OK) && cer.rezumat?.arbitrate === 8, 'cererea „scrisa”, tokenul sters')
  r = await srv(db, RPC.text(c1b, k1, TEXT_OK, [], 'ocr-local-lighton-mineru', null))
  ok(!r.ok && r.code === '42501', 'a doua scriere pe cererea inchisa refuzata')
  r = await srv(db, RPC.rezerva(c1b, k1, K(20), 0.02, 'arbitraj'))
  ok(r.ok && r.v.refuz === 'token', 'dupa scriere nu se mai rezerva nimic pe cerere')
  // partial
  const c802 = await cerereVie(db, 802, SHA_A, 5)
  r = await srv(db, RPC.text(c802.cerere, c802.token, TEXT_OK, [5, 2, 2], 'ocr-local-fara-benzi-claude-partial-transcriere', null))
  doc = (await db.query(`SELECT status_procesare, pagini_necitite, eroare FROM public.ofertare_documente_atribuire WHERE id = 802`)).rows[0]
  ok(r.ok && r.v.status === 'partial' && JSON.stringify(doc.pagini_necitite) === '[2,5]' && /2 pagini necitite/.test(doc.eroare)
    && /^Fara citire locala pe benzi/.test(doc.eroare) && /doar o parte din diferente verificate automat/.test(doc.eroare) && /transcrise automat \(un singur cititor\)/.test(doc.eroare)
    && !/doi cititori|Claude/.test(doc.eroare), `partial, fara benzi, verificare partiala, transcriere: ${JSON.stringify(doc)}`)
  ok((await val(db, `SELECT completitudine FROM public.ofertare_doc_texte_prov WHERE document_id = 802`)) === 'partial', 'proveniența partiala')
  // depasit: documentul s-a schimbat intre cerere si rezultat
  const c804 = await cerereVie(db, 804)
  await db.exec(`UPDATE public.ofertare_documente_atribuire SET fisier_path = '${LIC1}/atribuire/mutat_v2.pdf' WHERE id = 804`)
  r = await srv(db, RPC.text(c804.cerere, c804.token, TEXT_OK, [], 'ocr-local-lighton-mineru', null))
  ok(r.ok && r.v.refuz === 'depasit', 'documentul schimbat = refuz „depasit”')
  ok((await val(db, `SELECT text_extras IS NULL FROM public.ofertare_documente_atribuire WHERE id = 804`)) === true
    && (await val(db, `SELECT stare FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c804.cerere])) === 'depasita', 'documentul neatins, cererea „depasita”')
  // (r2 P1) offsetul documentului schimbat dupa cerere (alta impartire in bucati) = „depasit”, nimic scris
  const c804b = await (async () => { await db.exec(`UPDATE public.ofertare_documente_atribuire SET status_procesare = 'neprocesat', fisier_path = '${LIC1}/atribuire/mutat_v3.pdf' WHERE id = 804`); return cerereVie(db, 804) })()
  await db.exec(`UPDATE public.ofertare_documente_atribuire SET pagina_offset = 20 WHERE id = 804`)
  r = await srv(db, RPC.text(c804b.cerere, c804b.token, TEXT_OK, [], 'ocr-local-lighton-mineru', null))
  ok(r.ok && r.v.refuz === 'depasit' && (await val(db, `SELECT text_extras IS NULL FROM public.ofertare_documente_atribuire WHERE id = 804`)) === true,
    `offset schimbat dupa cerere = „depasit”, documentul neatins: ${JSON.stringify(r.v ?? r.msg)}`)
  // esecul
  const c805 = await cerereVie(db, 805)
  r = await srv(db, RPC.esec(c805.cerere, K(5), 'plan imposibil'))
  ok(!r.ok && r.code === '42501', 'esec cu token strain refuzat')
  r = await srv(db, RPC.esec(c805.cerere, c805.token, '   '))
  ok(!r.ok && r.code === '22023', 'motiv gol refuzat')
  r = await srv(db, RPC.esec(c805.cerere, c805.token, 'PDF ilizibil'))
  doc = (await db.query(`SELECT status_procesare, eroare FROM public.ofertare_documente_atribuire WHERE id = 805`)).rows[0]
  ok(r.ok && doc.status_procesare === 'eroare' && /PDF ilizibil/.test(doc.eroare), `esec: documentul 'eroare': ${doc.eroare}`)
  ok((await val(db, `SELECT incercari_esuate FROM public.ofertare_ingest_garda WHERE doc_id = 805`)) === 1, 'esec: contorul garzii creste')
  ok((await val(db, `SELECT stare FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c805.cerere])) === 'esuata', 'cererea „esuata”')
  // anularea
  const c806 = await cerereVie(db, 806)
  r = await ecran(db, U.EDIT, RPC.anuleaza(c806.cerere))
  ok(!r.ok && r.code === '42501', 'editorul fara drept de cheltuiala nu anuleaza')
  r = await ecran(db, U.RESP, RPC.anuleaza(c806.cerere))
  ok(r.ok, 'responsabilul anuleaza cererea vie')
  doc = (await db.query(`SELECT status_procesare FROM public.ofertare_documente_atribuire WHERE id = 806`)).rows[0]
  ok(doc.status_procesare === 'neprocesat' && (await val(db, `SELECT stare FROM public.ofertare_ocrl_cereri WHERE id = $1`, [c806.cerere])) === 'anulata', 'anulata: documentul inapoi la „neprocesat”')
  r = await srv(db, RPC.text(c806.cerere, c806.token, TEXT_OK, [], 'ocr-local-lighton-mineru', null))
  ok(!r.ok && r.code === '42501', 'dupa anulare, rezultatul lucratorului e refuzat')
  r = await ecran(db, U.RESP, RPC.anuleaza(c806.cerere))
  ok(!r.ok && r.code === '55000', 'a doua anulare refuzata (cererea inchisa)')
  // termenul expirat: alta preluare, tokenul vechi pierde; dupa 5 preluari cererea nu se mai ia
  const g808 = (await srv(db, RPC.garda(808))).v
  const c808 = (await srv(db, RPC.cere(808, g808.token, SHA_A, 10, 1))).v.cerere_id
  let tok = null
  for (let i = 1; i <= 5; i++) {
    const p = (await srv(db, RPC.preia('srv-ai'))).v
    ok(p.cerere?.id === c808 && p.cerere.preluari === i && p.cerere.token !== tok, `preluarea ${i} (termen expirat) = token nou`)
    tok = p.cerere?.token
    await db.exec(`UPDATE public.ofertare_ocrl_cereri SET lease_pana = now() - interval '1 minute' WHERE id = ${c808}`)
  }
  r = await srv(db, RPC.preia('srv-ai'))
  ok(r.ok && r.v.cerere === null, 'dupa 5 preluari cererea nu se mai ia (ramane pentru om)')
  // bucata unui PDF spart (pagina_offset 10, 3 pagini): numerotarea originalului 11..13, ca pe drumul NAS
  const c809 = await cerereVie(db, 809, SHA_A, 3)
  ok(c809.preia.cerere.pagina_offset === 10, `preluarea intoarce pagina_offset: ${c809.preia.cerere.pagina_offset}`)
  r = await srv(db, RPC.text(c809.cerere, c809.token, '⟦PAGINA 11⟧\na\n\n⟦PAGINA 12⟧\n\n⟦PAGINA 13⟧\nc', [2], 'ocr-local-lighton-mineru', null))
  ok(!r.ok && r.code === '22023', 'bucata: pagina necitita 2 (numerotarea bucatii) refuzata')
  r = await srv(db, RPC.text(c809.cerere, c809.token, '⟦PAGINA 11⟧\na\n\n⟦PAGINA 12⟧\n\n⟦PAGINA 13⟧\nc', [12], 'ocr-local-lighton-mineru', null))
  ok(r.ok && r.v.status === 'partial' && JSON.stringify((await db.query(`SELECT pagini_necitite FROM public.ofertare_documente_atribuire WHERE id = 809`)).rows[0].pagini_necitite) === '[12]',
    'bucata: pagina necitita 12 (numerotarea originalului) acceptata')
  // drepturile finale: anon nu are nimic, authenticated doar cele 3 ale ecranului
  const anonExec = await val(db, `SELECT count(*)::int FROM pg_proc p WHERE p.proname LIKE 'fn\\_ofertare\\_ocrl\\_%' AND has_function_privilege('anon', p.oid, 'EXECUTE')`)
  const authExec = await val(db, `SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn\\_ofertare\\_ocrl\\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')`)
  ok(anonExec === 0 && authExec === 'fn_ofertare_ocrl_anuleaza,fn_ofertare_ocrl_plafon_opreste,fn_ofertare_ocrl_porneste', `EXECUTE: anon 0, authenticated = ${authExec}`)
  await db.close()
}

// ================================================================================================================================================
if (ruleaza('t2')) {
  console.log('t2. revenirea')
  const db = await bazaNoua()
  const inainte = await val(db, INSTANTANEU)
  let r = await revino(db)
  ok(!r.ok && /nu e aplicata/.test(r.eroare), `revenirea fara migrare refuzata: ${r.eroare}`)
  await aplica(db)
  r = await revino(db, REV, { marcaj: false })
  ok(!r.ok && /garda start invalida/.test(r.eroare), 'revenirea fara marcaj refuzata')
  // deriva: o functie schimbata / un drept in plus
  for (const [n, sql, re] of [
    ['configuratie schimbata', `ALTER FUNCTION public.fn_ofertare_ocrl_preia(text) SET work_mem = '4MB'`, /fn_ofertare_ocrl_preia.*nu e cea livrata/],
    ['drept in plus', `GRANT EXECUTE ON FUNCTION public.fn_ofertare_ocrl_preia(text) TO authenticated`, /drepturile functiilor/],
    ['drept pe tabel in plus', `GRANT INSERT ON public.ofertare_ocrl_plafon TO authenticated`, /drepturile \/ politicile tabelelor/],
    ['drept pe secventa', `GRANT USAGE ON SEQUENCE public.ofertare_ocrl_cereri_id_seq TO authenticated`, /secventei ofertare_ocrl_cereri_id_seq/],
  ]) {
    await db.exec('BEGIN'); await db.exec(sql)
    const x = await (async () => { try { await db.exec(`SELECT set_config('gazpet.livrare_migrare', '${NUME_REV}:' || txid_current(), true)`); await db.exec(REV); return { ok: true } } catch (e) { return { ok: false, eroare: e.message } } })()
    try { await db.exec('ROLLBACK') } catch { /* anulata */ }
    ok(!x.ok && re.test(x.eroare), `revenirea refuza deriva (${n}): ${x.eroare}`)
  }
  // date: o cerere / un plafon = refuz
  await ecran(db, U.OWNER, RPC.porneste(LIC1, 5))
  r = await revino(db)
  ok(!r.ok && /nu sterge date/.test(r.eroare) && (await tabeleNoi(db)) === 3, `cu plafon pe licitatie: refuz, nimic schimbat: ${r.eroare}`)
  await db.close()
  // ciclul: aplicare -> revenire = catalogul exact de dinainte -> reaplicare
  const d2 = await bazaNoua()
  const i2 = await val(d2, INSTANTANEU)
  ok(i2 === inainte, 'baza de proba determinista')
  ok((await aplica(d2)).ok, 'aplicare')
  r = await revino(d2)
  ok(r.ok, `revenirea pe baza fara date: ${r.eroare ?? 'ok'}`)
  ok((await val(d2, INSTANTANEU)) === inainte, 'dupa revenire: catalogul EXACT de dinainte (functii, drepturi, tabele, politici, constrangeri)')
  ok((await aplica(d2)).ok && (await tabeleNoi(d2)) === 3, 'reaplicarea dupa revenire')
  const o0e = await d2.query(C0E)
  ok(o0e.rows.length === 0, 'poarta 0e dupa reaplicare: 0 randuri')
  await d2.close()
}

// ================================================================================================================================================
if (ruleaza('t3')) {
  console.log('t3. mutanti (fiecare trebuie prins)')
  const mutant = (vechi, nou) => {
    const n = MIG.split(vechi).length - 1
    if (n !== 1) throw new Error(`mutant: textul apare de ${n} ori: ${vechi.slice(0, 80)}`)
    return MIG.replace(vechi, nou)
  }
  // fiecare: [nume, migrarea mutanta, proba care intoarce true daca mutantul e PRINS]
  const MUT = [
    ['text_scrie fara verificarea tokenului', mutant(`  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  IF c.stare <> 'preluata' OR c.token IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION 'Cererea nu mai e a acestui lucrator' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg`, `  SELECT * INTO c FROM public.ofertare_ocrl_cereri WHERE id = p_cerere_id FOR UPDATE;
  SELECT array_agg`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const c = await cerereVie(db, 802)
      const r = await srv(db, RPC.text(c.cerere, K(5), TEXT_OK, [], 'ocr-local-lighton-mineru', null)); return !r.ok }],
    ['rezerva fara plafonul licitatiei', mutant(`  IF p.rezervat_usd + p.consumat_usd + p_suma > p.plafon_usd THEN`, `  IF false THEN`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 0.03)); const c = await cerereVie(db, 802)
      await srv(db, RPC.rezerva(c.cerere, c.token, K(1), 0.02, 'arbitraj')); const r = await srv(db, RPC.rezerva(c.cerere, c.token, K(2), 0.02, 'arbitraj'))
      // oprire CURATA la plafon (Q1): refuzul ca valoare, nu eroarea CHECK-ului tabelului
      return r.ok && r.v.refuz === 'plafon' }],
    ['rezerva fara reverificarea portii', mutant(`  IF NOT coalesce(public.fn_ofertare_poate_cheltui(v_lic, p.aprobat_de), false) THEN
    RETURN`, `  IF false THEN
    RETURN`), async db => {
      await ecran(db, U.RESPX, RPC.porneste(LIC3, 5)); const c = await cerereVie(db, 807)
      await db.exec(`UPDATE public.ofertare_licitatii SET responsabil_id = NULL WHERE id = ${LIC3}`)
      const r = await srv(db, RPC.rezerva(c.cerere, c.token, K(3), 0.02, 'arbitraj')); return r.ok && r.v.refuz === 'poarta' }],
    ['rezerva: cheia existenta fara reverificare (forma r0)', mutant(`  v_ex := FOUND;
  IF v_ex AND NOT`, `  v_ex := FOUND;
  IF v_ex AND x.cerere_id = p_cerere_id AND x.suma = p_suma AND x.scop = p_scop THEN
    RETURN jsonb_build_object('ok', true, 'cheie', x.cheie, 'existenta', true, 'stare', x.stare);
  END IF;
  IF v_ex AND NOT`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const c = await cerereVie(db, 802)
      await srv(db, RPC.rezerva(c.cerere, c.token, K(7), 0.02, 'arbitraj')); await ecran(db, U.EDIT, RPC.opreste(LIC1))
      const r = await srv(db, RPC.rezerva(c.cerere, c.token, K(7), 0.02, 'arbitraj')); return r.ok && r.v.refuz === 'plafon_oprit' }],
    ['rezerva fara plafonul oprit',mutant(`  IF p.licitatie_id IS NULL OR NOT p.activ THEN`, `  IF p.licitatie_id IS NULL THEN`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 0)); const c = await cerereVie(db, 802)
      const r = await srv(db, RPC.rezerva(c.cerere, c.token, K(4), 0.02, 'arbitraj')); return r.ok && r.v.refuz === 'plafon_oprit' }],
    ['cere fara verificarea tokenului garzii', mutant(`  IF NOT FOUND OR g.incercare_token IS DISTINCT FROM p_garda_token THEN`, `  IF NOT FOUND THEN`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); await srv(db, RPC.garda(802))
      // refuzul cert, INAINTEA oricarei scrieri (42501 din garda proprie, nu refuzul tarziu al garda_rezultat)
      const r = await srv(db, RPC.cere(802, K(9), SHA_A, 10, 1)); return !r.ok && r.code === '42501' }],
    ['porneste fara poarta pe cheltuiala', mutant(`  IF v_uid IS NULL OR p_licitatie_id IS NULL OR NOT coalesce(public.fn_ofertare_poate_cheltui(p_licitatie_id, v_uid), false) THEN`,
      `  IF v_uid IS NULL OR p_licitatie_id IS NULL THEN`), async db => {
      // poarta pe cheltuiala verificata de functia insasi, inaintea scrierii plafonului (nu doar de ofertare_coada_porneste, dupa)
      const r = await ecran(db, U.EDIT, RPC.porneste(LIC1, 25)); return !r.ok && /Citirea costa/.test(r.msg) }],
    ['text_scrie fara CAS pe document', mutant(`  IF d.fisier_path IS DISTINCT FROM c.fisier_path OR d.status_procesare IS DISTINCT FROM 'in_lucru' OR d.pagina_offset IS DISTINCT FROM c.pagina_offset
     OR (CASE`, `  IF false
     AND (CASE`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const c = await cerereVie(db, 804)
      await db.exec(`UPDATE public.ofertare_documente_atribuire SET fisier_path = 'alt.pdf' WHERE id = 804`)
      await srv(db, RPC.text(c.cerere, c.token, TEXT_OK, [], 'ocr-local-lighton-mineru', null))
      return (await val(db, `SELECT text_extras IS NULL FROM public.ofertare_documente_atribuire WHERE id = 804`)) === true }],
    ['deconteaza fara decontare unica', mutant(`    IF (x.stare = 'decontata' AND x.cost_real = p_cost) OR (x.stare = 'pastrata' AND p_cost IS NULL) THEN
      RETURN jsonb_build_object('ok', true, 'deja', true);
    END IF;
    RAISE EXCEPTION`, `    IF true THEN
      RETURN jsonb_build_object('ok', true, 'deja', true);
    END IF;
    RAISE EXCEPTION`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const c = await cerereVie(db, 802)
      await srv(db, RPC.rezerva(c.cerere, c.token, K(6), 0.02, 'arbitraj')); await srv(db, RPC.deconteaza(K(6), 0.01))
      const r = await srv(db, RPC.deconteaza(K(6), 0.015)); return !r.ok }],
    ['preia fara plafonul de preluari', mutant(`   WHERE (stare = 'ceruta' OR (stare = 'preluata' AND lease_pana < now())) AND preluari < 5`,
      `   WHERE (stare = 'ceruta' OR (stare = 'preluata' AND lease_pana < now()))`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const g = (await srv(db, RPC.garda(808))).v; const c = (await srv(db, RPC.cere(808, g.token, SHA_A, 10, 1))).v.cerere_id
      for (let i = 0; i < 5; i++) { await srv(db, RPC.preia('srv-ai')); await db.exec(`UPDATE public.ofertare_ocrl_cereri SET lease_pana = now() - interval '1 minute' WHERE id = ${c}`) }
      // dupa 5 preluari: nimic de preluat, FARA eroare (o eroare aici ar bloca toata coada)
      const r = await srv(db, RPC.preia('srv-ai')); return r.ok && r.v.cerere === null }],
    ['drept EXECUTE in plus pentru anon', mutant(`  public.fn_ofertare_ocrl_anuleaza(bigint) TO authenticated;`, `  public.fn_ofertare_ocrl_anuleaza(bigint) TO authenticated, anon;`), null],
    ['secventa cererilor cu drepturile implicite', mutant(`REVOKE ALL ON SEQUENCE public.ofertare_ocrl_cereri_id_seq FROM PUBLIC, anon, authenticated, service_role;`, ``), null],
    ['politica de citire deschisa',mutant(`CREATE POLICY ofertare_ocrl_plafon_select ON public.ofertare_ocrl_plafon FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));`,
      `CREATE POLICY ofertare_ocrl_plafon_select ON public.ofertare_ocrl_plafon FOR SELECT TO authenticated USING (true);`), async db => {
      await ecran(db, U.OWNER, RPC.porneste(LIC1, 5)); const r = await ecran(db, U.NOMOD, [`SELECT count(*)::int FROM public.ofertare_ocrl_plafon`, []]); return r.v === 0 }],
  ]
  // proba(db) = true cand comportamentul e CEL CORECT. Control: pe migrarea reala proba trebuie sa dea true; mutantul e prins cand pe el da false.
  // Mutantii de drepturi (proba null) trebuie prinsi de postconditiile migrarii (aplicarea refuzata).
  for (const [nume, text, proba] of MUT) {
    let control = true
    if (proba) { const d0 = await bazaNoua(); await aplica(d0); control = await proba(d0); await d0.close() }
    const db = await bazaNoua()
    const r = await aplica(db, text)
    let prins
    if (!r.ok) prins = proba === null
    else prins = proba ? !(await proba(db)) : false
    ok(control && prins, `mutant prins: ${nume}${control ? '' : ' (CONTROLUL pe migrarea reala a picat)'}${r.ok ? '' : ' (postconditii: ' + r.eroare.slice(0, 90) + ')'}`)
    await db.close()
  }
}

console.log(`\n${esec ? 'ESEC' : 'GATA'}: ${nrOk} verificari OK, ${esec} esuate`)
process.exit(esec ? 1 : 0)
