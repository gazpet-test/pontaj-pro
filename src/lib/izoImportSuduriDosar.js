// ════════════════════════════════════════════════════════════════════════
// CTC S1 — cititorul sudurilor „din dosar” (schema izometrică la zi): foaia „Centralizator” a schemei de montaj interne și
// centralizatorul beneficiarului „înainte de lansare” (format DWG). Contractul: docs/ctc/S1_IMPORT_SUDURI_DOSAR.md.
// ════════════════════════════════════════════════════════════════════════
// Funcții PURE pe rânduri (array-uri de celule, ca XLSX.utils.sheet_to_json(ws, {header:1, raw:true})): merg în ecran și în
// scriptul de citire reală (Node). Excelurile sunt conținut extern = DATE: nimic de aici nu decide singur; serverul
// (fn_izo_dosar_plan) rămâne autoritatea pentru validări și reconciliere, aici doar se citește și se previzualizează local.
// Regula L12: niciun rând nu dispare tăcut — rândurile sărite sunt numărate și listate cu motivul lor.
import { normalizeazaSudura, tronsonNr } from './izoSudura.js'
import { num } from './izoImportStoc.js'

export const FORMATE = ['centralizator_intern', 'centralizator_dwg']
export const MAX_RANDURI = 5000

const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
// eticheta de antet, comparabilă: fără diacritice, fără spații / puncte, litere mici („SERIE\r\nUNICĂ DE\r\nIDENTIFICARE” → „serieunicadeidentificare”)
export const eticheta = v => txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
// celula goală a formularului: null, '' sau 0 (centralizatorul DWG are 0 în rândurile necompletate)
const gol = v => v === null || v === undefined || v === '' || v === 0 || txt(v) === '0'
const text = v => (gol(v) ? null : txt(v))

/** Tronsonul scris într-un text („… - Tronson 1 Lot 1 …”, „TRONSON 11”, „T1”, „TR2”): numărul sau null. */
export function tronsonDinText(v) {
  if (gol(v)) return null                        // 0 = celulă necompletată a formularului, nu tronsonul 0
  const s = txt(v)
  const direct = tronsonNr(s)
  if (direct !== null) return direct > 0 ? direct : null
  const m = s.match(/tronson(?:ul)?\s*(?:nr\.?\s*)?(\d{1,3})(?!\d)/i)
  return m && Number(m[1]) > 0 ? Number(m[1]) : null
}

/**
 * Km-ul din POZ. KM: „0+048.97” / „0+048,97” → 48.97 m; „45+012” → 45012; „2Km+00M” → 2000; număr → metri; gol / 0 → null (necunoscut);
 * altă formă → { invalid } (nu se ghicește). Rezultatul are cel mult 2 zecimale (altfel { invalid }: serverul refuză nereprezentabilul).
 */
export function kmDinText(v) {
  if (gol(v)) return null
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? Math.round(v * 100) / 100 : { invalid: String(v) }
  const s = txt(v).toUpperCase().replace(/\s+/g, '')
  let m = s.match(/^(\d{1,4})(?:KM)?\+(\d{1,3}(?:[.,]\d{1,2})?)M?$/)
  if (m) return Math.round((Number(m[1]) * 1000 + Number(m[2].replace(',', '.'))) * 100) / 100
  m = s.match(/^(\d{1,7})(?:[.,](\d{1,2}))?$/)
  if (m) return Number(`${m[1]}.${m[2] || '0'}`)
  return { invalid: txt(v) }
}

// un număr cu cel mult 2 zecimale (lungimea cuponului); textele RO / EN trec prin helperul existent `num`
const numar2 = v => {
  if (gol(v)) return null
  const n = num(v)
  if (n === null || n < 0) return { invalid: txt(v) }
  return Math.round(n * 100) / 100
}

/** Găsește rândul de antet (prima linie în care fiecare etichetă cerută apare într-o celulă) și întoarce indexul + coloanele. */
function antet(rows, cerute, maxRanduri = 30) {
  for (let i = 0; i < Math.min(rows.length, maxRanduri); i++) {
    const r = rows[i] || []
    const et = r.map(eticheta)
    const col = {}
    for (const [cheie, potriveste] of Object.entries(cerute)) {
      const j = et.findIndex(e => e && potriveste(e))
      if (j >= 0) col[cheie] = j
    }
    if (Object.keys(cerute).every(k => col[k] !== undefined)) return { rand: i, col }
  }
  return null
}

/** Recunoaște foaia după antet: 'centralizator_intern' („Indicativ sudura” + „Serie unica…”), 'centralizator_dwg' („POZ.” + „SUDURĂ” + „POZ. KM”) sau null. */
export function recunoasteFoaie(rows) {
  if (antet(rows, ANTET_INTERN)) return 'centralizator_intern'
  if (antet(rows, ANTET_DWG)) return 'centralizator_dwg'
  return null
}
const ANTET_INTERN = { indicativ: e => e.startsWith('indicativsudur'), serie: e => e.startsWith('serieunic'), sarja: e => e === 'sarja' || e.startsWith('sarja'), lungime: e => e.startsWith('lungime'), poanson: e => e.startsWith('poanson') }
const ANTET_DWG = { poz: e => e === 'poz', serie: e => e.startsWith('serieunic') || e === 'serie', sarja: e => e.startsWith('sarja'), cant: e => e.startsWith('cant'), tronson: e => e === 'tronson', km: e => e === 'pozkm', sudura: e => e.startsWith('sudur') }

/**
 * Foaia „Centralizator” a schemei de montaj interne (o linie pe sudură: indicativ, serie, șarjă, lungime, poanson; Nr.WPS / Procedeu goale).
 * Tronsonul scris în fișier = din titlul foii (rândul 1: „… Tronson 1 …”). Km lipsă (nu e în foaie).
 */
export function citesteCentralizatorIntern({ fisier, foaie, rows }) {
  const a = antet(rows, ANTET_INTERN)
  if (!a) return { format: 'centralizator_intern', fisier, foaie, necunoscuta: true, randuri: [], sarite: [], probleme: ['antetul „Indicativ sudura / Serie unica / Sarja / Lungime / Poanson” nu s-a găsit'] }
  let tronson_text = null
  for (let i = 0; i < a.rand; i++) for (const c of rows[i] || []) { const t = tronsonDinText(c); if (t !== null && /tronson/i.test(txt(c))) { tronson_text = 'T' + t; break } }
  const randuri = [], sarite = []
  for (let i = a.rand + 1; i < rows.length; i++) {
    const r = rows[i] || [], rand = i + 1
    const indicativ = text(r[a.col.indicativ]), serie = text(r[a.col.serie])
    if (!indicativ && !serie && gol(r[a.col.sarja]) && gol(r[a.col.lungime])) continue   // rând gol al formularului
    if (!indicativ) { sarite.push({ rand, motiv: 'fără indicativ', serie, sarja: text(r[a.col.sarja]), lungime: numar2(r[a.col.lungime]) }); continue }
    randuri.push({ rand, indicativ, serie, sarja: text(r[a.col.sarja]), lungime_m: numar2(r[a.col.lungime]), poanson: text(r[a.col.poanson]), km_m: null, data_sudura: null })
  }
  return { format: 'centralizator_intern', fisier, foaie, tronson_text, randuri, sarite, probleme: [] }
}

/**
 * Centralizatorul beneficiarului „înainte de lansare” (POZ., LOT, SERIE, TIP, DIMENSIUNE, ȘARJĂ, CANT., TRONSON, POZ. KM, SUDURĂ, PM, PA-UT, UT, DOCUMENT).
 * Tronsonul scris în fișier = coloana TRONSON (o singură valoare distinctă; altfel null + problemă). Km din POZ. KM.
 */
export function citesteCentralizatorDwg({ fisier, foaie, rows }) {
  const a = antet(rows, ANTET_DWG)
  if (!a) return { format: 'centralizator_dwg', fisier, foaie, necunoscuta: true, randuri: [], sarite: [], probleme: ['antetul „POZ. / SERIE / ȘARJĂ / CANT. / TRONSON / POZ. KM / SUDURĂ” nu s-a găsit'] }
  const randuri = [], sarite = [], probleme = [], tronsoane = new Set()
  for (let i = a.rand + 1; i < rows.length; i++) {
    const r = rows[i] || [], rand = i + 1
    const indicativ = text(r[a.col.sudura]), serie = text(r[a.col.serie])
    const pozTxt = txt(r[a.col.poz])
    if (/^total/i.test(pozTxt)) continue                                           // „TOTAL LANSAT :”
    if (!indicativ && !serie) { if (!gol(r[a.col.cant])) sarite.push({ rand, motiv: 'cantitate fără serie și fără indicativ', cant: numar2(r[a.col.cant]) }); continue }
    const t = tronsonDinText(r[a.col.tronson]); if (t !== null) tronsoane.add(t)
    if (!indicativ) { sarite.push({ rand, motiv: 'fără indicativ', serie, sarja: text(r[a.col.sarja]), lungime: numar2(r[a.col.cant]) }); continue }
    const km = kmDinText(r[a.col.km])
    randuri.push({ rand, indicativ, serie, sarja: text(r[a.col.sarja]), lungime_m: numar2(r[a.col.cant]), poanson: null, km_m: km, data_sudura: null })
  }
  let tronson_text = null
  if (tronsoane.size === 1) tronson_text = 'T' + [...tronsoane][0]
  else if (tronsoane.size > 1) probleme.push(`coloana TRONSON are ${tronsoane.size} valori diferite: ${[...tronsoane].map(t => 'T' + t).join(', ')}`)
  else probleme.push('coloana TRONSON e goală: tronsonul fișierului nu se poate citi')
  return { format: 'centralizator_dwg', fisier, foaie, tronson_text, randuri, sarite, probleme }
}

/** Tronsonul din NUMELE fișierului („… tronson 3 .xlsx”, „…_Tr.1 COMPLET…”, „…-TRONSON 2 rev.xlsx”): numărul sau null. */
export function tronsonDinNumeFisier(nume) {
  const s = txt(nume)
  const t = tronsonDinText(s)
  if (t !== null) return t
  const m = s.match(/(?:^|[^a-z])tr\.?\s*(\d{1,3})(?!\d)/i)
  return m && Number(m[1]) > 0 ? Number(m[1]) : null
}

/**
 * Citește workbook-ul (foile ca { nume, rows }): alege foaia recunoscută (prima), întoarce citirea sau { necunoscuta: true } cu foile văzute.
 * Dacă foaia nu spune tronsonul (coloana TRONSON goală la unele centralizatoare DWG), îl ia din numele fișierului — tot text scris de oameni —
 * și o spune (tronson_sursa = 'nume_fisier'); validarea 1 se face apoi pe el. Fără niciun tronson scris → rămâne null (blocant).
 */
export function citesteWorkbook({ fisier, foi }) {
  for (const f of foi) {
    const fmt = recunoasteFoaie(f.rows)
    if (fmt !== 'centralizator_intern' && fmt !== 'centralizator_dwg') continue
    const c = fmt === 'centralizator_intern' ? citesteCentralizatorIntern({ fisier, foaie: f.nume, rows: f.rows }) : citesteCentralizatorDwg({ fisier, foaie: f.nume, rows: f.rows })
    c.tronson_sursa = c.tronson_text ? 'foaie' : null
    c.note = []
    if (!c.tronson_text) {
      const t = tronsonDinNumeFisier(fisier)
      if (t !== null && !c.probleme.some(p => /valori diferite/.test(p))) {
        c.tronson_text = 'T' + t; c.tronson_sursa = 'nume_fisier'
        c.note = c.probleme.filter(p => /TRONSON e goal/.test(p)).map(p => p + '; tronsonul s-a luat din numele fișierului')
        c.probleme = c.probleme.filter(p => !/TRONSON e goal/.test(p))
      }
    }
    return c
  }
  return { fisier, necunoscuta: true, foi: foi.map(f => f.nume), randuri: [], sarite: [], probleme: ['nicio foaie recunoscută (Centralizator intern sau CENTRALIZATOR DWG)'] }
}

/**
 * Previzualizarea LOCALĂ (înaintea serverului), pe aceleași reguli ca fn_izo_dosar_plan pentru ce se poate ști fără bază: identitatea
 * fiecărui indicativ (normalizarea legacy: R final = remediere, D1), validarea 1 (tronsonul din fișier = tronsonul ales), duplicatele,
 * racordurile (alt tronson, cel mult 2), valorile necitite (km / lungime). Serverul rămâne autoritatea (drept, reconciliere, diff).
 * tronsonCod = codul tronsonului ales în ecran („T1” / „TR12”).
 */
export function previzualizeazaLocal(citire, { tronsonCod }) {
  const tnr = tronsonNr(tronsonCod) ?? tronsonDinText(tronsonCod)
  const blocante = [], avertismente = [], randuri = []
  if (citire.necunoscuta) blocante.push({ cod: 'foaie_necunoscuta', detaliu: citire.probleme.join('; ') })
  for (const p of citire.probleme || []) if (!citire.necunoscuta) blocante.push({ cod: 'fisier', detaliu: p })
  if (tnr === null) blocante.push({ cod: 'tronson_fara_numar', detaliu: `codul tronsonului ales nu are număr: ${tronsonCod ?? '—'}` })
  const tText = tronsonDinText(citire.tronson_text)
  if (!citire.necunoscuta) {
    if (tText === null) blocante.push({ cod: 'tronson_fisier_lipsa', detaliu: 'fișierul nu spune cărui tronson îi aparține' })
    else if (tnr !== null && tText !== tnr) blocante.push({ cod: 'tronson_fisier_diferit', detaliu: `fișierul este al tronsonului ${tText}, ales ${tnr}` })
  }
  const vazute = new Map()
  let racorduri = 0
  for (const r of citire.randuri) {
    const n = normalizeazaSudura(r.indicativ, { mod: 'legacy', tronson: tnr ?? undefined })
    const x = { ...r, cheie: null, nr: null, sufix: '', refacuta: false, stare: 'ok' }
    if (n.stare !== 'ok') { x.stare = 'necitit'; blocante.push({ cod: 'indicativ_necitit', rand: r.rand, detaliu: `${r.indicativ} (${n.motiv})` }); randuri.push(x); continue }
    if (n.altTronson) { x.stare = 'racord'; racorduri++; avertismente.push({ cod: 'racord_alt_tronson', rand: r.rand, detaliu: r.indicativ }); randuri.push(x); continue }
    x.nr = n.nr; x.sufix = n.sufix; x.refacuta = n.refacuta; x.cheie = `T${n.tronson}S${n.nr}${n.sufix}`
    if (vazute.has(x.cheie)) { x.stare = 'dublat'; blocante.push({ cod: 'indicativ_dublat', rand: r.rand, detaliu: `${x.cheie} (și pe rândul ${vazute.get(x.cheie)})` }) }
    else vazute.set(x.cheie, r.rand)
    if (r.km_m && typeof r.km_m === 'object') blocante.push({ cod: 'km_necitit', rand: r.rand, detaliu: r.km_m.invalid })
    if (r.lungime_m && typeof r.lungime_m === 'object') blocante.push({ cod: 'lungime_necitita', rand: r.rand, detaliu: r.lungime_m.invalid })
    if (!r.serie) avertismente.push({ cod: 'fara_serie', rand: r.rand, detaliu: x.cheie })
    randuri.push(x)
  }
  if (racorduri > 2) blocante.push({ cod: 'foaie_alt_tronson', detaliu: `${racorduri} indicative ale altui tronson (cel mult 2 racorduri)` })
  if (!citire.necunoscuta && randuri.filter(x => x.stare === 'ok' || x.stare === 'dublat').length === 0) blocante.push({ cod: 'fara_randuri', detaliu: 'niciun indicativ al tronsonului' })
  if (citire.randuri.length > MAX_RANDURI) blocante.push({ cod: 'prea_multe_randuri', detaliu: `${citire.randuri.length} rânduri (plafon ${MAX_RANDURI})` })
  for (const s of citire.sarite || []) avertismente.push({ cod: 'rand_sarit', rand: s.rand, detaliu: s.motiv + (s.serie ? ` (seria ${s.serie})` : '') })
  for (const n of citire.note || []) avertismente.push({ cod: 'tronson_din_nume_fisier', detaliu: n })
  const numar = { total: randuri.filter(x => x.stare === 'ok').length, refaceri: randuri.filter(x => x.refacuta && x.stare === 'ok').length, racorduri,
    fara_serie: randuri.filter(x => x.stare === 'ok' && !x.serie).length, sarite: (citire.sarite || []).length, blocante: blocante.length }
  return { aplicabil: blocante.length === 0, tronson_nr: tnr, blocante, avertismente, numar, randuri }
}

/** Payload-ul pentru fn_izo_dosar_plan / fn_izo_dosar_aplica — doar când previzualizarea locală nu are blocante (valorile necitite nu intră). */
export function construiestePayload(citire, { fisierSha256 }) {
  if (citire.necunoscuta) throw new Error('payload: foaia nu e recunoscută')
  if (!/^[0-9a-f]{64}$/.test(fisierSha256 || '')) throw new Error('payload: amprenta SHA-256 a fișierului lipsește')
  const randuri = citire.randuri.map(r => {
    if ((r.km_m && typeof r.km_m === 'object') || (r.lungime_m && typeof r.lungime_m === 'object')) throw new Error(`payload: rândul ${r.rand} are valori necitite`)
    return { rand: r.rand, indicativ: r.indicativ, serie: r.serie ?? null, sarja: r.sarja ?? null, lungime_m: r.lungime_m ?? null, poanson: r.poanson ?? null, km_m: r.km_m ?? null, data_sudura: r.data_sudura ?? null }
  })
  if (!randuri.length || randuri.length > MAX_RANDURI) throw new Error(`payload: ${randuri.length} rânduri (cerut 1..${MAX_RANDURI})`)
  return { format: citire.format, fisier: citire.fisier, foaie: citire.foaie, fisier_sha256: fisierSha256, tronson_text: citire.tronson_text ?? null, randuri }
}

/** Răspunsul lui fn_izo_dosar_plan are forma contractului: aplicabil boolean + amprenta stării previzualizate (hex 64), fără care aplicarea nu se poate confirma. */
export const AMPRENTA_RE = /^[0-9a-f]{64}$/
export function planAreForma(data) {
  return !!data && typeof data === 'object' && typeof data.aplicabil === 'boolean' && Array.isArray(data.randuri) && AMPRENTA_RE.test(String(data.amprenta ?? ''))
}

/** Mesajele erorilor RPC-urilor dosar, pe codul SQLSTATE (aceeași clasificare ca buletinele NDT: rețea = necunoscut, nu eșec). */
export function mapeazaEroareDosar(error, status = null) {
  if (!error) return null
  const cod = error.code ?? '', msg = String(error.message ?? '')
  let m
  if (cod === '23505' && (m = msg.match(/sursa_deja_importata:(\d+)/))) return { tip: 'sursa_dublura', id: Number(m[1]), mesaj: `Această foaie a acestui fișier a fost deja importată pe proiect (importul #${m[1]}). O schemă revizuită e alt fișier (alt conținut).` }
  if (cod === '23505' && /alt continut/.test(msg)) return { tip: 'cheie_dublura', mesaj: 'Aceeași cheie de import cu alte argumente (tronson, fișier, motiv sau previzualizare). Repetă previzualizarea pe server.' }
  if (cod === '23505') return { tip: 'dublura', mesaj: msg || 'Înregistrarea există deja.' }
  // 40001 = confirmarea veche (L03): între previzualizare și aplicare s-a scris pe tronson (alt import / teren); planul afișat nu mai e valabil
  if (cod === '40001') return { tip: 'concurenta', mesaj: 'Starea tronsonului s-a schimbat de la previzualizare (alt import sau o scriere de teren). Nimic nu s-a scris: apasă din nou „Previzualizează pe server” și confirmă planul nou.' }
  if (cod === '42501') return { tip: 'drept', mesaj: 'Nu ai drept pentru import (doar managerul de proiect sau owner-ul).' }
  if (cod === '22023') return { tip: 'validare', mesaj: msg.replace(/^izo_dosar:\s*/, '') || 'Date invalide.' }
  if (cod === '25001') return { tip: 'tranzactie', mesaj: msg }
  if (cod === 'PGRST202' || cod === '42883') return { tip: 'lipsa_rpc', mesaj: 'Funcțiile importului din dosar nu există încă pe server (migrarea 20270117a nu e aplicată).' }
  const st = Number(status ?? error.status ?? 0)
  if (!cod || st === 0 || st >= 500 || /failed to fetch|network|timeout|aborted/i.test(msg)) return { tip: 'necunoscut', mesaj: 'Răspunsul serverului nu a ajuns (rețea / timeout). Nu se știe dacă importul a trecut: se recitește din bază cu aceeași cheie.' }
  return { tip: 'alta', mesaj: msg || 'Eroare necunoscută.' }
}
