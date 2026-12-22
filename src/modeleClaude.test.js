// Modelele Claude într-un singur loc (22.12.2026): supabase/functions/_shared/modele.mjs.
// (1) fixează valorile de azi (sursă independentă: scrise aici de mână, ca text compus din bucăți — vezi `id()`), ca trecerea pe altă
//     versiune să fie o schimbare deliberată, cu testul actualizat;
// (2) GARDA: niciun ID de model Claude scris de mână în supabase/functions sau src în afara modele.mjs (cod, teste, comentarii),
//     nici scris întreg, nici construit evident din bucăți; excepțiile explicite de mai jos sunt EXACTE pe apariție (fiecare apariție
//     declarată prin linia ei, cu motivul fișierului; ID-urile folosite trebuie să fie toate în ID).
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, extname } from 'node:path'
import { ID, MODEL_SONNET, MODEL_HAIKU, MODEL_OPUS, MODEL_FABLE, PRET, tarifBaza } from '../supabase/functions/_shared/modele.mjs'

const ROOT = join(__dirname, '..')
// Garda scanează și acest fișier: el nu conține nici ID-uri întregi, nici bucăți literale pe care le caută (TIPAR_PARTI), de aceea
// prefixul se compune din silabe, iar ID-urile de comparat din prefix + familie + versiune.
const CL = ['cla', 'ude'].join('')
const id = (familie, versiune) => [CL, familie, versiune].join('-')
// Tiparul unui ID de model Claude: familia + cel puțin o cifră de versiune (prinde și formele datate, ex. -4-5-AAAALLZZ).
const TIPAR = new RegExp([CL, '(opus|sonnet|haiku|fable)', '[0-9][0-9a-z-]*'].join('-'), 'g')

describe('modele.mjs — valorile de azi (22.12.2026)', () => {
  it('ID-urile exacte', () => {
    expect({ ...ID }).toEqual({
      SONNET_55: id('sonnet', '5-5'), HAIKU_55: id('haiku', '5-5'), OPUS_55: id('opus', '5-5'), FABLE_51: id('fable', '5-1'),
      OPUS_5: id('opus', '5'), SONNET_5: id('sonnet', '5'), HAIKU_45: id('haiku', '4-5'),
      HAIKU_45_20251001: id('haiku', '4-5-20251001'), SONNET_45_20250929: id('sonnet', '4-5-20250929'),
    })
    expect(Object.isFrozen(ID)).toBe(true)
  })
  it('modelul curent pe familie: Sonnet / Haiku / Opus 5.5, Fable 5.1', () => {
    expect([MODEL_SONNET, MODEL_HAIKU, MODEL_OPUS, MODEL_FABLE]).toEqual([id('sonnet', '5-5'), id('haiku', '5-5'), id('opus', '5-5'), id('fable', '5-1')])
  })
  it('tarifele ($ / token) = cele scrise în funcții până azi; fiecare model curent (mai puțin Fable, fără calcul de cost) are tarif', () => {
    const M = 1e6
    expect(PRET[id('sonnet', '5-5')]).toEqual({ in: 2 / M, out: 10 / M })
    expect(PRET[id('sonnet', '5')]).toEqual({ in: 2 / M, out: 10 / M })
    expect(PRET[id('haiku', '5-5')]).toEqual({ in: 0.10 / M, out: 0.50 / M, prag: 100_000, peste: { in: 0.50 / M, out: 2.50 / M } })
    expect(PRET[id('haiku', '4-5')]).toEqual({ in: 1 / M, out: 5 / M })
    expect(PRET[id('haiku', '4-5-20251001')]).toEqual({ in: 1 / M, out: 5 / M })
    expect(PRET[id('opus', '5')]).toEqual({ in: 5 / M, out: 25 / M })
    expect(PRET[id('opus', '5-5')]).toEqual({ in: 5 / M, out: 25 / M })
    expect(Object.keys(PRET).sort()).toEqual([ID.HAIKU_45, ID.HAIKU_45_20251001, ID.HAIKU_55, ID.OPUS_5, ID.OPUS_55, ID.SONNET_5, ID.SONNET_55].sort())
    for (const m of [MODEL_SONNET, MODEL_HAIKU, MODEL_OPUS]) expect(Object.hasOwn(PRET, m), m).toBe(true)
    expect(Object.isFrozen(PRET) && Object.isFrozen(PRET[ID.HAIKU_55]) && Object.isFrozen(PRET[ID.HAIKU_55].peste)).toBe(true)
  })
  it('tarifBaza: doar rata de bază, copie nouă; model fără tarif (Fable, necunoscut, chei moștenite) = excepție, nu tarif inventat', () => {
    expect(tarifBaza(ID.HAIKU_55)).toEqual({ in: 0.10 / 1e6, out: 0.50 / 1e6 })
    expect(Object.isFrozen(tarifBaza(ID.SONNET_55))).toBe(false)
    for (const m of [MODEL_FABLE, ID.SONNET_45_20250929, 'model-necunoscut', '', 'constructor', 'toString', '__proto__']) expect(() => tarifBaza(m), m).toThrow(/fara pret/)
  })
})

// ── garda ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// (r2, după NO-GO Jakarinos r1 pe #1490) Excepțiile sunt EXACTE LA NIVEL DE APARIȚIE: fiecare apariție dintr-un fișier exceptat e
// declarată prin linia ei completă (fără spațiile de la capete), iar multisetul liniilor găsite trebuie să fie IDENTIC cu cel declarat.
// Un apel nou cu un ID deja permis (altă linie sau aceeași linie încă o dată) pică testul. Pe lângă ID-urile întregi, garda caută și
// construcțiile evidente din bucăți (TIPAR_PARTI): un text care e doar „claude” / „claude-” / „claude-<familie>[-]” (concatenare,
// join, replace) și șabloanele în care „claude-” / „claude-<familie>-” e urmat de o interpolare (JS sau f-string Python).
// LIMITA DECLARATĂ (r3, după Jakarinos r2 P2): e o gardă de DISCIPLINĂ (nimeni nu scrie din greșeală un ID în afara modele.mjs),
// nu de securitate. Prinde literalele întregi și construcțiile pe părți ÎNTREGI („claude” / „claude-<familie>” + restul); NU prinde
// bucăți arbitrare de text (ex. „claude-son” + „net-5-5”, litere lipite una câte una, codificări). O asemenea ascundere e
// intenționată și se oprește la review, nu aici; testul „limita declarată” de mai jos fixează asta ca să nu fie luată drept garanție.
const DIRECTOARE = ['supabase/functions', 'src']
const EXTENSII = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.sql', '.md', '.html', '.css', '.txt', '.py', '.sh', '.yml', '.yaml'])
const SINGURA_SURSA = 'supabase/functions/_shared/modele.mjs'
const ACEST_FISIER = 'src/modeleClaude.test.js'
const FAM = '(?:opus|sonnet|haiku|fable)'
const TIPAR_PARTI = new RegExp(`(['"\`])${CL}(?:-${FAM})?-?\\1|${CL}-(?:${FAM}-?)?\\$?\\{`, 'g')

// Excepții pentru ID-uri întregi: fișiere care TREBUIE să păstreze ID-ul scris (citite ca text de alte programe sau publicate
// separat). Fiecare element = O apariție, dată prin linia ei exactă. Toate ID-urile folosite trebuie să fie în ID (paritate).
const EXCEPTII = {
  // scripts/ocr_local/arbitraj.py (workerul de arbitraj OCR) citește ca text `export const SONNET_55 = '…'`
  'supabase/functions/_shared/gandire.ts': [
    [ID.SONNET_55, `export const SONNET_55 = '${ID.SONNET_55}'`],
  ],
  // scripts/ocr_local/tests/coada/test_arbitraj.py verifică ca text tarifele de aici (paritate cu arbitraj.py)
  'supabase/functions/_shared/ocrLocal.ts': [
    [ID.SONNET_5, `'${ID.SONNET_5}': { in: 2 / 1e6, out: 10 / 1e6 },     // istoric (arbitrul până la 17.10.2026)`],
    [ID.SONNET_55, `'${ID.SONNET_55}': { in: 2 / 1e6, out: 10 / 1e6 },   // Sonnet 5.5 (17.10.2026): același preț și tokenizer ca Sonnet 5`],
    [ID.HAIKU_55, `'${ID.HAIKU_55}': { in: 0.10 / 1e6, out: 0.50 / 1e6, prag: 100_000, peste: { in: 0.50 / 1e6, out: 2.50 / 1e6 } },`],
  ],
  // scripts/ocr_local/test_ocr_local.py citește ca text MODEL_ARBITRU / MODEL_FILTRU (= protocol.json → modele_admise)
  'supabase/functions/ofertare-ocr-arbitreaza/prompt.ts': [
    [ID.HAIKU_55, `export const MODEL_FILTRU = '${ID.HAIKU_55}'`],
    [ID.SONNET_5, `// Deciziile deja plătite pe '${ID.SONNET_5}' rămân admise la reconciliere (protocol.json → modele_admise, ca istoric).`],
    [ID.SONNET_55, `export const MODEL_ARBITRU = '${ID.SONNET_55}'`],
  ],
  // copia sursei funcției publicate process_carte_service_ai (nu e în supabase/functions; testată ca text de
  // scripts/test-regresii-fail-closed.mjs, cu importurile scoase) — se mută pe modele.mjs la mutarea ei în supabase/functions
  'src/process_carte_service_ai_index.ts': [
    [ID.HAIKU_55, `// 18.10.2026: match pe Haiku 5.5 (${ID.HAIKU_55}). Pe 5.5: gândirea e pornită implicit → o oprim explicit (tool loop scurt,`],
    [ID.HAIKU_55, `const MODEL_MATCH = '${ID.HAIKU_55}'`],
    [ID.SONNET_45_20250929, `model: '${ID.SONNET_45_20250929}',  // Sonnet 4.5 - precis la vision`],
  ],
}
// Excepții pentru bucăți (TIPAR_PARTI), tot pe apariție: texte care nu construiesc un ID.
const EXCEPTII_PARTI = {
  // afișare: scoate prefixul din ID-ul primit de la server, nu construiește un ID
  'src/HrAutorizatiiCitire.jsx': [
    `{p.model && <span style={{ marginLeft:8, fontSize:10.5, color:G.dim }}>{p.model.replace('${CL}-', '')}</span>}`,
  ],
  // lista de cuvinte interzise într-un raport printabil (regula „fără AI în ce ajunge la oameni”)
  'src/uscareRaport.test.js': [
    `for (const interzis of ['rocky', '${CL}', ' ai ', 'generat', 'pregătit de', 'pregatit de', 'erp', 'aplicați', 'aplicati', 'software', 'xweather', 'paw-data'])`,
  ],
}

/** Aparițiile unui tipar într-un text: [{ potrivire, linie (fără spațiile de la capete) }], câte una pe potrivire. */
function aparitii(text, tipar) {
  const out = []
  text.split('\n').forEach((l) => { for (const m of l.matchAll(new RegExp(tipar.source, 'g'))) out.push({ potrivire: m[0], linie: l.trim() }) })
  return out
}
/** Diferența de multiset între aparițiile găsite și cele declarate (chei = text): { lipsa: [...], inPlus: [...] }. */
function diferentaMultiset(gasite, declarate) {
  const n = new Map()
  for (const k of gasite) n.set(k, (n.get(k) || 0) + 1)
  for (const k of declarate) n.set(k, (n.get(k) || 0) - 1)
  const lipsa = [], inPlus = []
  for (const [k, v] of n) { for (let i = 0; i < v; i++) inPlus.push(k); for (let i = 0; i < -v; i++) lipsa.push(k) }
  return { lipsa, inPlus }
}

function fisiere(dir) {
  const out = []
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n.startsWith('.')) continue
    const p = join(dir, n), st = statSync(p)
    if (st.isDirectory()) out.push(...fisiere(p))
    else if (EXTENSII.has(extname(n).toLowerCase())) out.push(p)
  }
  return out
}

describe('garda: ID-urile de model Claude stau doar în _shared/modele.mjs', () => {
  const gasite = {}, parti = {}
  for (const d of DIRECTOARE) for (const p of fisiere(join(ROOT, d))) {
    const rel = relative(ROOT, p).split('\\').join('/')
    const text = readFileSync(p, 'utf8')
    const a = aparitii(text, TIPAR)
    if (a.length) gasite[rel] = a
    // fișierul gărzii definește tiparele: pentru bucăți e scanat doar de controlul de mai jos (fără bucăți literale în el)
    const b = aparitii(text, TIPAR_PARTI)
    if (b.length) parti[rel] = b
  }
  const cheie = (x) => `${x.potrivire}  ⟶  ${x.linie}`

  it('tiparele prind ID-urile și construcțiile evidente (control pozitiv / negativ)', () => {
    for (const v of Object.values(ID)) expect(`model: '${v}'`.match(TIPAR)).toEqual([v])
    for (const t of [`${CL}-api`, `${CL}-code`, 'Sonnet 5.5', 'MODEL_SONNET', 'process.env.CLAUDE_MODEL', `${CL}-sonnet`]) expect(t.match(TIPAR), t).toBeNull()
    // construcțiile din bucăți: join, concatenare, șablon, f-string Python
    const q = (s, c = "'") => c + s + c
    for (const t of [
      `[${q(CL)}, 'sonnet', '5-5'].join('-')`, `${q(CL)} + '-sonnet-5-5'`, `${q(CL + '-')} + fam + '-5-5'`, `${q(CL + '-sonnet-')} + v`,
      `${q(CL + '-haiku', '"')} + "-5-5"`, '`' + CL + '-${fam}-${v}`', '`' + CL + '-opus-${v}`', `f"${CL}-{fam}-5-5"`, `[${q(CL, '"')}, fam].join("-")`,
    ]) expect(t.match(TIPAR_PARTI), t).not.toBeNull()
    for (const t of ['Claude', q('Claude'), q(CL + ' code'), q(CL + '-api'), `${CL}-code`, q(CL + '-sonnet-5-5'), 'claudeX', 'MODEL_SONNET']) {
      expect(t.match(TIPAR_PARTI), t).toBeNull()
    }
    // fișierul central chiar le conține pe toate, exact o dată fiecare (altfel garda ar scana în gol)
    expect(gasite[SINGURA_SURSA].map((x) => x.potrivire).sort()).toEqual([...Object.values(ID)].sort())
    expect(gasite[ACEST_FISIER], 'garda nu conține ID-uri întregi').toBeUndefined()
    expect(parti[ACEST_FISIER], 'garda nu conține bucăți literale (construiește-le din CL)').toBeUndefined()
  })

  it('niciun ID scris de mână în afara modele.mjs și a excepțiilor declarate', () => {
    const abateri = Object.entries(gasite).filter(([f]) => f !== SINGURA_SURSA && !Object.hasOwn(EXCEPTII, f)).map(([f, a]) => [f, a.map(cheie)])
    expect(abateri, 'Folosește constantele din supabase/functions/_shared/modele.mjs (ID / MODEL_* / PRET)').toEqual([])
  })

  it('niciun ID construit din bucăți („claude” + familie prin concatenare / join / șablon) în afara excepțiilor declarate', () => {
    const abateri = Object.entries(parti).filter(([f]) => !Object.hasOwn(EXCEPTII_PARTI, f)).map(([f, a]) => [f, a.map(cheie)])
    expect(abateri, 'Folosește constantele din supabase/functions/_shared/modele.mjs (ID / MODEL_*)').toEqual([])
  })

  it('excepțiile pentru ID-uri: exact aparițiile declarate (linie cu linie, cu multiplicitate), toate ID-urile cunoscute în ID', () => {
    const cunoscute = new Set(Object.values(ID))
    for (const [f, declarate] of Object.entries(EXCEPTII)) {
      for (const [v] of declarate) expect(cunoscute.has(v), `${f}: ${v}`).toBe(true)
      const d = diferentaMultiset((gasite[f] || []).map(cheie), declarate.map(([v, l]) => cheie({ potrivire: v, linie: l })))
      expect(d, f).toEqual({ lipsa: [], inPlus: [] })
    }
  })

  it('excepțiile pentru bucăți: exact aparițiile declarate (linie cu linie, cu multiplicitate)', () => {
    for (const [f, declarate] of Object.entries(EXCEPTII_PARTI)) {
      const d = diferentaMultiset((parti[f] || []).map((x) => x.linie), declarate)
      expect(d, f).toEqual({ lipsa: [], inPlus: [] })
    }
  })

  it('comparația pe apariții prinde un apel NOU cu un ID deja permis (aceeași linie încă o dată sau altă linie)', () => {
    const f = 'supabase/functions/_shared/gandire.ts'
    const declarate = EXCEPTII[f].map(([v, l]) => cheie({ potrivire: v, linie: l }))
    const original = readFileSync(join(ROOT, f), 'utf8')
    const variante = [
      original + `\nexport const SONNET_55 = '${ID.SONNET_55}'\n`,                       // aceeași linie, a doua oară
      original + `\nconst r = await apel({ model: '${ID.SONNET_55}' })\n`,             // utilizare nouă, ID deja permis
    ]
    expect(diferentaMultiset(aparitii(original, TIPAR).map(cheie), declarate)).toEqual({ lipsa: [], inPlus: [] })
    for (const t of variante) expect(diferentaMultiset(aparitii(t, TIPAR).map(cheie), declarate).inPlus).toHaveLength(1)
    // și o construcție din bucăți adăugată într-un fișier exceptat pentru bucăți
    const g = 'src/HrAutorizatiiCitire.jsx'
    const cuJoin = readFileSync(join(ROOT, g), 'utf8') + `\nconst m = ['${CL}', 'sonnet', '5-5'].join('-')\n`
    expect(diferentaMultiset(aparitii(cuJoin, TIPAR_PARTI).map((x) => x.linie), EXCEPTII_PARTI[g]).inPlus).toHaveLength(1)
  })

  it('limita declarată: bucățile ARBITRARE de text nu sunt prinse (gardă de disciplină, nu de securitate — vezi antetul gărzii)', () => {
    // Exemplul din Jakarinos r2: „claude-son” + „net-5-5” dă un ID întreg, dar nicio parte nu e „claude” sau „claude-<familie>”.
    // Dacă garda ajunge vreodată să-l prindă, acest test pică: atunci se actualizează antetul și descrierea PR-ului, nu se șterge.
    const q = (s) => `'${s}'`
    const ascuns = `${q(CL + '-son')} + ${q('net-5-5')}`
    expect(ascuns.match(TIPAR), ascuns).toBeNull()
    expect(ascuns.match(TIPAR_PARTI), ascuns).toBeNull()
  })

  it('literalele din excepții = constantele pe care le dublează', () => {
    const s = (f) => readFileSync(join(ROOT, f), 'utf8')
    expect(s('supabase/functions/_shared/gandire.ts')).toContain(`export const SONNET_55 = '${ID.SONNET_55}'`)
    expect(s('supabase/functions/ofertare-ocr-arbitreaza/prompt.ts')).toContain(`export const MODEL_ARBITRU = '${ID.SONNET_55}'`)
    expect(s('supabase/functions/ofertare-ocr-arbitreaza/prompt.ts')).toContain(`export const MODEL_FILTRU = '${ID.HAIKU_55}'`)
    const oc = s('supabase/functions/_shared/ocrLocal.ts')
    for (const v of [ID.SONNET_5, ID.SONNET_55, ID.HAIKU_55]) {
      const m = oc.match(new RegExp(`'${v}': \\{ in: ([0-9.]+) / 1e6, out: ([0-9.]+) / 1e6`))
      expect(m, v).not.toBeNull()
      expect([Number(m[1]) / 1e6, Number(m[2]) / 1e6], v).toEqual([PRET[v].in, PRET[v].out])
    }
  })
})
