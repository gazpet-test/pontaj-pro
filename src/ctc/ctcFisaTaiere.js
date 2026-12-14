// ════════════════════════════════════════════════════════════════
// ctcFisaTaiere.js — logica PURĂ a generatorului „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ” (specificația docs/ctc/FISA_TAIERE_TEAVA.md, decizii 14.12.2026).
// O fișă = o țeavă (o serie normalizată cu serieCanon, aceeași regulă ca serie_canon din registrul magaziei, L19): bucățile ei montate din izometrie
// (executie_tevi, toate pachetele proiectului), lungimea inițială L (registrul magaziei: o singură rădăcină „teava” vizibilă; altfel scrisă de om),
// restul DEPOZIT, TOTAL, sudurile „rândul anterior – rândul bucății”. Doar citire + descărcare: nimic nu se scrie (decizia 2).
// Calculele în mm întregi; tipărirea în metri cu două zecimale. Nimic inventat: lipsa = celulă goală + listă de lipsuri (L18).
// ════════════════════════════════════════════════════════════════
import { serieCanon, parseNumar } from '../izoDocumenteLogica.js'
import { tronsonDinCod } from './ctcGenerareIzolatie.js'

export const TOLERANTA_MM = 10
export const PRAG_SEMNAL_MM = 12600
export const REST_MIC_MM = 5

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const nr = (v) => (v === null || v === undefined || v === '' ? null : Number(v))
const esteNrFinit = (x) => typeof x === 'number' && Number.isFinite(x)

// metri (număr sau text, virgulă / punct) → mm întregi > 0; altfel null (lipsă / invalid / 0 mm după rotunjire)
export function mmPozitiv(v) {
  const x = typeof v === 'number' ? v : parseNumar(v)
  if (!esteNrFinit(x)) return null
  const mm = Math.round(x * 1000)
  return mm > 0 ? mm : null
}
// mm → „12,40” (două zecimale, virgulă)
export const metriText = (mm) => (esteNrFinit(mm) ? (mm / 1000).toFixed(2).replace('.', ',') : '')

// ── comparatorii: gol la urmă; textele cu localeCompare('ro', numeric) după trim (ordinea totală, specificația) ──
const cmpNum = (a, b) => { const x = nr(a), y = nr(b); const gx = !esteNrFinit(x), gy = !esteNrFinit(y); return gx || gy ? (gx === gy ? 0 : gx ? 1 : -1) : x - y }
const cmpTxt = (a, b) => { const x = txt(a), y = txt(b); return !x || !y ? (!x === !y ? 0 : !x ? 1 : -1) : x.localeCompare(y, 'ro', { numeric: true }) }

// ── 1. sudurile unei bucăți: „A – B”, A = sudura rândului ANTERIOR din același pachet, B = sudura rândului bucății ──
// randuriPachet = TOATE rândurile pachetului (orice tip). A gol: poziția bucății goală / dublă, niciun rând anterior, anteriorul fără cod, poziția anterioară dublă.
export function suduriBucata(rand, randuriPachet) {
  const b = txt(rand?.sudura_cod)
  const poz = nr(rand?.poz_in_pachet)
  let a = ''
  if (esteNrFinit(poz) && (randuriPachet || []).filter(r => nr(r.poz_in_pachet) === poz).length === 1) {
    const ant = (randuriPachet || []).filter(r => esteNrFinit(nr(r.poz_in_pachet)) && nr(r.poz_in_pachet) < poz)
    if (ant.length) {
      const pAnt = Math.max(...ant.map(r => nr(r.poz_in_pachet)))
      const cu = ant.filter(r => nr(r.poz_in_pachet) === pAnt)
      if (cu.length === 1) a = txt(cu[0].sudura_cod)
    }
  }
  return { a, b, text: a && b ? `${a}-${b}` : a || b }
}

// ── 2. lungimea inițială din registrul magaziei (rădăcini deja filtrate pe server: proiect, tip „teava”, neanulate) ──
// → { mm, sursa: 'magazie' | 'ambigua' | 'necunoscuta' | 'invalida', semnal? }
export function lungimeDinMagazie(radacini) {
  const l = radacini || []
  if (!l.length) return { mm: null, sursa: 'necunoscuta' }
  if (l.length > 1) return { mm: null, sursa: 'ambigua' }
  const r = l[0]
  const dinMm = Number.isInteger(nr(r.lungime_mm)) && nr(r.lungime_mm) > 0 ? nr(r.lungime_mm) : null
  const dinM = mmPozitiv(r.lungime_m)
  if (dinMm == null && dinM == null) return { mm: null, sursa: 'invalida', id: r.id }
  const semnal = dinMm != null && dinM != null && Math.abs(dinMm - dinM) > 1 ? `discrepanță în magazie: ${metriText(dinMm)} m (mm) vs ${metriText(dinM)} m` : null
  return { mm: dinMm ?? dinM, sursa: 'magazie', id: r.id, ...(semnal ? { semnal } : {}) }
}

// ── 3. lipirea lungimilor: „serie TAB lungime” (sau „;”), atomică ──
// → { valori: Map(serieCanon → mm), erori:[{ linie, mesaj }] }
export function parseazaLungimi(text) {
  const valori = new Map(), erori = []
  String(text ?? '').split(/\r?\n/).forEach((brut, i) => {
    if (!txt(brut)) return
    const c = (brut.includes('\t') ? brut.split('\t') : brut.split(';')).map(txt).filter((x, j, a) => j < 2 || x)
    if (c.length !== 2) return erori.push({ linie: i + 1, mesaj: 'cer exact două câmpuri: serie și lungime (m)' })
    const s = serieCanon(c[0]), mm = mmPozitiv(c[1])
    if (!s) return erori.push({ linie: i + 1, mesaj: 'serie goală' })
    if (mm == null) return erori.push({ linie: i + 1, mesaj: `lungime invalidă „${c[1]}” (metri > 0)` })
    if (valori.has(s)) return erori.push({ linie: i + 1, mesaj: `seria ${c[0]} apare de două ori` })
    valori.set(s, mm)
  })
  return { valori, erori }
}

// ── 4. fișele ──
// pachete: [{ id, cod_document_full, status, tronson_id }]; tronsoane: [{ id, cod, ordine }]; randuri: toate rândurile pachetelor
// magazie: Map(serieCanon → [rădăcini]); lScrise: Map(serieCanon → mm); serii (opțional): Set(serieCanon) de inclus (tronsonul / seria aleasă)
export function construiesteFise({ pachete, tronsoane, randuri, magazie, lScrise, serii }) {
  const pachetDupaId = new Map((pachete || []).map(p => [p.id, p]))
  const tronsonDupaId = new Map((tronsoane || []).map(t => [t.id, t]))
  const peP = new Map()
  for (const r of randuri || []) { if (!peP.has(r.pachet_id)) peP.set(r.pachet_id, []); peP.get(r.pachet_id).push(r) }
  const faraSerie = (randuri || []).filter(r => r.tip_rand === 'teava' && !serieCanon(r.serie_unica)).length
  const peSerie = new Map()
  for (const r of randuri || []) {
    if (r.tip_rand !== 'teava') continue
    const s = serieCanon(r.serie_unica)
    if (!s || (serii && !serii.has(s))) continue
    if (!peSerie.has(s)) peSerie.set(s, [])
    peSerie.get(s).push(r)
  }
  const cheieOrd = (r) => { const p = pachetDupaId.get(r.pachet_id) || {}; const t = tronsonDupaId.get(p.tronson_id) || {}; return { t, p, r } }
  const cmpBucati = (x, y) => {
    const a = cheieOrd(x), b = cheieOrd(y)
    return cmpNum(a.t.ordine, b.t.ordine) || cmpTxt(a.t.cod, b.t.cod) || cmpTxt(a.p.cod_document_full, b.p.cod_document_full)
      || cmpNum(a.r.poz_in_pachet, b.r.poz_in_pachet) || cmpNum(a.r.id, b.r.id)
  }
  const fise = []
  for (const [serie, rs] of peSerie) {
    const ordonate = [...rs].sort(cmpBucati)
    const bucati = ordonate.map(r => {
      const p = pachetDupaId.get(r.pachet_id) || {}, t = tronsonDupaId.get(p.tronson_id) || {}
      return { id: r.id, serie: txt(r.serie_unica), mm: mmPozitiv(r.lungime_m), tronson: txt(t.cod), pachet: txt(p.cod_document_full), stare_pachet: txt(p.status),
        suduri: suduriBucata(r, peP.get(r.pachet_id)) }
    })
    const dinMag = lungimeDinMagazie(magazie?.get(serie))
    const scrisa = lScrise?.get(serie)
    const L = scrisa != null ? { mm: scrisa, sursa: 'scrisa' } : dinMag
    const lipsuri = [], semnale = []
    if (dinMag.semnal) semnale.push(dinMag.semnal)
    const necunoscute = bucati.filter(b => b.mm == null).length
    if (necunoscute) lipsuri.push(`${necunoscute} bucăți fără lungime`)
    if (L.mm == null) lipsuri.push('L inițial')
    const faraSuduri = bucati.filter(b => !b.suduri.a || !b.suduri.b).length
    if (faraSuduri) lipsuri.push(`${faraSuduri} bucăți fără una dintre suduri`)
    const sumaCunoscuta = bucati.reduce((s, b) => s + (b.mm ?? 0), 0)
    let depozitMm = null, totalMm = null, blocata = false, diferentaToleranta = null
    if (L.mm != null && !necunoscute) {
      const rest = L.mm - sumaCunoscuta
      if (rest >= 1) { depozitMm = rest; totalMm = sumaCunoscuta + rest }
      else if (rest >= -TOLERANTA_MM) { totalMm = sumaCunoscuta; if (rest < 0) diferentaToleranta = -rest }
      else blocata = true
    }
    if (L.mm == null && sumaCunoscuta > PRAG_SEMNAL_MM) semnale.push('posibilă serie dublă / scrisă greșit (suma bucăților peste 12,60 m)')
    const tronsoaneSerie = [...new Set(bucati.map(b => b.tronson).filter(Boolean))]
    fise.push({ serie, serieAfisata: bucati[0]?.serie || serie, bucati, L, depozitMm, totalMm, blocata, diferentaToleranta,
      restMic: depozitMm != null && depozitMm < REST_MIC_MM, lipsuri, semnale, tronsoane: tronsoaneSerie,
      stare: blocata ? 'blocata' : lipsuri.length ? 'cu_lipsuri' : 'completa' })
  }
  fise.sort((a, b) => a.serieAfisata.localeCompare(b.serieAfisata, 'ro', { numeric: true }) || (a.serie < b.serie ? -1 : 1))
  return { fise, faraSerie }
}

export function rezumatFise({ fise, faraSerie }) {
  const tipuri = {}
  for (const f of fise) for (const l of f.lipsuri) { const k = l.replace(/^\d+ /, ''); tipuri[k] = (tipuri[k] || 0) + 1 }
  return {
    total: fise.length,
    complete: fise.filter(f => f.stare === 'completa').length,
    cuLipsuri: fise.filter(f => f.stare === 'cu_lipsuri').length,
    blocate: fise.filter(f => f.stare === 'blocata').length,
    lipsuriPeTip: tipuri,
    faraSerie,
    semnale: fise.filter(f => f.semnale.length).map(f => `${f.serieAfisata}: ${f.semnale.join('; ')}`),
  }
}

// rândurile din II) TĂIETURI ale unei fișe (bucățile + DEPOZIT), gata de tipărit
export function randuriTaieturi(f) {
  const r = f.bucati.map(b => ({ serie: b.serie, capat: '', l: metriText(b.mm), destinatie: b.tronson ? `TRONSON ${tronsonDinCod(b.tronson)}` : '', suduri: b.suduri.text }))
  if (f.depozitMm != null) r.push({ serie: f.serieAfisata, capat: '', l: metriText(f.depozitMm), destinatie: 'DEPOZIT', suduri: '' })
  return r
}
