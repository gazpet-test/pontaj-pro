// ════════════════════════════════════════════════════════════════════════
// CTC S1 — cititorul sudurilor „din dosar” (schema izometrică la zi): foaia „Centralizator” a schemei de montaj interne și
// centralizatorul beneficiarului „înainte de lansare” (format DWG). Contractul: docs/ctc/S1_IMPORT_SUDURI_DOSAR.md.
// ════════════════════════════════════════════════════════════════════════
// Funcții PURE pe rânduri (array-uri de celule, ca XLSX.utils.sheet_to_json(ws, {header:1, raw:true})): merg în ecran și în
// scriptul de citire reală (Node). Excelurile sunt conținut extern = DATE: nimic de aici nu decide singur; serverul
// (fn_izo_dosar_plan) rămâne autoritatea pentru validări și reconciliere, aici doar se citește și se previzualizează local.
// Reguli: L11 o valoare e „citită” doar dacă celula ei are exact forma așteptată (fără rotunjire, fără coerciție: 12,345 sau „0x10” = necitit,
// nu 12.35 / 16); L12 niciun rând nu dispare tăcut (rândurile sărite sunt listate cu motivul lor); L13 potrivirile sunt pe token întreg și
// unice (un titlu cu două tronsoane, un antet cu două coloane „Indicativ” = ambiguu = refuz, nu „primul găsit”).
// Km: UN SINGUR km pe sudură (decizia owner-ului 28.11.2026) = executie_tevi.poz_km_m al țevii legate; km_m citit din schemă / POZ. KM intră în payload
// doar ca să fie COMPARAT de server (±1 m → avertismentul km_diferit_pachet) și afișat în previzualizare (km_m lângă poz_km_m); nu se stochează.
// Schema de montaj se încarcă o singură dată, de MP, pe tronson (încărcarea comună cu clasa de locație, Izometrie D17 / PR #1224): până la ecranul comun
// S1 citește fișierul local; sursa (fisier_sha256 + foaie) e înregistrată pe import ca să fie recunoscută la o încărcare ulterioară a aceluiași fișier.
import { normalizeazaSudura } from './izoSudura.js'
import { tronsonNrDinCod, sha256Hex } from '../izoBuletineNdtLogica.js'
import { normalizeazaRandBuletin, afisareCodSudura } from './izoNdt.js'

export const FORMATE = ['centralizator_intern', 'centralizator_dwg']
export const MAX_RANDURI = 5000

// celula „dublă” { numar, text }: un număr AFIȘAT de Excel cu zerouri inițiale (format „000000” → „000123”); coloanele de identificatori (serie, șarjă,
// indicativ, poanson, tronson) citesc TEXTUL afișat, coloanele de măsurători (lungime, km) citesc NUMĂRUL brut (afișarea e rotunjită: „000012” pentru 12,37)
const esteDubla = v => !!v && typeof v === 'object' && 'numar' in v && 'text' in v
const txt = v => (v === null || v === undefined ? '' : String(esteDubla(v) ? v.text : v)).replace(/\s+/g, ' ').trim()
// celula cu EROARE Excel (#DIV/0!, #REF!, #N/A …): marcată de randuriDinFoaie ca { eroare }, ca să nu se confunde cu una goală
const esteEroare = v => !!v && typeof v === 'object' && typeof v.eroare === 'string'
const adresa = (i, j) => { let s = ''; for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s + (i + 1) }

/**
 * Rândurile unei foi (array-uri de celule), ca XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), dar: (1) numerotate de la rândul 1 al
 * foii chiar dacă zona folosită (!ref) începe mai jos (rows[i] = rândul Excel i + 1, deci `rand` din payload e rândul real); (2) celulele de tip EROARE
 * ({ t: 'e' }: #DIV/0!, #REF!, #N/A) și FORMULELE FĂRĂ REZULTAT memorat (registru nerecalculat / generat: <c><f>1/0</f></c>, citite ca stub { t: 'z', f }
 * doar cu `sheetStubs: true` la XLSX.read — OPTIUNI_CITIRE) NU devin null (gol), ci { eroare } — cititorul le refuză cu adresa lor (L11 / L12). `utils` = XLSX.utils.
 */
// (cellNF: formatul numeric `z` al celulei rămâne disponibil — un număr formatat ca PROCENT sau ca DATĂ nu înseamnă metri / km; L11 / L17)
export const OPTIUNI_CITIRE = { cellDates: false, sheetStubs: true, cellNF: true }
// numărul formatat ca procent („12%”: valoarea 0,12) sau ca dată (serial Excel) are ALTĂ semnificație decât un număr simplu — se refuză cu formatul lui
const formatNepotrivit = (cel, ssf) => {
  if (cel.t !== 'n') return null
  const z = typeof cel.z === 'string' ? cel.z : '', w = typeof cel.w === 'string' ? cel.w : ''
  if (/%/.test(z) || /%\s*$/.test(w)) return `procent (${w || z})`
  if (z && ssf && typeof ssf.is_date === 'function' && ssf.is_date(z)) return `dată (${w || z})`
  // LISTĂ ALBĂ: sunt permise doar formatele pur numerice — General sau numai cifre / separatori / paranteze / spații / `_` `*` `;` `?` `@`, după scoaterea
  // DOAR a codurilor de culoare cunoscute ([Red], [Color 10]). Orice altceva („0" mm"”, „$0.00”, „[$€-407]#,##0.00”, „0.00E+00”, formate de dată) spune
  // altă unitate / semnificație decât numărul simplu → refuz. Textul afișat `w` trebuie să fie și el doar număr (fără „$”, „€”, „mm”).
  const zCurat = z.replace(/\[(?:red|black|blue|green|white|yellow|cyan|magenta|color\s*\d{1,2})\]/gi, '')
  if (zCurat && zCurat !== 'General' && !/^[#0,.?\s_()*;@-]*$/.test(zCurat)) return `format „${z}”${w ? ` (afișat ${w})` : ''}`
  if (w && !/^-?[\d\s.,]*$/.test(w)) return `format „${z || '?'}” (afișat ${w})`
  return null
}
// FORMATUL DE KM al centralizatoarelor („0\+000.00”: celula = METRI, afișată „2+009.03”) — lista EXACTĂ a variantelor: `0\+000`, `0\+000.0`, `0\+000.00`,
// cu „+” scăpat (`\+`) sau între ghilimele (`"+"`); orice altă formă (3 zecimale, secțiuni `;`, „00\+000”, culori, unități) rămâne refuzată de lista albă.
const RE_FORMAT_KM = /^0(?:\\\+|"\+")000(?:\.(0{1,2}))?$/
// domeniul numeric al km-ului = cel al formei text din kmDinText („9999+999.99” / „9999999.99”): și numărul brut, oricare ar fi formatul celulei
const KM_MAX_M = 9999999.99
const LUNGIME_MAX_M = 999999.99   // lungimea: forma text din numar2 are cel mult 6 cifre întregi
/**
 * Celula numerică cu format de km: { numar, text, km: true } (celulă „dublă” marcată km) sau { eroare }. Valoarea e dovedită (L11) doar dacă AFIȘAREA nu
 * ascunde nimic: număr finit ≥ 0 și cel mult atâtea zecimale câte arată formatul (2009,035 cu „.00” se afișează „2+009.04” = rotunjit → refuz; 2009,03 cu
 * „0\+000” se afișează „2+009” → refuz). Textul e redarea Excel calculată din valoare („0+048.97”, „12+345.60”): în .xlsx textul afișat nu e scris în fișier,
 * iar `w` e regenerat de bibliotecă (care sub 1 000 m redă greșit „+48.97”) — de aceea `w` se compară doar pe cifre, ca plasă de control (L13).
 * Celula marcată km e acceptată DOAR în coloana POZ. KM (eroriRand); în orice altă coloană citită rămâne eroare, ca înainte.
 */
// afișarea `w` adusă la forma canonică sau null: „2+009.03” rămâne; „+48.97” (biblioteca, fără km) → „0+048.97”; cu km, metrii au EXACT 3 cifre
const afisareKmCanonica = w => {
  const m = w.match(/^(\d*)\+(\d{1,3})(\.\d{1,2})?$/)
  if (!m || (m[1] !== '' && m[2].length !== 3)) return null
  return `${m[1] || '0'}+${m[2].padStart(3, '0')}${m[3] || ''}`
}
const celulaKm = (cel, z) => {
  const m = z.match(RE_FORMAT_KM)
  if (!m) return null
  const v = cel.v, d = m[1] ? m[1].length : 0, w = typeof cel.w === 'string' ? cel.w.trim() : ''
  const afisat = w ? ` (afișat ${w})` : ''
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return { eroare: `format km „${z}”${afisat}: valoare negativă sau nenumerică` }
  // domeniul = al formei text (cel mult „9999+999.99”): peste el v·100 pierde precizia și verificarea zecimalelor nu mai dovedește nimic (Jakarinos r1)
  if (v > KM_MAX_M) return { eroare: `format km „${z}”${afisat}: valoarea ${v} e în afara domeniului (cel mult ${KM_MAX_M} m)` }
  const f = 10 ** d
  if (Math.abs(v * f - Math.round(v * f)) >= 1e-6) return { eroare: `format km „${z}”${afisat}: valoarea ${v} are mai multe zecimale decât afișează formatul` }
  const [intreg, zec] = (Math.round(v * f) / f).toFixed(d).split('.')
  const p = intreg.padStart(4, '0'), text = `${p.slice(0, -3)}+${p.slice(-3)}${zec ? '.' + zec : ''}`
  // afișarea se compară PE COMPONENTE (km + metri + zecimale), nu pe cifre: „20+09.03” (= 20 009,03 m) nu e „2+009.03” (Jakarinos r2). Singura formă tolerată
  // în plus față de cea canonică e a bibliotecii sub 1 000 m: fără km și cu metrii nepadați („+48.97” = „0+048.97”); fără semn, fără alt text
  if (w && afisareKmCanonica(w) !== text) return { eroare: `format km „${z}”${afisat}: afișarea nu corespunde valorii ${v}` }
  return { numar: v, text, km: true }
}
const esteKm = v => esteDubla(v) && v.km === true
/** `ssf` = XLSX.SSF (opțional): recunoașterea formatelor de dată; fără el se refuză doar procentele. */
export function randuriDinFoaie(ws, utils, ssf = null) {
  if (!ws || !ws['!ref']) return []
  // zona A1 … colțul din dreapta-jos al zonei folosite: rows[r][c] = celula (r, c) REALĂ, și pe rânduri, și pe coloane (nu de la începutul lui !ref)
  const ref = utils.decode_range(ws['!ref'])
  const rows = utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, range: utils.encode_range({ s: { r: 0, c: 0 }, e: ref.e }) })
  for (const adr of Object.keys(ws)) {
    if (adr[0] === '!') continue
    const cel = ws[adr]
    if (!cel) continue
    let eroare = null, inlocuitor
    if (cel.t === 'e') eroare = typeof cel.w === 'string' && cel.w ? cel.w : '#EROARE'
    else if (typeof cel.f === 'string' && (cel.t === 'z' || cel.v === undefined || cel.v === null)) eroare = `formulă fără rezultat (=${cel.f})`
    else if (cel.t === 'n' && typeof cel.z === 'string' && RE_FORMAT_KM.test(cel.z)) {
      // formatul de km: celulă km (doar coloana POZ. KM o acceptă) sau eroare cu motivul; nu trece prin lista albă generală și nici prin regula zerourilor
      const k = celulaKm(cel, cel.z)
      if (k.eroare) eroare = k.eroare; else inlocuitor = k
    }
    else eroare = formatNepotrivit(cel, ssf)
    // un număr AFIȘAT cu zerouri inițiale (format „000000” → „000123”) poate fi un identificator scris de om (serie, șarjă): celula devine „dublă”
    // { numar, text } — identificatorii păstrează TEXTUL afișat (altfel seria „000123” ar deveni „123” și reconcilierea ar lega altă țeavă), iar
    // măsurătorile (lungime, km) păstrează NUMĂRUL brut (afișarea e rotunjită la formatul fără zecimale: 12,37 → „000012”); spațiile de aliniere din format
    // („000000_);” → „000123 ”) nu fac parte din identificator și se taie
    // (zeroul REAL afișat „000000” rămâne numărul 0 = celulă necompletată, ca în formularele cu zerouri; nu devine identificatorul „000000”)
    const afisat = cel.t === 'n' && typeof cel.w === 'string' ? cel.w.trim() : ''
    if (!eroare && inlocuitor === undefined && cel.v !== 0 && /^0\d+$/.test(afisat) && afisat !== String(cel.v)) inlocuitor = { numar: cel.v, text: afisat }
    if (eroare || inlocuitor !== undefined) {
      const { r, c } = utils.decode_cell(adr)
      while (rows.length <= r) rows.push([])
      rows[r][c] = eroare ? { eroare } : inlocuitor
    }
  }
  return rows
}
// erorile Excel din coloanele citite ale unui rând de date: lista „coloana (adresa: #DIV/0!)” sau [] (verificată ÎNAINTEA oricărei citiri a rândului)
// o celulă cu format de km e eroare în ORICE coloană citită în afară de POZ. KM (cheia „km”): o lungime / serie / tronson afișate „2+009.03” nu sunt dovedite
const eroriRand = (r, col, i) => Object.entries(col)
  .filter(([k, j]) => esteEroare(r[j]) || (k !== 'km' && esteKm(r[j])))
  .map(([k, j]) => `${k} (${adresa(i, j)}: ${esteEroare(r[j]) ? r[j].eroare : `format km (afișat ${r[j].text}) în afara coloanei POZ. KM`})`)
// eticheta de antet, comparabilă: fără diacritice, fără spații / puncte, litere mici („SERIE\r\nUNICĂ DE\r\nIDENTIFICARE” → „serieunicadeidentificare”)
export const eticheta = v => txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
// celula goală a formularului: null, '', doar spații, sau zero (centralizatorul DWG are 0 în rândurile necompletate; „0” / „0.00” la fel)
// (o celulă „dublă” e goală DOAR dacă numărul ei brut e 0 — convenția formularului „0 = necompletat”; 0,12 afișat „000000” nu e gol)
const gol = v => (esteDubla(v) ? v.numar === 0 : (v === null || v === undefined || v === 0 || txt(v) === '' || /^0+([.,]0+)?$/.test(txt(v))))
const text = v => (gol(v) ? null : txt(v))

/**
 * Tronsonul scris într-un text („… - Tronson 1 Lot 1 …”, „TRONSON 11”, „T1”, „TR2”, „Tr.1 COMPLET”, „TR 1 FOD”): numărul, null (niciunul) sau
 * { invalid } când textul numește MAI MULTE tronsoane („Tronson 1 / Tronson 2”) — ambiguu, nu „primul”. Tokenul e întreg: „Tronson 1A”,
 * „Tronson 1.5”, „T1S108” nu dau tronsonul 1. 0 / gol = celulă necompletată.
 */
// după număr poate urma DOAR: sfârșitul, spațiu, paranteză închisă, liniuță / „/” / „_” (listele le prinde RE_LISTA) sau un semn de punctuație care nu
// începe o zecimală; orice altceva („1A”, „1.5”, „T1S108”, „1+2”, „1%”) = tokenul nu e întreg → desemnare necitibilă (ambiguă)
const RE_TRONSON = /(?:^|[^a-z0-9])(?:tronson(?:ul)?\s*(?:nr\.?\s*)?|tr\.?\s*|t)(\d{1,3})(?=$|[\s)\]_\-‐-―/]|[.,;:](?!\d))/gi
// orice „desemnare” de tronson din text (cu sau fără număr citibil): fiecare trebuie să fie o potrivire validă, altfel textul e ambiguu
const RE_DESEMNARE = /tronson|(?:^|[^a-z0-9])tr\.?\s*\d|(?:^|[^a-z0-9])t\d/gi
// o listă după număr („1 / 2”, „1-2”, „1, 2”, „1 + 2”, „1 & 2”) = mai multe tronsoane
// (orice liniuță — cratimă, en dash, em dash —, „/”, „,”, „;”, „+”, „&” sau un conector: „1 si 2”, „1 și 2”, „1 pana la 3”, „1 la 3”, „1 and 2”)
const RE_LISTA = /^\s*(?:[-‐-―/,;+&*]|(?:si|și|and|la|pana\s*la|până\s*la|pina\s*la)(?![a-z]))\s*\d/i
// un operator / procent după spațiu („Tronson 1 %”, „Tronson 1 +”, „Tronson 1 *”) = desemnare incompletă; liniuța / „/” urmate de TEXT rămân sufixe
// descriptive legitime („Tronson 1 - Prunisor”, „Tronson 1 / rev.2”)
const RE_OPERATOR = /^\s+[%*+&^=]/
export function tronsonDinText(v) {
  if (gol(v)) return null
  const s = txt(v)
  const gasite = new Set(), potriviri = [...s.matchAll(RE_TRONSON)]
  let lista = false
  for (const m of potriviri) {
    const n = Number(m[1]); if (n > 0) gasite.add(n)
    const rest = s.slice(m.index + m[0].length)
    if (RE_LISTA.test(rest) || RE_OPERATOR.test(rest)) lista = true
  }
  const desemnari = (s.match(RE_DESEMNARE) || []).length
  if (gasite.size === 0 && !lista && desemnari === 0) return null
  // ambiguu: mai multe numere, o listă după număr, sau desemnări care n-au dat o potrivire validă („Tronson 1 / Tronson 2A”, „Tronson 1 / 2”)
  if (gasite.size > 1 || lista || desemnari !== potriviri.length || gasite.size === 0) return { invalid: s, tronsoane: [...gasite] }
  return [...gasite][0]
}

/**
 * Km-ul din POZ. KM: „0+048.97” / „0+048,97” → 48.97 m; „45+012” → 45012; „2Km+00M” → 2000; număr → metri; gol / 0 → null (necunoscut);
 * altă formă → { invalid } (nu se ghicește). Rezultatul are cel mult 2 zecimale (altfel { invalid }: serverul refuză nereprezentabilul).
 */
export function kmDinText(v) {
  if (esteDubla(v)) return kmDinText(v.numar)   // măsurătoare: numărul brut, nu afișarea rotunjită (și celula cu format de km: metrii din celulă)
  if (gol(v)) return null
  // numărul brut: în domeniul formei text (peste KM_MAX_M verificarea celor 2 zecimale nu mai e exactă în virgulă mobilă → necitit, nu rotunjit)
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v <= KM_MAX_M && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? Math.round(v * 100) / 100 : { invalid: String(v) }
  // fără lipirea cifrelor: spațiile sunt permise doar în jurul lui „+” și înaintea unităților („2 Km + 00 M”); „12 34” / „0+0 48.97” = necitit
  const s = txt(v).toUpperCase()
  let m = s.match(/^(\d{1,4})\s?(?:KM)?\s?\+\s?(\d{1,3}(?:[.,]\d{1,2})?)\s?M?$/)
  if (m) return Math.round((Number(m[1]) * 1000 + Number(m[2].replace(',', '.'))) * 100) / 100
  m = s.match(/^(\d{1,7})(?:[.,](\d{1,2}))?$/)
  if (m) return Number(`${m[1]}.${m[2] || '0'}`)
  return { invalid: txt(v) }
}

/**
 * Lungimea cuponului: număr Excel pozitiv cu cel mult 2 zecimale, sau text RO / EN de forma „12,37” / „12.37” / „12”; altceva (3 zecimale, „0x10”,
 * „12 34”, negativ) = { invalid } — fără rotunjire și fără coerciție (L11 / L17): serverul primește exact ce e în celulă sau nimic.
 */
export function numar2(v) {
  if (esteKm(v)) return { invalid: `format km ${v.text}` }   // o poziție km nu e o lungime (plasă: eroriRand o refuză deja în afara coloanei POZ. KM)
  if (esteDubla(v)) return numar2(v.numar)      // măsurătoare: numărul brut, nu afișarea rotunjită
  if (gol(v)) return null
  // numărul brut: în domeniul formei text (cel mult 6 cifre întregi), din același motiv ca la km (precizia verificării zecimalelor)
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v <= LUNGIME_MAX_M && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? Math.round(v * 100) / 100 : { invalid: String(v) }
  const m = txt(v).match(/^(\d{1,6})(?:[.,](\d{1,2}))?$/)
  return m ? Number(`${m[1]}.${m[2] || '0'}`) : { invalid: txt(v) }
}

/**
 * Găsește rândul de antet (prima linie în care fiecare etichetă cerută apare într-o celulă) și întoarce indexul + coloanele.
 * O etichetă potrivită de MAI MULTE coloane = antet ambiguu ({ ambigue }): nu se alege „prima” (L13).
 */
// textul BRUT al etichetei, doar curățat (fără diacritice, litere mici, spațiile strânse): semnele și unitățile („%”, „(m)”, „mm”) rămân vizibile predicatelor
const etichetaBruta = v => txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
function antet(rows, cerute, maxRanduri = 30) {
  for (let i = 0; i < Math.min(rows.length, maxRanduri); i++) {
    const r = rows[i] || []
    const et = r.map(etichetaBruta)
    const col = {}, ambigue = []
    for (const [cheie, potriveste] of Object.entries(cerute)) {
      const j = et.map((e, k) => (e && potriveste(e) ? k : -1)).filter(k => k >= 0)
      if (j.length === 1) col[cheie] = j[0]
      else if (j.length > 1) { col[cheie] = j[0]; ambigue.push(`${cheie} (coloanele ${j.map(k => k + 1).join(', ')})`) }
    }
    if (Object.keys(cerute).every(k => col[k] !== undefined)) return { rand: i, col, ambigue }
  }
  return null
}

/** Recunoaște foaia după antet: 'centralizator_intern' („Indicativ sudura” + „Serie unica…”), 'centralizator_dwg' („POZ.” + „SUDURĂ” + „POZ. KM”) sau null. */
export function recunoasteFoaie(rows) {
  if (antet(rows, ANTET_INTERN)) return 'centralizator_intern'
  if (antet(rows, ANTET_DWG)) return 'centralizator_dwg'
  return null
}
// etichetele acceptate sunt EXACTE pe textul BRUT (semnele și unitatea NU se șterg înainte): „Lungime teava” / „Lungime (m)” / „Lungime m” da,
// „Lungime mm” / „Lungime (%)” / „Lungime %” nu — un antet cu altă unitate sau alt sens nu e „formatul cunoscut” și foaia nu se recunoaște (refuz, nu
// presupunerea unității; L11 / L13 / L17). Punctul final al abrevierilor („POZ.”, „CANT.”) e permis.
const UM_M = String.raw`(\s*\(\s*m\s*\)|\s+m)?`
const ANTET_INTERN = { indicativ: e => /^indicativ\s*sudur[ai]?\.?$/.test(e), serie: e => /^serie\s*unic[a]?(\s*de\s*identificare)?$/.test(e), sarja: e => /^sarj[ae]\.?$/.test(e),
  lungime: e => new RegExp(String.raw`^lungime(\s*teava)?${UM_M}$`).test(e), poanson: e => /^poanson(\s*sudor)?$/.test(e) }
const ANTET_DWG = { poz: e => /^poz\.?$/.test(e), serie: e => /^serie\s*unic[a]?(\s*de\s*identificare)?$/.test(e) || e === 'serie', sarja: e => /^sarj[ae]\.?$/.test(e),
  cant: e => new RegExp(String.raw`^cant(itate)?\.?${UM_M}$`).test(e), tronson: e => e === 'tronson', km: e => /^poz\.?\s*km\.?$/.test(e), sudura: e => /^sudur[ai]?\.?$/.test(e) }
const antetAmbiguu = a => `antet ambiguu: ${a.ambigue.join('; ')} — fișierul nu se citește`

/**
 * Foaia „Centralizator” a schemei de montaj interne (o linie pe sudură: indicativ, serie, șarjă, lungime, poanson; Nr.WPS / Procedeu goale).
 * Tronsonul scris în fișier = din titlul foii (rândurile de deasupra antetului: „… Tronson 1 …”); două tronsoane în titlu = ambiguu (problemă).
 * Km lipsă (nu e în foaie).
 */
export function citesteCentralizatorIntern({ fisier, foaie, rows }) {
  const a = antet(rows, ANTET_INTERN)
  if (!a) return { format: 'centralizator_intern', fisier, foaie, necunoscuta: true, randuri: [], sarite: [], probleme: ['antetul „Indicativ sudura / Serie unica / Sarja / Lungime / Poanson” nu s-a găsit'] }
  if (a.ambigue.length) return { format: 'centralizator_intern', fisier, foaie, tronson_text: null, randuri: [], sarite: [], probleme: [antetAmbiguu(a)] }
  const probleme = [], tronsoane = new Set()
  let ambiguu = null
  for (let i = 0; i < a.rand; i++) for (const c of rows[i] || []) {
    if (!/tronson|\btr\.?\s*\d|(^|[^a-z0-9])t\d/i.test(txt(c))) continue
    const t = tronsonDinText(c)
    if (t !== null && typeof t === 'object') ambiguu = t
    else if (t !== null) tronsoane.add(t)
  }
  if (ambiguu) probleme.push(`titlul foii nu spune fără ambiguitate tronsonul: „${ambiguu.invalid}”`)
  else if (tronsoane.size > 1) probleme.push(`titlul foii numește mai multe tronsoane: ${[...tronsoane].map(t => 'T' + t).join(', ')}`)
  const tronson_text = !ambiguu && tronsoane.size === 1 ? 'T' + [...tronsoane][0] : null
  const randuri = [], sarite = []
  for (let i = a.rand + 1; i < rows.length; i++) {
    const r = rows[i] || [], rand = i + 1
    const erori = eroriRand(r, a.col, i)
    if (erori.length) { probleme.push(`rândul ${rand}: eroare Excel în ${erori.join(', ')}`); continue }
    const indicativ = text(r[a.col.indicativ]), serie = text(r[a.col.serie])
    // rând gol al formularului = TOATE coloanele citite goale; orice altă celulă completată (doar poansonul, doar lungimea) = rând raportat, nu șters (L12)
    if (!indicativ && !serie && gol(r[a.col.sarja]) && gol(r[a.col.lungime]) && gol(r[a.col.poanson])) continue
    if (!indicativ) { sarite.push({ rand, motiv: serie ? 'fără indicativ' : 'fără indicativ și fără serie (alte celule completate)', serie, sarja: text(r[a.col.sarja]), lungime: numar2(r[a.col.lungime]), poanson: text(r[a.col.poanson]) }); continue }
    randuri.push({ rand, indicativ, serie, sarja: text(r[a.col.sarja]), lungime_m: numar2(r[a.col.lungime]), poanson: text(r[a.col.poanson]), km_m: null, data_sudura: null })
  }
  return { format: 'centralizator_intern', fisier, foaie, tronson_text, randuri, sarite, probleme }
}

/**
 * Centralizatorul beneficiarului „înainte de lansare” (POZ., LOT, SERIE, TIP, DIMENSIUNE, ȘARJĂ, CANT., TRONSON, POZ. KM, SUDURĂ, PM, PA-UT, UT, DOCUMENT).
 * Tronsonul scris în fișier = coloana TRONSON (o singură valoare distinctă; mai multe sau valori necitite = problemă, fără ghicire). Km din POZ. KM.
 * Rândul de total („TOTAL LANSAT :”) nu are indicativ / serie → raportat ca sărit, nu șters tăcut; un rând cu indicativ se citește oricum, oricare
 * ar fi POZ.-ul lui.
 */
export function citesteCentralizatorDwg({ fisier, foaie, rows }) {
  const a = antet(rows, ANTET_DWG)
  if (!a) return { format: 'centralizator_dwg', fisier, foaie, necunoscuta: true, randuri: [], sarite: [], probleme: ['antetul „POZ. / SERIE / ȘARJĂ / CANT. / TRONSON / POZ. KM / SUDURĂ” nu s-a găsit'] }
  if (a.ambigue.length) return { format: 'centralizator_dwg', fisier, foaie, tronson_text: null, randuri: [], sarite: [], probleme: [antetAmbiguu(a)] }
  const randuri = [], sarite = [], probleme = [], tronsoane = new Set(), tronsoaneNecitite = []
  for (let i = a.rand + 1; i < rows.length; i++) {
    const r = rows[i] || [], rand = i + 1
    const erori = eroriRand(r, a.col, i)
    if (erori.length) { probleme.push(`rândul ${rand}: eroare Excel în ${erori.join(', ')}`); continue }
    const indicativ = text(r[a.col.sudura]), serie = text(r[a.col.serie])
    // coloana TRONSON se citește pe ORICE rând de date (și pe cele de continuare, fără indicativ / serie): o valoare contradictorie sau necitibilă
    // acolo contează la validarea 1 la fel ca pe rândurile sudurilor (nu se poate declara „coloana e goală” cât timp vreun rând o are completată)
    const tv = r[a.col.tronson]
    if (!gol(tv)) { const t = tronsonDinText(tv); if (typeof t === 'number') tronsoane.add(t); else tronsoaneNecitite.push(`${txt(tv)} (rândul ${rand})`) }
    if (!indicativ && !serie) {
      // rând gol al formularului = toate coloanele citite goale (POZ.-ul numerotat nu contează); orice altceva completat = raportat, nu șters (L12)
      const altceva = ['sarja', 'cant', 'tronson', 'km'].filter(k => !gol(r[a.col[k]]))
      if (altceva.length) sarite.push({ rand, motiv: /^total/i.test(txt(r[a.col.poz])) ? 'rând de total' : `fără indicativ și fără serie (completate: ${altceva.map(k => k === 'tronson' ? `tronson „${txt(tv)}”` : k).join(', ')})`, cant: numar2(r[a.col.cant]), sarja: text(r[a.col.sarja]), tronson: text(tv) })
      continue
    }
    if (!indicativ) { sarite.push({ rand, motiv: 'fără indicativ', serie, sarja: text(r[a.col.sarja]), lungime: numar2(r[a.col.cant]) }); continue }
    const km = kmDinText(r[a.col.km])
    randuri.push({ rand, indicativ, serie, sarja: text(r[a.col.sarja]), lungime_m: numar2(r[a.col.cant]), poanson: null, km_m: km, data_sudura: null })
  }
  let tronson_text = null
  if (tronsoaneNecitite.length) probleme.push(`coloana TRONSON are valori necitite: ${tronsoaneNecitite.slice(0, 5).join(', ')}${tronsoaneNecitite.length > 5 ? ` (+${tronsoaneNecitite.length - 5})` : ''}`)
  else if (tronsoane.size === 1) tronson_text = 'T' + [...tronsoane][0]
  else if (tronsoane.size > 1) probleme.push(`coloana TRONSON are ${tronsoane.size} valori diferite: ${[...tronsoane].map(t => 'T' + t).join(', ')}`)
  else probleme.push('coloana TRONSON e goală: tronsonul fișierului nu se poate citi')
  return { format: 'centralizator_dwg', fisier, foaie, tronson_text, randuri, sarite, probleme }
}

/** Tronsonul din NUMELE fișierului („… tronson 3 .xlsx”, „…_Tr.1 COMPLET…”, „…-TRONSON 2 rev.xlsx”): numărul sau null (niciunul sau mai multe). */
export function tronsonDinNumeFisier(nume) {
  const t = tronsonDinText(txt(nume))
  return typeof t === 'number' ? t : null
}

/**
 * Citește workbook-ul (foile ca { nume, rows }): alege foaia recunoscută (prima), întoarce citirea sau { necunoscuta: true } cu foile văzute.
 * Dacă foaia nu spune tronsonul (coloana TRONSON GOALĂ la unele centralizatoare DWG — nu „necitită”), îl ia din numele fișierului — tot text scris
 * de oameni — și o spune (tronson_sursa = 'nume_fisier'); validarea 1 se face apoi pe el. Fără niciun tronson scris → rămâne null (blocant).
 */
export function citesteWorkbook({ fisier, foi }) {
  for (const f of foi) {
    const fmt = recunoasteFoaie(f.rows)
    if (fmt !== 'centralizator_intern' && fmt !== 'centralizator_dwg') continue
    const c = fmt === 'centralizator_intern' ? citesteCentralizatorIntern({ fisier, foaie: f.nume, rows: f.rows }) : citesteCentralizatorDwg({ fisier, foaie: f.nume, rows: f.rows })
    c.tronson_sursa = c.tronson_text ? 'foaie' : null
    c.note = []
    const doarGoala = c.probleme.length === 1 && /TRONSON e goal/.test(c.probleme[0])
    if (!c.tronson_text && doarGoala) {
      const t = tronsonDinNumeFisier(fisier)
      if (t !== null) {
        c.tronson_text = 'T' + t; c.tronson_sursa = 'nume_fisier'
        c.note = [c.probleme[0] + '; tronsonul s-a luat din numele fișierului']
        c.probleme = []
      }
    }
    return c
  }
  return { fisier, necunoscuta: true, foi: foi.map(f => f.nume), randuri: [], sarite: [], probleme: ['nicio foaie recunoscută (Centralizator intern sau CENTRALIZATOR DWG)'] }
}

// ════════════════════════════════════════════════════════════════════════
// MAI MULTE FIȘIERE PE ACELAȘI TRONSON (02.12.2026): pachetul final al unui tronson poate fi împărțit în „… FINAL 1.xlsx” + „… FINAL 2.xlsx”. Fiecare
// fișier se citește cu regulile de mai sus (citesteWorkbook), apoi citirile se COMPUN într-o singură citire (aceeași formă) → o singură previzualizare,
// un singur plan, o singură aplicare. UN singur fișier = citirea lui neschimbată (exact ca înainte). Reguli: același format și același tronson în toate
// fișierele (altfel problemă = blocant); aceeași sudură în două fișiere = blocant cu ambele poziții (previzualizeazaLocal), nu „prima găsită” (L13);
// nimic nu dispare tăcut: rândurile sărite, racordurile și problemele rămân pe fișierul lor (L12).
// Rândul din payload (serverul cere un întreg 1..1000000, fără alt câmp) = k·100000 + rândul din fișierul k (k = poziția aleasă, 1..9): „F2:97” → 200097,
// decodabil și din BD (izo_dosar_suduri.rand), cu lista fișierelor din `fisier` în aceeași ordine.
// Sursa (cheia anti-reimport a serverului = fisier_sha256 + foaie): amprenta COMPUSĂ = SHA-256 al manifestului canonic (sha256 + foaia fiecărui fișier,
// sortate: același set de fișiere în altă ordine = aceeași sursă, L16) și foile sortate; `fisier` = numele în ordinea aleasă. Amprentele individuale NU
// încap în coloanele de azi (un singur fisier_sha256): coloana pentru lista lor e o migrare separată (propusă, neinclusă).
// ════════════════════════════════════════════════════════════════════════
export const MAX_FISIERE = 9
export const PAS_RAND = 100000
const SEP_COMPUS = ' | '
const LUNGIME_FISIER = 300, LUNGIME_FOAIE = 200   // CHECK-urile izo_dosar_importuri.fisier / foaie (20270117a): peste = refuz, nu tăiere
const etichetaFormat = f => (f === 'centralizator_dwg' ? 'centralizator beneficiar' : f === 'centralizator_intern' ? 'schemă internă' : 'nerecunoscut')
/** Poziția „Fk:rând” a unui rând din payload-ul compus (k·100000 + rând), sau null când citirea are un singur fișier / rândul nu e compus. */
export function pozitieRand(rand, nFisiere) {
  if (!(nFisiere >= 2) || !Number.isInteger(rand)) return null
  const k = Math.floor(rand / PAS_RAND), r = rand % PAS_RAND
  return k >= 1 && k <= nFisiere && r >= 1 ? `F${k}:${r}` : null
}
/** Manifestul canonic al sursei compuse (intrarea amprentei compuse): o linie „sha256 TAB foaie” pe fișier, sortate (ordinea aleasă nu schimbă sursa). */
export function manifestCompus(fisiere) {
  const linii = fisiere.map(f => `${f.sha256 ?? ''}\t${f.citire?.foaie ?? ''}`).sort()
  return ['izo_dosar_compus_v1', ...linii].join('\n')
}
/** Amprenta sursei compuse (hex 64) = SHA-256 pe octeții UTF-8 ai manifestului canonic; null dacă vreun fișier n-are amprentă (compunerea e oricum blocată). */
export async function amprentaCompusa(fisiere, subtle) {
  if (!fisiere.every(f => /^[0-9a-f]{64}$/.test(f.sha256 || ''))) return null
  return sha256Hex(new TextEncoder().encode(manifestCompus(fisiere)), subtle)
}
/**
 * Compune citirile fișierelor alese (în ordinea aleasă): [{ nume, sha256, citire }] → o citire cu forma lui citesteWorkbook, plus `compus`
 * ({ fisiere: [{ k, nume, sha256, foaie, format, tronson_text, tronson_sursa, randuri, sarite }], tronson_raportat }). Un singur fișier → citirea lui, neatinsă.
 */
export function compuneCitiri(fisiere) {
  if (!Array.isArray(fisiere) || fisiere.length === 0) throw new Error('compunere: niciun fișier')
  if (fisiere.length === 1) return fisiere[0].citire
  const probleme = [], note = [], randuri = [], sarite = [], formate = new Set(), tronsoane = new Map()
  let tronson_raportat = false
  const eticheta = (k, f) => `F${k} „${f.nume}”`
  if (fisiere.length > MAX_FISIERE) probleme.push(`${fisiere.length} fișiere (cel mult ${MAX_FISIERE} pe un import)`)
  // același conținut ales de două ori = același fișier (sudurile ar apărea dublate): problemă pe perechea de poziții
  const dupaSha = new Map()
  fisiere.forEach((f, i) => { if (f.sha256) { if (dupaSha.has(f.sha256)) probleme.push(`F${dupaSha.get(f.sha256)} și F${i + 1} sunt același fișier (același conținut, SHA-256 identic)`); else dupaSha.set(f.sha256, i + 1) } })
  const sumar = fisiere.map((f, i) => {
    const k = i + 1, c = f.citire || { necunoscuta: true, probleme: ['citire lipsă'], randuri: [], sarite: [] }
    const et = eticheta(k, f)
    if (!/^[0-9a-f]{64}$/.test(f.sha256 || '')) probleme.push(`${et}: amprenta SHA-256 a fișierului lipsește`)
    for (const p of c.probleme || []) probleme.push(`${et}: ${p}`)
    for (const n of c.note || []) note.push(`${et}: ${n}`)
    if (!c.necunoscuta) {
      formate.add(c.format)
      const t = tronsonDinText(c.tronson_text)
      if (typeof t === 'number') tronsoane.set(k, t)
      else { tronson_raportat = true; probleme.push(`${et}: fișierul nu spune (fără ambiguitate) cărui tronson îi aparține`) }
      if (!(c.randuri || []).length && !(c.probleme || []).length) probleme.push(`${et}: niciun rând de sudură în foaia „${c.foaie}”`)
    }
    for (const r of c.randuri || []) {
      if (!Number.isInteger(r.rand) || r.rand < 1 || r.rand >= PAS_RAND) { probleme.push(`${et}: rândul ${r.rand} nu încape în numerotarea compusă (cel mult ${PAS_RAND - 1})`); continue }
      randuri.push({ ...r, rand: k * PAS_RAND + r.rand, fisier_k: k, rand_fisier: r.rand })
    }
    for (const s of c.sarite || []) sarite.push({ ...s, rand: Number.isInteger(s.rand) && s.rand >= 1 && s.rand < PAS_RAND ? k * PAS_RAND + s.rand : s.rand, fisier_k: k, rand_fisier: s.rand })
    return { k, nume: f.nume, sha256: f.sha256 ?? null, foaie: c.foaie ?? null, format: c.necunoscuta ? null : c.format, tronson_text: c.tronson_text ?? null,
      tronson_sursa: c.tronson_sursa ?? null, randuri: (c.randuri || []).length, sarite: (c.sarite || []).length, necunoscuta: !!c.necunoscuta }
  })
  if (formate.size > 1) probleme.push(`fișierele au formate diferite (${sumar.filter(s => s.format).map(s => `F${s.k} ${etichetaFormat(s.format)}`).join(', ')}): nu se comasează`)
  const nrTronsoane = new Set(tronsoane.values())
  if (nrTronsoane.size > 1) { tronson_raportat = true; probleme.push(`fișierele sunt ale unor tronsoane diferite: ${[...tronsoane].map(([k, t]) => `F${k} T${t}`).join(', ')}`) }
  const toateCuTronson = sumar.every(s => s.necunoscuta || tronsoane.has(s.k))
  const tronson_text = nrTronsoane.size === 1 && toateCuTronson && !sumar.some(s => s.necunoscuta) ? 'T' + [...nrTronsoane][0] : null
  if (sumar.some(s => s.necunoscuta)) tronson_raportat = true
  const fisier = fisiere.map(f => String(f.nume ?? '').trim()).join(SEP_COMPUS)
  const foaie = sumar.map(s => String(s.foaie ?? '').trim()).sort().join(SEP_COMPUS)
  if (fisier.length > LUNGIME_FISIER) probleme.push(`numele fișierelor puse împreună au ${fisier.length} caractere (cel mult ${LUNGIME_FISIER} în proveniență): scurtează numele fișierelor`)
  if (foaie.length > LUNGIME_FOAIE) probleme.push(`numele foilor puse împreună au ${foaie.length} caractere (cel mult ${LUNGIME_FOAIE})`)
  return { format: formate.size === 1 ? [...formate][0] : null, fisier, foaie, tronson_text,
    tronson_sursa: tronson_text ? (sumar.some(s => s.tronson_sursa === 'nume_fisier') ? 'nume_fisier' : 'foaie') : null,
    randuri, sarite, probleme, note, compus: { fisiere: sumar, tronson_raportat } }
}

// sufixul de remediere NUMEROTATĂ după normalizarea legacy (care scoate doar „R” simplu): același predicat ca în S2 (src/izoNdtImportDosar.js)
const RE_REMEDIERE_NUMEROTATA = /R[0-9]$/
/** Eticheta remedierii pentru om: '' / 'R' / 'R2'… (aceeași formă ca etichetaRemediere din #1239, src/lib/izoNdt.js; de unificat după merge-ul lui). */
export const etichetaRemediere = r => (Number.isInteger(r) && r > 0 ? (r === 1 ? 'R' : `R${r}`) : '')

/**
 * Previzualizarea LOCALĂ (înaintea serverului), pe aceleași reguli ca fn_izo_dosar_plan pentru ce se poate ști fără bază: identitatea
 * fiecărui indicativ (normalizarea legacy: R final = remediere, D1), validarea 1 (tronsonul din fișier = tronsonul ales), duplicatele,
 * racordurile (alt tronson, cel mult 2), valorile necitite (km / lungime). Serverul rămâne autoritatea (drept, reconciliere, diff).
 * tronsonCod = codul tronsonului ales în ecran („T1” / „TR12” / „TR 1 FOD”), citit cu aceeași regulă ca fn_sud_tronson_nr (tronsonNrDinCod, L19).
 */
export function previzualizeazaLocal(citire, { tronsonCod }) {
  const tnr = tronsonNrDinCod(tronsonCod)
  const blocante = [], avertismente = [], randuri = []
  if (citire.necunoscuta) blocante.push({ cod: 'foaie_necunoscuta', detaliu: citire.probleme.join('; ') })
  for (const p of citire.probleme || []) if (!citire.necunoscuta) blocante.push({ cod: 'fisier', detaliu: p })
  if (tnr === null) blocante.push({ cod: 'tronson_fara_numar', detaliu: `codul tronsonului ales nu are număr: ${tronsonCod ?? '—'}` })
  const tText = tronsonDinText(citire.tronson_text)
  // citirea COMPUSĂ din mai multe fișiere (compuneCitiri): mesajele pe rând poartă și poziția „Fk:rând”; la un singur fișier nu se schimbă nimic
  const compus = citire.compus || null
  const cuPoz = (m, r) => (compus && r && r.fisier_k ? { ...m, poz: `F${r.fisier_k}:${r.rand_fisier}` } : m)
  if (!citire.necunoscuta) {
    // (la compunere, tronsonul lipsă / diferit între fișiere e deja o problemă pe fișierul lui: nu se repetă ca „fișierul nu spune”)
    if (typeof tText !== 'number') { if (!compus?.tronson_raportat) blocante.push({ cod: 'tronson_fisier_lipsa', detaliu: compus ? 'fișierele nu spun (fără ambiguitate) cărui tronson îi aparțin' : 'fișierul nu spune (fără ambiguitate) cărui tronson îi aparține' }) }
    else if (tnr !== null && tText !== tnr) blocante.push({ cod: 'tronson_fisier_diferit', detaliu: compus ? `fișierele sunt ale tronsonului ${tText}, ales ${tnr}` : `fișierul este al tronsonului ${tText}, ales ${tnr}` })
  }
  const vazute = new Map()
  // (doar la compunere) remedierile numerotate văzute, pe identitatea de BAZĂ a sudurii (T3S5R2 → T3S5, normalizatorul aliniat cu serverul): aceeași
  // sudură în două fișiere = blocant și când una din forme e R2…; în ACELAȘI fișier perechea o decide serverul, ca la un singur fișier (Jakarinos r1)
  const vazuteRem = new Map()
  const dublaFisiere = (r, cheie, prima) => cuPoz({ cod: 'sudura_in_doua_fisiere', rand: r.rand,
    detaliu: `${cheie} (F${prima.fisier_k}:${prima.rand_fisier} și F${r.fisier_k}:${r.rand_fisier})${prima.indicativ !== r.indicativ ? ` — ${prima.indicativ} / ${r.indicativ}` : ''}` }, r)
  let racorduri = 0
  for (const r of citire.randuri) {
    // valorile necitite se verifică pe TOATE rândurile (și pe racorduri, și pe indicativele necitite): tot ce intră în payload trebuie să fie citibil —
    // altfel „poate merge la server” ar fi contrazis de constructorul payload-ului (aceeași regulă în ambele locuri)
    if (r.km_m && typeof r.km_m === 'object') blocante.push(cuPoz({ cod: 'km_necitit', rand: r.rand, detaliu: r.km_m.invalid }, r))
    if (r.lungime_m && typeof r.lungime_m === 'object') blocante.push(cuPoz({ cod: 'lungime_necitita', rand: r.rand, detaliu: r.lungime_m.invalid }, r))
    let n = normalizeazaSudura(r.indicativ, { mod: 'legacy', tronson: tnr ?? undefined })
    // v3 (fn_sud_cod_normalizeaza din 20270124a): seriile SA / SW / SR și BIS / NOU — formele pe care regula legacy nu le citește ('format') — prin
    // replica normalizatorului serverului (normalizeazaRandBuletin, paritate SQL dovedită); adusă la forma legacy (remedierea numerotată rămâne în sufix,
    // ca mai jos), cu cheia serverului: „T10SA1” → „T10S1#SA” (≠ T10S1), „T3S191BIS” → „T3S191BIS”; v3.1 (20270125a): „TR10 TD14 SW1” → „T10S1#SW@TD14”
    // (≠ T10S1#SW de pe traseu); v3.2 (20270132a): sudura suplimentară „T10SW65/2” → „T10S65#SW/2” (≠ T10S65#SW, ≠ T10S65#SWB). Motivele de refuz
    // (TD fără număr / ciudat, serie / localizare ambiguă, R1, RR, „/k” nul / cu literă / ambiguu) = necitit.
    let inlocuieste = null
    if (n.stare !== 'ok' && n.motiv === 'format' && tnr !== null) {
      const v = normalizeazaRandBuletin(r.indicativ, tnr)
      if (v.stare === 'ok' || v.motiv === 'alt_tronson') {
        n = { stare: 'ok', motiv: null, tronson: v.tronson, nr: v.nr, sufix: v.sufix + (v.remediere >= 2 ? `R${v.remediere}` : ''), refacuta: v.remediere === 1,
          altTronson: v.motiv === 'alt_tronson' }
        inlocuieste = v.inlocuieste
      } else n = { stare: 'cod_ilizibil', motiv: v.motiv }
    }
    const x = { ...r, cheie: null, nr: null, sufix: '', refacuta: false, remediere: 0, stare: 'ok' }
    if (n.stare !== 'ok') { x.stare = 'necitit'; blocante.push(cuPoz({ cod: 'indicativ_necitit', rand: r.rand, detaliu: `${r.indicativ} (${n.motiv})` }, r)); randuri.push(x); continue }
    if (n.altTronson) { x.stare = 'racord'; racorduri++; avertismente.push(cuPoz({ cod: 'racord_alt_tronson', rand: r.rand, detaliu: r.indicativ }, r)); randuri.push(x); continue }
    // remedierea NUMEROTATĂ (spec v1.3 D1: R2, R3… = a n-a remediere a ACELEIAȘI suduri): „R<cifră>” la finalul sufixului („R2”, „/R2”, „AR3”, și „R1”) nu e
    // sufix de cod. Identitatea și numărul le stabilește SERVERUL (fn_sud_cod_normalizeaza — singura definiție, L19): rândul merge în payload și apare în
    // planul serverului ca remediere (cu 20270120a aplicată) sau ca blocant 'remediere_numerotata' (înainte). Local: stare 'remediere', avertisment, fără
    // cheie (nu intră în dedup-ul local — serverul îl face cu regula reală: T1S5 + T1S5R2 = indicativ_dublat)
    if (RE_REMEDIERE_NUMEROTATA.test(n.sufix)) {
      x.stare = 'remediere'; x.nr = n.nr; x.sufix = n.sufix
      avertismente.push(cuPoz({ cod: 'remediere_numerotata', rand: r.rand, detaliu: `${r.indicativ}: remediere numerotată (R2, R3…) — identitatea și numărul le decide serverul (cu migrarea 20270120a aplicată: a n-a remediere a aceleiași suduri; înainte, serverul refuză rândul)` }, r))
      if (compus && tnr !== null) {
        // identitatea de bază (fără R<n>) prin normalizatorul aliniat cu serverul; o formă pe care nu o citește (R1, RR) rămâne doar a serverului
        const v = normalizeazaRandBuletin(r.indicativ, tnr)
        const baza = v.stare === 'ok' ? v.cod : null
        if (baza) {
          const prima = [vazute.get(baza), vazuteRem.get(baza)].find(p => p && p.fisier_k !== r.fisier_k)
          if (prima) { x.stare = 'dublat'; blocante.push(dublaFisiere(r, baza, prima)) }
          if (!vazuteRem.has(baza)) vazuteRem.set(baza, r)
        }
      }
      randuri.push(x); continue
    }
    x.nr = n.nr; x.sufix = n.sufix; x.refacuta = n.refacuta; x.remediere = n.refacuta ? 1 : 0; x.cheie = `T${n.tronson}S${n.nr}${n.sufix}`
    const primaRem = compus ? vazuteRem.get(x.cheie) : null
    if (vazute.has(x.cheie)) {
      x.stare = 'dublat'
      const prima = vazute.get(x.cheie)
      // la compunere: aceeași sudură în DOUĂ fișiere = blocant cu ambele poziții (nu se alege tacit una); în același fișier rămâne indicativ_dublat
      if (compus) blocante.push(prima.fisier_k !== r.fisier_k ? dublaFisiere(r, x.cheie, prima)
        : cuPoz({ cod: 'indicativ_dublat', rand: r.rand, detaliu: `${x.cheie} (F${prima.fisier_k}:${prima.rand_fisier} și F${r.fisier_k}:${r.rand_fisier})` }, r))
      else blocante.push({ cod: 'indicativ_dublat', rand: r.rand, detaliu: `${x.cheie} (și pe rândul ${prima.rand})` })
    }
    else {
      vazute.set(x.cheie, r)
      // remedierea numerotată a aceleiași suduri într-un fișier ANTERIOR (F1: T3S5R2, F2: T3S5) = tot aceeași sudură în două fișiere
      if (primaRem && primaRem.fisier_k !== r.fisier_k) { x.stare = 'dublat'; blocante.push(dublaFisiere(r, x.cheie, primaRem)) }
    }
    if (!r.serie) avertismente.push(cuPoz({ cod: 'fara_serie', rand: r.rand, detaliu: x.cheie }, r))
    // BIS / NOU: sudură nouă care o înlocuiește pe cea tăiată — importul NU elimină nimic; omul o marchează eliminată (Buletine NDT → suduri eliminate)
    if (inlocuieste) avertismente.push(cuPoz({ cod: 'inlocuieste', rand: r.rand, detaliu: `${afisareCodSudura(x.cheie)} înlocuiește sudura tăiată ${afisareCodSudura(inlocuieste)}: marcheaz-o eliminată dacă nu e deja` }, r))
    randuri.push(x)
  }
  if (racorduri > 2) blocante.push({ cod: 'foaie_alt_tronson', detaliu: `${racorduri} indicative ale altui tronson (cel mult 2 racorduri)` })
  if (!citire.necunoscuta && !(citire.probleme || []).length && randuri.filter(x => x.stare === 'ok' || x.stare === 'dublat' || x.stare === 'remediere').length === 0) blocante.push({ cod: 'fara_randuri', detaliu: 'niciun indicativ al tronsonului' })
  if (citire.randuri.length > MAX_RANDURI) blocante.push({ cod: 'prea_multe_randuri', detaliu: `${citire.randuri.length} rânduri (plafon ${MAX_RANDURI})` })
  for (const s of citire.sarite || []) avertismente.push(cuPoz({ cod: 'rand_sarit', rand: s.rand, detaliu: s.motiv + (s.serie ? ` (seria ${s.serie})` : '') }, s))
  for (const n of citire.note || []) avertismente.push({ cod: 'tronson_din_nume_fisier', detaliu: n })
  const numar = { total: randuri.filter(x => x.stare === 'ok').length, refaceri: randuri.filter(x => x.refacuta && x.stare === 'ok').length, racorduri,
    remedieri_numerotate: randuri.filter(x => x.stare === 'remediere').length,
    fara_serie: randuri.filter(x => x.stare === 'ok' && !x.serie).length, sarite: (citire.sarite || []).length, blocante: blocante.length }
  // la compunere: numărătorile PE FIȘIER (suduri, racorduri spre alt tronson, rânduri sărite), în ordinea aleasă — afișate lângă fiecare fișier
  if (compus) numar.pe_fisier = compus.fisiere.map(f => ({ k: f.k, nume: f.nume,
    suduri: randuri.filter(x => x.fisier_k === f.k && x.stare === 'ok').length, racorduri: randuri.filter(x => x.fisier_k === f.k && x.stare === 'racord').length,
    // remedierile numerotate (R2…) intră în payload: se numără separat, ca fiecare fișier să-și arate contribuția (Jakarinos r1)
    remedieri: randuri.filter(x => x.fisier_k === f.k && x.stare === 'remediere').length,
    sarite: (citire.sarite || []).filter(s => s.fisier_k === f.k).length,
    blocante: blocante.filter(b => (b.poz && b.poz.startsWith(`F${f.k}:`)) || (b.cod === 'fisier' && typeof b.detaliu === 'string' && b.detaliu.startsWith(`F${f.k} „`))).length }))
  return { aplicabil: blocante.length === 0, tronson_nr: tnr, blocante, avertismente, numar, randuri }
}

/** Payload-ul pentru fn_izo_dosar_plan / fn_izo_dosar_aplica — doar când previzualizarea locală nu are blocante (valorile necitite nu intră). */
export function construiestePayload(citire, { fisierSha256 }) {
  if (citire.necunoscuta) throw new Error('payload: foaia nu e recunoscută')
  if (!/^[0-9a-f]{64}$/.test(fisierSha256 || '')) throw new Error('payload: amprenta SHA-256 a fișierului lipsește')
  // citirea compusă cu probleme (format / tronson / dublură de fișier / nume prea lungi) nu ajunge la server (plasă: previzualizarea locală o blochează deja)
  if (citire.compus && ((citire.probleme || []).length || !citire.format)) throw new Error('payload: compunerea fișierelor are probleme')
  const randuri = citire.randuri.map(r => {
    if ((r.km_m && typeof r.km_m === 'object') || (r.lungime_m && typeof r.lungime_m === 'object')) throw new Error(`payload: rândul ${r.rand} are valori necitite`)
    return { rand: r.rand, indicativ: r.indicativ, serie: r.serie ?? null, sarja: r.sarja ?? null, lungime_m: r.lungime_m ?? null, poanson: r.poanson ?? null, km_m: r.km_m ?? null, data_sudura: r.data_sudura ?? null }
  })
  if (!randuri.length || randuri.length > MAX_RANDURI) throw new Error(`payload: ${randuri.length} rânduri (cerut 1..${MAX_RANDURI})`)
  return { format: citire.format, fisier: citire.fisier, foaie: citire.foaie, fisier_sha256: fisierSha256, tronson_text: citire.tronson_text ?? null, randuri }
}

/**
 * Răspunsul lui fn_izo_dosar_plan are forma INTEGRALĂ folosită de ecran (contract §3): aplicabil boolean, amprenta stării previzualizate (hex 64),
 * listele blocante / avertismente / randuri / disparute și numărătorile numerice. Orice lipsă = răspuns refuzat (L18), nu afișare care pică.
 */
export const AMPRENTA_RE = /^[0-9a-f]{64}$/
const NUMAR_CHEI = ['total', 'adaugate', 'modificate', 'neschimbate', 'disparute', 'nerezolvate', 'racorduri', 'blocante']
export const OPERATII = ['adaugata', 'modificata', 'neschimbata']
export const LEGATURI = ['teava', 'bucata', 'nerezolvata', 'ambigua', 'fara_serie']
const obiect = x => !!x && typeof x === 'object' && !Array.isArray(x)
const numarValid = n => obiect(n) && NUMAR_CHEI.every(k => Number.isInteger(n[k]))
export function planAreForma(data) {
  if (!obiect(data) || typeof data.aplicabil !== 'boolean' || !AMPRENTA_RE.test(String(data.amprenta ?? ''))) return false
  if (!['blocante', 'avertismente', 'randuri', 'disparute'].every(k => Array.isArray(data[k]))) return false
  if (!numarValid(data.numar)) return false
  // și ELEMENTELE listelor au forma folosită de ecran (un `null` sau un `schimbari` care nu e listă ar pica afișarea)
  // fiecare câmp RANDAT are tipul lui (text sau null, număr sau null): un obiect într-un câmp text ar pica randarea React
  const textN = v => v == null || typeof v === 'string', numN = v => v == null || (typeof v === 'number' && Number.isFinite(v)), intN = v => v == null || Number.isInteger(v)
  const mesaj = x => obiect(x) && typeof x.cod === 'string' && textN(x.detaliu) && intN(x.rand)
  if (!data.blocante.every(mesaj) || !data.avertismente.every(mesaj)) return false
  if (!data.disparute.every(d => obiect(d) && typeof d.cheie === 'string' && intN(d.sudura_id))) return false
  // valorile ENUMERATE de contract (operatie, legatura) se verifică pe listă, nu doar ca text: ecranul le folosește drept chei în tabele de etichete
  // poz_km_m (contractul r4: km-ul țevii legate, întreg sau null) e un câmp OBLIGATORIU al rândului: proprietatea trebuie să existe — un server vechi, fără ea,
  // nu respectă contractul nou și nu trece ca „poziție necunoscută” (absent ≠ null; Jakarinos #1229 r16)
  // remediere (contractul r7, spec v1.3 D1: numărul remedierii 0..9) e la fel OBLIGATORIU și prezent: proprietatea absentă / null / text / zecimal = formă refuzată
  return data.randuri.every(r => obiect(r) && Number.isInteger(r.rand) && typeof r.indicativ === 'string' && OPERATII.includes(r.operatie) && (r.schimbari == null || (Array.isArray(r.schimbari) && r.schimbari.every(s => typeof s === 'string')))
    && textN(r.cheie) && textN(r.serie) && textN(r.sarja) && textN(r.poanson) && textN(r.cod_pachet) && (r.legatura == null || LEGATURI.includes(r.legatura)) && textN(r.sufix)
    && numN(r.lungime_m) && numN(r.km_m) && Object.hasOwn(r, 'poz_km_m') && (r.poz_km_m === null || Number.isInteger(r.poz_km_m)) && intN(r.nr) && intN(r.teava_id) && intN(r.bucata_id) && intN(r.sudura_id) && (r.refacuta == null || typeof r.refacuta === 'boolean')
    && Object.hasOwn(r, 'remediere') && Number.isInteger(r.remediere) && r.remediere >= 0 && r.remediere <= 9)
}
/** Răspunsul lui fn_izo_dosar_aplica (contract §3): import_id întreg (număr sau text de cifre, fără coerciție), duplicat boolean, numărători întregi. Altceva = rezultat NEDOVEDIT (se reîncearcă). */
export function aplicareAreForma(data) {
  const id = data?.import_id
  const idOk = (typeof id === 'number' && Number.isInteger(id) && id > 0) || (typeof id === 'string' && /^[1-9][0-9]{0,17}$/.test(id))
  return obiect(data) && idOk && typeof data.duplicat === 'boolean'
    && obiect(data.numar) && ['total', 'adaugate', 'modificate', 'neschimbate', 'disparute'].every(k => Number.isInteger(data.numar[k]))
}

/**
 * Mesajele erorilor RPC-urilor dosar, pe codul SQLSTATE (aceeași clasificare ca buletinele NDT). „necunoscut” = răspunsul NU a ajuns (fără HTTP /
 * rețea / 5xx): doar atunci se reîncearcă cu aceeași cerere. Orice 4xx (cu sau fără cod SQLSTATE) e un refuz CERT, chiar dacă mesajul conține
 * „timeout” (L05).
 */
export function mapeazaEroareDosar(error, status = null) {
  if (!error) return null
  const cod = error.code ?? '', msg = String(error.message ?? '')
  let m
  const st = Number(status ?? error.status ?? NaN)
  // TRANSPORTUL întâi: FĂRĂ status HTTP, status 0 sau 5xx = răspunsul nu e al funcției (rețea / gateway / timeout / cădere), oricare ar fi codul din corp →
  // necunoscut. Un refuz al funcției vine mereu cu un status 4xx de la PostgREST.
  if (!Number.isFinite(st) || st === 0 || st >= 500) {
    return { tip: 'necunoscut', mesaj: 'Răspunsul serverului nu a ajuns (rețea / timeout). Nu se știe dacă importul a trecut: se reîncearcă exact aceeași cerere (aceeași cheie).' }
  }
  if (cod === '23505' && (m = msg.match(/sursa_deja_importata:(\d+)/))) return { tip: 'sursa_dublura', id: Number(m[1]), mesaj: `Această foaie a acestui fișier a fost deja importată pe proiect (importul #${m[1]}). O schemă revizuită e alt fișier (alt conținut).` }
  if (cod === '23505' && /alt continut/.test(msg)) return { tip: 'cheie_dublura', mesaj: 'Aceeași cheie de import cu alte argumente (tronson, fișier, motiv sau previzualizare). Repetă previzualizarea pe server.' }
  if (cod === '23505') return { tip: 'dublura', mesaj: msg || 'Înregistrarea există deja.' }
  // 40001 = confirmarea veche (L03): între previzualizare și aplicare s-a scris pe tronson (alt import / teren); planul afișat nu mai e valabil
  if (cod === '40001') return { tip: 'concurenta', mesaj: 'Starea tronsonului s-a schimbat de la previzualizare (alt import sau o scriere de teren). Nimic nu s-a scris: apasă din nou „Previzualizează pe server” și confirmă planul nou.' }
  if (cod === '42501') return { tip: 'drept', mesaj: 'Nu ai drept pentru import (doar managerul de proiect sau owner-ul).' }
  if (cod === '22023') return { tip: 'validare', mesaj: msg.replace(/^izo_dosar:\s*/, '') || 'Date invalide.' }
  if (cod === '25001') return { tip: 'tranzactie', mesaj: msg }
  if (cod === 'PGRST202' || cod === '42883') return { tip: 'lipsa_rpc', mesaj: 'Funcțiile importului din dosar nu există încă pe server (migrarea 20270117a nu e aplicată).' }
  // orice alt răspuns CU status HTTP (4xx, sau 2xx cu eroare în corp) e un refuz cert
  return { tip: 'alta', mesaj: msg || `Serverul a refuzat cererea (HTTP ${st}).` }
}
