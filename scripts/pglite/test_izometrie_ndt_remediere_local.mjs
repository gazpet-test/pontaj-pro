// Proba LOCALĂ a migrării 20270120a (Izometrie NDT: remedierea numerotată R2, R3… a sudurii) pe PGlite — NU atinge nicio bază reală.
// Baza = „producția de după 20270116a” (30.11.2026): scheletele 20270114a + 20270115b + 20270116a, seed-ul sintetic, apoi 20270114a, 20270115b și
//   20270116a livrate ca runnerul (plafonul extins, marcajele, pasul L15 v2 real). 20270120a se livrează la fel; revenirea cu 2000.
// 0. validatorul runnerului (15000 + --plafon-extins / 2000), fișiere LF fără BOM, detectorul porților, amprentele md5 calculate din texte: constantele
//    20270114a din migrare și revenire, constantele 20270116a (exportul + cele 3 ajutătoare) din migrare și revenire, constantele corpurilor noi,
//    corpurile din revenire = textele 20270114a (verbatim), corpul nou al confirmării = corpul 20270114a + EXACT coloana remediere.
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, 20270116a lipsă / derivată, corp derivat, coloană existentă, rând „R1” pe date, reaplicare) — nimic schimbat.
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270120a_izometrie_ndt_remediere.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT = dry-run-ul (valorile așteptate scrise de mână acolo) + verificările de aici: BACKFILL-ul (identitățile fantomă „T12S438R2” scrise de
//    normalizatorul vechi ÎNAINTE de migrare sunt re-normalizate), confirmarea scrie remediere, paritatea cu cazurile replicilor (cazuri_cod_sql.json),
//    CHECK-ul, eliminarea, revenirea cu / fără rânduri numerotate.
// 4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (date numerotate, corp schimbat, obiect lipsă / în plus, porți) — nimic schimbat.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul / verificările îi prind), structurali (postcondițiile / CHECK-ul), pe gărzi (P / R).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_ndt_remediere_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 'ndtr_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270120a_izometrie_ndt_remediere', NUME_REV = NUME + '_ROLLBACK'
const NUME14 = '20270114a_izometrie_buletine_ndt', NUME15 = '20270115b_izometrie_ndt_citiri', NUME16 = '20270116a_izometrie_coordonate_clase_subcontr'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_MIG14 = `supabase/migrations/${NUME14}.sql`, F_SCHELET14 = `supabase/tests/${NUME14}_schelet.sql`
const F_MIG15 = `supabase/migrations/${NUME15}.sql`, F_SCHELET15 = `supabase/tests/${NUME15}_schelet.sql`
const F_MIG16 = `supabase/migrations/${NUME16}.sql`, F_SCHELET16 = `supabase/tests/${NUME16}_schelet.sql`
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql', F_CAZURI = 'scripts/ctc/ndt_import/cazuri_cod_sql.json'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY)
const MIG14 = citeste(F_MIG14), SCHELET14 = citeste(F_SCHELET14), MIG15 = citeste(F_MIG15), SCHELET15 = citeste(F_SCHELET15)
const MIG16 = citeste(F_MIG16), SCHELET16 = citeste(F_SCHELET16)
const FIXTURI = citeste(F_FIXTURI), CAZURI = JSON.parse(citeste(F_CAZURI))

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

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

// ── conturile (sintetice) și datele: aceleași ca proba 20270115b ──
const U = {
  OWNER: '00000000-0000-4000-8000-0000000000d1', MPA: '00000000-0000-4000-8000-0000000000d2', MPB: '00000000-0000-4000-8000-0000000000d3',
  EXE: '00000000-0000-4000-8000-0000000000d4', CTC: '00000000-0000-4000-8000-0000000000d5', NOMOD: '00000000-0000-4000-8000-0000000000d6',
}
const PA = 101, PB = 102, TA12 = 1201, TB12 = 2201, KA = 5001, KB = 5002
const SEED = `
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('${U.OWNER}', 'OWNER', true, NULL), ('${U.MPA}', 'MPA', false, 9001),
  ('${U.MPB}', 'MPB', false, 9002), ('${U.EXE}', 'EXE', false, NULL), ('${U.CTC}', 'CTC', false, NULL), ('${U.NOMOD}', 'NOMOD', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.EXE}', 'executie', 'editor'), ('${U.CTC}', 'ctc', 'editor'),
  ('${U.NOMOD}', 'logistica', 'admin');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (${PA}, 'TEST-A', 'Proiect A', 9001), (${PB}, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) VALUES (${TA12}, ${PA}, 'TR12'), (${TB12}, ${PB}, 'TR12');
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod, km_start_m, revizie, cod_document_full, updated_at)
  VALUES (${KA}, ${PA}, ${TA12}, 'PL-A', 1200.5, 1, 'DOC-A', '2026-11-20 10:00:00+02'), (${KB}, ${PB}, ${TB12}, 'PL-B', 0, 0, 'DOC-B', '2026-11-20 10:00:00+02');
INSERT INTO public.executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica, sudura_cod, lungime_m, tip, sarja)
  VALUES (71, ${KA}, 1, 'teava', 'S-1', 'T12S1', 12.5, 'T', 'SJ1'), (72, ${KA}, 2, 'teava', 'S-2', 'T12S2', 11.75, 'T', 'SJ1');`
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
// baza „de după 20270116a” (fără 20270120a); { fara16: true } = doar 20270114a + 20270115b (producția dinainte de 30.11: migrarea trebuie să refuze)
async function bazaNoua({ fara16 = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET14)
  await db.exec(SCHELET15)
  await db.exec(SCHELET16)
  await db.exec(SEED)
  for (const [t, n] of [[MIG14, NUME14], [MIG15, NUME15], ...(fara16 ? [] : [[MIG16, NUME16]])]) {
    const a = await livreaza(db, t, { nume: n })
    if (!a.ok) throw new Error(`${n} nu se aplică pe baza probei: ` + a.eroare)
  }
  return db
}

// starea obiectelor (pentru „nimic schimbat”): relațiile public + storage, funcțiile (corp, ACL, DEFINER, volatilitate), constrângerile, coloanele,
// politicile, ștampilele porților, rândurile sud_ (număr + conținut)
const TABELE = ['sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
  'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor']
const stare = async db => {
  const s = (await db.query(`SELECT
    (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace IN ('public'::regnamespace, 'storage'::regnamespace)) AS rel,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text || ':' || p.provolatile::text, ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid), ',' ORDER BY c.conrelid::regclass::text, c.conname)
       FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace) AS con,
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attrelid::regclass::text, a.attnum)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
       ',' ORDER BY p.polrelid::regclass::text, p.polname) FROM pg_policy p) AS pol,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_izo\\_porti%') AS stampile`)).rows[0]
  for (const t of TABELE) {
    const e = (await db.query(`SELECT to_regclass('public.${t}') IS NOT NULL AS e`)).rows[0].e
    s[t] = e ? (await db.query(`SELECT count(*)::int AS n, coalesce(md5(string_agg(to_jsonb(r)::text, ',' ORDER BY to_jsonb(r)::text)), '-') AS m FROM public.${t} r`)).rows[0] : 'LIPSA'
  }
  return s
}
const sudOk = async db => (await db.query(`SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'sud\\_%' AND relkind = 'r')::int AS t,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_sud\\_%')::int AS f,
  (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)::int AS c`)).rows[0]

// ── rularea ca un cont: JWT-ul ca PostgREST, AMBELE surse; implicit ROLLBACK, cu { commit: true } rămâne ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated', commit = false } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    const id = (await db.query(`SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (uid ? id.uid !== uid : id.uid !== null) || id.bypass) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec(commit ? 'COMMIT' : 'ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
const sha = s => createHash('sha256').update(s).digest('hex')
const urca = (db, cont, cale) => ca(db, cont, `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', $1, auth.uid(), auth.uid()::text)`, [cale], { commit: true })
const incarca = (db, cont, numar, cale, amprenta, data = '2026-10-06') => ca(db, cont, `SELECT public.fn_sud_buletin_incarca($1::bigint, 'PA-UT', $2, $3::date, 'LAB', $4, 'b.pdf', $5, NULL, NULL) AS id`,
  [TA12, numar, data, cale, amprenta], { commit: true })
const confirma = (db, cont, id, randuri) => ca(db, cont, `SELECT public.fn_sud_buletin_confirma($1::bigint, 1, $2::jsonb) AS n`, [id, JSON.stringify(randuri)], { commit: true })
const R = (cod, rezultat = 'acceptat', data = '2026-10-05') => ({ cod_raw: cod, rezultat, data_inspectie: data })
const randuri = async (db, id) => q(db, `SELECT ordine, cod_raw, stare_cod, motiv_cod, cheie, sufix, refacuta, ${'remediere'} FROM public.sud_buletin_randuri WHERE buletin_id = $1 ORDER BY ordine`, [id])
const randuriVechi = async (db, id) => q(db, `SELECT ordine, cod_raw, stare_cod, motiv_cod, cheie, sufix, refacuta FROM public.sud_buletin_randuri WHERE buletin_id = $1 ORDER BY ordine`, [id])
const rez = r => r.map(x => [x.cod_raw, x.stare_cod, x.motiv_cod, x.cheie, x.sufix, x.refacuta, x.remediere].join(':')).join(' | ')

// ── un buletin confirmat ÎNAINTE de migrare, cu identități fantomă (normalizatorul vechi): S438 / S438R / S438R2 + T12S5/AR3 ──
const FANTOMA = [R('GAZPET TR12 S438', 'respins', '2026-10-01'), R('GAZPET TR12 S438R', 'respins', '2026-10-03'), R('GAZPET TR12 S438R2'), R('T12S5/AR3'), R('T12S50A'), R('GAZPET TR13 S5R2', 'respins')]
async function seedFantoma(db, nume = 'f1', numar = 'F-1') {
  let r = await urca(db, 'MPA', `${PA}/${TA12}/${nume}.pdf`); if (r.code) throw new Error('urcare: ' + r.message)
  r = await incarca(db, 'MPA', numar, `${PA}/${TA12}/${nume}.pdf`, sha(nume)); if (r.code) throw new Error('incarca: ' + r.message)
  const id = Number(r.rows[0].id)
  r = await confirma(db, 'MPA', id, FANTOMA); if (r.code) throw new Error('confirma: ' + r.message)
  return id
}
// (null → '' în join; coloana remediere lipsă → '' la final)
const ASTEPTAT_VECHI = 'GAZPET TR12 S438:ok::T12S438::false: | GAZPET TR12 S438R:ok::T12S438::true: | GAZPET TR12 S438R2:ok::T12S438R2:R2:false: | T12S5/AR3:ok::T12S5/AR3:/AR3:false: | T12S50A:ok::T12S50A:A:false: | GAZPET TR13 S5R2:nepotrivit:alt_tronson::R2:false:'
const ASTEPTAT_NOU = 'GAZPET TR12 S438:ok::T12S438::false:0 | GAZPET TR12 S438R:ok::T12S438::true:1 | GAZPET TR12 S438R2:ok::T12S438::true:2 | T12S5/AR3:ok::T12S5/A:/A:true:3 | T12S50A:ok::T12S50A:A:false:0 | GAZPET TR13 S5R2:nepotrivit:alt_tronson:::true:2'

// ── verificările de comportament (în plus față de dry-run): lista abaterilor (goală = bine); așteptatul scris de mână (L25) ──
async function verifica(db, idFantoma) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 260))) }
  try {
    // 1. backfill-ul: rândurile scrise ÎNAINTE de migrare (identități fantomă) au fost re-normalizate pe toate coloanele derivate
    if (idFantoma) {
      const r = rez(await randuri(db, idFantoma))
      asteapta(r === ASTEPTAT_NOU, 'backfill: rândurile fantomă (S438R2 → T12S438 remediere 2, /AR3 → T12S5/A remediere 3, alt tronson cu R2) re-normalizate', r)
    }
    // 2. confirmarea nouă scrie remediere din normalizator; clientul vechi (payload fără câmp nou) merge la fel
    let r = await urca(db, 'MPA', `${PA}/${TA12}/n1.pdf`); asteapta(!r.code, 'MPA urcă n1', r)
    r = await incarca(db, 'MPA', 'N-1', `${PA}/${TA12}/n1.pdf`, sha('n1')); asteapta(!r.code, 'MPA încarcă N-1', r)
    const b1 = Number(r.rows?.[0]?.id)
    r = await confirma(db, 'MPA', b1, FANTOMA); asteapta(r.rows?.[0]?.n === 6, 'MPA confirmă 6 rânduri (payload-ul vechi, fără remediere)', r)
    const rr = rez(await randuri(db, b1))
    asteapta(rr === ASTEPTAT_NOU, 'confirmarea: aceleași rânduri ca backfill-ul (R → 1, R2 → 2, /AR3 → 3, A → 0, alt tronson cu R2)', rr)
    r = await q(db, `SELECT count(DISTINCT cheie)::int AS n FROM public.sud_buletin_randuri WHERE buletin_id = $1 AND cheie LIKE 'T12S438%'`, [b1])
    asteapta(r[0].n === 1, 'originalul și remedierile S438 au O SINGURĂ cheie', r)
    // 3. R1 / R0 = nepotrivit remediere_ambigua la confirmare (nu identitate fantomă, nu remediere ghicită)
    r = await urca(db, 'MPA', `${PA}/${TA12}/n2.pdf`); r = await incarca(db, 'MPA', 'N-2', `${PA}/${TA12}/n2.pdf`, sha('n2'))
    const b2 = Number(r.rows?.[0]?.id)
    r = await confirma(db, 'MPA', b2, [R('T12S438R1'), R('T12S438R0'), R('T12S438AR1')]); asteapta(r.rows?.[0]?.n === 3, 'MPA confirmă rândurile R1 / R0', r)
    const r2 = await randuri(db, b2)
    asteapta(r2.every(x => x.stare_cod === 'nepotrivit' && x.motiv_cod === 'remediere_ambigua' && x.cheie === null && x.remediere === 0 && x.refacuta === false), 'R1 / R0 / AR1 = nepotrivit remediere_ambigua, fără cheie', rez(r2))
    // 4. paritatea cu cazurile replicilor (Python / JS): ieșirea SQL = „asteptat” din cazuri_cod_sql.json (regenerat pe funcția nouă)
    let dif = 0
    for (const c of CAZURI.cazuri) {
      const s = (await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n', [c.in, c.tronson]))[0].n
      if (JSON.stringify(sort(s)) !== JSON.stringify(sort(c.asteptat))) { dif++; if (dif <= 3) ab.push(`paritate ${JSON.stringify(c.in)}/${c.tronson}: SQL ${JSON.stringify(s)} ≠ ${JSON.stringify(c.asteptat)}`) }
    }
    asteapta(dif === 0 && CAZURI.cazuri.some(c => c.asteptat?.remediere >= 2) && CAZURI.cazuri.some(c => c.asteptat?.motiv === 'remediere_ambigua'),
      `paritatea cu cazuri_cod_sql.json (${CAZURI.cazuri.length} cazuri; cu R2 și cu remediere_ambigua)`, dif)
    // 5. eliminarea refuză codul remediat (R, R2) și cel ambiguu; acceptă originalul pe cheia comună
    for (const c of ['T12S438R', 'T12S438R2', 'T12S438R1']) { r = await ca(db, 'MPA', `SELECT public.fn_sud_sudura_elimina(${TA12}, $1, 'motiv', NULL) AS id`, [c]); asteapta(r.code === '22023', `eliminarea cu ${c} = 22023`, r) }
    r = await ca(db, 'MPA', `SELECT public.fn_sud_sudura_elimina(${TA12}, 'GAZPET TR12 S438', 'cupon', NULL) AS id`, [], { commit: true }); asteapta(!r.code, 'eliminarea pe original = ok', r)
    r = await q(db, `SELECT cheie FROM public.sud_suduri_eliminate WHERE id = $1`, [Number(r.rows?.[0]?.id)]); asteapta(r[0]?.cheie === 'T12S438', 'marcajul pe cheia fără remediere', r)
    // 6. CHECK-ul (ca postgres): refacuta ↔ remediere, 0..9
    for (const [nume, sql] of [['remediere 2 fără refacuta', `UPDATE public.sud_buletin_randuri SET refacuta = false WHERE buletin_id = ${b1} AND remediere = 2`],
      ['refacuta fără remediere', `UPDATE public.sud_buletin_randuri SET remediere = 0 WHERE buletin_id = ${b1} AND remediere = 1`],
      ['remediere 10', `UPDATE public.sud_buletin_randuri SET remediere = 10 WHERE buletin_id = ${b1} AND remediere = 2`]]) {
      await db.exec('BEGIN')
      try { await db.query(sql); ab.push(`CHECK: ${nume} a trecut`) } catch (e) { if (e.code !== '23514') ab.push(`CHECK: ${nume} = ${e.code}`) } finally { await db.exec('ROLLBACK') }
    }
    // 7. clientul: doar SELECT (RLS) pe rânduri, cu coloana nouă vizibilă celor cu drept de citire; scrierea directă refuzată
    r = await ca(db, 'EXE', `SELECT remediere FROM public.sud_buletin_randuri WHERE buletin_id = ${b1} AND remediere = 2 AND stare_cod = 'ok'`); asteapta(r.rows?.length === 1, 'EXE citește rândul ok cu remediere = 2', r)
    r = await ca(db, 'MPA', `UPDATE public.sud_buletin_randuri SET remediere = 5 WHERE buletin_id = ${b1} RETURNING id`); asteapta(r.code === '42501', 'UPDATE direct = 42501', r)
    r = await ca(db, null, `SELECT public.fn_sud_cod_normalizeaza('T1S1R2', 1)`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe normalizator', r)
  } catch (e) { ab.push('excepție în verificări: ' + String(e.message).slice(0, 200)) }
  return ab
}
function sort(o) { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o }

// ── dry-run-ul (clona) pe baza curentă: blocurile ok + TOTUL OK, nimic rămas ──
async function dryRun(db) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  const text = DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  if (text === DRY) throw new Error('dry-run: BEGIN negăsit')
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270120a \S+ ok/.test(n))
  const ramas = JSON.stringify(await stare(db)) !== JSON.stringify(s0)
  return { ok: !eroare && note.includes('DRY 20270120a TOTUL OK') && blocuri.length >= 7 && !ramas, eroare, blocuri: blocuri.length, ramas }
}

const faraComentarii = t => t.replace(/--[^\n]*/g, '')
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0 || t.indexOf(cap, i + 1) >= 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
const defin = (t, cap) => { const i = t.indexOf(cap); return t.slice(i, t.indexOf('END $f$;', i) + 8) }
console.log('0. validatorul runnerului, forma fișierelor, detectorul porților, amprentele md5 calculate din texte')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, 'scripts/pglite/test_izometrie_ndt_remediere_local.mjs']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '\r'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270120120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270120120000')
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // amprentele 20270114a (calculate din text) apar EXACT o dată în migrare (preflight) și o dată în revenire (post); cele noi: o dată în post și o dată în revenire (pre)
  const MIGc = faraComentarii(MIG), REVc = faraComentarii(REV)
  const aNorm14 = md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_cod_normalizeaza(')), aConf14 = md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_confirma('))
  const aNorm20 = md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(')), aConf20 = md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma('))
  ok(MIGc.split(aNorm14).length === 2 && MIGc.split(aConf14).length === 2 && MIGc.split(aNorm20).length === 2 && MIGc.split(aConf20).length === 2,
    `migrarea: amprentele 20270114a (${aNorm14.slice(0, 8)}, ${aConf14.slice(0, 8)}) și cele noi (${aNorm20.slice(0, 8)}, ${aConf20.slice(0, 8)}) apar EXACT o dată fiecare`)
  ok(REVc.split(aNorm20).length === 2 && REVc.split(aConf20).length === 2 && REVc.split(aNorm14).length === 2 && REVc.split(aConf14).length === 2,
    'revenirea: amprentele noi (pre) și cele 20270114a (post), câte o dată fiecare')
  // stratul 20270116a (producția de după 30.11.2026): exportul cu corpul 20270116a în preflight ȘI în postcondiții (migrare și revenire: neatins),
  // cele 3 ajutătoare 20270116a (INVOKER, fără EXECUTE pentru clienți) o dată în preflight; totul calculat din textul 20270116a de pe main
  const corp16 = cap => corp(MIG16, cap)
  const aExp16 = md5(corp16('CREATE OR REPLACE FUNCTION public.fn_sud_export_inregistreaza('))
  const aAj16 = ['fn_sud_doc_fisier_ok(', 'fn_sud_coord_rand_valid(', 'fn_sud_clasa_interval_valid('].map(c => md5(corp16('CREATE FUNCTION public.' + c)))
  ok(aExp16 === '027413e5b45bd549c4e626e1839a01ca' && MIGc.split(aExp16).length === 3 && REVc.split(aExp16).length === 3
    && aAj16.every(a => MIGc.split(a).length === 2) && !/2881656bdc951dd5d53318ccab93feba/.test(MIGc + REVc),
  `20270116a: exportul ${aExp16.slice(0, 8)} (= producția 30.11) în pre + post ale migrării și ale revenirii; ajutătoarele (${aAj16.map(a => a.slice(0, 8)).join(', ')}) o dată în preflight; amprenta 20270115b a exportului nu mai apare`)
  ok(/'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor'\)\) <> 12/.test(MIGc) && !/<> 7\b|<> 15\b/.test(MIGc + REVc)
    && (MIGc.match(/<> 12\b/g) || []).length === 3 && (MIGc.match(/<> 26\b/g) || []).length === 2 && (REVc.match(/<> 12\b/g) || []).length === 2 && (REVc.match(/<> 26\b/g) || []).length === 2
    && /izo-sud-doc/.test(MIGc) && /<> 26/.test(faraComentarii(DRY)) && !/<> 15\b/.test(faraComentarii(DRY)),
  'starea cerută = 12 tabele sud_ (lista explicită + LIKE) / 26 funcții fn_sud_ / bucket izo-sud-doc, în migrare (pre + post), revenire (pre + post) și dry-run; nicio urmă de 7 / 15')
  const blocRev = REV.slice(REV.indexOf('-- CORP_20270114A_INCEPUT\n') + '-- CORP_20270114A_INCEPUT\n'.length, REV.indexOf('\n-- CORP_20270114A_SFARSIT'))
  const def14 = (defin(MIG14, 'CREATE FUNCTION public.fn_sud_cod_normalizeaza(') + '\n' + defin(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_confirma(')).replace(/CREATE FUNCTION/g, 'CREATE OR REPLACE FUNCTION')
  ok(blocRev === def14, 'corpurile din revenire = textele 20270114a (verbatim, ambele funcții)')
  // corpul nou al confirmării = corpul 20270114a + EXACT coloana remediere (în lista de coloane și în valori)
  const nou = corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma('), vechi = corp(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_confirma(')
  ok(nou.split('sufix, refacuta, remediere, cheie, rezultat,').join('sufix, refacuta, cheie, rezultat,').split(", coalesce((v_n->>'remediere')::integer, 0), v_n->>'cheie', v_rez,").join(", v_n->>'cheie', v_rez,") === vechi,
    'corpul nou al confirmării = corpul 20270114a + doar coloana remediere (nicio altă schimbare)')
  // corpul nou al normalizatorului = corpul 20270114a + EXACT ramura remedierii numerotate + câmpul remediere în ieșiri
  const nn = corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('), nv = corp(MIG14, 'CREATE FUNCTION public.fn_sud_cod_normalizeaza(')
  const RAMURA = "  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');\n  IF v_m IS NOT NULL THEN\n    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz\n    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;\n    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');\n  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');\n  END IF;\n"
  const RAMURA_VECHE = "  IF right(v_suf, 1) = 'R' THEN v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', ''); END IF;\n"
  // (split / join, nu replace: textele SQL conțin „$'”, pe care String.replace l-ar interpreta ca tipar de înlocuire)
  ok(nn.split(RAMURA).length === 2 && nn.split(RAMURA).join(RAMURA_VECHE).split('; v_ref boolean := false; v_rem integer := 0;').join('; v_ref boolean := false;')
    .split(", 'refacuta', v_ref, 'remediere', v_rem);").join(", 'refacuta', v_ref);").split("'refacuta', v_ref, 'remediere', v_rem,\n").join("'refacuta', v_ref,\n") === nv,
  'corpul nou al normalizatorului = corpul 20270114a + ramura remedierii numerotate + câmpul remediere (nicio altă schimbare)')
  // L14 în revenire: LOCK pe sud_buletin_randuri ÎNAINTEA numărării, după verificarea stării, totul în $pre$
  const iL = REVc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iN = REVc.indexOf('SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE remediere >= 2;')
  ok(iL > REVc.indexOf('starea nu e cea pusa de migrare') && iL < iN && iN < REVc.indexOf('END $pre$;'), 'revenirea: verificarea stării → LOCK NOWAIT → numărarea rândurilor numerotate, toate în $pre$ (L14)')
  // L01 / L06 în migrare (Jakarinos r1 P1): LOCK ACCESS EXCLUSIVE NOWAIT pe sud_buletin_randuri ÎNAINTEA numărării „R0 / R1” pe date (după verificările
  // de structură), în $pre$, ținut până la COMMIT (postcondiția îl recitește din pg_locks); UN singur LOCK în migrare
  const iLM = MIGc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iNM = MIGc.indexOf("SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE sufix ~ 'R[01]$';")
  ok(MIGc.split('LOCK TABLE ').length === 2 && iLM > MIGc.indexOf('coloanele citite de backfill lipsesc') && iLM < iNM && iNM < MIGc.indexOf('END $pre$;')
    && MIGc.indexOf("l.mode = 'AccessExclusiveLock' AND l.granted") > MIGc.indexOf('DO $post$'),
  'migrarea: verificările de structură → LOCK ACCESS EXCLUSIVE NOWAIT → numărarea „R0 / R1” pe date, în $pre$; postcondiția cere lock-ul încă ținut (L01 / L06)')
  // regula replicilor: același regex de remediere în Python (cod_sudura.py) și JS (izoNdt.js) ca în SQL
  const py = citeste('scripts/ctc/ndt_import/cod_sudura.py'), js = citeste('src/lib/izoNdt.js')
  ok(/\^\(\.\*\)R\(\[0-9\]\)\$/.test(py) && /\^\(\.\*\)R\(\[0-9\]\)\$/.test(js) && /remediere_ambigua/.test(py) && /remediere_ambigua/.test(js),
    'replicile Python / JS au aceeași regulă textuală a remedierii numerotate (regexul și motivul)')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME15 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['normalizatorul cu alt corp (derivă)', {}, /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a/, `CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`],
  ['confirmarea SECURITY INVOKER', {}, /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a/, 'ALTER FUNCTION public.fn_sud_buletin_confirma(bigint, integer, jsonb) SECURITY INVOKER'],
  ['normalizatorul cu EXECUTE pentru anon', {}, /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon'],
  // stratul 20270116a derivat: exportul cu alt corp (ex. 20270116a revenită parțial), o ajutătoare 20270116a deschisă clienților, bucket-ul lipsă
  ['exportul cu alt corp decât 20270116a', {}, /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a/, `CREATE OR REPLACE FUNCTION public.fn_sud_export_inregistreaza(p_pachet bigint, p_tip text, p_fotografie jsonb, p_deblocare_id bigint, p_fisier_path text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`],
  ['ajutătoarea 20270116a cu EXECUTE pentru authenticated', {}, /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_doc_fisier_ok(bigint, bigint, text) TO authenticated'],
  // (ștergerea ca Storage API: marcajul storage.allow_delete_query, ca în schelet / producție — gărzile Supabase refuză DELETE-ul direct)
  ['bucket-ul izo-sud-doc lipsă', {}, /starea 20270114a \+ 20270115b \+ 20270116a lipseste/, `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.buckets WHERE id = 'izo-sud-doc'; SELECT set_config('storage.allow_delete_query', 'false', false)`],
  ['coloana remediere deja existentă', {}, /exista deja/, 'ALTER TABLE public.sud_buletin_randuri ADD COLUMN remediere integer'],
  ['coloana sufix lipsă', {}, /coloanele citite de backfill/, 'ALTER TABLE public.sud_buletin_randuri DROP COLUMN sufix'],
  ['un tabel sud_ în plus', {}, /starea 20270114a \+ 20270115b \+ 20270116a lipseste sau are obiecte sud_ in plus/, 'CREATE TABLE public.sud_zz (id int)'],
  ['o funcție fn_sud_ în plus', {}, /starea 20270114a \+ 20270115b \+ 20270116a lipseste/, `CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['armare persistentă a marcajului', {}, /armare persistenta refuzata/, `ALTER ROLE postgres SET gazpet.livrare_migrare = 'x'`],
]) {
  const b = await bazaNoua()
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  // fără 20270116a (doar 20270114a + 20270115b = producția dinainte de 30.11.2026) = refuz: migrarea cere starea de după 20270116a
  const b = await bazaNoua({ fara16: true })
  const s = await stare(b)
  const so = await sudOk(b)
  const r = await livreaza(b, MIG)
  ok(JSON.stringify(so) === '{"t":7,"f":15,"c":0}' && !r.ok && /starea 20270114a \+ 20270115b \+ 20270116a lipseste/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    `fără 20270116a (7 tabele / 15 funcții) = refuz, nimic schimbat: ${(r.eroare || 'APLICAT').slice(0, 100)}`)
  await b.close()
}
{
  // un rând „R1” pe date (scris de normalizatorul vechi) = refuz cu numărul rândurilor (decizie umană), nimic schimbat
  const b = await bazaNoua()
  await urca(b, 'MPA', `${PA}/${TA12}/r1.pdf`); const i = await incarca(b, 'MPA', 'R1-1', `${PA}/${TA12}/r1.pdf`, sha('r1'))
  await confirma(b, 'MPA', Number(i.rows[0].id), [R('T12S7R1'), R('T12S8R0')])
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /2 randuri au sufixul „R0” \/ „R1”/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'rânduri „R1” / „R0” pe date = refuz cu numărul lor, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 120))
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  ok(a.ok, 'aplicare pentru reaplicare' + (a.ok ? '' : ': ' + a.eroare))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /nu sunt cele din 20270114a \+ 20270115b \+ 20270116a|exista deja/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const idF = await seedFantoma(b)
  const rv = rez(await randuriVechi(b, idF))
  ok(rv === ASTEPTAT_VECHI, 'ÎNAINTE de migrare: normalizatorul vechi scrie identitățile fantomă (T12S438R2, T12S5/AR3, sufix R2 la alt tronson)' + (rv === ASTEPTAT_VECHI ? '' : ': ' + rv))
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  ok(g.note.some(m => /^20270120a: 3 randuri cu sufix „R<cifra>” se re-normalizeaza/.test(m)), 'preflight: anunță 3 rânduri de re-normalizat (S438R2, /AR3, alt tronson R2)')
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270120a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, scris aici independent de generator: coloana și constrângerea „creat”, cele două funcții „schimbat”; nimic pe executie_ / storage
  const etichete = revizuit.map(l => l.split('\t'))
  const creat = etichete.filter(x => x[2] === 'creat').map(x => x[1]).join('\n')
  ok(creat.includes('sud_buletin_randuri.remediere') && creat.includes('sud_buletin_randuri_remediere_ck'), 'lista revizuită conține coloana remediere și constrângerea ei ca „creat”')
  const altfel = etichete.filter(x => x[2] !== 'creat')
  ok(altfel.length >= 2 && altfel.some(x => /fn_sud_cod_normalizeaza/.test(x[1])) && altfel.some(x => /fn_sud_buletin_confirma/.test(x[1]))
    && altfel.every(x => /fn_sud_cod_normalizeaza|fn_sud_buletin_confirma|fn_izo_porti|sud_buletin_randuri/.test(x[1]))
    && !etichete.some(x => /executie_|profiles|fn_executie|user_module_access|storage\.|sud_buletine\b|sud_citiri|sud_exporturi/.test(x[1])),
  `schimbat: normalizatorul, confirmarea (+ eventual tipul rândului / ștampilele), nimic pe executie_ / storage / alte sud_: ${altfel.map(x => x.join(' ')).join(' | ') || 'nimic'}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iCol = linii.findIndex(l => /sud_buletin_randuri\.remediere\t/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iCol).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iCol >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul coloanei remediere = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  const ms = Number((j.note.map(m => m.match(/^20270120a: sfarsit la (\d+) ms de la BEGIN, lock-uri puternice tinute de \d+ ms$/)).find(Boolean) || [])[1])
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => /^20270120a: lock la \d+ ms de la BEGIN \(1 incercari, NOWAIT\)$/.test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); lock-ul declarat (LOCK_TINUT); migrarea pe PGlite: ${ms} ms` + (j.ok ? '' : ': ' + j.eroare))
  const so = await sudOk(b)
  ok(JSON.stringify(so) === '{"t":12,"f":26,"c":1}', 'după livrarea aprobată: 12 tabele sud_, 26 funcții fn_sud_ (starea 20270116a), coloana remediere: ' + JSON.stringify(so))
  const d = await dryRun(b)
  ok(d.ok, `dry-run: ${d.blocuri} blocuri ok + TOTUL OK, ROLLBACK (nimic rămas: ${!d.ramas})` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(b, idF)
  ok(ab.length === 0, `verificările de comportament după livrarea aprobată, cu backfill (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270120a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
}

console.log('3. comportamentul pe o bază fără identități fantomă (migrare „curată”, 0 rânduri re-normalizate)')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(m => /^20270120a: 0 randuri cu sufix/.test(m)), 'migrarea se aplică; preflight: 0 rânduri de re-normalizat' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db, null)
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  await db.close()
}

console.log('4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (nimic schimbat)')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  ok((await livreaza(db, MIG)).ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  for (const [n, o] of [['cu plafonul 15000', { plafon: 15000 }], ['cu marcajul migrării', { nume: NUME }], ['fără marcaj', { marcaj: false }], ['fără plafon', { plafon: null, marcajPlafon: null }]]) {
    const v = await revino(db, REV, o)
    ok(!v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), `revenirea ${n} = refuz, nimic schimbat (${(v.eroare || 'APLICAT').slice(0, 90)})`)
  }
  const v = await revino(db)
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0), 'revenirea: starea EXACTĂ de după 20270116a (obiecte, coloane, constrângeri, corpuri, drepturi, ștampile)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea pusa de migrare/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && (await verifica(db, null)).length === 0, 're-aplicarea după revenire + verificările de comportament' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
}
{
  // rânduri cu remediere = 1 (refacuta, reprezentabile în vechiul model) NU opresc revenirea; după revenire refacuta rămâne
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await urca(db, 'MPA', `${PA}/${TA12}/u1.pdf`); const i = await incarca(db, 'MPA', 'U-1', `${PA}/${TA12}/u1.pdf`, sha('u1'))
  await confirma(db, 'MPA', Number(i.rows[0].id), [R('T12S9'), R('T12S9R')])
  const v = await revino(db)
  const r = await randuriVechi(db, Number(i.rows[0].id))
  ok(v.ok && r.length === 2 && r[1].refacuta === true && r[1].cheie === 'T12S9', 'revenirea cu rânduri remediere = 1: trece, refacuta rămâne' + (v.ok ? '' : ': ' + v.eroare))
  await db.close()
}
for (const [nume, pregatire, re] of [
  ['rânduri cu remediere ≥ 2 (scrise cu regula nouă)', async db => { await urca(db, 'MPA', `${PA}/${TA12}/v1.pdf`); const i = await incarca(db, 'MPA', 'V-1', `${PA}/${TA12}/v1.pdf`, sha('v1'))
    await confirma(db, 'MPA', Number(i.rows[0].id), [R('T12S9R2')]) }, /exista 1 randuri cu remediere numerotata/],
  ['rânduri re-normalizate de migrare (fantomă → remediere 2, 3)', async db => { /* seedFantoma e înainte de migrare: vezi scenariul dedicat de mai jos */ }, null],
  ['corpul normalizatorului schimbat după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`), /starea nu e cea pusa de migrare/],
  ['corpul confirmării schimbat după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`), /starea nu e cea pusa de migrare/],
  ['constrângerea lipsă', async db => db.exec('ALTER TABLE public.sud_buletin_randuri DROP CONSTRAINT sud_buletin_randuri_remediere_ck'), /starea nu e cea pusa de migrare/],
  // Jakarinos r1 P2: derivele coloanei / constrângerii după migrare (revenirea nu are amprentă globală) = refuz
  ['constrângerea cu altă definiție (CHECK (true))', async db => db.exec('ALTER TABLE public.sud_buletin_randuri DROP CONSTRAINT sud_buletin_randuri_remediere_ck; ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_remediere_ck CHECK (true)'), /starea nu e cea pusa de migrare/],
  ['DEFAULT-ul coloanei schimbat (5)', async db => db.exec('ALTER TABLE public.sud_buletin_randuri ALTER COLUMN remediere SET DEFAULT 5'), /starea nu e cea pusa de migrare/],
  ['drepturi pe coloana remediere', async db => db.exec('GRANT UPDATE (remediere) ON public.sud_buletin_randuri TO authenticated'), /starea nu e cea pusa de migrare/],
  ['un CHECK în plus pe tabel', async db => db.exec('ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_zz_ck CHECK (ordine > 0)'), /starea nu e cea pusa de migrare/],
  ['un tabel sud_ în plus', async db => db.exec('CREATE TABLE public.sud_zz (id int)'), /starea nu e cea pusa de migrare/],
  ['o funcție fn_sud_ în plus', async db => db.exec('CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
  ['porțile Izometrie roșii', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`), /portile Izometrie nu sunt verzi inainte/],
]) {
  if (!re) continue
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await pregatire(db)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 110)}`)
  await db.close()
}
{
  // identitățile fantomă re-normalizate de migrare (remediere 2 / 3) opresc revenirea (nu se refac identitățile fantomă pe tăcute)
  const db = await bazaNoua()
  await seedFantoma(db, 'f2', 'F-2')
  const a = await livreaza(db, MIG)
  const s = await stare(db)
  const v = await revino(db)
  ok(a.ok && !v.ok && /exista 3 randuri cu remediere numerotata/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
    'revenirea după backfill (3 rânduri re-normalizate cu remediere ≥ 2) = refuz cu numărul lor, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.split('DO $post$').length === 2 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește o singură dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const idF = await seedFantoma(db)
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    const d = await dryRun(db)
    const ab = await verifica(db, idF)
    return [...(d.ok ? [] : ['dry-run: ' + (d.eroare || `blocuri ${d.blocuri}, rămas ${d.ramas}`).slice(0, 160)]), ...ab]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul și verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 fără ramura remedierii numerotate (R2 rămâne sufix de cod)', [["  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');\n  IF v_m IS NOT NULL THEN", "  v_m := NULL;\n  IF v_m IS NOT NULL THEN"]]],
  ['M2 R1 / R0 acceptate ca remediere (ghicite)', [["    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;\n", '']]],
  ['M4 remedierea numerotată fără scoaterea sufixului „R<cifră>” (identitate fantomă păstrată)', [["    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');", '    v_rem := v_m[2]::integer; v_ref := true;']]],
  ['M5 „R” simplu fără remediere = 1 (rândurile R vechi rămân 0 doar prin backfill-ul refacuta → 1; cele noi pică)', [["  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true;", "  ELSIF right(v_suf, 1) = 'R' THEN v_ref := true;"]]],
  ['M7 fără re-normalizarea identităților fantomă (backfill)', [["         WHERE r2.sufix ~ 'R[0-9]$') x", '         WHERE false) x']]],
  ['M8 backfill-ul nu rescrie cheia', [['       cheie = x.n->>\'cheie\'\n  FROM', '       cheie = r.cheie\n  FROM']]],
  ['M9 confirmarea scrie remediere mereu 0', [[", coalesce((v_n->>'remediere')::integer, 0), v_n->>'cheie', v_rez,", ", 0, v_n->>'cheie', v_rez,"]]],
  ['M10 CHECK fără legătura refacuta ↔ remediere', [['CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0));', 'CHECK (remediere >= 0 AND remediere <= 9);']]],
  ['M11 CHECK fără plafonul 9', [['CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0));', 'CHECK (remediere >= 0 AND refacuta = (remediere > 0));']]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 fără CHECK', [['ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0));', '']], /constrangerea sud_buletin_randuri_remediere_ck lipseste/],
  ['S2 CHECK cu altă definiție', [['CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0));', 'CHECK (remediere >= 0 AND remediere <= 99 AND refacuta = (remediere > 0));']], /constrangerea sud_buletin_randuri_remediere_ck lipseste sau are alta definitie/],
  ['S3 coloana fără NOT NULL', [['ADD COLUMN remediere smallint NOT NULL DEFAULT 0;', 'ADD COLUMN remediere smallint DEFAULT 0;']], /coloana sud_buletin_randuri.remediere nu e smallint NOT NULL DEFAULT 0/],
  ['S4 coloana integer', [['ADD COLUMN remediere smallint NOT NULL DEFAULT 0;', 'ADD COLUMN remediere integer NOT NULL DEFAULT 0;']], /coloana sud_buletin_randuri.remediere nu e smallint/],
  ['S5 fără backfill-ul refacuta → 1 (CHECK-ul pică pe rândurile refăcute existente)', [['UPDATE public.sud_buletin_randuri SET remediere = 1 WHERE refacuta;\n', '']], /violates check constraint|check constraint "sud_buletin_randuri_remediere_ck"/],
  ['S5b remedierea numerotată fără refacuta (CHECK-ul pică la re-normalizarea rândurilor fantomă)', [["    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');", "    v_rem := v_m[2]::integer; v_suf := regexp_replace(v_m[1], '/$', '');"]], /check constraint "sud_buletin_randuri_remediere_ck"/],
  ['S5c alt_tronson fără remediere în ieșire (CHECK-ul pică pe rândul de alt tronson re-normalizat: refacuta fără remediere)', [["'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem);", "'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref);"]], /check constraint "sud_buletin_randuri_remediere_ck"/],
  ['S6 normalizatorul DEFINER', [['LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0;', 'LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0;']], /functiile fn_sud_: fn_sud_cod_normalizeaza/],
  ['S7 normalizatorul VOLATILE', [['LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0;', 'LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0;']], /corpurile noi .* nu sunt cele din aceasta migrare/],
  ['S8 o funcție fn_sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 1 $f$;\nREVOKE ALL ON FUNCTION public.fn_sud_zz() FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_zz() TO authenticated;\n-- ─────────── postcondiții ───────────']], /numarul functiilor fn_sud_/],
  ['S9 GRANT pe coloana nouă', [['-- ─────────── postcondiții ───────────', 'GRANT UPDATE (remediere) ON public.sud_buletin_randuri TO authenticated;\n-- ─────────── postcondiții ───────────']], /drepturile tabelelor sud_|fara drepturi pe coloana/],
]) {
  const db = await bazaNoua()
  await seedFantoma(db)
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await db.close()
}
console.log('   pe gărzile migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  normDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END $f$`); return livreaza(db, t) },
  // exportul cu corpul 20270115b (stratul 20270116a revenit parțial): fără amprenta 20270116a în preflight migrarea ar trece pe o bază derivată; cu postcondițiile
  // scoase, ca să se vadă DOAR efectul gărzii din $pre$ (postcondiția prinde și ea exportul)
  exportDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_export_inregistreaza(p_pachet bigint, p_tip text, p_fotografie jsonb, p_deblocare_id bigint, p_fisier_path text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`); return livreaza(db, FARA_POST(t)) },
  randR1: async (db, t) => { await urca(db, 'MPA', `${PA}/${TA12}/g1.pdf`); const i = await incarca(db, 'MPA', 'G-1', `${PA}/${TA12}/g1.pdf`, sha('g1')); await confirma(db, 'MPA', Number(i.rows[0].id), [R('T12S7R1')]); return livreaza(db, t) },
  revCuDate: async (db, t) => { await seedFantoma(db); await livreaza(db, MIG); return revino(db, t) },
  revCorpSchimbat: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`); return revino(db, t) },
  revCheckTrue: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.sud_buletin_randuri DROP CONSTRAINT sud_buletin_randuri_remediere_ck; ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_remediere_ck CHECK (true)'); return revino(db, t) },
  revDefault5: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.sud_buletin_randuri ALTER COLUMN remediere SET DEFAULT 5'); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără amprenta normalizatorului 20270114a', 'mig', [["          ('public.fn_sud_cod_normalizeaza(text, integer)', '32a362818c35312d99338496073003bb', false, 'i', true),\n", '']], 'normDeriva'],
  ['P3 migrare: fără amprenta exportului 20270116a (stratul 20270116a neverificat)', 'mig', [["          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', true, 'v', true),\n", '']], 'exportDeriva'],
  ['P2 migrare: fără preflight-ul „R0 / R1” pe date', 'mig', [["  IF v_n > 0 THEN RAISE EXCEPTION '20270120a: % randuri au sufixul „R0” / „R1” (ambiguu); se corecteaza buletinele intai; nimic schimbat', v_n; END IF;\n", '']], 'randR1'],
  ['R1 revenire: fără verificarea „fără rânduri numerotate”', 'rev', [["  IF v_n > 0 THEN RAISE EXCEPTION '20270120a revenire: exista % randuri cu remediere numerotata (>= 2); revenirea nu le rescrie ca identitati fantoma (decizie separata)', v_n; END IF;\n", '']], 'revCuDate'],
  ['R2 revenire: fără amprenta corpului nou al confirmării', 'rev', [["          WHERE p.oid = to_regprocedure('public.fn_sud_buletin_confirma(bigint, integer, jsonb)')) IS DISTINCT FROM 'a066787a2333d60ce4188d03bcc8956d' THEN", "          WHERE p.oid = to_regprocedure('public.fn_sud_buletin_confirma(bigint, integer, jsonb)')) IS NULL THEN"]], 'revCorpSchimbat'],
  ['R3 revenire: fără definiția exactă a constrângerii (doar numele)', 'rev', [["        IS DISTINCT FROM 'CHECK (((remediere >= 0) AND (remediere <= 9) AND (refacuta = (remediere > 0))))'\n", '        IS NULL\n']], 'revCheckTrue'],
  ['R4 revenire: fără DEFAULT-ul / ACL-ul coloanei', 'rev', [["AND a.atttypid = 'smallint'::regtype AND a.attnotnull AND a.attacl IS NULL AND pg_get_expr(d.adbin, d.adrelid) = '0')", "AND a.atttypid = 'smallint'::regtype AND a.attnotnull)"]], 'revDefault5'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 90)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
