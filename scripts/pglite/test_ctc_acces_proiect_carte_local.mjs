// Proba LOCALĂ a migrării 20270130b (CTC: accesul la proiectul cărții în RPC-urile S0a / S0b) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de după 20270130a: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a REALE,
//   livrate prin pașii runnerului (ca scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs). 20270130b rulează ca runnerul: plafonul EXTINS 15000 +
//   marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului, fișierele LF fără BOM, detectorul porților Izometrie, LOCK-ul static (o linie, înaintea verificărilor), generatorul = fișierele.
// 1. Sursele independente: corpul nou fără blocurile „20270130b” = corpul din 20270122a / 20270123a (octet cu octet); corpurile revenirii = corpurile vechi;
//    DETALII aplicate = rândurile DETALII din revenirile 20270122a / 20270123a; DETALII noi = md5-ul corpurilor din migrare; STARE 20270130a = DETALII din
//    revenirea 20270130a; v_straine = cele 80 din 20270129a + cele 9 S6 (v_proprii din revenirea 20270130a); blocurile au forma cerută (INCEPUT / PRE / RETRY / FINAL).
// 2. Aplicarea prin runner + dry-run-ul de pe clonă (toate blocurile, ROLLBACK, nimic rămas); dry-run-ul pe baza fără 20270130b = eșec.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea
//    aprobată + garda finală.
// 4. Refuzurile migrării (S4a aplicată înainte, 20270130a lipsă / schimbată, funcția de acces schimbată, reaplicare) și ale revenirii (plafon, marcaj, corp
//    schimbat, funcție fn_ctc_ în plus); aplicare → revenire (= starea 20270130a EXACT) → reaplicare.
// 5. „Acces luat ÎN TIMPUL cererii”, pe fiecare din cele 15 funcții: funcția de acces e înlocuită (DOAR în probă, după aplicare) cu una care răspunde „da”
//    la primele N apeluri și „nu” după → verificarea finală (după toate lock-urile și scrierile) / de la reîncercare refuză (42501, tot anulat); martorul trece. MUTANȚI: fiecare bloc
//    FINAL / RETRY scos → injecția îl prinde; INCEPUT scos → dry-run-ul; blocurile PRE scoase → dry-run-ul (oracol / parametri invalizi) le prinde acolo unde se văd din afară;
//    structurali (postcondițiile îi prind); pe gărzile de stare ale migrării și ale revenirii. r6 P1 (pe clasă): ÎNCADRAREA (BEGIN + handlerul) verificată
//    structural (forma exactă, imediat după PRE, nimic care așteaptă înainte) și comportamental (dry-run t_in_timpul partea 1); scoasă → prinsă pe fiecare funcție.
// 6. Poarta E2 REALĂ a Izometriei rămâne verde cu cele 15 funcții de după 20270130b (fără reștampilare).
// Garda surselor (fn_ctc_doc_sursa_garda) NU e în 20270130b (decizia 03.12.2026, varianta B): proba cere că migrarea / revenirea n-o ating.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_acces_proiect_carte_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte rescrie lista obiectelor L15)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's0aacc_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270130b_ctc_acces_proiect_carte', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const NUME_S6 = '20270129a_ctc_subtraversari', NUME_S6C = '20270130a_ctc_subtraversari_tcf_planse'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_GEN = 'scripts/pglite/genereaza_20270130b.cjs'
const SCHELET_S0A = citeste(`supabase/tests/${NUME_S0A}_schelet.sql`), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`), SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIGS = Object.fromEntries([NUME_S0A, NUME_S0B, NUME_S9A, NUME_S9AP, NUME_S6, NUME_S6C].map(n => [n, citeste(`supabase/migrations/${n}.sql`)]))
const REV_S0A = citeste(`supabase/revenire/${NUME_S0A}_ROLLBACK.sql`), REV_S0B = citeste(`supabase/revenire/${NUME_S0B}_ROLLBACK.sql`)
const REV_S6 = citeste(`supabase/revenire/${NUME_S6}_ROLLBACK.sql`), REV_S6C = citeste(`supabase/revenire/${NUME_S6C}_ROLLBACK.sql`)
const DRY = citeste(F_DRY), MIG = citeste(F_MIG), REV = citeste(F_REV)
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const nume = l => l.split(',').map(x => x.trim().replace(/'/g, ''))

const S0A_FN = ['fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza', 'fn_ctc_pccvi_confirma']
const S0B_FN = ['fn_ctc_registru_emite', 'fn_ctc_registru_tipareste', 'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan',
  'fn_ctc_registru_avanseaza', 'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric']
// [nume, migrarea, revenirea, cheie de intenție, bloc FINAL (toate, review r1), bloc INCEPUT (doar retragerea unității, review r1 P2)]
const TINTE = [...S0A_FN.map(f => [f, NUME_S0A, REV_S0A, false, true, f === 'fn_ctc_unitate_retrage']), ...S0B_FN.map(f => [f, NUME_S0B, REV_S0B, true, true, false])]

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
// blocul CREATE [OR REPLACE] FUNCTION public.<fn>( … $f$; dintr-un text; corpul = textul dintre AS $f$ și $f$;
const bloc = (t, fn) => { const m = new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION public\\.${fn}\\(`, 'm').exec(t); if (!m) return null; const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', m.index)); return t.slice(m.index, j + 4) }
const corp = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))
const faraBlocuri = b => b.split('\n').reduce((a, l) => { if (l === '  -- <<< 20270130b') { a.in = false; return a } if (l.startsWith('  -- >>> 20270130b')) a.in = true; if (!a.in) a.l.push(l); return a }, { in: false, l: [] }).l.join('\n')
const blocuriDin = b => [...b.matchAll(/^ {2}-- >>> 20270130b: ([^\n]*)\n([\s\S]*?)\n {2}-- <<< 20270130b$/gm)].map(m => ({ titlu: m[1], text: m[2] }))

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
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
const ziRelatii = fisier => {
  try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" - ""', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5',
}
// aceleași date ca probele 20270129a / 20270130a (baza comună a lanțului); RESTRANS = editor CTC restrâns în Execuție la proiectul 2 (B)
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
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar'),
  (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`

async function livreaza(db, text, { nume: n = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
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
const SETARI_JSON = { plansa_pvla: 'plansa_unitatii', forma_tabel_sudura: 'grupat_pe_echipe', locul_probelor: 'intercalate', cuplari_dupa_proba_finala: 'da', inchidere_dupa_proba_finala: 'da',
  locul_etalonarilor: 'langa_proba', isc_pe_fd: 'dupa_program_avizat', informare_autoritati: 'ceruta', pachet_proba: 'cerut', pachet_lansare: 'cerut',
  numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului',
    pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }, volume: ['conducta'] }
const SETARI = `'${JSON.stringify(SETARI_JSON)}'::jsonb`
// baza = producția de după 20270130a (lanțul complet prin runner)
async function bazaNoua ({ s6c = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(DATE)
  const lant = [[NUME_S0A, PLAFON_STANDARD], [NUME_S0B, PLAFON_STANDARD], [NUME_S9A, PLAFON_LIVRARE], [NUME_S9AP, PLAFON_STANDARD], [NUME_S6, PLAFON_LIVRARE],
    ...(s6c ? [[NUME_S6C, PLAFON_LIVRARE]] : [])]
  for (const [n, p] of lant) {
    const a = await livreaza(db, MIGS[n], { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  return db
}
// detaliul unei funcții (aceeași formă ca blocurile DETALII)
const DETALIU = `SELECT p.proname::text AS nume, jsonb_build_object('tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
    'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
    'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
    'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
    'corp_md5', md5(replace(p.prosrc, chr(13), '')), 'comentariu', coalesce(obj_description(p.oid, 'pg_proc'), '-')) AS d
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' ORDER BY p.proname`
const stare = async db => {
  const r = (await db.query(DETALIU)).rows
  const t = (await db.query(`SELECT (SELECT string_agg(tgname::text || ':' || tgfoid::regprocedure::text || ':' || tgtype || ':' || tgenabled::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal
      AND tgrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS tg,
    (SELECT string_agg(polname::text || ':' || pg_get_expr(polqual, polrelid), ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS pol,
    (SELECT string_agg(c.relname::text || ':' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname::text) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\\_%') AS rel`)).rows[0]
  return JSON.stringify({ fn: r, ...t })
}
// apel ca un cont, în tranzacția lui; proba = ROLLBACK la final oricum (nimic nu rămâne)
async function ca (db, cont, sql, { proba = false } = {}) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
  try { const r = await db.query(sql); await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_regresie OK', 't_s0a OK', 't_confirma OK', 't_s0b OK', 't_garda_neatinsa OK', 't_reincercare OK', 't_in_timpul OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_carte_unitati)::int AS u, (SELECT count(*) FROM public.ctc_pccvi_randuri)::int AS r,
  (SELECT count(*) FROM public.ctc_registru_documente)::int AS d, (SELECT count(*) FROM public.ctc_registru_intentii)::int AS i, (SELECT count(*) FROM public.executie_acces_proiect)::int AS a,
  (SELECT count(*) FROM pg_proc WHERE proname LIKE 'zz\\_dry%')::int AS z`
async function dry (db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270130b ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-ul static, generatorul')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr3 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE), '--plafon-extins')
  ok(!vr3.ok && /PLAFON_EXTINS_DIFERIT/.test(vr3.out), 'revenirea cu --plafon-extins = refuz (nu declară opțiunea): ' + vr3.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, F_GEN, `supabase/tests/${NUME}_migrare.sablon`, `supabase/tests/${NUME}_revenire.sablon`,
    'scripts/pglite/test_ctc_acces_proiect_carte_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  // comenzile psql din preview / dry-run (r4 P2: un „\\echo” dublat oprea preview-ul înaintea numărătorilor): fiecare linie care începe cu „\” e EXACT
  // „\echo <text>”, cu un singur backslash; preview-ul are cele 6 secțiuni (0, 0a, 1, 2, 3, 4)
  for (const f of [F_PREVIEW, F_DRY]) {
    const meta = citeste(f).split('\n').filter(l => l.startsWith('\\'))
    const rele = meta.filter(l => !/^\\echo [^\\]/.test(l))
    const sectiuni = meta.map(l => (l.match(/^\\echo === (\w+)\./) || [])[1]).filter(Boolean).join(',')
    ok(!rele.length && (f !== F_PREVIEW || sectiuni === '0,0a,1,2,3,4'), `${f}: comenzile psql = doar „\\echo <text>” cu un backslash (${meta.length}; secțiuni ${sectiuni || '-'})${rele.length ? ' RELE: ' + rele.join(' | ').slice(0, 120) : ''}`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  const linii = MIG.split('\n').filter(l => /\block\b/i.test(l.replace(/--.*$/, '')) && /^\s*LOCK /.test(l))
  ok(linii.length === 1 && linii[0] === 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;' && MIG.indexOf(linii[0]) > MIG.indexOf('END $pre$;')
    && MIG.indexOf(linii[0]) < MIG.indexOf('DO $stare$') && (REV.match(/^LOCK TABLE public\.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;$/gm) || []).length === 1
    && REV.indexOf('LOCK TABLE') < REV.indexOf('DO $stare$'),
    'migrarea / revenirea: UN SINGUR LOCK, static, la nivelul de sus, ÎNAINTEA verificărilor de stare ($stare$)')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out === 'public.ctc_carti' && zr.ok && zr.out === 'public.ctc_carti', `verificarea de zi a runnerului (ag_zi_relatii) citește setul din text: migrare „${zm.out.slice(0, 80)}”, revenire „${zr.out.slice(0, 80)}”`)
  let g
  try { g = { ok: true, out: execFileSync('node', [join(ROOT, F_GEN), '--verifica'], { encoding: 'utf8', cwd: ROOT }) } } catch (e) { g = { ok: false, out: String(e.stdout || e.message) } }
  ok(g.ok && /fisierele din repo = iesirea generatorului/.test(g.out), 'generatorul: migrarea și revenirea din repo = ieșirea lui (' + g.out.trim() + ')')
}

console.log('1. sursele independente: corpurile vechi, blocurile inserate, DETALII, STARE 20270130a, lista celor 89')
{
  for (const [fn, mig, rev, cheie, post, inc] of TINTE) {
    const vechi = bloc(MIGS[mig], fn), nou = bloc(MIG, fn), repus = bloc(REV, fn)
    const bl = nou ? blocuriDin(nou) : []
    const rd = rev.split('\n').filter(l => l.trimStart().startsWith(`('${fn}(`) && l.includes("'corp_md5', '"))
    const vechiMd5 = (rd[0] || '').match(/'corp_md5', '([0-9a-f]{32})'/)?.[1]
    ok(vechi && nou && repus && faraBlocuri(nou) === vechi.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ') && repus === vechi.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')
      && rd.length === 1 && vechiMd5 === md5(corp(vechi)),
      `${fn}: corpul nou fără blocuri = corpul ${mig.slice(0, 9)} (octet cu octet); revenirea = corpul vechi VERBATIM; md5 vechi = DETALII ${mig.slice(0, 9)}`)
    const pre = bl.filter(b => b.titlu.startsWith('accesul la proiectul cărții în Execuție, imediat după'))
    const re = bl.filter(b => b.titlu.startsWith('reîncercare')), po = bl.filter(b => b.titlu.startsWith('înaintea rezultatului'))
    const ic = bl.filter(b => b.titlu.startsWith('la început'))
    // ÎNCADRAREA (r6 P1, pe clasă): începutul = DOAR „  BEGIN”; handlerul = EXACT forma de mai jos (aceeași carte ca FINAL), fără alte instrucțiuni
    const is = bl.filter(b => b.titlu.startsWith('ÎNCADRARE: ')), ih = bl.filter(b => b.titlu.startsWith('ÎNCADRARE, handlerul'))
    const xF = ((po[0] || {}).text || '').match(/fn_ctc_carte_drept\((p_carte|v_carte), true\)/)?.[1]
    const msgF = ((po[0] || {}).text || '').match(/RAISE EXCEPTION '([^']+)' USING ERRCODE = '42501'/)?.[1]
    const handlerAsteptat = ['  EXCEPTION WHEN OTHERS THEN',
      `    IF NOT coalesce(public.fn_ctc_carte_drept(${xF}, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${xF}), false), false) THEN`,
      `      RAISE EXCEPTION '${msgF}' USING ERRCODE = '42501';`, '    END IF;', '    RAISE;', '  END;'].join('\n')
    const incadrareOk = is.length === 1 && is[0].text === '  BEGIN' && ih.length === 1 && !!xF && !!msgF && ih[0].text === handlerAsteptat
    const toateAcces = bl.every(b => /fn_executie_proiect_permis\(\(SELECT c\.proiect_id FROM public\.ctc_carti c WHERE c\.id = (p_carte|v_carte)\), false\)/.test(b.text)
      && /USING ERRCODE = '42501'/.test(b.text) && !/EXECUTE|izo_|sud_/i.test(b.text) || b.titlu.startsWith('la început') || b.titlu.startsWith('ÎNCADRARE: '))
    ok(incadrareOk, `${fn}: ÎNCADRAREA = „BEGIN” + handlerul EXACT (EXCEPTION WHEN OTHERS → drept + acces pe ${xF} → 42501 generic, altfel RAISE;)`)
    ok(pre.length === 1 && re.length === (cheie ? 1 : 0) && po.length === 1 && ic.length === (inc ? 1 : 0) && bl.length === pre.length + re.length + po.length + ic.length + is.length + ih.length && toateAcces
      && re.concat(po).every(b => /fn_ctc_carte_drept\((p_carte|v_carte), true\)/.test(b.text))
      && ic.every(b => b.text.includes('fn_ctc_carte_drept((SELECT u.carte_id FROM public.ctc_carte_unitati u WHERE u.id = p_unitate), true)')
        && b.text.includes('fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = (SELECT u.carte_id FROM public.ctc_carte_unitati u WHERE u.id = p_unitate)), false)')),
      `${fn}: blocurile = ${inc ? 'INCEPUT + ' : ''}PRE${cheie ? ' + RETRY' : ''} + FINAL (accesul pe proiectul cărții, la citire; drept + acces la reîncercare / înaintea rezultatului; 42501)`)
    // PRE imediat după IF-ul dreptului; RETRY înaintea întoarcerii rezultatului vechi; FINAL imediat înaintea ULTIMEI instrucțiuni (RETURN-ul rezultatului),
    // deci după orice lock / așteptare / scriere; nicio altă ieșire din funcție în afara reîncercării; INCEPUT = primul lucru după BEGIN
    if (nou) {
      const L = nou.split('\n'), iPre = L.findIndex(l => /^  -- >>> 20270130b: accesul/.test(l))
      const iRe = L.findIndex(l => l.startsWith('  -- >>> 20270130b: reîncercare')), iPo = L.findIndex(l => l.startsWith('  -- >>> 20270130b: înaintea rezultatului'))
      const iIc = L.findIndex(l => l.startsWith('  -- >>> 20270130b: la început'))
      const iRez = L.findIndex(l => l.startsWith('  IF v_rez IS NOT NULL THEN'))
      const iesiri = L.map((l, n) => [l, n]).filter(([l, n]) => /\bRETURN\b/.test(l) && !/RETURNS|RETURNING/.test(l) && n < iPo && !(cheie && n >= iRez && n <= iRez + 2))
      const finale = L.map((l, n) => [l, n]).filter(([l]) => /^  -- >>> 20270130b: înaintea rezultatului/.test(l)).map(([, n]) => n)
      const dupa = finale.map(i => L[L.findIndex((l, n) => n > i && l === '  -- <<< 20270130b') + 1])
      const ultimul = L.findIndex((l, n) => n > finale[finale.length - 1] && l === '  -- <<< 20270130b')
      // ÎNCADRAREA: începe IMEDIAT după PRE, handlerul IMEDIAT după RETURN-ul rezultatului și chiar înaintea „END $f$;”; înaintea începutului ei nicio
      // instrucțiune care poate aștepta un lock / scrie / revendica o cheie (verificare independentă de generator)
      const iIs = L.findIndex(l => l.startsWith('  -- >>> 20270130b: ÎNCADRARE: ')), iIh = L.findIndex(l => l.startsWith('  -- >>> 20270130b: ÎNCADRARE, handlerul'))
      const iPreSf = L.findIndex((l, n) => n > iPre && l === '  -- <<< 20270130b'), iIhSf = L.findIndex((l, n) => n > iIh && l === '  -- <<< 20270130b')
      const asteaptaInainte = L.slice(0, iIs).filter(l => /\bFOR (UPDATE|SHARE|KEY SHARE|NO KEY UPDATE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|fn_ctc_registru_(intentie|aloca)\(|pg_advisory/i.test(l.replace(/--.*$/, '')))
      ok(L[iPre - 1] === '  END IF;' && /fn_ctc_carte_drept\(/.test(L[iPre - 3]) && (!cheie || (L[iRe + 5].startsWith('  IF v_rez IS NOT NULL THEN') && iRe > iPre))
        && finale.length === 1 && dupa.every(l => /^  RETURN v_\w+;$/.test(l)) && L[ultimul + 2] === L[iIh] && L[iIhSf + 1] === 'END $f$;' && iIhSf + 2 === L.length
        && iIs === iPreSf + 1 && asteaptaInainte.length === 0 && finale[0] > Math.max(iPre, iRe, iIs)
        && (!inc || (iIc > 0 && L[iIc - 1] === 'BEGIN')) && iesiri.length === 0,
        `${fn}: ordinea — ${inc ? 'INCEPUT după BEGIN, ' : ''}PRE după dreptul pe carte, ÎNCADRAREA imediat după PRE (nimic care așteaptă înainte), ${cheie ? 'RETRY înaintea rezultatului vechi, ' : ''}FINAL înaintea „${(dupa[0] || '').trim()}”, handlerul după el, la final; nicio altă ieșire`)
    }
  }
  // DETALII aplicate (migrare $stare$, revenire $post$) = rândurile revenirilor S0a / S0b; DETALII noi = md5-ul corpurilor din migrare
  const VA = '      -- >>> DETALII APLICATE', VB = '      -- <<< DETALII APLICATE', NA = '      -- >>> DETALII 20270130b', NB = '      -- <<< DETALII 20270130b'
  const randuri = (t, a, b) => (intre(t, a, b) || '').split('\n').slice(1).map(l => l.trim().replace(/,$/, '')).filter(Boolean)
  const asteptatVechi = TINTE.map(([fn, , rev]) => rev.split('\n').find(l => l.trimStart().startsWith(`('${fn}(`) && l.includes("'corp_md5', '")).trim().replace(/\),?$/, ')'))
  const asteptatNou = asteptatVechi.map((r, i) => r.replace(/'corp_md5', '[0-9a-f]{32}'/, `'corp_md5', '${md5(corp(bloc(MIG, TINTE[i][0])))}'`))
  ok(JSON.stringify(randuri(MIG, VA, VB)) === JSON.stringify(asteptatVechi) && JSON.stringify(randuri(REV, VA, VB)) === JSON.stringify(asteptatVechi) && asteptatVechi.length === 15,
    'DETALII APLICATE (migrare $stare$, revenire $post$) = rândurile DETALII din revenirile 20270122a / 20270123a (15 funcții)')
  ok(JSON.stringify(randuri(MIG, NA, NB)) === JSON.stringify(asteptatNou) && JSON.stringify(randuri(REV, NA, NB)) === JSON.stringify(asteptatNou)
    && asteptatNou.every((r, i) => r !== asteptatVechi[i]),
    'DETALII 20270130b (migrare $post$, revenire $stare$) = md5-ul corpurilor din migrare, restul atributelor = cele aplicate; fiecare corp diferă de cel vechi')
  const DET30 = intre(REV_S6C, '      -- >>> DETALII 20270130a (generate de scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', '\n      -- <<< DETALII 20270130a')
  const st30 = intre(MIG, '      -- >>> STARE 20270130a (= DETALII din supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql; verificat de proba PGlite)\n', '\n      -- <<< STARE 20270130a')
  ok(DET30 && st30 && st30.replace(/,$/, '') === DET30.replace(/,$/, '') && DET30.split('\n').length === 9, 'STARE 20270130a din $stare$ = DETALII din revenirea 20270130a (9 funcții S6)')
  const S80 = nume(listaIn(MIGS[NUME_S6], 'v_straine')[0]), S9 = nume(listaIn(REV_S6C, 'v_proprii')[0]), L89 = [...S80, ...S9]
  const liste = [...listaIn(MIG, 'v_straine'), ...listaIn(REV, 'v_straine')].map(nume)
  ok(S80.length === 80 && S9.length === 9 && liste.length === 3 && liste.every(l => JSON.stringify([...l].sort()) === JSON.stringify([...L89].sort())) && TINTE.every(([f]) => L89.includes(f)),
    'v_straine (migrare $stare$ / $post$, revenire) = cele 80 din 20270129a + cele 9 S6 (v_proprii din revenirea 20270130a); cele 15 ținte sunt printre ele')
  ok(!/FUNCTION public\.fn_ctc_doc_sursa_garda|TRIGGER trg_ctc_doc_sursa_garda|trg_ctc_doc_sursa_garda'/.test(MIG) && !/fn_ctc_doc_sursa_garda|trg_ctc_doc_sursa_garda/.test(REV.replace(/^--.*$/gm, '').replace(/'fn_ctc_doc_sursa_garda',/g, ''))
    && !TINTE.some(([f]) => f === 'fn_ctc_doc_sursa_garda') && !/fn_ctc_doc_sursa_garda/.test(citeste(F_OBIECTE)) && !/fn_ctc_doc_sursa_garda/.test(citeste(F_PREVIEW)),
    'garda surselor (fn_ctc_doc_sursa_garda / trg_ctc_doc_sursa_garda) neatinsă: nici în migrare, revenire, lista obiectelor, preview (varianta B)')
  const amp = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  ok(amp.fn_ctc_drept === md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_drept'))) && amp.fn_ctc_carte_drept === md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_carte_drept')))
    && amp.fn_executie_proiect_permis === md5(corp(bloc(SCHELET_S0B, 'fn_executie_proiect_permis'))) && Object.keys(amp).length === 3,
    '$stare$ cere EXACT corpurile fn_ctc_drept / fn_ctc_carte_drept (S0a) și fn_executie_proiect_permis (scheletul 20261209a)')
}

console.log('2. aplicarea prin runner + dry-run')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const fara = await dry(db)
  ok(!fara.ok && /t_regresie FAIL/.test(fara.eroare || ''), 'dry-run pe baza fără 20270130b = eșec (t_regresie): ' + (fara.eroare || 'TRECE').slice(0, 90))
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270130b: starea de pornire OK/.test(n)) && a.note.some(n => /^20270130b: sfarsit la \d+ ms/.test(n)), 'aplicarea prin runner (L15 v2, 15000)' + (a.ok ? '' : ': ' + a.eroare))
  const det = Object.fromEntries((await db.query(DETALIU)).rows.map(r => [r.nume, r.d]))
  const d0 = Object.fromEntries(JSON.parse(s0).fn.map(r => [r.nume, r.d]))
  const schimbate = Object.keys(det).filter(f => JSON.stringify(det[f]) !== JSON.stringify(d0[f]))
  ok(Object.keys(det).length === Object.keys(d0).length && Object.keys(d0).length >= 82 && JSON.stringify(schimbate.sort()) === JSON.stringify(TINTE.map(t => t[0]).sort())
    && schimbate.every(f => Object.keys(det[f]).every(k => k === 'corp_md5' || det[f][k] === d0[f][k])) && d0.fn_ctc_doc_sursa_garda !== undefined && JSON.stringify(det.fn_ctc_doc_sursa_garda) === JSON.stringify(d0.fn_ctc_doc_sursa_garda),
    `după aplicare: aceleași funcții fn_ctc_ (${Object.keys(det).length}), schimbate EXACT cele 15 (garda surselor neschimbată), doar corpul (proprietar, drepturi, DEFINER, calea, comentariul neschimbate; ${schimbate.length})`)
  const s1 = JSON.parse(await stare(db)), s0j = JSON.parse(s0)
  ok(s1.tg === s0j.tg && s1.pol === s0j.pol && s1.rel === s0j.rel, 'trigger-ele, politicile și drepturile pe tabelele ctc_ neschimbate')
  const d = await dry(db)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas` + (d.eroare ? ': ' + d.eroare : '') + (d.lipsa.length ? ' lipsă ' + d.lipsa.join(',') : ''))
  // owner (nerestrâns prin definiție): lucrează pe ambele proiecte ca azi
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false);`)
  const o1 = await ca(db, 'OWNER', `SELECT (public.fn_ctc_config_noua(1, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz'), ${SETARI}, 'owner')).id`, { proba: true })
  const o2 = await ca(db, 'OWNER', `SELECT (public.fn_ctc_pccvi_rand_salveaza(2, '1.1', 'alta', 'owner', false, NULL, 'confirmat')).id`, { proba: true })
  const r1 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_pccvi_rand_salveaza(1, '1.1', 'alta', 'rs', false, NULL, 'confirmat')).id`, { proba: true })
  const r2 = await ca(db, 'RESTRANS', `SELECT (public.fn_ctc_pccvi_rand_salveaza(2, '1.1', 'alta', 'rs', false, NULL, 'confirmat')).id`, { proba: true })
  ok(o1.rows && o2.rows && r1.code === '42501' && r2.rows, `owner pe A și B = ca azi; RESTRANS: A = 42501, B = ca azi (${o1.code || 'ok'} / ${o2.code || 'ok'} / ${r1.code} / ${r2.code || 'ok'})`)
  const re = await livreaza(db, MIG)
  ok(!re.ok && /20270130b: starea nu e cea asteptata/.test(re.eroare), 'reaplicarea = refuz (corpurile nu mai sunt cele aplicate): ' + (re.eroare || 'APLICAT').slice(0, 110))
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270130b: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: EXACT cele 15 funcții, „schimbat”, nimic altceva
  const asteptat = TINTE.map(([f]) => f).sort()
  const fn = revizuit.filter(x => x.startsWith('functie\t'))
  ok(fn.length === 15 && revizuit.length === 15 && fn.every(x => /\tschimbat$/.test(x)) && JSON.stringify(fn.map(x => x.split('\t')[1].match(/public\.(fn_\w+)\(/)[1]).sort()) === JSON.stringify(asteptat),
    `lista revizuită: EXACT cele 15 funcții, toate „schimbat”, nimic altceva (${revizuit.length})`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/fn_ctc_pccvi_confirma/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără confirmarea PCCVI = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  await b.close()
}

console.log('4. refuzurile migrării și ale revenirii; aplicare → revenire → reaplicare')
const refuzMig = async (eticheta, pregatire, re, o = {}) => {
  const db = await bazaNoua(o)
  try {
    if (pregatire) await db.exec(pregatire)
    const s = await stare(db)
    const r = await livreaza(db, MIG)
    ok(!r.ok && re.test(r.eroare) && await stare(db) === s, `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  } finally { await db.close() }
}
await refuzMig('S4a (o funcție fn_ctc_ în plus) aplicată înainte', `CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{}'::jsonb $f$;`, /functii fn_ctc_ necunoscute.*fn_ctc_pvla_optiuni/)
await refuzMig('20270130a lipsă', null, /starea nu e cea asteptata \(fn_ctc_subtraversari_planse_valide|starea nu e cea asteptata/, { s6c: false })
await refuzMig('20270130a schimbată (corpul anulării S6)', `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`, /starea nu e cea asteptata \(fn_ctc_subtraversare_anuleaza\)/)
await refuzMig('corpul S0a al confirmării schimbat (altă stare decât cea aplicată)', `CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_confirma(p_carte bigint, p_observatii text) RETURNS public.ctc_pccvi_confirmari LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`, /starea nu e cea asteptata \(fn_ctc_pccvi_confirma\): corp_md5/)
await refuzMig('drepturile unei funcții S0b schimbate (EXECUTE pentru anon)', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text) TO anon;', /starea nu e cea asteptata \(fn_ctc_registru_scan\): acl/)
await refuzMig('funcția de acces a Execuției schimbată', `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;`, /fn_executie_proiect_permis lipsesc sau nu au amprentele livrate/)
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  const s1 = await stare(db)
  ok(a.ok, 'aplicare pentru revenire')
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && await stare(db) === s1, 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { plafon: 15000 })).ok && await stare(db) === s1, 'revenirea cu plafonul 15000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  await db.exec(`CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{}'::jsonb $f$;`)
  const vS4 = await revino(db)
  ok(!vS4.ok && /functii fn_ctc_ necunoscute .*fn_ctc_pvla_optiuni/.test(vS4.eroare), 'revenirea cu S4a (o funcție fn_ctc_ în plus) aplicată = refuz (se revine întâi 20270131a): ' + (vS4.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.fn_ctc_pvla_optiuni()')
  const v = await revino(db)
  ok(v.ok && await stare(db) === s0 && v.note.some(n => /corpurile 20270122a \/ 20270123a repuse \(15 functii\)/.test(n)),
    'revenirea: starea 20270130a EXACT (cele 89 de funcții: corpuri, drepturi, comentarii; trigger-e, politici, drepturi pe tabele)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea din 20270130b/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && await stare(db) === s1, 're-aplicarea după revenire = aceeași stare' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  // revenirea refuză un corp schimbat după migrare
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa(p_cheie uuid, p_document bigint, p_rol text, p_employee integer, p_extern text, p_data date) RETURNS public.ctc_registru_semnaturi LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`)
  const s3 = await stare(db)
  const v3 = await revino(db)
  ok(!v3.ok && /starea nu e cea din 20270130b \(fn_ctc_registru_bifa\): corp_md5/.test(v3.eroare) && await stare(db) === s3, 'revenirea cu un corp schimbat după migrare = refuz, nimic schimbat: ' + (v3.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}

console.log('5. acces luat ÎN TIMPUL cererii (injecție pe funcția de acces, doar în probă) + mutanți')
// funcția de acces cu numărătoare: „da” (regula reală) la primele test.limita apeluri, „nu” după; test.n = câte apeluri au fost
const INJECTIE = `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer := coalesce(nullif(current_setting('test.n', true), ''), '0')::integer + 1;
BEGIN
  PERFORM set_config('test.n', n::text, false);
  IF n > coalesce(nullif(current_setting('test.limita', true), ''), '1000000')::integer
     AND (nullif(current_setting('test.proiect', true), '') IS NULL OR p_proiect = current_setting('test.proiect')::bigint) THEN RETURN false; END IF;
  RETURN p_scriere IS NOT NULL AND (public.fn_executie_acces_nerestrans() OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))));
END $f$;`
// fixturile pe cartea B (proiectul 2, al contului RESTRANS), scrise de EDITOR (nerestrâns)
const ED = sql => `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
const PREG = [
  `SELECT public.fn_ctc_config_noua(2, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz'), ${SETARI}, 'x')`,
  `SELECT public.fn_ctc_unitate_adauga(2, 'robinet', 'R1', 'robinet', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL)`,
  `SELECT public.fn_ctc_pccvi_rand_salveaza(2, '1.1', 'alta', 'rand', false, NULL, 'confirmat')`,
  ...[1, 2, 3, 4, 5].map(() => `SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 2, 'p2_pvla', NULL, NULL, NULL, true)`),
  `SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 2, 'p2_pvla', NULL, NULL, NULL, false)`,
  `SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), (SELECT min(id) FROM public.ctc_registru_documente WHERE carte_id = 2), 'rte', NULL, 'Ext', current_date)`,
  `SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), d.id, r, NULL, 'Ext ' || r, current_date) FROM public.ctc_registru_documente d, unnest(d.roluri_cerute) r WHERE d.id = (SELECT min(id) + 4 FROM public.ctc_registru_documente WHERE carte_id = 2)`,
  `SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), 2, 'conducta', 'A', 'istorica')`,
].map(ED).join('\n') + `
INSERT INTO storage.objects (bucket_id, name) SELECT 'ctc-documente', 'registru/2/' || id || '/scan.pdf' FROM public.ctc_registru_documente WHERE carte_id = 2;
` + ED(`SELECT public.fn_ctc_registru_scan(gen_random_uuid(), d.id, 'registru/2/' || d.id || '/scan.pdf') FROM public.ctc_registru_documente d WHERE d.id = (SELECT min(id) + 4 FROM public.ctc_registru_documente WHERE carte_id = 2)`)
  + ED(`SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 2, 'p2_pvla', NULL, NULL, NULL, true)`)
  + ED(`SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), d.id, r, NULL, 'Ext ' || r, current_date) FROM public.ctc_registru_documente d, unnest(d.roluri_cerute) r WHERE d.id = (SELECT max(id) FROM public.ctc_registru_documente WHERE carte_id = 2)`)
  + `INSERT INTO storage.objects (bucket_id, name) SELECT 'ctc-documente', 'registru/2/' || max(id) || '/scan.pdf' FROM public.ctc_registru_documente WHERE carte_id = 2;`
  + ED(`SELECT public.fn_ctc_registru_scan(gen_random_uuid(), d.id, 'registru/2/' || d.id || '/scan.pdf') FROM public.ctc_registru_documente d WHERE d.id = (SELECT max(id) FROM public.ctc_registru_documente WHERE carte_id = 2)`)
  + ED(`SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), (SELECT max(id) FROM public.ctc_registru_documente WHERE carte_id = 2), 'semnat')`)
// documentele lui B: d[0] tiparit cu bifa rte, d[1] tiparit, d[2] tiparit, d[3] tiparit, d[4] tiparit cu toate bifele + scan, d[5] ciorna, d[6] semnat
const DOC = i => `(SELECT id FROM public.ctc_registru_documente WHERE carte_id = 2 ORDER BY id OFFSET ${i} LIMIT 1)`
// apelurile RESTRANS pe B care reușesc fără injecție (sql cu %K% = cheia); verificarea de la început = apelul 1 al funcției de acces, cea finală = apelul 2
const APEL = {
  fn_ctc_config_noua: `SELECT (public.fn_ctc_config_noua(2, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz'), '${JSON.stringify({ ...SETARI_JSON, volume: ['conducta', 'constructii'] })}'::jsonb, 'rs')).id`,
  fn_ctc_unitate_adauga: `SELECT (public.fn_ctc_unitate_adauga(2, 'robinet', 'R2', 'robinet rs', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL)).id`,
  fn_ctc_unitate_retrage: `SELECT (public.fn_ctc_unitate_retrage((SELECT min(id) FROM public.ctc_carte_unitati WHERE carte_id = 2), 'rs')).id`,
  fn_ctc_pccvi_rand_salveaza: `SELECT (public.fn_ctc_pccvi_rand_salveaza(2, '1.2', 'alta', 'rs', false, NULL, 'confirmat')).id`,
  fn_ctc_pccvi_confirma: `SELECT (public.fn_ctc_pccvi_confirma(2, 'rs')).carte_id`,
  fn_ctc_registru_emite: `SELECT (public.fn_ctc_registru_emite(%K%, 2, 'p2_pvla', NULL, NULL, NULL, false)).id`,
  fn_ctc_registru_tipareste: `SELECT (public.fn_ctc_registru_tipareste(%K%, ${DOC(5)})).id`,
  fn_ctc_registru_versiune_noua: `SELECT (public.fn_ctc_registru_versiune_noua(%K%, ${DOC(1)}, 'rs')).id`,
  fn_ctc_registru_anuleaza: `SELECT (public.fn_ctc_registru_anuleaza(%K%, ${DOC(2)}, 'rs')).id`,
  fn_ctc_registru_scan: `SELECT (public.fn_ctc_registru_scan(%K%, ${DOC(3)}, 'registru/2/' || ${DOC(3)} || '/scan.pdf')).id`,
  fn_ctc_registru_avanseaza: `SELECT (public.fn_ctc_registru_avanseaza(%K%, ${DOC(4)}, 'semnat')).id`,
  fn_ctc_registru_bifa: `SELECT (public.fn_ctc_registru_bifa(%K%, ${DOC(0)}, 'ctc', NULL, 'rs', current_date)).id`,
  fn_ctc_registru_bifa_retrage: `SELECT (public.fn_ctc_registru_bifa_retrage(%K%, (SELECT min(id) FROM public.ctc_registru_semnaturi WHERE carte_id = 2), 'rs')).id`,
  fn_ctc_registru_serie_istorica: `SELECT (public.fn_ctc_registru_serie_istorica(%K%, 2, 'conducta', 'B', 'rs')).id`,
  fn_ctc_registru_import_istoric: `SELECT (public.fn_ctc_registru_import_istoric(%K%, (SELECT min(id) FROM public.ctc_registru_serii WHERE carte_id = 2 AND istorica), 'p2_pvla', NULL, NULL, 'A 1', 'A1')).id`,
}
const cuCheie = (sql, k) => sql.replace('%K%', `'${k}'::uuid`)
// proba pe o bază (migrarea dată, injecția pusă): pentru fiecare funcție — martor (fără limită) = ok; limita 1 (doar verificarea de la început trece) = 42501;
// cu cheie: cererea făcută (fără limită, COMMIT), reîncercarea cu limita 1 = 42501
async function injectie (text, doar = null) {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return { aplicare: a.eroare }
    await db.exec(PREG)
    await db.exec(INJECTIE)
    const rez = {}
    for (const [fn, , , cheie, post] of TINTE) {
      if (doar && !doar.includes(fn)) continue
      const k = globalThis.crypto.randomUUID()
      const lim = async (l, sql, o) => { await db.exec(`SELECT set_config('test.n', '0', false), set_config('test.limita', '${l}', false)`); return ca(db, 'RESTRANS', sql, o) }
      const sql = cuCheie(APEL[fn], k)
      const martor = await lim(1000000, sql, { proba: true })
      const r = { martor: martor.code || 'ok', martorMsg: martor.message }
      r.post = (await lim(fn === 'fn_ctc_unitate_retrage' ? 2 : 1, cuCheie(APEL[fn], globalThis.crypto.randomUUID()), { proba: true })).code || 'ok'
      r.pre = (await lim(0, cuCheie(APEL[fn], globalThis.crypto.randomUUID()), { proba: true })).code || 'ok'
      if (cheie) {
        const facut = await lim(1000000, sql)
        r.facut = facut.code || 'ok'
        r.retry = (await lim(1, sql, { proba: true })).code || 'ok'
        r.retryOk = (await lim(1000000, sql, { proba: true })).code || 'ok'
      }
      rez[fn] = r
    }
    return { rez }
  } finally { await db.close() }
}
const injOk = (fn, r, cheie) => r && r.martor === 'ok' && r.post === '42501' && r.pre === '42501' && (!cheie || (r.facut === 'ok' && r.retry === '42501' && r.retryOk === 'ok'))
{
  const { rez, aplicare } = await injectie(MIG)
  ok(!aplicare, 'baza injecției: migrarea aplicată' + (aplicare ? ': ' + aplicare : ''))
  for (const [fn, , , cheie, post] of TINTE) {
    const r = (rez || {})[fn]
    ok(injOk(fn, r, cheie), `${fn}: martor ok; acces luat de la început = 42501; acces luat după verificarea de la început (înaintea rezultatului) = 42501, tot anulat${cheie ? '; acces luat înaintea reîncercării = 42501, accesul repus = același rezultat' : ''} ${String(JSON.stringify(r)).slice(0, 160)}`)
  }
}
// mutanți: fiecare bloc FINAL / RETRY scos → injecția trebuie să-l prindă (fără postcondiții: md5-ul s-ar schimba)
const scoateBloc = (fn, inceput, toate = false) => {
  const b = bloc(MIG, fn)
  let L = b.split('\n'), i
  do {
    i = L.findIndex(l => l.startsWith('  -- >>> 20270130b: ' + inceput))
    if (i < 0) break
    const j = L.findIndex((l, n) => n > i && l === '  -- <<< 20270130b')
    L = L.slice(0, i).concat(L.slice(j + 1))
  } while (toate)
  return [[b, L.join('\n')]]
}
for (const [fn, , , cheie, post] of TINTE.filter(t => t[4] || t[3])) {
  for (const [tip, inceput] of [...(post ? [['FINAL', 'înaintea rezultatului']] : []), ...(cheie ? [['RETRY', 'reîncercare']] : [])]) {
    let text
    try { text = FARA_POST(aplica(MIG, scoateBloc(fn, inceput, true))) } catch (e) { ok(false, `${fn} fără ${tip}: mutantul nu se construiește (${e.message.slice(0, 100)})`); continue }
    const { rez, aplicare } = await injectie(text, [fn])
    const r = (rez || {})[fn]
    const prins = tip === 'FINAL' ? r && r.martor === 'ok' && r.post !== '42501' : r && r.martor === 'ok' && r.retry !== '42501'
    ok(!aplicare && prins, `mutant ${fn} fără ${tip}: prins de injecție (${aplicare ? 'aplicare: ' + aplicare.slice(0, 80) : String(JSON.stringify(r)).slice(0, 120)})`)
  }
}
// mutanți PRE scoși: dry-run-ul (oracolul / parametrii invalizi / cheia altui cont) îi prinde acolo unde se văd din afară
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    const d = await dry(db)
    return d.ok ? [] : ['dry: ' + (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 160)]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
// fără PRE nu se vede din afară acolo unde nu există nicio validare / cheie înaintea lock-ului (FINAL refuză oricum, nimic scris): unitate_adauga,
// pccvi_rand_salveaza, unitate_retrage (aici INCEPUT acoperă) — PRE = fără lock pe cartea altui proiect; corpul e cerut exact de postcondiție
const PRE_NEVAZUT = ['fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza']
// INCEPUT-ul retragerii unității scos: motivul invalid trece înaintea accesului (22023 în loc de 42501), dry-run-ul îl prinde (review r1 P2)
{
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, scoateBloc('fn_ctc_unitate_retrage', 'la început')))) } catch (e) { ab = ['harness: ' + e.message] }
  ok(ab.length > 0 && !ab[0].startsWith('aplicare') && !ab[0].startsWith('harness'), `mutant fn_ctc_unitate_retrage fără INCEPUT: prins de dry-run (${(ab[0] || 'NU a picat').slice(0, 140)})`)
}
for (const [fn] of TINTE.filter(t => !PRE_NEVAZUT.includes(t[0]))) {
  const inceput = 'accesul la proiectul'
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, scoateBloc(fn, inceput)))) } catch (e) { ok(false, `${fn} fără PRE: ${e.message.slice(0, 100)}`); continue }
  ok(ab.length > 0 && !ab[0].startsWith('aplicare'), `mutant ${fn} fără PRE: prins de dry-run (${(ab[0] || 'NU a picat').slice(0, 140)})`)
}
// r6 P1 (pe clasă): ÎNCADRAREA scoasă (ambele blocuri) → răspunsul diferențiat de după lock iese la un cont căruia i s-a luat accesul; dry-run-ul
// (t_in_timpul, partea 1: martor + injecție pe fiecare funcție) trebuie să-l prindă pe FIECARE din cele 15
for (const [fn] of TINTE) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, scoateBloc(fn, 'ÎNCADRARE', true)))) } catch (e) { ok(false, `${fn} fără ÎNCADRARE: ${e.message.slice(0, 100)}`); continue }
  ok(ab.length > 0 && !ab[0].startsWith('aplicare') && /t_in_timpul FAIL/.test(ab[0]), `mutant ${fn} fără ÎNCADRARE: prins de dry-run (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [eticheta, inl, re] of [
  ['S1 confirmarea fără PRE (corpul diferă de cel generat)', scoateBloc('fn_ctc_pccvi_confirma', 'accesul la proiectul'), /postconditie: functia fn_ctc_pccvi_confirma \(corp_md5/],
  ['S2 emiterea SECURITY INVOKER', [["RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint; v_cfg", "RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint; v_cfg"]], /postconditie: functia fn_ctc_registru_emite \(definer/],
  ['S3 EXECUTE pentru anon pe scan', [['-- ─── 3. Postcondiții', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text) TO anon;\n-- ─── 3. Postcondiții']], /postconditie: functia fn_ctc_registru_scan \(acl/],
  ['S4 o funcție fn_ctc_ nouă', [['-- ─── 3. Postcondiții', 'CREATE FUNCTION public.fn_ctc_zz() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;\n-- ─── 3. Postcondiții']], /postconditie: \d+ functii fn_ctc_ \(asteptat \d+, ca inainte/],
  ['S5 calea de căutare a scanării schimbată', [["CREATE OR REPLACE FUNCTION public.fn_ctc_registru_scan(p_cheie uuid, p_document bigint, p_cale text) RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$", "CREATE OR REPLACE FUNCTION public.fn_ctc_registru_scan(p_cheie uuid, p_document bigint, p_cale text) RETURNS public.ctc_registru_documente\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_temp, public AS $f$"]], /postconditie: functia fn_ctc_registru_scan \(config/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: true, eroare: 'mutant: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && await stare(db) === s, `${eticheta}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${await stare(db)}` } finally { await db.close() }
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  confirmaSchimbat: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_confirma(p_carte bigint, p_observatii text) RETURNS public.ctc_pccvi_confirmari LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return livreaza(db, t) },
  strain: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{}'::jsonb $f$;`); return livreaza(db, t) },
  permis: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;`); return livreaza(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa(p_cheie uuid, p_document bigint, p_rol text, p_employee integer, p_extern text, p_data date) RETURNS public.ctc_registru_semnaturi LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return revino(db, t) },
  revStrain: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{}'::jsonb $f$;`); return revino(db, t) },
}
for (const [eticheta, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270130b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără corp_md5 în starea de pornire', 'mig', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130b: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130b: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;"]], 'confirmaSchimbat'],
  ['P3 migrare: fără inventarul celor 89', 'mig', [["    RAISE EXCEPTION '20270130b: functii fn_ctc_ necunoscute (in afara celor 80 din 20270129a si a celor 9 S6 de dupa 20270130a): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'strain'],
  ['P4 migrare: fără amprenta funcției de acces', 'mig', [["    RAISE EXCEPTION '20270130b: fn_ctc_drept / fn_ctc_carte_drept / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; nimic schimbat';", '    NULL;']], 'permis'],
  ['R1 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130b revenire: starea nu e cea din 20270130b (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130b revenire: starea nu e cea din 20270130b (%): %; nimic schimbat', r.nume, v_rau;"]], 'revCorp'],
  ['R2 revenire: fără inventarul celor 89 (S4a aplicată)', 'rev', [["    RAISE EXCEPTION '20270130b revenire: functii fn_ctc_ necunoscute (in afara celor 89; 20270131a aplicata se revine intai): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'revStrain'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${eticheta} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log('6. poarta E2 REALĂ a Izometriei cu cele 15 funcții de după 20270130b')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const vechi = TINTE.map(([fn, mig]) => bloc(MIGS[mig], fn)), noi = TINTE.map(([fn]) => bloc(MIG, fn))
  ok(vechi.every(Boolean) && noi.every(Boolean) && noi.length === 15, `funcțiile extrase: 15 vechi, 15 noi`)
  const TIPURI = ['ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_serii']
    .map(t => `CREATE TABLE IF NOT EXISTS public.${t} (id bigint);`).join(' ')
  const { db } = await construiestePortiReale(PGlite, ROOT, TIPURI)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4',
    'fn_izo_porti_e4b_definitii:porti_e4b'].map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  await db.exec('SET check_function_bodies = off')
  for (const f of vechi) await db.exec(f.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION '))
  await db.exec(STAMPEAZA)
  ok((await lipsa()).length === 0, 'fixture-ul porților reale cu cele 15 funcții vechi: verde')
  const stInainte = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  for (const f of noi) await db.exec(f)
  const dupa = await lipsa()
  ok(dupa.length === 0, 'poarta E2 REALĂ rămâne verde cu cele 15 funcții de după 20270130b FĂRĂ reștampilare: ' + JSON.stringify(dupa).slice(0, 200))
  await db.exec(STAMPEAZA)
  const stDupa = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  ok(stDupa === stInainte, 'ștampilele recalculate cu funcțiile noi = cele de dinainte (20270130b nu atinge nimic amprentat)')
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
