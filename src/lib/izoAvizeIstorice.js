// Izometrie — importul avizelor de ieșire scrise pe hârtie (A155, migrarea 20270229f_izometrie_avize_istorice).
// Logica pură a generatorului de lot (CSV-urile previzualizării → rândurile staging-ului) și FORMA CANONICĂ a lotului, a cărei sha256
// o verifică baza (fn_izo_avize_istorice_canonic). Generatorul real (Python, în afara depozitului: datele sunt reale) face exact
// același lucru; paritatea JS / Python / SQL se probează pe supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json (date inventate).
// Fără dependențe; nu e importat de ecrane.

const RE_AVIZ = /^([A-Z][A-Z0-9-]{0,19}) ([0-9]{4,9})$/
const RE_SERIE_AVIZ = /^[A-Z][A-Z0-9-]{0,19}$/
const RE_DATA_RO = /^([0-9]{2})\.([0-9]{2})\.([0-9]{4})$/
const RE_PACHET_CSV = /^([0-9]+)\/tr([0-9]+)\/([a-z_]+)$/
const RE_ID = /^[1-9][0-9]{0,17}$/
// caracterele rezervate formei canonice: separatorul „|”, NULL-ul „~” și orice caracter de control (CR / LF / TAB …)
const RE_INTERZIS = /[|~\u0000-\u001f\u007f]/
const STARI_DEPOZIT = new Set(['sosit', 'receptionat', 'retur'])

export class EroareLot extends Error {}

// eticheta avizului, aceeași formulă ca izo_avize_iesire.nr_complet: „SERIE 0047”, numerele > 9999 întregi
export function etichetaAviz(serie, numar) {
  if (!RE_SERIE_AVIZ.test(serie) || !Number.isInteger(numar) || numar < 1 || numar > 999999999) throw new EroareLot(`aviz invalid: ${serie} ${numar}`)
  const s = String(numar)
  return `${serie} ${s.padStart(Math.max(4, s.length), '0')}`
}

// „SERIE 0047” → { serie, numar }, strict: forma trebuie să fie exact eticheta canonică a numărului (fără spații în plus, fără zerouri în plus)
export function citesteAviz(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ')
  const m = RE_AVIZ.exec(t)
  if (!m) throw new EroareLot(`număr de aviz necitibil: „${text}”`)
  const numar = Number.parseInt(m[2], 10)
  if (etichetaAviz(m[1], numar) !== t) throw new EroareLot(`număr de aviz necanonic: „${text}”`)
  return { serie: m[1], numar, eticheta: t }
}

// „05.11.2026” → „2026-11-05”, doar o dată calendaristică reală (fără Date / fus orar: L17)
export function dataIso(text) {
  const m = RE_DATA_RO.exec(String(text ?? '').trim())
  if (!m) throw new EroareLot(`dată necitibilă: „${text}”`)
  const [zi, luna, an] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const bisect = (an % 4 === 0 && an % 100 !== 0) || an % 400 === 0
  const zile = [31, bisect ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (an < 2000 || luna < 1 || luna > 12 || zi < 1 || zi > zile[luna - 1]) throw new EroareLot(`dată imposibilă: „${text}”`)
  return `${m[3]}-${m[2]}-${m[1]}`
}

// coloana „pachete” a previzualizării („600/tr901/draft;50/tr902/aprobat”) → forma BD („50:902:aprobat;600:901:draft”, după id; „-” = niciunul)
export function pacheteCanonice(text) {
  const t = String(text ?? '').trim()
  if (t === '') return '-'
  const lista = t.split(';').map((x) => {
    const m = RE_PACHET_CSV.exec(x.trim())
    if (!m) throw new EroareLot(`pachet necitibil: „${x}”`)
    return { id: BigInt(m[1]), tronson: m[2], status: m[3] }
  })
  lista.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (let i = 1; i < lista.length; i++) if (lista[i].id === lista[i - 1].id) throw new EroareLot(`pachet dublat: ${lista[i].id}`)
  // „tr<n>” din previzualizare e deja id-ul tronsonului din BD (nu eticheta T<n>)
  return lista.map((p) => `${p.id}:${p.tronson}:${p.status}`).join(';')
}

export const COLOANE_A = ['aviz', 'data', 'tronson', 'tip', 'serie', 'id', 'stare', 'depozit', 'pachete', 'risc']
export const COLOANE_B = ['serie', 'tip', 'id', 'aviz_hartie', 'data_hartie', 'tronson_hartie', 'aviz_erp', 'tronson_erp', 'schimba', 'pachete']

// CSV simplu (RFC 4180: ghilimele, virgulă), antetul pe primul rând; rândurile goale ignorate. Cu `coloane`: antetul trebuie să conțină EXACT
// aceste nume, fiecare o singură dată (Jakarinos r1 P2: o coloană dublată / lipsă ar pierde tacit o valoare, ex. un „risc”)
export function citesteCsv(text, coloane) {
  const randuri = []
  let rand = [], camp = '', gh = false
  const t0 = String(text), s = t0.charCodeAt(0) === 0xfeff ? t0.slice(1) : t0   // BOM-ul UTF-8 al Excel-ului
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (gh) {
      if (c === '"' && s[i + 1] === '"') { camp += '"'; i++ } else if (c === '"') gh = false; else camp += c
    } else if (c === '"') gh = true
    else if (c === ',') { rand.push(camp); camp = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      rand.push(camp); camp = ''
      if (rand.some((x) => x !== '')) randuri.push(rand)
      rand = []
    } else camp += c
  }
  if (gh) throw new EroareLot('CSV: ghilimele neînchise')
  rand.push(camp)
  if (rand.some((x) => x !== '')) randuri.push(rand)
  if (!randuri.length) throw new EroareLot('CSV gol')
  const antet = randuri[0]
  if (new Set(antet).size !== antet.length) throw new EroareLot(`CSV: antet cu coloane dublate (${antet.join(',')})`)
  if (coloane) {
    const lipsa = coloane.filter((c) => !antet.includes(c)), straine = antet.filter((c) => !coloane.includes(c))
    if (lipsa.length || straine.length) throw new EroareLot(`CSV: antetul nu e cel așteptat (lipsă: ${lipsa.join(',') || '-'}; necunoscute: ${straine.join(',') || '-'})`)
  }
  return randuri.slice(1).map((r, k) => {
    if (r.length !== antet.length) throw new EroareLot(`CSV: rândul ${k + 2} are ${r.length} câmpuri, antetul ${antet.length}`)
    return Object.fromEntries(antet.map((a, j) => [a, r[j]]))
  })
}

function curat(text, ce) {
  const t = String(text ?? '').trim()
  if (t === '' || RE_INTERZIS.test(t)) throw new EroareLot(`${ce} gol sau cu caractere rezervate: „${text}”`)
  return t
}
function idBucata(text) {
  const t = String(text ?? '').trim()
  if (!RE_ID.test(t)) throw new EroareLot(`id de bucată invalid: „${text}”`)
  return t
}
function tronsonId(eticheta, cfg) {
  const id = cfg.tronsoane[String(eticheta ?? '').trim()]
  if (id === undefined) throw new EroareLot(`tronson necunoscut: „${eticheta}”`)
  return String(id)
}
function verificaCfg(cfg, tip) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cfg.lotId || '')) throw new EroareLot('lotId: uuid în litere mici')
  if (!RE_ID.test(String(cfg.proiectId))) throw new EroareLot('proiectId invalid')
  curat(cfg.motiv, 'motivul lotului')
  if (String(cfg.motiv).trim().length < 3 || String(cfg.motiv).trim().length > 500) throw new EroareLot('motivul lotului: 3–500 de caractere')
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(cfg.azi || '')) throw new EroareLot('azi: AAAA-LL-ZZ (ziua de azi în București)')
  if (tip === 'A') for (const [s, n] of Object.entries(cfg.contoare || {})) {
    if (!RE_SERIE_AVIZ.test(s) || !Number.isInteger(n) || n < 0) throw new EroareLot(`contor invalid: ${s}=${n}`)
    if (!Number.isInteger(cfg.depozite?.[s])) throw new EroareLot(`seria ${s} fără depozit`)
  }
}

// Lucrarea A: CSV-ul „A_iesiri_lipsa” (aviz,data,tronson,tip,serie,id,stare,depozit,pachete,risc) → lotul A.
// Fail-closed pe tot lotul: un rând cu risc, depozitul altul decât al seriei, numerele cu goluri după contor, un aviz pe două date / tronsoane.
export function genereazaLotA(csvText, cfg) {
  verificaCfg(cfg, 'A')
  const intrare = citesteCsv(csvText, COLOANE_A)
  const randuri = [], vazute = new Set(), perAviz = new Map(), perSerie = new Map()
  intrare.forEach((x, k) => {
    const unde = `rândul ${k + 2}`
    if (String(x.risc ?? '').trim() !== '') throw new EroareLot(`${unde}: risc „${x.risc}” — se rezolvă înainte`)
    const a = citesteAviz(x.aviz), data = dataIso(x.data), id = idBucata(x.id)
    if (vazute.has(id)) throw new EroareLot(`${unde}: bucata ${id} de două ori`)
    vazute.add(id)
    if (!['teava', 'curba'].includes(x.tip)) throw new EroareLot(`${unde}: tip „${x.tip}”`)
    if (!STARI_DEPOZIT.has(x.stare)) throw new EroareLot(`${unde}: stare „${x.stare}” (cere sosit / receptionat / retur)`)
    if (!(a.serie in (cfg.contoare || {}))) throw new EroareLot(`${unde}: seria ${a.serie} fără contor așteptat`)
    if (String(cfg.depozite[a.serie]) !== String(x.depozit).trim()) throw new EroareLot(`${unde}: depozitul ${x.depozit}, seria ${a.serie} cere ${cfg.depozite[a.serie]}`)
    if (data > cfg.azi) throw new EroareLot(`${unde}: data ${data} e în viitor`)
    const tr = tronsonId(x.tronson, cfg)
    const pachete = pacheteCanonice(x.pachete)
    // ca în previzualizare: niciun pachet pe alt tronson decât cel al avizului (baza o reverifică sub lock)
    if (pachete !== '-' && pachete.split(';').some((p) => p.split(':')[1] !== tr)) throw new EroareLot(`${unde}: bucata e într-un pachet de pe alt tronson`)
    const cheie = a.eticheta, prev = perAviz.get(cheie)
    if (prev && (prev.data !== data || prev.tr !== tr)) throw new EroareLot(`${unde}: avizul ${cheie} are două date / tronsoane`)
    perAviz.set(cheie, { data, tr })
    if (!perSerie.has(a.serie)) perSerie.set(a.serie, new Set())
    perSerie.get(a.serie).add(a.numar)
    randuri.push({ bucata_id: id, tip_cod: x.tip, serie: curat(x.serie, 'seria bucății'), stare_asteptata: x.stare, depozit_asteptat: String(x.depozit).trim(),
      tronson_asteptat: null, aviz_asteptat: null, pachete_asteptate: pachete, tronson_nou: tr, aviz_serie: a.serie, aviz_numar: a.numar, aviz_data: data,
      schimba: 'iesire', motiv: `Aviz de hârtie ${a.eticheta} din ${String(x.data).trim()} (ieșire lipsă din ERP)` })
  })
  if (!randuri.length) throw new EroareLot('lotul A e gol')
  const contoare = []
  for (const [serie, asteptat] of Object.entries(cfg.contoare)) {
    const nr = perSerie.get(serie)
    if (!nr) throw new EroareLot(`contorul ${serie} nu are niciun aviz în lot`)
    const max = Math.max(...nr)
    if (Math.min(...nr) !== asteptat + 1 || max - asteptat !== nr.size) throw new EroareLot(`seria ${serie}: numerele nu sunt exact ${asteptat + 1}…${max} (lipsește un aviz sau contorul e altul)`)
    contoare.push({ serie, depozit_id: String(cfg.depozite[serie]), ultim_nr_asteptat: asteptat })
  }
  randuri.forEach((r, i) => { r.ordine = i + 1 })
  return { lot: { id: cfg.lotId, tip: 'A', proiect_id: String(cfg.proiectId), motiv: String(cfg.motiv).trim(), contoare, randuri }, respinse: [] }
}

// Lucrarea B: CSV-ul „B_corectii_iesire” (serie,tip,id,aviz_hartie,data_hartie,tronson_hartie,aviz_erp,tronson_erp,schimba,pachete) → lotul B.
// Rândurile care nu pot intra ACUM ies în „respinse”, cu motivul (decizie umană): pachet ne-ciornă (aprobat / trimis), pachet pe alt tronson
// decât ținta, schimbare de număr neconfirmată de CTC (fără cuAviz se aplică doar tronsonul), nimic de schimbat.
export function genereazaLotB(csvText, cfg) {
  verificaCfg(cfg, 'B')
  const intrare = citesteCsv(csvText, COLOANE_B)
  const randuri = [], respinse = [], vazute = new Set()
  intrare.forEach((x, k) => {
    const unde = `rândul ${k + 2}`
    const id = idBucata(x.id)
    if (vazute.has(id)) throw new EroareLot(`${unde}: bucata ${id} de două ori`)
    vazute.add(id)
    if (!['teava', 'curba'].includes(x.tip)) throw new EroareLot(`${unde}: tip „${x.tip}”`)
    const hartie = citesteAviz(x.aviz_hartie), erp = citesteAviz(x.aviz_erp), data = dataIso(x.data_hartie)
    if (data > cfg.azi) throw new EroareLot(`${unde}: data ${data} e în viitor`)
    const trErp = tronsonId(x.tronson_erp, cfg), trHartie = tronsonId(x.tronson_hartie, cfg)
    const pachete = pacheteCanonice(x.pachete)
    const sch = new Set(String(x.schimba ?? '').trim().split(/\s+/).filter(Boolean))
    if (![...sch].every((s) => s === 'tronson' || s === 'aviz') || !sch.size) throw new EroareLot(`${unde}: „schimba” = „${x.schimba}”`)
    // coloana „schimba” trebuie să bată cu valorile (nu se crede pe cuvânt)
    if (sch.has('tronson') !== (trErp !== trHartie) || sch.has('aviz') !== (hartie.eticheta !== erp.eticheta)) throw new EroareLot(`${unde}: „schimba” nu bate cu valorile`)
    const cuAviz = sch.has('aviz') && cfg.cuAviz === true
    if (sch.has('aviz') && hartie.serie !== erp.serie) throw new EroareLot(`${unde}: seria avizului diferă (${erp.serie} → ${hartie.serie})`)
    const trNou = trHartie, avizNou = cuAviz ? hartie : erp
    const schimba = sch.has('tronson') ? (cuAviz ? 'tronson_aviz' : 'tronson') : (cuAviz ? 'aviz' : null)
    const baza = { ordine_csv: k + 2, bucata_id: id, serie: x.serie }
    if (!schimba) { respinse.push({ ...baza, motiv: 'aviz_neconfirmat_ctc' }); return }
    if (pachete !== '-') {
      const p = pachete.split(';').map((s) => s.split(':'))
      // 20270303a (decizia owner-ului 19.12.2026): un pachet APROBAT e acceptat doar pe tronsonul-țintă al corecturii; orice alt status = respins
      if (p.some(([, tr, st]) => st !== 'draft' && !(st === 'aprobat' && tr === trNou))) { respinse.push({ ...baza, motiv: 'pachet_aprobat' }); return }
      if (p.some(([, tr]) => tr !== trNou)) { respinse.push({ ...baza, motiv: 'pachet_alt_tronson' }); return }
    }
    const ce = schimba === 'tronson' ? 'tronsonul' : schimba === 'aviz' ? 'numărul avizului' : 'tronsonul și numărul avizului'
    randuri.push({ bucata_id: id, tip_cod: x.tip, serie: curat(x.serie, 'seria bucății'), stare_asteptata: 'pe_tronson', depozit_asteptat: null,
      tronson_asteptat: trErp, aviz_asteptat: erp.eticheta, pachete_asteptate: pachete, tronson_nou: trNou, aviz_serie: avizNou.serie,
      aviz_numar: avizNou.numar, aviz_data: data, schimba,
      motiv: `Corecție după avizul de hârtie ${hartie.eticheta} din ${String(x.data_hartie).trim()}: ${ce}` })
  })
  if (!randuri.length) throw new EroareLot('lotul B e gol (toate rândurile respinse)')
  randuri.forEach((r, i) => { r.ordine = i + 1 })
  return { lot: { id: cfg.lotId, tip: 'B', proiect_id: String(cfg.proiectId), motiv: String(cfg.motiv).trim(), contoare: [], randuri }, respinse }
}

// forma canonică (= fn_izo_avize_istorice_canonic): liniile unite cu LF, fără LF final; NULL = „~”; contoarele după serie (octeți)
export function canonic(lot) {
  const nul = (v) => (v === null || v === undefined ? '~' : String(v))
  const linii = [['A155v1', lot.id, lot.tip, lot.proiect_id, lot.motiv].join('|')]
  const cont = [...lot.contoare].sort((a, b) => (a.serie < b.serie ? -1 : a.serie > b.serie ? 1 : 0))
  for (const c of cont) linii.push(['C', c.serie, c.depozit_id, c.ultim_nr_asteptat].map(String).join('|'))
  const rr = [...lot.randuri].sort((a, b) => a.ordine - b.ordine)
  for (const r of rr) {
    linii.push(['R', r.ordine, r.bucata_id, r.tip_cod, r.serie, r.stare_asteptata, nul(r.depozit_asteptat), nul(r.tronson_asteptat), nul(r.aviz_asteptat),
      r.pachete_asteptate, r.tronson_nou, r.aviz_serie, r.aviz_numar, r.aviz_data, r.schimba, r.motiv].map(String).join('|'))
  }
  return linii.join('\n')
}

// SQL-ul de încărcare (o tranzacție; la final baza recalculează sha256 și refuză orice diferență): literali cu ' dublat, fără E'…'
export function sqlIncarcare(lot, sha256) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new EroareLot('sha256 invalid')
  const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)
  const out = ['BEGIN;', `INSERT INTO public.izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES (${q(lot.id)}, ${q(lot.tip)}, ${lot.proiect_id}, ${q(sha256)}, ${q(lot.motiv)});`]
  for (const c of lot.contoare) out.push(`INSERT INTO public.izo_avize_istorice_contoare (lot_id, serie, depozit_id, ultim_nr_asteptat) VALUES (${q(lot.id)}, ${q(c.serie)}, ${c.depozit_id}, ${c.ultim_nr_asteptat});`)
  for (const r of lot.randuri) {
    out.push('INSERT INTO public.izo_avize_istorice_randuri (lot_id, ordine, bucata_id, tip_cod, serie, stare_asteptata, depozit_asteptat, tronson_asteptat, aviz_asteptat, '
      + `pachete_asteptate, tronson_nou, aviz_serie, aviz_numar, aviz_data, schimba, motiv) VALUES (${q(lot.id)}, ${r.ordine}, ${r.bucata_id}, ${q(r.tip_cod)}, ${q(r.serie)}, `
      + `${q(r.stare_asteptata)}, ${r.depozit_asteptat ?? 'NULL'}, ${r.tronson_asteptat ?? 'NULL'}, ${q(r.aviz_asteptat)}, ${q(r.pachete_asteptate)}, ${r.tronson_nou}, `
      + `${q(r.aviz_serie)}, ${r.aviz_numar}, ${q(r.aviz_data)}, ${q(r.schimba)}, ${q(r.motiv)});`)
  }
  out.push(`DO $v$ BEGIN IF encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(${q(lot.id)}), 'UTF8')), 'hex') IS DISTINCT FROM ${q(sha256)} THEN RAISE EXCEPTION 'sha256 diferit: incarcarea se anuleaza'; END IF; END $v$;`)
  out.push('COMMIT;')
  return out.join('\n') + '\n'
}
