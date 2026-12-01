// Proba LOCALĂ a migrării 20270122a (CTC S0a: scheletul cărții tehnice — profil, configurație, unități, PCCVI) pe PGlite — NU atinge nicio bază reală.
// Baza: schema falsă supabase/tests/20270122a_ctc_carte_schelet_schelet.sql (rolurile Supabase, auth.uid(), tabelele citite, blocul VERBATIM al
//   tabelelor CTC din 20260930h și predicatul 20261222b). Migrarea rulează ca runnerul: plafonul 5000 (sesiune) + marcajele prologului + PAȘII REALI
//   L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin din scripts/livrare_mesaj.sh); revenirea cu plafonul 2000, fără amprenta globală.
// 0. Validatorul runnerului (scripts/livrare_validator.py): migrarea cu 5000, revenirea cu 2000; altfel refuz.
// 1. Scheletul reproduce VERBATIM blocurile 20260930h (secțiunile 1–6) și 20261222b (predicatul); detaliul funcțiilor din revenire (corp_md5 etc.)
//    = calculat din baza cu migrarea aplicată (--scrie-detalii îl rescrie în revenire).
// 2. Comportamentul = dry-run-ul de pe clonă (supabase/tests/20270122a_ctc_carte_schelet_dryrun.sql: 4 blocuri + TOTUL OK, ROLLBACK, nimic rămas)
//    + paritatea dreptului la citire cu fn_ctc_autorizatii_drept pe o matrice de conturi (owner, ctc viewer / editor / admin, ctc.carti, ctc_x, nimic, anon).
// 2b. Fixtura dry-run-ului pe constrângerile PRODUCȚIEI: scheletul = lista scrisă de mână din dumpul clonei (constrângeri + NOT NULL pe tabelele fixturii);
//    fixtura veche (9d786722) pică pe user_module_access_module_fk ca pe clonă; fiecare reparație scoasă pe rând pică pe constrângerea ei.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv; livrarea aprobată trece; GLOBAL
//    greșit / manifest incomplet = refuzul RUNNERULUI.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; apply → revenire → re-apply; revenirea refuză cu date de proiect / derivă.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul trebuie să-i prindă), structurali (postcondițiile îi prind), pe gărzile de stare
//    ale migrării și pe revenire (același scenariu dă alt rezultat).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_ctc_carte_schelet_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat; --scrie-detalii rescrie detaliul funcțiilor din revenire)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 's0_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270122a_ctc_carte_schelet', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const DRY = citeste(F_DRY), SCHELET = citeste(F_SCHELET)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, CONC = citeste(F_CONC)
const M0930 = citeste('supabase/migrations/20260930h_ctc_carti_tehnice_f1.sql'), M22B = citeste('supabase/migrations/20261222b_ctc_autorizatii_citire.sql')
// felia S2b (20270121a), APLICATĂ pe producție înaintea S0a (01.12.2026): scheletul o conține verbatim (§1–2); S0a o cere și o exclude EXACT, după nume
const M21A = citeste('supabase/migrations/20270121a_izometrie_ndt_drept_ctc.sql')
// funcțiile fn_ctc_ străine, EXACT după nume (aceeași listă ca v_straine din migrare / revenire)
const STRAINE = ['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
  'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage']
const STRAINE_SQL = `ARRAY[${STRAINE.map(n => `'${n}'`).join(', ')}]`
// versiunea 20270122a dinaintea alinierii la S2b (head r5 al PR-BD #1242): pe producția de azi pică în $post$ (fn_ctc_responsabil_* cheamă _hr_azi())
const HEAD_VECHI = '24b0305375e105286a9b914c50d5d7e1240743bc'
// fixtura dry-run-ului de dinaintea alinierii la constrângerile producției (head r6 al PR-BD #1242): pe clonă a picat pe user_module_access_module_fk
const HEAD_DRY_VECHI = '9d78672200a42f50031972c11b5c0d930671b304'
const dinGit = rel => execFileSync('git', ['-C', ROOT, 'show', `${HEAD_VECHI}:${rel}`], { encoding: 'utf8', maxBuffer: 1 << 26 }).replace(/\r/g, '')
// scoaterea feliei S2b dintr-o bază (pentru „S2b lipsă”): funcțiile, apoi rubrica
const SCOATE_S2B = `DROP FUNCTION public.fn_sud_drept_buletine(bigint); DROP FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text);
  DROP FUNCTION public.fn_ctc_responsabil_retrage(bigint, text); DROP TABLE public.ctc_responsabili;`

let esec = 0
const ok = (cond, msg) => { if (cond) console.log('  OK  ' + msg); else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { if (!t.includes(din)) throw new Error('mutantul nu găsește textul: ' + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}
// postcondițiile scoase (mutanții comportamentali; și calculul detaliilor / seed-ului înaintea completării constantelor)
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
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-0000-0000-0000000000a1', VIEWER: '00000000-0000-0000-0000-0000000000a2', EDITOR: '00000000-0000-0000-0000-0000000000a3',
  ADMIN: '00000000-0000-0000-0000-0000000000a4', SUB: '00000000-0000-0000-0000-0000000000a5', CTCX: '00000000-0000-0000-0000-0000000000a6',
  NIMIC: '00000000-0000-0000-0000-0000000000a7', VECHI: '00000000-0000-0000-0000-0000000000a8',
}
// conturile probei: și contul „vechi” (doar steagul can_access_ctc din 20260930h, fără modul) — NU are drept pe schelet (declarat în migrare);
// auth.users are rândurile conturilor (ctc_carti.created_by DEFAULT auth.uid() REFERENCES auth.users)
// (constrângerile producției din schelet: profiles.id → auth.users, rolul explicit, modulele în app_modules — 'ctc.carti' / 'ctc_x' sunt sintetice —, cod_intern).
// Contul CTCX are 'ctc_x' (NU 'ctcx'): 'ctcx' lipsește din app_modules, ca pe producție, ca fixtura dry-run-ului să-l înregistreze singură (secțiunea 2b).
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.ADMIN}'), ('${U.SUB}'), ('${U.CTCX}'), ('${U.NIMIC}'), ('${U.VECHI}');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false), ('${U.VIEWER}', 'VIEWER', 'teren', false, false),
  ('${U.EDITOR}', 'EDITOR', 'teren', false, true), ('${U.ADMIN}', 'ADMIN', 'teren', false, false), ('${U.SUB}', 'SUB', 'teren', false, false), ('${U.CTCX}', 'CTCX', 'teren', false, false),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false), ('${U.VECHI}', 'VECHI', 'teren', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active) VALUES ('ctc.carti', 'ctc', 'CTC cărți (sintetic)', true), ('ctc_x', NULL, 'CTC_X (sintetic)', true);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.ADMIN}', 'ctc', 'admin'), ('${U.SUB}', 'ctc.carti', 'editor'), ('${U.CTCX}', 'ctc_x', 'admin'), ('${U.NIMIC}', 'executie', 'admin');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar) VALUES ('PA', 'Proiect A', 'Transgaz'), ('PB', 'Proiect B', 'Transgaz');
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (1, 'T2', 12500, 20000), (2, 'T9', 0, 1000);
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
-- rubrica S2b nu e goală (ca pe producție: 2 rânduri reale, aici sintetice): S0a și revenirea ei nu le ating
INSERT INTO public.employees (name) VALUES ('RESPONSABIL A'), ('RESPONSABIL B');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (1, DATE '2026-12-01', 'rubrica', '${U.OWNER}'), (2, DATE '2026-12-01', '', '${U.OWNER}');`
// amprenta feliei S2b în bază: corpurile + drepturile celor 3 funcții, forma și rândurile rubricii (S0a și revenirea ei nu o schimbă)
const amprentaS2b = async db => (await db.query(`SELECT
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || coalesce(p.proacl::text, '-'), '; ' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_sud_drept_buletine', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage')) AS functii,
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
       WHERE a.attrelid = 'public.ctc_responsabili'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
    (SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY r.id)::text) FROM public.ctc_responsabili r) AS randuri,
    (SELECT count(*)::int FROM public.ctc_responsabili) AS n`)).rows[0]

async function livreazaSimplu(db, nume, text, plafon) {
  await db.exec(`SET transaction_timeout = ${plafon}`)
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);
      SELECT set_config('gazpet.plafon_tranzactie', '${plafon}:' || txid_current(), true);\n${text}\nCOMMIT;`)
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } throw e } finally { await db.exec('RESET transaction_timeout') }
}
// s2b: false = baza de dinaintea lui 20270121a (felia S2b scoasă după fixturi)
async function bazaNoua({ date = true, s2b = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET)
  if (date) await db.exec(DATE)
  if (!s2b) await db.exec(SCOATE_S2B)
  return db
}
// Livrarea migrării ca runnerul (tiparul 20270111a): plafonul de sesiune ÎNAINTE de BEGIN, marcajele prologului, pasul „înainte” REAL
// (aprobat sau „-”), opțional pasul „după” (manifest „-” = generatorul de manifest) și instrucțiunea finală.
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

// starea obiectelor (pentru „nimic schimbat”)
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v')
       AND (relname LIKE 'ctc\\_profil%' OR relname LIKE 'ctc\\_carte\\_%' OR relname LIKE 'ctc\\_pccvi%' OR relname = 'v_ctc_carte_schelet')) AS relatii,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS functii,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY (${STRAINE_SQL})) AS straine,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\\_ctc\\_%') AS triggere,
    (SELECT count(*)::int FROM pg_policy WHERE polname LIKE 'ctc\\_profil%' OR polname LIKE 'ctc\\_carte\\_%' OR polname LIKE 'ctc\\_pccvi%') AS politici,
    (SELECT count(*)::int FROM public.ctc_carti) AS carti,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal) AS tg_carti`)).rows[0]
const eVeche = s => s.relatii === null && s.functii === null && s.triggere === null && s.politici === 0 && s.tg_carti === 'ctc_carti_updated_at'
// 7 tabele + view; 21 funcții; 11 trigger-e trg_ctc_ (10 pe tabelele noi + 1 pe ctc_carti); 7 politici
const NUMAR = { relatii: 8, functii: 21, triggere: 11, politici: 7 }
const eNoua = s => s.relatii && s.relatii.split(',').length === NUMAR.relatii && s.functii && s.functii.split(',').length === NUMAR.functii
  && s.triggere && s.triggere.split(',').length === NUMAR.triggere && s.politici === NUMAR.politici && s.tg_carti === 'ctc_carti_updated_at,trg_ctc_carti_proiect_inghetat'

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('ROLLBACK'); return { rows: r.rows, fields: r.fields.map(f => f.name) } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
// dry-run-ul de pe clonă, ca oracol de comportament: 4 blocuri + TOTUL OK, apoi nimic rămas
const BLOCURI_DRY = ['t_drept OK', 't_config OK', 't_unitati OK', 't_pccvi OK', 'TOTUL OK']
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(`SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c,
      (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_carte_unitati)::int AS u, (SELECT count(*) FROM public.ctc_pccvi_randuri)::int AS r`)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(`SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c,
      (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_carte_unitati)::int AS u, (SELECT count(*) FROM public.ctc_pccvi_randuri)::int AS r`)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270122a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note, ramase: JSON.stringify(inainte.rows[0]) !== JSON.stringify(dupa.rows[0]) }
}
// paritatea dreptului la citire cu predicatul 20261222b, pe matricea de conturi (scrisă de mână, L25)
const ASTEPTAT_DREPT = { OWNER: [true, true], VIEWER: [true, false], EDITOR: [true, true], ADMIN: [true, true], SUB: [true, true], CTCX: [false, false], NIMIC: [false, false], VECHI: [false, false] }
async function paritateDrept(db) {
  const ab = []
  for (const [cont, [cit, scr]] of Object.entries(ASTEPTAT_DREPT)) {
    await db.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
    const r = (await db.query(`SELECT public.fn_ctc_drept(false) AS c, public.fn_ctc_drept(true) AS s, public.fn_ctc_autorizatii_drept() AS a, public.fn_ctc_drept(NULL) AS n`)).rows[0]
    await db.exec('ROLLBACK')
    if (r.c !== cit || r.s !== scr || r.a !== cit || r.n !== false) ab.push(`${cont}: citire ${r.c} (aștepta ${cit}), scriere ${r.s} (aștepta ${scr}), 20261222b ${r.a}, NULL ${r.n}`)
  }
  const anon = await ca(db, null, 'SELECT public.fn_ctc_drept(false)', [], { rol: 'anon' })
  if (anon.code !== '42501') ab.push('anon: ' + JSON.stringify(anon))
  const fara = await ca(db, null, 'SELECT public.fn_ctc_drept(false) AS c')
  if (fara.code || fara.rows[0].c !== false) ab.push('authenticated fără JWT: ' + JSON.stringify(fara))
  return ab
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(PLAFON_LIVRARE === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE}: ${vm.out}`)
  const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz: ' + vm2.out.split('\n')[0].slice(0, 120))
  const vmf = validator(join(ROOT, F_MIG), '--fara-plafon')
  ok(!vmf.ok && /PLAFON_LIPSA/.test(vmf.out), 'migrarea fără plafon = refuz local: ' + vmf.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 5000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  ok(!MIG.includes('--plafon-extins') && !REV.includes('--plafon-extins'), 'fără plafon extins (lista albă din amprentaGlobalaL15v2.test.js nu se schimbă)')
  ok(/^-- IZO_PORTI: neatins — .{10,}/m.test(MIG), 'declarația IZO_PORTI: neatins (porțile Izometrie, docs/izometrie/PORTI_REGULA.md)')
}

console.log('1. scheletul = blocurile verbatim; detaliul funcțiilor din revenire = calculat')
{
  // 20260930h: secțiunile 1–6, textual identice (fără garda „deja aplicat”, bucket, seed)
  const a = M0930.indexOf('-- ─── 1. Template-uri per beneficiar'), b = M0930.indexOf('-- ─── 7. Bucket ctc-documente')
  const bloc = M0930.slice(a, b).trimEnd()
  const s1 = SCHELET.indexOf('-- PARITATE_20260930H_INCEPUT\n') + '-- PARITATE_20260930H_INCEPUT\n'.length, s2 = SCHELET.indexOf('\n-- PARITATE_20260930H_SFARSIT')
  ok(a > 0 && b > a && SCHELET.slice(s1, s2).trimEnd() === bloc, 'scheletul reproduce verbatim 20260930h §1–6 (tabele, trigger-e, RLS, politici, view)')
  const f22 = M22B.slice(M22B.indexOf('CREATE FUNCTION public.fn_ctc_autorizatii_drept()'), M22B.indexOf('COMMENT ON FUNCTION public.fn_ctc_autorizatii_drept()'))
  const t1 = SCHELET.indexOf('-- PARITATE_20261222B_INCEPUT\n') + '-- PARITATE_20261222B_INCEPUT\n'.length, t2 = SCHELET.indexOf('\n-- PARITATE_20261222B_SFARSIT')
  ok(SCHELET.slice(t1, t2).trimEnd() === f22.trimEnd(), 'scheletul reproduce verbatim predicatul 20261222b (corp + REVOKE)')
  // 20270121a §1–2 (rubrica + RPC-urile + fn_sud_drept_buletine), textual identic, exact o dată în migrare
  const ma = M21A.indexOf('-- ─────────── 1. rubrica „Responsabili CTC”'), mb = M21A.indexOf('-- ─────────── 3. încărcarea')
  const u1 = SCHELET.indexOf('-- PARITATE_20270121A_INCEPUT\n') + '-- PARITATE_20270121A_INCEPUT\n'.length, u2 = SCHELET.indexOf('\n-- PARITATE_20270121A_SFARSIT')
  ok(ma > 0 && mb > ma && M21A.split('-- ─────────── 1. rubrica „Responsabili CTC”').length === 2 && u2 > u1 && SCHELET.slice(u1, u2).trimEnd() === M21A.slice(ma, mb).trimEnd(),
    'scheletul reproduce verbatim 20270121a §1–2 (S2b: rubrica ctc_responsabili, fn_ctc_responsabil_adauga / _retrage, fn_sud_drept_buletine)')
  // amprentele S2b cerute de $pre$ = constantele postcondiției 20270121a (aceleași md5 pe corpuri)
  const ampS2b = [...MIG.matchAll(/\('public\.(fn_sud_drept_buletine|fn_ctc_responsabil_adauga|fn_ctc_responsabil_retrage)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => `${m[1]}(${m[2]})=${m[3]}`)
  const ampPost21 = [...M21A.matchAll(/\('public\.(fn_sud_drept_buletine|fn_ctc_responsabil_adauga|fn_ctc_responsabil_retrage)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => `${m[1]}(${m[2]})=${m[3]}`)
  ok(ampS2b.length === 3 && ampPost21.length === 3 && JSON.stringify(ampS2b) === JSON.stringify(ampPost21),
    `$pre$ cere amprentele S2b = constantele postcondiției 20270121a: ${ampS2b.map(x => x.slice(0, 40)).join(' | ')}`)
  // lista exactă a funcțiilor străine: aceeași în $pre$ / $post$ ale migrării și în $post$ al revenirii; cea din $stare$ a revenirii = cele 21 proprii
  const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
  const asteptStr = STRAINE.map(n => `'${n}'`).join(', ')
  ok(listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => x === asteptStr) && listaIn(REV, 'v_straine').length === 1 && listaIn(REV, 'v_straine')[0] === asteptStr,
    'lista v_straine (7 nume exacte) e identică în migrare ($pre$, $post$) și în revenire ($post$)')
  ok(!/NOT LIKE 'fn\\\\_ctc\\\\_autoriza%'/.test(MIG + REV) && !/autoriza%/.test(MIG + REV), 'niciun filtru pe prefix „fn_ctc_autoriza%” rămas în migrare / revenire')
  // detaliul funcțiilor: calculat din baza aplicată, comparat cu blocul DETALII din revenire
  const db = await bazaNoua()
  // fără postcondiții: constantele (amprenta seed-ului) se calculează de aici și se compară / scriu mai jos; aplicarea reală e în secțiunea 2
  const ap = await livreaza(db, FARA_POST(MIG))
  ok(ap.ok, 'aplicarea fără postcondiții (pentru detalii și amprenta seed-ului)' + (ap.ok ? '' : ': ' + ap.eroare))
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})
    ORDER BY p.oid`)).rows
  ok(det.length === 21, `21 de funcții noi în bază (${det.length})`)
  const proprii = (listaIn(REV, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, '')).sort()
  ok(listaIn(REV, 'v_proprii').length === 1 && JSON.stringify(proprii) === JSON.stringify(det.map(r => r.nume).sort()),
    `revenirea: v_proprii = EXACT numele celor 21 de funcții create de migrare (${proprii.length})`)
  // amprenta seed-ului (profil + versiune + poziții): aceeași constantă în postcondiția migrării și în refuzul revenirii (--scrie-detalii o rescrie)
  const seedMd5 = (await db.query(`SELECT md5(jsonb_agg(jsonb_build_array(p.cod, p.denumire, p.activ, v.versiune, v.stare, v.sursa, z.cod, z.ordine, z.volum, z.partea, z.denumire, z.cod_formular,
      z.granularitate, z.tip, z.obligativitate, z.conditie, z.pccvi_tip_cerinta, z.ordonare, z.roluri_semnatari, z.observatii) ORDER BY p.cod COLLATE "C", v.versiune, z.ordine)::text) AS m
    FROM public.ctc_profil_pozitii z JOIN public.ctc_profil_versiuni v ON v.id = z.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id`)).rows[0].m
  const RE_SEED = /'([0-9A-Za-z_]{32,40})' THEN  -- SEED_MD5_20270122a/g
  if (process.argv.includes('--scrie-detalii')) {
    MIG = MIG.replace(RE_SEED, `'${seedMd5}' THEN  -- SEED_MD5_20270122a`); REV = REV.replace(RE_SEED, `'${seedMd5}' THEN  -- SEED_MD5_20270122a`)
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); console.log('     (amprenta seed-ului rescrisă în migrare și revenire: ' + seedMd5 + ')')
  }
  const seedIn = t => [...t.matchAll(RE_SEED)].map(m => m[1])
  ok(seedIn(MIG).length === 1 && seedIn(MIG)[0] === seedMd5 && seedIn(REV).length === 1 && seedIn(REV)[0] === seedMd5, `amprenta seed-ului ${seedMd5} e scrisă în migrare (postcondiție) și în revenire (refuz)`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k]}'`).join(', ')}))`
  const A = '-- >>> DETALII 20270122a (generate de scripts/pglite/test_ctc_carte_schelet_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', B = '\n      -- <<< DETALII 20270122a'
  const ia = REV.indexOf(A) + A.length, ib = REV.indexOf(B)
  // ordinea blocului din revenire e cea a funcțiilor din migrare (oid crescător = ordinea creării)
  const asteptat = det.map(linie).join(',\n')
  if (process.argv.includes('--scrie-detalii')) { REV = REV.slice(0, ia) + asteptat + REV.slice(ib); writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile rescrise în ' + F_REV + ')') }
  const blocActual = () => { const a = REV.indexOf(A) + A.length; return REV.slice(a, REV.indexOf(B)) }
  ok(ia > A.length && ib > ia && blocActual() === asteptat, 'blocul DETALII din revenire = detaliul calculat al celor 21 de funcții (corp_md5, acl, proprietăți)')
  // proba de concurență din repo extrage EXACT secțiunea DDL (fără gărzile runnerului) și cere obiectele migrării
  ok(CONC.includes("inc, sf = '\\nEND $stare$;\\n', '\\n-- ─── 13. Postcondi'") && MIG.split('\nEND $stare$;\n').length === 2 && MIG.split('\n-- ─── 13. Postcondi').length === 2
    && CONC.includes('CREATE TRIGGER trg_ctc_carti_proiect_inghetat') && CONC.includes("astept '7|21|11|60'") && CONC.includes(`p.proname <> ALL (${STRAINE_SQL})`) && !CONC.includes('autoriza%'),
  'proba de concurență (două sesiuni psql) folosește marcajele DDL ale migrării, exact o dată fiecare, și așteaptă 7 tabele / 21 funcții (fără cele 7 străine, după nume) / 11 trigger-e / 60 poziții')
  await db.close()
}

console.log('1b. după S2b (20270121a aplicată, ca pe producția de azi): versiunea veche pică, versiunea nouă cere S2b și o lasă neatinsă')
{
  // (a) migrarea VECHE (head r5, 24b03053) pe baza cu S2b: RAISE în $post$ — fn_ctc_responsabil_* (fn_ctc_%, nu „autoriza%”) cheamă _hr_azi()
  const MIG_VECHE = dinGit(F_MIG), REV_VECHE = dinGit(F_REV)
  ok(MIG_VECHE !== MIG && MIG_VECHE.includes("p.proname NOT LIKE 'fn\\_ctc\\_autoriza%'"), `migrarea veche citită din ${HEAD_VECHI.slice(0, 8)} (filtrul pe prefix „fn_ctc_autoriza%”)`)
  {
    const db = await bazaNoua()
    const s = await stare(db), a2b = await amprentaS2b(db)
    const r = await livreaza(db, MIG_VECHE)
    ok(!r.ok && /20270122a: postconditie: functiile noi cheama in afara auth\.uid\(\) si a functiilor proprii: (public\.)?_hr_azi\(\)/.test(r.eroare)
      && JSON.stringify(await stare(db)) === JSON.stringify(s) && JSON.stringify(await amprentaS2b(db)) === JSON.stringify(a2b),
    'REPRODUS: migrarea veche pe baza cu S2b = RAISE în $post$ (_hr_azi chemată de fn_ctc_responsabil_*), nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
    // martorul: aceeași migrare veche pe baza FĂRĂ S2b se aplica (eroarea vine din S2b, nu din altceva)
    const f = await bazaNoua({ s2b: false })
    const rf = await livreaza(f, MIG_VECHE)
    ok(rf.ok, 'martor: migrarea veche pe baza fără S2b se aplică' + (rf.ok ? '' : ': ' + rf.eroare))
    await f.close(); await db.close()
  }
  // (b) migrarea NOUĂ pe baza fără S2b = refuz în $pre$ (S0a vine DUPĂ S2b), nimic schimbat
  {
    const db = await bazaNoua({ s2b: false })
    const s = await stare(db)
    const r = await livreaza(db, MIG)
    ok(!r.ok && /20270121a \(CTC S2b: .*\) lipseste sau nu are amprentele livrate/.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
      'migrarea nouă fără S2b = refuz în $pre$, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 120))
    await db.close()
  }
  // (c) amprentele S2b verificate câmp cu câmp: corp schimbat / EXECUTE pentru anon / rubrica fără RLS = refuz
  for (const [eticheta, pregatire] of [
    ['corpul fn_ctc_responsabil_retrage schimbat', M21A.slice(M21A.indexOf('CREATE FUNCTION public.fn_ctc_responsabil_retrage('), M21A.indexOf('REVOKE ALL ON FUNCTION public.fn_ctc_responsabil_adauga('))
      .replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("RAISE EXCEPTION 'ctc: responsabilul e deja retras'", "RAISE EXCEPTION 'ctc: deja retras'")],
    ['fn_sud_drept_buletine cu EXECUTE pentru anon', 'GRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO anon'],
    ['fn_ctc_responsabil_adauga SECURITY INVOKER', 'ALTER FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text) SECURITY INVOKER'],
    ['rubrica fără RLS', 'ALTER TABLE public.ctc_responsabili DISABLE ROW LEVEL SECURITY'],
  ]) {
    const db = await bazaNoua()
    await db.exec(pregatire)
    const s = await stare(db)
    const r = await livreaza(db, MIG)
    ok(!r.ok && /20270121a \(CTC S2b/.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `S2b cu ${eticheta} = refuz în $pre$, nimic schimbat`)
    await db.close()
  }
  // (d) excluderea e EXACTĂ (după nume): o fn_ctc_ necunoscută — chiar cu prefixul vechi „autoriza” sau „responsabil” — = refuz în $pre$
  for (const fn of ['fn_ctc_autorizatii_zz', 'fn_ctc_responsabil_zz']) {
    const db = await bazaNoua()
    await db.exec(`CREATE FUNCTION public.${fn}() RETURNS boolean LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT public._hr_azi() IS NOT NULL $f$`)
    const s = await stare(db)
    const r = await livreaza(db, MIG)
    ok(!r.ok && new RegExp(`functii fn_ctc_ straine necunoscute .*: ${fn}; nimic schimbat`).test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
      `${fn} (în afara listei exacte) = refuz în $pre$, nimic schimbat: ` + (r.eroare || 'APLICAT').slice(0, 110))
    await db.close()
  }
  // (e) aplicare → revenirea VECHE pică în $post$ (fn_ctc_responsabil_* „au rămas”) → revenirea nouă trece; S2b (corpuri, drepturi, rânduri) neatinsă
  {
    const db = await bazaNoua()
    const a2b = await amprentaS2b(db)
    ok(a2b.n === 2 && a2b.functii.split('; ').length === 3, `baza are S2b cu 2 rânduri în rubrică (${a2b.n}) și 3 funcții`)
    const a = await livreaza(db, MIG)
    ok(a.ok && JSON.stringify(await amprentaS2b(db)) === JSON.stringify(a2b), 'migrarea nouă se aplică peste S2b; rubrica (forma, rândurile) și cele 3 funcții neschimbate' + (a.ok ? '' : ': ' + a.eroare))
    const s = await stare(db)
    const rv = await revino(db, REV_VECHE)
    ok(!rv.ok && /20270122a revenire post: au ramas obiecte/.test(rv.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
      'REPRODUS: revenirea veche după S2b = RAISE în $post$ („au ramas obiecte”: fn_ctc_responsabil_*), nimic schimbat: ' + (rv.eroare || 'APLICAT').slice(0, 100))
    const v = await revino(db)
    ok(v.ok && eVeche(await stare(db)) && JSON.stringify(await amprentaS2b(db)) === JSON.stringify(a2b),
      'revenirea nouă: S0a scoasă, S2b (corpuri, drepturi, cele 2 rânduri) neatinsă' + (v.ok ? '' : ': ' + v.eroare))
    const a2 = await livreaza(db, MIG)
    ok(a2.ok && JSON.stringify(await amprentaS2b(db)) === JSON.stringify(a2b), 're-aplicarea după revenire, S2b neatinsă' + (a2.ok ? '' : ': ' + a2.eroare))
    await db.close()
  }
  // (f) revenirea refuză dacă o funcție STRĂINĂ (aici una a rubricii) depinde textual de o funcție a scheletului (lista exactă v_proprii, nu prefixul fn_ctc_)
  {
    const db = await bazaNoua()
    await livreaza(db, MIG)
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_responsabil_retrage(p_id bigint, p_motiv text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN IF NOT public.fn_ctc_drept(true) THEN RETURN NULL; END IF; RETURN p_id; END $f$`)
    const s = await stare(db)
    const v = await revino(db)
    ok(!v.ok && /alte obiecte depind de functia fn_ctc_drept/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
      'revenirea refuză când o funcție a rubricii cheamă fn_ctc_drept (v_proprii exact), nimic șters: ' + (v.eroare || 'APLICAT').slice(0, 100))
    await db.close()
  }
}

console.log('2. comportamentul după aplicare: dry-run-ul de pe clonă + paritatea dreptului')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270122a: lock la \d+ ms de la BEGIN \(1 incercari/.test(n))
    && a.note.some(n => /carti existente .*: 2$/.test(n)), 'migrarea se aplică (pasul „înainte” real; lock din prima; 2 cărți existente neatinse)' + (a.ok ? '' : ': ' + a.eroare))
  ok(eNoua(await stare(db)), 'starea nouă: 8 relații, 21 funcții, 11 trigger-e, 7 politici; ctc_carti cu trigger-ul vechi + cel al proiectului înghețat')
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas`)
  const ab = await paritateDrept(db)
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `paritatea dreptului: fn_ctc_drept(false) = fn_ctc_autorizatii_drept pe ${Object.keys(ASTEPTAT_DREPT).length} conturi; scrierea doar editor / admin / owner; NULL = false; anon = 42501`)
  // seed-ul: 60 poziții, codurile unice, PCCVI-ul legat de tipurile comune, ordinea strict crescătoare pe profil
  const seed = (await db.query(`SELECT count(*)::int AS n, count(DISTINCT cod)::int AS coduri, count(*) FILTER (WHERE pccvi_tip_cerinta IS NOT NULL)::int AS pccvi,
      count(*) FILTER (WHERE obligativitate = 'de_confirmat')::int AS de_confirmat, count(*) FILTER (WHERE obligativitate = 'conditionat')::int AS cond,
      count(*) FILTER (WHERE tip = 'generat')::int AS generate, count(DISTINCT volum)::int AS volume FROM public.ctc_profil_pozitii`)).rows[0]
  // numărate de mână din §7 / seed: condiționate = 5 (Partea I) + 4 (foraj) + 6 (probe) + 3 (Construcții) + 3 (subcontractori) = 21;
  //   generate = 8 (Partea I) + 7 (Partea II) + 6 (probe) + 2 (Construcții) = 23; cu tip PCCVI = 15 + 10 + 9 + 1 + 3 + 2 = 40
  ok(seed.n === 60 && seed.coduri === 60 && seed.de_confirmat === 2 && seed.cond === 21 && seed.volume === 4 && seed.generate === 23 && seed.pccvi === 40,
    `seed transgaz v1: 60 poziții (2 de_confirmat = §7 pct. 17 / 23, 21 condiționate, 23 generate, 4 volume, 40 cu tip PCCVI): ${JSON.stringify(seed)}`)
  // tabelul COMUN de cazuri (L19 / L25): partea SQL (fn_ctc_config_setari_valide, fn_ctc_segmente_valide); partea JS o rulează vitest-ul ecranului pe același fișier
  {
    const CAZURI = JSON.parse(citeste(`supabase/tests/${NUME}_cazuri.json`))
    const ab = []
    for (const c of CAZURI.setari) {
      const p = JSON.parse(JSON.stringify(CAZURI._baza))
      for (const k of c.sterge || []) delete p[k]
      Object.assign(p, c.schimba || {})
      const r = (await db.query(`SELECT public.fn_ctc_config_setari_valide($1::jsonb) AS v`, [JSON.stringify(p)])).rows[0].v
      if (r !== c.valid) ab.push(`setari „${c.nume}”: SQL ${r} (aștepta ${c.valid})`)
    }
    for (const c of CAZURI.segmente) {
      const r = (await db.query(`SELECT public.fn_ctc_segmente_valide($1::jsonb) AS v`, [c.segmente === null ? null : JSON.stringify(c.segmente)])).rows[0].v
      if (r !== c.valid) ab.push(`segmente „${c.nume}”: SQL ${r} (aștepta ${c.valid})`)
    }
    ab.forEach(x => console.log('     ' + x))
    ok(ab.length === 0 && CAZURI.setari.length >= 20 && CAZURI.segmente.length >= 18,
      `tabelul comun de cazuri: SQL = așteptările scrise de mână (${CAZURI.setari.length} setări, ${CAZURI.segmente.length} segmente; ${ab.length} abateri)`)
  }
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  // revenirea refuză cât timp există date de proiect (L14), nimic schimbat
  await db.exec(`BEGIN; SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', true);
    SELECT public.fn_ctc_config_noua(1, (SELECT id FROM public.ctc_profil_versiuni LIMIT 1), '{"plansa_pvla":"necunoscut","forma_tabel_sudura":"necunoscut","locul_probelor":"necunoscut","cuplari_dupa_proba_finala":"necunoscut","inchidere_dupa_proba_finala":"necunoscut","locul_etalonarilor":"necunoscut","isc_pe_fd":"necunoscut","informare_autoritati":"necunoscut","pachet_proba":"necunoscut","pachet_lansare":"necunoscut","numerotare":{"pvrc":"necunoscut","pvla":"necunoscut","pv_proba":"necunoscut","fd_proba":"necunoscut","pvv":"necunoscut","tabel_sudura":"necunoscut","buletin_vt":"necunoscut","decizie":"necunoscut"},"volume":["conducta"]}'::jsonb, 'tot necunoscut');
    COMMIT;`)
  // view-ul dă rânduri doar cu dreptul scheletului (ca EDITOR); fără JWT = niciun rând
  const necR = await ca(db, 'EDITOR', `SELECT setari_necunoscute FROM public.v_ctc_carte_schelet WHERE carte_id = 1`)
  const nec = necR.rows?.[0]?.setari_necunoscute
  ok(nec === 18, `o configurație „tot necunoscut” se poate fixa explicit și view-ul numără 18 setări necunoscute (10 + 8 tipuri de document): ${nec}`)
  const faraJwt = await ca(db, null, `SELECT count(*)::int AS n FROM public.v_ctc_carte_schelet`)
  const vechi = await ca(db, 'VECHI', `SELECT count(*)::int AS n FROM public.v_ctc_carte_schelet`)
  ok(!faraJwt.code && faraJwt.rows[0].n === 0 && !vechi.code && vechi.rows[0].n === 0, 'view-ul: 0 rânduri fără JWT și pentru contul doar cu steagul vechi (fără dreptul scheletului)')
  const s0 = await stare(db)
  const v = await revino(db)
  ok(!v.ok && /exista 1 randuri de proiect/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s0),
    'revenirea cu date de proiect = refuz cu numărătoarea, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 120))
  // ștergerea cărții cu configurație = refuz prin FK (istoricul rămâne), ca owner
  const del = await ca(db, 'OWNER', 'DELETE FROM public.ctc_carti WHERE id = 1 RETURNING id')
  ok(del.code === '23503', 'ștergerea unei cărți cu configurație = 23503 (FK fără CASCADE): ' + (del.code || 'ȘTEARSĂ'))
  await db.close()
}

console.log('2b. fixtura dry-run-ului pe constrângerile PRODUCȚIEI (clona 01.12.2026: user_module_access_module_fk); fixtura veche pică')
{
  // lista scrisă de mână din dumpul schemei clonei (nume + definiție, cum le tipărește pg_get_constraintdef cu search_path = public), DOAR pentru
  // coloanele modelate în schelet ale tabelelor în care scrie fixtura; scheletul trebuie să aibă EXACT aceste constrângeri (nici fictive, nici lipsă)
  const CONSTR_PROD = [
    'app_modules|app_modules_parent_key_fkey|FOREIGN KEY (parent_key) REFERENCES app_modules(key) ON DELETE CASCADE',
    'app_modules|app_modules_pkey|PRIMARY KEY (key)',
    'executie_proiecte|executie_proiecte_cod_intern_key|UNIQUE (cod_intern)',
    'executie_proiecte|executie_proiecte_contract_id_fkey|FOREIGN KEY (contract_id) REFERENCES contracte_terti(id)',
    'executie_proiecte|executie_proiecte_mp_employee_id_fkey|FOREIGN KEY (mp_employee_id) REFERENCES employees(id)',
    'executie_proiecte|executie_proiecte_pkey|PRIMARY KEY (id)',
    'executie_tronsoane|executie_tronsoane_pkey|PRIMARY KEY (id)',
    'executie_tronsoane|executie_tronsoane_proiect_id_cod_key|UNIQUE (proiect_id, cod)',
    'executie_tronsoane|executie_tronsoane_proiect_id_fkey|FOREIGN KEY (proiect_id) REFERENCES executie_proiecte(id) ON DELETE CASCADE',
    'profiles|profiles_employee_id_fkey|FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL',
    'profiles|profiles_id_fkey|FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE',
    'profiles|profiles_pkey|PRIMARY KEY (id)',
    "profiles|profiles_role_chk|CHECK ((role = ANY (ARRAY['superadmin'::text, 'admin_logistica'::text, 'manager_santier'::text, 'sef_echipa'::text, 'contabilitate'::text, 'hr'::text, 'gestionar'::text, 'magazioner'::text, 'teren'::text, 'in_asteptare'::text])))",
    'user_module_access|user_module_access_granted_by_fkey|FOREIGN KEY (granted_by) REFERENCES profiles(id)',
    "user_module_access|user_module_access_level_chk|CHECK ((access_level = ANY (ARRAY['admin'::text, 'editor'::text, 'viewer'::text])))",
    'user_module_access|user_module_access_module_fk|FOREIGN KEY (module) REFERENCES app_modules(key) ON DELETE CASCADE',
    'user_module_access|user_module_access_pkey|PRIMARY KEY (id)',
    'user_module_access|user_module_access_profile_id_fkey|FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE',
    'user_module_access|user_module_access_profile_id_module_key|UNIQUE (profile_id, module)',
  ]
  // coloanele modelate: NOT NULL (+) / nullable (-), ca în dump; implicitul rolului = 'manager' (NU trece CHECK-ul → fixtura dă rolul explicit)
  const COLOANE_PROD = [
    'app_modules: key+ parent_key- name+ is_active+ show_on_homepage+',
    'executie_proiecte: id+ cod_intern+ nume+ beneficiar- activ+ mp_employee_id- contract_id-',
    'executie_tronsoane: id+ proiect_id+ cod+ km_start_m- km_end_m-',
    'profiles: id+ name- role+ is_owner+ can_access_ctc+ employee_id-',
    'user_module_access: id+ profile_id+ module+ access_level+ granted_at- granted_by-',
  ]
  const TAB = "ARRAY['app_modules', 'profiles', 'user_module_access', 'executie_proiecte', 'executie_tronsoane']"
  const db = await bazaNoua()
  const constr = (await db.query(`SELECT c.conrelid::regclass::text || '|' || c.conname || '|' || pg_get_constraintdef(c.oid) AS d FROM pg_constraint c
      WHERE c.contype IN ('p', 'u', 'f', 'c', 'x') AND c.conrelid::regclass::text = ANY (${TAB}) ORDER BY 1`)).rows.map(r => r.d)
  const lipsa = CONSTR_PROD.filter(x => !constr.includes(x)), fictive = constr.filter(x => !CONSTR_PROD.includes(x))
  lipsa.forEach(x => console.log('     lipsă în schelet: ' + x)); fictive.forEach(x => console.log('     fictivă în schelet: ' + x))
  ok(lipsa.length === 0 && fictive.length === 0, `scheletul are EXACT constrângerile producției pe tabelele fixturii (${CONSTR_PROD.length}: FK modul → app_modules, CHECK nivel / rol, UNIQUE cod_intern / tronson…)`)
  const col = (await db.query(`SELECT c.relname::text || ': ' || string_agg(a.attname || CASE WHEN a.attnotnull THEN '+' ELSE '-' END, ' ' ORDER BY a.attnum) AS d
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname::text = ANY (${TAB}) GROUP BY c.relname ORDER BY 1`)).rows.map(r => r.d)
  ok(JSON.stringify(col) === JSON.stringify(COLOANE_PROD), 'coloanele modelate și NOT NULL-urile = producția: ' + (JSON.stringify(col) === JSON.stringify(COLOANE_PROD) ? 'identice' : JSON.stringify(col)))
  const impl = (await db.query(`SELECT pg_get_expr(d.adbin, d.adrelid) AS e FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = 'public.profiles'::regclass AND a.attname = 'role'`)).rows[0]?.e
  ok(impl === "'manager'::text", `profiles.role are implicitul producției ('manager', în afara CHECK-ului): ${impl}`)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'migrarea se aplică pe scheletul aliniat' + (a.ok ? '' : ': ' + a.eroare))
  // ca pe producție: modulul sintetic 'ctcx' NU e în app_modules înaintea dry-run-ului (altfel fixtura veche ar trece și FK-ul n-ar fi probat)
  const ctcx = (await db.query(`SELECT count(*)::int AS n FROM public.app_modules WHERE key = 'ctcx'`)).rows[0].n
  ok(ctcx === 0, `app_modules fără 'ctcx' înaintea dry-run-ului, ca pe producție: ${ctcx}`)
  const d = await dry(db)
  if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, 'dry-run-ul (fixtura nouă) trece pe scheletul aliniat, nimic rămas')
  // fixtura VECHE (head 9d786722, cea picată pe clonă) trebuie să pice exact pe FK-ul modulului, ca pe clonă
  const vechi = await dry(db, execFileSync('git', ['-C', ROOT, 'show', `${HEAD_DRY_VECHI}:${F_DRY}`], { encoding: 'utf8', maxBuffer: 1 << 26 }).replace(/\r/g, ''))
  ok(!vechi.ok && !vechi.ramase && /violates foreign key constraint "user_module_access_module_fk"/.test(vechi.eroare || ''),
    'fixtura veche (9d786722) pică pe user_module_access_module_fk, ca pe clonă: ' + (vechi.eroare || 'TRECE').slice(0, 140))
  // fiecare reparație a fixturii, scoasă pe rând, pică pe constrângerea producției pe care o respectă (mutanți ai fixturii)
  for (const [nume, inl, re] of [
    ['F1 fără modulul sintetic ctcx în app_modules', [["('executie', NULL, 'Executie', true, true),\n    ('ctcx', NULL, 'DRY S0 modul strain', true, false)", "('executie', NULL, 'Executie', true, true)"]], /user_module_access_module_fk/],
    ['F2 proiect fără cod_intern', [["INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S0A-P1', 'DRY S0 PROIECT UNU')", "INSERT INTO public.executie_proiecte (nume) VALUES ('DRY S0 PROIECT UNU')"]], /null value in column "cod_intern"/],
    ['F3 profil fără rol explicit (implicitul manager)', [["INSERT INTO public.profiles (id, is_owner, role, can_access_ctc) VALUES (u, false, 'teren', ", "INSERT INTO public.profiles (id, is_owner, can_access_ctc) VALUES (u, false, "]], /profiles_role_chk/],
    ['F4 profil fără rândul din auth.users', [['    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;\n', '']], /profiles_id_fkey/],
    ['F5 nivel de acces în afara listei', [["VALUES ('f0000000-0000-4000-8000-0000000121a4'::uuid, 'executie', 'admin')", "VALUES ('f0000000-0000-4000-8000-0000000121a4'::uuid, 'executie', 'owner')"]], /user_module_access_level_chk/],
  ]) {
    let r
    try { r = await dry(db, aplica(DRY, inl)) } catch (e) { ok(false, `${nume}: mutantul nu se construiește (${e.message.slice(0, 100)})`); continue }
    ok(!r.ok && !r.ramase && re.test(r.eroare || ''), `${nume} prins: ${(r.eroare || 'TRECE').slice(0, 120)}`)
  }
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
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270122a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată a listei, independent de fișier: doar obiecte noi („creat”), cu familiile și numele din migrare; nimic „schimbat” / „sters”
  const tabele = ['ctc_profiluri', 'ctc_profil_versiuni', 'ctc_profil_pozitii', 'ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari']
  const functii = ['fn_ctc_drept(boolean)', 'fn_ctc_carte_drept(bigint, boolean)', 'fn_ctc_config_optiuni()', 'fn_ctc_config_valori(text)', 'fn_ctc_pccvi_tipuri()',
    'fn_ctc_numerotare_valida(jsonb)', 'fn_ctc_volume_valide(text[])', 'fn_ctc_segmente_valide(jsonb)', 'fn_ctc_config_setari_valide(jsonb)', 'fn_ctc_unitate_garda()',
    'fn_ctc_pccvi_garda()', 'fn_ctc_refuz_stergere()', 'fn_ctc_config_noua(bigint, bigint, jsonb, text)',
    'fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text)', 'fn_ctc_unitate_retrage(bigint, text)',
    'fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text)', 'fn_ctc_pccvi_amprenta(bigint)', 'fn_ctc_pccvi_confirma(bigint, text)',
    'fn_ctc_config_garda()', 'fn_ctc_confirmare_garda()', 'fn_ctc_carti_proiect_inghetat()']
  const op = [...new Set(revizuit.map(x => x.split('\t')[2]))]
  const numeRel = revizuit.filter(x => x.startsWith('relatie\t')).map(x => x.split('\t')[1])
  // manifestul scrie semnătura fără spații după virgule (regprocedure); lista de aici e scrisă ca în migrare
  const numeFn = revizuit.filter(x => x.startsWith('functie\t')).map(x => x.split('\t')[1].replace(/\s+/g, ''))
  ok(op.length === 1 && op[0] === 'creat' && tabele.every(t => numeRel.includes(`relatie public.${t}`)) && numeRel.includes('relatie public.v_ctc_carte_schelet')
    && functii.every(f => numeFn.includes(`functiepublic.${f}`.replace(/\s+/g, ''))) && numeFn.length === functii.length,
    `lista revizuită: doar „creat”; cele 7 tabele + view-ul + cele 21 de funcții, nimic altceva ca funcție (${revizuit.length} rânduri)`)
  // ctc_carti apare prin trigger-ele interne ale FK-urilor noi și prin trigger-ul explicit trg_ctc_carti_proiect_inghetat (toate „creat”); rândul tabelului NU e „schimbat”
  ok(!revizuit.some(x => /\tschimbat$/.test(x)) && revizuit.includes('trigger\ttrigger public.ctc_carti.trg_ctc_carti_proiect_inghetat\tcreat'),
    'ctc_carti nu apare ca „schimbat”; trigger-ul proiectului înghețat apare ca „creat”')
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.startsWith('trigger\t')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && /NEDECLARAT/.test(gi.eroare + gi.note.join('\n')) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândurile trigger-elor = refuz AMPRENTA_GLOBALA_DUPA (NEDECLARAT), nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat' + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), 'după livrarea aprobată: obiectele noi există')
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270122a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['plafon fără marcajul prologului', { marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['un obiect al migrării există deja (funcție)', {}, /obiectele exista deja/, `CREATE FUNCTION public.fn_ctc_drept(p boolean) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['un obiect al migrării există deja (tabel cu prefixul)', {}, /obiectele exista deja/, `CREATE TABLE public.ctc_profil_vechi (id int)`],
  ['alt trigger pe ctc_carti', {}, /triggerele ctc_carti difera de 20260930h/, `CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()`],
  ['coloană lipsă', {}, /coloana executie_tronsoane\.cod lipseste/, 'ALTER TABLE public.executie_tronsoane DROP COLUMN cod'],
  ['coloană cu alt tip', {}, /coloana user_module_access\.access_level lipseste sau are alt tip/, 'ALTER TABLE public.user_module_access DROP CONSTRAINT user_module_access_level_chk; ALTER TABLE public.user_module_access ALTER COLUMN access_level TYPE integer USING 0'],
]) {
  const b = await bazaNoua()
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 120)})`)
  await b.close()
}
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  ok(v.ok && eVeche(s2), 'revenirea: fără tabele / funcții / trigger-e / politici noi; ctc_carti ca înainte' + (v.ok ? '' : ': ' + v.eroare))
  // după revenire: tabelele vechi CTC merg ca înainte (contul cu steagul vechi scrie o carte)
  const p1 = await ca(db, 'VECHI', `INSERT INTO public.ctc_carti (denumire_obiectiv) VALUES ('după revenire') RETURNING id`)
  const sud = await ca(db, 'VIEWER', `SELECT count(*)::int AS n FROM public.ctc_carti`)
  ok(p1.rows?.length === 1 && !sud.code, 'după revenire: ctc_carti se scrie / citește ca în 20260930h')
  const v2 = await revino(db)
  ok(!v2.ok && /lipseste un tabel al migrarii/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  await db.close()
}
// deriva după livrare: revenirea refuză cu câmpul numit, nimic șters
for (const [nume, pregatire, re] of [
  ['funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ SELECT 'x'::text $f$;`,
    /\(fn_ctc_pccvi_amprenta\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus către service_role', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_config_noua(bigint, bigint, jsonb, text) TO service_role;', /\(fn_ctc_config_noua\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['garda cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_unitate_garda() TO authenticated;', /\(fn_ctc_unitate_garda\): acl: are authenticated:EXECUTE, postgres:EXECUTE, livrat postgres:EXECUTE$/],
  ['trigger-ul dezactivat', 'ALTER TABLE public.ctc_carte_unitati DISABLE TRIGGER trg_ctc_unitate_garda;', /trigger-ul ctc_carte_unitati\.trg_ctc_unitate_garda nu e cel din 20270122a/],
  ['alt obiect depinde de o funcție', `CREATE FUNCTION public.zz_foloseste() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_drept(false) $f$;`, /alte obiecte depind de functia fn_ctc_drept/],
  ['alt view peste un tabel nou', `CREATE VIEW public.zz_v AS SELECT id FROM public.ctc_carte_unitati;`, /alte obiecte \(FK \/ view\) depind de tabelele migrarii/],
  ['politica schimbată', `DROP POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati; CREATE POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati FOR SELECT TO authenticated USING (true);`, /tabelul ctc_carte_unitati: RLS \/ proprietar \/ drepturi \/ politica/],
  ['o versiune de profil adăugată după livrare (seed-ul nu mai e cel livrat)', `INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (1, 2, 'ciorna', 'v2 de lucru');`, /profilul difera de seed-ul livrat/],
  ['o poziție a profilului modificată după livrare', `UPDATE public.ctc_profil_pozitii SET obligativitate = 'cerut' WHERE cod = 'p2_pvrc_unitate';`, /profilul difera de seed-ul livrat/],
  ['o poziție a profilului ștearsă după livrare', `DELETE FROM public.ctc_profil_pozitii WHERE cod = 'p1_wps';`, /profilul difera de seed-ul livrat/],
  ['date de proiect (o unitate)', `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); SELECT public.fn_ctc_config_noua(1, 1, '{"plansa_pvla":"necunoscut","forma_tabel_sudura":"necunoscut","locul_probelor":"necunoscut","cuplari_dupa_proba_finala":"necunoscut","inchidere_dupa_proba_finala":"necunoscut","locul_etalonarilor":"necunoscut","isc_pe_fd":"necunoscut","informare_autoritati":"necunoscut","pachet_proba":"necunoscut","pachet_lansare":"necunoscut","numerotare":{"pvrc":"necunoscut","pvla":"necunoscut","pv_proba":"necunoscut","fd_proba":"necunoscut","pvv":"necunoscut","tabel_sudura":"necunoscut","buletin_vt":"necunoscut","decizie":"necunoscut"},"volume":["conducta"]}'::jsonb, 'x'); SELECT public.fn_ctc_unitate_adauga(1, 'robinet', 'R1', 'r', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL); SELECT set_config('request.jwt.claim.sub', '', false);`,
    /exista 2 randuri de proiect/],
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
// postcondițiile scoase: doar dry-run-ul (comportamentul) poate prinde mutantul
ok(MIG.indexOf('DO $post$') > 0 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    const d = await dry(db)
    const ab = d.ok ? [] : ['dry: ' + (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 140)]
    return [...ab, ...(await paritateDrept(db))]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul și paritatea (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 viewer-ul poate scrie', [["AND (u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE AND u.access_level = 'viewer'))))\n$f$;\nREVOKE ALL ON FUNCTION public.fn_ctc_drept(boolean)", "AND u.access_level IN ('editor', 'admin', 'viewer')))\n$f$;\nREVOKE ALL ON FUNCTION public.fn_ctc_drept(boolean)"]]],
  ['M2 modulul „ctcx” trece drept ctc', [["WHERE u.profile_id = auth.uid() AND (u.module = 'ctc' OR u.module LIKE 'ctc.%')\n                       AND (u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE", "WHERE u.profile_id = auth.uid() AND u.module LIKE 'ctc%'\n                       AND (u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE"]]],
  ['M3 configurația identică acceptată', [["     AND v_activa.volume = v_volume THEN\n    RAISE EXCEPTION 'ctc: configurația e identică", "     AND false THEN\n    RAISE EXCEPTION 'ctc: configurația e identică"]]],
  ['M4 versiunea veche nu devine inlocuita', [["  UPDATE public.ctc_carte_configuratii k SET stare = 'inlocuita', inlocuita_la = now() WHERE k.carte_id = p_carte AND k.stare = 'activa';\n", '']]],
  ['M5 volumul unității nu e verificat față de configurație', [["  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN", '  IF p_volum IS NULL THEN']]],
  ['M6 tronsonul altui proiect acceptat', [["      IF v_proiect IS NULL OR v_tr_proiect IS NULL OR v_tr_proiect <> v_proiect THEN", '      IF v_tr_proiect IS NULL THEN']]],
  ['M7 identitatea unității nu e înghețată', [["  IF NEW.carte_id <> OLD.carte_id OR NEW.tip <> OLD.tip OR NEW.cod <> OLD.cod OR NEW.volum <> OLD.volum OR NEW.localizare <> OLD.localizare\n     OR NEW.km_start_m IS DISTINCT FROM OLD.km_start_m OR NEW.km_end_m IS DISTINCT FROM OLD.km_end_m OR NEW.segmente IS DISTINCT FROM OLD.segmente\n     OR NEW.tronson_id IS DISTINCT FROM OLD.tronson_id OR NEW.pozitie_in_carte <> OLD.pozitie_in_carte\n     OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN", '  IF NEW.carte_id <> OLD.carte_id THEN']]],
  ['M8 unitățile se pot șterge', [["CREATE TRIGGER trg_ctc_unitati_fara_stergere BEFORE DELETE ON public.ctc_carte_unitati FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_refuz_stergere();\n", '']]],
  ['M9 confirmarea PCCVI fără verificarea rândurilor extrase', [["  IF v_extrase > 0 THEN RAISE EXCEPTION 'ctc: % rânduri PCCVI sunt doar extrase (neconfirmate / nerespinse)', v_extrase USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M10 amprenta PCCVI ignoră starea rândului', [['jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta, r.stare)', 'jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta)']]],
  ['M11 segmentele suprapuse acceptate', [['    IF v_de IS NULL OR v_pana IS NULL OR v_de >= v_pana OR v_de < v_prev THEN RETURN false; END IF;', '    IF v_de IS NULL OR v_pana IS NULL OR v_de >= v_pana THEN RETURN false; END IF;']]],
  ['M12 numerotarea incompletă acceptată', [["    AND (SELECT count(*) FROM jsonb_object_keys(p)) = jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri')\n$f$;", '\n$f$;']]],
  ['M13 valoarea unei setări nu e verificată față de listă', [["                     WHERE jsonb_typeof(p -> k) IS DISTINCT FROM 'string' OR NOT ((p ->> k) = ANY (public.fn_ctc_config_valori(k))))", "                     WHERE jsonb_typeof(p -> k) IS DISTINCT FROM 'string')"]]],
  ['M14 politica unităților deschisă', [['CREATE POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));', 'CREATE POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati FOR SELECT TO authenticated USING (true);']]],
  ['M15 a doua retragere acceptată', [["  IF v_u.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: unitatea e deja retrasă' USING ERRCODE = '23514'; END IF;\n", ''],
    ["  IF OLD.stare = 'retrasa' AND (NEW.stare <> 'retrasa' OR NEW.motiv_retragere IS DISTINCT FROM OLD.motiv_retragere\n                                 OR NEW.retrasa_de IS DISTINCT FROM OLD.retrasa_de OR NEW.retrasa_la IS DISTINCT FROM OLD.retrasa_la) THEN\n    RAISE EXCEPTION 'ctc: o unitate retrasă rămâne retrasă' USING ERRCODE = '23514';\n  END IF;\n", '']]],
  ['M16 retragerea nu pune retrasa_de / retrasa_la (CHECK-ul refuză o retragere legitimă)', [["  IF OLD.stare = 'activa' AND NEW.stare = 'retrasa' THEN\n    NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();\n  END IF;\n", '']]],
  ['M17 view-ul fără „schimbat”', [["             WHEN kc.amprenta IS DISTINCT FROM public.fn_ctc_pccvi_amprenta(c.id) THEN 'schimbat'\n", '']]],
  ['M18 tronson fără km acceptat', [["  CONSTRAINT ctc_carte_unitati_tip_km_ck CHECK (tip NOT IN ('tronson', 'etapa_montaj', 'subtraversare', 'portiune_probata') OR localizare <> 'fara_km'),\n", '']]],
  ['M19 volumele fără Conductă acceptate', [["  SELECT p IS NOT NULL AND cardinality(p) >= 1 AND 'conducta' = ANY (p)\n", '  SELECT p IS NOT NULL AND cardinality(p) >= 1\n']]],
  ['M20 fără pasul „configurația întâi” la unități', [["  IF NOT FOUND THEN\n    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea unităților' USING ERRCODE = '23514';\n  END IF;\n  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN", "  IF NOT FOUND THEN v_cfg.volume := ARRAY['conducta']; END IF;\n  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN"]]],
  ['M21 scrierea directă fără cont logat acceptată (garda unităților)', [["  IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'ctc: unitățile cărții se scriu doar de un cont logat' USING ERRCODE = '42501';\n  END IF;\n  IF TG_OP = 'INSERT' THEN\n    NEW.creat_de := auth.uid(); NEW.creat_la := now();\n    IF NEW.stare", "  IF TG_OP = 'INSERT' THEN\n    NEW.creat_de := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'); NEW.creat_la := now();\n    IF NEW.stare"]]],
  ['M22 identificatorul PCCVI poate fi schimbat', [["  ELSIF NEW.carte_id <> OLD.carte_id OR NEW.identificator <> OLD.identificator OR NEW.sursa <> OLD.sursa\n        OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN", '  ELSIF NEW.carte_id <> OLD.carte_id THEN']]],
  ['M23 tipul PCCVI din afara listei acceptat (CHECK-ul rândului scos)', [["  tip_cerinta        text NOT NULL CHECK (tip_cerinta = ANY (public.fn_ctc_pccvi_tipuri())),", '  tip_cerinta        text NOT NULL,']]],
  ['M24 ordinea unităților nu crește', [["  SELECT coalesce(max(u.ordine), 0) + 10 INTO v_ordine FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte;", '  v_ordine := 10;']]],
  // Jakarinos r1
  ['M25 segmentele cu alte chei trec (NULL-urile nu refuză)', [["       OR (SELECT string_agg(k, ',' ORDER BY k COLLATE \"C\") FROM jsonb_object_keys(e) k) IS DISTINCT FROM 'de_la_m,pana_la_m'\n       OR jsonb_typeof(e -> 'de_la_m') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'pana_la_m') IS DISTINCT FROM 'number'\n       OR NOT ((e ->> 'de_la_m') ~ '^[0-9]{1,9}$') OR NOT ((e ->> 'pana_la_m') ~ '^[0-9]{1,9}$') THEN",
    "       OR (SELECT count(*) FROM jsonb_object_keys(e)) <> 2\n       OR jsonb_typeof(e -> 'de_la_m') <> 'number' OR jsonb_typeof(e -> 'pana_la_m') <> 'number'\n       OR (e ->> 'de_la_m') !~ '^[0-9]{1,9}$' OR (e ->> 'pana_la_m') !~ '^[0-9]{1,9}$' THEN"],
    ["    IF v_de IS NULL OR v_pana IS NULL OR v_de >= v_pana OR v_de < v_prev THEN RETURN false; END IF;", "    IF v_de >= v_pana OR v_de < v_prev THEN RETURN false; END IF;"]]],
  ['M26 amprenta PCCVI concatenată cu separator (ambiguă)', [["  SELECT md5(jsonb_agg(jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta, r.stare)\n                       ORDER BY r.identificator COLLATE \"C\", r.id)::text)",
    "  SELECT md5(string_agg(r.identificator || '|' || r.tip_cerinta || '|' || r.descriere || '|' || r.faza_determinanta::text || '|' || coalesce(r.piesa_ceruta, '') || '|' || r.stare, chr(10) ORDER BY r.identificator COLLATE \"C\", r.id))"]]],
  ['M27 configurația poate scoate un volum cu unități active', [["  IF EXISTS (SELECT 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume))) THEN", '  IF false THEN']]],
  ['M28 proiectul cărții nu e înghețat (fără trigger-ul pe ctc_carti)', [['CREATE TRIGGER trg_ctc_carti_proiect_inghetat BEFORE UPDATE OF proiect_id ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_carti_proiect_inghetat();\n', '']]],
  ['M29 garda configurațiilor acceptă scrierea fără cont logat', [["  IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'ctc: configurațiile cărții se scriu doar de un cont logat' USING ERRCODE = '42501';\n  END IF;\n  IF TG_OP = 'INSERT' THEN\n    NEW.creat_de := auth.uid(); NEW.creat_la := now();\n    IF NEW.stare <> 'activa'", "  IF TG_OP = 'INSERT' THEN\n    NEW.creat_de := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'); NEW.creat_la := now();\n    IF NEW.stare <> 'activa'"]]],
  // (garda fără comparația imaginii ȘI fără stampila inlocuita_la: altfel CHECK-ul inlocuita_ck ar prinde singur schimbarea — mutant echivalent)
  ['M30 garda configurațiilor lasă motivul să se schimbe', [["  IF to_jsonb(NEW) - 'stare' - 'inlocuita_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'inlocuita_la'\n     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'inlocuita') THEN", "  IF NEW.carte_id <> OLD.carte_id THEN"],
    ["  NEW.inlocuita_la := now();\n  RETURN NEW;\nEND $f$;\nREVOKE ALL ON FUNCTION public.fn_ctc_config_garda()", "  RETURN NEW;\nEND $f$;\nREVOKE ALL ON FUNCTION public.fn_ctc_config_garda()"]]],
  ['M31 garda confirmărilor acceptă scrierea fără cont logat', [["  IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'ctc: confirmarea PCCVI se scrie doar de un cont logat' USING ERRCODE = '42501';\n  END IF;\n  IF TG_OP = 'UPDATE' AND NEW.carte_id <> OLD.carte_id THEN", "  IF TG_OP = 'UPDATE' AND NEW.carte_id <> OLD.carte_id THEN"],
    ['  NEW.confirmat_de := auth.uid(); NEW.confirmat_la := now();\n  RETURN NEW;', "  NEW.confirmat_de := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'); NEW.confirmat_la := now();\n  RETURN NEW;"]]],
  ['M32 view-ul dă rânduri și fără dreptul scheletului', [["\n WHERE public.fn_ctc_drept(false);", '\n ;']]],   // pe rând nou: rândul dinainte e comentariu
]
// un mutant care nu se poate CONSTRUI (textul căutat nu mai e în migrare) sau care nu se APLICĂ e o eroare a harness-ului, nu un mutant prins
// (Jakarinos #1242 r2 P2: M10 / M11 rămăseseră pe textul vechi și erau numărați „prinși” prin excepție)
for (const [nume, inl] of MUTANTI) {
  let text
  try { text = FARA_POST(aplica(MIG, inl)) } catch (e) { ok(false, `${nume}: mutantul nu se construiește (${e.message.slice(0, 120)})`); continue }
  let ab
  try { ab = await comport(text) } catch (e) { ok(false, `${nume}: excepție în harness (${e.message.slice(0, 120)})`); continue }
  if (ab.length && ab[0].startsWith('aplicare: ')) { ok(false, `${nume}: mutantul nu se aplică — nu e un mutant comportamental (${ab[0].slice(0, 120)})`); continue }
  ok(ab.length > 0, `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 150)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 SELECT pentru anon pe un tabel nou', [['GRANT SELECT ON public.ctc_profiluri, public.ctc_profil_versiuni, public.ctc_profil_pozitii, public.ctc_carte_configuratii, public.ctc_carte_unitati,\n  public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari TO authenticated;', 'GRANT SELECT ON public.ctc_profiluri, public.ctc_profil_versiuni, public.ctc_profil_pozitii, public.ctc_carte_configuratii, public.ctc_carte_unitati,\n  public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari TO authenticated;\nGRANT SELECT ON public.ctc_pccvi_confirmari TO anon;']], /postconditie: tabelul ctc_pccvi_confirmari/],
  ['S2 RPC-ul de configurație SECURITY INVOKER', [["RETURNS public.ctc_carte_configuratii\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$", "RETURNS public.ctc_carte_configuratii\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$"]], /postconditie: functia public\.fn_ctc_config_noua/],
  ['S3 fără trigger-ul de refuz al ștergerii', MUTANTI[7][1], /postconditie: trigger-ul ctc_carte_unitati\.trg_ctc_unitati_fara_stergere/],
  ['S4 politica unităților deschisă', MUTANTI[13][1], /postconditie: politica de citire a tabelului ctc_carte_unitati/],
  ['S5 USAGE pe o secvență pentru authenticated', [['CREATE POLICY ctc_profiluri_select', 'GRANT USAGE ON SEQUENCE public.ctc_carte_unitati_id_seq TO authenticated;\nCREATE POLICY ctc_profiluri_select']], /postconditie: secventele tabelelor noi/],
  ['S6 view-ul fără security_invoker', [['CREATE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS', 'CREATE VIEW public.v_ctc_carte_schelet AS']], /postconditie: v_ctc_carte_schelet/],
  ['S7 seed-ul cu o poziție lipsă', [["  ('e_pv_subcontractor',          950, 'electrice', 'II',  'PV-urile subcontractorului (formularul lui), pe faze',                      NULL, 'faza',     'atasat',  'conditionat',  'volum_contractat', 'lucrare_ascunsa', 'bloc_unitate', '{subcontractor,sef_santier,diriginte}', NULL)", "  ('e_pv_subcontractor',          950, 'electrice', 'II',  'PV-urile subcontractorului (formularul lui), pe faze',                      NULL, 'faza',     'atasat',  'conditionat',  'volum_contractat', 'lucrare_ascunsa', 'bloc_unitate', '{subcontractor,sef_santier,diriginte}', NULL),\n  ('e_pv_subcontractor_2',        960, 'electrice', 'II',  'dublura',                      NULL, 'faza',     'atasat',  'optional',  NULL, NULL, 'bloc_unitate', '{}', NULL)"]], /postconditie: seed-ul profilului transgaz v1/],
  ['S8 garda unităților cu EXECUTE pentru authenticated', [['COMMENT ON FUNCTION public.fn_ctc_unitate_garda()', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_unitate_garda() TO authenticated;\nCOMMENT ON FUNCTION public.fn_ctc_unitate_garda()']], /postconditie: functia public\.fn_ctc_unitate_garda/],
  ['S9 o funcție nouă cheamă altceva (predicatul 20261222b)', [["  SELECT p_carte IS NOT NULL AND public.fn_ctc_drept(p_scriere)\n", "  SELECT p_carte IS NOT NULL AND public.fn_ctc_drept(p_scriere) AND public.fn_ctc_autorizatii_drept() IS NOT NULL\n"]], /cheama in afara auth\.uid\(\) si a functiilor proprii: (public\.)?fn_ctc_autorizatii_drept\(\)/],
  ['S10 indexul unic al codului fără filtrul „activa”', [['CREATE UNIQUE INDEX ctc_carte_unitati_cod_uq ON public.ctc_carte_unitati (carte_id, cod) WHERE stare = \'activa\';', 'CREATE UNIQUE INDEX ctc_carte_unitati_cod_uq ON public.ctc_carte_unitati (carte_id, cod);']], /postconditie: indexurile unice partiale/],
  ['S11 fără trigger-ul proiectului înghețat pe ctc_carti', MUTANTI.find(m => m[0].startsWith('M28'))[1], /postconditie: triggerele ctc_carti/],
  ['S12 trigger-ul proiectului înghețat pe toate coloanele (nu doar proiect_id)', [['CREATE TRIGGER trg_ctc_carti_proiect_inghetat BEFORE UPDATE OF proiect_id ON public.ctc_carti', 'CREATE TRIGGER trg_ctc_carti_proiect_inghetat BEFORE UPDATE ON public.ctc_carti']], /postconditie: trigger-ul ctc_carti\.trg_ctc_carti_proiect_inghetat/],
  ['S13 seed-ul cu o poziție modificată', [["('p1_wps',                      330, 'conducta', 'I', 'WPS — specificațiile procedurilor de sudare',                                 NULL, 'proiect',  'atasat',  'optional',", "('p1_wps',                      330, 'conducta', 'I', 'WPS — specificațiile procedurilor de sudare',                                 NULL, 'proiect',  'atasat',  'cerut',"]], /seed-ul profilului transgaz v1 nu are amprenta livrata/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  const r = await livreaza(db, aplica(MIG, inl))
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const CONFIG_TOT_NECUNOSCUT = `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); SELECT public.fn_ctc_config_noua(1, 1, '{"plansa_pvla":"necunoscut","forma_tabel_sudura":"necunoscut","locul_probelor":"necunoscut","cuplari_dupa_proba_finala":"necunoscut","inchidere_dupa_proba_finala":"necunoscut","locul_etalonarilor":"necunoscut","isc_pe_fd":"necunoscut","informare_autoritati":"necunoscut","pachet_proba":"necunoscut","pachet_lansare":"necunoscut","numerotare":{"pvrc":"necunoscut","pvla":"necunoscut","pv_proba":"necunoscut","fd_proba":"necunoscut","pvv":"necunoscut","tabel_sudura":"necunoscut","buletin_vt":"necunoscut","decizie":"necunoscut"},"volume":["conducta"]}'::jsonb, 'x'); SELECT set_config('request.jwt.claim.sub', '', false);`
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  existaDeja: async (db, t) => { await db.exec(`CREATE TABLE public.ctc_pccvi_vechi (id int)`); return livreaza(db, t) },
  triggerStrain: async (db, t) => { await db.exec(`CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()`); return livreaza(db, t) },
  revDate: async (db, t) => { await livreaza(db, MIG); await db.exec(CONFIG_TOT_NECUNOSCUT); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ SELECT 'x'::text $f$;`); return revino(db, t) },
  revTrigger: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_carte_unitati DISABLE TRIGGER trg_ctc_unitate_garda'); return revino(db, t) },
  revDep: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_foloseste() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_drept(false) $f$;`); return revino(db, t) },
  revProfilV2: async (db, t) => { await livreaza(db, MIG); await db.exec(`INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (1, 2, 'ciorna', 'v2')`); return revino(db, t) },
  // S2b (20270121a)
  faraS2b: async (db, t) => { await db.exec(SCOATE_S2B); return livreaza(db, t) },
  strainNecunoscut: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_autorizatii_zz() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$`); return livreaza(db, t) },
  aplicaPesteS2b: (db, t) => livreaza(db, t),
  revPesteS2b: async (db, t) => { await livreaza(db, MIG); return revino(db, t) },
  revDepStraina: async (db, t) => {
    await livreaza(db, MIG)
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_responsabil_retrage(p_id bigint, p_motiv text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN IF NOT public.fn_ctc_drept(true) THEN RETURN NULL; END IF; RETURN p_id; END $f$`)
    return revino(db, t)
  },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270122a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără refuzul „obiectele există deja” pe prefix', 'mig', [["     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace\n                 AND (c.relname LIKE 'ctc\\_profil%' OR c.relname LIKE 'ctc\\_carte\\_%' OR c.relname LIKE 'ctc\\_pccvi%'))\n", '']], 'existaDeja'],
  ['P3 migrare: fără verificarea trigger-elor ctc_carti', 'mig', [["  IF v_rau IS DISTINCT FROM 'ctc_carti_updated_at' THEN\n    RAISE EXCEPTION '20270122a: triggerele ctc_carti difera de 20260930h: %', coalesce(v_rau, '(niciunul)');\n  END IF;\n", '']], 'triggerStrain'],
  ['R1 revenire: fără refuzul pe date de proiect', 'rev', [["  IF v_date > 0 THEN\n    RAISE EXCEPTION '20270122a revenire: exista % randuri de proiect", "  IF false THEN\n    RAISE EXCEPTION '20270122a revenire: exista % randuri de proiect"]], 'revDate'],
  ['R2 revenire: fără corp_md5', 'rev', [['     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);', "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);"]], 'revCorp'],
  ['R3 revenire: fără starea trigger-ului', 'rev', [["                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0) THEN\n      RAISE EXCEPTION '20270122a revenire: trigger-ul", "                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgqual IS NULL AND tg.tgnargs = 0) THEN\n      RAISE EXCEPTION '20270122a revenire: trigger-ul"]], 'revTrigger'],
  ['R4 revenire: fără verificarea dependențelor textuale', 'rev', [["                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", '                     AND false) THEN']], 'revDep'],
  ['R5 revenire: fără refuzul pe seed-ul schimbat (o versiune de profil în plus s-ar pierde)', 'rev', [["  IF (SELECT count(*) FROM public.ctc_profiluri) <> 1 OR (SELECT count(*) FROM public.ctc_profil_versiuni) <> 1 OR (SELECT count(*) FROM public.ctc_profil_pozitii) <> 60\n     OR (SELECT md5(", "  IF false AND (SELECT md5("]], 'revProfilV2'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}
console.log('   pe alinierea la S2b (20270121a): gărzile noi și excluderea EXACTĂ, după nume')
for (const [nume, fisier, inl, scenariu, originalAplica] of [
  ['P4 migrare: fără cererea S2b în $pre$', 'mig', [["    RAISE EXCEPTION '20270122a: 20270121a (CTC S2b: ctc_responsabili, fn_ctc_responsabil_*, fn_sud_drept_buletine) lipseste sau nu are amprentele livrate; S0a se aplica DUPA S2b; nimic schimbat';\n", '']], 'faraS2b', false],
  ['P5 migrare: fără refuzul fn_ctc_ străine necunoscute', 'mig', [["  IF v_necunoscute IS NOT NULL THEN\n", '  IF false THEN\n']], 'strainNecunoscut', false],
  ['P6 migrare: $post$ cu filtrul vechi pe prefix (apelanții)', 'mig', [["AND p.proname <> ALL (v_straine)\n     AND p2.pronamespace NOT IN", "AND p.proname NOT LIKE 'fn\\_ctc\\_autoriza%'\n     AND p2.pronamespace NOT IN"]], 'aplicaPesteS2b', true],
  ['R6 revenire: $post$ cu filtrul vechi pe prefix', 'rev', [["AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (v_straine))", "AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname NOT LIKE 'fn\\_ctc\\_autoriza%')"]], 'revPesteS2b', true],
  ['R7 revenire: dependențele textuale cu prefixul fn_ctc_ în loc de v_proprii', 'rev', [["                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))", "                     AND NOT (n.nspname = 'public' AND p.proname LIKE 'fn\\_ctc\\_%')"]], 'revDepStraina', false],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && (originalAplica ? /^APLICAT/.test(ro) && /^REFUZ/.test(rm) : /^REFUZ/.test(ro)), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}
// (garda „obiectele S2b încă acolo” din $post$ al revenirii nu are mutant comportamental: revenirea nu scoate nimic din S2b — plasă declarată)

console.log(esec ? `\nEȘEC: ${esec} verificări picate` : '\nTOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
