// Ieșirea generatorului (spec §5.2) — schema JSON a uneltei `preda_grafic` + validarea STRICTĂ a ce întoarce modelul (L21 / L12):
//   - nimic liber: chei necunoscute = refuz; câmp obligatoriu = text nevid după trim; peste limită = refuz (nu se taie cu slice);
//   - un singur element invalid face TOATĂ ieșirea invalidă (nu se aruncă tăcut o activitate sau o legătură: graficul ar ieși incomplet fără să se vadă — L12);
//     generatorul primește lista erorilor și are încă o încercare (generator.mjs);
//   - semantica (cicluri, părinți, articole, termen, capacitate) e a motorului (src/graficMotor), nu a acestui fișier.
// Două forme: { tip: 'intrebari', intrebari: [...] } — se oprește și întreabă (§5.3), fără activități; { tip: 'grafic', activitati, legaturi, termen?, note? }.
import { CATEGORII, TIPURI_LEGATURA } from '../../src/graficMotor/index.js'

export const TIPURI_RASPUNS = ['numar', 'data', 'alegere', 'text']
export const UNDE_SE_SALVEAZA = ['norma', 'parametru', 'repartizare_subcontractant', 'cantitati', 'cerinta', 'grafic']
export const TIPURI_TERMEN = ['data', 'luni', 'zile_calendaristice', 'zile_lucratoare']
export const RE_CHEIE = /^[a-z0-9][a-z0-9_.:-]{2,119}$/
export const RE_COD = /^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/
export const LIMITE = Object.freeze({ intrebari: 60, activitati: 3000, legaturi: 10000, note: 200, articole: 5, utilaje: 20, activitatiIntrebare: 200, optiuni: 20 })

const s = (max, min = 1) => ({ type: 'string', minLength: min, maxLength: max })
// schema uneltei (forma pe care o vede modelul; validarea de mai jos e cea care decide)
export const SCHEMA_PREDARE = {
  type: 'object', additionalProperties: false, required: ['tip'],
  properties: {
    tip: { type: 'string', enum: ['grafic', 'intrebari'] },
    intrebari: { type: 'array', maxItems: LIMITE.intrebari, items: {
      type: 'object', additionalProperties: false, required: ['cheie', 'ce_lipseste', 'de_ce', 'tip_raspuns', 'unde_se_salveaza', 'blocanta'],
      properties: {
        cheie: { type: 'string', pattern: RE_CHEIE.source }, ce_lipseste: s(2000), de_ce: s(2000), tip_raspuns: { type: 'string', enum: TIPURI_RASPUNS },
        unitate: s(40), optiuni: { type: 'array', minItems: 2, maxItems: LIMITE.optiuni, items: s(200) }, unde_se_salveaza: { type: 'string', enum: UNDE_SE_SALVEAZA },
        activitati: { type: 'array', maxItems: LIMITE.activitatiIntrebare, items: s(40) }, pe_drum_critic: { type: 'boolean' }, blocanta: { type: 'boolean' },
      } } },
    activitati: { type: 'array', maxItems: LIMITE.activitati, items: {
      type: 'object', additionalProperties: false, required: ['cod', 'denumire'],
      properties: {
        cod: { type: 'string', pattern: RE_COD.source }, parinte: { type: ['string', 'null'] }, rezumat: { type: 'boolean' }, jalon: { type: 'boolean' },
        denumire: s(300), categorie: { type: ['string', 'null'], enum: [...CATEGORII, null] },
        articole_deviz: { type: 'array', maxItems: LIMITE.articole, items: s(60) }, executant: s(120),
        durata_zile_lucratoare: { type: 'integer', minimum: 0, maximum: 2000 }, sursa_durata: s(200), tip_echipa: s(60),
        utilaje: { type: 'array', maxItems: LIMITE.utilaje, items: { anyOf: [s(60), { type: 'object', additionalProperties: false, required: ['tip', 'numar'],
          properties: { tip: s(60), numar: { type: 'integer', minimum: 1, maximum: 100 } } }] } },
      } } },
    legaturi: { type: 'array', maxItems: LIMITE.legaturi, items: {
      type: 'object', additionalProperties: false, required: ['de', 'la', 'tip'],
      properties: { de: s(40), la: s(40), tip: { type: 'string', enum: TIPURI_LEGATURA }, lag_zile: { type: 'integer', minimum: -500, maximum: 500 },
        motiv: s(500), control: { type: 'boolean' } } } },
    termen: { type: 'object', additionalProperties: false, required: ['tip', 'valoare', 'sursa'],
      properties: { tip: { type: 'string', enum: TIPURI_TERMEN }, valoare: { type: ['string', 'integer'] }, numara_ziua_start: { type: 'boolean' }, sursa: s(300) } },
    note: { type: 'array', maxItems: LIMITE.note, items: { type: 'object', additionalProperties: false, required: ['decizie', 'sursa'],
      properties: { decizie: s(1000), sursa: s(300) } } },
  },
}

const eObiect = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const textBun = (x, max) => typeof x === 'string' && x.trim().length > 0 && x.length <= max

// ── Generarea pe bucăți (docs/ofertare/GRAFIC_AUTOMAT_PE_BUCATI.md, 12.12.2026) ──
// Identitatea bucăților o dă programul (P01…P99); jaloanele lor (Pkk.START / Pkk.FINAL) le pune tot programul. Cadrul leagă DOAR jaloane și
// activitățile lui (C.*); o bucată predă doar activitățile ei, cu coduri locale, pe care programul le prefixează la asamblare.
export const LIMITE_BUCATI = Object.freeze({ activitatiCadru: 80, legaturiCadru: 500, activitatiBucata: 80, legaturiBucata: 1500, codCadru: 40, codLocal: 36 })
export const RE_ID_BUCATA = /^P\d{2}$/
const RE_COD_REZERVAT = /^(P\d{2}\.|C\.)/
const REZERVATE = new Set(['START', 'FINAL'])

export const SCHEMA_CADRU = {
  type: 'object', additionalProperties: false, required: ['termen', 'activitati', 'legaturi'],
  properties: { termen: SCHEMA_PREDARE.properties.termen,
    activitati: { ...SCHEMA_PREDARE.properties.activitati, maxItems: LIMITE_BUCATI.activitatiCadru },
    legaturi: { ...SCHEMA_PREDARE.properties.legaturi, maxItems: LIMITE_BUCATI.legaturiCadru }, note: SCHEMA_PREDARE.properties.note },
}
export const SCHEMA_BUCATA = {
  type: 'object', additionalProperties: false, required: ['activitati'],
  properties: { activitati: { ...SCHEMA_PREDARE.properties.activitati, maxItems: LIMITE_BUCATI.activitatiBucata },
    legaturi: { ...SCHEMA_PREDARE.properties.legaturi, maxItems: LIMITE_BUCATI.legaturiBucata } },
}
// preda_grafic în conversațiile pe bucăți primește DOAR întrebări (cadrul și bucata au uneltele lor)
export const SCHEMA_INTREBARI = { ...SCHEMA_PREDARE, required: ['tip', 'intrebari'],
  properties: { tip: { type: 'string', enum: ['intrebari'] }, intrebari: SCHEMA_PREDARE.properties.intrebari } }

// jaloanele unei bucăți, puse de program (durată 0, fără articole)
export function jaloaneBucata(id, eticheta = '') {
  const e = eticheta ? ` ${eticheta}`.slice(0, 250) : ''
  return [{ cod: `${id}.START`, denumire: `Început${e}`, jalon: true, categorie: 'jalon', executant: 'Gazpet', durata_zile_lucratoare: 0 },
    { cod: `${id}.FINAL`, denumire: `Sfârșit${e}`, jalon: true, categorie: 'jalon', executant: 'Gazpet', durata_zile_lucratoare: 0 }]
}

// Cicluri (DFS iterativ) într-un graf dat ca listă de muchii [de, la]; → un ciclu găsit (listă de noduri) sau null
export function gasesteCiclu(noduri, muchii) {
  const urm = new Map([...noduri].map(n => [n, []]))
  for (const [a, b] of muchii) if (urm.has(a) && urm.has(b)) urm.get(a).push(b)
  const stare = new Map()   // 1 = pe stivă, 2 = terminat
  for (const start of urm.keys()) {
    if (stare.get(start)) continue
    const stiva = [[start, 0]], drum = [start]
    stare.set(start, 1)
    while (stiva.length) {
      const varf = stiva.at(-1), [n, i] = varf
      const vecini = urm.get(n)
      if (i >= vecini.length) { stare.set(n, 2); stiva.pop(); drum.pop(); continue }
      varf[1]++
      const v = vecini[i]
      if (stare.get(v) === 1) return [...drum.slice(drum.indexOf(v)), v]
      if (!stare.get(v)) { stare.set(v, 1); stiva.push([v, 0]); drum.push(v) }
    }
  }
  return null
}
// nodurile care NU au drum spre `tinta` (pe muchiile date)
export function faraDrumSpre(noduri, muchii, tinta) {
  const inapoi = new Map([...noduri].map(n => [n, []]))
  for (const [a, b] of muchii) if (inapoi.has(a) && inapoi.has(b)) inapoi.get(b).push(a)
  const vazut = new Set([tinta]), coada = [tinta]
  while (coada.length) for (const p of inapoi.get(coada.shift()) || []) if (!vazut.has(p)) { vazut.add(p); coada.push(p) }
  return [...noduri].filter(n => !vazut.has(n))
}

// Regulile motorului care se pot verifica pe o singură predare (aceleași ca src/graficMotor/verificari.js; motorul rămâne autoritatea):
// greșeala se corectează în aceeași conversație, nu printr-o regenerare întreagă. `executie` = dacă execuția (cu articol) e permisă aici.
function reguliActivitati(activitati, e, { executie }) {
  activitati.forEach((a, i) => {
    if (!eObiect(a) || a.rezumat === true) return
    const u = `activitati[${i}]`
    if (!CATEGORII.includes(a.categorie)) e(`${u}.categorie: obligatorie (${CATEGORII.join(' / ')})`)
    if (!textBun(a.executant, 120)) e(`${u}.executant: obligatoriu („Gazpet”, subcontractantul din parametri, „laborator” / „beneficiar”)`)
    else if ((a.categorie === 'jalon') !== (a.jalon === true)) e(`${u}: categoria „jalon” doar la jaloane (jalon: true), și invers`)
    if (a.jalon === true && a.durata_zile_lucratoare !== 0) e(`${u}: jalonul are durata 0`)
    if (a.jalon !== true && a.durata_zile_lucratoare === 0) e(`${u}: durata 0 doar la jaloane`)
    const art = Array.isArray(a.articole_deviz) ? a.articole_deviz : []
    if (art.length > 1) e(`${u}: o activitate acoperă cel mult un articol (are ${art.length}); împarte-o`)
    if (a.categorie === 'executie' && !executie) e(`${u}: execuția (cu articole de deviz) se detaliază în bucăți, nu în cadru`)
    else if (a.categorie === 'executie' && !art.length) e(`${u}: activitatea de execuție are articolul ei de deviz`)
  })
}

// Cadrul: termen + activitățile generale C.* (cu C.START și C.FINAL) + legăturile care așază bucățile (doar jaloane Pkk.START / Pkk.FINAL și C.*).
export function valideazaCadru(x, idBucati) {
  if (!eObiect(x)) return { ok: false, erori: ['cadrul: obiect obligatoriu'] }
  const erori = []
  const e = m => { if (erori.length < 50) erori.push(m) }
  for (const k of Object.keys(x)) if (!['termen', 'activitati', 'legaturi', 'note'].includes(k)) e(`cadrul: cheie necunoscută „${k}”`)
  if (x.termen === undefined) e('termen: obligatoriu în cadru')
  if (!Array.isArray(x.activitati) || x.activitati.length < 2 || x.activitati.length > LIMITE_BUCATI.activitatiCadru)
    return { ok: false, erori: [...erori, `activitati: listă de 2–${LIMITE_BUCATI.activitatiCadru} elemente (cel puțin C.START și C.FINAL)`] }
  if (!Array.isArray(x.legaturi) || x.legaturi.length > LIMITE_BUCATI.legaturiCadru) return { ok: false, erori: [...erori, `legaturi: listă de cel mult ${LIMITE_BUCATI.legaturiCadru} elemente`] }
  x.activitati.forEach((a, i) => {
    if (!eObiect(a)) return
    const u = `activitati[${i}]`
    if (typeof a.cod === 'string' && (!a.cod.startsWith('C.') || a.cod.length > LIMITE_BUCATI.codCadru)) e(`${u}.cod: în cadru codurile încep cu „C.” și au cel mult ${LIMITE_BUCATI.codCadru} de caractere`)
    if (a.articole_deviz !== undefined) e(`${u}: activitățile cadrului nu au articole de deviz (articolele sunt ale bucăților)`)
    if (a.parinte !== undefined && a.parinte !== null && !(typeof a.parinte === 'string' && a.parinte.startsWith('C.'))) e(`${u}.parinte: doar spre un cod „C.*” al cadrului`)
  })
  reguliActivitati(x.activitati, e, { executie: false })
  for (const cap of ['C.START', 'C.FINAL']) {
    const g = x.activitati.filter(a => eObiect(a) && a.cod === cap)
    if (g.length !== 1) e(`cadrul are nevoie de exact o activitate ${cap}`)
    else if (g[0].jalon !== true || g[0].durata_zile_lucratoare !== 0) e(`${cap}: jalon (jalon: true), durată 0`)
  }
  const jal = idBucati.flatMap(id => jaloaneBucata(id))
  const v = valideazaIesire({ tip: 'grafic', activitati: [...x.activitati, ...jal], legaturi: x.legaturi,
    ...(x.termen === undefined ? {} : { termen: x.termen }), ...(x.note === undefined ? {} : { note: x.note }) })
  if (!v.ok) for (const m of v.erori) e(m)
  if (erori.length) return { ok: false, erori }
  // rețeaua cadrului: jaloanele bucăților legate, fără cicluri, fiecare nod cu drum spre C.FINAL (o bucată = muchia Pkk.START → Pkk.FINAL)
  const leg = x.legaturi.map(l => [l.de, l.la])
  for (const id of idBucati) {
    if (!leg.some(([, la]) => la === `${id}.START`)) e(`${id}.START: are nevoie de cel puțin un predecesor (ce trebuie gata înainte de bucată)`)
    if (!leg.some(([de]) => de === `${id}.FINAL`)) e(`${id}.FINAL: are nevoie de cel puțin un succesor (drumul spre C.FINAL)`)
  }
  const noduri = new Set([...x.activitati.filter(a => a.rezumat !== true).map(a => a.cod), ...jal.map(j => j.cod)])
  const muchii = [...leg, ...idBucati.map(id => [`${id}.START`, `${id}.FINAL`])]
  const ciclu = gasesteCiclu(noduri, muchii)
  if (ciclu) e(`legăturile cadrului se închid în cerc: ${ciclu.join(' → ')}`)
  const izolate = faraDrumSpre(noduri, muchii, 'C.FINAL')
  if (izolate.length) e(`fără drum spre C.FINAL: ${izolate.slice(0, 20).join(', ')}${izolate.length > 20 ? ` (+${izolate.length - 20})` : ''}`)
  return erori.length ? { ok: false, erori } : { ok: true, iesire: x }
}

// O bucată: activitățile ei (coduri locale) + legăturile interne. `articole` = codurile de articol ale bucății (identitatea din intrări).
export function valideazaBucata(x, articole) {
  if (!eObiect(x)) return { ok: false, erori: ['bucata: obiect obligatoriu'] }
  const erori = []
  const e = m => { if (erori.length < 50) erori.push(m) }
  for (const k of Object.keys(x)) if (!['activitati', 'legaturi'].includes(k)) e(`bucata: cheie necunoscută „${k}”`)
  if (!Array.isArray(x.activitati) || x.activitati.length < 1 || x.activitati.length > LIMITE_BUCATI.activitatiBucata)
    return { ok: false, erori: [...erori, `activitati: listă de 1–${LIMITE_BUCATI.activitatiBucata} elemente; cel mult ${LIMITE_BUCATI.activitatiBucata} de activitati pe bucata`] }
  if (x.legaturi !== undefined && (!Array.isArray(x.legaturi) || x.legaturi.length > LIMITE_BUCATI.legaturiBucata)) return { ok: false, erori: [...erori, `legaturi: listă de cel mult ${LIMITE_BUCATI.legaturiBucata} elemente`] }
  const ale = new Set(articole), coduri = new Set(x.activitati.filter(eObiect).map(a => a.cod)), acoperite = new Set()
  x.activitati.forEach((a, i) => {
    if (!eObiect(a)) return
    const u = `activitati[${i}]`
    if (typeof a.cod === 'string' && (a.cod.length > LIMITE_BUCATI.codLocal || RE_COD_REZERVAT.test(a.cod) || REZERVATE.has(a.cod.toUpperCase())))
      e(`${u}.cod: cod local de cel mult ${LIMITE_BUCATI.codLocal} de caractere, care nu începe cu „C.” / „Pkk.” și nu e START / FINAL`)
    if (a.parinte !== undefined && a.parinte !== null && !coduri.has(a.parinte)) e(`${u}.parinte: doar spre o activitate a aceleiași bucăți`)
    for (const c of Array.isArray(a.articole_deviz) ? a.articole_deviz : []) {
      if (ale.has(c)) acoperite.add(c)
      else if (typeof c === 'string') e(`${u}.articole_deviz: „${c.slice(0, 60)}” nu e un articol al acestei bucăți`)
    }
  })
  reguliActivitati(x.activitati, e, { executie: true })
  const v = valideazaIesire({ tip: 'grafic', activitati: x.activitati, ...(x.legaturi === undefined ? {} : { legaturi: x.legaturi }) })
  if (!v.ok) for (const m of v.erori) e(m)
  const lipsa = [...ale].filter(c => !acoperite.has(c))
  if (lipsa.length) e(`articole neacoperite (fiecare articol al bucății apare în articole_deviz la cel puțin o activitate): ${lipsa.slice(0, 30).join(', ')}${lipsa.length > 30 ? ` (+${lipsa.length - 30})` : ''}`)
  if (!x.activitati.some(a => eObiect(a) && a.rezumat !== true)) e('bucata are nevoie de cel puțin o activitate care nu e rezumat')
  if (erori.length) return { ok: false, erori }
  const ciclu = gasesteCiclu(coduri, (x.legaturi || []).map(l => [l.de, l.la]))
  if (ciclu) return { ok: false, erori: [`legăturile bucății se închid în cerc: ${ciclu.join(' → ')}`] }
  return { ok: true, iesire: x }
}

// → { ok: true, iesire } sau { ok: false, erori: [...] } (cel mult 50 de erori, ca mesajul înapoi spre generator să rămână mic)
export function valideazaIesire(x, { bucata = false } = {}) {
  const erori = []
  const e = m => { if (erori.length < 50) erori.push(m) }
  const chei = (o, permise, unde) => { for (const k of Object.keys(o)) if (!permise.includes(k)) e(`${unde}: cheie necunoscută „${k}”`) }
  if (!eObiect(x)) return { ok: false, erori: ['ieșirea nu e un obiect'] }
  chei(x, ['tip', 'intrebari', 'activitati', 'legaturi', 'termen', 'note'], 'ieșire')
  if (x.tip === 'intrebari') {
    for (const k of ['activitati', 'legaturi', 'termen', 'note']) if (x[k] !== undefined) e(`ieșire: „${k}” nu are loc lângă întrebări (spec §5.2: cu întrebări blocante nu se trimit activități la motor)`)
    if (!Array.isArray(x.intrebari) || x.intrebari.length < 1 || x.intrebari.length > LIMITE.intrebari) e(`intrebari: listă de 1–${LIMITE.intrebari} elemente`)
    else {
      const vazute = new Set()
      x.intrebari.forEach((q, i) => {
        const u = `intrebari[${i}]`
        if (!eObiect(q)) return e(`${u}: nu e obiect`)
        chei(q, Object.keys(SCHEMA_PREDARE.properties.intrebari.items.properties), u)
        if (typeof q.cheie !== 'string' || !RE_CHEIE.test(q.cheie)) e(`${u}.cheie: ${RE_CHEIE} (litere mici, cifre, _ . : -)`)
        else if (vazute.has(q.cheie)) e(`${u}.cheie: duplicat „${q.cheie}”`)
        else vazute.add(q.cheie)
        if (!textBun(q.ce_lipseste, 2000)) e(`${u}.ce_lipseste: text nevid ≤ 2000`)
        if (!textBun(q.de_ce, 2000)) e(`${u}.de_ce: text nevid ≤ 2000`)
        if (!TIPURI_RASPUNS.includes(q.tip_raspuns)) e(`${u}.tip_raspuns: ${TIPURI_RASPUNS.join(' / ')}`)
        if ((q.tip_raspuns === 'numar') !== (q.unitate !== undefined)) e(`${u}.unitate: obligatorie la „numar” și doar acolo`)
        else if (q.unitate !== undefined && !textBun(q.unitate, 40)) e(`${u}.unitate: text nevid ≤ 40`)
        if ((q.tip_raspuns === 'alegere') !== (q.optiuni !== undefined)) e(`${u}.optiuni: obligatorii la „alegere” și doar acolo`)
        else if (q.optiuni !== undefined && !(Array.isArray(q.optiuni) && q.optiuni.length >= 2 && q.optiuni.length <= LIMITE.optiuni
                 && q.optiuni.every(o => textBun(o, 200)) && new Set(q.optiuni).size === q.optiuni.length)) e(`${u}.optiuni: 2–${LIMITE.optiuni} texte distincte`)
        if (!UNDE_SE_SALVEAZA.includes(q.unde_se_salveaza)) e(`${u}.unde_se_salveaza: ${UNDE_SE_SALVEAZA.join(' / ')}`)
        // cheile citite direct de motor au tipul fixat (aceeași regulă în BD, w_rezultat / ofertare_grafic_raspunde, L19)
        // gramatica: familia „parametru.data_oi…” = EXACT parametru.data_oi, tip „data”; familia „parametru.echipe. / .utilaje.” = EXACT un tip [a-z0-9_-]{1,60}, „numar”
        const k = String(q.cheie)
        if (/^parametru\.data_oi/.test(k) && (k !== 'parametru.data_oi' || q.tip_raspuns !== 'data')) e(`${u}: familia parametru.data_oi = EXACT cheia parametru.data_oi, tip „data”`)
        if (/^parametru\.(echipe|utilaje)\./.test(k) && (!/^parametru\.(echipe|utilaje)\.[a-z0-9_-]{1,60}$/.test(k) || q.tip_raspuns !== 'numar'))
          e(`${u}: familia parametru.echipe / parametru.utilaje = parametru.<echipe|utilaje>.<tip> (un singur segment), tip „numar”`)
        if (q.activitati !== undefined && !(Array.isArray(q.activitati) && q.activitati.length <= LIMITE.activitatiIntrebare && q.activitati.every(a => textBun(a, 40))))
          e(`${u}.activitati: listă de coduri (≤ ${LIMITE.activitatiIntrebare})`)
        if (q.pe_drum_critic !== undefined && typeof q.pe_drum_critic !== 'boolean') e(`${u}.pe_drum_critic: boolean`)
        if (typeof q.blocanta !== 'boolean') e(`${u}.blocanta: boolean obligatoriu`)
      })
      if (!x.intrebari.some(q => q?.blocanta === true)) e('intrebari: cel puțin o întrebare blocantă (altfel generatorul trebuie să predea graficul)')
    }
  } else if (x.tip === 'grafic') {
    if (x.intrebari !== undefined) e('ieșire: un grafic nu are întrebări (cu date lipsă se predau doar întrebările)')
    const coduri = new Set()
    if (!Array.isArray(x.activitati) || (!bucata && x.activitati.length < 1) || x.activitati.length > LIMITE.activitati) e(`activitati: listă de 1–${LIMITE.activitati} elemente`)
    else x.activitati.forEach((a, i) => {
      const u = `activitati[${i}]`
      if (!eObiect(a)) return e(`${u}: nu e obiect`)
      chei(a, Object.keys(SCHEMA_PREDARE.properties.activitati.items.properties), u)
      if (typeof a.cod !== 'string' || !RE_COD.test(a.cod)) e(`${u}.cod: ${RE_COD}`)
      else if (coduri.has(a.cod)) e(`${u}.cod: duplicat „${a.cod}”`)
      else coduri.add(a.cod)
      if (a.parinte !== undefined && a.parinte !== null && !(typeof a.parinte === 'string' && RE_COD.test(a.parinte))) e(`${u}.parinte: cod sau null`)
      for (const k of ['rezumat', 'jalon']) if (a[k] !== undefined && typeof a[k] !== 'boolean') e(`${u}.${k}: boolean`)
      if (!textBun(a.denumire, 300)) e(`${u}.denumire: text nevid ≤ 300`)
      if (a.categorie !== undefined && a.categorie !== null && !CATEGORII.includes(a.categorie)) e(`${u}.categorie: ${CATEGORII.join(' / ')}`)
      if (a.articole_deviz !== undefined && !(Array.isArray(a.articole_deviz) && a.articole_deviz.length <= LIMITE.articole && a.articole_deviz.every(c => textBun(c, 60))))
        e(`${u}.articole_deviz: listă de coduri (≤ ${LIMITE.articole})`)
      if (a.executant !== undefined && !textBun(a.executant, 120)) e(`${u}.executant: text nevid ≤ 120`)
      if (a.rezumat === true) {
        if (a.durata_zile_lucratoare !== undefined || a.sursa_durata !== undefined) e(`${u}: rezumatul nu are durată / sursă (o calculează motorul)`)
      } else {
        if (!(Number.isInteger(a.durata_zile_lucratoare) && a.durata_zile_lucratoare >= 0 && a.durata_zile_lucratoare <= 2000)) e(`${u}.durata_zile_lucratoare: întreg 0–2000`)
        if (a.sursa_durata !== undefined && !textBun(a.sursa_durata, 200)) e(`${u}.sursa_durata: text nevid ≤ 200`)
      }
      if (a.tip_echipa !== undefined && !textBun(a.tip_echipa, 60)) e(`${u}.tip_echipa: text nevid ≤ 60`)
      if (a.utilaje !== undefined && !(Array.isArray(a.utilaje) && a.utilaje.length <= LIMITE.utilaje && a.utilaje.every(t => textBun(t, 60)
          || (eObiect(t) && Object.keys(t).every(k => k === 'tip' || k === 'numar') && textBun(t.tip, 60) && Number.isInteger(t.numar) && t.numar >= 1 && t.numar <= 100))))
        e(`${u}.utilaje: tipuri sau {tip, numar 1–100}`)
    })
    if (x.legaturi !== undefined && !(Array.isArray(x.legaturi) && x.legaturi.length <= LIMITE.legaturi)) e(`legaturi: listă (≤ ${LIMITE.legaturi})`)
    else (x.legaturi || []).forEach((l, i) => {
      const u = `legaturi[${i}]`
      if (!eObiect(l)) return e(`${u}: nu e obiect`)
      chei(l, ['de', 'la', 'tip', 'lag_zile', 'motiv', 'control'], u)
      for (const k of ['de', 'la']) if (!(typeof l[k] === 'string' && (bucata ? textBun(l[k], 40) : coduri.has(l[k])))) e(`${u}.${k}: cod de activitate existent`)
      if (!TIPURI_LEGATURA.includes(l.tip)) e(`${u}.tip: ${TIPURI_LEGATURA.join(' / ')}`)
      if (l.lag_zile !== undefined && !(Number.isInteger(l.lag_zile) && Math.abs(l.lag_zile) <= 500)) e(`${u}.lag_zile: întreg −500…500`)
      if (l.motiv !== undefined && !textBun(l.motiv, 500)) e(`${u}.motiv: text nevid ≤ 500`)
      if (l.control !== undefined && typeof l.control !== 'boolean') e(`${u}.control: boolean`)
    })
    if (x.termen !== undefined) {
      const t = x.termen
      if (!eObiect(t)) e('termen: obiect')
      else {
        chei(t, ['tip', 'valoare', 'numara_ziua_start', 'sursa'], 'termen')
        if (!TIPURI_TERMEN.includes(t.tip)) e(`termen.tip: ${TIPURI_TERMEN.join(' / ')}`)
        else if (t.tip === 'data' ? !(typeof t.valoare === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.valoare)) : !(Number.isInteger(t.valoare) && t.valoare > 0 && t.valoare <= 5000))
          e('termen.valoare: AAAA-LL-ZZ la „data”, întreg > 0 altfel')
        if (t.numara_ziua_start !== undefined && typeof t.numara_ziua_start !== 'boolean') e('termen.numara_ziua_start: boolean')
        if (!textBun(t.sursa, 300)) e('termen.sursa: text nevid ≤ 300 (documentul / cerința din care vine)')
      }
    }
    if (x.note !== undefined && !(Array.isArray(x.note) && x.note.length <= LIMITE.note && x.note.every(n => eObiect(n) && Object.keys(n).every(k => k === 'decizie' || k === 'sursa')
        && textBun(n.decizie, 1000) && textBun(n.sursa, 300)))) e(`note: listă de {decizie, sursa} (≤ ${LIMITE.note})`)
  } else e('tip: „grafic” sau „intrebari”')
  return erori.length ? { ok: false, erori } : { ok: true, iesire: x }
}
