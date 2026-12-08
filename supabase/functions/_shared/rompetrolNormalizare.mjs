// Normalizarea tranzacțiilor Fill&Go (docs/logistica/ROMPETROL_API.md §5.1, §9, felia R1). Funcții pure, fără rețea și fără BD.
// ATENȚIE — PRESUPUNERI: furnizorul nu documentează câmpurile răspunsului getTransactions. Numele din CORESPONDENTA sunt
// variante plauzibile, NU un contract verificat; se fixează din prima probă reală (§9.1). Testele dovedesc logica, nu compatibilitatea.
// Ce vine de la furnizor e conținut extern: se păstrează ca date, nu se interpretează.
// Regula de bază: nimic nu se ghicește și nimic nu se pierde tacit — ce nu se înțelege exact face rândul „invalid”, cu motiv, pentru om.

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

export const MOTIVE = Object.freeze(['nu_e_obiect', 'campuri_contradictorii', 'camp_neinteles', 'text_prea_lung', 'data_lipsa', 'data_neinteleasa', 'ora_inexistenta',
  'in_afara_ferestrei', 'litri_lipsa', 'numar_neinteles', 'litri_nepozitivi', 'fara_card_vehicul', 'eroare_interna'])

class Respins extends Error { constructor(motiv) { super(motiv); this.motiv = motiv } }
const TEXT_MAX = 200
const gol = v => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

// Valoarea unui câmp intern. Două chei ale aceluiași câmp cu valori diferite = contradicție (nu se alege „prima”).
function camp(rand, nume) {
  const variante = CORESPONDENTA[nume]
  let gasit, are = false
  for (const k of Object.keys(rand)) {
    if (!variante.includes(k.toLowerCase())) continue
    const v = rand[k]
    if (gol(v)) continue
    if (are && v !== gasit) throw new Respins('campuri_contradictorii')
    gasit = v; are = true
  }
  return are ? gasit : undefined
}

// Text: doar text sau număr finit, fără tăiere. Obiecte / liste / boolean = neînțeles; prea lung = respins (nu trunchiat).
function text(v) {
  if (v === undefined) return null
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v)
  if (typeof v !== 'string') throw new Respins('camp_neinteles')
  const s = v.trim()
  if (s.length > TEXT_MAX) throw new Respins('text_prea_lung')
  return s
}

const NUMAR_MAX = 1e9 // peste orice cantitate, valoare sau kilometraj real; ține rotunjirile departe de depășire
// Număr: number finit (în modul cel mult NUMAR_MAX) sau text în formă strictă („123”, „123.45”, „123,45”, cu semn). Orice alt text (separatori de mii, unități) = neînțeles, nu ghicit.
export function numarStrict(v) {
  if (v === undefined) return { lipsa: true }
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= NUMAR_MAX ? { n: v } : { neinteles: true }
  if (typeof v !== 'string') return { neinteles: true }
  const s = v.trim()
  if (!/^-?\d{1,10}([.,]\d{1,6})?$/.test(s)) return { neinteles: true }
  const n = Number(s.replace(',', '.'))
  return Math.abs(n) <= NUMAR_MAX ? { n } : { neinteles: true }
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

// Componente de calendar reale? (fără „30 februarie”, fără ora 25) → milisecunde ca și cum ar fi UTC, altfel null.
function caUtc(an, luna, zi, ora, min, sec, ms) {
  if (an < 2000 || an > 2100 || ora > 23 || min > 59 || sec > 59) return null
  const t = Date.UTC(an, luna - 1, zi, ora, min, sec, ms)
  const d = new Date(t)
  if (d.getUTCFullYear() !== an || d.getUTCMonth() !== luna - 1 || d.getUTCDate() !== zi) return null
  return t
}

// Oră locală a României → instant. Ora inexistentă (primăvara) = eroare; ora care se repetă (toamna) = prima apariție + ambigua: true.
export function localBucuresti(an, luna, zi, ora, min, sec, ms = 0) {
  const tinta = caUtc(an, luna, zi, ora, min, sec, 0)
  if (tinta === null) return { neinteleasa: true }
  const gasite = []
  for (const decalajOre of [3, 2]) { // EEST întâi (mai devreme în timp), apoi EET
    const inst = tinta - decalajOre * 3_600_000
    const p = parti(inst)
    if (p.year === an && p.month === luna && p.day === zi && p.hour === ora && p.minute === min && p.second === sec) gasite.push(inst)
  }
  if (gasite.length === 0) return { inexistenta: true }
  return { ms: gasite[0] + ms, ambigua: gasite.length > 1 }
}

// Fracțiunea de secundă: se păstrează milisecundele; cifre nenule dincolo de milisecunde = neînțeles (nu se rotunjesc două momente într-unul).
function milisecunde(frac) {
  if (frac === undefined) return 0
  if (/[1-9]/.test(frac.slice(3))) return null
  return Number(frac.slice(0, 3).padEnd(3, '0'))
}

// Fusurile reale: de la −12:00 la +14:00.
const decalajReal = (semn, hh, mm) => mm <= 59 && hh * 60 + mm <= (semn === '-' ? 12 : 14) * 60

// Formate acceptate: ISO cu fus (Z / ±hh:mm) = instant; „/Date(ms±hhmm)/” = instant; ISO fără fus și „ZZ.LL.AAAA HH:MM[:SS]” = oră locală a României.
export function dataTranzactiei(v) {
  if (typeof v !== 'string') return { neinteleasa: true }
  const s = v.trim()
  let m = /^\/Date\((\d{12,14})(?:([+-])(\d{2})(\d{2}))?\)\/$/.exec(s)
  if (m) {
    const ms = Number(m[1])
    if (m[2] && !decalajReal(m[2], +m[3], +m[4])) return { neinteleasa: true } // instantul e în ms, dar un decalaj imposibil = rând malformat
    return ms >= Date.UTC(2000, 0, 1) && ms < Date.UTC(2101, 0, 1) ? { ms, ambigua: false } : { neinteleasa: true }
  }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,7}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s)
  if (m) {
    const frac = milisecunde(m[7])
    if (frac === null) return { neinteleasa: true }
    if (!m[8]) return localBucuresti(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0), frac)
    const baza = caUtc(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0), frac)
    if (baza === null) return { neinteleasa: true }
    if (m[8] === 'Z') return { ms: baza, ambigua: false }
    const f = /^([+-])(\d{2}):?(\d{2})$/.exec(m[8])
    const hh = +f[2], mm = +f[3]
    if (!decalajReal(f[1], hh, mm)) return { neinteleasa: true }
    return { ms: baza - (f[1] === '-' ? -1 : 1) * (hh * 60 + mm) * 60_000, ambigua: false }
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
export async function sha256Hex(sir) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sir))
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('')
}

const plusZile = (zi, n) => new Date(Date.parse(zi + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

async function normalizeaza(rand, fereastra) {
  if (rand === null || typeof rand !== 'object' || Array.isArray(rand)) throw new Respins('nu_e_obiect')
  const dBrut = camp(rand, 'tranzactie_la')
  if (dBrut === undefined) throw new Respins('data_lipsa')
  const d = dataTranzactiei(dBrut)
  if (d.neinteleasa) throw new Respins('data_neinteleasa')
  if (d.inexistenta) throw new Respins('ora_inexistenta')
  const zi = ziBucuresti(d.ms)
  if (zi < plusZile(fereastra.deLa, -1) || zi > plusZile(fereastra.panaLa, 1)) throw new Respins('in_afara_ferestrei')
  const l = numarStrict(camp(rand, 'litri'))
  if (l.lipsa) throw new Respins('litri_lipsa')
  if (l.neinteles) throw new Respins('numar_neinteles')
  const litri = Math.round(l.n * 100) / 100
  if (!(litri > 0)) throw new Respins('litri_nepozitivi') // inclusiv posibil storno și cantități care se rotunjesc la 0: le vede omul
  const val = numarStrict(camp(rand, 'valoare'))
  const km = numarStrict(camp(rand, 'km'))
  if (val.neinteles || km.neinteles || (!km.lipsa && km.n < 0)) throw new Respins('numar_neinteles')
  const valoare = val.lipsa ? null : Math.round(val.n * 100) / 100
  const kmR = km.lipsa ? null : Math.round(km.n)
  if (!Number.isFinite(litri) || (valoare !== null && !Number.isFinite(valoare)) || (kmR !== null && !Number.isSafeInteger(kmR))) throw new Respins('numar_neinteles')
  const device = text(camp(rand, 'device_code'))
  const eticheta = text(camp(rand, 'eticheta_vehicul'))
  if (!device && !eticheta) throw new Respins('fara_card_vehicul')
  const statie = text(camp(rand, 'statie'))
  const la = new Date(d.ms).toISOString()
  return {
    tranzactie_ref: text(camp(rand, 'tranzactie_ref')),
    tranzactie_la: la,
    ora_ambigua: d.ambigua === true,
    data_alimentare: zi,
    device_code: device,
    eticheta_vehicul: eticheta,
    statie,
    produs: text(camp(rand, 'produs')),
    litri,
    valoare,
    km: kmR === null || kmR === 0 ? null : kmR, // 0 la pompă = necompletat; zecimalele kilometrajului nu contează (brutul rămâne în `continut`)
    // listă JSON, nu concatenare cu separator: un „|” dintr-un text nu poate face două tranzacții să arate la fel
    amprenta: await sha256Hex(JSON.stringify([device, la, litri.toFixed(2), statie])),
    continut: rand,
    continut_hash: await sha256Hex(canonic(rand)),
  }
}

// Un rând brut → { ok: true, tranzactie } sau { ok: false, motiv }. Nu aruncă niciodată: un rând ciudat nu oprește lotul.
export async function normalizeazaRand(rand, fereastra) {
  try { return { ok: true, tranzactie: await normalizeaza(rand, fereastra) } }
  catch (e) { return { ok: false, motiv: e instanceof Respins ? e.motiv : 'eroare_interna' } }
}

// Tot lotul: fiecare rând ajunge în `valide` sau în `invalide` (cu poziția și motivul).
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
// Forma sigură a unui nume nu garantează că nu e o dată externă: rezultatul probei îl vede doar owner-ul (§12.9).
export function formaRaspunsului(randuri) {
  const nume = new Set()
  let ascunse = 0
  for (const r of randuri) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) continue
    for (const k of Object.keys(r)) { if (/^[A-Za-z0-9_]{1,40}$/.test(k)) nume.add(k); else ascunse++ }
  }
  return { nr_randuri: randuri.length, campuri: [...nume].sort(), nr_campuri_cu_nume_nesigur: ascunse }
}
