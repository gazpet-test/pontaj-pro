// Validarea câmpurilor (spec §4-F3 și §9.3). Ieșirea modelului e doar o PROPUNERE: termenul și suma se extrag aici,
// din document, ca tokeni întregi; valoarea modelului e acceptată doar dacă e egală cu un candidat unic.
import { normalizeaza, areInvizibile, esteDataIso, dataValida, iso, adunaZile } from './normalizare.js'
import { TIPURI, TIPURI_CU_SUMA, EXPR_TERMEN } from './reguli.js'

export const EMITENTI = ['beneficiar', 'diriginte', 'proiectant', 'autoritate', 'subcontractor', 'alt_emitent']
export const CERERI = ['transmitere_documente', 'prezenta', 'plata', 'remediere', 'raspuns', 'luare_la_cunostinta']

const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
// Expresiile găsesc forma; MARGINILE se judecă în cod, pe listă albă (margineData): la stânga început de rând, spațiu
// sau „( : , ;”, la dreapta sfârșit de rând, spațiu sau „. , ; : ) ! ?” neurmat de literă / cifră. Orice altceva
// (literă, cifră, €, /, -, simbol) = tokenul nu e o dată de sine stătătoare (abc15.12.2026xyz, 111.12.2026, 15.12.2026€).
const DATA_NUM = /(\d{1,2})([./-])(\d{1,2})\2(\d{4})/g
const DATA_LIT = new RegExp(`(\\d{1,2}) (${LUNI.join('|')}) (\\d{4})`, 'g')
// Până la primul spațiu, în ambele părți, pot sta DOAR semne din lista albă (15.12.2026./2 și #(15.12.2026 cad).
function margineData(rand, m) {
  const st = /[^ ]*$/.exec(rand.slice(0, m.index))[0]
  const dr = /^[^ ]*/.exec(rand.slice(m.index + m[0].length))[0]
  return /^[(:,;]*$/.test(st) && /^[.,;:)!?]*$/.test(dr)
}
// Legătura cu expresia de termen: data vine IMEDIAT după expresie (cel mult „:”, spațiu, paranteză). O dată aflată
// altundeva pe același rând (data documentului: „din 15.12.2026, răspuns în termen de 5 zile”) nu e termen.
const EXPR_TERMEN_G = new RegExp(EXPR_TERMEN.source, 'g')
function legataDeExpresie(rand, m) {
  for (const e of rand.matchAll(EXPR_TERMEN_G)) {
    const sf = e.index + e[0].length
    if (sf <= m.index && /^:? ?\(?$/.test(rand.slice(sf, m.index))) return true
  }
  return false
}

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
    const bun = m => margineData(rand, m) && legataDeExpresie(rand, m)
    for (const m of rand.matchAll(DATA_NUM)) if (bun(m)) adauga(+m[1], +m[3], +m[4])
    for (const m of rand.matchAll(DATA_LIT)) if (bun(m)) adauga(+m[1], LUNI.indexOf(m[2]) + 1, +m[3])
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
// Extragerea pornește de la MONEDĂ, nu de la număr: fiecare apariție a unei monede cu cifre înaintea ei este un
// „token monetar”. Ori are forma strictă, întreagă (și devine candidat), ori face TOT documentul ambiguu — nu există
// token monetar ignorat. Așa, o sumă scrisă altfel (-100.00 lei, 100,5 lei, (100) lei, 100 lei/zi) nu poate fi sărită.
const MONEDA = /(?<![\p{L}])(lei|ron|eur|euro)(?![\p{L}])/gu // urmată de cifră (lei2) = găsită și respinsă la marginea dreaptă
// Alte semne de bani, pe care nu le citim: un rând care are și un astfel de semn, și o cifră (în orice ordine) = ambiguu.
const ALTA_MONEDA = /[€$£¥]|(?<![\p{L}])(?:usd|gbp|chf)(?![\p{L}])/u
// Tot ce stă între ultima literă și monedă trebuie să fie exact: [un singur „: . , ;”] spațiu NUMĂR spațiu.
const PREFIX_STRICT = /^[:.,;]? (\d{1,3}(?:[. ]\d{3})+|\d+)(,\d{2})? $/ // spațiul dinaintea numărului e obligatoriu (abc100 lei cade)
const PREFIX_INCEPUT_RAND = /^(\d{1,3}(?:[. ]\d{3})+|\d+)(,\d{2})? $/

/**
 * Candidații de sumă din tot textul.
 * @returns {{candidati:{bani:number, moneda:string}[], ambigua:boolean}} `ambigua` = există un token monetar cu semn, în
 *   paranteze, cu formă necurată sau cu continuare de unitate; atunci nicio sumă nu se acceptă, chiar dacă există și
 *   una pozitivă validă.
 */
export function candidatiSuma(text) {
  const candidati = new Map()
  let ambigua = false
  for (const { rand, suspect } of randuri(text)) {
    if (ALTA_MONEDA.test(rand) && /\p{N}/u.test(rand)) ambigua = true
    for (const m of rand.matchAll(MONEDA)) {
      const inainte = rand.slice(0, m.index)
      const prefix = /[^\p{L}]*$/u.exec(inainte)[0]   // tot ce nu e literă, până la monedă
      // Cifră imediat DUPĂ monedă (lei2, „lei 100”, „EUR 100”): moneda înaintea numărului sau token lipit → ambiguu.
      if (/^[^\p{L}]*\p{N}/u.test(rand.slice(m.index + m[0].length))) { ambigua = true; continue }
      if (!/\p{N}/u.test(prefix)) continue            // moneda fără nicio cifră în jur: nu e token monetar („plata în lei”)
      if (suspect) { ambigua = true; continue }       // caractere invizibile pe rând: semnul / marginea nu se pot judeca sigur
      const laInceput = prefix.length === inainte.length
      const p = (laInceput ? PREFIX_INCEPUT_RAND.exec(prefix) : null) || PREFIX_STRICT.exec(prefix)
      if (!p) { ambigua = true; continue }            // semn, paranteză, alt separator, zecimale ≠ 2, lipit de literă etc.
      // Dreapta monedei: sfârșit de rând, spațiu sau „. , ; : ! ?”. Altceva (/zi, %, paranteză) schimbă înțelesul.
      const dr = /^[^ ]*/.exec(rand.slice(m.index + m[0].length))[0] // până la primul spațiu: doar punctuație din lista albă
      if (!/^[.,;:!?]*$/.test(dr)) { ambigua = true; continue }
      const intreg = p[1].replace(/[. ]/g, '')
      if (intreg.length > 12) { ambigua = true; continue }
      const bani = Number(intreg) * 100 + (p[2] ? Number(p[2].slice(1)) : 0)
      if (!(bani > 0 && bani < MAX_BANI)) { ambigua = true; continue }
      const moneda = MONEDE[m[1]]
      candidati.set(bani + '|' + moneda, { bani, moneda })
    }
  }
  return { candidati: [...candidati.values()], ambigua }
}

// Valoarea propusă de model, în bani; acceptă număr sau text (formă românească sau cu punct zecimal). Mai multe citiri
// posibile. Fără rotunjire care schimbă valoarea: un număr cu fracțiuni de ban (100.004) nu dă nicio citire.
function baniDinModel(v) {
  const out = new Set()
  if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9) {
    const b = Math.round(v * 100)
    if (Math.abs(v * 100 - b) < 1e-6) out.add(b)
  }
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
