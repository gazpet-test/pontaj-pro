// Modelele Claude într-un singur loc (22.12.2026): supabase/functions/_shared/modele.mjs.
// (1) fixează valorile de azi (sursă independentă: scrise aici de mână, ca text compus din bucăți — vezi `id()`), ca trecerea pe altă
//     versiune să fie o schimbare deliberată, cu testul actualizat;
// (2) GARDA: niciun ID de model Claude scris de mână în supabase/functions sau src în afara modele.mjs (cod, teste, comentarii),
//     cu excepțiile explicite de mai jos (fiecare cu motivul ei și cu lista EXACTĂ de ID-uri permise, toate prezente în ID).
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, extname } from 'node:path'
import { ID, MODEL_SONNET, MODEL_HAIKU, MODEL_OPUS, MODEL_FABLE, PRET, tarifBaza } from '../supabase/functions/_shared/modele.mjs'

const ROOT = join(__dirname, '..')
// ID-ul compus din bucăți, ca acest fișier să nu conțină el însuși un ID întreg (garda îl scanează și pe el)
const id = (familie, versiune) => ['claude', familie, versiune].join('-')
// Tiparul unui ID de model Claude: familia + cel puțin o cifră de versiune (prinde și formele datate, ex. -4-5-AAAALLZZ).
const TIPAR = new RegExp(['claude', '(opus|sonnet|haiku|fable)', '[0-9][0-9a-z-]*'].join('-'), 'g')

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
const DIRECTOARE = ['supabase/functions', 'src']
const EXTENSII = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.sql', '.md', '.html', '.css', '.txt', '.py', '.sh', '.yml', '.yaml'])
const SINGURA_SURSA = 'supabase/functions/_shared/modele.mjs'
// Excepții: fișiere care TREBUIE să păstreze ID-ul scris (citite ca text de alte programe sau publicate separat). Lista de ID-uri
// e cea exactă de azi; un ID nou sau unul dispărut pică testul (se decide conștient). Toate trebuie să fie în ID (paritate).
const EXCEPTII = {
  // scripts/ocr_local/arbitraj.py (workerul de arbitraj OCR) citește ca text `export const SONNET_55 = '…'`
  'supabase/functions/_shared/gandire.ts': [ID.SONNET_55],
  // scripts/ocr_local/tests/coada/test_arbitraj.py verifică ca text tarifele de aici (paritate cu arbitraj.py)
  'supabase/functions/_shared/ocrLocal.ts': [ID.SONNET_5, ID.SONNET_55, ID.HAIKU_55],
  // scripts/ocr_local/test_ocr_local.py citește ca text MODEL_ARBITRU / MODEL_FILTRU (= protocol.json → modele_admise)
  'supabase/functions/ofertare-ocr-arbitreaza/prompt.ts': [ID.SONNET_5, ID.SONNET_55, ID.HAIKU_55],
  // copia sursei funcției publicate process_carte_service_ai (nu e în supabase/functions; testată ca text de
  // scripts/test-regresii-fail-closed.mjs, cu importurile scoase) — se mută pe modele.mjs la mutarea ei în supabase/functions
  'src/process_carte_service_ai_index.ts': [ID.HAIKU_55, ID.SONNET_45_20250929],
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
  const gasite = {}
  for (const d of DIRECTOARE) for (const p of fisiere(join(ROOT, d))) {
    const rel = relative(ROOT, p).split('\\').join('/')
    const ids = [...new Set(readFileSync(p, 'utf8').match(TIPAR) || [])]
    if (ids.length) gasite[rel] = ids.sort()
  }

  it('tiparul prinde ID-urile (control pozitiv / negativ)', () => {
    for (const v of Object.values(ID)) expect(`model: '${v}'`.match(TIPAR)).toEqual([v])
    for (const t of ['claude-api', 'claude-code', 'Sonnet 5.5', 'MODEL_SONNET', 'process.env.CLAUDE_MODEL', 'claude-sonnet']) expect(t.match(TIPAR), t).toBeNull()
    // fișierul central chiar le conține pe toate (altfel garda ar scana în gol)
    expect(gasite[SINGURA_SURSA]).toEqual([...Object.values(ID)].sort())
  })

  it('niciun ID scris de mână în afara modele.mjs și a excepțiilor declarate', () => {
    const abateri = Object.entries(gasite).filter(([f]) => f !== SINGURA_SURSA && !Object.hasOwn(EXCEPTII, f))
    expect(abateri, 'Folosește constantele din supabase/functions/_shared/modele.mjs (ID / MODEL_* / PRET)').toEqual([])
  })

  it('excepțiile: exact ID-urile declarate, toate cunoscute în ID', () => {
    const cunoscute = new Set(Object.values(ID))
    for (const [f, permise] of Object.entries(EXCEPTII)) {
      expect(gasite[f], f).toEqual([...new Set(permise)].sort())
      for (const v of permise) expect(cunoscute.has(v), `${f}: ${v}`).toBe(true)
    }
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
