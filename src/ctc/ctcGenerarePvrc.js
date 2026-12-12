// ════════════════════════════════════════════════════════════════
// ctcGenerarePvrc.js — logica PURĂ a generatorului „PVRC materiale” (proces-verbal de recepție calitativă) din ERP, pe LOT (regula CTC 12.12.2026:
// un PVRC pe tot lotul pentru fiecare material, nu pe tronsoane; fără mastic și bicomponent; pe PV se trece data recepției).
// Cantitățile se CALCULEAZĂ din pachetele de lansare ale întregului proiect (țeava pe grosimi, curbele pe grosime și unghi), din traversările cu tub
// (tuburile de protecție) și din registrul procedurilor (WPQR la electrozi); manșoanele / izolația / robinetele au linia și cantitatea din fereastră.
// Textele stau în CONFIG_PVRC (parametri). Nimic inventat (L18): ce nu se poate citi rămâne în avertismente, nu în document.
// ════════════════════════════════════════════════════════════════
import { citesteDimensiune, lungimeMm, afisMetri } from './ctcGenerareIzolatie.js'

export const TIP_PVRC = 'pvrc_materiale'

export const CONFIG_PVRC = Object.freeze({
  codFormular: 'MP – 002 – F1',
  titlu: 'PROCES VERBAL DE RECEPȚIE CALITATIVĂ',
  mentiuni: 'Nu este cazul',
  // rubricile de semnătură (inginerul CTC, 12.12.2026): patru; numele se scriu în fereastră, fără valori implicite
  semnatari: Object.freeze([
    Object.freeze({ cheie: 'ctc', eticheta: 'CTC' }), Object.freeze({ cheie: 'sefSantier', eticheta: 'ȘEF DE ȘANTIER' }),
    Object.freeze({ cheie: 'diriginte', eticheta: 'DIRIGINTE DE ȘANTIER' }), Object.freeze({ cheie: 'rte', eticheta: 'RTE' }),
  ]),
  materiale: Object.freeze({
    teava: Object.freeze({
      eticheta: 'Țeavă de linie',
      linie: 'ȚEAVĂ SAWH  Ø {diametru} x {grosime} mm, L360NE PSL 2, conform SR EN ISO 3183, izolată exterior cu polietilenă tip HDPE B3 conform SR EN ISO 21809-1 = {cantitate} ml',
      constatare: 'Țeava și izolația corespund din punct de vedere calitativ',
      concluzie: 'Se poate trece la montajul țevilor',
    }),
    curbe: Object.freeze({
      eticheta: 'Curbe',
      linie: 'Curbă R= 5 x Dn conf. EN 14870-1/2011, {unghiuri} din țeavă CMF Ø {diametru} x {grosime} mm L360NE PSL2 conform EN ISO 3183',
      constatare: 'Curbele corespund din punct de vedere calitativ',
      concluzie: 'Materialele pot fi puse în operă',
    }),
    tuburi: Object.freeze({
      eticheta: 'Tuburi de protecție',
      linie: 'ȚEAVĂ SAWH 813 x 14.20 mm, L415NE PSL 2, conform SR EN ISO 3183, izolată cu izolație tip B3 conform SR EN ISO 21809-1 = {cantitate} m',
      constatare: 'Tuburile de protecție corespund din punct de vedere calitativ',
      concluzie: 'Se poate trece la montajul tuburilor de protecție',
    }),
    mansoane: Object.freeze({
      eticheta: 'Manșoane / benzi',
      linieImplicita: 'Materialele utilizate la izolarea conductei Dn600',
      constatare: 'Manșoanele corespund din punct de vedere calitativ',
      concluzie: 'Materialele pot fi puse în operă',
    }),
    electrozi: Object.freeze({
      eticheta: 'Electrozi și materiale de adaos',
      linieImplicita: 'Materialele (electrozi și materiale de adaos) folosite la sudarea conductei Dn600',
      constatare: 'Materialele de adaos sunt conforme cu procedurile de sudare calificate.',
      concluzie: 'Materialele pot fi puse în operă',
    }),
    izolatie: Object.freeze({
      eticheta: 'Izolația țevii (stația de izolare)',
      linieImplicita: '',
      constatare: 'Izolația corespunde din punct de vedere calitativ',
      concluzie: 'Materialele pot fi puse în operă',
    }),
    robinete: Object.freeze({
      eticheta: 'Robinete',
      linieImplicita: '',
      constatare: 'Robinetele corespund din punct de vedere calitativ',
      concluzie: 'Materialele pot fi puse în operă',
    }),
  }),
})

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const fara = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const umple = (sablon, val) => sablon.replace(/\{(\w+)\}/g, (_, k) => (val[k] ?? ''))

// ── 1. tipul materialului după denumirea poziției (ordinea contează: „curbe / reducții” înaintea „țevii”; izolația înaintea manșoanelor) ──
const REGULI_TIP = [
  ['curbe', /\bcurb/],
  ['electrozi', /\belectroz|\bmaterial\w*\s+de\s+adaos/],
  ['robinete', /\brobinet/],
  ['izolatie', /\bizolati\w*\s+teav|\bstati\w*\s+de\s+izolar|aplicat\w*\s+in\s+statie/],
  ['mansoane', /\bmanso|\bbenzi/],
  ['tuburi', /\btub\w*\s+de\s+protecti/],
  ['teava', /\bteava\b|\bteav\w*\s+de\s+linie/],
]
export function tipMaterial(denumire) {
  const n = fara(denumire)
  // doar pozițiile SEPARATE „PVRC materiale — <material>” (varianta A1, 12.12.2026: le adaugă omul, cu aprobarea CTC);
  // pozițiile „<material> — PVRC + certificate” țin certificatele omului (o poziție are un singur fișier) și NU se ating
  if (!/^pvrc\s+materiale\b/.test(n)) return null
  // materialul = textul de după „PVRC materiale” (liniuța / spațiile de după)
  const n2 = n.replace(/^pvrc\s+materiale\s*[-–—:]?\s*/, '')
  if (/\bmastic|\bbicomponent/.test(n2)) return null
  for (const [t, rx] of REGULI_TIP) if (rx.test(n2)) return t
  return null
}

// ── 2. unghiul curbei din textul dimensiunii: „610.00X8.00 15 grade”, „610,00X8,00 5 grade”, „610X8  15 grade”, „15°” ──
export function unghiDin(dimensiune) {
  // ancorat: numărul unghiului e un token separat (început sau spațiu înainte), ca „1015 grade” să nu dea „15” (L13)
  const m = txt(dimensiune).match(/(?:^|\s)(\d{1,3}(?:[.,]\d+)?)\s*(?:grade|grad|°)(?=\s|$|[.,;)])/i)
  if (!m) return null
  const u = Number(m[1].replace(',', '.'))
  if (!(u > 0 && u <= 180)) return null
  // forma canonică: „15”, „15.0”, „15,00” → „15”; „22.5” → „22,5” (aceeași cheie la grupare)
  return String(u).replace('.', ',')
}

// ── 3. țeava pe lot: o linie pe grosime, lungimea totală exactă ──
export function liniiTeava(randuri) {
  const g = new Map(), av = []
  let faraLungime = 0, faraDim = 0
  for (const r of randuri || []) {
    if ((r?.tip_rand ?? 'teava') !== 'teava') continue
    const d = citesteDimensiune(r?.dimensiune), mm = lungimeMm(r?.lungime_m)
    if (!d) faraDim++
    if (mm == null || mm === 0) faraLungime++
    if (!d || mm == null || mm === 0) continue
    const k = `${d.diametru}|${d.grosime}`
    if (!g.has(k)) g.set(k, { diametru: d.diametru, grosime: d.grosime, grosimeMm: d.grosimeMm, mm: 0, bucati: 0 })
    const x = g.get(k); x.mm += mm; x.bucati++
  }
  if (faraLungime) av.push(`${faraLungime} țevi fără lungime în ERP nu intră în total.`)
  if (faraDim) av.push(`${faraDim} țevi au dimensiunea necitibilă: nu intră în total.`)
  const linii = [...g.values()].sort((a, b) => a.grosimeMm - b.grosimeMm || a.diametru.localeCompare(b.diametru))
    .map(x => ({ ...x, cantitate: afisMetri(x.mm) }))
  return { linii, avertismente: av }
}

// ── 4. curbele pe lot: pe (diametru, grosime), bucăți pe unghi, crescător ──
export function liniiCurbe(randuri) {
  const g = new Map(), av = []
  let faraDim = 0, faraUnghi = 0
  for (const r of randuri || []) {
    if (r?.tip_rand !== 'curba') continue
    const d = citesteDimensiune(r?.dimensiune)
    if (!d) { faraDim++; continue }
    const u = unghiDin(r?.dimensiune)
    if (u == null) faraUnghi++
    const k = `${d.diametru}|${d.grosime}`
    if (!g.has(k)) g.set(k, { diametru: d.diametru, grosime: d.grosime, grosimeMm: d.grosimeMm, unghiuri: new Map(), bucati: 0 })
    const x = g.get(k); x.bucati++
    const ku = u ?? 'necitit'; x.unghiuri.set(ku, (x.unghiuri.get(ku) || 0) + 1)
  }
  if (faraDim) av.push(`${faraDim} curbe au dimensiunea necitibilă: nu intră.`)
  if (faraUnghi) av.push(`${faraUnghi} curbe au unghiul necitit din textul dimensiunii: apar ca „unghi necitit”.`)
  const nr = (s) => Number(String(s).replace(',', '.'))
  const linii = [...g.values()].sort((a, b) => a.grosimeMm - b.grosimeMm || a.diametru.localeCompare(b.diametru)).map(x => {
    const lista = [...x.unghiuri.entries()].sort((a, b) => (a[0] === 'necitit') - (b[0] === 'necitit') || nr(a[0]) - nr(b[0]))
      .map(([u, n]) => (u === 'necitit' ? `unghi necitit = ${n} buc` : `${u} grade = ${n} buc`))
    return { diametru: x.diametru, grosime: x.grosime, bucati: x.bucati, unghiuri: lista.join(', ') }
  })
  return { linii, avertismente: av }
}

// ── 5. tuburile de protecție: lungimea din traversări (metri, din km început / sfârșit) ──
export function linieTuburi(traversari) {
  const toate = traversari || []
  const ok = toate.filter(t => Number.isFinite(t?.de) && Number.isFinite(t?.pana) && t.pana >= t.de)
  const excluse = toate.length - ok.length
  const av = excluse ? [`${excluse} traversări cu tub au km lipsă sau inversați: nu intră în lungimea tuburilor (totalul ar fi incomplet — verifică sau scrie lungimea de mână).`] : []
  if (!ok.length) return { linii: [], avertismente: [...av, 'Nicio traversare cu tub validă: lungimea tuburilor nu se poate calcula (se completează de mână).'] }
  const mm = ok.reduce((s, t) => s + Math.round((t.pana - t.de) * 1000), 0)
  return { linii: [{ cantitate: afisMetri(mm), traversari: ok.length, excluse }], avertismente: av }
}

// ── 6. documentele citate la electrozi: procedurile WPQR active din registrul CTC ──
export function documenteElectrozi(proceduri) {
  const w = (proceduri || []).filter(p => p && p.stare === 'activa' && fara(p.tip) === 'wpqr')
    .sort((a, b) => txt(a.numar).localeCompare(txt(b.numar), 'ro', { numeric: true }))
    .map(p => `WPQR ${txt(p.numar)}${txt(p.revizie) ? ' rev. ' + txt(p.revizie) : ''}`)
  return { documente: w, avertismente: w.length ? [] : ['Registrul procedurilor de sudare nu are niciun WPQR activ: lista de documente rămâne fără WPQR.'] }
}

// ── 7. PVRC-ul unui material: liniile de material (texte finale) + constatare + concluzie ──
// date = { randuri (pachetele întregului proiect), traversari, proceduri, linieManuala, cantitateManuala }
export function construiestePvrc(tip, date = {}, cfg = CONFIG_PVRC) {
  const m = cfg.materiale[tip]
  if (!m) throw new Error('Tip de material necunoscut: ' + tip)
  let linii = [], av = [], documente = []
  if (tip === 'teava') {
    const r = liniiTeava(date.randuri); av = r.avertismente
    linii = r.linii.map(x => umple(m.linie, { diametru: x.diametru, grosime: x.grosime, cantitate: x.cantitate }))
  } else if (tip === 'curbe') {
    const r = liniiCurbe(date.randuri); av = r.avertismente
    linii = r.linii.map(x => umple(m.linie, { diametru: x.diametru, grosime: x.grosime, unghiuri: x.unghiuri }))
  } else if (tip === 'tuburi') {
    // lungimea scrisă în fereastră are prioritate (registrul traversărilor poate fi gol); altfel suma traversărilor cu tub
    // format RO strict: cifre + opțional virgulă și cel mult 2 zecimale („120,50”); punctul e ambiguu (mii sau zecimale) → refuzat cu motiv (L17)
    const q = txt(date.cantitateManuala)
    const mmQ = q && /^\d{1,6}(?:,\d{1,2})?$/.test(q) ? lungimeMm(q.replace(',', '.')) : null
    if (q && !(mmQ > 0)) av.push(`Lungimea tuburilor „${q}” nu e validă: scrie metri cu virgulă și cel mult 2 zecimale (ex. 120,50); nu se folosește.`)
    if (q && mmQ > 0) linii = [umple(m.linie, { cantitate: afisMetri(mmQ) })]
    else if (q) linii = []
    else { const r = linieTuburi(date.traversari); av = r.avertismente; linii = r.linii.map(x => umple(m.linie, { cantitate: x.cantitate })) }
  } else {
    const l = txt(date.linieManuala) || txt(m.linieImplicita)
    const q = txt(date.cantitateManuala)
    if (l) linii = [q ? `${l} = ${q}` : l]
    else av.push('Linia de material nu e completată: se scrie în fereastră.')
    if (tip === 'electrozi') { const d = documenteElectrozi(date.proceduri); documente = d.documente; av.push(...d.avertismente) }
  }
  if (!linii.length) av.push(`${m.eticheta}: nicio linie de material — PVRC-ul ar fi gol.`)
  return { tip, eticheta: m.eticheta, linii, documente, constatare: m.constatare, concluzie: m.concluzie, avertismente: av, gol: linii.length === 0 }
}

// data recepției (ISO din fereastră) → „ZZ.LL.AAAA”; lipsă / invalidă → puncte (rubrică de completat de mână)
export const PUNCTE_DATA = '..................'
export function dataReceptie(iso) {
  const m = txt(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return PUNCTE_DATA
  const [a, l, z] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(a, l - 1, z))
  return t.getUTCFullYear() === a && t.getUTCMonth() === l - 1 && t.getUTCDate() === z ? `${m[3]}.${m[2]}.${m[1]}` : PUNCTE_DATA
}

// traversările cu tub ale cărții (registrul S6) → intervale în metri pentru lungimea tuburilor (doar tub de protecție, activ, cu km)
export function traversariTub(sub) {
  const nr = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v))
  return (sub || []).filter(x => x && x.stare === 'activa' && x.tip === 'tub_protectie').map(x => ({ de: nr(x.km_start_m), pana: nr(x.km_end_m) }))
}

// Amprenta surselor citite (varianta B, decisă de owner 12.12.2026): înainte de atașare sursele se recitesc și se compară cu amprenta celor arătate în
// rezumat; diferență = nu se atașează (ciorna ar avea date vechi). Fereastra rămasă (milisecunde între recitire și scriere) e acceptată de owner;
// verificarea atomică ar cere un RPC pe server. Amprenta = JSON determinist: id-urile + câmpurile folosite în calcul, sortate după id.
export function amprentaLot(f) {
  // JSON pe valori (nu text lipit cu separatori): un câmp care conține „|” sau „;” nu se poate confunda cu altul; null ≠ '' ≠ lipsă (L18)
  const lista = (arr, campuri) => (arr || []).slice().sort((a, b) => (a.id > b.id ? 1 : a.id < b.id ? -1 : 0)).map(r => campuri.map(c => (r[c] === undefined ? [0] : [1, r[c]])))   // [0] = câmp lipsă, [1, valoare] = prezent (nicio valoare nu se confundă cu marcajul)
  return JSON.stringify({
    p: lista(f?.pachete, ['id', 'tronson_id', 'status']),
    r: lista(f?.randuri, ['id', 'pachet_id', 'tip_rand', 'dimensiune', 'lungime_m']),
    t: f?.tronsoaneFaraPachet || [],
    s: f?.sub?.stare === 'ok' ? lista(f.sub.randuri, ['id', 'tip', 'stare', 'km_start_m', 'km_end_m']) : 'necitit',
    w: f?.proceduri?.stare === 'ok' ? lista(f.proceduri.randuri, ['id', 'tip', 'numar', 'revizie', 'stare']) : 'necitit',
  })
}
