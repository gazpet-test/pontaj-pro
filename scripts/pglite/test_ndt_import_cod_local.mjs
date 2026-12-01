// Paritatea normalizatorului de cod de sudură: funcția SQL REALĂ (fn_sud_cod_normalizeaza din migrarea 20270124a — v3: seriile SA / SW / SR,
// BIS / NOU, peste remedierea numerotată din 20270120a — și fn_sud_tronson_nr din 20270114a, copiate textual) rulată în PGlite pe cazurile din
// scripts/ctc/ndt_import/cazuri_cod_sql.json.
// Fără argumente: verifică „asteptat” din fișier = ieșirea SQL (cod de ieșire 1 la orice diferență), apoi un SET GENERAT determinist (combinații de
//   prefix / tronson / serie / număr / marcaj / rest / tronson de context) pe care compară SQL = Python (cod_sudura.py) = JS (src/lib/izoNdt.js) și
//   „v3 = v2 pe tot ce v2 recunoaște” (corpul v2 din 20270120a, în aceeași bază sub alt nume), cu SINGURA abatere „RR” (r3: sufixul rămas terminat
//   în R după scoaterea remedierii → 'remediere_ambigua'), plus idempotența pe TOATE codurile acceptate: cheia canonică recitită = aceeași cheie
//   (SQL, Python și JS, fiecare pe propria ieșire).
// --genereaza: rescrie „asteptat” din ieșirea SQL (după o schimbare a migrării sau a cazurilor; apoi se revede diff-ul).
// Rulare din rădăcina repo-ului: npm install --no-save @electric-sql/pglite && node scripts/pglite/test_ndt_import_cod_local.mjs
// (sau PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>; Python: PYTHON=<interpretor>, implicit „python”).
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MIG14 = join(ROOT, 'supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
const MIG20 = join(ROOT, 'supabase/migrations/20270120a_izometrie_ndt_remediere.sql')
const MIG24 = join(ROOT, 'supabase/migrations/20270124a_izometrie_cod_sudura_v3.sql')
const CAZURI = join(ROOT, 'scripts/ctc/ndt_import/cazuri_cod_sql.json')
const { PGlite } = process.env.PGLITE_DIR
  ? await import(pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
  : await import('@electric-sql/pglite')
const { normalizeazaRandBuletin } = await import(pathToFileURL(join(ROOT, 'src/lib/izoNdt.js')).href)

// funcțiile, exact cum sunt în migrări (de la CREATE [OR REPLACE] FUNCTION până la terminatorul lor)
function bloc(fisier, nume, sfarsit) {
  const sql = readFileSync(fisier, 'utf8').replace(/\r\n/g, '\n')
  const cap = [`CREATE FUNCTION public.${nume}(`, `CREATE OR REPLACE FUNCTION public.${nume}(`].find(c => sql.includes(c))
  if (!cap) throw new Error(`${nume} nu e în ${fisier}`)
  const i = sql.indexOf(cap)
  if (sql.indexOf(cap, i + 1) >= 0) throw new Error(`${nume} apare de mai multe ori în ${fisier}`)
  const j = sql.indexOf(sfarsit, i)
  if (j < 0) throw new Error(`${nume}: terminatorul lipsește`)
  return sql.slice(i, j + sfarsit.length)
}
const fnCod = bloc(MIG24, 'fn_sud_cod_normalizeaza', 'END $f$;')
const fnCodV2 = bloc(MIG20, 'fn_sud_cod_normalizeaza', 'END $f$;').replace('FUNCTION public.fn_sud_cod_normalizeaza(', 'FUNCTION public.v2_cod_normalizeaza(')
const fnTr = bloc(MIG14, 'fn_sud_tronson_nr', '$f$;\n')

const db = new PGlite()
await db.exec(fnCod)
await db.exec(fnCodV2)
await db.exec(fnTr)
const sql = async (raw, t) => (await db.query('SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n, public.v2_cod_normalizeaza($1, $2::int) AS v2', [raw, t])).rows[0]
const date = JSON.parse(readFileSync(CAZURI, 'utf8'))
const genereaza = process.argv.includes('--genereaza')
const ab = []
for (const c of date.cazuri) {
  const r = (await sql(c.in, c.tronson)).n
  if (genereaza) c.asteptat = r
  else if (JSON.stringify(sorteaza(r)) !== JSON.stringify(sorteaza(c.asteptat))) ab.push(`${JSON.stringify(c.in)} / ${c.tronson}: SQL ${JSON.stringify(r)} ≠ fișier ${JSON.stringify(c.asteptat)}`)
}
for (const c of date.tronsoane) {
  const r = (await db.query('SELECT public.fn_sud_tronson_nr($1) AS n', [c.in])).rows[0].n
  if (genereaza) c.asteptat = r
  else if (r !== c.asteptat) ab.push(`tronson ${JSON.stringify(c.in)}: SQL ${r} ≠ fișier ${c.asteptat}`)
}
if (genereaza) {
  await db.close()
  writeFileSync(CAZURI, JSON.stringify(date, null, 1) + '\n')
  console.log(`scris: ${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson`)
  process.exit(0)
}
console.log(`${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson, ${ab.length} diferențe față de SQL`)

// ── setul generat: SQL (v3) = Python = JS; v3 = v2 (+ serie 'S' / inlocuieste null) pe tot ce v2 nu lasă „format” ──
let seed = 20270124
// LCG pe 32 de biți (Math.imul: fără pierderea de precizie a produsului în virgulă mobilă), biții de sus
const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) % n }
const alege = l => l[rnd(l.length)]
const PREFIX = ['', '', 'GAZPET ', 'GAZPET INSTAL ', 'gazpet  ', 'GAZPETTR']
const TRONSON = ['T10', 'TR10', 'T 10', 'TR9', 'T9', 'T7', 'T3', 'T0', 'TD10', 'T-10', 'T010', '', '', '', '', '']
const SEP = ['', '', ' ', '-', ' - ']
const SERIE = ['S', 'S', 'S', 'S', 'S', 'S', 'SA', 'SW', 'SR', 'SSA', 'SSR', 'S SA', 'S-SW', 'SX', 'A', 'SS', 'S S', '']
const NR = ['1', '6', '20', '191', '438', '0', '00191', '123456', '5']
const MARCAJ = ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '#SA', '#SR', '#SW', '#S', '#SX', ' #SA', '#SA#SA', '#']
const REST = ['', '', '', 'A', '/A', 'A1', '/A1', 'BIS', 'NOU', 'R', 'R2', 'R1', 'R0', 'BISR', 'BISR2', 'NOUR3', 'BISR1', 'AR', 'AR3', '/AR2', ' BIS', 'BIS R',
  'BIS R2', 'ABIS', 'BISA', 'SA', 'RBIS', 'NO', 'BI', '?', 'R9', ' R', 'ABC',
  // r3: „RR” (sufixul rămas terminat în R după scoaterea remedierii) = remediere_ambigua pe toate ramurile; și sufixe cu R în interior (RA, RA1)
  'RR', 'RR2', '/RR', '/RR3', 'RR1', 'ARR', 'RA', 'RA1', '/R', '/R2', 'BISRR']
const CTX = [10, 10, 9, 7, 3, 1, null]
const gen = new Map()
while (gen.size < 30000) {
  const s = alege(PREFIX) + alege(TRONSON) + alege(SEP) + alege(SERIE) + alege(SEP) + alege(NR) + alege(MARCAJ) + alege(REST)
  const t = alege(CTX)
  gen.set(JSON.stringify([s, t]), [s, t])
}
const lista = [...gen.values()]
const T0 = Date.now(), pas = m => console.log(`  [${((Date.now() - T0) / 1000).toFixed(1)} s] ${m}`)
pas(`setul generat: ${lista.length} coduri`)
const PY = process.env.PYTHON || 'python'
// Python: ieșirea + recitirea propriei chei canonice (idempotența pe replica Python, independent de SQL)
const cod = 'import json, sys\nsys.path.insert(0, sys.argv[1])\nfrom cod_sudura import normalizeaza_cod\nout = []\nfor s, t in json.load(sys.stdin):\n'
  + '    n = normalizeaza_cod(s, t)\n    out.append([n, normalizeaza_cod(n["cheie"], t) if n["stare"] == "ok" else None])\nprint(json.dumps(out))'
const py = spawnSync(PY, ['-X', 'utf8', '-c', cod, join(ROOT, 'scripts/ctc/ndt_import')], { input: JSON.stringify(lista), encoding: 'utf8', maxBuffer: 1 << 28 })
if (py.status !== 0) { console.log('  ✗ Python: ' + (py.stderr || py.error?.message)); process.exit(1) }
const rezPy = JSON.parse(py.stdout)
pas("Python gata")
const abG = []
let nOkV3 = 0, nSerie = 0, nBis = 0, nV2 = 0, nTd = 0, nAmb = 0, nRR = 0, nInapoi = 0
// cheia canonică recitită: aceeași cheie, același număr / serie / înlocuită, fără remediere (cheia nu poartă remedierea)
const stabila = (n, inapoi) => !!inapoi && inapoi.stare === 'ok' && inapoi.cheie === n.cheie && inapoi.nr === n.nr && inapoi.serie === n.serie
  && inapoi.sufix === n.sufix && (inapoi.inlocuieste ?? null) === (n.inlocuieste ?? null) && inapoi.remediere === 0 && inapoi.refacuta === false
// tot setul într-o singură interogare (ieșirea v3 + v2 + cheia v3 citită înapoi), în ordinea listei
const lot = (await db.query(`SELECT x.i, public.fn_sud_cod_normalizeaza(x.s, x.t) AS n, public.v2_cod_normalizeaza(x.s, x.t) AS v2,
    public.fn_sud_cod_normalizeaza(public.fn_sud_cod_normalizeaza(x.s, x.t)->>'cheie', x.t) AS inapoi
  FROM unnest($1::text[], $2::int[]) WITH ORDINALITY x(s, t, i) ORDER BY x.i`, [lista.map(x => x[0]), lista.map(x => x[1])])).rows
pas('SQL gata')
if (lot.length !== lista.length) { console.log('  ✗ lotul SQL are alt număr de rânduri'); process.exit(1) }
for (let i = 0; i < lista.length; i++) {
  const [s, t] = lista[i]
  const { n, v2 } = lot[i]
  const [py0, pyInapoi] = rezPy[i]
  if (JSON.stringify(sorteaza(n)) !== JSON.stringify(sorteaza(py0))) abG.push(`Python ${JSON.stringify(s)} / ${t}: SQL ${JSON.stringify(n)} ≠ ${JSON.stringify(py0)}`)
  // v3 = v2 pe tot ce v2 citește (orice motiv în afară de „format”): aceleași câmpuri, plus serie 'S' / inlocuieste null pe ok / alt_tronson.
  // SINGURA abatere (r3): sufixul v2 rămas terminat în „R” (RR, RR2, /RR — cheia v2 instabilă) → v3 'remediere_ambigua'
  if (v2.motiv !== 'format') {
    nV2++
    const rr = (v2.stare === 'ok' || v2.motiv === 'alt_tronson') && /R$/.test(v2.sufix)
    if (rr) nRR++
    const asteptat = rr ? { stare: 'nepotrivit', motiv: 'remediere_ambigua' }
      : v2.stare === 'ok' || v2.motiv === 'alt_tronson' ? { ...v2, serie: 'S', inlocuieste: null } : v2
    if (JSON.stringify(sorteaza(n)) !== JSON.stringify(sorteaza(asteptat))) abG.push(`v3 ≠ v2 ${JSON.stringify(s)} / ${t}: v3 ${JSON.stringify(n)} ≠ v2 ${JSON.stringify(v2)}`)
  } else if (n.stare === 'ok') {
    nOkV3++
    if (n.serie !== 'S') nSerie++
    if (n.inlocuieste) nBis++
    // seria S fără BIS / NOU nu poate apărea pe ramura v3 (v2 ar fi citit-o)
    if (n.serie === 'S' && !n.inlocuieste) abG.push(`seria S fără BIS / NOU pe ramura v3: ${JSON.stringify(s)} / ${t} → ${JSON.stringify(n)}`)
  }
  // idempotența (r3, Jakarinos P2) pe TOATE codurile acceptate (v1 / v2 / v3): cheia canonică recitită dă aceeași cheie, în SQL, Python și JS
  if (n.stare === 'ok') {
    nInapoi++
    if (!stabila(n, lot[i].inapoi)) abG.push(`SQL: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n.cheie} → ${JSON.stringify(lot[i].inapoi)}`)
    if (!stabila(n, pyInapoi)) abG.push(`Python: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n.cheie} → ${JSON.stringify(pyInapoi)}`)
    const jsInapoi = normalizeazaRandBuletin(n.cheie, n.tronson)
    if (jsInapoi.stare !== 'ok' || jsInapoi.cod !== n.cheie || jsInapoi.remediere !== 0 || jsInapoi.serie !== n.serie || jsInapoi.inlocuieste !== n.inlocuieste) {
      abG.push(`JS: cheia nu se recitește identic: ${JSON.stringify(s)} → ${n.cheie} → ${JSON.stringify(jsInapoi)}`)
    }
  }
  if (n.motiv === 'prefix_td_neclar') nTd++
  if (n.motiv === 'serie_ambigua') nAmb++
  // JS (ecranul): are mereu tronsonul încărcării
  if (t !== null) {
    const j = normalizeazaRandBuletin(s, t)
    const asteptatJs = n.stare === 'ok'
      ? { stare: 'ok', cod: n.cheie, sufix: n.sufix, refacuta: n.refacuta, remediere: n.remediere, serie: n.serie, inlocuieste: n.inlocuieste }
      : { stare: 'nepotrivit', motiv: n.motiv, ...(n.motiv === 'alt_tronson' ? { sufix: n.sufix, remediere: n.remediere, serie: n.serie, inlocuieste: n.inlocuieste } : {}) }
    const dinJs = Object.fromEntries(Object.keys(asteptatJs).map(k => [k, j[k]]))
    if (JSON.stringify(dinJs) !== JSON.stringify(asteptatJs)) abG.push(`JS ${JSON.stringify(s)} / ${t}: ${JSON.stringify(dinJs)} ≠ SQL ${JSON.stringify(asteptatJs)}`)
  }
}
pas("comparațiile gata")
await db.close()
console.log(`setul generat: ${lista.length} coduri (${nV2} citite de v2 = v3, din care ${nRR} „RR” refuzate explicit; ${nOkV3} ok doar pe v3: ${nSerie} cu serie, `
  + `${nBis} BIS / NOU; ${nTd} „TD”, ${nAmb} serie ambiguă; ${nInapoi} chei recitite identic în SQL / Python / JS), ${abG.length} diferențe SQL / Python / JS`)
// idempotența și pe tabelul de cazuri (toate cele acceptate, după SQL)
for (const c of date.cazuri) {
  if (c.asteptat?.stare !== 'ok') continue
  const j = normalizeazaRandBuletin(c.asteptat.cheie, c.asteptat.tronson)
  if (j.stare !== 'ok' || j.cod !== c.asteptat.cheie || j.remediere !== 0) abG.push(`tabel: cheia ${c.asteptat.cheie} nu se recitește identic în JS: ${JSON.stringify(j)}`)
}
for (const x of [...ab, ...abG].slice(0, 25)) console.log('  ✗ ' + x)
// acoperirea setului generat: fiecare ramură nouă are cazuri, iar v2 e comparat pe un număr mare de coduri
if (ab.length || abG.length || !date.cazuri.length || date.cazuri.some(c => c.asteptat === undefined) || nV2 < 2000 || nSerie < 1000 || nBis < 500 || nTd < 100 || nAmb < 100 || nRR < 100 || nInapoi < 2000) {
  console.log('PARITATE_SQL_ESEC'); process.exit(1)
}
console.log('PARITATE_SQL_OK')
function sorteaza(o) { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o }
