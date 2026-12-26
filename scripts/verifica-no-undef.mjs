// Verificare „nume nedeclarate” (regula no-undef din ESLint, DOAR ea) pe tot src/.
// De ce: un nume folosit fără declarație (ex. o variabilă ștearsă la o refacere) nu e prins de build (esbuild nu analizează domeniile),
// ci aruncă ReferenceError abia la rulare; dacă eroarea e prinsă de un try/catch, defectul rămâne tăcut (raportul zilnic /m: tichetele
// automate n-au mai plecat 6 săptămâni). ESLint NU e dependență a proiectului: se instalează în afara lui (ca jsdom în CI) și se dă prin
// REDARI_ESLINT_DIR (folderul cu node_modules/eslint + node_modules/globals); fără el scriptul PICĂ explicit, nu se sare.
// Utilizare: node scripts/verifica-no-undef.mjs [fișiere sau foldere…]   (implicit src/)
// Ieșire: cod 0 = nimic nedeclarat; 1 = nume nedeclarate (listă fișier:linie:coloană); 2 = unealta lipsește / fișier necitibil.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'

const RADACINA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXT = new Set(['.js', '.jsx', '.mjs', '.cjs'])

async function incarca(nume) {
  const surse = [process.env.REDARI_ESLINT_DIR && path.join(process.env.REDARI_ESLINT_DIR, 'package.json'), path.join(RADACINA, 'package.json')].filter(Boolean)
  for (const s of surse) {
    try { return await import(pathToFileURL(createRequire(s).resolve(nume)).href) } catch { /* următoarea sursă */ }
  }
  console.error(`LIPSEȘTE ${nume}: rulați cu REDARI_ESLINT_DIR=<folder> după „npm install --prefix <folder> eslint globals” (nu e dependență a proiectului).`)
  process.exit(2)
}

/** fișierele de verificat: argumentele (fișiere / foldere) sau src/, fără node_modules */
export function fisiere(tinte) {
  const out = []
  const umbla = p => {
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(p).sort()) if (n !== 'node_modules' && !n.startsWith('.')) umbla(path.join(p, n))
    } else if (EXT.has(path.extname(p))) out.push(p)
  }
  for (const t of tinte) umbla(path.resolve(RADACINA, t))
  return out
}

// scripturile Node (CommonJS) care stau în src/ dar nu intră în aplicație (rulează pe NAS / server): globalele Node + require
const SCRIPTURI_NODE_CJS = new Set(['src/nas_sync_corespondenta.js', 'src/scanner_nas_ai_processor.js'])
/** testele și utilitarele lor rulează în Node (vitest): primesc și globalele Node; restul = browser */
export const esteNode = rel => /\.(test|testutil|spec)\.[cm]?jsx?$/.test(rel) || /\.(cjs|mjs)$/.test(rel) || SCRIPTURI_NODE_CJS.has(rel)
const esteCjs = rel => /\.cjs$/.test(rel) || SCRIPTURI_NODE_CJS.has(rel)

// globale ale ferestrei cu nume de variabile obișnuite (lista „confusing-browser-globals”): o variabilă `name` / `status` / `event`
// ștearsă din cod ar trece altfel drept globala ferestrei, deci se scot din lista browserului; folosirea lor reală se scrie window.X
// (excepție: confirm(...), folosit direct în multe ecrane, rămâne global — e un apel, nu un nume de variabilă de date)
export const GLOBALE_CONFUZE = ['addEventListener', 'blur', 'close', 'closed', 'defaultStatus', 'defaultstatus', 'event', 'external',
  'find', 'focus', 'frameElement', 'frames', 'history', 'innerHeight', 'innerWidth', 'length', 'location', 'locationbar', 'menubar', 'moveBy',
  'moveTo', 'name', 'onblur', 'onerror', 'onfocus', 'onload', 'onresize', 'onunload', 'open', 'opener', 'opera', 'outerHeight', 'outerWidth',
  'pageXOffset', 'pageYOffset', 'parent', 'print', 'removeEventListener', 'resizeBy', 'resizeTo', 'screen', 'screenLeft', 'screenTop',
  'screenX', 'screenY', 'scroll', 'scrollbars', 'scrollBy', 'scrollTo', 'scrollX', 'scrollY', 'status', 'statusbar', 'stop', 'toolbar', 'top']

async function main() {
  const { Linter } = await incarca('eslint')
  const globals = (await incarca('globals')).default
  const linter = new Linter({ configType: 'flat' })
  const browser = Object.fromEntries(Object.entries(globals.browser).filter(([k]) => !GLOBALE_CONFUZE.includes(k)))
  // files: configurația plată se aplică implicit doar pe .js/.mjs/.cjs — fără lista explicită .jsx ar fi „fără configurație” (nimic verificat)
  const config = rel => [{
    files: ['**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest', sourceType: esteCjs(rel) ? 'commonjs' : 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...browser, ...globals.es2025, ...(esteNode(rel) ? globals.node : {}) },
    },
    // comentariile „eslint-disable …” din cod (scrise pentru reguli React care nu se rulează aici) se ignoră: nici nu dau erori „regulă
    // necunoscută”, nici nu pot ascunde un nume nedeclarat
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
    rules: { 'no-undef': 'error' },
  }]
  const tinte = process.argv.slice(2)
  const lista = fisiere(tinte.length ? tinte : ['src'])
  const gasite = []
  for (const f of lista) {
    let cod
    try { cod = fs.readFileSync(f, 'utf8') } catch (e) { console.error('necitibil:', f, e.message); process.exit(2) }
    const rel = path.relative(RADACINA, f).split(path.sep).join('/')
    for (const m of linter.verify(cod, config(rel), { filename: rel })) {
      // severitatea 1 = avertismentele ESLint despre comentariile inline ignorate (nu sunt nume nedeclarate); orice eroare (no-undef, parsare,
      // „fără configurație” = fișier neverificat) se raportează: fișierul care nu poate fi verificat nu trece
      if (m.severity !== 2 && !m.fatal) continue
      gasite.push(`${rel}:${m.line}:${m.column} ${m.fatal ? 'PARSARE: ' : ''}${m.message}`)
    }
  }
  if (gasite.length) {
    console.error(`Nume nedeclarate (${gasite.length}) în ${lista.length} fișiere:`)
    for (const g of gasite) console.error('  ' + g)
    process.exit(1)
  }
  console.log(`OK: niciun nume nedeclarat în ${lista.length} fișiere.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
