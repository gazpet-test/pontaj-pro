// ════════════════════════════════════════════════════════════════
// ctcGenerareIzolatie.js — logica PURĂ a generatorului „PV verificare izolație” (defectoscop cu scânteie) din ERP, pe tronson.
// Al treilea tip din mecanismul „⚙ Din ERP” al cărții CTC (după „Tabel execuție suduri” și „Buletin VT”, ctcGenerareSudura.js): aceeași ciornă nesemnată,
// același CAS pe poziție (ataseazaCiorna). Fără React și fără Supabase: testată cu vitest (ctcGenerareIzolatie.test.js).
//   * sursa: țevile din pachetele de lansare ale tronsonului (executie_tevi prin executie_pachete_lansare) — tip_rand, dimensiune, lungime_m;
//   * TOATE regulile de împărțire și textele fixe stau în CONFIG_IZOLATIE (parametri, nu cifre în cod; testele le schimbă);
//   * lungimile se adună în MILIMETRI întregi (lungime_m are 3 zecimale): suma și restul sunt exacte, fără erori de virgulă mobilă; afișarea are 2 zecimale,
//     iar un rest cu milimetri care nu încap în 2 zecimale se afișează cu 3 și se spune în rezumat (nu se rotunjește tăcut, L12 / L18);
//   * nimic inventat (L18): diametrul nominal (Dn) vine doar din tabelul standard DN ↔ diametru exterior; un diametru necunoscut = celulă goală + avertisment.
// ════════════════════════════════════════════════════════════════

export const TIP_IZOLATIE = 'pv_izolatie'

// Parametrii impliciți (textele exacte din modelul CTC). Aparatele: perioadele de valabilitate ale certificatelor de etalonare (ISO, inclusiv capetele);
// la o dată aflată în două perioade (ziua de graniță) se ia PRIMUL aparat din listă (cel vechi) — regula CTC.
export const CONFIG_IZOLATIE = Object.freeze({
  pasLungimeM: 500,
  suduriPeCurba: 2,
  imparteToateGrosimile: true,   // regula CTC 12.12.2026: și celelalte grosimi de țeavă se împart la pasLungimeM (false = un PV cu lungimea totală)
  tipIzolatie: 'izolație executată în stație tip B3 conform ISO 21809-1',
  uniformitate: 'F.BUNĂ',
  aspect: 'CORESPUNDE',
  tensiuneKv: 25,
  norme: '417/2022, SR-EN ISO 21809-1',
  codFormular: 'MP – 002 – F1',   // codul formularului din antetul modelului CTC
  concluzie: 'la verificarea cu defectoscopul cu scântei izolația a corespuns , se poate trece la execuția protecției mecanice în stație',
  aparate: Object.freeze([
    Object.freeze({ denumire: 'Isotest 4S Plus', serie: '44423', deLa: '2024-10-12', panaLa: '2026-11-23' }),
    Object.freeze({ denumire: 'Isotest 4S plus', serie: '43790', deLa: '2026-11-23', panaLa: '2028-11-30' }),
  ]),
  // diametrul exterior (mm, ca text normalizat) → DN (SR EN 10220 / ISO 6708); ce nu e aici rămâne gol
  dnDupaDiametru: Object.freeze({
    '60,3': 50, '76,1': 65, '88,9': 80, '114,3': 100, '168,3': 150, '219,1': 200, '273': 250, '323,9': 300, '355,6': 350, '406,4': 400,
    '457': 450, '508': 500, '559': 550, '610': 600, '711': 700, '762': 750, '813': 800, '914': 900, '1016': 1000, '1067': 1050, '1219': 1200,
  }),
})

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const fara = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// ── 1. poziția din carte ──
// „PV verificare izolatie (defectoscop cu scanteie)”: un proces-verbal + izolație + verificare / control / defectoscop. Potrivire pe denumire (fără id-uri).
const RE_PV = /\b(?:pv|pvv|proces(?:ul)?[ -]?verbal)\b/
const RE_IZOLATIE = /\bizolati(?:e|ei|a)\b/
const RE_VERIFICARE = /\b(?:verificar\w*|control\w*|defectoscop\w*)\b/
export function estePozitieIzolatie(denumire) {
  const n = fara(denumire)
  return RE_PV.test(n) && RE_IZOLATIE.test(n) && RE_VERIFICARE.test(n)
}

// ── 2. numere ──
// "7,1" / "7.10" / "8.00" → { mm: număr, text: '7,1' / '8' } (zerourile de la coadă scoase, virgulă RO); invalid → null
export function numarDim(s) {
  const t = txt(s).replace(',', '.')
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(t)) return null
  const [i, z = ''] = t.split('.')
  const zec = z.replace(/0+$/, '')
  const intreg = i.replace(/^0+(?=\d)/, '')
  return { valoare: Number(t), text: zec ? `${intreg},${zec}` : intreg }
}
// textul „dimensiune” al rândului: "610X7.1", "610.00X8.00 15 grade", "610 X 10", "610X7,1" → { diametru, grosime } (texte normalizate) sau null
export function citesteDimensiune(s) {
  const m = txt(s).match(/^([0-9]+(?:[.,][0-9]+)?)\s*[xX×]\s*([0-9]+(?:[.,][0-9]+)?)(?=\s|$)/)
  if (!m) return null
  const d = numarDim(m[1]), g = numarDim(m[2])
  if (!d || !g || !(d.valoare > 0) || !(g.valoare > 0)) return null
  return { diametru: d.text, grosime: g.text, grosimeMm: g.valoare }
}
// Unghiul curbei din textul dimensiunii („610.00X8.00 15 grade”, „610X8 22,5°”) — O SINGURĂ definiție (L19), folosită de PV izolație și PVRC curbe.
// Ancorat: numărul e un token separat, ca „1015 grade” să nu dea „15” (L13); forma canonică „15”, „15.0”, „15,00” → „15”; „22.5” → „22,5”.
export function unghiDin(dimensiune) {
  const m = txt(dimensiune).match(/(?:^|\s)(\d{1,3}(?:[.,]\d+)?)\s*(?:grade|grad|°)(?=\s|$|[.,;)])/i)
  if (!m) return null
  const u = Number(m[1].replace(',', '.'))
  if (!(u > 0 && u <= 180)) return null
  return String(u).replace('.', ',')
}
// Un rând importat ca „curbă” care NU e curbă (decizia owner-ului 12.12.2026, varianta B1, fără schimbare de date): accesoriile din schemă (îmbinare
// electroizolantă, robinet / ANSI, flanșă, teu, reducție) sau orice „curbă” fără unghi recognoscibil în dimensiune (toate curbele reale de pe Lot 1 au
// unghiul scris). Se sar în PV-uri și se listează separat în avertismente — nu dispar tăcut (L12).
const RE_ACCESORIU = /\b(?:imbinare|electroizol\w*|robinet\w*|ansi\s*\d*|flans\w*|teu|teuri|reductie|reductii|reductia)\b/
export function eAccesoriu(tip) { return RE_ACCESORIU.test(fara(tip)) }
export function nuECurba(r) {
  if (!r || r.tip_rand !== 'curba') return false
  return eAccesoriu(r.tip) || unghiDin(r.dimensiune) == null
}
export function descriereAccesorii(lista) {
  const n = lista.length
  // toate rândurile, fără tăiere (L12): avertismentul e singurul loc unde se văd
  const det = lista.map(r => `${txt(r.sudura_cod) || 'rând ' + (r.id ?? '?')} (${[txt(r.tip), txt(r.dimensiune)].filter(Boolean).join(', ') || 'fără detalii'})`)
  return `${n} rânduri de tip „curbă” nu sunt curbe (accesorii sau fără unghi): ${det.join('; ')} — nu intră în PV-ul de curbe.`
}

// lungime_m (numeric din PostgREST: număr sau text) → milimetri întregi; mai mult de 3 zecimale / negativ / gol → null
export function lungimeMm(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null
    const mm = Math.round(v * 1000)
    return Math.abs(mm - v * 1000) < 1e-6 ? mm : null
  }
  const t = txt(v)
  const m = t.match(/^([0-9]+)(?:\.([0-9]{1,3}))?$/)
  if (!m) return null
  return Number(m[1]) * 1000 + Number((m[2] || '').padEnd(3, '0'))
}
// milimetri → text RO cu 2 zecimale (3 dacă există milimetri care nu încap în 2 — nu se rotunjește), fără separator de mii: 413050 → "413,05"
export function afisMetri(mm) {
  const m = Math.floor(mm / 1000), r = mm % 1000
  return r % 10 === 0 ? `${m},${String(r / 10).padStart(2, '0')}` : `${m},${String(r).padStart(3, '0')}`
}
const cmpGrosime = (a, b) => a.grosimeMm - b.grosimeMm

// ── 3. ordinea rândurilor pe tronson: pachetele după km de început (fără km la urmă), apoi id; rândurile după poziția în pachet, apoi id ──
export function ordoneazaRanduri(pachete, tevi) {
  const pk = new Map((pachete || []).map(p => [p.id, p]))
  const kmP = (p) => (p && Number.isFinite(Number(p.km_start_m)) && p.km_start_m !== null && p.km_start_m !== '' ? Number(p.km_start_m) : Infinity)
  return (tevi || []).filter(t => pk.has(t.pachet_id)).slice().sort((a, b) => {
    const pa = pk.get(a.pachet_id), pb = pk.get(b.pachet_id)
    return (kmP(pa) - kmP(pb)) || (pa.id - pb.id) || ((a.poz_in_pachet ?? Infinity) - (b.poz_in_pachet ?? Infinity)) || (a.id - b.id)
  })
}

// ── 4. alegerea aparatului după data lansării (prima / ultima, ISO AAAA-LL-ZZ, completate de om; opționale) ──
const ISO = /^\d{4}-\d{2}-\d{2}$/
// dată calendaristică reală (nu doar formatul): 2026-02-30 = invalidă; fără new Date pe text local (L17), doar aritmetică UTC
const dataValida = (d) => {
  if (!ISO.test(d)) return false
  const [a, l, z] = d.split('-').map(Number)
  const t = new Date(Date.UTC(a, l - 1, z))
  return t.getUTCFullYear() === a && t.getUTCMonth() === l - 1 && t.getUTCDate() === z
}
const aparatPeData = (aparate, d) => aparate.find(a => a.deLa <= d && d <= a.panaLa) || null
export function alegeAparat(aparate, { prima, ultima } = {}) {
  const lista = Array.isArray(aparate) ? aparate : []
  const date = [prima, ultima].map(txt).filter(Boolean)
  for (const d of date) if (!dataValida(d)) return { aparat: null, motiv: `data „${d}” nu e validă (AAAA-LL-ZZ)`, avertisment: true }
  if (!date.length) return lista.length
    ? { aparat: lista[0], motiv: 'aparat ales implicit: verifică data lansării', avertisment: true }
    : { aparat: null, motiv: 'nu e configurat niciun aparat', avertisment: true }
  if (date.length === 2 && date[0] > date[1]) return { aparat: null, motiv: 'prima dată a lansării e după ultima', avertisment: true }
  const gasite = date.map(d => aparatPeData(lista, d))
  if (gasite.some(a => !a)) return { aparat: null, motiv: 'data lansării nu e în perioada de valabilitate a niciunui aparat: rubrica rămâne goală', avertisment: true }
  if (gasite.length === 2 && gasite[0] !== gasite[1]) {
    return { aparat: gasite[0], motiv: `lansarea trece de la ${gasite[0].serie} la ${gasite[1].serie}: s-a luat aparatul primei date, verifică`, avertisment: true }
  }
  return { aparat: gasite[0], motiv: `după data lansării (în valabilitatea seriei ${gasite[0].serie})`, avertisment: false }
}

// ── 5. împărțirea în PV-uri ──
/**
 * @param {Array} randuri executie_tevi ale tronsonului (ordonate cu ordoneazaRanduri): { tip_rand, dimensiune, lungime_m, ... }
 * @param {object} cfg CONFIG_IZOLATIE (sau o variantă)
 * @returns {{ pv: Array, totaluri: Array, curbe: number, liniei: object|null, avertismente: string[], gol: boolean }}
 *   pv[i] = { fel: 'linie'|'grosime'|'curbe', diametru, grosimi:[text], lungimeMm?, bucati?, dn }
 */
export function imparteInPv(randuri, cfg = CONFIG_IZOLATIE) {
  const pas = Math.round(Number(cfg.pasLungimeM) * 1000)
  const sudCurba = Number(cfg.suduriPeCurba)
  if (!(pas > 0)) throw new Error('pasLungimeM trebuie să fie pozitiv')
  if (!Number.isInteger(sudCurba) || sudCurba < 1) throw new Error('suduriPeCurba trebuie să fie un întreg pozitiv')
  const av = []
  const peGrosime = new Map()   // grosime text → { grosime, grosimeMm, mm, bucati, diametre:Set }
  const curbe = { n: 0, grosimi: new Map(), diametre: new Set(), faraDim: 0 }
  let faraLungime = 0, faraDim = 0, altTip = 0
  const accesorii = []
  for (const r of randuri || []) {
    const fel = r?.tip_rand == null ? 'teava' : txt(r.tip_rand)
    const dim = citesteDimensiune(r?.dimensiune)
    if (fel === 'curba' && nuECurba(r)) { accesorii.push(r); continue }
    if (fel === 'curba') {
      curbe.n++
      if (dim) { curbe.grosimi.set(dim.grosime, dim); curbe.diametre.add(dim.diametru) } else curbe.faraDim++
      continue
    }
    if (fel !== 'teava') { altTip++; continue }
    const mm = lungimeMm(r?.lungime_m)
    // cele două lipsuri se numără independent (un rând le poate avea pe amândouă, L12)
    if (!dim) faraDim++
    if (mm == null || mm === 0) faraLungime++
    if (!dim || mm == null || mm === 0) continue
    if (!peGrosime.has(dim.grosime)) peGrosime.set(dim.grosime, { grosime: dim.grosime, grosimeMm: dim.grosimeMm, mm: 0, bucati: 0, diametre: new Set() })
    const g = peGrosime.get(dim.grosime)
    g.mm += mm; g.bucati++; g.diametre.add(dim.diametru)
  }
  if (faraLungime) av.push(`${faraLungime} țevi fără lungime în ERP nu intră în sumă.`)
  if (faraDim) av.push(`${faraDim} țevi au dimensiunea necitibilă (nu se știe grosimea): nu intră în niciun PV.`)
  if (curbe.faraDim) av.push(`${curbe.faraDim} curbe au dimensiunea necitibilă: se numără la bucăți, dar grosimea lor nu apare.`)
  if (altTip) av.push(`${altTip} rânduri din pachete nu sunt nici țeavă, nici curbă: nu intră.`)
  if (accesorii.length) av.push(descriereAccesorii(accesorii))

  // țeava de linie = grosimea cu lungimea totală cea mai mare (egalitate: grosimea mai mică)
  const grupe = [...peGrosime.values()]
  const liniei = grupe.slice().sort((a, b) => (b.mm - a.mm) || cmpGrosime(a, b))[0] || null
  const dnDin = (diametre) => {
    if (diametre.size !== 1) return null
    const d = [...diametre][0]
    return cfg.dnDupaDiametru?.[d] ?? null
  }
  const diamUnic = (diametre) => (diametre.size === 1 ? [...diametre][0] : null)
  const pv = []
  if (liniei) {
    const baza = { diametru: diamUnic(liniei.diametre), grosimi: [liniei.grosime], dn: dnDin(liniei.diametre) }
    let rest = liniei.mm
    while (rest > 0) { const l = Math.min(pas, rest); pv.push({ fel: 'linie', ...baza, lungimeMm: l }); rest -= l }
  }
  for (const g of grupe.filter(x => x !== liniei).sort(cmpGrosime)) {
    const baza = { fel: 'grosime', diametru: diamUnic(g.diametre), grosimi: [g.grosime], dn: dnDin(g.diametre) }
    if (cfg.imparteToateGrosimile === false) { pv.push({ ...baza, lungimeMm: g.mm }); continue }
    let rest = g.mm
    while (rest > 0) { const l = Math.min(pas, rest); pv.push({ ...baza, lungimeMm: l }); rest -= l }
  }
  if (curbe.n) {
    const gr = [...curbe.grosimi.values()].sort(cmpGrosime).map(x => x.grosime)
    pv.push({ fel: 'curbe', diametru: diamUnic(curbe.diametre), grosimi: gr, dn: dnDin(curbe.diametre), bucati: curbe.n * sudCurba })
  }
  for (const g of grupe) if (g.diametre.size > 1) av.push(`Țeava de ${g.grosime} mm are mai multe diametre (${[...g.diametre].join(', ')}): diametrul rămâne gol pe PV.`)
  if (curbe.diametre.size > 1) av.push(`Curbele au mai multe diametre (${[...curbe.diametre].join(', ')}): diametrul rămâne gol pe PV-ul de curbe.`)
  const faraDn = pv.filter(p => p.diametru && p.dn == null)
  if (faraDn.length) av.push(`Diametrul nominal (Dn) nu se poate citi pentru diametrul ${[...new Set(faraDn.map(p => p.diametru))].join(', ')} mm: rubrica rămâne goală.`)
  const cuMm = pv.filter(p => p.lungimeMm != null && p.lungimeMm % 10 !== 0)
  if (cuMm.length) av.push(`${cuMm.length} PV-uri au lungimea cu milimetri (3 zecimale): se afișează exact, fără rotunjire.`)
  return {
    pv,
    totaluri: grupe.slice().sort(cmpGrosime).map(g => ({ grosime: g.grosime, mm: g.mm, bucati: g.bucati, liniei: g === liniei })),
    curbe: curbe.n,
    liniei: liniei ? { grosime: liniei.grosime, mm: liniei.mm } : null,
    avertismente: av,
    gol: pv.length === 0,
  }
}

// ── 6. textele unui PV (pentru PDF și pentru lista din rezumat) ──
export function dimensiuneText(p) {
  const dn = p.dn != null ? `Dn${p.dn}` : ''
  const gr = p.grosimi.join(' / ')
  const ext = p.diametru ? `${p.diametru} x ${gr}mm` : (gr ? `${gr}mm` : '')
  return [dn, ext ? `( ${ext})` : ''].filter(Boolean).join(' ')
}
// pe PV: metri întregi fără zecimale („500m”, ca modelul CTC), altfel exact („413,05m”)
export function lungimeText(p) {
  if (p.fel === 'curbe') return `${p.bucati} buc`
  return p.lungimeMm % 1000 === 0 ? `${p.lungimeMm / 1000}m` : `${afisMetri(p.lungimeMm)}m`
}
// contextul: { tronsonNr, aparat } → un obiect cu rândurile PV-ului, în ordinea modelului
export function textePv(p, { tronsonNr, aparat }, cfg = CONFIG_IZOLATIE) {
  const dim = dimensiuneText(p)
  return {
    titlu: 'PROCES VERBAL DE VERIFICARE A IZOLAȚIEI',
    subtitlu: `LA ȚEAVA  ${dim}${tronsonNr ? ` -TRONSON ${tronsonNr}` : ''}`,
    dimensiuni: dim,
    lungime: lungimeText(p),
    tipIzolatie: cfg.tipIzolatie,
    uniformitate: cfg.uniformitate,
    aspect: cfg.aspect,
    aparat: aparat ? aparat.denumire : '',
    serie: aparat ? aparat.serie : '',
    tensiuneKv: String(cfg.tensiuneKv),
    norme: cfg.norme,
    concluzie: cfg.concluzie,
  }
}

// numărul de tronson tipărit: din codul tronsonului („T3” → 3, „TR 12” → 12); altfel codul ca atare
export function tronsonDinCod(cod) {
  const t = txt(cod)
  const m = fara(t).match(/^(?:t|tr|tronson(?:ul)?)\.?\s*([0-9]{1,3})$/)
  return m ? String(Number(m[1])) : t
}

// ── 7. rezumatul înainte de generare ──
export function rezumatIzolatie(imp, { aparatAles, pachete } = {}) {
  const av = [...imp.avertismente]
  const drafturi = (pachete || []).filter(p => txt(p.status) === 'draft').length
  if (drafturi) av.push(`${drafturi} pachete de lansare sunt încă în stare „draft”: țevile lor intră în calcul.`)
  if (aparatAles?.avertisment) av.push(`Aparat: ${aparatAles.motiv}.`)
  return {
    nrPv: imp.pv.length,
    lista: imp.pv.map(p => ({ fel: p.fel, dimensiune: dimensiuneText(p), lungime: lungimeText(p) })),
    totaluri: imp.totaluri.map(t => ({ grosime: t.grosime, lungime: `${afisMetri(t.mm)} m`, bucati: t.bucati, liniei: t.liniei })),
    curbe: imp.curbe,
    aparat: aparatAles?.aparat ? `${aparatAles.aparat.denumire}, seria ${aparatAles.aparat.serie}` : '—',
    motivAparat: aparatAles?.motiv || '',
    avertismente: av,
    gol: imp.gol,
  }
}
