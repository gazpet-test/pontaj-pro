// Testele bancului compara_56.mjs, fără rețea: fetch fals care înregistrează fiecare apel (numărare / mesaj), sistem de fișiere în memorie.
import { describe, it, expect } from 'vitest'
import {
  citesteArgumente, tarif, rata, costMaxim, costReal, construiesteContinut, corpCerere, textRaspuns, numere, diferentaNumere, ruleaza,
  URL_MESAJE, URL_NUMARARE, COLOANE_REZUMAT,
} from './compara_56.mjs'
import { ID, MODEL_SONNET, MODEL_HAIKU } from '../../supabase/functions/_shared/modele.mjs'

const NOU = 'claude-test-nou-9-9'   // ID fictiv: modelul nou nu e în modele.mjs până la proba reală
const PDF = Buffer.from('%PDF-1.7\n%%EOF\n')
const CHEIE = 'sk-ant-test-NU-E-REALA-0123456789'
const baza = ['--caz', 'aviz_e3', '--doc', 'aviz.pdf', '--prompt', 'p.md', '--nou', NOU]

function lume({ raspunsNou, numarare = 1200, pretNou = true } = {}) {
  const apeluri = [], fisiere = {}, adaugate = {}
  const fetchImpl = async (url, init) => {
    const corp = JSON.parse(init.body)
    apeluri.push({ url, corp, antete: init.headers })
    if (url === URL_NUMARARE) return new Response(JSON.stringify({ input_tokens: numarare }), { status: 200 })
    if (corp.model === NOU && raspunsNou) return raspunsNou()
    return new Response(JSON.stringify({ stop_reason: 'end_turn', usage: { input_tokens: numarare, output_tokens: 50 },
      content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: `Seria 12345, lungime 12,50 m (${corp.model})` }] }), { status: 200 })
  }
  const cfg = citesteArgumente([...baza, ...(pretNou ? ['--pret-nou', '3,15'] : [])])
  const dep = {
    fetchImpl, cheie: CHEIE,
    citeste: (p) => (p === 'p.md' ? Buffer.from('Extrage datele.') : p === 'aviz.pdf' ? PDF : Buffer.from('')),
    scrie: (p, s) => { fisiere[p] = s },
    adauga: (p, s, antet) => { adaugate[p] = (adaugate[p] ?? antet) + s },
    creeazaDosar: () => {},
    acum: () => '2026-12-22T08:00:00.000Z',
    log: () => {},
  }
  return { apeluri, fisiere, adaugate, cfg, dep }
}

describe('argumente', () => {
  it('implicit: vechi = Sonnet-ul curent din modele.mjs, gândirea omisă, promptul după documente, plafon 1 USD', () => {
    const c = citesteArgumente(baza)
    expect([c.vechi, c.nou, c.gandire, c.locPrompt, c.plafonUsd, c.repetari, c.schema]).toEqual([MODEL_SONNET, NOU, 'omis', 'user', 1, 1, null])
  })
  it('refuzuri: caz necunoscut, fără --nou, același model, ID invalid, gândire / plafon / repetări / preț invalide, argument necunoscut', () => {
    const r = (a) => () => citesteArgumente(a)
    expect(r(['--caz', 'altceva', '--doc', 'a.pdf', '--prompt', 'p', '--nou', NOU])).toThrow(/--caz/)
    expect(r(['--caz', 'aviz_e3', '--doc', 'a.pdf', '--prompt', 'p'])).toThrow(/--nou/)
    expect(r([...baza, '--vechi', NOU])).toThrow(/același model/)
    expect(r(['--caz', 'aviz_e3', '--doc', 'a.pdf', '--prompt', 'p', '--nou', 'gpt-5'])).toThrow(/--nou/)
    expect(r([...baza, '--gandire', 'mult'])).toThrow(/--gandire/)
    expect(r([...baza, '--plafon-usd', '0'])).toThrow(/--plafon-usd/)
    expect(r([...baza, '--plafon-usd', '50'])).toThrow(/--plafon-usd/)
    expect(r([...baza, '--repetari', '9'])).toThrow(/--repetari/)
    expect(r([...baza, '--pret-nou', '2;10'])).toThrow(/--pret-nou/)
    expect(r([...baza, '--pret-nou', '0,10'])).toThrow(/--pret-nou/)
    expect(r([...baza, '--loc-prompt', 'jos'])).toThrow(/--loc-prompt/)
    expect(r([...baza, '--orice'])).toThrow(/necunoscut/)
    expect(r([...baza, '--doc'])).toThrow(/lipsește valoarea/)
  })
  it('--pret-nou în $ pe 1M → $ pe token', () => {
    expect(citesteArgumente([...baza, '--pret-nou', '0.5,2.5']).pretNou).toEqual({ in: 0.5 / 1e6, out: 2.5 / 1e6 })
  })
})

describe('tarife și cost', () => {
  it('tariful vine din modele.mjs; modelul nou fără --pret-nou = null (refuz), cu --pret-nou = cel dat', () => {
    const c = citesteArgumente(baza)
    expect(tarif(MODEL_SONNET, c)).toEqual({ in: 2 / 1e6, out: 10 / 1e6 })
    expect(tarif(NOU, c)).toBeNull()
    expect(tarif(ID.FABLE_51, c)).toBeNull()
    expect(tarif(NOU, { ...c, pretNou: { in: 3e-6, out: 15e-6 } })).toEqual({ in: 3e-6, out: 15e-6 })
  })
  it('treapta Haiku: peste 100K tokeni de intrare rata „peste”; costul maxim = intrarea + tot plafonul de ieșire', () => {
    const h = tarif(MODEL_HAIKU, citesteArgumente(baza))
    expect(rata(h, 100_000)).toBe(h); expect(rata(h, 100_001)).toBe(h.peste)
    expect(costMaxim(h, 1000, 8000)).toBeCloseTo(1000 * 0.10e-6 + 8000 * 0.50e-6, 12)
    expect(costMaxim(h, 200_000, 8000)).toBeCloseTo(200_000 * 0.50e-6 + 8000 * 2.50e-6, 12)
  })
  it('costul real: usage lipsă sau incomplet = necunoscut (null), nu 0', () => {
    const s = { in: 2e-6, out: 10e-6 }
    expect(costReal(s, { input_tokens: 1000, output_tokens: 100 })).toBeCloseTo(0.003, 12)
    expect(costReal(s, undefined)).toBeNull()
    expect(costReal(s, { input_tokens: 1000 })).toBeNull()
  })
})

describe('conținutul cererii', () => {
  it('PDF verificat după semnătură; imagine; text încadrat; gol / tip necunoscut / PDF fals = refuz', () => {
    const { blocuri, amprente } = construiesteContinut([{ nume: 'a.pdf', octeti: PDF }, { nume: 'b.PNG', octeti: Buffer.from([1, 2]) },
      { nume: 'c.txt', octeti: Buffer.from('rand 1') }], 'citiri')
    expect(blocuri.map((b) => b.type)).toEqual(['document', 'image', 'text', 'text'])
    expect(blocuri[1].source.media_type).toBe('image/png')
    expect(blocuri[2].text).toContain('rand 1'); expect(blocuri[3].text).toBe('citiri')
    expect(amprente[0].sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(() => construiesteContinut([{ nume: 'g.pdf', octeti: Buffer.alloc(0) }])).toThrow(/gol/)
    expect(() => construiesteContinut([{ nume: 'x.docx', octeti: Buffer.from('x') }])).toThrow(/nesuportat/)
    expect(() => construiesteContinut([{ nume: 'f.pdf', octeti: Buffer.from('nu e pdf') }])).toThrow(/%PDF-/)
  })
  it('corpul: același pentru ambele modele; promptul după documente (user) sau ca system; gândire / schemă doar la cerere; fără eșantionare', () => {
    const bl = [{ type: 'text', text: 'doc' }]
    const u = corpCerere('m1', 'P', bl, 100, 'omis')
    expect(u).toEqual({ model: 'm1', max_tokens: 100, messages: [{ role: 'user', content: [...bl, { type: 'text', text: 'P' }] }] })
    const s = corpCerere('m1', 'P', bl, 100, 'between_tools', 'system', { type: 'object' })
    expect(s.system).toBe('P'); expect(s.messages[0].content).toEqual(bl)
    expect(s.thinking).toEqual({ type: 'between_tools' }); expect(s.output_config).toEqual({ format: { type: 'json_schema', schema: { type: 'object' } } })
    for (const c of [u, s]) for (const k of ['temperature', 'top_p', 'top_k']) expect(Object.hasOwn(c, k)).toBe(false)
  })
  it('textul = doar blocurile text; numerele și diferența lor pe multiset', () => {
    expect(textRaspuns({ content: [{ type: 'thinking', thinking: 'a' }, { type: 'text', text: 'b' }, { type: 'text', text: 'c' }] })).toBe('b\nc')
    expect(textRaspuns(null)).toBe('')
    expect(numere('L = 12,50 m; 3.995,00 buc; -2')).toEqual(['12,50', '3.995,00', '-2'])
    expect(diferentaNumere(['1', '2', '2'], ['2', '3'])).toEqual({ doar_vechi: 2, doar_nou: 1 })
  })
})

describe('rularea (fetch fals)', () => {
  it('fără cheie în mediu = oprire înaintea oricărui apel', async () => {
    const w = lume()
    await expect(ruleaza(w.cfg, { ...w.dep, cheie: undefined })).rejects.toThrow(/ANTHROPIC_API_KEY/)
    await expect(ruleaza(w.cfg, { ...w.dep, cheie: '  ' })).rejects.toThrow(/ANTHROPIC_API_KEY/)
    expect(w.apeluri).toEqual([])
  })
  it('modelul nou fără tarif = oprire înaintea oricărui apel (nici numărare)', async () => {
    const w = lume({ pretNou: false })
    await expect(ruleaza(w.cfg, w.dep)).rejects.toThrow(/tarif necunoscut/)
    expect(w.apeluri).toEqual([])
  })
  it('costul maxim peste plafon = doar numărările gratuite, zero apeluri plătite, niciun fișier', async () => {
    const w = lume({ numarare: 400_000 })   // 400K × 3 $/M = 1,2 USD doar pe modelul nou > plafonul de 1 USD
    await expect(ruleaza(w.cfg, w.dep)).rejects.toThrow(/depășește plafonul/)
    expect(w.apeluri.map((a) => a.url)).toEqual([URL_NUMARARE, URL_NUMARARE])
    expect(Object.keys(w.fisiere)).toEqual([])
  })
  it('doar estimare = numărări, fără apel plătit', async () => {
    const w = lume()
    const r = await ruleaza({ ...w.cfg, doarEstimare: true }, w.dep)
    expect(r.estimare).toBe(true)
    expect(w.apeluri.every((a) => a.url === URL_NUMARARE)).toBe(true)
  })
  it('drumul fericit: același corp pe ambele modele, rezultate + cost + rezumat CSV cu antet o singură dată; cheia doar în antet, nicăieri scrisă', async () => {
    const w = lume()
    const r = await ruleaza(w.cfg, w.dep)
    const mesaje = w.apeluri.filter((a) => a.url === URL_MESAJE)
    expect(mesaje.map((a) => a.corp.model)).toEqual([MODEL_SONNET, NOU])
    const { model: _a, ...c1 } = mesaje[0].corp, { model: _b, ...c2 } = mesaje[1].corp
    expect(c1).toEqual(c2)
    expect(w.apeluri.every((a) => a.antete['x-api-key'] === CHEIE)).toBe(true)
    expect(r.rezultate.map((x) => [x.model, x.stare, x.cost_usd])).toEqual([[MODEL_SONNET, 'ok', 0.0029], [NOU, 'ok', 0.00435]])
    const csv = Object.values(w.adaugate)[0].split('\n').filter(Boolean)
    expect(csv[0]).toBe(COLOANE_REZUMAT.join(',')); expect(csv).toHaveLength(3)
    for (const s of [...Object.values(w.fisiere), ...Object.values(w.adaugate)]) expect(s).not.toContain(CHEIE)
    expect(JSON.parse(Object.entries(w.fisiere).find(([p]) => p.endsWith('cerere.json'))[1]).documente[0].sha256).toMatch(/^[0-9a-f]{64}$/)
  })
  it('5xx / rețea pe modelul nou = „necunoscut”, cost necunoscut, FĂRĂ reîncercare; modelul vechi rămâne valabil', async () => {
    for (const raspunsNou of [() => new Response('supraîncărcat', { status: 529 }), () => { throw new TypeError('fetch failed') }]) {
      const w = lume({ raspunsNou })
      const r = await ruleaza(w.cfg, w.dep)
      expect(w.apeluri.filter((a) => a.url === URL_MESAJE)).toHaveLength(2)
      expect(r.rezultate.find((x) => x.model === NOU)).toMatchObject({ stare: 'necunoscut', cost_usd: null })
      expect(r.rezultate.find((x) => x.model === MODEL_SONNET).stare).toBe('ok')
    }
  })
  it('4xx pe modelul nou (ex. parametru respins) = „esec” cu mesajul API-ului scurtat, fără cheie în el', async () => {
    const w = lume({ raspunsNou: () => new Response(JSON.stringify({ error: { message: `thinking.type invalid ${CHEIE}` } }), { status: 400 }) })
    const r = await ruleaza(w.cfg, w.dep)
    const nou = r.rezultate.find((x) => x.model === NOU)
    expect(nou).toMatchObject({ stare: 'esec', status_http: 400 })
    expect(nou.eroare).toContain('thinking.type invalid'); expect(nou.eroare).not.toContain(CHEIE)
  })
})
