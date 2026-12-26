// Verificare „nume nedeclarate” (regula no-undef din ESLint, DOAR ea) pe tot src/.
// De ce: un nume folosit fără declarație (ex. o variabilă ștearsă la o refacere) nu e prins de build (esbuild nu analizează domeniile),
// ci aruncă ReferenceError abia la rulare; dacă eroarea e prinsă de un try/catch, defectul rămâne tăcut (raportul zilnic /m: tichetele
// automate n-au mai plecat 6 săptămâni). ESLint NU e dependență a proiectului: se instalează în afara lui (ca jsdom în CI) și se dă prin
// REDARI_ESLINT_DIR (folderul cu node_modules/eslint + node_modules/globals; dacă variabila e setată, DOAR de acolo); fără variabilă se caută
// în node_modules al proiectului. Lipsa uneltei = cod 2 (nu se sare).
// Perimetrul (fără excluderi tăcute): se parcurg TOATE fișierele din țintă (inclusiv cele care încep cu punct), în afară de node_modules.
//   - .js / .jsx / .mjs / .cjs = verificate;
//   - alte fișiere de cod (.ts / .tsx / .mts / .cts / .vue / .svelte) = EȘEC, cu excepția celor din NEVERIFICATE (listate la fiecare rulare,
//     cu motivul); un fișier de cod nou de alt tip cere o decizie, nu trece neobservat;
//   - restul (json, md, xlsx, py, patch…) nu e cod de aplicație și nu se verifică aici.
// Utilizare: node scripts/verifica-no-undef.mjs [fișiere sau foldere…]   (implicit src/)
// Ieșire: 0 = nimic nedeclarat; 1 = nume nedeclarate / fișier neverificabil / inventar gol (listă fișier:linie:coloană); 2 = unealta lipsește.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'

const RADACINA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const EXT_VERIFICAT = new Set(['.js', '.jsx', '.mjs', '.cjs'])
export const EXT_COD_ALT = new Set(['.ts', '.tsx', '.mts', '.cts', '.vue', '.svelte'])
// fișiere de cod pe care ESLint-ul de aici nu le poate citi (fără parser TypeScript), cu motivul; se afișează la fiecare rulare
export const NEVERIFICATE = {
  'src/process_carte_service_ai_index.ts': 'TypeScript: copia unei funcții edge (Deno), nu intră în aplicație; nu e verificat aici',
}

// rezolvarea Node urcă și în folderele părinte (node_modules de mai sus): se acceptă DOAR pachetul din <bază>/node_modules/<nume>, altfel
// s-ar putea încărca altă copie / altă versiune decât cea fixată
async function incarca(nume) {
  const baza = path.resolve(process.env.REDARI_ESLINT_DIR || RADACINA)
  const asteptat = path.join(baza, 'node_modules', nume) + path.sep
  try {
    const rez = createRequire(path.join(baza, 'package.json')).resolve(nume)
    if (path.resolve(rez).toLowerCase().startsWith(asteptat.toLowerCase())) return await import(pathToFileURL(rez).href)
  } catch { /* lipsește */ }
  console.error(`LIPSEȘTE ${nume} în ${path.join(baza, 'node_modules')}: rulați cu REDARI_ESLINT_DIR=<folder> după „npm install --prefix <folder> eslint globals” (nu e dependență a proiectului).`)
  process.exit(2)
}

const relativ = f => path.relative(RADACINA, f).split(path.sep).join('/')

/** inventarul: { verificate: [căi], excluse: [rel], necunoscute: [rel] } — fără node_modules; nimic altceva nu e sărit */
export function inventar(tinte) {
  const verificate = [], excluse = [], necunoscute = []
  const umbla = p => {
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(p).sort()) if (n !== 'node_modules') umbla(path.join(p, n))
      return
    }
    const ext = path.extname(p).toLowerCase(), rel = relativ(p)
    if (EXT_VERIFICAT.has(ext)) verificate.push(p)
    else if (EXT_COD_ALT.has(ext)) (rel in NEVERIFICATE ? excluse : necunoscute).push(rel)
  }
  for (const t of tinte) umbla(path.resolve(RADACINA, t))
  return { verificate, excluse, necunoscute }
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

// singurul diagnostic tolerat: avertismentul că un comentariu „eslint-disable …” din cod e ignorat (noInlineConfig)
const INLINE_IGNORAT = /has no effect because you have 'noInlineConfig'/

async function main() {
  const { Linter } = await incarca('eslint')
  const globals = (await incarca('globals')).default
  const linter = new Linter({ configType: 'flat', cwd: RADACINA })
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
  const { verificate, excluse, necunoscute } = inventar(tinte.length ? tinte : ['src'])
  const gasite = necunoscute.map(rel => `${rel}:0:0 fișier de cod NEVERIFICAT (tip necunoscut verificării; trece-l în NEVERIFICATE cu motiv sau verifică-l)`)
  if (!verificate.length) gasite.push('(inventar gol: niciun fișier .js / .jsx / .mjs / .cjs în țintă)')
  for (const f of verificate) {
    const rel = relativ(f)
    const cod = fs.readFileSync(f, 'utf8')
    for (const m of linter.verify(cod, config(rel), { filename: f })) {
      // orice diagnostic (no-undef, parsare, „fără configurație” = fișier neverificat) se raportează, în afară de avertismentul inline de mai sus
      if (!m.fatal && m.severity === 1 && INLINE_IGNORAT.test(m.message)) continue
      gasite.push(`${rel}:${m.line ?? 0}:${m.column ?? 0} ${m.fatal ? 'PARSARE: ' : ''}${m.message}`)
    }
  }
  for (const rel of excluse) console.log(`neverificat (declarat): ${rel} — ${NEVERIFICATE[rel]}`)
  if (gasite.length) {
    console.error(`Nume nedeclarate / fișiere neverificabile (${gasite.length}); verificate: ${verificate.length} fișiere:`)
    for (const g of gasite) console.error('  ' + g)
    process.exit(1)
  }
  console.log(`OK: niciun nume nedeclarat în ${verificate.length} fișiere.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
