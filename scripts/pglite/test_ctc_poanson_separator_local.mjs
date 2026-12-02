// Proba LOCALĂ a migrării 20270127a (CTC S9a+: „;” devine separator de poanson) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de azi (02.12.2026) pe felia citită: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a (plafon 5000) și 20270126a (plafon
//   extins 15000) REALE, livrate prin pașii runnerului (aceleași ca scripts/pglite/test_ctc_wps_sudori_local.mjs). 20270127a rulează ca runnerul: plafonul
//   STANDARD 5000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (5000 / 2000), fișierele LF fără BOM, detectorul porților Izometrie (declarația „neatins”, fără ritual).
// 1. Constantele: amprentele „înainte” = corpurile din TEXTUL 20270126a (sursă independentă); corpurile noi = cele vechi cu EXACT cele două schimbări;
//    revenirea = corpurile + comentariul 20270126a VERBATIM.
// 2. Comportamentul: tabelul de cazuri scris de mână; dry-run-ul de clonă (blocurile + TOTUL OK, ROLLBACK, nimic rămas); propunerea din poanson.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (--scrie-obiecte o rescrie); GLOBAL greșit /
//    manifest incomplet = refuzul RUNNERULUI; livrarea aprobată + garda finală.
// 4. Refuzurile migrării și ale revenirii (nimic schimbat); aplicare → revenire (= starea 20270126a, inclusiv dry-run-ul 20270126a) → reaplicare → revenire
//    → revenirea 20270126a.
// 5. MUTANȚI: structurali (postcondițiile îi prind), comportamentali (postcondițiile scoase: dry-run-ul îi prinde), pe preflight-ul pe date și pe revenire.
// 1b (review r1 P1-1 / P1-2 / P2): blocul CONSUMATORI identic în migrare / revenire; constantele = 8 RPC-uri + 9 CHECK-uri S9a scrise de mână (corpurile din
//    revenirea 20270126a); contraexemplele (CHECK pe md5-ul listelor, wrapper + index parțial, wrapper pe două niveluri, BEGIN ATOMIC, RPC schimbat) =
//    refuz, și pe revenire; preview-ul rulat pe bază (fără \echo).
// 1c (runda 2, preview-ul producției 02.12 + clona: „închiderea depășește 40”): corpul REAL al porții fn_izo_porti_lipsa() din 20261230a (U&" doar ca text:
//    comentariu + regex-ul porții) + 45 de apelanți: regula nouă (excepția revizuită) trece, regula veche reproduce refuzul; excepția e îngustă (corp / schemă / nume schimbate,
//    alt corp cu U&" = refuz); preview-ul anunță corpurile cu U&" și trunchierea.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_poanson_separator_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte rescrie lista L15; --diag-inchidere tipărește
//    amprentele închiderii / consumatorilor calculate pe bază, pentru actualizarea constantelor)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's9apv_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270127a_ctc_poanson_separator', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`)
const SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), MIG_S0B = citeste(`supabase/migrations/${NUME_S0B}.sql`), MIG_S9A = citeste(`supabase/migrations/${NUME_S9A}.sql`)
const REV_S9A = citeste(`supabase/revenire/${NUME_S9A}_ROLLBACK.sql`), DRY_S9A = citeste(`supabase/tests/${NUME_S9A}_dryrun.sql`)
const DRY = citeste(F_DRY), MIG = citeste(F_MIG), REV = citeste(F_REV)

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
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }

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
const PLAFON_EXTINS = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5',
}
// aceleași date ca proba 20270126a: sudurile A1 („AB1/CD2”), A2 („AB1;X9”, nedesfăcută până la 20270127a), B1; + A3 („/AB1/”, capetele)
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('MP DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, 2),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('SUDOR', 'Sudor', 'sudura'), ('RTE', 'RTE', 'profesional');
INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('EXTERN UNU', 'FIRMA X');
INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, emitent, data_emitere, data_expirare, procedeu_sudura) VALUES
  (1, 3, 'A-1', 'ISCIR', DATE '2025-01-01', DATE '2027-01-01', '135'), (1, 4, 'A-2', 'ISCIR', DATE '2024-01-01', DATE '2025-06-01', '135');
INSERT INTO public.hr_autorizatii (tip_id, extern_id, numar_autorizatie, emitent, data_emitere, fara_expirare, procedeu_sudura) VALUES (1, 1, 'A-3', 'ISCIR', DATE '2024-01-01', true, '111');
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar'),
  (1, 1, 2, 'linie', 'aprobata', 'AB1;X9', 'dosar'), (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar'), (1, 1, 3, 'linie', 'aprobata', '/AB1/', 'dosar');
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', 6, 1, 2026, 1, DATE '2026-01-01', 'emisa', '${U.OWNER}');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`

async function livreaza(db, text, { nume = NUME, plafon = PLAFON_STANDARD, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  const t0 = Date.now()
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: n => note.push(n.message) })
    await db.exec(final, { onNotice: n => note.push(n.message) })
    return { ok: true, note, ms: Date.now() - t0 }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })
const revinoS9a = db => livreaza(db, REV_S9A, { nume: NUME_S9A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
// baza = producția de azi: S0a + S0b (5000) + S9a (15000, plafonul extins) aplicate prin runner
async function bazaNoua({ s9a = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(DATE)
  for (const [n, t, p] of [[NUME_S0A, MIG_S0A, PLAFON_STANDARD], [NUME_S0B, MIG_S0B, PLAFON_STANDARD], ...(s9a ? [[NUME_S9A, MIG_S9A, PLAFON_EXTINS]] : [])]) {
    const a = await livreaza(db, t, { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  return db
}

// fotografia completă a celor două funcții (corp, atribute, drepturi, comentariu) + numărul fn_ctc_ + valoarea listelor
const FOTO = `SELECT string_agg(p.oid::regprocedure::text || '|' || md5(p.prosrc) || '|' || l.lanname || '|' || p.prosecdef || '|' || p.provolatile::text || '|' || p.proparallel::text
    || '|' || p.proisstrict || '|' || p.proleakproof || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || pg_get_function_result(p.oid)
    || '|' || coalesce(p.proacl::text, '-') || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ' ## ' ORDER BY p.proname) AS f,
  (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%') AS n,
  md5(public.fn_ctc_sudare_optiuni()::text) AS o
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid IN ('public.fn_ctc_sudare_optiuni()'::regprocedure, 'public.fn_ctc_poansoane_parseaza(text)'::regprocedure)`
const foto = async db => JSON.stringify((await db.query(FOTO)).rows[0])
const BLOCURI_DRY = ['t_parseaza OK', 't_optiuni OK', 't_date OK', 't_propune OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.employees)::int AS e, (SELECT count(*) FROM public.izo_suduri)::int AS s, (SELECT count(*) FROM public.profiles)::int AS p,
  (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.ctc_poansoane)::int AS k, (SELECT count(*) FROM public.ctc_sudare_intentii)::int AS i,
  (SELECT count(*) FROM public.executie_proiecte)::int AS ep`
async function dry(db, text = DRY, prefix = 'DRY 20270127a ', blocuri = BLOCURI_DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = blocuri.filter(t => !note.some(n => n.startsWith(prefix + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}
const BLOCURI_DRY_S9A = ['t_drept OK', 't_proceduri OK', 't_poansoane OK', 't_domeniu OK', 't_propune_fara_data OK', 't_executii OK', 't_verificare OK',
  't_propune_cu_data OK', 't_semnatari OK', 'TOTUL OK']
async function ca(db, cont, sql, params = []) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}

if (process.argv.includes('--diag-inchidere')) {
  const db = await bazaNoua()
  let t = MIG
  for (let i = 0; i < 3; i++) {
    const r = await livreaza(db, t, { final: 'ROLLBACK' })
    console.log(r.ok ? 'OK' : r.eroare)
    const m = /: (\d+:[0-9a-f]{32}) = /.exec(r.eroare || '')
    if (!m) break
    t = t.includes("'__INCHIDERE__'") ? t.replace("'__INCHIDERE__'", `'${m[1]}'`) : t.replace("'__CONSUMATORI__'", `'${m[1]}'`)
  }
  process.exit(0)
}
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_STANDARD} (plafonul standard): ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_EXTINS), '--plafon-extins')
  ok(!vx.ok, 'migrarea cu plafonul extins = refuz (declară 5000): ' + vx.out.split('\n')[0].slice(0, 120))
  const v2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!v2.ok && /PLAFON_DIFERIT/.test(v2.out), 'migrarea cu runnerul la 2000 = refuz: ' + v2.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 5000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, 'scripts/pglite/test_ctc_poanson_separator_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  // runda 2: numele porții apare DOAR în comentarii și în literalul excepției U& (text comparat, niciodată chemat / executat)
  const faraExc = t => t.replace(/^\s*--.*$/gm, '').split(`'public.fn_izo_porti_lipsa()=23da4c3c9e4639f3600197f3d7b88977'`).join("''")
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV) && !/fn_izo_/i.test(faraExc(MIG)) && !/fn_izo_/i.test(faraExc(REV))
    && MIG.split('fn_izo_porti_lipsa()=').length === 2 && REV.split('fn_izo_porti_lipsa()=').length === 2,
    'migrarea și revenirea: declarația „IZO_PORTI: neatins”, fără apeluri fn_izo_* (numele porții doar în comentarii + literalul excepției, o dată)')
}

console.log('1. constantele: amprentele din textul 20270126a; schimbările exacte; revenirea verbatim')
const corp = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
const bloc = (t, antet) => { const i = t.indexOf(antet); return i < 0 ? null : t.slice(i, t.indexOf('$f$;', i) + 4) }
const linie = (t, a) => { const i = t.indexOf(a); return i < 0 ? null : t.slice(i, t.indexOf('\n', i)) }
const C26 = { o: corp(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_sudare_optiuni()'), p: corp(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_poansoane_parseaza(') }
const C27 = { o: corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni()'), p: corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(') }
{
  ok(md5(C26.o) === '7c5544a407e0c1d32ca97665f3cb8021' && md5(C26.p) === 'f4b722df5df6d79d56875fe6316805e8'
    && MIG.includes(`('public.fn_ctc_sudare_optiuni()', '${md5(C26.o)}', 'jsonb')`) && MIG.includes(`('public.fn_ctc_poansoane_parseaza(text)', '${md5(C26.p)}', 'text[]')`),
  '$pre$ cere amprentele corpurilor din TEXTUL 20270126a (= detaliul revenirii 20270126a)')
  ok(REV_S9A.includes(`'corp_md5', '${md5(C26.o)}'`) && REV_S9A.includes(`'corp_md5', '${md5(C26.p)}'`), 'aceleași amprente în detaliul revenirii 20270126a')
  // EXACT cele două schimbări (sursa: decizia owner-ului): „;” în separatoare și în capetele celulei
  ok(C26.o.split("'[/,+[:space:]]+'").join("'[/,+;[:space:]]+'") === C27.o && C26.o.split("'[/,+[:space:]]+'").length === 2, 'corpul listelor = 20270126a + „;” în separatoare (nimic altceva)')
  ok(C26.p.split("E'/,+ \\t\\r\\n'").join("E'/,+; \\t\\r\\n'") === C27.p && C26.p.split("E'/,+ \\t\\r\\n'").length === 2, 'corpul desfacerii = 20270126a + „;” în capete (nimic altceva)')
  ok(MIG.includes(`('public.fn_ctc_sudare_optiuni()', '${md5(C27.o)}', 'jsonb')`) && MIG.includes(`('public.fn_ctc_poansoane_parseaza(text)', '${md5(C27.p)}', 'text[]')`)
    && MIG.includes(`IN ('${md5(C27.o)}', '${md5(C27.p)}')`), '$post$ / garda de reaplicare cer amprentele corpurilor din textul migrării')
  // antetele CREATE (atributele) identice cu 20270126a, în afara lui OR REPLACE
  const antet = (t, a) => { const b = bloc(t, a); return b && b.slice(0, b.indexOf('$f$')) }
  ok(antet(MIG, 'CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni()') === antet(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_sudare_optiuni()').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    && antet(MIG, 'CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(') === antet(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_poansoane_parseaza(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'),
  'antetele funcțiilor (semnătură, tip, SQL, IMMUTABLE, PARALLEL SAFE, cale) = 20270126a')
  ok(!/\b(GRANT|REVOKE|ALTER|DROP|SECURITY DEFINER|OWNER)\b/.test(MIG.replace(/^--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''")), 'migrarea nu are GRANT / REVOKE / ALTER / DROP / DEFINER / OWNER')
  // revenirea = blocurile și comentariul 20270126a VERBATIM
  ok(bloc(REV, 'CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni()') === bloc(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_sudare_optiuni()').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    && bloc(REV, 'CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(') === bloc(MIG_S9A, 'CREATE FUNCTION public.fn_ctc_poansoane_parseaza(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    && linie(REV, 'COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text)') === linie(MIG_S9A, 'COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text)')
    && !REV.includes('COMMENT ON FUNCTION public.fn_ctc_sudare_optiuni') && !MIG.includes('COMMENT ON FUNCTION public.fn_ctc_sudare_optiuni'),
  'revenirea: blocurile CREATE + comentariul desfacerii = 20270126a VERBATIM; comentariul listelor neatins de ambele')
}

console.log('1b. garda consumatorilor (review r1 P1-1 / P1-2): blocul identic în migrare / revenire / preview; constantele = căile revizuite din 20270126a')
const BLOC = t => intre(t, '  -- >>> CONSUMATORI', '  -- <<< CONSUMATORI')
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i, j) }
{
  ok(BLOC(MIG) && BLOC(MIG) === BLOC(REV) && MIG.split('-- >>> CONSUMATORI').length === 2 && REV.split('-- >>> CONSUMATORI').length === 2,
    'blocul CONSUMATORI e identic (octet cu octet) în migrare și în revenire, o singură dată în fiecare')
  const PRE = citeste(F_PREVIEW)
  const C_INCH = (/IS DISTINCT FROM '(\d+:[0-9a-f]{32})' THEN\n    RAISE EXCEPTION '%: inchiderea/.exec(BLOC(MIG)) || [])[1]
  const C_CONS = (/IS DISTINCT FROM '(\d+:[0-9a-f]{32})' THEN\n    RAISE EXCEPTION '%: consumatorii/.exec(BLOC(MIG)) || [])[1]
  ok(C_INCH && C_CONS && PRE.includes(`v_a = '${C_INCH}'`) && PRE.includes(`v_b = '${C_CONS}'`), `preview-ul compară cu aceleași constante (${C_INCH} / ${C_CONS})`)
  // închiderea revizuită, scrisă de mână: RPC-urile S9a care numesc listele sau desfacerea; corpurile = corp_md5 din detaliul revenirii 20270126a (sursă
  // independentă de baza probei); argumentele de identitate citite din bază
  const RPC = ['fn_ctc_executie_salveaza', 'fn_ctc_poanson_adauga', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica', 'fn_ctc_sudori_propune',
    'fn_ctc_titulari', 'fn_ctc_titulari_interne', 'fn_ctc_titulari_perioade_interne']
  const corpRev = Object.fromEntries([...REV_S9A.matchAll(/\('[^']+', '(fn_ctc_\w+)', jsonb_build_object\([^\n]*'corp_md5', '([0-9a-f]{32})'\)\)/g)].map(m => [m[1], m[2]]))
  const db = await bazaNoua()
  const arg = Object.fromEntries((await db.query(`SELECT proname AS n, pg_get_function_identity_arguments(oid) AS a FROM pg_proc WHERE proname = ANY ($1)`, [RPC])).rows.map(r => [r.n, r.a]))
  const s = RPC.map(n => `public.${n}(${arg[n]})=${corpRev[n]}`).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  ok(RPC.every(n => corpRev[n] && arg[n] !== undefined) && C_INCH === `8:${md5(s.join(','))}`, `închiderea = cele 8 RPC-uri S9a scrise de mână, cu corpurile din revenirea 20270126a (${C_INCH})`)
  // consumatorii: cele 9 CHECK-uri S9a scrise de mână (tabel.nume), definiția deparsată din bază
  const CHK = ['ctc_autorizatii_domeniu.ctc_autorizatii_domeniu_procedee_check', 'ctc_poansoane.ctc_poansoane_cod_check', 'ctc_proceduri_sudare.ctc_proceduri_sudare_material_grupe_check',
    'ctc_proceduri_sudare.ctc_proceduri_sudare_pozitii_check', 'ctc_proceduri_sudare.ctc_proceduri_sudare_procedee_check', 'ctc_proceduri_sudare.ctc_proceduri_sudare_tip_check',
    'ctc_proceduri_sudare.ctc_proceduri_sudare_tip_imbinare_check', 'ctc_sudare_intentii.ctc_sudare_intentii_operatie_check', 'ctc_sudura_executii.ctc_sudura_executii_procedee_ctc_check']
  const defs = Object.fromEntries((await db.query(`SELECT c.relname || '.' || k.conname AS n, md5(pg_get_constraintdef(k.oid)) AS m FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relname || '.' || k.conname = ANY ($1)`, [CHK])).rows.map(r => [r.n, r.m]))
  const sc = CHK.map(n => `public.${n}=c:${defs[n]}>fn_ctc_sudare_optiuni:n`).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  ok(CHK.every(n => defs[n]) && C_CONS === `9:${md5(sc.join(','))}`, `consumatorii = cele 9 CHECK-uri S9a scrise de mână, pe definiția din bază (${C_CONS})`)
  // CHECK-urile citesc DOAR chei neschimbate (sursa: textul definițiilor)
  const txt = (await db.query(`SELECT string_agg(pg_get_constraintdef(k.oid), ' ') AS t FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relname || '.' || k.conname = ANY ($1)`, [CHK])).rows[0].t
  const chei = [...new Set([...txt.matchAll(/fn_ctc_sudare_optiuni\(\) ->>? '(\w+)'/g)].map(m => m[1]))].sort()
  ok(JSON.stringify(chei) === JSON.stringify(['material_grupe', 'operatii', 'poanson_re', 'pozitii', 'procedee', 'tip_imbinare', 'tipuri_procedura']),
    'cele 9 CHECK-uri citesc doar chei neschimbate de 20270127a: ' + chei.join(', '))
  // preview-ul (fără \\echo) rulează pe bază, doar citire: constantele egale, nicio celulă desfăcută azi schimbată; 3b nu numără fragmentele unei celule
  // care rămâne necunoscută (review r1 P2: „QQ1;?” nu dă QQ1)
  await db.exec(`INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 9, 'linie', 'aprobata', 'QQ1;?', 'dosar');
    CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
    INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20270126120000', '20270126a_ctc_wps_sudori') ON CONFLICT DO NOTHING`)
  const note = []
  const rez = await db.exec(PRE.split('\n').filter(l => !l.startsWith('\\echo')).join('\n'), { onNotice: n => note.push(n.message) })
  const rand = c => rez.map(r => r.rows?.[0]).find(r => r && c in r)
  const r2 = rand('schimbate_fara_punct_si_virgula'), r3b = rand('coduri_distincte'), r1 = rand('corp_egal')
  ok(note.some(n => /inchidere_egal=(t|true) \| consumatori .* consumatori_egal=(t|true)$/.test(n)), 'preview 1b: închiderea și consumatorii egali cu cei revizuiți: ' + (note.find(n => /^inchidere /.test(n)) || '-').slice(0, 120))
  ok(r1 && rez.filter(r => r.rows?.[0] && 'corp_egal' in r.rows[0]).flatMap(r => r.rows).every(x => x.corp_egal && x.atribute_egal && x.drepturi_egal && x.comentariu_egal),
    'preview 1: corp / atribute / drepturi / comentariu egale pe ambele funcții')
  ok(r2 && Number(r2.cu_punct_si_virgula) === 2 && Number(r2.castigate) === 1 && Number(r2.schimbate_fara_punct_si_virgula) === 0 && Number(r2.desfacute_azi_altfel_dupa) === 0
    && Number(r2.cu_punct_si_virgula_tot_necunoscute) === 1, 'preview 2: 2 celule cu „;”, 1 câștigată (AB1;X9), 1 tot necunoscută (QQ1;?), nimic altceva schimbat: ' + JSON.stringify(r2))
  ok(r3b && Number(r3b.coduri_distincte) === 2 && Number(r3b.in_registru) === 0, 'preview 3b: doar AB1 + X9 (QQ1 din celula necunoscută nu e numărat): ' + JSON.stringify(r3b))
  // review r2 P1 în preview: un wrapper cu MAJUSCULE face închiderea diferită (inchidere_egal = f)
  await db.exec(`CREATE FUNCTION public.zz_wrap(text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $z$ SELECT public.FN_CTC_POANSOANE_PARSEAZA($1) $z$`)
  const note2 = []
  await db.exec(PRE.split('\n').filter(l => !l.startsWith('\\echo')).join('\n'), { onNotice: n => note2.push(n.message) })
  ok(note2.some(n => /inchidere_egal=(f|false) \|/.test(n)) && note2.some(n => /^inchiderea: .*zz_wrap/.test(n)), 'preview 1b: wrapperul cu MAJUSCULE apare în închidere, inchidere_egal = f')
  await db.close()
}

console.log('1c. runda 2 (preview-ul producției 02.12: închiderea > 40): excepția U& = corpul REAL al porții fn_izo_porti_lipsa(); închiderea = cele 8 RPC-uri')
{
  // Pe producție singurul corp cu U&" e poarta Izometriei (U&" doar ca text: comentariu + regex-ul porții); ea + cei 65 care o cheamă tranzitiv intrau în închidere (76 > 40).
  // Aici: corpul REAL din 20261230a (amprenta recalculată din text = sursă independentă de constantă) + 45 de apelanți în trei niveluri.
  const PORTI = citeste('supabase/migrations/20261230a_izometrie_porti_reconciliere.sql')
  const EXC = 'public.fn_izo_porti_lipsa()=23da4c3c9e4639f3600197f3d7b88977'
  const cPorti = corp(PORTI, 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[]')
  const PRE = citeste(F_PREVIEW)
  ok(cPorti && `public.fn_izo_porti_lipsa()=${md5(cPorti)}` === EXC && BLOC(MIG).split(`NOT IN ('${EXC}')`).length === 2 && PRE.split(`NOT IN ('${EXC}')`).length === 2
    && PRE.includes(`v_u = '1:${EXC}'`), `excepția = amprenta corpului porții din TEXTUL 20261230a (${EXC.split('=')[1]}); aceeași constantă în migrare / revenire / preview`)
  const liniiU = cPorti.split('\n').filter(l => /U&"/i.test(l))
  // U&" apare doar ca TEXT: o linie de comentariu + literalul regex cu care poarta caută ea însăși U&" în alte corpuri (k.corp ~* ('u&"|…'))
  ok(liniiU.length === 2 && liniiU.filter(l => /^\s*--/.test(l)).length === 1 && liniiU.filter(l => /~\* \('u&"\|/.test(l)).length === 1
    && !/fn_ctc_|sudare_optiuni|poansoane_parseaza/i.test(cPorti),
    'corpul porții: U&" doar ca text (1 comentariu + 1 literal regex al porții) și nu numește nicio funcție fn_ctc_ / listele / desfacerea')
  // mutantul „regula veche” = excepția scoasă (constanta nu se mai potrivește cu nimic)
  const FARA_EXC = t => aplica(t, [[`NOT IN ('${EXC}')`, `NOT IN ('-')`]])
  const productie = async (db, { corpPorti = cPorti, apelanti = 45 } = {}) => {
    await db.exec(`SET check_function_bodies = off;
      CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $zzporti$${corpPorti}$zzporti$;
      RESET check_function_bodies`)
    for (let i = 0; i < apelanti; i++) {
      await db.exec(`CREATE FUNCTION public.zz_izo_${i}() RETURNS text[] LANGUAGE sql STABLE AS $z$ SELECT ${i < 15 ? 'public.fn_izo_porti_lipsa()' : `public.zz_izo_${i - 15}()`} $z$`)
    }
  }
  const preview = async (db, text) => {
    await db.exec(`CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[]);
      INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20270126120000', '20270126a_ctc_wps_sudori') ON CONFLICT DO NOTHING`)
    const note = []
    await db.exec(text.split('\n').filter(l => !l.startsWith('\\echo')).join('\n'), { onNotice: n => note.push(n.message) })
    return note
  }
  {
    const db = await bazaNoua()
    await productie(db)
    const s0 = await foto(db)
    const r = await livreaza(db, MIG, { final: 'ROLLBACK' })
    ok(r.ok && await foto(db) === s0, 'poarta reală + 45 de apelanți: $pre$ trece (închiderea = cele 8 RPC-uri, consumatorii = cele 9 CHECK-uri), ROLLBACK' + (r.ok ? '' : ': ' + r.eroare))
    const rv = await livreaza(db, FARA_EXC(MIG), { final: 'ROLLBACK' })
    ok(!rv.ok && /inchiderea depaseste 40 de functii/.test(rv.eroare || '') && await foto(db) === s0,
      'regula veche (fără excepție) = refuzul văzut pe clonă / producție, reprodus: ' + (rv.eroare || 'APLICAT').slice(0, 100))
    const n1 = await preview(db, PRE)
    ok(n1.some(n => /inchidere_egal=(t|true) \| .*consumatori_egal=(t|true)$/.test(n)) && n1.some(n => /^corpuri cu U&: (.*) \| exceptie_egal=(t|true) \| inchidere_trunchiata=(f|false)$/.exec(n)?.[1] === `1:${EXC}`),
      'preview 1b cu poarta reală: inchidere_egal = t, consumatori_egal = t, exceptie_egal = t, inchidere_trunchiata = f: ' + (n1.find(n => /^corpuri cu U&/.test(n)) || '-').slice(0, 130))
    const n2 = await preview(db, FARA_EXC(PRE))
    ok(n2.some(n => /inchidere_egal=(f|false) \|/.test(n)) && n2.some(n => /inchidere_trunchiata=(t|true)$/.test(n)),
      'preview cu regula veche: inchidere_egal = f și inchidere_trunchiata = t (exact forma NOTICE-ului de pe producție, lista parțială anunțată)')
    // revenirea are același bloc: trece cu poarta reală, regula veche o refuză
    const a = await livreaza(db, MIG)
    const s1 = await foto(db)
    const vr = await revino(db, FARA_EXC(REV))
    ok(a.ok && !vr.ok && /inchiderea depaseste 40 de functii/.test(vr.eroare || '') && await foto(db) === s1, 'revenirea cu regula veche = același refuz, nimic schimbat')
    const v = await revino(db)
    ok(v.ok && await foto(db) === s0, 'revenirea cu poarta reală + 45 de apelanți: trece, starea 20270126a' + (v.ok ? '' : ': ' + v.eroare))
    await db.close()
  }
  // excepția e îngustă: corpul porții schimbat / același corp sub altă semnătură / alt corp cu U&" doar în comentariu = refuz (fail-closed ca înainte)
  for (const [et, pregatire, re] of [
    ['corpul porții schimbat (un comentariu în plus) + apelanții', db => productie(db, { corpPorti: cPorti + '\n-- schimbat\n' }), /inchiderea depaseste 40 de functii/],
    ['corpul porții schimbat, fără apelanți', db => productie(db, { corpPorti: cPorti.replace('BEGIN', 'BEGIN\n  -- schimbat'), apelanti: 0 }), /inchiderea functiilor/],
    ['același corp sub altă schemă', async db => { await productie(db, { apelanti: 0 }); await db.exec(`SET check_function_bodies = off; CREATE SCHEMA zz;
      CREATE FUNCTION zz.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE plpgsql STABLE AS $zzporti$${cPorti}$zzporti$; RESET check_function_bodies`) }, /inchiderea functiilor/],
    ['același corp sub alt nume', async db => { await productie(db, { apelanti: 0 }); await db.exec(`SET check_function_bodies = off;
      CREATE FUNCTION public.fn_izo_porti_lipsa_2() RETURNS text[] LANGUAGE plpgsql STABLE AS $zzporti$${cPorti}$zzporti$; RESET check_function_bodies`) }, /inchiderea functiilor/],
    ['alt corp cu U&" doar într-un comentariu', db => db.exec(`CREATE FUNCTION public.zz_c() RETURNS int LANGUAGE sql STABLE AS $z$ SELECT 1 -- U&"x"\n $z$`), /inchiderea functiilor/]]) {
    const d2 = await bazaNoua()
    await pregatire(d2)
    const s0 = await foto(d2)
    const r = await livreaza(d2, MIG)
    ok(!r.ok && re.test(r.eroare || '') && await foto(d2) === s0, `${et} = refuz în $pre$, nimic schimbat: ${(r.eroare || 'APLICAT').slice(0, 110)}`)
    await d2.close()
  }
}

console.log('2. comportamentul după aplicare: cazurile, dry-run-ul de clonă, propunerea')
{
  const db = await bazaNoua()
  const f26 = await foto(db)
  const pA2 = await ca(db, 'EDITOR', `SELECT coduri FROM public.fn_ctc_sudori_propune(1, NULL, NULL, 50) WHERE nr = 2`)
  ok(pA2.rows?.[0]?.coduri === null, 'înainte (20270126a): sudura A2 „AB1;X9” = necunoscută')
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270127a: 1 celule cu „;” in izo_suduri/.test(n)),
    `migrarea se aplică cu 5000 (pasul „înainte” real; 1 celulă cu „;” anunțată; ${a.ms} ms pe PGlite)` + (a.ok ? '' : ': ' + a.eroare))
  const f27 = await foto(db)
  ok(f27 !== f26 && JSON.parse(f27).n === JSON.parse(f26).n, 'funcțiile schimbate, același număr de fn_ctc_')
  // tabelul de cazuri scris de mână (decizia owner-ului + cazurile 20270126a)
  const cazuri = [['PAA;WGP', ['PAA', 'WGP']], ['PAA; WGP', ['PAA', 'WGP']], ['PAA;;WGP', ['PAA', 'WGP']], [';PAA;', ['PAA']], ['paa ; wgp', ['PAA', 'WGP']],
    ['WGP;PAA/PAA', ['PAA', 'WGP']], ['PAA;WGP+X1,Y2 Z3', ['PAA', 'WGP', 'X1', 'Y2', 'Z3']], ['AB1;X9', ['AB1', 'X9']], ['AB1;?', null], [';', null], [';;', null], ['; / +', null],
    ['PAA;-X', null], ['PAA;' + 'A'.repeat(21), null], ['PAA;\tWGP', ['PAA', 'WGP']],
    ['AB1/CD2', ['AB1', 'CD2']], ['ab1 + cd2', ['AB1', 'CD2']], ['CD2,AB1', ['AB1', 'CD2']], ['AB1  CD2', ['AB1', 'CD2']], ['AB1', ['AB1']],
    ['/AB1/', ['AB1']], ['AB1/?', null], ['', null], [null, null], [' / ', null], ['P-1.2', ['P-1.2']], ['A'.repeat(20), ['A'.repeat(20)]], ['A'.repeat(21), null],
    ['AB1\tCD2', ['AB1', 'CD2']], ['AB1//CD2', ['AB1', 'CD2']], ['-AB', null], ['AB1 / CD2 / AB1', ['AB1', 'CD2']]]
  const ab = []
  for (const [c, ast] of cazuri) {
    const r = (await ca(db, 'VIEWER', 'SELECT public.fn_ctc_poansoane_parseaza($1) AS v', [c])).rows?.[0]?.v
    if (JSON.stringify(r) !== JSON.stringify(ast)) ab.push(`${JSON.stringify(c)} → ${JSON.stringify(r)} (aștepta ${JSON.stringify(ast)})`)
  }
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `desfacerea celulei pe ${cazuri.length} cazuri scrise de mână (ca un cont CTC viewer)`)
  const o = (await db.query('SELECT public.fn_ctc_sudare_optiuni() AS o')).rows[0].o
  ok(o.poanson_separatori === '[/,+;[:space:]]+' && o.poanson_re === '^[A-Z0-9][A-Z0-9.-]{0,19}$', 'listele: separatoarele noi, forma codului neschimbată')
  const pA2b = await ca(db, 'EDITOR', `SELECT coduri, poanson_brut FROM public.fn_ctc_sudori_propune(1, NULL, NULL, 50) WHERE nr = 2`)
  ok(JSON.stringify(pA2b.rows?.[0]?.coduri) === '["AB1","X9"]' && pA2b.rows[0].poanson_brut === 'AB1;X9', 'după: propunerea din poanson desface A2 în AB1 + X9 (textul brut păstrat)')
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run-ul de clonă: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas`)
  // sudurile probei (A1, A2, A3, B1; fixturile dry-run-ului „DRYPAA…” scoase din numărătoare): o celulă cu „;” (A2), desfăcută acum
  ok(d.note.some(n => n.startsWith('DRY 20270127a t_date: 4 suduri; 1 celule cu „;”, din care 1 desfacute acum')),
    'dry-run t_date: numărătoarea celulelor: ' + (d.note.find(n => /t_date: \d+ suduri/.test(n)) || '-'))
  // dry-run-ul 20270126a e legat de regula veche („AB1;X9” = NULL): după 20270127a pică EXACT la t_poansoane (de știut pentru clonă)
  const ds = await dry(db, DRY_S9A, 'DRY 20270126a ', BLOCURI_DRY_S9A)
  ok(!ds.ok && /t_poansoane FAIL: desfacerea celulei/.test(ds.eroare || ''), 'dry-run-ul 20270126a după 20270127a pică la t_poansoane (regula veche „;” = necunoscut), nimic rămas: ' + (ds.eroare || '').slice(0, 80))
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare) && await foto(db) === f27, 'reaplicarea = refuz, nimic schimbat: ' + (re.eroare || 'APLICAT').slice(0, 90))
  const r26 = await revinoS9a(db)
  ok(!r26.ok && await foto(db) === f27, 'revenirea 20270126a cât 20270127a e aplicată = refuz (ordinea revenirilor): ' + (r26.eroare || 'APLICAT').slice(0, 110))
  // revenirea: starea 20270126a EXACTĂ (fotografia) + dry-run-ul 20270126a trece din nou
  const v = await revino(db)
  ok(v.ok && await foto(db) === f26, 'revenirea: fotografia funcțiilor = cea dinaintea migrării (corp, atribute, drepturi, comentariu, liste)' + (v.ok ? '' : ': ' + v.eroare))
  const ds2 = await dry(db, DRY_S9A, 'DRY 20270126a ', BLOCURI_DRY_S9A)
  ok(ds2.ok, 'după revenire, dry-run-ul 20270126a trece integral (10 blocuri)' + (ds2.ok ? '' : ': ' + (ds2.eroare || ds2.lipsa.join(','))))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea din 20270127a/.test(v2.eroare) && await foto(db) === f26, 'a doua revenire = refuz, nimic schimbat')
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && await foto(db) === f27, 'reaplicarea după revenire: aceeași stare ca la prima aplicare')
  const v3 = await revino(db)
  const r26b = await revinoS9a(db)
  ok(v3.ok && r26b.ok, 'lanțul de reveniri: 20270127a, apoi 20270126a' + (r26b.ok ? '' : ': ' + r26b.eroare))
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await foto(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await foto(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270127a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: EXACT cele două funcții, „schimbat”; nimic creat / șters
  ok(JSON.stringify(revizuit) === JSON.stringify(['functie\tfunctie public.fn_ctc_poansoane_parseaza(text)\tschimbat', 'functie\tfunctie public.fn_ctc_sudare_optiuni()\tschimbat']),
    'lista revizuită = EXACT cele două funcții „schimbat” (nimic creat / șters; tabele, drepturi, politici, porți neatinse): ' + revizuit.join(' | '))
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await foto(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/fn_ctc_poansoane_parseaza/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await foto(b) === s0, 'manifest fără rândul desfacerii = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && await foto(b) !== s0,
    `livrarea aprobată (GLOBAL + manifest + garda finală reală, plafon ${PLAFON_STANDARD}) se aplică; ${j.ms} ms pe PGlite` + (j.ok ? '' : ': ' + j.eroare))
  await b.close()
}

console.log('4. refuzurile migrării și ale revenirii (nimic schimbat)')
{
  const db = await bazaNoua()
  const s0 = await foto(db)
  const refuz = async (et, rez, re) => ok(!rez.ok && re.test(rez.eroare || '') && await foto(db) === s0, `${et}: ${(rez.eroare || 'APLICAT').slice(0, 120)}`)
  await refuz('fără pasul „înainte” al runnerului = AMPRENTA_GLOBALA_LIPSA', await livreaza(db, MIG, { ag: false }), /AMPRENTA_GLOBALA_LIPSA/)
  await refuz('plafonul extins (15000) = PLAFON_TRANZACTIE', await livreaza(db, MIG, { plafon: PLAFON_EXTINS }), /PLAFON_TRANZACTIE lipsa/)
  await refuz('plafon 5000 fără marcajul prologului = PLAFON_TRANZACTIE', await livreaza(db, MIG, { marcajPlafon: null }), /PLAFON_TRANZACTIE lipsa/)
  await refuz('fără marcajul runnerului = garda start', await livreaza(db, MIG, { marcaj: false }), /garda start invalida/)
  await refuz('revenirea fără migrare = starea nu e 20270127a', await revino(db), /starea nu e cea din 20270127a/)
  // funcțiile atinse altfel decât 20270126a
  for (const [et, sql, re] of [
    ['corpul listelor schimbat', `CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT '{}'::jsonb $f$`, /functiile nu sunt cele din 20270126a/],
    ['EXECUTE dat lui anon', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_poansoane_parseaza(text) TO anon', /functiile nu sunt cele din 20270126a/],
    ['desfacerea VOLATILE', 'ALTER FUNCTION public.fn_ctc_poansoane_parseaza(text) VOLATILE', /functiile nu sunt cele din 20270126a/],
    ['un index pe rezultatul desfacerii', 'CREATE INDEX zz_poanson_ix ON public.izo_suduri ((public.fn_ctc_poansoane_parseaza(poanson)))', /consumatorii persistenti/],
    ['un CHECK care citește separatoarele', `ALTER TABLE public.ctc_poansoane ADD CONSTRAINT zz_sep_ck CHECK (cod !~ (public.fn_ctc_sudare_optiuni() ->> 'poanson_separatori'))`, /consumatorii persistenti/],
    ['o coloană generată pe listă', `ALTER TABLE public.izo_suduri ADD COLUMN zz_c text GENERATED ALWAYS AS (public.fn_ctc_sudare_optiuni() ->> 'poanson_re') STORED`, /consumatorii persistenti/],
    // review r1 P1-1: un CHECK pe TOATĂ valoarea listelor (nu numește separatoarele) trecea filtrul vechi
    ['un CHECK pe md5-ul listelor (r1 P1-1)', `ALTER TABLE public.ctc_poansoane ADD CONSTRAINT zz_md5_ck CHECK (md5(public.fn_ctc_sudare_optiuni()::text) = '214ba0e2588f376d3c63298de0b201c1')`, /consumatorii persistenti/],
    ['un CHECK S9a redefinit sub același nume', `ALTER TABLE public.ctc_poansoane DROP CONSTRAINT ctc_poansoane_cod_check, ADD CONSTRAINT ctc_poansoane_cod_check CHECK (cod ~ (public.fn_ctc_sudare_optiuni() ->> 'poanson_separatori') OR true)`, /consumatorii persistenti/],
    // review r1 P1-2: consumatori INDIRECȚI (wrapper fără dependență în pg_depend)
    ['wrapper IMMUTABLE + index parțial (r1 P1-2)', `CREATE FUNCTION public.zz_wrap(text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $z$ SELECT public.fn_ctc_poansoane_parseaza($1) $z$;
      CREATE INDEX zz_partial ON public.izo_suduri (id) WHERE public.zz_wrap(poanson) IS NOT NULL`, /inchiderea functiilor/],
    ['wrapper pe două niveluri + CHECK', `CREATE FUNCTION public.zz_w1() RETURNS jsonb LANGUAGE sql STABLE AS $z$ SELECT public.fn_ctc_sudare_optiuni() $z$;
      CREATE FUNCTION zz_w2() RETURNS text LANGUAGE sql STABLE AS $z$ SELECT public.zz_w1() ->> 'poanson_separatori' $z$;
      ALTER TABLE public.ctc_carti ADD CONSTRAINT zz_w_ck CHECK (zz_w2() IS NOT NULL)`, /inchiderea functiilor/],
    ['wrapper BEGIN ATOMIC în altă schemă', `CREATE SCHEMA zz; CREATE FUNCTION zz.w(t text) RETURNS text[] LANGUAGE sql IMMUTABLE BEGIN ATOMIC SELECT public.fn_ctc_poansoane_parseaza(t); END`, /inchiderea functiilor/],
    // review r2 P1: numele scris cu MAJUSCULE (identificator necitat normalizat de PostgreSQL) + index parțial
    ['wrapper cu MAJUSCULE + index parțial (r2 P1)', `CREATE FUNCTION public.zz_wrap(text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $z$ SELECT public.FN_CTC_POANSOANE_PARSEAZA($1) $z$;
      CREATE INDEX zz_partial ON public.izo_suduri (id) WHERE public.zz_wrap(poanson) IS NOT NULL`, /inchiderea functiilor/],
    ['wrapper cu majuscule amestecate, fără schemă', `CREATE FUNCTION public.zz_w3() RETURNS jsonb LANGUAGE sql STABLE AS $z$ SELECT Fn_Ctc_Sudare_Optiuni() $z$`, /inchiderea functiilor/],
    ['wrapper cu identificator Unicode U&"…" (fail-closed)', `CREATE FUNCTION public.zz_w4(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $z$ SELECT public.U&"fn_ctc_poansoane_parseaz\\0061"($1) $z$`, /inchiderea functiilor/],
    ['un RPC din închidere schimbat (doar un comentariu în corp)', `DO $d$ BEGIN EXECUTE replace(pg_get_functiondef('public.fn_ctc_titulari(bigint, text, date)'::regprocedure), 'BEGIN', E'BEGIN\\n  -- schimbat'); END $d$`, /inchiderea functiilor/]]) {
    const d2 = await bazaNoua()
    await d2.exec(sql)
    const r = await livreaza(d2, MIG)
    ok(!r.ok && re.test(r.eroare || ''), `${et} = refuz în $pre$: ${(r.eroare || 'APLICAT').slice(0, 120)}`)
    await d2.close()
  }
  // 20270126a lipsă (doar S0a + S0b)
  const d3 = await bazaNoua({ s9a: false })
  const r3 = await livreaza(d3, MIG)
  ok(!r3.ok && /20270126a \(S9a\) nu e aplicata/.test(r3.eroare || ''), 'fără 20270126a = refuz: ' + (r3.eroare || 'APLICAT').slice(0, 100))
  await d3.close()
  // revenirea: plafon greșit, stare alterată după migrare
  const a = await livreaza(db, MIG)
  const s1 = await foto(db)
  ok(a.ok, 'aplicarea pentru refuzurile revenirii')
  const rv = await livreaza(db, REV, { nume: NUME_REV, plafon: PLAFON_STANDARD, ag: false })
  ok(!rv.ok && /PLAFON_TRANZACTIE lipsa/.test(rv.eroare) && await foto(db) === s1, 'revenirea cu 5000 = refuz')
  await db.exec(`COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'altceva'`)
  const rc = await revino(db)
  ok(!rc.ok && /starea nu e cea din 20270127a/.test(rc.eroare), 'revenirea cu comentariul schimbat = refuz (starea exactă): ' + (rc.eroare || 'APLICAT').slice(0, 100))
  await db.exec(`COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS ${"'" + linie(MIG, 'COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS ').split(" IS '")[1]}`)
  await db.exec('CREATE INDEX zz_poanson_ix ON public.izo_suduri ((public.fn_ctc_poansoane_parseaza(poanson)))')
  const ri = await revino(db)
  ok(!ri.ok && /consumatorii persistenti/.test(ri.eroare), 'revenirea cu un index pe desfacere = refuz: ' + (ri.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP INDEX public.zz_poanson_ix')
  // review r1 P1-2 și pe revenire: un wrapper + index parțial creat între timp = refuz
  await db.exec(`CREATE FUNCTION public.zz_wrap(text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $z$ SELECT public.fn_ctc_poansoane_parseaza($1) $z$;
    CREATE INDEX zz_partial ON public.izo_suduri (id) WHERE public.zz_wrap(poanson) IS NOT NULL`)
  const rw = await revino(db)
  ok(!rw.ok && /inchiderea functiilor/.test(rw.eroare) && await foto(db) === s1, 'revenirea cu wrapper + index parțial = refuz, nimic schimbat: ' + (rw.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP INDEX public.zz_partial; DROP FUNCTION public.zz_wrap(text)')
  // review r2 P1 și pe revenire: wrapperul cu MAJUSCULE + index parțial
  await db.exec(`CREATE FUNCTION public.zz_wrap(text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $z$ SELECT public.FN_CTC_POANSOANE_PARSEAZA($1) $z$;
    CREATE INDEX zz_partial ON public.izo_suduri (id) WHERE public.zz_wrap(poanson) IS NOT NULL`)
  const rm = await revino(db)
  ok(!rm.ok && /inchiderea functiilor/.test(rm.eroare) && await foto(db) === s1, 'revenirea cu wrapper cu MAJUSCULE + index parțial = refuz: ' + (rm.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP INDEX public.zz_partial; DROP FUNCTION public.zz_wrap(text)')
  await db.exec(`ALTER TABLE public.ctc_poansoane ADD CONSTRAINT zz_md5_ck CHECK (md5(public.fn_ctc_sudare_optiuni()::text) = '38c9473bcd78a25bcd886a5b0a184c8b')`)
  const rk = await revino(db)
  ok(!rk.ok && /consumatorii persistenti/.test(rk.eroare) && await foto(db) === s1, 'revenirea cu un CHECK pe md5-ul listelor = refuz: ' + (rk.eroare || 'APLICAT').slice(0, 100))
  await db.exec('ALTER TABLE public.ctc_poansoane DROP CONSTRAINT zz_md5_ck')
  const rok = await revino(db)
  ok(rok.ok && await foto(db) === s0, 'revenirea după curățare = starea 20270126a' + (rok.ok ? '' : ': ' + rok.eroare))
  await db.close()
}

console.log('5. MUTANȚI')
{
  // structurali: postcondițiile (sau garda de reaplicare) îi prind; comportamentali: cu postcondițiile scoase, dry-run-ul îi prinde
  const MUT = [
    ['M1 „;” lipsă din separatoare', [["    'poanson_separatori', '[/,+;[:space:]]+',", "    'poanson_separatori', '[/,+[:space:]]+',"]]],
    ['M2 „;” lipsă din capetele celulei', [["c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+; \\t\\r\\n') AS t)", "c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+ \\t\\r\\n') AS t)"]]],
    ['M3 un separator în plus („:”)', [["    'poanson_separatori', '[/,+;[:space:]]+',", "    'poanson_separatori', '[/,+;:[:space:]]+',"]]],
    ['M4 forma codului schimbată', [["    'poanson_re', '^[A-Z0-9][A-Z0-9.-]{0,19}$',\n    'poanson_separatori', '[/,+;", "    'poanson_re', '^[A-Z0-9][A-Z0-9.-]{0,29}$',\n    'poanson_separatori', '[/,+;"]]],
    ['M5 un fragment invalid ignorat', [["              WHEN EXISTS (SELECT 1 FROM f, o WHERE f.v !~ (o.j ->> 'poanson_re')) THEN NULL\n              ELSE ARRAY(SELECT DISTINCT f.v FROM f ORDER BY f.v) END\n$f$;\nCOMMENT",
      "              ELSE ARRAY(SELECT DISTINCT f.v FROM f, o WHERE f.v ~ (o.j ->> 'poanson_re') ORDER BY f.v) END\n$f$;\nCOMMENT"]]],
  ]
  const STRUCT = [
    ['S1 EXECUTE retras clientului', [["$f$;\nCOMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text)", "$f$;\nREVOKE EXECUTE ON FUNCTION public.fn_ctc_poansoane_parseaza(text) FROM authenticated;\nCOMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text)"]]],
    ['S2 desfacerea SECURITY DEFINER', [["RETURNS text[]\nLANGUAGE sql IMMUTABLE PARALLEL SAFE SET", "RETURNS text[]\nLANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY DEFINER SET"]]],
    ['S3 comentariul desfacerii nescris', [["COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'CTC (S9a): celula", "-- COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'CTC (S9a): celula"]]],
    ['S4 comentariul listelor schimbat', [["$f$;\n\n-- ─── 2.", "$f$;\nCOMMENT ON FUNCTION public.fn_ctc_sudare_optiuni() IS 'altceva';\n\n-- ─── 2."]]],
    ['S5 listele PARALLEL UNSAFE', [["RETURNS jsonb\nLANGUAGE sql IMMUTABLE PARALLEL SAFE SET", "RETURNS jsonb\nLANGUAGE sql IMMUTABLE PARALLEL UNSAFE SET"]]],
    ['S6 o funcție fn_ctc_ în plus', [["\n-- ─── 3. Postcondi", "\nCREATE FUNCTION public.fn_ctc_zz() RETURNS int LANGUAGE sql SET search_path = public, pg_temp AS $z$ SELECT 1 $z$;\n-- ─── 3. Postcondi"]]],
  ]
  for (const [et, lista] of [...MUT, ...STRUCT]) {
    const db = await bazaNoua()
    const s0 = await foto(db)
    const r = await livreaza(db, aplica(MIG, lista))
    ok(!r.ok && /20270127a post:|corpurile noi/.test(r.eroare || '') && await foto(db) === s0, `${et}: prins de postcondiții, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 90)})`)
    await db.close()
  }
  // dry-run-ul fără garda de amprentă din FIXTURI: mutantul trebuie prins de un bloc de COMPORTAMENT (t_parseaza / t_optiuni / t_date / t_propune),
  // nu de faptul că, corpul fiind altul, dry-run-ul refuză să ruleze
  const DRY_FARA_GARDA = aplica(DRY, [["    RAISE EXCEPTION 't_parseaza FAIL: migrarea 20270127a nu e aplicata (corpurile nu sunt cele livrate)';",
    "    RAISE NOTICE 'garda de amprenta scoasa (mutant)';"]])
  {
    const db = await bazaNoua()
    await livreaza(db, MIG)
    ok((await dry(db, DRY_FARA_GARDA)).ok, 'dry-run-ul fără garda de amprentă trece pe migrarea livrată (martorul mutanților comportamentali)')
    await db.close()
  }
  for (const [et, lista] of MUT) {
    const db = await bazaNoua()
    const r = await livreaza(db, FARA_POST(aplica(MIG, lista)))
    const d = r.ok ? await dry(db, DRY_FARA_GARDA) : { ok: true }
    ok(r.ok && !d.ok && /^(t_parseaza|t_optiuni|t_date|t_propune) FAIL: (?!migrarea)/.test(d.eroare || ''),
      `${et} (postcondițiile scoase): aplicat, un bloc de comportament al dry-run-ului îl prinde (${(d.eroare || d.lipsa?.join(',') || '').slice(0, 90)})`)
    await db.close()
  }
  // preflight-ul pe datele live: regula scrisă în $pre$ e vie (o regulă inline greșită pe capete = refuz pe sudura A3 „/AB1/”)
  {
    const db = await bazaNoua()
    const s0 = await foto(db)
    const r = await livreaza(db, aplica(MIG, [["(SELECT btrim(upper(coalesce(s.poanson, '')), E'/,+; \\t\\r\\n') AS t) c", "(SELECT btrim(upper(coalesce(s.poanson, '')), E',+; \\t\\r\\n') AS t) c"]]))
    ok(!r.ok && /1 celule de poanson \(fara „;” sau desfacute azi\) s-ar desface altfel/.test(r.eroare || '') && await foto(db) === s0, 'preflight-ul pe date: o regulă care schimbă o celulă fără „;” = refuz: ' + (r.eroare || 'APLICAT').slice(0, 100))
    await db.close()
  }
  // revenirea: un corp vechi alterat (păstrează „;”) = prins de postcondiția revenirii; nimic schimbat
  {
    const db = await bazaNoua()
    await livreaza(db, MIG)
    const s1 = await foto(db)
    const r = await revino(db, aplica(REV, [["    'poanson_separatori', '[/,+[:space:]]+',", "    'poanson_separatori', '[/,+;[:space:]]+',"]]))
    ok(!r.ok && /revenire post/.test(r.eroare || '') && await foto(db) === s1, 'revenirea cu „;” păstrat = prinsă de postcondiție: ' + (r.eroare || 'APLICAT').slice(0, 100))
    const r2 = await revino(db, aplica(REV, [["c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+ \\t\\r\\n') AS t)", "c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+;  \\t\\r\\n') AS t)"]]))
    ok(!r2.ok && /revenire post/.test(r2.eroare || '') && await foto(db) === s1, 'revenirea cu capetele alterate = prinsă de postcondiție (amprenta corpului)')
    await db.close()
  }
}

console.log(esec ? `\n${esec} VERIFICĂRI AU PICAT (din ${esec + nrOk})` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
