// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/jurnalSantier.js — cititorul DETERMINIST (fără AI, fără BD) al jurnalului zilnic de șantier (.xlsx, foaia „Baza Date”),
// pentru comparația cu oferta și situațiile (jurnalOferta.js). Funcții pure pe foaia SheetJS; rulează în browser și în Node.
// Nu înlocuiește unealta J0 (scripts/ctc/jurnal_import, import în jurnalul ERP): aceea cere antetul pe rânduri fixe și nu citește
// coloanele NR / NCS / revizuit; aici antetul se CAUTĂ, iar coloanele fixe se VERIFICĂ după etichete (altfel refuz, nu ghicire).
//
// FORMATUL (calibrat local pe jurnale reale, 01.01.2027; nicio cifră și nicio denumire reală în repo):
//   rândul de etichete: 1 „CAPITOL DE LUCRĂRI” (codul; denumirea în 2), 3 „U.M.”, 4 „CANT.” (oferta), 5 „NOTE DE RENUNȚARE”, 6 „NOTE
//     COMANDĂ SUPLIMENT…”, 7 „CANTITATE REVIZUITĂ”; pe rândul de deasupra 16 „REALIZAT TOTAL”, 18 „REST DE REALIZAT”; coloanele 9–15 sunt
//     zilele săptămânii curente (o COPIE a zilelor, calculată) — NU se adună.
//   rândul zilelor: numere-dată consecutive începând cu prima coloană după „REST” (de obicei 19); se întind și în viitor (sunt date, nu cantități).
//     Două rânduri de calendar diferite = refuz; o coloană după „REST” fără zi sigură (antet text, gol, dublat) → cantitățile ei „de verificat”.
//   grupurile: „Obiect nr.” | „N TRONSON N”; „STADIUL FIZIC :” | „[ZZ0101 ]1.2.1/1 <nume deviz>” (capitolul poate avea spațiu: „4.1.20 /1”).
//   articolele: cod (text sau număr) + UM, fără număr de poziție, în ordinea ofertei; un rând doar cu text în coloana 2 = notă, nu articol.
//   capcane: celule #VALUE!, rânduri goale cu formule, zeci de mii de rânduri goale (se parcurg DOAR celulele existente, timpul se măsoară).
// NR în jurnal = cantitatea la care s-a renunțat, scrisă POZITIV (revizuit = cant. − NR + NCS; verificat pe rândurile reale cu NR). În BD (NR cu minus)
// semnul se schimbă la comparație, nu aici.
// CONTROL (L12): fiecare celulă nevidă din matricea zilelor e numărată într-una din: cantitate, zero, de verificat (cu motiv). Pe articol:
// suma zilelor vs „REALIZAT TOTAL” din fișier și revizuit vs cant. − NR + NCS (diferență = avertisment pe articol). `complet` = fără probleme.
// ═══════════════════════════════════════════════════════════════════════════
import { parseNumar } from '../izoDocumenteLogica.js'
import { norm } from '../lib/diacritice.js'
import { capitolDin, separaFaza, textCelula } from './ofertaDoclib.js'

export const VERSIUNE_JURNAL = 'jurnal-santier-1'
export const FOAIE_JURNAL = 'Baza Date'
/** coloanele fixe (0 = A); verificate după etichete la fiecare citire */
export const COL_JURNAL = { cod: 1, denumire: 2, um: 3, cantitate: 4, nr: 5, ncs: 6, revizuit: 7, realizat: 16, rest: 18 }
export const PRIMA_COLOANA_ZI_MIN = 19
export const MAX_CELULE = 5_000_000
export const MOTIV_FORMAT_JURNAL = 'format nerecunoscut: jurnalul se încarcă din .xlsx-ul cu foaia „Baza Date” (antetul CAPITOL DE LUCRĂRI / U.M. / CANT. / NOTE DE RENUNȚARE / NOTE COMANDĂ SUPLIMENTARĂ / CANTITATE REVIZUITĂ și rândul zilelor)'

const acum = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())
const rot3 = x => Math.round(x * 1000) / 1000
const et = s => norm(textCelula(s)).replace(/\s+/g, ' ').trim()

/** adresa „ABZ2157” → { r: 2156, c: 753 } (fără librărie; null = nu e adresă de celulă) */
export function decodeAdresa(k) {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(k)
  if (!m) return null
  let c = 0
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64)
  return { r: Number(m[2]) - 1, c: c - 1 }
}
/** coloana 0-based → literele ei (pentru sursa din raport) */
export function literaColoana(c) {
  let s = ''
  for (let x = c + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}

/** numărul-dată Excel → 'AAAA-LL-ZZ' (calendarul, nu un moment: fără fus); doar întregi între anii 2000 și 2100; 60 în sistemul 1900 = zi inexistentă */
export function ziDinSerial(v, date1904 = false) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return null
  if (!date1904 && v === 60) return null
  const baza = date1904 ? Date.UTC(1904, 0, 1) : (v > 60 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31))
  const d = new Date(baza + v * 86400000)
  const y = d.getUTCFullYear()
  if (y < 2000 || y > 2100) return null
  return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/**
 * formatul de număr al celulei (SheetJS `z`) e de dată / oră? Se scot întâi textele între ghilimele, caracterele scăpate cu „\”,
 * parantezele pătrate ([Red], [$-418]) și spațierile „_x” / „*x”; rămân literele d / m / y / h / s doar în formatele de dată / oră.
 */
export function eFormatData(z) {
  if (typeof z !== 'string' || !z.trim() || /^general$/i.test(z.trim())) return false
  const s = z.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '').replace(/[_*]./g, '')
  return /[dmyhs]/i.test(s)
}
/** textul afișat al celulei arată ca o dată („02/03/2026”, „2.3.26”, „2-Mar”) — rezerva când formatul (z) lipsește */
const RE_TEXT_DATA = /^(?:\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{1,2}[ -][A-Za-z]{3,}(?:[ -]\d{2,4})?)$/

/**
 * o celulă de cantitate → { valoare } sau { motiv } (L17: helperul existent parseNumar; textul ambiguu „1.234” nu se ghicește).
 * Un număr formatat ca DATĂ (z de dată sau textul afișat ca dată) nu e cantitate: 02.03.2026 e numărul 46083 → de verificat.
 */
export function cantitateCelula(x) {
  if (!x) return { valoare: null }
  if (x.t === 'e') return { motiv: `eroare Excel (${x.w || '#VALUE!'})` }
  if (x.t === 'd') return { motiv: 'celulă de tip dată, nu cantitate' }
  if (x.t === 'n' && (eFormatData(x.z) || RE_TEXT_DATA.test(String(x.w ?? '').trim()))) return { motiv: `celulă formatată ca dată („${String(x.w ?? x.z ?? '').slice(0, 20)}”), nu cantitate` }
  if (x.t === 'n') return Number.isFinite(x.v) ? { valoare: x.v } : { motiv: 'număr nefinit' }
  if (x.t === 'b') return { motiv: 'valoare logică (ADEVĂRAT / FALS), nu cantitate' }
  if (typeof x.v === 'string') {
    const s = x.v.trim()
    if (!s) return { valoare: null }
    if (!/^-?\d+(?:[.,]\d+)?$/.test(s)) return { motiv: `text, nu cantitate („${s.slice(0, 20)}”)` }
    if (/^-?\d{1,3}[.,]\d{3}$/.test(s)) return { motiv: `separator ambiguu („${s}”: mii sau zecimale?)` }
    const n = parseNumar(s)
    return Number.isFinite(n) ? { valoare: n } : { motiv: `text, nu cantitate („${s.slice(0, 20)}”)` }
  }
  return { motiv: 'tip de celulă necunoscut' }
}
const plina = x => !!x && (x.t === 'e' || (x.v != null && !(typeof x.v === 'string' && x.v.trim() === '')))

/** „Obiect nr.” (numărul în coloana C) sau „Obiect nr. 19” (numărul în B, numele în C — varianta din formularul de lucrări civile) */
const RE_OBIECT_NR = /^obiect nr\.?(?: ?(\d+))?$/
const RE_STADIU = /^stadiul fizic ?:?$/
/** codul devizului scris în fața stadiului: „ ZZ0203 4.1.2/1 Firul conductei” → ZZ0203 */
export const RE_DEVIZ_IN_STADIU = /^([A-Z]{2}\d{4})[ \t]+(.*)$/
const RE_COD_ARTICOL = /^[A-Za-z0-9][A-Za-z0-9._/%-]*(?:[ \t]*\[[ \t]*\d+[ \t]*\])?$/

/** „STADIUL FIZIC :” → { deviz_cod, capitol, nume } */
export function stadiuDin(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  const m = t.match(RE_DEVIZ_IN_STADIU)
  const rest = m ? m[2] : t
  return { deviz_cod: m ? m[1] : null, capitol: capitolDin(rest), nume: rest }
}

/**
 * citesteJurnalFoaie(ws, { azi, date1904, fisier }) → { versiune, fisier, antet, grupuri, articole, probleme, avertismente, numaratori,
 *   complet, durata_ms }
 * ws = foaia SheetJS („Baza Date”), obiect cu adrese de celule; azi = 'AAAA-LL-ZZ' (ziua de azi, Europa/București, dată de apelant) —
 * cantitățile pe zile după ea sunt semnalate; fără azi se folosește „DATA RAPORTULUI” din fișier (avertisment).
 * Format nerecunoscut → Error (L18).
 */
export function citesteJurnalFoaie(ws, { azi = null, date1904 = false, fisier = null } = {}) {
  const t0 = acum()
  if (!ws || typeof ws !== 'object') throw new Error(`${MOTIV_FORMAT_JURNAL}; foaia lipsește`)
  // 1. doar celulele EXISTENTE, pe rânduri (zecile de mii de rânduri goale nu se parcurg)
  const randuri = new Map()
  let celule = 0
  for (const k of Object.keys(ws)) {
    if (k[0] === '!') continue
    const x = ws[k]
    if (!plina(x)) continue
    const p = decodeAdresa(k)
    if (!p) continue
    if (++celule > MAX_CELULE) throw new Error(`${MOTIV_FORMAT_JURNAL}; foaia are peste ${MAX_CELULE} celule completate — nu o citim în browser`)
    let r = randuri.get(p.r)
    if (!r) { r = new Map(); randuri.set(p.r, r) }
    r.set(p.c, x)
  }
  const nrRanduri = [...randuri.keys()].sort((a, b) => a - b)
  const cel = (r, c) => randuri.get(r)?.get(c)
  const sursa = (r, c) => `${literaColoana(c)}${r + 1}`

  // 2. rândul de etichete: căutat, apoi verificat pe coloanele fixe
  const L = nrRanduri.find(r => r < 500 && et(cel(r, COL_JURNAL.cod)?.v).startsWith('capitol de lucrari') && /^u\.? ?m\.?$/.test(et(cel(r, COL_JURNAL.um)?.v)))
  if (L == null) throw new Error(`${MOTIV_FORMAT_JURNAL}; rândul cu „CAPITOL DE LUCRĂRI” (coloana B) și „U.M.” (coloana D) nu a fost găsit`)
  const asteptat = [
    [L, COL_JURNAL.cantitate, s => s.startsWith('cant'), 'CANT.'],
    [L, COL_JURNAL.nr, s => s.includes('renuntare'), 'NOTE DE RENUNȚARE'],
    [L, COL_JURNAL.ncs, s => s.includes('suplimentar') || s.includes('supliment'), 'NOTE COMANDĂ SUPLIMENTARĂ'],
    [L, COL_JURNAL.revizuit, s => s.includes('revizuit'), 'CANTITATE REVIZUITĂ'],
    [L - 1, COL_JURNAL.realizat, s => s.includes('realizat') && !s.includes('rest'), 'REALIZAT TOTAL'],
    [L - 1, COL_JURNAL.rest, s => s.startsWith('rest'), 'REST DE REALIZAT'],
  ]
  const lipsa = asteptat.filter(([r, c, ok]) => !ok(et(cel(r, c)?.v))).map(([r, c, , nume]) => `${sursa(r, c)} ≠ „${nume}” (găsit „${textCelula(cel(r, c)?.v).slice(0, 30)}”)`)
  if (lipsa.length) throw new Error(`${MOTIV_FORMAT_JURNAL}; coloanele nu sunt cele așteptate: ${lipsa.join('; ')}`)

  // 3. rândul zilelor: dintre rândurile din jurul etichetelor, cel cu cele mai multe numere-dată după coloana „REST”. Alt rând din jur cu
  //    numere-dată care NU sunt aceleași zile în aceleași coloane (ex. martie și aprilie, la fel de lungi) = calendar ambiguu → refuz, nu alegem.
  const candidati = []
  for (const r of [L - 3, L - 2, L - 1, L, L + 1]) {
    const rr = randuri.get(r)
    if (!rr) continue
    const zc = new Map()
    for (const c of [...rr.keys()].filter(c => c > COL_JURNAL.rest).sort((a, b) => a - b)) { const z = ziDinSerial(rr.get(c).v, date1904); if (z) zc.set(c, z) }
    if (zc.size) candidati.push({ rand: r, zc, cuData: [...zc.keys()] })
  }
  if (!candidati.length) throw new Error(`${MOTIV_FORMAT_JURNAL}; rândul zilelor (numere-dată după coloana „REST DE REALIZAT”) nu a fost găsit lângă rândul ${L + 1}`)
  const zile = candidati.reduce((a, b) => (b.zc.size > a.zc.size ? b : a))
  for (const alt of candidati) {
    if (alt === zile) continue
    const dif = [...alt.zc].filter(([c, z]) => zile.zc.get(c) !== z)
    if (dif.length) throw new Error(`${MOTIV_FORMAT_JURNAL}; calendar ambiguu: rândurile ${zile.rand + 1} și ${alt.rand + 1} au amândouă zile în antet, diferite (ex. ${literaColoana(dif[0][0])}${alt.rand + 1} = ${dif[0][1]}, ${literaColoana(dif[0][0])}${zile.rand + 1} = ${zile.zc.get(dif[0][0]) ?? 'gol'}) — nu alegem unul`)
  }
  const probleme = [], avertismente = []
  const problema = (motiv, extra) => probleme.push({ motiv, ...(extra || {}) })
  const primaCol = zile.cuData[0], ultimaCol = zile.cuData[zile.cuData.length - 1]
  if (primaCol !== PRIMA_COLOANA_ZI_MIN) avertismente.push({ motiv: `zilele încep în coloana ${literaColoana(primaCol)} (de obicei ${literaColoana(PRIMA_COLOANA_ZI_MIN)})` })
  const ziCol = new Map() // coloană → 'AAAA-LL-ZZ'
  const colInvalide = new Set()
  // coloanele dintre „REST” și prima zi recunoscută: un antet completat acolo (ex. prima zi scrisă ca TEXT) = problemă; cantitățile de sub ele
  // sunt „de verificat” în zileRand (orice coloană după „REST” fără zi sigură), nu pierdute
  for (let c = COL_JURNAL.rest + 1; c < primaCol; c++) {
    const x = cel(zile.rand, c)
    if (x) { colInvalide.add(c); problema(`coloana ${literaColoana(c)} (înaintea primei zile recunoscute): antetul nu e o zi („${String(x.w ?? x.v ?? '').slice(0, 20)}”) — cantitățile din ea nu pot fi datate`, { sursa: sursa(zile.rand, c) }) }
  }
  for (let c = primaCol; c <= ultimaCol; c++) {
    const zi = ziDinSerial(cel(zile.rand, c)?.v, date1904)
    if (!zi) { colInvalide.add(c); problema(`coloana ${literaColoana(c)}: antetul nu e o zi („${String(cel(zile.rand, c)?.v ?? '').slice(0, 20)}”) — cantitățile din ea nu pot fi datate`, { sursa: sursa(zile.rand, c) }); continue }
    ziCol.set(c, zi)
  }
  const peZi = new Map()
  for (const [c, zi] of ziCol) { if (!peZi.has(zi)) peZi.set(zi, []); peZi.get(zi).push(c) }
  for (const [zi, cols] of peZi) if (cols.length > 1) for (const c of cols) { ziCol.delete(c); colInvalide.add(c); problema(`ziua ${zi} apare în ${cols.length} coloane (${cols.map(literaColoana).join(', ')}) — nu alegem una`, { sursa: sursa(zile.rand, c) }) }
  let rupturi = 0
  for (let c = primaCol + 1; c <= ultimaCol; c++) {
    const a = cel(zile.rand, c - 1)?.v, b = cel(zile.rand, c)?.v
    if (ziCol.has(c) && ziCol.has(c - 1) && b !== a + 1) rupturi++
  }
  if (rupturi) avertismente.push({ motiv: `calendarul din antet nu e continuu în ${rupturi} locuri (zile lipsă sau inversate)` })

  // 4. data raportului (deasupra etichetelor) și referința „azi”
  let dataRaport = null
  for (const r of nrRanduri) {
    if (r >= L) break
    if (et(cel(r, 0)?.v).startsWith('data raportului')) { dataRaport = ziDinSerial(cel(r, 2)?.v, date1904); break }
  }
  let referinta = azi && /^\d{4}-\d{2}-\d{2}$/.test(azi) ? azi : null
  if (azi && !referinta) throw new Error('azi trebuie să fie o dată AAAA-LL-ZZ')
  if (!referinta) {
    referinta = dataRaport
    avertismente.push({ motiv: dataRaport ? `ziua de azi nu a fost dată: cantitățile de după data raportului (${dataRaport}) sunt semnalate` : 'nici ziua de azi, nici „DATA RAPORTULUI” — cantitățile pe zile viitoare nu pot fi semnalate' })
  }

  // 5. rândurile de sub etichete
  const grupuri = [], articole = []
  const num = { celule_zi: 0, cantitati: 0, zero: 0, negative: 0, de_verificat: 0, viitoare: 0, dupa_ultima_zi: 0, note: 0, randuri_fara_articol: 0 }
  let obiect = null, grup = null, contextIncert = false, pozitie = 0, ultimArt = null
  const grupNou = (r, textObiect, textStadiu) => {
    const s = stadiuDin(textStadiu)
    grup = { id: grupuri.length, rand: r + 1, obiect_text: obiect?.text ?? null, obiect_nr: obiect?.nr ?? null, stadiu_text: s.nume, deviz_cod: s.deviz_cod, capitol: s.capitol, articole: 0 }
    grupuri.push(grup); pozitie = 0; contextIncert = !obiect || !textStadiu
  }
  const zileRand = (r, articol) => {
    const rr = randuri.get(r)
    if (!rr) return
    for (const [c, x] of rr) {
      if (c <= COL_JURNAL.rest) continue // coloanele fixe (cod … „REST”); tot ce e după „REST” e matricea zilelor
      num.celule_zi++
      const s = sursa(r, c)
      const q = cantitateCelula(x)
      if (q.valoare === null && !q.motiv) { num.celule_zi--; continue }
      const deVerificat = motiv => { num.de_verificat++; if (articol) articol.incert.push({ motiv, sursa: s, zi: ziCol.get(c) ?? null }); problema(motiv, { sursa: s }) }
      if (q.motiv) { deVerificat(q.motiv); continue }
      if (q.valoare === 0) { num.zero++; continue }
      if (c > ultimaCol) { num.dupa_ultima_zi++; deVerificat(`valoare după ultima zi din antet (coloana ${literaColoana(c)})`); continue }
      if (!articol) { deVerificat('cantitate pe un rând care nu e articol'); continue }
      if (colInvalide.has(c) || !ziCol.has(c)) { deVerificat(`cantitate într-o coloană fără zi sigură (${literaColoana(c)})`); continue }
      const zi = ziCol.get(c)
      if (contextIncert) { deVerificat('cantitate pe un articol fără obiect / stadiu sigur'); continue }
      num.cantitati++
      if (q.valoare < 0) num.negative++
      articol.zile.push([zi, q.valoare, s])
      if (referinta && zi > referinta) { num.viitoare++; articol.viitoare.push([zi, q.valoare, s]); problema(`cantitate pe o zi viitoare (${zi}, după ${referinta})`, { sursa: s }) }
    }
  }
  // null = celulă goală; necitibilă = null + motivul în articol.necitite[cheie] (comparația o tratează ca NECUNOSCUT, nu 0 — L18)
  const numarCamp = (r, c, articol, camp, cheie) => {
    const x = cel(r, c)
    if (!x) return null
    const q = cantitateCelula(x)
    if (q.motiv) {
      articol.necitite[cheie] = `${camp}: ${q.motiv} (${sursa(r, c)})`
      articol.incert.push({ motiv: `${camp}: ${q.motiv}`, sursa: sursa(r, c), camp: cheie }); avertismente.push({ motiv: `${camp}: ${q.motiv}`, sursa: sursa(r, c) }); return null
    }
    return q.valoare
  }

  for (const r of nrRanduri) {
    if (r <= L) continue
    if (r === L + 1 && [1, 2, 3, 4].every(c => cel(r, c)?.v === c)) continue // rândul de numerotare 0 1 2 3 …
    const b = cel(r, COL_JURNAL.cod), tb = textCelula(b?.v), eb = et(b?.v)
    const den = textCelula(cel(r, COL_JURNAL.denumire)?.v), um = textCelula(cel(r, COL_JURNAL.um)?.v)
    const mo = eb.match(RE_OBIECT_NR)
    if (mo) {
      const v = cel(r, COL_JURNAL.denumire)?.v
      const textC = typeof v === 'number' ? String(v) : textCelula(v)
      const text = mo[1] ? `${mo[1]} ${textC}`.trim() : textC
      const m = text.match(/^(\d+)(?=\D|$)/)
      obiect = { text, nr: m ? Number(m[1]) : null }
      if (!m) problema(`„Obiect nr.” fără număr la început („${text.slice(0, 40)}”) — articolele lui nu pot fi legate`, { sursa: sursa(r, COL_JURNAL.denumire) })
      grup = null; contextIncert = true; ultimArt = null
      zileRand(r, null); continue
    }
    if (RE_STADIU.test(eb)) {
      const vs = cel(r, COL_JURNAL.denumire)?.v
      const textS = typeof vs === 'number' ? String(vs) : den
      grupNou(r, obiect?.text, textS)
      if (!textS) problema('„STADIUL FIZIC :” fără nume de deviz', { sursa: sursa(r, COL_JURNAL.denumire) })
      if (!obiect) problema('„STADIUL FIZIC :” înainte de orice „Obiect nr.”', { sursa: sursa(r, COL_JURNAL.cod) })
      ultimArt = null; zileRand(r, null); continue
    }
    const codText = b?.t === 'n' && Number.isSafeInteger(b.v) && b.v >= 0 ? String(b.v) : tb
    if (codText && um && RE_COD_ARTICOL.test(codText)) {
      const { cod, faza } = separaFaza(codText)
      const a = {
        rand: r + 1, grup: grup ? grup.id : null, obiect_text: obiect?.text ?? null, obiect_nr: obiect?.nr ?? null,
        stadiu_text: grup?.stadiu_text ?? null, deviz_cod: grup?.deviz_cod ?? null, capitol: grup?.capitol ?? null,
        pozitie: grup ? ++pozitie : null, cod, faza, denumire: den, um,
        cantitate_oferta: null, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null, rest_excel: null,
        nota: null, zile: [], viitoare: [], incert: [], necitite: {}, total_zile: 0, context_incert: contextIncert || !grup,
      }
      if (grup) grup.articole++
      a.cantitate_oferta = numarCamp(r, COL_JURNAL.cantitate, a, 'CANT.', 'cantitate_oferta')
      a.nr_renuntare = numarCamp(r, COL_JURNAL.nr, a, 'NOTE DE RENUNȚARE', 'nr_renuntare')
      a.ncs = numarCamp(r, COL_JURNAL.ncs, a, 'NOTE COMANDĂ SUPLIMENTARĂ', 'ncs')
      a.revizuit = numarCamp(r, COL_JURNAL.revizuit, a, 'CANTITATE REVIZUITĂ', 'revizuit')
      a.realizat_excel = numarCamp(r, COL_JURNAL.realizat, a, 'REALIZAT TOTAL', 'realizat_excel')
      a.rest_excel = numarCamp(r, COL_JURNAL.rest, a, 'REST DE REALIZAT', 'rest_excel')
      if (a.context_incert) problema(`articolul ${cod} (rândul ${r + 1}) nu are obiect / stadiu sigur deasupra`, { sursa: sursa(r, COL_JURNAL.cod) })
      zileRand(r, a)
      a.total_zile = rot3(a.zile.reduce((s, z) => s + z[1], 0))
      // controalele pe articol (avertismente: fișierul e o sursă de lucru, nu se corectează aici)
      if (a.realizat_excel != null && Math.abs(a.total_zile - a.realizat_excel) > 0.0005) avertismente.push({ motiv: `articolul ${cod} (rândul ${r + 1}): suma zilelor citite (${a.total_zile}) ≠ „REALIZAT TOTAL” din fișier (${rot3(a.realizat_excel)})`, sursa: sursa(r, COL_JURNAL.realizat), tip: 'realizat_diferit' })
      if (a.cantitate_oferta != null && a.revizuit != null) {
        const calc = rot3(a.cantitate_oferta - (a.nr_renuntare || 0) + (a.ncs || 0))
        if (Math.abs(calc - a.revizuit) > 0.0005) avertismente.push({ motiv: `articolul ${cod} (rândul ${r + 1}): „CANTITATE REVIZUITĂ” (${rot3(a.revizuit)}) ≠ CANT. − NR + NCS (${calc})`, sursa: sursa(r, COL_JURNAL.revizuit), tip: 'revizuit_diferit' })
      }
      articole.push(a); ultimArt = a
      continue
    }
    // nota: doar text în coloana 2 (restul fără text) — a articolului de deasupra
    if (!codText && den && !um) {
      num.note++
      if (ultimArt) ultimArt.nota = ultimArt.nota ? `${ultimArt.nota} | ${den}` : den
      zileRand(r, null); continue
    }
    if (codText || den || um) {
      problema(`rând nerecunoscut (rândul ${r + 1}: „${[codText, den, um].filter(Boolean).join(' | ').slice(0, 80)}”) — articolele următoare, până la un stadiu nou, nu se leagă`, { sursa: sursa(r, COL_JURNAL.cod) })
      contextIncert = true; ultimArt = null
    } else num.randuri_fara_articol++
    zileRand(r, null)
  }
  const ultimRand = nrRanduri.length ? nrRanduri[nrRanduri.length - 1] + 1 : 0
  const zileCuCantitate = [...new Set(articole.flatMap(a => a.zile.map(z => z[0])))].sort()
  const numaratori = {
    randuri_cu_continut: nrRanduri.length, ultimul_rand: ultimRand, celule: celule, coloane_zile: ultimaCol - primaCol + 1,
    prima_zi_antet: ziCol.get(primaCol) ?? null, ultima_zi_antet: ziCol.get(ultimaCol) ?? null,
    prima_zi_cu_cantitate: zileCuCantitate[0] ?? null, ultima_zi_cu_cantitate: zileCuCantitate[zileCuCantitate.length - 1] ?? null,
    obiecte: new Set(grupuri.map(g => g.obiect_text)).size, stadii: grupuri.length, articole: articole.length, ...num,
    // reconcilierea matricei (L12): fiecare celulă nevidă din zile e într-o singură categorie
    reconciliere: num.celule_zi === num.cantitati + num.zero + num.de_verificat,
  }
  if (!numaratori.reconciliere) problema(`matricea zilelor nu se reconciliază: ${num.celule_zi} celule ≠ ${num.cantitati} cantități + ${num.zero} zero + ${num.de_verificat} de verificat`)
  if (!articole.length) problema('niciun articol (cod + U.M.) sub rândul de etichete')
  return {
    versiune: VERSIUNE_JURNAL, fisier, foaie: FOAIE_JURNAL,
    antet: { rand_etichete: L + 1, rand_zile: zile.rand + 1, prima_coloana_zi: literaColoana(primaCol), ultima_coloana_zi: literaColoana(ultimaCol), data_raportului: dataRaport, referinta_azi: referinta },
    grupuri, articole, probleme, avertismente, numaratori, complet: probleme.length === 0, durata_ms: Math.round(acum() - t0),
  }
}
/** Fișierul jurnalului (File din browser / { name, arrayBuffer() }): .xlsx / .xlsm / .xls cu foaia „Baza Date”; altfel refuz clar. */
export async function parseJurnalSantier(file, { azi = null } = {}) {
  const t0 = acum()
  const nume = file?.name || ''
  if (!/\.xls[xm]?$/i.test(nume)) throw new Error(`${MOTIV_FORMAT_JURNAL}; fișierul „${nume || 'fără nume'}” nu e registru Excel`)
  const _x = await import('xlsx-js-style')
  const XLSX = _x.default?.read ? _x.default : _x
  let wb
  // cellNF: formatul de număr (z) rămâne pe celulă → o cantitate formatată ca dată e recunoscută (cantitateCelula); datele rămân numere (cellDates: false)
  try { wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false, cellNF: true, cellDates: false }) } catch (e) { throw new Error(`${MOTIV_FORMAT_JURNAL}; „${nume}” nu poate fi deschis (${e.message})`) }
  const foaie = wb.SheetNames.find(s => s.trim().toLowerCase() === FOAIE_JURNAL.toLowerCase())
  if (!foaie) throw new Error(`${MOTIV_FORMAT_JURNAL}; „${nume}” nu are foaia „${FOAIE_JURNAL}” (foi: ${wb.SheetNames.join(', ')})`)
  const citire = Math.round(acum() - t0)
  const rez = citesteJurnalFoaie(wb.Sheets[foaie], { azi, date1904: !!wb.Workbook?.WBProps?.date1904, fisier: nume })
  return { ...rez, foaie, durata_citire_ms: citire, durata_totala_ms: Math.round(acum() - t0) }
}
