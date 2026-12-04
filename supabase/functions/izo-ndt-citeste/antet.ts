// izo-ndt-citeste / antet.ts — antetul buletinelor NDT pe pagini și granițele dintre buletinele dintr-un PDF (funcții pure, fără rețea).
// Sursa regulilor: extractorul de referință scripts/ctc/ndt_import/extrage.py (antet_anexa / metoda_raport / extrage_pdf): o pagină de
// ANEXĂ poartă „Annex no. N to Report no. X / ZZ.LL.AAAA (page a/b)” (număr + dată = identitatea buletinului), o pagină de RAPORT poartă
// metoda în titlu („Phased Array”, „Magnetic particle”). Buletinul = paginile de raport dinaintea primei lui anexe + anexele lui (același
// număr și aceeași dată), până la pagina de raport a buletinului următor.
// Valorile citite sunt DATE (CLAUDE.md pct. 10): servesc doar la propunerea granițelor și la garda „metodă ↔ număr”; omul confirmă tot.
// Forma numărului și maparea metodei au o copie în src/lib/ndtAntet.js (ecranul); paritatea e testată pe cazuri_antet.json (L19).

export const METODE_ERP = ['PM', 'PA-UT', 'UT', 'PT', 'RT', 'VT', 'ALTA'] as const
export type MetodaErp = typeof METODE_ERP[number]

/** Forma canonică a numărului de buletin, pentru COMPARAȚII: fără spații, majuscule, fără zerourile din față ale unui număr („0331” = „331”). */
export function canonNumar(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).toUpperCase().replace(/\s+/g, '')
  if (!s) return null
  return s.replace(/^0+(?=\d)/, '')
}

/**
 * Metoda tipărită ÎNTR-UN CÂMP SCURT (titlul / eticheta metodei citită de AI, sau aleasă de om) → metoda ERP; necunoscut / ambiguu → null.
 * Ordinea contează: PA-UT înaintea lui UT (alternativa lungă întâi, L13); MT (particule magnetice) = PM în ERP.
 */
export function metodaDinCamp(v: unknown): MetodaErp | null {
  if (typeof v !== 'string') return null
  const s = v.toUpperCase().replace(/[\s_.]+/g, ' ').trim()
  if (!s || s.length > 80) return null
  const are = (re: RegExp) => re.test(s)
  const familii = new Set<MetodaErp>()
  if (are(/PHASED ?ARRAY|(?:^|[^A-Z])PA ?-? ?UT(?![A-Z])|(?:^|[^A-Z])PAUT(?![A-Z])/)) familii.add('PA-UT')
  else if (are(/ULTRASUNET|ULTRASONIC|ULTRASON|(?:^|[^A-Z])UT(?![A-Z])/)) familii.add('UT')
  if (are(/PARTICULE ?MAGNETICE|MAGNETIC ?PARTICLE|PULBERI ?MAGNETICE|(?:^|[^A-Z])MT(?![A-Z])|(?:^|[^A-Z])PM(?![A-Z])/)) familii.add('PM')
  if (are(/RADIOGRAF|(?:^|[^A-Z])RT(?![A-Z])/)) familii.add('RT')
  if (are(/PENETRANT|(?:^|[^A-Z])PT(?![A-Z])/)) familii.add('PT')
  if (are(/VIZUAL|VISUAL|(?:^|[^A-Z])VT(?![A-Z])/)) familii.add('VT')
  return familii.size === 1 ? [...familii][0] : null
}

/**
 * Metoda din TEXTUL ÎNTREG al unei pagini de raport: doar cuvintele lungi, neechivoce (ca extrage.py CUV_METODA), nu siglele scurte
 * (o pagină întreagă poate conține „PM” ca oră sau „UT” în alt cuvânt). „Ultrasunete” singur NU decide (UT sau PA-UT) → null.
 */
export function metodaDinPagina(text: string): MetodaErp | null {
  const s = (text || '').toUpperCase()
  const paut = /PHASED\s*ARRAY|(?:^|[^A-Z])PA\s*-\s*UT(?![A-Z])|(?:^|[^A-Z])PAUT(?![A-Z])/.test(s)
  const mt = /PARTICULE\s*MAGNETICE|MAGNETIC\s*PARTICLE|PULBERI\s*MAGNETICE/.test(s)
  return paut && !mt ? 'PA-UT' : mt && !paut ? 'PM' : null
}

// „Annex no. 1 to Report no. 331 / 12.11.2026 (page 1/2)” — aceeași formă ca extrage.py RE_ANEXA (spațiile [ \t] ale textului extras sunt
// normalizate înainte; anul cu 4 cifre; pagina opțională).
const RE_ANEXA = /Annex\s*no\.?\s*\d{1,3}\s*to\s*Report\s*no\.?\s*(\d{1,6})\s*\/\s*(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})(?:\s*\(\s*page\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*\))?/gi

export function dataIsoValida(z: number, l: number, a: number): string | null {
  const d = new Date(Date.UTC(a, l - 1, z))
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== l - 1 || d.getUTCDate() !== z || a < 2000 || a > 2100) return null
  return `${a}-${String(l).padStart(2, '0')}-${String(z).padStart(2, '0')}`
}

// Numărul tipărit pe pagina de RAPORT (review PR #1255 r1 P1: raportul PM 331 + anexa 332 trecea drept „PM 332, text, fără motive”):
// „Report no. 331”, „TESTING REPORT nr. 331”, „Raport de examinare nr. 331”, „Buletin nr: 331”. Cuvântul REPORT / RAPORT / BULETIN, cel mult
// 40 de litere / spații până la NO / NR / NUMBER (cuvinte întregi), apoi numărul (1–6 cifre, întreg). Se caută doar pe paginile fără antet de
// anexă (pe anexă „to Report no.” e identitatea anexei).
const RE_NR_RAPORT = /(?<![A-Z])(?:REPORT|RAPORT(?:UL)?|BULETIN(?:UL)?)(?![A-Z])[A-Z ]{0,40}?(?<![A-Z])(?:NO|NR|NUMBER)(?![A-Z])\s*\.?\s*:?\s*(\d{1,6})(?!\d)/g
/** Numărul raportului din textul paginii: EXACT o valoare distinctă (L11: două numere diferite = 'ambiguu', nu „primul”); niciunul = null. */
export function numarRaport(text: string): string | 'ambiguu' | null {
  const s = (text || '').toUpperCase().replace(/[ \t\f\r\n]+/g, ' ')
  const gasite = new Set<string>()
  for (const m of s.matchAll(RE_NR_RAPORT)) gasite.add(m[1].replace(/^0+(?=\d)/, ''))
  if (gasite.size === 0) return null
  return gasite.size === 1 ? [...gasite][0] : 'ambiguu'
}

export type AntetAnexa = { numar: string; data: string; pagina: number | null; din: number | null }
/** Antetul anexei din textul paginii: EXACT o apariție distinctă (L11: două antete diferite pe pagină = nedecis, nu „primul”). */
export function antetAnexa(text: string): AntetAnexa | 'ambiguu' | null {
  const gasite = new Map<string, AntetAnexa>()
  for (const m of (text || '').matchAll(RE_ANEXA)) {
    const data = dataIsoValida(Number(m[2]), Number(m[3]), Number(m[4]))
    if (!data) return 'ambiguu'
    const a: AntetAnexa = { numar: m[1].replace(/^0+(?=\d)/, ''), data, pagina: m[5] ? Number(m[5]) : null, din: m[6] ? Number(m[6]) : null }
    gasite.set(JSON.stringify(a), a)
  }
  if (gasite.size === 0) return null
  return gasite.size === 1 ? [...gasite.values()][0] : 'ambiguu'
}

// ── pagina clasificată (aceeași formă din text și din citirea AI) ────────────────────────────────────────────────────────────
export type Sursa = 'text' | 'ai'
export type Pagina = {
  pagina: number
  tip: 'raport' | 'anexa' | 'alta' | 'fara_text'
  metoda: MetodaErp | null          // metoda ERP (PA-UT, PM …); null = necitită / ambiguă
  metoda_document: string | null    // forma tipărită (citirea AI) sau cuvântul găsit (text)
  numar: string | null
  data: string | null
  anexa_pagina: number | null
  anexa_din: number | null
  sursa: Sursa
  motiv: string | null
}

export const MIN_TEXT_PAGINA = 20   // sub atâtea caractere nevide pagina e tratată ca scanare fără text

/** Pagina din stratul de text: anexă (antet complet), raport (metoda din titlu), altă pagină cu text, sau fără text. */
export function clasificaPaginaText(p: { pagina: number; text: string; eroare: string | null }): Pagina {
  const baza: Pagina = { pagina: p.pagina, tip: 'fara_text', metoda: null, metoda_document: null, numar: null, data: null, anexa_pagina: null, anexa_din: null, sursa: 'text', motiv: p.eroare }
  if (p.eroare) return baza
  const t = (p.text || '').replace(/[ \t\f\r]+/g, ' ')
  if (t.replace(/\s+/g, '').length < MIN_TEXT_PAGINA) return { ...baza, motiv: 'fara_text' }
  const a = antetAnexa(t)
  if (a === 'ambiguu') return { ...baza, tip: 'alta', motiv: 'antet_anexa_ambiguu' }
  if (a) return { ...baza, tip: 'anexa', numar: a.numar, data: a.data, anexa_pagina: a.pagina, anexa_din: a.din, metoda: metodaDinPagina(t), motiv: null }
  const m = metodaDinPagina(t)
  if (m) {
    // pagina de raport: metoda din titlu ȘI numărul tipărit pe ea (comparat apoi cu al anexei); două numere diferite = motiv explicit
    const nr = numarRaport(t)
    return { ...baza, tip: 'raport', metoda: m, metoda_document: m === 'PA-UT' ? 'PAUT' : 'MT', numar: nr === 'ambiguu' ? null : nr,
      motiv: nr === 'ambiguu' ? 'numar_raport_ambiguu' : null }
  }
  return { ...baza, tip: 'alta', motiv: null }
}

/**
 * Textul ajunge pentru granițe: fiecare pagină are text, există cel puțin o anexă cu antet complet (numărul + data) și fiecare buletin propus
 * care are pagini de raport are numărul raportului citit (altfel numărul raportului n-ar fi verificat față de anexă → citirea AI, sau
 * propunerea cu motivul „numar_raport_necitit” când AI-ul nu e permis).
 */
export function textSuficient(pagini: Pagina[]): boolean {
  if (!(pagini.length > 0 && pagini.every(p => p.tip !== 'fara_text') && pagini.some(p => p.tip === 'anexa' && p.numar && p.data))) return false
  return grupeazaBuletine(pagini).every(b => !b.motive.includes('numar_raport_necitit') && !b.motive.includes('numar_raport_ambiguu'))
}

// ── granițele ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 'scazuta' = paginile aceluiași buletin se contrazic (numărul raportului ≠ numărul anexei, numere / metode diferite): motivul e explicit,
// iar garda ecranului blochează înregistrarea (deblocare doar MP / owner, cu motiv). Niciodată „text, fără motive” pe o contradicție.
export const MOTIVE_BLOCANTE = ['numar_raport_diferit_de_anexa', 'numar_raport_ambiguu', 'numar_contradictoriu', 'metoda_contradictorie'] as const
export type Incredere = 'text' | 'ai' | 'scazuta' | 'necitit'
export type Buletin = {
  start: number; sfarsit: number; pagini: number[]
  metoda: MetodaErp | null; metoda_document: string | null; numar: string | null; data: string | null
  incredere: Incredere; motive: string[]
}

const unic = <X>(xs: (X | null)[]): X | null | 'conflict' => {
  const s = new Set(xs.filter((x): x is X => x !== null))
  return s.size === 0 ? null : s.size === 1 ? [...s][0] : 'conflict'
}
const interval = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k)

function identitate(pagini: Pagina[], start: number, sfarsit: number): Omit<Buletin, 'start' | 'sfarsit' | 'pagini'> {
  const motive: string[] = []
  const din = pagini.filter(p => p.pagina >= start && p.pagina <= sfarsit)
  const anexe = din.filter(p => p.tip === 'anexa')
  // TOATE paginile de raport din interval (și cele de după anexă: un raport de altă metodă rămas în interval = semnalat, nu ignorat)
  const rapoarte = din.filter(p => p.tip === 'raport')
  // metoda: întâi paginile de raport (titlul), apoi anexele; dezacordul dintre ele = metodă nedecisă (L11), nu „prima”
  const mr = unic(rapoarte.map(p => p.metoda)), ma = unic(anexe.map(p => p.metoda))
  let metoda: MetodaErp | null = null
  if (mr === 'conflict' || ma === 'conflict' || (mr && ma && mr !== ma)) motive.push('metoda_contradictorie')
  else metoda = (mr || ma) as MetodaErp | null
  if (!metoda && !motive.length) motive.push('metoda_necitita')
  const md = unic([...rapoarte, ...anexe].filter(p => p.metoda === metoda).map(p => p.metoda_document))
  // numărul și data: din anexe (identitatea); fără anexe, din paginile de raport (citirea AI le poate da)
  const surse = anexe.length ? anexe : rapoarte
  const nr = unic(surse.map(p => canonNumar(p.numar))), dt = unic(surse.map(p => p.data))
  if (nr === 'conflict') motive.push('numar_contradictoriu')
  if (dt === 'conflict') motive.push('data_contradictorie')
  const numar = nr === 'conflict' ? null : nr
  const data = dt === 'conflict' ? null : dt
  if (numar === null && nr !== 'conflict') motive.push('numar_necitit')
  if (data === null && dt !== 'conflict') motive.push('data_necitita')
  // numărul tipărit pe pagina de raport (din text sau citirea AI) trebuie să fie același cu al anexei; necitit = marcat explicit (neverificat)
  if (anexe.length && numar && rapoarte.length) {
    const nrRap = unic(rapoarte.map(p => canonNumar(p.numar)))
    if (rapoarte.some(p => p.motiv === 'numar_raport_ambiguu')) motive.push('numar_raport_ambiguu')
    else if (nrRap === 'conflict' || (nrRap && nrRap !== numar)) motive.push('numar_raport_diferit_de_anexa')
    else if (!nrRap) motive.push('numar_raport_necitit')
  }
  // paginile anexei: 1..y, toate, același y (ca extrage.py)
  if (anexe.length) {
    const y = unic(anexe.map(p => p.anexa_din))
    const nrPag = anexe.map(p => p.anexa_pagina).filter((x): x is number => x !== null)
    if (y === null || y === 'conflict' || nrPag.length !== anexe.length || nrPag.join(',') !== interval(1, y as number).join(',')) motive.push('pagini_anexa_incomplete')
  }
  const fara = din.filter(p => p.tip === 'fara_text').map(p => p.pagina)
  if (fara.length) motive.push(`pagini_fara_text:${fara.join(',')}`)
  const surseCitire = new Set(din.filter(p => p.tip !== 'fara_text').map(p => p.sursa))
  // o contradicție între pagini primează (chiar dacă din ea n-a rămas nici metoda, nici numărul): încredere scăzută, garda blochează
  const incredere: Incredere = motive.some(m => (MOTIVE_BLOCANTE as readonly string[]).includes(m)) ? 'scazuta'
    : numar === null && metoda === null ? 'necitit' : surseCitire.has('ai') ? 'ai' : 'text'
  return { metoda, metoda_document: md === 'conflict' ? null : md, numar, data, incredere, motive }
}

/**
 * Paginile clasificate (1..N, în ordine) → buletinele propuse, care acoperă TOATE paginile, fără suprapuneri (L12: nicio pagină nu dispare).
 * Grupurile de anexe consecutive cu același număr și aceeași dată = un buletin; începutul lui = prima pagină de raport de după anexa
 * buletinului anterior (paginile dinainte rămân la buletinul anterior; cele de la început, la primul). Fără anexe: fiecare pagină de raport
 * cu număr nou începe un buletin. Nimic recunoscut = un singur buletin, „necitit”.
 */
/**
 * O pagină „alta” cu titlu de raport (Report / Raport / Buletin în forma tipărită), cu metoda citită și cu un număr care NU e al niciunei anexe
 * din PDF ESTE o pagină de raport (citirea AI o poate pune „alta”, ca la VT în T4). Numărul unei anexe existente = pagina rămâne „alta”
 * (o pagină de raport reluată după anexa ei nu mută granița, review #1276 r2 P2). Aceeași normalizare pentru granițele automate și manuale (L19).
 */
export function paginiRaportPromovate(pagini: Pagina[]): Pagina[] {
  const nrAnexe = new Set(pagini.filter(p => p.tip === 'anexa' && canonNumar(p.numar)).map(p => canonNumar(p.numar)))
  // cuvânt întreg (nu „reporting”), și niciodată un certificat / o calificare (review #1276 r3)
  const titlu = (t: string) => /(?<![A-Z])(?:REPORT|RAPORT(?:UL)?|BULETIN(?:UL)?)(?![A-Z])/i.test(t) && !/CERTIFIC|CALIFIC|QUALIFIC|ATESTAT/i.test(t)
  return pagini.map(p => p.tip === 'alta' && p.metoda !== null && titlu(p.metoda_document ?? '') && !!canonNumar(p.numar)
    && !nrAnexe.has(canonNumar(p.numar)) ? { ...p, tip: 'raport' } : p)
}

export function grupeazaBuletine(paginiCitite: Pagina[]): Buletin[] {
  const n = paginiCitite.length
  if (!n) return []
  const cheie = (p: Pagina) => `${canonNumar(p.numar)}|${p.data}`
  // 0) rapoartele AUTONOME (Lot 1 / T4, 04.12.2026: raportul vizual VT de o pagină, fără anexă, lipit după un PA-UT): o pagină care NU e anexă,
  //    cu metoda și numărul citite, al cărei număr nu e al niciunei anexe și a cărei metodă nu e a niciunei anexe din PDF = raport separat
  //    (început de buletin). Aceeași metodă cu un număr diferit rămâne în buletinul anexei și e semnalată (numar_raport_diferit_de_anexa, blocant).
  const anexeNr = paginiCitite.filter(p => p.tip === 'anexa' && canonNumar(p.numar))
  const nrAnexe = new Set(anexeNr.map(p => canonNumar(p.numar)))
  const metAnexe = new Set(anexeNr.map(p => p.metoda).filter(m => m !== null))
  // doar când TOATE anexele au metoda citită (altfel „altă metodă” nu se poate dovedi: rămâne regula veche, cu motivele ei)
  const metodeSigure = anexeNr.length > 0 && anexeNr.every(p => p.metoda !== null)
  // „alta” devine raport doar dacă titlul citit spune că e raport (Report / Raport / Buletin): un certificat / o schiță cu număr și metodă nu e buletin
  const titluRaport = (p: Pagina) => paginiRaportPromovate([p, ...anexeNr])[0].tip === 'raport'
  // următoarea pagină cu conținut (sar peste paginile fără text și peste „alta” fără metodă și fără număr)
  const urmatoarea = (p: Pagina) => paginiCitite.slice(p.pagina).find(q => q.tip !== 'fara_text' && !(q.tip === 'alta' && q.metoda === null && !canonNumar(q.numar)))
  const autonom = (p: Pagina) => metodeSigure && titluRaport(p) && p.metoda !== null && !!canonNumar(p.numar)
    && !nrAnexe.has(canonNumar(p.numar)) && !metAnexe.has(p.metoda)
    // un raport urmat (și peste pagini goale) de o anexă e raportul acelei anexe: contradicția metodă / număr rămâne semnalată, blocantă
    && urmatoarea(p)?.tip !== 'anexa'
  const pagini = paginiRaportPromovate(paginiCitite)
  // 1) grupurile de anexe (cu număr), în ordinea din PDF
  const grupuri: { cheie: string; anexe: Pagina[] }[] = []
  for (const p of pagini) {
    if (p.tip !== 'anexa' || !canonNumar(p.numar)) continue
    const g = grupuri[grupuri.length - 1]
    if (g && g.cheie === cheie(p)) g.anexe.push(p)
    else grupuri.push({ cheie: cheie(p), anexe: [p] })
  }
  let inceputuri: { start: number }[] = []
  if (grupuri.length) {
    let ultimaAnexa = 0
    for (const g of grupuri) {
      const prima = g.anexe[0].pagina
      const rap = pagini.filter(p => p.tip === 'raport' && !autonom(p) && p.pagina < prima && p.pagina > ultimaAnexa)
      // începutul: primul raport al șirului CONTINUU de pagini de raport dinaintea anexei (o pagină „alta” sau un raport autonom rupe șirul)
      let start = prima
      if (rap.length) { start = rap[rap.length - 1].pagina; while (start - 1 > ultimaAnexa && pagini[start - 2].tip === 'raport' && !autonom(pagini[start - 2])) start-- }
      inceputuri.push({ start })
      ultimaAnexa = g.anexe[g.anexe.length - 1].pagina
    }
    // rapoartele autonome: fiecare șir de pagini autonome consecutive cu aceeași identitate (număr + dată + metodă) = un buletin
    let antAut: string | null = null
    for (const p of pagini) {
      const k = autonom(p) ? `${cheie(p)}|${p.metoda}` : null
      if (k && k !== antAut && !inceputuri.some(s => s.start === p.pagina)) inceputuri.push({ start: p.pagina })
      antAut = k
    }
    inceputuri.sort((a, b) => a.start - b.start)
  } else {
    // 2) fără anexe: paginile de raport cu număr (citirea AI); un număr nou (sau o dată nouă) = buletin nou
    let ant: string | null = null
    for (const p of pagini) {
      if (p.tip !== 'raport' || !canonNumar(p.numar)) continue
      if (cheie(p) !== ant) inceputuri.push({ start: p.pagina })
      ant = cheie(p)
    }
  }
  if (!inceputuri.length) inceputuri = [{ start: 1 }]
  inceputuri[0] = { ...inceputuri[0], start: 1 }
  return inceputuri.map((s, i) => {
    const sfarsit = i + 1 < inceputuri.length ? inceputuri[i + 1].start - 1 : n
    return { start: s.start, sfarsit, pagini: interval(s.start, sfarsit), ...identitate(pagini, s.start, sfarsit) }
  })
}

/**
 * Împărțirea dată de OM (corectura granițelor): intervale [a, b] consecutive care acoperă exact 1..N; identitatea fiecărei părți din
 * paginile ei (aceleași reguli). Formă greșită = null (cererea se refuză, nu se repară tăcut).
 */
export function imparteManual(pagini: Pagina[], parti: [number, number][]): Buletin[] | null {
  const n = pagini.length
  let urm = 1
  for (const [a, b] of parti) { if (a !== urm || b < a || b > n) return null; urm = b + 1 }
  if (urm !== n + 1) return null
  const norm = paginiRaportPromovate(pagini)
  return parti.map(([a, b]) => {
    const id = identitate(norm, a, b)
    return { start: a, sfarsit: b, pagini: interval(a, b), ...id, motive: [...id.motive, 'impartire_manuala'] }
  })
}
