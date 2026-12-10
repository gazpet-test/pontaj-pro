// Validarea câmpurilor (spec §4-F3 și §9.3). Ieșirea modelului e doar o PROPUNERE: termenul și suma se extrag aici,
// din document, ca tokeni întregi; valoarea modelului e acceptată doar dacă e egală cu un candidat unic.
import { normalizeaza, areInvizibile, esteDataIso, dataValida, iso, adunaZile } from './normalizare.js'
import { TIPURI, TIPURI_CU_SUMA, EXPR_TERMEN } from './reguli.js'

export const EMITENTI = ['beneficiar', 'diriginte', 'proiectant', 'autoritate', 'subcontractor', 'alt_emitent']
export const CERERI = ['transmitere_documente', 'prezenta', 'plata', 'remediere', 'raspuns', 'luare_la_cunostinta']

const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
// Margini: nu lipit de literă sau cifră (abc15.12.2026xyz) și nu continuarea unui alt șir cu separatori
// (111.12.2026, 11.12.20265, 1.11.12.2026).
const DATA_NUM = /(?<![\p{L}\p{N}./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?![\p{L}\p{N}])(?![./-][\p{L}\p{N}])/gu
const DATA_LIT = new RegExp(`(?<![\\p{L}\\p{N}./-])(\\d{1,2}) (${LUNI.join('|')}) (\\d{4})(?![\\p{L}\\p{N}])(?![./-][\\p{L}\\p{N}])`, 'gu')

// Rândurile textului brut, fiecare cu forma normalizată și cu semnalul „are caractere invizibile”.
function randuri(text) {
  return String(text ?? '').split(/\r\n?|\n/).map(brut => ({ rand: normalizeaza(brut).replace(/\n/g, ' '), suspect: areInvizibile(brut) }))
}

/** Candidații de termen: date reale, în interval, de pe rândurile cu expresie de termen. Întoarce ISO-uri distincte. */
export function candidatiTermen(text, azi) {
  const min = adunaZile(azi, -7), max = adunaZile(azi, 365)
  const gasite = new Set()
  for (const { rand, suspect } of randuri(text)) {
    if (suspect || !EXPR_TERMEN.test(rand)) continue // rând cu caractere invizibile: marginile nu se pot judeca sigur
    const adauga = (z, l, a) => { if (dataValida(a, l, z)) { const d = iso(a, l, z); if (d >= min && d <= max) gasite.add(d) } }
    for (const m of rand.matchAll(DATA_NUM)) adauga(+m[1], +m[3], +m[4])
    for (const m of rand.matchAll(DATA_LIT)) adauga(+m[1], LUNI.indexOf(m[2]) + 1, +m[3])
  }
  return [...gasite].sort()
}

function termenDinModel(v) {
  if (typeof v !== 'string') return null
  const s = normalizeaza(v).trim()
  if (esteDataIso(s)) return s
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s)
  if (m && dataValida(+m[3], +m[2], +m[1])) return iso(+m[3], +m[2], +m[1])
  m = new RegExp(`^(\\d{1,2}) (${LUNI.join('|')}) (\\d{4})$`).exec(s)
  if (m && dataValida(+m[3], LUNI.indexOf(m[2]) + 1, +m[1])) return iso(+m[3], LUNI.indexOf(m[2]) + 1, +m[1])
  return null
}

const MONEDE = { lei: 'lei', ron: 'lei', eur: 'EUR', euro: 'EUR' }
const MAX_BANI = 1_000_000_000 * 100
// Număr urmat (eventual după „)”) de monedă pe același rând. Curățenia tokenului se judecă în cod, nu în expresie.
const SUMA = /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d+)(,\d+)?( ?\))? (lei|ron|eur|euro)(?![a-z0-9])( ?\))?/g

/**
 * Candidații de sumă din tot textul.
 * @returns {{candidati:{bani:number, moneda:string}[], ambigua:boolean}} `ambigua` = există o sumă cu semn / în paranteze /
 *   cu formă necurată; atunci nicio sumă nu se acceptă, chiar dacă există și una pozitivă validă.
 */
export function candidatiSuma(text) {
  const candidati = new Map()
  let ambigua = false
  for (const { rand, suspect } of randuri(text)) {
    for (const m of rand.matchAll(SUMA)) {
      if (suspect) { ambigua = true; continue }       // caractere invizibile pe rând: semnul / marginea nu se pot judeca sigur
      const inainte = rand.slice(0, m.index)
      const lipit = inainte.slice(-1)                 // caracterul imediat dinainte
      const anterior = inainte.trimEnd().slice(-1)    // primul caracter ne-spațiu dinainte
      const inchisaDupaNumar = !!m[3], inchisaDupaMoneda = !!m[5]
      const deschisa = lipit === '(' || (lipit === ' ' && anterior === '(')
      if (deschisa || inchisaDupaNumar || inchisaDupaMoneda) { ambigua = true; continue } // paranteze = „cu semn” (sau necurat)
      if (!(lipit === '' || lipit === ' ' || lipit === ':')) { ambigua = true; continue }   // margine stângă necurată
      // Listă albă pentru ce poate sta înaintea sumei, peste spații: început de rând, literă, cifră sau „: . , ;”.
      // Orice altceva (minus, plus, ±, tilde, variante Unicode de semn, simboluri) = semn posibil → ambiguu.
      if (anterior !== '' && !/[\p{L}\p{N}:.,;]/u.test(anterior)) { ambigua = true; continue }
      if (m[2] && m[2].length !== 3) { ambigua = true; continue }                           // zecimale: exact două
      const intreg = m[1].replace(/[. ]/g, '')
      if (intreg.length > 12) { ambigua = true; continue }
      const bani = Number(intreg) * 100 + (m[2] ? Number(m[2].slice(1)) : 0)
      if (!(bani > 0 && bani < MAX_BANI)) { ambigua = true; continue }
      const moneda = MONEDE[m[4]]
      candidati.set(bani + '|' + moneda, { bani, moneda })
    }
  }
  return { candidati: [...candidati.values()], ambigua }
}

// Valoarea propusă de model, în bani; acceptă număr sau text (formă românească sau cu punct zecimal). Mai multe citiri posibile.
function baniDinModel(v) {
  const out = new Set()
  if (typeof v === 'number' && Number.isFinite(v)) out.add(Math.round(v * 100))
  if (typeof v === 'string') {
    const s = v.trim().replace(/ /g, ' ')
    if (/^\d{1,3}(?:[. ]\d{3})*(?:,\d{2})?$|^\d+(?:,\d{2})?$/.test(s)) out.add(Math.round(Number(s.replace(/[. ]/g, '').replace(',', '.')) * 100))
    if (/^\d+(?:\.\d{1,2})?$/.test(s)) out.add(Math.round(Number(s) * 100))
  }
  return out
}

/** Bani (întreg) → '1.234.567,89' sau '1.234' (fără zecimale când sunt zero). */
export function sumaRo(bani) {
  const intreg = Math.floor(bani / 100), rest = bani % 100
  const cuPuncte = String(intreg).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return rest ? `${cuPuncte},${String(rest).padStart(2, '0')}` : cuPuncte
}

export const NUME_PROIECT = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,39}$/u
export const NR_CONTRACT = /^[\p{L}\p{N}/.-]{1,20}$/u

/**
 * @param {unknown} brut ieșirea modelului (obiect oarecare)
 * @param {string} text textul extras din document
 * @param {{nume:string, nrContract?:string|null, dataPrimirii:string}} proiect date din ERP (nu din document)
 * @param {string} azi 'AAAA-LL-ZZ'
 * @returns {{campuri: object|null, scoase: string[]}} `campuri: null` → apelantul dă `neclar`
 */
export function valideazaCampuri(brut, text, proiect, azi) {
  const scoase = []
  const refuz = motiv => ({ campuri: null, scoase: [...scoase, motiv] })
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return refuz('iesire_invalida')
  if (!esteDataIso(azi)) return refuz('azi_invalid')
  if (typeof brut.tip !== 'string' || !TIPURI.includes(brut.tip)) return refuz('tip_in_afara_listei')

  const nume = String(proiect?.nume ?? '').replace(/-/g, ' ').replace(/ +/g, ' ').trim()
  if (!NUME_PROIECT.test(nume)) return refuz('proiect_invalid')
  if (!esteDataIso(proiect?.dataPrimirii)) return refuz('data_primirii_invalida')
  let contract = null
  if (proiect.nrContract != null && String(proiect.nrContract).trim() !== '') {
    const c = String(proiect.nrContract).trim()
    if (NR_CONTRACT.test(c)) contract = c; else scoase.push('contract_invalid')
  }

  const campuri = { tip: brut.tip, proiect: nume, contract, dataPrimirii: proiect.dataPrimirii, emitent: null, ceCere: null, termen: null, suma: null, moneda: null }

  if (typeof brut.emitent === 'string' && EMITENTI.includes(brut.emitent)) campuri.emitent = brut.emitent
  else { campuri.emitent = 'alt_emitent'; if (brut.emitent != null) scoase.push('emitent_in_afara_listei') }

  if (typeof brut.ce_cere === 'string' && CERERI.includes(brut.ce_cere)) campuri.ceCere = brut.ce_cere
  else if (brut.ce_cere != null) scoase.push('ce_cere_in_afara_listei')

  // Termen: exact un candidat distinct în document ȘI egal cu al modelului.
  if (brut.termen != null) {
    const cand = candidatiTermen(text, azi)
    const model = termenDinModel(brut.termen)
    if (cand.length === 0) scoase.push('termen_negasit')
    else if (cand.length > 1) scoase.push('termen_ambiguu')
    else if (model !== cand[0]) scoase.push('termen_nepotrivit')
    else campuri.termen = cand[0]
  }

  // Sumă: doar la tipurile cu bani; un singur candidat în tot textul, fără nicio sumă cu semn, egal cu al modelului.
  if (brut.suma != null) {
    if (!TIPURI_CU_SUMA.includes(brut.tip)) scoase.push('suma_neadmisa_la_tip')
    else {
      const { candidati, ambigua } = candidatiSuma(text)
      const monedaModel = MONEDE[normalizeaza(brut.moneda ?? '').trim()] || null
      if (ambigua || candidati.length > 1) scoase.push('suma_ambigua')
      else if (candidati.length === 0) scoase.push('suma_negasita')
      else if (!baniDinModel(brut.suma).has(candidati[0].bani) || monedaModel !== candidati[0].moneda) scoase.push('suma_nepotrivita')
      else { campuri.suma = sumaRo(candidati[0].bani); campuri.moneda = candidati[0].moneda }
    }
  }

  // Câmpuri pe care modelul nu are voie să le adauge: se ignoră, dar se notează.
  const admise = ['tip', 'emitent', 'ce_cere', 'termen', 'suma', 'moneda']
  if (Object.keys(brut).some(k => !admise.includes(k))) scoase.push('campuri_in_plus')
  return { campuri, scoase }
}
