// Proba LOCALĂ a migrării 20270212a (CTC: încărcarea autorizațiilor firmelor NDT direct din CTC) pe PGlite — NU atinge nicio bază reală.
// Baza: schemele false supabase/tests/20261222b_ctc_autorizatii_schelet.sql + 20270111a_ctc_autorizatii_ndt_schelet.sql +
//   20270212a_ctc_ndt_incarcare_schelet.sql (ofertare_parteneri aliniat la dumpul clonei 176, storage.objects), apoi migrările REALE
//   20260924, 20261222b (baseline L15 v1 calculat aici) și 20270111a (prin pașii reali ai runnerului) + fn_ctc_drept VERBATIM din 20270122a.
//   Migrarea 20270212a rulează ca runnerul: plafonul 5000 (sesiune) + marcajele prologului + PAȘII REALI L15 v2 + garda finală reală.
// 0. Validatorul runnerului: migrarea cu 5000, revenirea cu 2000.
// 1. Amprentele scrise în migrare / revenire = calculate (dependențele: fn_ctc_drept, garda de cale 20270111a; constrângerile deparsate).
// 2. Comportamentul, ca rolul authenticated cu JWT-ul fiecărui cont (valorile așteptate scrise de mână, L25): dreptul (owner / ctc admin /
//    ctc.* editor da; viewer / Ofertare fără CTC / alt modul / fără JWT / anon = 42501 pe TOATE RPC-urile); firma nouă (CUI, dubluri,
//    idempotență); încărcarea nouă și înlocuirea fișierului (rezervare → obiect în stocare → finalizare; categoria forțată; fișier lipsă /
//    diferit; conflict de versiune; document mutat; firmă ștearsă; altă categorie / alt cont); corectarea (CAS, idempotență, valorile vechi);
//    detaliile (fără cale / observații); jurnalul (necitibil direct); Ofertarea vede documentele ca pe ale ei; nimic nu se șterge.
// 2b. Tabelul COMUN de cazuri (date + CUI) prin funcțiile din BD ȘI prin codul real al ecranului (src/ctc/ctcNdtIncarcareUtil.js), L19.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv; GLOBAL greșit / manifest
//    incomplet = refuzul runnerului; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; apply → revenire → re-apply.
// 5. MUTANȚI: comportamentali (postcondițiile scoase), structurali (postcondițiile îi prind), pe gărzile de stare și pe revenire.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): PGLITE_DIR=<node_modules/@electric-sql/pglite> node scripts/pglite/test_ctc_ndt_incarcare_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15; --arata afișează constrângerile deparsate ale jurnalului)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID as uuid4 } from 'node:crypto'
// (ecran r2) cheile intențiilor = UUID v7 (momentul creării în primii 48 de biți; BD acceptă o cheie NOUĂ doar 10 minute); `decalajMs` mută momentul
const cheie7 = (decalajMs = 0) => {
  const b = randomBytes(16); let t = Date.now() + decalajMs
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256) }
  b[6] = 0x70 | (b[6] & 0x0f); b[8] = 0x80 | (b[8] & 0x3f)
  const h = b.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const randomUUID = () => cheie7()
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// PGlite: PGLITE_DIR, altfel .tmp/pglite din worktree (ignorat de git), altfel pachetul instalat
const DIR_PGLITE = process.env.PGLITE_DIR || (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite') : null)
const { PGlite } = await import(DIR_PGLITE ? pathToFileURL(join(DIR_PGLITE, 'dist', 'index.js')).href : '@electric-sql/pglite')
const TMP = mkdtempSync(join(tmpdir(), 'ndtinc_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270212a_ctc_ndt_incarcare', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const MIG = citeste(F_MIG), REV = existsSync(join(ROOT, F_REV)) ? citeste(F_REV) : '', DRY = existsSync(join(ROOT, F_DRY)) ? citeste(F_DRY) : ''
const N11 = '20270111a_ctc_autorizatii_ndt', M11 = citeste(`supabase/migrations/${N11}.sql`)
const M0924 = citeste('supabase/migrations/20260924_ofertare_parteneri_documente.sql')
const M22B = citeste('supabase/migrations/20261222b_ctc_autorizatii_citire.sql')
const M122A = citeste('supabase/migrations/20270122a_ctc_carte_schelet.sql')
const SCRIPT22B = citeste('scripts/ctc_autorizatii_amprente.sql')
const SCHELETE = ['supabase/tests/20261222b_ctc_autorizatii_schelet.sql', `supabase/tests/${N11}_schelet.sql`, `supabase/tests/${NUME}_schelet.sql`].map(citeste)
const TABEL = JSON.parse(citeste(`supabase/tests/${NUME}_cazuri.json`))
const decodeaza = s => (typeof s !== 'string' ? s
  : Object.entries(TABEL._marcaje).reduce((t, [k, cod]) => t.split(k).join(String.fromCharCode(cod)), s).replace(/\{N(\d+)\}/g, (_, n) => 'N'.repeat(Number(n)))
    .replace(/\{U(\d+)\}/g, (_, n) => String.fromCodePoint(0x1d400).repeat(Number(n))))   // {U<n>} = n caractere din afara BMP (U+1D400)
const decodeazaObiect = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decodeaza(v)])) : o)
const CAZURI_DATE = TABEL.date.map(c => ({ ...c, date: decodeazaObiect(c.date), rezultat: decodeazaObiect(c.rezultat) }))
const CAZURI_CUI = TABEL.cui.map(c => ({ ...c, cui: decodeaza(c.cui) }))
const ECRAN = await import(pathToFileURL(join(ROOT, 'src/ctc/ctcNdtIncarcareUtil.js')).href)

// fn_ctc_drept VERBATIM din 20270122a (CREATE + REVOKE + GRANT), ca amprenta pinuită să fie a textului livrat
const DREPT_SQL = (() => {
  const a = M122A.indexOf('CREATE FUNCTION public.fn_ctc_drept(p_scriere boolean)')
  const fin = 'GRANT EXECUTE ON FUNCTION public.fn_ctc_drept(boolean) TO authenticated;'
  const b = M122A.indexOf(fin, a) + fin.length
  if (a < 0 || b < a) throw new Error('nu găsesc fn_ctc_drept în 20270122a')
  return M122A.slice(a, b)
})()

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }
const corp = (text, fn) => { const i = text.indexOf(`CREATE FUNCTION public.${fn}(`); if (i < 0) throw new Error('nu găsesc ' + fn); const a = text.indexOf('AS $f$', i) + 6; return text.slice(a, text.indexOf('$f$;', a)) }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const BL_A = '  SELECT v.eticheta, v.amprenta FROM (VALUES\n', BL_B = '\n  ) v(eticheta, amprenta)'
const PH22B = (() => { const i0 = M22B.indexOf('-- >>> BASELINE 20261222b'), i = M22B.indexOf(BL_A, i0) + BL_A.length; return M22B.slice(i, M22B.indexOf(BL_B, i)) })()
const sectiune = t => { const i = t.indexOf('WITH RECURSIVE'); return t.slice(i, t.indexOf('ORDER BY c.eticheta COLLATE "C";', i) + 'ORDER BY c.eticheta COLLATE "C"'.length) }
let M22B_B = null
async function livreazaSimplu(db, nume, text, plafon) {
  await db.exec(`SET transaction_timeout = ${plafon}`)
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);
      SELECT set_config('gazpet.plafon_tranzactie', '${plafon}:' || txid_current(), true);\n${text}\nCOMMIT;`)
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } throw e } finally { await db.exec('RESET transaction_timeout') }
}
// Livrarea ca runnerul (tiparul 20270111a): plafonul de sesiune ÎNAINTE de BEGIN, marcajele prologului, pasul „înainte” REAL (aprobat sau
// „-”), opțional pasul „după” (manifest „-” = generatorul de manifest) și instrucțiunea finală.
async function livreaza(db, text, { nume = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: n => note.push(n.message) })
    await db.exec(final, { onNotice: n => note.push(n.message) })
    return { ok: true, note }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })

const U = {
  OWNER: '00000000-0000-0000-0000-0000000000e1', CTC_ADMIN: '00000000-0000-0000-0000-0000000000e2', CTC_ED: '00000000-0000-0000-0000-0000000000e3',
  CTC_VIEW: '00000000-0000-0000-0000-0000000000e4', OF: '00000000-0000-0000-0000-0000000000e5', OF_VIEWCTC: '00000000-0000-0000-0000-0000000000e6',
  CTCX: '00000000-0000-0000-0000-0000000000e7', STRAIN: '00000000-0000-0000-0000-0000000000e8',
}
const NUME_CONT = { OWNER: 'OWNER TEST', CTC_ADMIN: 'CTC ADMIN', CTC_ED: 'CTC EDITOR', CTC_VIEW: 'CTC VIEWER', OF: 'OFERTARE', OF_VIEWCTC: 'OFERTARE SI CTC VIEWER', CTCX: 'CTCX', STRAIN: 'STRAIN' }
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ${Object.entries(U).map(([k, id]) => `('${id}', '${NUME_CONT[k]}', ${k === 'OWNER'})`).join(', ')};
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.CTC_ADMIN}', 'ctc', 'admin'), ('${U.CTC_ED}', 'ctc.carti', 'editor'),
  ('${U.CTC_VIEW}', 'ctc', 'viewer'), ('${U.OF}', 'ofertare', 'admin'), ('${U.OF_VIEWCTC}', 'ofertare', 'admin'), ('${U.OF_VIEWCTC}', 'ctc', 'viewer'),
  ('${U.CTCX}', 'ctcx', 'admin'), ('${U.STRAIN}', 'executie', 'admin');
INSERT INTO public.ofertare_parteneri (id, nume, cui, contact, tip_relatie, observatii) VALUES
  (1, 'NDT CONTROL SRL', 'RO1590082', '0700 111 111', 'furnizor_servicii', 'nota partener'), (2, 'LABORATOR UT SRL', '13068733', NULL, 'subcontractant', NULL);
SELECT setval(pg_get_serial_sequence('public.ofertare_parteneri', 'id'), 100);`
// documentele de pornire, scrise ca Ofertare (cu garda 20270111a activă): un NDT cu fișier, un NDT fără fișier, un ISO
const DOC = `INSERT INTO public.ofertare_parteneri_documente (partener_id, categorie, denumire, numar_document, emitent, data_emitere, data_valabilitate,
    fara_expirare, domeniu, fisier_path, observatii) VALUES
  (1, 'autorizatie_ndt', 'Autorizatie RT interna', 'RT-1', 'ISCIR', DATE '2025-01-10', DATE '2027-06-30', false, 'RT', 'parteneri/1/ndt/1700000000100_rt.pdf', 'nota interna NDT'),
  (1, 'autorizatie_ndt', 'Autorizatie PT', 'PT-2', NULL, NULL, NULL, true, 'PT', NULL, NULL),
  (1, 'iso', 'ISO 9001', 'ISO-3', 'TUV', NULL, DATE '2028-01-01', false, NULL, 'parteneri/1/1700000000104_iso.pdf', 'secret iso')`

async function bazaNoua({ date = true, cu0111a = true, cuDrept = true } = {}) {
  const db = await PGlite.create()
  for (const s of SCHELETE) await db.exec(s)
  await db.exec(`BEGIN;\n${M0924}\nCOMMIT;`)
  if (!M22B_B) {
    await db.exec('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL search_path = public, pg_temp;')
    let rows
    try { rows = (await db.query(sectiune(SCRIPT22B))).rows } finally { await db.exec('ROLLBACK') }
    M22B_B = M22B.split(PH22B).join(rows.map((r, i) => (i === 0 ? '    ' : '  , ') + r.linie_baseline.replace(/^\s*,?\s*/, '')).join('\n'))
  }
  await livreazaSimplu(db, '20261222b_ctc_autorizatii_citire', M22B_B, 2000)
  if (cu0111a) {
    const a = await livreaza(db, M11, { nume: N11 })
    if (!a.ok) throw new Error('20270111a nu se aplică pe bază: ' + a.eroare)
  }
  if (cuDrept) await db.exec(`BEGIN;\n${DREPT_SQL}\nCOMMIT;`)
  if (date) {
    await db.exec(DATE)
    if (cu0111a) await scrieCa(db, 'OF', DOC)
  }
  return db
}

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
async function scrieCa(db, cont, sql) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
  try { await db.exec(sql); await db.exec('COMMIT') } catch (e) { await db.exec('ROLLBACK'); throw e }
}
// edge-ul simulat: obiectul în stocare, scris cu service_role (BYPASSRLS), ca storage.upload(upsert)
async function urcaObiect(db, cale, { marime = 1000, tip = 'application/pdf' } = {}) {
  await db.exec(`BEGIN; SET LOCAL ROLE service_role;`)
  try {
    await db.query(`INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('ofertare', $1, jsonb_build_object('size', $2::bigint, 'mimetype', $3::text))
      ON CONFLICT (bucket_id, name) DO UPDATE SET metadata = EXCLUDED.metadata`, [cale, marime, tip])
    await db.exec('COMMIT')
  } catch (e) { await db.exec('ROLLBACK'); throw e }
}
const SHA = 'a'.repeat(64)
// r3: confirmarea conținutului, ca edge-ul (service_role); întoarce rezultatul / eroarea
const confirma = (db, cheie, sha = SHA) => ca(db, null, `SELECT public.fn_ndt_aut_confirma($1::uuid, $2::text) AS r`, [cheie, sha], { rol: 'service_role' })
const dateBune = (o = {}) => ({ numar_document: 'RT-99/2026', emitent: 'ISCIR', metoda: 'RT', data_emitere: '2026-01-10', data_valabilitate: '2028-01-09', fara_expirare: false, ...o })
const rpcRez = (db, cont, cheie, { pid = null, doc = null, versiune = null, date = null, sha = SHA, marime = 1000 } = {}) =>
  ca(db, cont, `SELECT public.fn_ndt_aut_rezerva($1::uuid, $2::bigint, $3::bigint, $4::text, $5::jsonb, $6::text, $7::bigint) AS r`,
    [cheie, pid, doc, versiune, date === null ? null : JSON.stringify(date), sha, marime])
const rpcFin = (db, cont, cheie) => ca(db, cont, `SELECT public.fn_ndt_aut_finalizeaza($1::uuid) AS r`, [cheie])
const rpcCor = (db, cont, cheie, doc, versiune, date) => ca(db, cont, `SELECT public.fn_ndt_aut_corecteaza($1::uuid, $2::bigint, $3::text, $4::jsonb) AS r`,
  [cheie, doc, versiune, JSON.stringify(date)])
const rpcDet = (db, cont, doc) => ca(db, cont, `SELECT public.fn_ndt_aut_detalii($1::bigint) AS r`, [doc])
const rpcFirma = (db, cont, cheie, nume, cui) => ca(db, cont, `SELECT public.fn_ndt_aut_firma_noua($1::uuid, $2::text, $3::text) AS r`, [cheie, nume, cui])
const rpcInt = (db, cont, cheie) => ca(db, cont, `SELECT public.fn_ndt_aut_intentie($1::uuid) AS r`, [cheie])
const docNr = async (db, nr) => (await db.query(`SELECT * FROM public.ofertare_parteneri_documente WHERE numar_document = $1`, [nr])).rows[0]
const idNr = async (db, nr) => Number((await docNr(db, nr)).id)
const v1 = r => r.rows?.[0]?.r

// starea obiectelor (pentru „nimic schimbat”)
const stare = async db => (await db.query(`SELECT
    to_regclass('public.ndt_aut_jurnal') IS NOT NULL AS jurnal,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE proname LIKE 'fn\\_ndt\\_aut\\_%') AS functii,
    (SELECT count(*)::int FROM public.ofertare_parteneri_documente) AS documente,
    (SELECT count(*)::int FROM public.ofertare_parteneri) AS firme,
    (SELECT md5(string_agg(proname || md5(prosrc) || coalesce(proacl::text, ''), ',' ORDER BY proname)) FROM pg_proc
      WHERE proname IN ('fn_ctc_drept', 'fn_ofertare_doc_cale_garda', 'fn_are_acces_ofertare', 'fn_ctc_autorizatii_ndt', 'fn_ctc_autorizatie_ndt_fisier')) AS dependente`)).rows[0]

if (process.argv.includes('--arata')) {
  const db = await bazaNoua()
  const FARA = MIG.slice(0, MIG.indexOf('DO $post$')) + "DO $post$ BEGIN NULL; END $post$;"
  const a = await livreaza(db, FARA)
  console.log(a.ok ? 'aplicat (fără postcondiții)' : 'EROARE ' + a.eroare)
  for (const r of (await db.query(`SELECT c.conname, c.contype, pg_get_constraintdef(c.oid) AS d FROM pg_constraint c WHERE c.conrelid = 'public.ndt_aut_jurnal'::regclass ORDER BY c.conname`)).rows)
    console.log(`      ('${r.conname}', '${r.contype}', '${r.d.replace(/'/g, "''")}'),`)
  for (const fn of ['fn_ndt_aut_date_valide', 'fn_ndt_aut_cui_valid', 'fn_ndt_aut_versiune', 'fn_ndt_aut_cheie_ms', 'fn_ndt_aut_firma_noua', 'fn_ndt_aut_firme', 'fn_ndt_aut_detalii', 'fn_ndt_aut_corecteaza', 'fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza', 'fn_ndt_aut_abandoneaza', 'fn_ndt_aut_intentie'])
    console.log(fn, (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m, pg_get_function_result(oid) AS r FROM pg_proc WHERE proname = $1`, [fn])).rows[0])
  process.exit(0)
}

// ── comportamentul (secțiunea 2 și mutanții): scenariile pe aceeași bază, în ordine; întoarce abaterile. Valorile așteptate sunt scrise de
//    mână din specificație (L25), nu citite din codul testat. ──
async function verifica(db) {
  const ab = []
  const cod = (r, c, ce) => { if (!r.code) ab.push(`${ce}: a trecut (aștepta ${c})`); else if (r.code !== c) ab.push(`${ce}: ${r.code} ${r.message} (aștepta ${c})`) }
  const fara = (r, ce) => { if (r.code) ab.push(`${ce}: ${r.code} ${r.message}`) }
  const eg = (are, astept, ce) => { if (JSON.stringify(are) !== JSON.stringify(astept)) ab.push(`${ce}: ${JSON.stringify(are)} (aștepta ${JSON.stringify(astept)})`) }
  const idRt = await idNr(db, 'RT-1'), idPt = await idNr(db, 'PT-2'), idIso = await idNr(db, 'ISO-3')
  const versiune = async id => (await db.query(`SELECT public.fn_ndt_aut_versiune($1) AS v`, [id])).rows[0].v
  const nDoc = async () => Number((await db.query(`SELECT count(*) AS n FROM public.ofertare_parteneri_documente`)).rows[0].n)
  const nObj = async () => Number((await db.query(`SELECT count(*) AS n FROM storage.objects`)).rows[0].n)

  // A. dreptul: viewer, Ofertare fără CTC, Ofertare + CTC viewer, alt modul, fără modul, fără JWT, anon = 42501 pe TOATE RPC-urile
  for (const [cont, rol] of [['CTC_VIEW'], ['OF'], ['OF_VIEWCTC'], ['CTCX'], ['STRAIN'], [null], [null, 'anon'], ['CTC_ADMIN', 'anon']]) {
    const et = `A ${cont || 'fără JWT'}${rol ? ' (' + rol + ')' : ''}`
    const o = rol ? { rol } : {}
    const k = randomUUID()
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_firma_noua($1::uuid, 'FIRMA DREPT SRL', '100000')`, [k], o), '42501', et + ' firma_noua')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_detalii($1::bigint)`, [idRt], o), '42501', et + ' detalii')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_corecteaza($1::uuid, $2::bigint, $3::text, $4::jsonb)`, [k, idRt, 'f'.repeat(32), JSON.stringify(dateBune())], o), '42501', et + ' corecteaza')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_rezerva($1::uuid, 1, NULL, NULL, $2::jsonb, $3, 1000)`, [k, JSON.stringify(dateBune()), SHA], o), '42501', et + ' rezerva')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_finalizeaza($1::uuid)`, [k], o), '42501', et + ' finalizeaza')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_intentie($1::uuid)`, [k], o), '42501', et + ' intentie')
    cod(await ca(db, cont, `SELECT * FROM public.fn_ndt_aut_firme()`, [], o), '42501', et + ' firme')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_confirma($1::uuid, $2)`, [k, SHA], o), '42501', et + ' confirma')
    cod(await ca(db, cont, `SELECT public.fn_ndt_aut_abandoneaza($1::uuid)`, [k], o), '42501', et + ' abandoneaza')
  }
  // internele nu se cheamă de clienți
  for (const [fn, arg] of [['fn_ndt_aut_date_valide($1::jsonb)', JSON.stringify(dateBune())], ['fn_ndt_aut_cui_valid($1::text)', '1590082'], ['fn_ndt_aut_versiune($1::bigint)', idRt]])
    for (const cont of ['CTC_ADMIN', 'OWNER']) cod(await ca(db, cont, `SELECT public.${fn}`, [arg]), '42501', `A intern ${fn} ca ${cont}`)
  // scriitorii trec poarta (owner, ctc admin, ctc.* editor)
  for (const cont of ['OWNER', 'CTC_ADMIN', 'CTC_ED']) cod(await ca(db, cont, `SELECT public.fn_ndt_aut_confirma($1::uuid, $2)`, [randomUUID(), SHA]), '42501', `A ${cont}: confirmarea e doar a edge-ului (service_role)`)
  for (const cont of ['OWNER', 'CTC_ADMIN', 'CTC_ED']) { const r = await rpcInt(db, cont, randomUUID()); fara(r, `A ${cont} intentie`); if (!r.code && JSON.stringify(v1(r)) !== JSON.stringify({ stare: 'necunoscuta', expirata: false })) ab.push(`A ${cont}: cheie nouă necunoscută: ${JSON.stringify(v1(r))}`) }
  // nicio scriere / citire directă pe calea Ofertării pentru CTC (politicile neschimbate) și jurnalul închis pentru toți clienții
  const dcit = await ca(db, 'CTC_ADMIN', `SELECT count(*)::int AS n FROM public.ofertare_parteneri_documente`)
  if (dcit.code || dcit.rows[0].n !== 0) ab.push('H CTC citește documentele direct: ' + JSON.stringify(dcit))
  cod(await ca(db, 'CTC_ADMIN', `INSERT INTO public.ofertare_parteneri_documente (partener_id, categorie, denumire) VALUES (1, 'autorizatie_ndt', 'direct')`), '42501', 'H CTC scrie direct un document')
  cod(await ca(db, 'CTC_ADMIN', `INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('ofertare', 'parteneri/1/ndt/direct.pdf', '{}')`), '42501', 'H CTC urcă direct în bucket-ul ofertare')
  for (const cont of ['CTC_ADMIN', 'OF', 'OWNER']) {
    cod(await ca(db, cont, `SELECT count(*) FROM public.ndt_aut_jurnal`), '42501', `H jurnalul citit direct de ${cont}`)
    cod(await ca(db, cont, `INSERT INTO public.ndt_aut_jurnal (cheie, actiune, stare, creat_de, finalizat_la, partener_id, hash, cerere) VALUES (gen_random_uuid(), 'firma_noua', 'aplicat', auth.uid(), now(), 1, md5('x'), '{}')`), '42501', `H jurnalul scris direct de ${cont}`)
  }
  cod(await ca(db, null, `SELECT count(*) FROM public.ndt_aut_jurnal`, [], { rol: 'service_role' }), '42501', 'H jurnalul citit de service_role')

  // B. firma nouă
  const nFirme0 = Number((await db.query(`SELECT count(*) AS n FROM public.ofertare_parteneri`)).rows[0].n)
  const k1 = randomUUID()
  const f1 = await rpcFirma(db, 'CTC_ADMIN', k1, '  NDT NOU SRL ', 'ro 14399840')
  fara(f1, 'B firma nouă')
  const pNou = Number(v1(f1)?.partener_id)
  eg(v1(f1) && { stare: v1(f1).stare, repetat: v1(f1).repetat }, { stare: 'aplicat', repetat: false }, 'B firma nouă: răspunsul')
  const rp = (await db.query(`SELECT nume, cui, tip_relatie, contact, observatii FROM public.ofertare_parteneri WHERE id = $1`, [pNou])).rows[0]
  eg(rp, { nume: 'NDT NOU SRL', cui: 'RO14399840', tip_relatie: 'furnizor_servicii', contact: null, observatii: null }, 'B firma nouă: rândul din ofertare_parteneri')
  const rj = (await db.query(`SELECT actiune, stare, creat_de::text AS c, partener_id::int AS p, document_id, cerere FROM public.ndt_aut_jurnal WHERE cheie = $1`, [k1])).rows[0]
  eg(rj, { actiune: 'firma_noua', stare: 'aplicat', c: U.CTC_ADMIN, p: pNou, document_id: null, cerere: { cui: 'RO14399840', nume: 'NDT NOU SRL' } }, 'B firma nouă: jurnalul')
  const f1b = await rpcFirma(db, 'CTC_ADMIN', k1, '  NDT NOU SRL ', 'ro 14399840')
  eg(v1(f1b) && [Number(v1(f1b).partener_id), v1(f1b).repetat], [pNou, true], 'B reluarea cu aceeași cheie = aceeași firmă')
  cod(await rpcFirma(db, 'CTC_ADMIN', k1, 'ALT NUME SRL', 'ro 14399840'), 'PT409', 'B aceeași cheie, alt nume')
  cod(await rpcFirma(db, 'CTC_ED', k1, '  NDT NOU SRL ', 'ro 14399840'), 'PT409', 'B aceeași cheie, alt cont')
  const dn = await rpcFirma(db, 'CTC_ADMIN', randomUUID(), ' ndt nou srl', '100000')
  cod(dn, 'PT409', 'B nume deja în listă (alt caz / spații)'); if (dn.code === 'PT409' && !dn.message.includes('NDT NOU SRL')) ab.push('B nume dublu: mesajul nu numește firma existentă')
  const dc = await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'ALTA FIRMA SRL', '1590082')
  cod(dc, 'PT409', 'B CUI deja în listă (RO1590082 ↔ 1590082)'); if (dc.code === 'PT409' && !dc.message.includes('NDT CONTROL SRL')) ab.push('B CUI dublu: mesajul nu numește firma existentă')
  cod(await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'ALTA FIRMA SRL', '1590083'), '22023', 'B CUI cu cifra de control greșită')
  cod(await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'ALTA FIRMA SRL', null), '22023', 'B CUI lipsă')
  cod(await rpcFirma(db, 'CTC_ADMIN', randomUUID(), '   ', '100000'), '22023', 'B nume gol')
  cod(await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'A' + String.fromCharCode(10) + 'B', '100000'), '22023', 'B nume cu LF')
  cod(await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'N'.repeat(201), '100000'), '22023', 'B nume de 201 caractere')
  cod(await rpcFirma(db, 'CTC_ADMIN', null, 'FIRMA FARA CHEIE', '100000'), '22023', 'B fără cheie')
  const nFirme1 = Number((await db.query(`SELECT count(*) AS n FROM public.ofertare_parteneri`)).rows[0].n)
  if (nFirme1 !== nFirme0 + 1) ab.push(`B firme: ${nFirme1 - nFirme0} adăugate (aștepta 1)`)
  const ofVede = await ca(db, 'OF', `SELECT nume FROM public.ofertare_parteneri WHERE id = $1`, [pNou])
  if (ofVede.code || ofVede.rows[0]?.nume !== 'NDT NOU SRL') ab.push('B Ofertarea nu vede firma nouă: ' + JSON.stringify(ofVede))

  // B2. (r2) firmele: TOATE (și cele fără NDT), DOAR id / nume / CUI / activ / abandonat; ca editor CTC
  const lf = await ca(db, 'CTC_ED', `SELECT * FROM public.fn_ndt_aut_firme() ORDER BY id`)
  fara(lf, 'B2 firmele')
  if (!lf.code) {
    eg(Object.keys(lf.rows[0] || {}).sort(), ['abandonat', 'activ', 'cui', 'id', 'nume'], 'B2 firmele: câmpurile (fără contact / observații)')
    eg(lf.rows.filter(r => Number(r.id) <= 2).map(r => [Number(r.id), r.nume, r.cui, r.activ, r.abandonat]), [[1, 'NDT CONTROL SRL', 'RO1590082', true, false], [2, 'LABORATOR UT SRL', '13068733', true, false]],
      'B2 firmele: și LABORATOR UT SRL, care nu are nicio autorizație NDT')
    if (!lf.rows.some(r => Number(r.id) === pNou)) ab.push('B2 firmele: lipsește firma nouă')
    if (JSON.stringify(lf.rows).includes('0700 111 111') || JSON.stringify(lf.rows).includes('nota partener')) ab.push('B2 firmele: a ieșit contactul / observația')
  }
  // C0. (r2) calea cererii deja ocupată (obiect existent în stocare / document pe ea) = PT409 la rezervare, obiectul NEATINS, nimic rezervat
  const kOc = randomUUID(), caleOc = `parteneri/1/ndt/${kOc}.pdf`
  await urcaObiect(db, caleOc, { marime: 4242 })
  cod(await rpcRez(db, 'CTC_ADMIN', kOc, { pid: 1, date: dateBune() }), 'PT409', 'C0 obiect deja existent pe calea cererii')
  eg((await db.query(`SELECT metadata FROM storage.objects WHERE name = $1`, [caleOc])).rows[0]?.metadata, { size: 4242, mimetype: 'application/pdf' }, 'C0 obiectul existent neatins')
  eg((await db.query(`SELECT count(*)::int AS n FROM public.ndt_aut_jurnal WHERE cheie = $1`, [kOc])).rows[0].n, 0, 'C0 nimic rezervat')
  const kDoc = randomUUID()
  await scrieCa(db, 'OF', `INSERT INTO public.ofertare_parteneri_documente (partener_id, categorie, denumire, fisier_path) VALUES (1, 'autorizatie_ndt', 'cu cale uuid', 'parteneri/1/ndt/${kDoc}.pdf')`)
  cod(await rpcRez(db, 'CTC_ADMIN', kDoc, { pid: 1, date: dateBune() }), 'PT409', 'C0 document existent pe calea cererii')
  await scrieCa(db, 'OF', `DELETE FROM public.ofertare_parteneri_documente WHERE fisier_path = 'parteneri/1/ndt/${kDoc}.pdf'`)

  // C. încărcare nouă pe firma 1
  const obj0 = await nObj(), doc0 = await nDoc()
  const k3 = randomUUID(), cale3 = `parteneri/1/ndt/${k3}.pdf`
  const r3 = await rpcRez(db, 'CTC_ADMIN', k3, { pid: 1, date: dateBune() })
  fara(r3, 'C rezervare')
  eg(v1(r3), { cale: cale3, motiv: null, stare: 'rezervat', repetat: false, document_id: null }, 'C rezervare: răspunsul')
  cod(await rpcFin(db, 'CTC_ADMIN', k3), 'PT412', 'C finalizare neconfirmată (apelul direct al autorului)')
  cod(await confirma(db, k3, 'b'.repeat(64)), 'PT409', 'C confirmarea cu alt SHA = refuz')
  cod(await confirma(db, randomUUID()), 'PT404', 'C confirmarea unei chei necunoscute')
  eg(v1(await confirma(db, k3)), { stare: 'rezervat', verificat: true }, 'C confirmarea edge-ului (service_role)')
  cod(await rpcFin(db, 'CTC_ADMIN', k3), 'PT412', 'C finalizare confirmată, dar fără fișier în stocare')
  eg((await db.query(`SELECT stare FROM public.ndt_aut_jurnal WHERE cheie = $1`, [k3])).rows[0]?.stare, 'rezervat', 'C după PT412 rezervarea rămâne')
  eg(v1(await rpcRez(db, 'CTC_ADMIN', k3, { pid: 1, date: dateBune() })), { cale: cale3, motiv: null, stare: 'rezervat', repetat: true, document_id: null }, 'C reluarea rezervării')
  cod(await rpcRez(db, 'CTC_ADMIN', k3, { pid: 1, date: dateBune(), sha: 'b'.repeat(64) }), 'PT409', 'C aceeași cheie, alt fișier')
  cod(await rpcRez(db, 'CTC_ADMIN', k3, { pid: 1, date: dateBune({ numar_document: 'ALT' }) }), 'PT409', 'C aceeași cheie, alte date')
  cod(await rpcRez(db, 'CTC_ED', k3, { pid: 1, date: dateBune() }), 'PT409', 'C aceeași cheie, alt cont')
  await urcaObiect(db, cale3, { marime: 1000 })
  cod(await rpcFin(db, 'CTC_ED', k3), 'PT404', 'C finalizarea rezervării altui cont')
  const f3 = await rpcFin(db, 'CTC_ADMIN', k3)
  fara(f3, 'C finalizare')
  const d3 = Number(v1(f3)?.document_id)
  eg(v1(f3) && { stare: v1(f3).stare, repetat: v1(f3).repetat, motiv: v1(f3).motiv }, { stare: 'aplicat', repetat: false, motiv: null }, 'C finalizare: răspunsul')
  const rd3 = (await db.query(`SELECT partener_id::int AS p, categorie, denumire, numar_document, emitent, domeniu, data_emitere::text AS de, data_valabilitate::text AS dv,
      fara_expirare, fisier_path, observatii, creat_de::text AS cd FROM public.ofertare_parteneri_documente WHERE id = $1`, [d3])).rows[0]
  eg(rd3, { p: 1, categorie: 'autorizatie_ndt', denumire: 'Autorizație NDT RT nr. RT-99/2026', numar_document: 'RT-99/2026', emitent: 'ISCIR', domeniu: 'RT',
    de: '2026-01-10', dv: '2028-01-09', fara_expirare: false, fisier_path: cale3, observatii: null, cd: U.CTC_ADMIN }, 'C documentul nou (categoria forțată, calea rezervată, autorul)')
  eg(v1(await rpcFin(db, 'CTC_ADMIN', k3)), { motiv: null, stare: 'aplicat', repetat: true, document_id: d3 }, 'C reluarea finalizării')
  eg(v1(await rpcRez(db, 'CTC_ADMIN', k3, { pid: 1, date: dateBune() })), { cale: cale3, motiv: null, stare: 'aplicat', repetat: true, document_id: d3 }, 'C reluarea rezervării după aplicare')
  if ((await nDoc()) !== doc0 + 1) ab.push('C reluările au mai scris un document')
  eg(v1(await rpcInt(db, 'CTC_ADMIN', k3)), { motiv: null, stare: 'aplicat', actiune: 'incarca_nou', document_id: d3, partener_id: 1 }, 'C starea cheii (autorul)')
  eg(v1(await rpcInt(db, 'CTC_ED', k3)), { stare: 'necunoscuta', expirata: false }, 'C starea cheii altui cont = „necunoscuta” (fără oracol)')
  // (ecran r2) fereastra cheilor NOI: v4 / mai veche de 10 min / din viitor (> 2 min) = 22023, nimic rezervat; 9 min = acceptată
  for (const [et, k] of [['v4', uuid4()], ['veche de 11 min', cheie7(-11 * 60000)], ['din viitor +3 min', cheie7(3 * 60000)]]) {
    cod(await rpcRez(db, 'CTC_ADMIN', k, { pid: 1, date: dateBune() }), '22023', `C cheie nouă ${et}`)
    cod(await rpcCor(db, 'CTC_ADMIN', k, idRt, await versiune(idRt), dateBune()), '22023', `E cheie nouă ${et} (corectura)`)
    cod(await rpcFirma(db, 'CTC_ADMIN', k, 'FIRMA FEREASTRA SRL', '100000'), '22023', `B cheie nouă ${et} (firma)`)
    eg((await db.query(`SELECT count(*)::int AS n FROM public.ndt_aut_jurnal WHERE cheie = $1`, [k])).rows[0].n, 0, `C cheie ${et}: nimic în jurnal`)
  }
  const k9m = cheie7(-9 * 60000)
  fara(await rpcRez(db, 'CTC_ADMIN', k9m, { pid: 1, date: dateBune() }), 'C cheie nouă de 9 min = acceptată')
  // starea unei chei necunoscute: „expirata” DOAR când nu mai poate fi acceptată (veche > 10 min sau altă versiune)
  eg(v1(await rpcInt(db, 'CTC_ADMIN', cheie7(-11 * 60000))), { stare: 'necunoscuta', expirata: true }, 'C cheie necunoscută veche = expirată')
  eg(v1(await rpcInt(db, 'CTC_ADMIN', uuid4())), { stare: 'necunoscuta', expirata: true }, 'C cheie necunoscută v4 = expirată (nu poate fi acceptată)')
  eg(v1(await rpcInt(db, 'CTC_ADMIN', cheie7(-60000))), { stare: 'necunoscuta', expirata: false }, 'C cheie necunoscută proaspătă = neexpirată')
  eg(v1(await rpcInt(db, 'CTC_ADMIN', k9m))?.stare, 'rezervat', 'C cheia de 9 min, rezervată = rezervat')
  eg(v1(await ca(db, 'CTC_ADMIN', `SELECT public.fn_ndt_aut_abandoneaza($1::uuid) AS r`, [k3])), { motiv: null, stare: 'aplicat', repetat: true, document_id: d3 }, 'C abandonul unei încărcări aplicate = nimic schimbat')
  // Ofertarea vede documentul ca pe al ei; CTC (lista + deschiderea din 20270111a) la fel
  const ofd = await ca(db, 'OF', `SELECT categorie, fisier_path FROM public.ofertare_parteneri_documente WHERE id = $1`, [d3])
  eg(ofd.rows?.[0], { categorie: 'autorizatie_ndt', fisier_path: cale3 }, 'C Ofertarea vede documentul încărcat din CTC')
  const lst = await ca(db, 'CTC_VIEW', `SELECT numar_document, metoda, are_fisier, stare FROM public.fn_ctc_autorizatii_ndt() WHERE id = $1`, [d3])
  eg(lst.rows?.[0], { numar_document: 'RT-99/2026', metoda: 'RT', are_fisier: true, stare: 'valabil' }, 'C lista CTC îl arată (și viewer-ului)')
  eg((await ca(db, 'CTC_VIEW', `SELECT public.fn_ctc_autorizatie_ndt_fisier($1) AS c`, [d3])).rows?.[0]?.c, cale3, 'C scanul se deschide din CTC (calea)')
  // fișier diferit (mărime / tip) = abandonat; nimic scris
  for (const [et, o] of [['mărime', { marime: 999 }], ['tip', { marime: 500, tip: 'image/png' }]]) {
    const k = randomUUID()
    fara(await rpcRez(db, 'CTC_ADMIN', k, { pid: 2, date: dateBune(), marime: 500 }), `C fișier diferit (${et}): rezervare`)
    await urcaObiect(db, `parteneri/2/ndt/${k}.pdf`, o)
    await confirma(db, k)
    const n0 = await nDoc()
    eg(v1(await rpcFin(db, 'CTC_ADMIN', k)), { motiv: 'fisier_diferit', stare: 'abandonat', repetat: false, document_id: null }, `C fișier diferit (${et}) = abandonat`)
    eg(v1(await rpcRez(db, 'CTC_ADMIN', k, { pid: 2, date: dateBune(), marime: 500 }))?.stare, 'abandonat', `C fișier diferit (${et}): reluarea vede abandonat`)
    if ((await nDoc()) !== n0) ab.push(`C fișier diferit (${et}) a scris un document`)
  }
  // (r3, Jakarinos r2) alt obiect, ACEEAȘI mărime, apărut pe cale; edge-ul a refuzat (nu confirmă); autorul cheamă direct finalizarea → PT412
  const kJ = randomUUID()
  fara(await rpcRez(db, 'CTC_ADMIN', kJ, { pid: 2, date: dateBune(), marime: 1000 }), 'C r3: rezervare')
  await urcaObiect(db, `parteneri/2/ndt/${kJ}.pdf`, { marime: 1000 })
  const nJ = await nDoc()
  cod(await rpcFin(db, 'CTC_ADMIN', kJ), 'PT412', 'C r3: obiect de aceeași mărime, neconfirmat, finalizare directă ca autor')
  eg((await db.query(`SELECT stare, verificat_la FROM public.ndt_aut_jurnal WHERE cheie = $1`, [kJ])).rows[0], { stare: 'rezervat', verificat_la: null }, 'C r3: rezervarea neatinsă, neconfirmată')
  if ((await nDoc()) !== nJ) ab.push('C r3: finalizarea neconfirmată a legat un document')
  // (ecran r1) renunțarea atomică: altui cont = NULL; autorului = abandonat (renuntat); apoi nici confirmarea + finalizarea nu mai leagă nimic
  eg(v1(await ca(db, 'CTC_ED', `SELECT public.fn_ndt_aut_abandoneaza($1::uuid) AS r`, [kJ])), null, 'C abandonul rezervării altui cont = NULL')
  eg(v1(await ca(db, 'CTC_ADMIN', `SELECT public.fn_ndt_aut_abandoneaza($1::uuid) AS r`, [kJ])), { motiv: 'renuntat', stare: 'abandonat', repetat: false, document_id: null }, 'C abandonul propriei rezervări')
  await confirma(db, kJ)
  eg(v1(await rpcFin(db, 'CTC_ADMIN', kJ)), { motiv: 'renuntat', stare: 'abandonat', repetat: true, document_id: null }, 'C după abandon, finalizarea nu leagă nimic')
  if ((await nDoc()) !== nJ) ab.push('C după abandon s-a legat un document')
  eg(v1(await ca(db, 'CTC_ADMIN', `SELECT public.fn_ndt_aut_abandoneaza($1::uuid) AS r`, [kJ])), { motiv: 'renuntat', stare: 'abandonat', repetat: true, document_id: null }, 'C abandonul reluat = același rezultat')

  // firma ștearsă (de Ofertare) între rezervare și finalizare = abandonat
  await scrieCa(db, 'OF', `INSERT INTO public.ofertare_parteneri (id, nume, cui) VALUES (60, 'FIRMA EFEMERA SRL', '19')`)
  const k6 = randomUUID()
  fara(await rpcRez(db, 'CTC_ADMIN', k6, { pid: 60, date: dateBune() }), 'C firma ștearsă: rezervare')
  await urcaObiect(db, `parteneri/60/ndt/${k6}.pdf`)
  await confirma(db, k6)
  await scrieCa(db, 'OF', `DELETE FROM public.ofertare_parteneri WHERE id = 60`)
  eg(v1(await rpcFin(db, 'CTC_ADMIN', k6)), { motiv: 'firma_stearsa', stare: 'abandonat', repetat: false, document_id: null }, 'C firma ștearsă = abandonat')
  // cereri invalide (nimic rezervat)
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 999, date: dateBune() }), 'PT404', 'C firmă inexistentă')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune({ categorie: 'iso' }) }), '22023', 'C cheie în plus în date (categorie)')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune({ data_emitere: '2029-01-01' }) }), '22023', 'C emiterea după valabilitate')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune({ numar_document: 'RT' + String.fromCharCode(10) + '1' }) }), '22023', 'C număr cu LF')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune({ emitent: 'ISCIR' + String.fromCharCode(133) }) }), '22023', 'C emitent cu control C1 (U+0085)')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune(), marime: 0 }), '22023', 'C mărime 0')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune(), marime: 20971521 }), '22023', 'C peste 20 MiB')
  fara(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune(), marime: 20971520 }), 'C exact 20 MiB')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune(), sha: 'A'.repeat(64) }), '22023', 'C sha cu majuscule')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, doc: idRt, date: dateBune() }), '22023', 'C și firmă și document')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), {}), '22023', 'C nici firmă, nici document')
  cod(await rpcRez(db, 'CTC_ADMIN', randomUUID(), { pid: 1, date: dateBune(), versiune: 'f'.repeat(32) }), '22023', 'C document nou cu versiune')

  // D. fișierul înlocuit pe RT-1 (document scris de Ofertare)
  const det = await rpcDet(db, 'CTC_ED', idRt)
  fara(det, 'D detalii')
  const dv = v1(det) || {}
  eg(Object.keys(dv).sort(), ['are_fisier', 'creat_de', 'creat_la', 'cui', 'data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'firma', 'id', 'jurnal',
    'jurnal_total', 'metoda', 'modificat_la', 'numar_document', 'partener_id', 'versiune'], 'D detalii: câmpurile (fără cale, observații, denumire)')
  eg([dv.firma, dv.cui, dv.numar_document, dv.emitent, dv.metoda, dv.data_emitere, dv.data_valabilitate, dv.fara_expirare, dv.are_fisier, dv.creat_de, dv.jurnal],
    ['NDT CONTROL SRL', 'RO1590082', 'RT-1', 'ISCIR', 'RT', '2025-01-10', '2027-06-30', false, true, 'OFERTARE', []], 'D detalii: valorile')
  eg(Number(dv.jurnal_total), 0, 'D detalii: jurnal_total = 0 (niciun rând din CTC încă)')
  if (JSON.stringify(dv).includes('1700000000100_rt.pdf') || JSON.stringify(dv).includes('nota interna')) ab.push('D detalii: a ieșit calea / observația')
  eg(v1(await rpcDet(db, 'CTC_ED', idIso)), null, 'D detalii pe ISO = NULL')
  eg(v1(await rpcDet(db, 'CTC_ED', 999999)), null, 'D detalii pe inexistent = NULL')
  const V1 = dv.versiune
  const k7 = randomUUID(), cale7 = `parteneri/1/ndt/${k7}.pdf`
  eg(v1(await rpcRez(db, 'CTC_ED', k7, { doc: idRt, versiune: V1 })), { cale: cale7, motiv: null, stare: 'rezervat', repetat: false, document_id: idRt }, 'D rezervarea înlocuirii')
  await urcaObiect(db, cale7)
  await confirma(db, k7)
  const inainteRt = await docNr(db, 'RT-1')
  eg(v1(await rpcFin(db, 'CTC_ED', k7)), { motiv: null, stare: 'aplicat', repetat: false, document_id: idRt }, 'D înlocuirea')
  const dupaRt = await docNr(db, 'RT-1')
  eg({ ...dupaRt, updated_at: null }, { ...inainteRt, fisier_path: cale7, updated_at: null }, 'D înlocuirea schimbă DOAR calea fișierului')
  eg((await db.query(`SELECT cale_veche, inainte FROM public.ndt_aut_jurnal WHERE cheie = $1`, [k7])).rows[0],
    { cale_veche: 'parteneri/1/ndt/1700000000100_rt.pdf', inainte: { fisier_path: 'parteneri/1/ndt/1700000000100_rt.pdf' } }, 'D jurnalul păstrează calea veche')
  eg((await db.query(`SELECT count(*)::int AS n FROM storage.objects WHERE name = 'parteneri/1/ndt/1700000000100_rt.pdf'`)).rows[0].n, 1, 'D fișierul vechi NU se șterge')
  if (V1 === await versiune(idRt)) ab.push('D versiunea nu s-a schimbat după înlocuire')
  cod(await rpcRez(db, 'CTC_ED', randomUUID(), { doc: idRt, versiune: V1 }), 'PT409', 'D versiune veche la rezervare')
  // conflict: Ofertarea modifică documentul între rezervare și finalizare
  const k9 = randomUUID()
  fara(await rpcRez(db, 'CTC_ED', k9, { doc: idRt, versiune: await versiune(idRt) }), 'D conflict: rezervare')
  await urcaObiect(db, `parteneri/1/ndt/${k9}.pdf`)
  await confirma(db, k9)
  await scrieCa(db, 'OF', `UPDATE public.ofertare_parteneri_documente SET observatii = 'schimbat de Ofertare' WHERE id = ${idRt}`)
  eg(v1(await rpcFin(db, 'CTC_ED', k9)), { motiv: 'conflict', stare: 'abandonat', repetat: false, document_id: idRt }, 'D conflict = abandonat')
  eg((await docNr(db, 'RT-1')).fisier_path, cale7, 'D conflict: calea neschimbată')
  // documentul mutat de Ofertare în altă categorie între rezervare și finalizare
  const k10 = randomUUID()
  fara(await rpcRez(db, 'CTC_ED', k10, { doc: idPt, versiune: await versiune(idPt) }), 'D document schimbat: rezervare')
  await urcaObiect(db, `parteneri/1/ndt/${k10}.pdf`)
  await confirma(db, k10)
  await scrieCa(db, 'OF', `UPDATE public.ofertare_parteneri_documente SET categorie = 'alta' WHERE id = ${idPt}`)
  eg(v1(await rpcFin(db, 'CTC_ED', k10)), { motiv: 'document_schimbat', stare: 'abandonat', repetat: false, document_id: idPt }, 'D document mutat = abandonat')
  eg((await docNr(db, 'PT-2')).fisier_path, null, 'D document mutat: nimic legat')
  await scrieCa(db, 'OF', `UPDATE public.ofertare_parteneri_documente SET categorie = 'autorizatie_ndt' WHERE id = ${idPt}`)
  cod(await rpcRez(db, 'CTC_ED', randomUUID(), { doc: idIso, versiune: await versiune(idIso) }), 'PT404', 'D înlocuire pe ISO')
  cod(await rpcRez(db, 'CTC_ED', randomUUID(), { doc: 999999, versiune: 'f'.repeat(32) }), 'PT404', 'D înlocuire pe inexistent')
  cod(await rpcRez(db, 'CTC_ED', randomUUID(), { doc: idRt, versiune: await versiune(idRt), date: dateBune() }), '22023', 'D înlocuire cu date')
  cod(await rpcRez(db, 'CTC_ED', randomUUID(), { doc: idRt }), '22023', 'D înlocuire fără versiune')

  // E. corectarea datelor pe documentul încărcat din CTC (d3)
  const V3 = v1(await rpcDet(db, 'CTC_ADMIN', d3))?.versiune
  const k11 = randomUUID()
  const dateNoi = dateBune({ numar_document: 'RT-99/2026-c', emitent: null, metoda: 'RT, UT', data_valabilitate: null, fara_expirare: true })
  const inainte3 = await db.query(`SELECT * FROM public.ofertare_parteneri_documente WHERE id = $1`, [d3]).then(r => r.rows[0])
  eg(v1(await rpcCor(db, 'CTC_ADMIN', k11, d3, V3, dateNoi)), { stare: 'aplicat', repetat: false, document_id: d3 }, 'E corectura')
  const dupa3 = await db.query(`SELECT * FROM public.ofertare_parteneri_documente WHERE id = $1`, [d3]).then(r => r.rows[0])
  eg({ ...dupa3, updated_at: null }, { ...inainte3, numar_document: 'RT-99/2026-c', emitent: null, domeniu: 'RT, UT', data_valabilitate: null, fara_expirare: true, updated_at: null },
    'E corectura schimbă DOAR numărul, emitentul, metoda, datele (nu firma, categoria, denumirea, observațiile, calea, autorul)')
  eg((await db.query(`SELECT inainte FROM public.ndt_aut_jurnal WHERE cheie = $1`, [k11])).rows[0]?.inainte,
    { metoda: 'RT', emitent: 'ISCIR', data_emitere: '2026-01-10', fara_expirare: false, numar_document: 'RT-99/2026', data_valabilitate: '2028-01-09' }, 'E jurnalul păstrează valorile vechi')
  eg(v1(await rpcCor(db, 'CTC_ADMIN', k11, d3, V3, dateNoi)), { stare: 'aplicat', repetat: true, document_id: d3 }, 'E reluarea corecturii (după schimbarea versiunii)')
  cod(await rpcCor(db, 'CTC_ADMIN', k11, d3, V3, dateBune()), 'PT409', 'E aceeași cheie, alte date')
  cod(await rpcCor(db, 'CTC_ADMIN', randomUUID(), d3, V3, dateBune()), 'PT409', 'E versiune veche')
  eg((await docNr(db, 'RT-99/2026-c'))?.id !== undefined, true, 'E versiunea veche nu a scris nimic')
  cod(await rpcCor(db, 'CTC_ADMIN', randomUUID(), idIso, await versiune(idIso), dateBune()), 'PT404', 'E corectură pe ISO')
  cod(await rpcCor(db, 'CTC_ADMIN', randomUUID(), d3, await versiune(d3), dateBune({ data_valabilitate: '2027-02-29' })), '22023', 'E dată inexistentă')
  cod(await rpcCor(db, 'CTC_ADMIN', randomUUID(), d3, await versiune(d3), { ...dateBune(), fisier_path: 'parteneri/1/x.pdf' }), '22023', 'E cheie în plus (fisier_path)')
  cod(await rpcCor(db, 'CTC_ADMIN', randomUUID(), d3, 'nu-e-versiune', dateBune()), '22023', 'E versiune în altă formă')
  // F. detaliile arată cine a încărcat și jurnalul din CTC (cel mai nou întâi)
  const j3 = v1(await rpcDet(db, 'CTC_ED', d3))
  eg([j3?.creat_de, (j3?.jurnal || []).map(x => [x.actiune, x.stare, x.autor])], ['CTC ADMIN', [['corecteaza', 'aplicat', 'CTC ADMIN'], ['incarca_nou', 'aplicat', 'CTC ADMIN']]], 'F detaliile: autorul + jurnalul')
  const jrt = v1(await rpcDet(db, 'CTC_ED', idRt))
  eg((jrt?.jurnal || []).map(x => [x.actiune, x.stare, x.motiv, x.autor]), [['inlocuieste_fisier', 'abandonat', 'conflict', 'CTC EDITOR'], ['inlocuieste_fisier', 'aplicat', null, 'CTC EDITOR']], 'F jurnalul RT-1 (abandonat + aplicat)')
  // I. nimic șters din stocare
  const obj1 = await nObj()
  if (obj1 < obj0 + 6) ab.push(`I obiectele din stocare: ${obj0} → ${obj1} (s-a șters ceva?)`)
  return ab
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(PLAFON_LIVRARE === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE}: ${vm.out}`)
  const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz: ' + vm2.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
}

console.log('1. amprentele scrise în migrare / revenire = calculate')
{
  const db = await bazaNoua()
  const dr = (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE oid = to_regprocedure('public.fn_ctc_drept(boolean)')`)).rows[0]
  ok(dr.m === md5(corp(M122A, 'fn_ctc_drept')) && dr.m === '124242759e54cc879530f250ad86f561' && (MIG.match(/'124242759e54cc879530f250ad86f561'/g) || []).length === 2,
    `fn_ctc_drept: textul din 20270122a = baza = amprenta pinuită de 20270206a (${dr.m}), verificată în migrare înainte și după`)
  const gd = (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE oid = to_regprocedure('public.fn_ofertare_doc_cale_garda()')`)).rows[0]
  ok(gd.m === md5(corp(M11, 'fn_ofertare_doc_cale_garda')) && (MIG.match(new RegExp(`'${gd.m}'`, 'g')) || []).length === 2, `garda de cale 20270111a: text = baza (${gd.m}), verificată înainte și după`)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicarea (pentru amprentele de după)' + (a.ok ? '' : ': ' + a.eroare))
  const det = REV.slice(REV.indexOf('-- >>> DETALIU 20270212a'), REV.indexOf('-- <<< DETALIU 20270212a'))
  for (const fn of ['fn_ndt_aut_date_valide', 'fn_ndt_aut_cui_valid', 'fn_ndt_aut_versiune', 'fn_ndt_aut_cheie_ms', 'fn_ndt_aut_firma_noua', 'fn_ndt_aut_firme', 'fn_ndt_aut_detalii', 'fn_ndt_aut_corecteaza', 'fn_ndt_aut_rezerva', 'fn_ndt_aut_confirma', 'fn_ndt_aut_finalizeaza', 'fn_ndt_aut_abandoneaza', 'fn_ndt_aut_intentie']) {
    const m = (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE proname = $1`, [fn])).rows[0].m
    const linie = det.split('\n').find(l => l.includes(`'${fn}'`)) || ''
    ok(m === md5(corp(MIG, fn)) && linie.includes(`'${m}')`), `revenirea: corp_md5 ${fn} = textul migrării = baza (${m})`)
  }
  const bloc = t => t.slice(t.indexOf('-- >>> CONSTRANGERI 20270212a'), t.indexOf('-- <<< CONSTRANGERI 20270212a'))
  const con = (await db.query(`SELECT conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public.ndt_aut_jurnal'::regclass AND contype <> 'n' ORDER BY conname`)).rows
  const dinBloc = [...bloc(MIG).matchAll(/\('([a-z_]+)', '((?:[^']|'')*)'\)/g)].map(m => [m[1], m[2].replace(/''/g, "'")])
  ok(JSON.stringify(con.map(r => [r.conname, r.d])) === JSON.stringify(dinBloc) && bloc(REV) === bloc(MIG), `constrângerile deparsate (${con.length}) = blocul din postcondiție = blocul din revenire`)
  await db.close()
}

console.log('2. comportamentul după aplicare (dreptul, firma nouă, încărcarea, înlocuirea, corectarea, jurnalul)')
{
  const db = await bazaNoua()
  await urcaObiect(db, 'parteneri/1/ndt/1700000000100_rt.pdf')
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)), 'migrarea se aplică (pasul „înainte” real)' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db)
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri)`)
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  // dreptul retras / coborât la viewer = refuz imediat
  await db.exec(`UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = '${U.CTC_ADMIN}'`)
  ok((await rpcInt(db, 'CTC_ADMIN', randomUUID())).code === '42501', 'admin coborât la viewer = 42501 imediat')
  // revenirea refuză cât timp jurnalul are rânduri
  const s0 = await stare(db)
  const v = await revino(db)
  ok(!v.ok && /jurnalul are \d+ randuri \(\d+ aplicate\)/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s0),
    'revenirea cu istoric în jurnal = refuz cu numărătoarea, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 120))
  await db.close()
}

console.log('2b. tabelul comun de cazuri: BD (fn_ndt_aut_date_valide / fn_ndt_aut_cui_valid) = ecranul (ctcNdtIncarcareUtil.js) = așteptarea scrisă de mână')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok, 'migrarea se aplică' + (a.ok ? '' : ': ' + a.eroare))
  const dif = []
  for (const c of CAZURI_DATE) {
    let bd
    try { bd = (await db.query(`SELECT public.fn_ndt_aut_date_valide($1::jsonb) AS r`, [JSON.stringify(c.date)])).rows[0].r } catch (e) { bd = e.code === '22023' ? null : 'EROARE ' + e.code }
    const js = ECRAN.valideazaDate(c.date)
    const jsR = js.ok ? js.date : null
    const ordonat = o => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).sort()) : o)
    if (JSON.stringify(ordonat(bd)) !== JSON.stringify(ordonat(c.rezultat))) dif.push(`date „${c.nume}”: BD ${JSON.stringify(bd)}`)
    if (JSON.stringify(ordonat(jsR)) !== JSON.stringify(ordonat(c.rezultat))) dif.push(`date „${c.nume}”: ecran ${JSON.stringify(jsR)}`)
  }
  for (const c of CAZURI_CUI) {
    const bd = (await db.query(`SELECT public.fn_ndt_aut_cui_valid($1) AS r`, [c.cui])).rows[0].r
    if (bd !== c.cifre) dif.push(`CUI ${JSON.stringify(c.cui)}: BD ${bd}`)
    if (ECRAN.cuiValid(c.cui) !== c.cifre) dif.push(`CUI ${JSON.stringify(c.cui)}: ecran ${ECRAN.cuiValid(c.cui)}`)
  }
  dif.forEach(x => console.log('     ' + x))
  const nOk = CAZURI_DATE.filter(c => c.rezultat).length
  ok(dif.length === 0 && nOk >= 5 && CAZURI_DATE.length - nOk >= 20, `${CAZURI_DATE.length} cazuri de date (${nOk} acceptate) + ${CAZURI_CUI.length} CUI: BD = ecran = așteptare (${dif.length} abateri)`)
  // CUI-uri aleatoare: BD = ecran (cifra de control calculată independent în fiecare)
  let s = 20271207
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }
  const lot = Array.from({ length: 3000 }, () => {
    const n = 2 + Math.floor(rnd() * 9)
    let t = String(1 + Math.floor(rnd() * 9)) + Array.from({ length: n - 1 }, () => String(Math.floor(rnd() * 10))).join('')
    if (rnd() < 0.3) t = 'RO' + t
    return t
  })
  const bdLot = (await db.query(`SELECT public.fn_ndt_aut_cui_valid(x) AS r FROM unnest($1::text[]) WITH ORDINALITY u(x, i) ORDER BY i`, [lot])).rows.map(r => r.r)
  const difLot = lot.filter((x, i) => bdLot[i] !== ECRAN.cuiValid(x))
  const valide = bdLot.filter(Boolean).length
  ok(difLot.length === 0 && valide > 150 && valide < 600, `3000 CUI aleatoare: BD = ecran (${valide} valide, ${difLot.length} abateri${difLot.length ? ': ' + difLot.slice(0, 3).join(', ') : ''})`)
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270212a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.join(' | ')}] în plus [${plus.join(' | ')}]`)
  // L25: lista așteptată scrisă aici, independent de fișier și de generator: tabelul, indexurile, constrângerile, cele 9 funcții; NIMIC pe
  //   tabelele / politicile / bucket-ul Ofertării
  const FN = ['fn_ndt_aut_corecteaza(uuid,bigint,text,jsonb)', 'fn_ndt_aut_cheie_ms(uuid)', 'fn_ndt_aut_confirma(uuid,text)', 'fn_ndt_aut_cui_valid(text)', 'fn_ndt_aut_date_valide(jsonb)', 'fn_ndt_aut_detalii(bigint)',
    'fn_ndt_aut_finalizeaza(uuid)', 'fn_ndt_aut_firma_noua(uuid,text,text)', 'fn_ndt_aut_firme()', 'fn_ndt_aut_intentie(uuid)', 'fn_ndt_aut_abandoneaza(uuid)', 'fn_ndt_aut_rezerva(uuid,bigint,bigint,text,jsonb,text,bigint)',
    'fn_ndt_aut_versiune(bigint)']
  const CON = ['actiune_ck', 'cale_veche_ck', 'document_ck', 'final_ck', 'fisier_ck', 'hash_ck', 'imediat_ck', 'motiv_ck', 'pkey', 'stare_ck', 'verificat_ck', 'versiune_ck']
  const COL = ['cheie', 'actiune', 'stare', 'creat_de', 'creat_la', 'finalizat_la', 'partener_id', 'document_id', 'versiune', 'hash', 'cerere', 'inainte', 'cale',
    'cale_veche', 'sha256', 'marime', 'motiv', 'verificat_la']
  const ASTEPTATE = [
    ...FN.map(f => `functie\tfunctie public.${f}\tcreat`),
    ...CON.map(c => `constrangere\tconstrangere tabel public.ndt_aut_jurnal.ndt_aut_jurnal_${c}\tcreat`),
    ...COL.map(c => `coloana\tcoloana public.ndt_aut_jurnal.${c}\tcreat`),
    'relatie\trelatie public.ndt_aut_jurnal\tcreat', 'relatie\trelatie public.ndt_aut_jurnal_document_ix\tcreat', 'relatie\trelatie public.ndt_aut_jurnal_pkey\tcreat',
    'tip\ttip public.ndt_aut_jurnal\tcreat', 'tip\ttip public.ndt_aut_jurnal[]\tcreat',
  ].sort()
  ok(JSON.stringify(revizuit) === JSON.stringify(ASTEPTATE) && revizuit.every(x => !/ofertare|storage|fn_are_acces|fn_ctc_drept/.test(x)),
    `lista revizuită = jurnalul (tabel + ${COL.length} coloane + 2 indexuri + ${CON.length} constrângeri + tipul rândului) + 13 funcții, nimic pe Ofertare: ${revizuit.length} rânduri` +
    (JSON.stringify(revizuit) === JSON.stringify(ASTEPTATE) ? '' : `; diferă: ${revizuit.filter(x => !ASTEPTATE.includes(x)).join(' | ')} / ${ASTEPTATE.filter(x => !revizuit.includes(x)).join(' | ')}`))
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.includes('fn_ndt_aut_finalizeaza')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && /NEDECLARAT/.test(gi.eroare + gi.note.join('\n')) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul finalizării = refuz AMPRENTA_GLOBALA_DUPA (NEDECLARAT), nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m)),
  'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000)' + (j.ok ? '' : ': ' + j.eroare))
  const s1 = await stare(b)
  ok(s1.jurnal && s1.functii.split(',').length === 13 && s1.dependente === s0.dependente && s1.documente === s0.documente && s1.firme === s0.firme,
    'după livrarea aprobată: jurnalul + 13 funcții; dependențele (fn_ctc_drept, garda, fn_are_acces_ofertare, RPC-urile 20270111a) neschimbate, nicio dată atinsă')
  const nr0 = (await b.query(`SELECT (SELECT count(*) FROM public.ofertare_parteneri)::int AS p, (SELECT count(*) FROM public.profiles)::int AS u,
      (SELECT count(*) FROM public.user_module_access)::int AS m, (SELECT count(*) FROM storage.objects)::int AS o, (SELECT count(*) FROM public.ndt_aut_jurnal)::int AS j`)).rows[0]
  const note = []
  let eroareDry = null
  try { await b.exec(DRY, { onNotice: n => note.push(n.message) }) } catch (e) { eroareDry = e.message; try { await b.exec('ROLLBACK') } catch { /* închisă */ } }
  const asteptate = ['t_drept OK', 't_firma OK', 't_incarcare OK', 't_inlocuire OK', 't_corectura OK', 't_jurnal OK', 'TOTUL OK']
  ok(!eroareDry && asteptate.every(t => note.some(n => n.startsWith('DRY 20270212a ' + t))), `dry-run: ${asteptate.length} blocuri OK` + (eroareDry ? ': ' + eroareDry : ''))
  const nr1 = (await b.query(`SELECT (SELECT count(*) FROM public.ofertare_parteneri)::int AS p, (SELECT count(*) FROM public.profiles)::int AS u,
      (SELECT count(*) FROM public.user_module_access)::int AS m, (SELECT count(*) FROM storage.objects)::int AS o, (SELECT count(*) FROM public.ndt_aut_jurnal)::int AS j`)).rows[0]
  ok(JSON.stringify(nr1) === JSON.stringify(nr0) && JSON.stringify(await stare(b)) === JSON.stringify(s1),
    'dry-run: ROLLBACK, nimic rămas (firme, conturi, drepturi, obiecte, jurnal, documente)')
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270212a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
for (const [eticheta, opt, motiv, pregatire, baza] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['fără 20270111a', {}, /20270111a nu e aplicata exact/, null, { cu0111a: false }],
  ['garda de cale 20270111a dezactivată', {}, /20270111a nu e aplicata exact/, 'ALTER TABLE public.ofertare_parteneri_documente DISABLE TRIGGER trg_ofertare_doc_cale_garda'],
  ['fără fn_ctc_drept (20270122a)', {}, /fn_ctc_drept nu e cea din 20270122a/, null, { cuDrept: false }],
  ['fn_ctc_drept cu drept pentru anon', {}, /fn_ctc_drept nu e cea din 20270122a/, 'GRANT EXECUTE ON FUNCTION public.fn_ctc_drept(boolean) TO anon'],
  ['fn_ctc_drept cu alt corp', {}, /fn_ctc_drept nu e cea din 20270122a/,
    `CREATE OR REPLACE FUNCTION public.fn_ctc_drept(p_scriere boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['ofertare_parteneri fără CHECK-ul tip_relatie', {}, /CHECK-urile ofertare_parteneri difera/, 'ALTER TABLE public.ofertare_parteneri DROP CONSTRAINT ofertare_parteneri_tip_relatie_check'],
  ['ofertare_parteneri cu un trigger', {}, /ofertare_parteneri are triggere/,
    `CREATE FUNCTION public.zz_t() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$; CREATE TRIGGER zz BEFORE INSERT ON public.ofertare_parteneri FOR EACH ROW EXECUTE FUNCTION public.zz_t()`],
  ['coloană obligatorie nouă pe documente', {}, /coloanele obligatorii fara valoare implicita din ofertare_parteneri_documente difera/,
    `ALTER TABLE public.ofertare_parteneri_documente ADD COLUMN zz text NOT NULL DEFAULT 'x'; ALTER TABLE public.ofertare_parteneri_documente ALTER COLUMN zz DROP DEFAULT`],
  ['coloană lipsă (profiles.name)', {}, /coloana public\.profiles\.name lipseste/, 'ALTER TABLE public.profiles DROP COLUMN name'],
  ['storage.objects fără metadata', {}, /coloana storage\.objects\.metadata lipseste/, 'ALTER TABLE storage.objects DROP COLUMN metadata'],
]) {
  const b = await bazaNoua(baza || {})
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 120)})`)
  await b.close()
}
{
  const db = await bazaNoua()
  await urcaObiect(db, 'parteneri/1/ndt/1700000000100_rt.pdf')
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  ok(v.ok && JSON.stringify(s2) === JSON.stringify(s0), 'revenirea (jurnal gol): starea de dinainte (fără jurnal / funcții; dependențele și datele neschimbate)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /migrarea nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const ab = await verifica(db)
  ok(ab.length === 0, `re-aplicarea după revenire + verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
  // după folosire: revenirea refuză; documentele / firmele scrise din CTC sunt ale Ofertării și rămân (verificat după golirea manuală a jurnalului)
  const docCtc = Number((await db.query(`SELECT count(*) AS n FROM public.ofertare_parteneri_documente WHERE creat_de = '${U.CTC_ADMIN}'`)).rows[0].n)
  await db.exec('DELETE FROM public.ndt_aut_jurnal')
  const v3 = await revino(db)
  ok(v3.ok && Number((await db.query(`SELECT count(*) AS n FROM public.ofertare_parteneri_documente WHERE creat_de = '${U.CTC_ADMIN}'`)).rows[0].n) === docCtc && docCtc > 0,
    `revenirea după golirea jurnalului: documentele din CTC (${docCtc}) rămân în Ofertare` + (v3.ok ? '' : ': ' + v3.eroare))
  await db.close()
}
// deriva după livrare: revenirea refuză cu câmpul numit, nimic șters
for (const [nume, pregatire, re] of [
  ['funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ndt_aut_intentie(p_cheie uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`,
    /\(fn_ndt_aut_intentie\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus către anon', 'GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_detalii(bigint) TO anon;', /\(fn_ndt_aut_detalii\): acl: are anon:EXECUTE, authenticated:EXECUTE, postgres:EXECUTE/],
  ['internă cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_versiune(bigint) TO authenticated;', /\(fn_ndt_aut_versiune\): acl: are authenticated:EXECUTE, postgres:EXECUTE, livrat postgres:EXECUTE$/],
  ['alt obiect depinde de RPC', `CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ndt_aut_intentie(gen_random_uuid()) $f$;`, /alte obiecte depind de functia fn_ndt_aut_intentie/],
  ['politică pe jurnal', `CREATE POLICY zz ON public.ndt_aut_jurnal FOR SELECT TO authenticated USING (true);`, /indexuri \/ RLS \/ FORCE RLS \/ politici/],
  ['drept de citire pe jurnal', `GRANT SELECT ON public.ndt_aut_jurnal TO authenticated;`, /indexuri \/ RLS \/ FORCE RLS \/ politici/],
  ['vedere peste jurnal', `CREATE VIEW public.zz_v AS SELECT cheie FROM public.ndt_aut_jurnal;`, /vederi sau FK spre jurnal/],
  ['CHECK scos din jurnal', `ALTER TABLE public.ndt_aut_jurnal DROP CONSTRAINT ndt_aut_jurnal_fisier_ck;`, /constrangerile ndt_aut_jurnal\): ndt_aut_jurnal_fisier_ck/],
  ['coloană nouă în jurnal', `ALTER TABLE public.ndt_aut_jurnal ADD COLUMN zz text;`, /coloanele ndt_aut_jurnal/],
  ['(r2) drept de citire pe o COLOANĂ a jurnalului', `GRANT SELECT (cheie) ON public.ndt_aut_jurnal TO authenticated;`, /drepturi pe tabel sau coloane/],
  ['(r2) FORCE RLS pe jurnal', `ALTER TABLE public.ndt_aut_jurnal FORCE ROW LEVEL SECURITY;`, /FORCE RLS/],
  ['(r2) alt proprietar al jurnalului', `ALTER TABLE public.ndt_aut_jurnal OWNER TO service_role;`, /proprietar/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic șters: ${(v.eroare || 'APLICAT').slice(0, 140)}`)
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
const comport = async text => {
  const db = await bazaNoua()
  try {
    await urcaObiect(db, 'parteneri/1/ndt/1700000000100_rt.pdf')
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    return await verifica(db)
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece toate verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const DREPT = "  IF public.fn_ctc_drept(true) IS NOT TRUE THEN\n    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';\n  END IF;\n"
const dupa = (fn, text) => { const i = MIG.indexOf(`CREATE FUNCTION public.${fn}(`); const j = MIG.indexOf(text, i); if (i < 0 || j < 0) throw new Error(`nu găsesc în ${fn}: ${text.slice(0, 60)}`); return j }
// înlocuire DOAR în corpul unei funcții (textul se repetă în mai multe)
const inFn = (fn, din, in_) => {
  const i = MIG.indexOf(`CREATE FUNCTION public.${fn}(`), f = MIG.indexOf('$f$;', i)
  const corpFn = MIG.slice(i, f)
  if (!corpFn.includes(din)) throw new Error(`mutantul nu găsește în ${fn}: ${din.slice(0, 80)}`)
  return MIG.slice(0, i) + corpFn.split(din).join(in_) + MIG.slice(f)
}
const MUTANTI = [
  ['M1 rezervarea fără drept', inFn('fn_ndt_aut_rezerva', DREPT, '')],
  ['M2 firma nouă cu dreptul de citire (viewer trece)', inFn('fn_ndt_aut_firma_noua', 'public.fn_ctc_drept(true)', 'public.fn_ctc_drept(false)')],
  ['M3 finalizarea fără drept', inFn('fn_ndt_aut_finalizeaza', DREPT, '')],
  ['M4 corectura fără drept', inFn('fn_ndt_aut_corecteaza', DREPT, '')],
  ['M5 detaliile cu dreptul de citire', inFn('fn_ndt_aut_detalii', 'public.fn_ctc_drept(true)', 'public.fn_ctc_drept(false)')],
  ['M6 starea cheii fără drept', inFn('fn_ndt_aut_intentie', DREPT, '')],
  ['M7 finalizarea fără verificarea obiectului din stocare', inFn('fn_ndt_aut_finalizeaza', "  IF NOT FOUND THEN\n    RAISE EXCEPTION 'ndt: fișierul nu a ajuns în stocare; reîncearcă încărcarea' USING ERRCODE = 'PT412';\n  END IF;\n", '')],
  ['M8 finalizarea fără verificarea mărimii', inFn('fn_ndt_aut_finalizeaza', "\n     OR (v_meta ->> 'size')::numeric IS DISTINCT FROM j.marime::numeric", '')],
  ['M9 finalizarea fără verificarea tipului', inFn('fn_ndt_aut_finalizeaza', "v_meta ->> 'mimetype' IS DISTINCT FROM 'application/pdf' OR ", '')],
  ['M10 finalizarea fără CAS pe versiune', inFn('fn_ndt_aut_finalizeaza', "    ELSIF public.fn_ndt_aut_versiune(j.document_id) IS DISTINCT FROM j.versiune THEN\n      v_motiv := 'conflict';\n", '')],
  ['M11 finalizarea fără verificarea documentului (categorie / firmă)', inFn('fn_ndt_aut_finalizeaza', "IF NOT FOUND OR d.categorie IS DISTINCT FROM 'autorizatie_ndt' OR d.partener_id IS DISTINCT FROM j.partener_id THEN", 'IF NOT FOUND THEN')],
  ['M12 finalizarea pe rezervarea oricui', inFn('fn_ndt_aut_finalizeaza', ' AND creat_de = v_uid', '')],
  ['M13 finalizarea fără firma ștearsă (FK în loc de abandon)', inFn('fn_ndt_aut_finalizeaza', "    IF NOT FOUND THEN v_motiv := 'firma_stearsa'; END IF;\n", '')],
  ['M14 corectura fără CAS', inFn('fn_ndt_aut_corecteaza', "  IF public.fn_ndt_aut_versiune(p_document_id) IS DISTINCT FROM p_versiune THEN\n    RAISE EXCEPTION 'ndt: autorizația a fost modificată între timp; redeschide-o și reia corectura' USING ERRCODE = 'PT409';\n  END IF;\n", '')],
  ['M15 corectura pe orice categorie', aplica(inFn('fn_ndt_aut_corecteaza', " WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt' FOR UPDATE;", ' WHERE x.id = p_document_id FOR UPDATE;'), [["   WHERE id = p_document_id AND categorie = 'autorizatie_ndt';\n  GET DIAGNOSTICS v_n = ROW_COUNT;\n  IF v_n <> 1 THEN\n    RAISE EXCEPTION 'ndt: corectura nu s-a scris", "   WHERE id = p_document_id;\n  GET DIAGNOSTICS v_n = ROW_COUNT;\n  IF v_n <> 1 THEN\n    RAISE EXCEPTION 'ndt: corectura nu s-a scris"]])],
  ['M16 corectura fără valorile vechi', inFn('fn_ndt_aut_corecteaza', "jsonb_build_object('date', v_date),\n          jsonb_build_object(", "jsonb_build_object('date', v_date),\n          NULL::jsonb || jsonb_build_object('x', 1) || jsonb_build_object(")],
  ['M17 detaliile pe orice categorie', inFn('fn_ndt_aut_detalii', " WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt';", ' WHERE x.id = p_document_id;')],
  ['M18 detaliile cu calea fișierului', inFn('fn_ndt_aut_detalii', "    'versiune', public.fn_ndt_aut_versiune(d.id),", "    'versiune', public.fn_ndt_aut_versiune(d.id), 'cale', d.fisier_path,")],
  ['M19 rezervarea înlocuirii pe orice categorie', inFn('fn_ndt_aut_rezerva', " WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt';", ' WHERE x.id = p_document_id;')],
  ['M20 rezervarea fără CAS', inFn('fn_ndt_aut_rezerva', "    IF public.fn_ndt_aut_versiune(p_document_id) IS DISTINCT FROM p_versiune THEN\n      RAISE EXCEPTION 'ndt: autorizația a fost modificată între timp; redeschide-o și reia încărcarea' USING ERRCODE = 'PT409';\n    END IF;\n", '')],
  ['M21 rezervarea: cheia reluată fără compararea cererii', inFn('fn_ndt_aut_rezerva', 'IF j.creat_de = v_uid AND j.actiune = v_act AND j.hash = v_hash THEN', 'IF true THEN')],
  ['M22 rezervarea: hash-ul fără fișier (sha / mărime)', inFn('fn_ndt_aut_rezerva', 'v_date, p_sha256, p_marime)::text);', 'v_date)::text);')],
  ['M23 corectura: hash-ul fără date', inFn('fn_ndt_aut_corecteaza', "jsonb_build_array('corecteaza', p_document_id, p_versiune, v_date)", "jsonb_build_array('corecteaza', p_document_id, p_versiune)")],
  ['M24 firma nouă: cheia reluată de alt cont', inFn('fn_ndt_aut_firma_noua', 'IF j.creat_de = v_uid AND j.actiune', 'IF j.actiune')],
  ['M25 firma nouă fără dublura pe CUI', inFn('fn_ndt_aut_firma_noua', " OR regexp_replace(upper(coalesce(p.cui, '')), '[^0-9]', '', 'g') = v_cifre", '')],
  ['M26 firma nouă fără dublura pe nume (indexul unic dă 23505)', inFn('fn_ndt_aut_firma_noua', "   WHERE lower(btrim(p.nume)) = lower(v_nume) OR", '   WHERE')],
  ['M27 firma nouă fără CUI valid', inFn('fn_ndt_aut_firma_noua', "  IF v_cifre IS NULL THEN\n    RAISE EXCEPTION 'ndt: CUI invalid (verifică cifrele și cifra de control)' USING ERRCODE = '22023';\n  END IF;\n", "  IF v_cifre IS NULL THEN v_cifre := '0'; END IF;\n")],
  ['M28 CUI fără cifra de control', inFn('fn_ndt_aut_cui_valid', 'RETURN CASE WHEN v_s = right(v, 1)::integer THEN v END;', 'RETURN v;')],
  ['M29 datele fără lista exactă de chei', inFn('fn_ndt_aut_date_valide', "  IF v_chei IS DISTINCT FROM ARRAY['data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'metoda', 'numar_document'] THEN", "  IF NOT v_chei @> ARRAY['data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'metoda', 'numar_document'] THEN")],
  ['M30 datele fără emitere ≤ valabilitate', inFn('fn_ndt_aut_date_valide', 'IF v_em IS NOT NULL AND v_val IS NOT NULL AND v_em > v_val THEN', 'IF false THEN')],
  ['M31 datele fără caracterele de control', inFn('fn_ndt_aut_date_valide', ' OR v_s ~ v_ctrl', '')],
  ['M32 încărcarea nouă cu altă categorie', inFn('fn_ndt_aut_finalizeaza', "    VALUES (j.partener_id, 'autorizatie_ndt',", "    VALUES (j.partener_id, 'alta',")],
  ['M33 starea cheii fără filtrul autorului', inFn('fn_ndt_aut_intentie', ' AND creat_de = auth.uid()', '')],
  ['M34 jurnalul citibil de authenticated', aplica(MIG, [['REVOKE ALL ON TABLE public.ndt_aut_jurnal FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON TABLE public.ndt_aut_jurnal FROM PUBLIC, anon, service_role;']])],
  ['M35 internele cu EXECUTE implicit', aplica(MIG, [['REVOKE ALL ON FUNCTION public.fn_ndt_aut_versiune(bigint) FROM PUBLIC, anon, authenticated, service_role;', '']])],
  ['M36 înlocuirea suprascrie și datele', inFn('fn_ndt_aut_finalizeaza', 'SET fisier_path = j.cale WHERE id = j.document_id', "SET fisier_path = j.cale, observatii = NULL WHERE id = j.document_id")],
  ['M37 finalizarea nu verifică starea (rezervat)', inFn('fn_ndt_aut_finalizeaza', "  IF j.stare <> 'rezervat' THEN", "  IF j.stare = 'aplicat' AND false THEN")],
  ['M42 (r3) finalizarea fără confirmarea edge-ului', inFn('fn_ndt_aut_finalizeaza', "  IF j.verificat_la IS NULL THEN\n    RAISE EXCEPTION 'ndt: fișierul nu a fost verificat de serverul de încărcare; reîncearcă încărcarea' USING ERRCODE = 'PT412';\n  END IF;\n", '')],
  ['M43 (r3) confirmarea fără compararea SHA-256', inFn('fn_ndt_aut_confirma', '  IF j.sha256 IS DISTINCT FROM p_sha256 THEN', '  IF false THEN')],
  ['M44 (r3) confirmarea permisă și clienților', aplica(MIG, [['GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_confirma(uuid, text) TO service_role;', 'GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_confirma(uuid, text) TO service_role, authenticated;']])],
  ['M45 (ecran r1) abandonul pe rezervarea oricui', inFn('fn_ndt_aut_abandoneaza', ' AND creat_de = auth.uid()', '')],
  ['M46 (ecran r1) abandonul și pe încărcări aplicate', inFn('fn_ndt_aut_abandoneaza', "  IF j.stare = 'rezervat' THEN", '  IF true THEN')],
  ['M47 (ecran r1) abandonul fără drept', inFn('fn_ndt_aut_abandoneaza', DREPT, '')],
  ['M48 (ecran r2) rezervarea fără fereastra cheii', inFn('fn_ndt_aut_rezerva', "  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n", '  IF false AND public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n')],
  ['M49 (ecran r2) corectura fără fereastra cheii', inFn('fn_ndt_aut_corecteaza', "  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n", '  IF false AND public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n')],
  ['M50 (ecran r2) firma nouă fără fereastra cheii', inFn('fn_ndt_aut_firma_noua', "  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n", '  IF false AND public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL\n')],
  ['M51 (ecran r2) starea: orice cheie necunoscută „expirată”', inFn('fn_ndt_aut_intentie', "coalesce(public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000, true)", 'true')],
  ['M52 (ecran r2) starea: cheia v4 „neexpirată”', inFn('fn_ndt_aut_intentie', "coalesce(public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000, true)", "coalesce(public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000, false)")],
  ['M38 (r2) rezervarea fără verificarea căii ocupate', inFn('fn_ndt_aut_rezerva', "  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ofertare' AND o.name = v_cale)\n     OR EXISTS (SELECT 1 FROM public.ofertare_parteneri_documente x WHERE x.fisier_path = v_cale) THEN", '  IF false THEN')],
  ['M39 (r2) rezervarea verifică doar documentele (nu obiectul din stocare)', inFn('fn_ndt_aut_rezerva', "  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ofertare' AND o.name = v_cale)\n     OR ", '  IF ')],
  ['M40 (r2) firmele fără drept', inFn('fn_ndt_aut_firme', DREPT, '')],
  ['M41 (r2) firmele doar cele cu NDT', inFn('fn_ndt_aut_firme', 'FROM public.ofertare_parteneri p;', "FROM public.ofertare_parteneri p WHERE EXISTS (SELECT 1 FROM public.ofertare_parteneri_documente x WHERE x.partener_id = p.id AND x.categorie = 'autorizatie_ndt');")],
]
for (const [nume, text] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(text)) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0, `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 120)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, text, re] of [
  ['S1 jurnalul cu drept pentru authenticated', MUTANTI.find(m => m[0].startsWith('M34'))[1], /postconditie: ndt_aut_jurnal/],
  ['S2 internă cu EXECUTE implicit', MUTANTI.find(m => m[0].startsWith('M35'))[1], /postconditie: functia public\.fn_ndt_aut_versiune/],
  ['S3 RPC cu EXECUTE pentru anon', aplica(MIG, [['GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_finalizeaza(uuid) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_finalizeaza(uuid) TO authenticated, anon;']]), /postconditie: functia public\.fn_ndt_aut_finalizeaza/],
  ['S4 rezervarea SECURITY INVOKER', inFn('fn_ndt_aut_rezerva', 'LANGUAGE plpgsql VOLATILE SECURITY DEFINER', 'LANGUAGE plpgsql VOLATILE SECURITY INVOKER'), /postconditie: functia public\.fn_ndt_aut_rezerva/],
  ['S5 o funcție nouă cheamă poarta Ofertării', inFn('fn_ndt_aut_detalii', 'IF public.fn_ctc_drept(true) IS NOT TRUE THEN', 'IF public.fn_ctc_drept(true) IS NOT TRUE OR public.fn_are_acces_ofertare() IS NULL THEN'), /cheama in afara listei permise: (public\.)?fn_are_acces_ofertare\(\)/],
  ['S6 cod dinamic', inFn('fn_ndt_aut_intentie', '  RETURN jsonb_build_object(', "  EXECUTE 'SELECT 1';\n  RETURN jsonb_build_object("), /cod dinamic/],
  ['S7 un CHECK al jurnalului lipsă', aplica(MIG, [["  CONSTRAINT ndt_aut_jurnal_motiv_ck CHECK ((stare = 'abandonat') = (motiv IS NOT NULL)),\n", "  CONSTRAINT ndt_aut_jurnal_zz CHECK (true),\n"]]), /constrangerile ndt_aut_jurnal: ndt_aut_jurnal_motiv_ck, \+ndt_aut_jurnal_zz/],
  ['S8 politică pe jurnal', aplica(MIG, [['ALTER TABLE public.ndt_aut_jurnal ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.ndt_aut_jurnal ENABLE ROW LEVEL SECURITY;\nCREATE POLICY zz ON public.ndt_aut_jurnal FOR SELECT TO authenticated USING (true);']]), /postconditie: ndt_aut_jurnal/],
  ['S9 o supraîncărcare în plus', aplica(MIG, [['DO $post$', "CREATE FUNCTION public.fn_ndt_aut_intentie(p text) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT NULL::jsonb $f$;\nREVOKE ALL ON FUNCTION public.fn_ndt_aut_intentie(text) FROM PUBLIC, anon, authenticated, service_role;\nDO $post$"]]), /alte functii fn_ndt_aut_/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  const r = await livreaza(db, text)
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  dreptAnon: async (db, t) => { await db.exec('GRANT EXECUTE ON FUNCTION public.fn_ctc_drept(boolean) TO anon'); return livreaza(db, t) },
  gardaOff: async (db, t) => { await db.exec('ALTER TABLE public.ofertare_parteneri_documente DISABLE TRIGGER trg_ofertare_doc_cale_garda'); return livreaza(db, t) },
  checkPartener: async (db, t) => { await db.exec('ALTER TABLE public.ofertare_parteneri DROP CONSTRAINT ofertare_parteneri_tip_relatie_check'); return livreaza(db, t) },
  revJurnal: async (db, t) => { await livreaza(db, MIG); await rpcFirma(db, 'CTC_ADMIN', randomUUID(), 'FIRMA REV SRL', '100000'); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ndt_aut_intentie(p_cheie uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return revino(db, t) },
  revDep: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ndt_aut_intentie(gen_random_uuid()) $f$;`); return revino(db, t) },
  revColoana: async (db, t) => { await livreaza(db, MIG); await db.exec(`GRANT SELECT (cheie) ON public.ndt_aut_jurnal TO authenticated;`); return revino(db, t) },
  revForce: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER TABLE public.ndt_aut_jurnal FORCE ROW LEVEL SECURITY;`); return revino(db, t) },
  revPolitica: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE POLICY zz ON public.ndt_aut_jurnal FOR SELECT TO authenticated USING (true);`); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270212a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără ACL-ul fn_ctc_drept', 'mig', [["                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'authenticated:EXECUTE, postgres:EXECUTE') THEN", "                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) IS NOT NULL) THEN"]], 'dreptAnon'],
  ['P3 migrare: fără starea trigger-ului gărzii', 'mig', [["                      AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0\n", '                      AND tg.tgqual IS NULL AND tg.tgnargs = 0\n']], 'gardaOff'],
  ['P4 migrare: fără CHECK-urile ofertare_parteneri', 'mig', [["    RAISE EXCEPTION '20270212a: CHECK-urile ofertare_parteneri difera de productie (dump 176): %', coalesce(v_rau, '(niciunul)');\n", '']], 'checkPartener'],
  ['R1 revenire: fără refuzul pe jurnal', 'rev', [['  IF v_n > 0 THEN', '  IF false THEN']], 'revJurnal'],
  ['R2 revenire: fără corp_md5', 'rev', [['     WHERE (v_are ->> k) IS DISTINCT FROM (x.livrat ->> k);', "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (x.livrat ->> k);"]], 'revCorp'],
  ['R3 revenire: fără dependențele textuale', 'rev', [["                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", '                     AND false) THEN']], 'revDep'],
  ['R5 (r2) revenire: fără drepturile pe coloane', 'rev', [["     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ndt_aut_jurnal'::regclass AND a.attacl IS NOT NULL)\n", '']], 'revColoana'],
  ['R6 (r2) revenire: fără FORCE RLS', 'rev', [["     OR (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)\n", '']], 'revForce'],
  ['R4 revenire: fără politicile jurnalului', 'rev', [["     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.ndt_aut_jurnal'::regclass)\n", '']], 'revPolitica'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}

console.log('6. proba de concurență (supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.*): baza EXTRASĂ de extractorul scriptului + scenariile, SECVENȚIAL')
// pe clonă scriptul le rulează cu două sesiuni reale (B așteaptă lock-ul lui A); aici B rulează după COMMIT-ul lui A — același rezultat final, deci
// așteptările scrise în JSON sunt probate și local (sintaxa SQL extras, fixturile, codurile, valorile)
{
  const dir = mkdtempSync(join(tmpdir(), 'ndtconc_'))
  let extras = true
  try { execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'supabase/tests/20270212a_ctc_ndt_incarcare_concurenta_extrage.py'), ROOT, dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  catch (e) { extras = false; ok(false, 'extractorul: ' + String(e.stderr || e.message).slice(0, 200)) }
  const sintaxa = (() => { try { execFileSync('bash', ['-n', join(ROOT, 'supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.sh')], { stdio: 'pipe' }); return true } catch (e) { return String(e.stderr || e.message) } })()
  ok(sintaxa === true, 'scriptul de concurență: bash -n' + (sintaxa === true ? '' : ': ' + sintaxa))
  if (extras) {
    const db = await PGlite.create()
    const fis = f => readFileSync(join(dir, f), 'utf8')
    let eb = null
    try {
      await db.exec('CREATE ROLE anon NOLOGIN NOINHERIT; CREATE ROLE authenticated NOLOGIN NOINHERIT; CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;')
      await db.exec(fis('baza.sql'))
      await db.exec('BEGIN;\n' + fis('fixturi.sql') + 'COMMIT;')
    } catch (e) { eb = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
    ok(!eb && Number((await db.query(`SELECT count(*) AS n FROM pg_proc WHERE proname LIKE 'fn\\_ndt\\_aut\\_%'`)).rows[0].n) === 13,
      'baza extrasă (scheletele + 20260924 + 20270111a + dreptul CTC + 20270212a cu postcondițiile) + fixturile' + (eb ? ': ' + eb : ''))
    const scen = fis('scenarii.txt').split('\n').filter(Boolean)
    const SPEC = JSON.parse(citeste('supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.json'))
    ok(scen.length === SPEC.scenarii.length && scen.length === 8, `scenariile extrase: ${scen.join(', ')}`)
    for (const sc of scen) {
      const S = f => { const p = join(dir, 'sc', sc, f); return existsSync(p) ? readFileSync(p, 'utf8') : '' }
      // versiunile citite O DATĂ, chiar înaintea scenariului (ca scriptul bash: aceeași valoare în pregătire, A și B)
      const v0 = (await db.query(`SELECT public.fn_ndt_aut_versiune(701) AS a, public.fn_ndt_aut_versiune(702) AS b`)).rows[0]
      const vers = async t => t.split('{V701}').join(v0.a).split('{V702}').join(v0.b)
      const ab = []
      try {
        // ordinea edge-ului: rezervarea (contul CTC) întâi, apoi obiectul în stocare (postgres, în locul urcării)
        if (S('pregatire_adm.sql')) await db.exec('BEGIN;\n' + await vers(S('pregatire_adm.sql')) + 'COMMIT;')
        if (S('pregatire_pg.sql')) await db.exec('BEGIN;\n' + await vers(S('pregatire_pg.sql')) + 'COMMIT;')
        if (S('a.sql')) {
          try { await db.exec('BEGIN;\n' + S('a_prolog.sql') + await vers(S('a.sql')) + 'COMMIT;') } catch (e) { ab.push('A: ' + e.code + ' ' + e.message); try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
        }
        const bSql = (await vers(S('b.sql'))).replace(/^\\echo REZ_START\n/, '').replace(/;\n$/, '')
        await db.exec('BEGIN;\n' + S('b_prolog.sql'))
        let stareB = '00000', rezB = ''
        try { const r = await db.query(bSql); rezB = r.rows[0] ? String(Object.values(r.rows[0])[0]) : '' ; await db.exec('COMMIT') }
        catch (e) { stareB = e.code; await db.exec('ROLLBACK') }
        if (stareB !== S('asteptat_sqlstate')) ab.push(`B: SQLSTATE ${stareB} (aștepta ${S('asteptat_sqlstate')})`)
        if (S('asteptat_rez') && rezB !== S('asteptat_rez')) ab.push(`B: ${rezB} (aștepta ${S('asteptat_rez')})`)
        for (const linie of S('verificari.tsv').split('\n').filter(Boolean)) {
          const [qv, val] = linie.split('\t')
          const r = (await db.query(qv)).rows[0]
          const are = r ? String(Object.values(r)[0] === true ? 't' : Object.values(r)[0] === false ? 'f' : Object.values(r)[0]) : ''
          if (are !== val) ab.push(`verificare «${qv.slice(0, 70)}»: ${are} (aștepta ${val})`)
        }
      } catch (e) { ab.push('excepție: ' + e.message); try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
      ok(ab.length === 0, `${sc}: ${S('ce').trim().slice(0, 110)}${ab.length ? ' — ' + ab.join('; ') : ''}`)
    }
    await db.close()
  }
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate` : '\nTOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
