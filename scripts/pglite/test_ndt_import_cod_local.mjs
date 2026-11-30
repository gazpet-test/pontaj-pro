// Paritatea normalizatorului de cod de sudură: funcția SQL REALĂ (fn_sud_cod_normalizeaza din migrarea 20270120a — remedierea numerotată —
// și fn_sud_tronson_nr din 20270114a, copiate textual) rulată în PGlite pe cazurile din scripts/ctc/ndt_import/cazuri_cod_sql.json.
// Fără argumente: verifică „asteptat” din fișier = ieșirea SQL (cod de ieșire 1 la orice diferență).
// --genereaza: rescrie „asteptat” din ieșirea SQL (după o schimbare a migrării sau a cazurilor; apoi se revede diff-ul).
// Rulare din rădăcina repo-ului: npm install --no-save @electric-sql/pglite && node scripts/pglite/test_ndt_import_cod_local.mjs
// (sau PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>).
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MIG14 = join(ROOT, 'supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
const MIG20 = join(ROOT, 'supabase/migrations/20270120a_izometrie_ndt_remediere.sql')
const CAZURI = join(ROOT, 'scripts/ctc/ndt_import/cazuri_cod_sql.json')
const { PGlite } = process.env.PGLITE_DIR
  ? await import(pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
  : await import('@electric-sql/pglite')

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
const fnCod = bloc(MIG20, 'fn_sud_cod_normalizeaza', 'END $f$;')
const fnTr = bloc(MIG14, 'fn_sud_tronson_nr', '$f$;\n')

const db = new PGlite()
await db.exec(fnCod)
await db.exec(fnTr)
const date = JSON.parse(readFileSync(CAZURI, 'utf8'))
const genereaza = process.argv.includes('--genereaza')
const ab = []
for (const c of date.cazuri) {
  const r = (await db.query('SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n', [c.in, c.tronson])).rows[0].n
  if (genereaza) c.asteptat = r
  else if (JSON.stringify(sorteaza(r)) !== JSON.stringify(sorteaza(c.asteptat))) ab.push(`${JSON.stringify(c.in)} / ${c.tronson}: SQL ${JSON.stringify(r)} ≠ fișier ${JSON.stringify(c.asteptat)}`)
}
for (const c of date.tronsoane) {
  const r = (await db.query('SELECT public.fn_sud_tronson_nr($1) AS n', [c.in])).rows[0].n
  if (genereaza) c.asteptat = r
  else if (r !== c.asteptat) ab.push(`tronson ${JSON.stringify(c.in)}: SQL ${r} ≠ fișier ${c.asteptat}`)
}
await db.close()
if (genereaza) {
  writeFileSync(CAZURI, JSON.stringify(date, null, 1) + '\n')
  console.log(`scris: ${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson`)
} else {
  console.log(`${date.cazuri.length} cazuri de cod + ${date.tronsoane.length} de tronson, ${ab.length} diferențe față de SQL`)
  for (const x of ab) console.log('  ✗ ' + x)
  if (ab.length || !date.cazuri.length || date.cazuri.some(c => c.asteptat === undefined)) process.exit(1)
  console.log('PARITATE_SQL_OK')
}
function sorteaza(o) { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o }
