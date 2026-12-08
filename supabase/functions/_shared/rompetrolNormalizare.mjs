// Normalizarea tranzacțiilor Fill&Go (docs/logistica/ROMPETROL_API.md §5.1, §9, felia R1). Funcții pure, fără rețea și fără BD.
// ATENȚIE — PRESUPUNERI: specificația furnizorului nu listează câmpurile răspunsului getTransactions. Numele din CORESPONDENTA sunt
// variante plauzibile, NU un contract verificat; se fixează din prima probă reală (§9.1). Testele dovedesc logica, nu compatibilitatea.
// Ce vine de la furnizor e conținut extern: se păstrează ca date, nu se interpretează.

export const CORESPONDENTA = Object.freeze({
  tranzactie_ref: ['transaction_id', 'transactionid', 'trans_id', 'id_transaction', 'receipt_no', 'receiptnumber'],
  tranzactie_la: ['transaction_date', 'transactiondate', 'trans_date', 'date_time', 'datetime', 'date'],
  device_code: ['device_code', 'devicecode', 'card_number', 'cardnumber'],
  eticheta_vehicul: ['vehicle_name', 'vehiclename', 'vehicle', 'license_plate', 'licenseplate', 'vehicle_id'],
  statie: ['station_name', 'stationname', 'station'],
  produs: ['product_name', 'productname', 'product'],
  litri: ['quantity', 'qty', 'volume', 'liters', 'litri'],
  valoare: ['amount', 'value', 'total', 'total_value'],
  km: ['odometer', 'km', 'mileage'],
})

export const MOTIVE = Object.freeze(['nu_e_obiect', 'data_lipsa', 'data_neinteleasa', 'ora_inexistenta', 'in_afara_ferestrei', 'litri_lipsa', 'numar_neinteles', 'litri_nepozitivi', 'fara_card_vehicul'])

function camp(rand, nume) {
  const variante = CORESPONDENTA[nume]
  for (const k of Object.keys(rand)) {
    if (variante.includes(k.toLowerCase())) {
      const v = rand[k]
      if (v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '')) return v
    }
  }
  return undefined
}

// Număr: number finit sau text în formă strictă („123”, „123.45”, „123,45”, cu semn). Orice alt text (separatori de mii, unități) = neînțeles, nu ghicit.
export function numarStrict(v) {
  if (v === undefined) return { lipsa: true }
  if (typeof v === 'number') return Number.isFinite(v) ? { n: v } : { neinteles: true }
  if (typeof v !== 'string') return { neinteles: true }
  const s = v.trim()
  if (!/^-?\d{1,12}([.,]\d{1,6})?$/.test(s)) return { neinteles: true }
  return { n: Number(s.replace(',', '.')) }
}

const fmtBuc = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
function parti(ms) {
  const o = {}
  for (const p of fmtBuc.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return o
}
export function ziBucuresti(ms) {
  const p = parti(ms)
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

// Oră locală a României → instant. Ora inexistentă (primăvara) = eroare; ora care se repetă (toamna) = prima apariție + ambigua: true.
export function localBucuresti(an, luna, zi, ora, min, sec) {
  const tinta = Date.UTC(an, luna - 1, zi, ora, min, sec)
  if (new Date(tinta).getUTCDate() !== zi || new Date(tinta).getUTCMonth() !== luna - 1 || ora > 23 || min > 59 || sec > 59) return { inexistenta: true }
  const gasite = []
  for (const decalajOre of [3, 2]) { // EEST întâi (mai devreme în timp), apoi EET
    const ms = tinta - decalajOre * 3_600_000
    const p = parti(ms)
    if (p.year === an && p.month === luna && p.day === zi && p.hour === ora && p.minute === min && p.second === sec) gasite.push(ms)
  }
  if (gasite.length === 0) return { inexistenta: true }
  return { ms: gasite[0], ambigua: gasite.length > 1 }
}

// Formate acceptate: ISO cu fus (Z / ±hh:mm) = instant; „/Date(ms±hhmm)/” = instant; ISO fără fus și „ZZ.LL.AAAA HH:MM[:SS]” = oră locală a României.
export function dataTranzactiei(v) {
  if (typeof v !== 'string') return { neinteleasa: true }
  const s = v.trim()
  let m = /^\/Date\((-?\d{1,15})(?:[+-]\d{4})?\)\/$/.exec(s)
  if (m) return { ms: Number(m[1]), ambigua: false }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,7})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s)
  if (m) {
    if (m[7]) {
      const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}${m[7] === 'Z' ? 'Z' : m[7].replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2')}`)
      return Number.isFinite(ms) ? { ms, ambigua: false } : { neinteleasa: true }
    }
    return localBucuresti(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0))
  }
  m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (m) return localBucuresti(+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] ?? 0))
  return { neinteleasa: true }
}

function canonic(v) {
  if (Array.isArray(v)) return '[' + v.map(canonic).join(',') + ']'
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonic(v[k])).join(',') + '}'
  return JSON.stringify(v) ?? 'null'
}
export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('')
}

const text = v => (v === undefined ? null : String(v).trim().slice(0, 200))
const plusZile = (zi, n) => new Date(Date.parse(zi + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

// Un rând brut → { ok: true, tranzactie } sau { ok: false, motiv }. Necunoscut = null, niciodată 0.
export async function normalizeazaRand(rand, fereastra) {
  if (rand === null || typeof rand !== 'object' || Array.isArray(rand)) return { ok: false, motiv: 'nu_e_obiect' }
  const dBrut = camp(rand, 'tranzactie_la')
  if (dBrut === undefined) return { ok: false, motiv: 'data_lipsa' }
  const d = dataTranzactiei(dBrut)
  if (d.neinteleasa) return { ok: false, motiv: 'data_neinteleasa' }
  if (d.inexistenta) return { ok: false, motiv: 'ora_inexistenta' }
  const zi = ziBucuresti(d.ms)
  if (zi < plusZile(fereastra.deLa, -1) || zi > plusZile(fereastra.panaLa, 1)) return { ok: false, motiv: 'in_afara_ferestrei' }
  const l = numarStrict(camp(rand, 'litri'))
  if (l.lipsa) return { ok: false, motiv: 'litri_lipsa' }
  if (l.neinteles) return { ok: false, motiv: 'numar_neinteles' }
  if (!(l.n > 0)) return { ok: false, motiv: 'litri_nepozitivi' } // posibil storno: îl vede omul
  const val = numarStrict(camp(rand, 'valoare'))
  const km = numarStrict(camp(rand, 'km'))
  if (val.neinteles || km.neinteles) return { ok: false, motiv: 'numar_neinteles' }
  const device = text(camp(rand, 'device_code'))
  const eticheta = text(camp(rand, 'eticheta_vehicul'))
  if (!device && !eticheta) return { ok: false, motiv: 'fara_card_vehicul' }
  const statie = text(camp(rand, 'statie'))
  const litri = Math.round(l.n * 100) / 100
  const la = new Date(d.ms).toISOString()
  return {
    ok: true,
    tranzactie: {
      tranzactie_ref: text(camp(rand, 'tranzactie_ref')),
      tranzactie_la: la,
      ora_ambigua: d.ambigua === true,
      data_alimentare: zi,
      device_code: device,
      eticheta_vehicul: eticheta,
      statie,
      produs: text(camp(rand, 'produs')),
      litri,
      valoare: val.lipsa ? null : Math.round(val.n * 100) / 100,
      km: km.lipsa || !(km.n > 0) ? null : Math.round(km.n),
      amprenta: await sha256Hex([device ?? '', la, litri.toFixed(2), statie ?? ''].join('|')),
      continut: rand,
      continut_hash: await sha256Hex(canonic(rand)),
    },
  }
}

// Tot lotul: nimic nu dispare tacit — fiecare rând ajunge în `valide` sau în `invalide` (cu poziția și motivul).
// `aparitie` = a câta tranzacție cu aceeași amprentă în aceeași zi, în ordinea răspunsului: cheie de stocare și indiciu pentru om, NU identitate.
export async function normalizeazaLot(randuri, fereastra) {
  const valide = [], invalide = [], numar = new Map()
  for (let i = 0; i < randuri.length; i++) {
    const r = await normalizeazaRand(randuri[i], fereastra)
    if (!r.ok) { invalide.push({ index: i, motiv: r.motiv, continut: randuri[i] ?? null }); continue }
    const cheie = r.tranzactie.data_alimentare + '|' + r.tranzactie.amprenta
    const n = (numar.get(cheie) ?? 0) + 1
    numar.set(cheie, n)
    valide.push({ ...r.tranzactie, aparitie: n })
  }
  return { valide, invalide, complet: invalide.length === 0 }
}

// Pentru proba `?dry=1`: doar numărul de rânduri și numele de câmpuri cu formă sigură; restul se numără, nu se afișează. Nicio valoare.
export function formaRaspunsului(randuri) {
  const nume = new Set()
  let ascunse = 0
  for (const r of randuri) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) continue
    for (const k of Object.keys(r)) { if (/^[A-Za-z0-9_]{1,40}$/.test(k)) nume.add(k); else ascunse++ }
  }
  return { nr_randuri: randuri.length, campuri: [...nume].sort(), nr_campuri_cu_nume_nesigur: ascunse }
}
