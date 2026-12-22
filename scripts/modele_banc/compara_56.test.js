// Testele bancului compara_56.mjs, fără rețea: fetch fals care înregistrează fiecare apel (numărare / mesaj). Destinația și
// registrul de cost sunt REALE, pe un dosar temporar (realpath), ca lacătul O_EXCL, fsync-ul și verificarea căilor să fie probate
// pe disc; lacătul se probează și cu două procese Node separate, pornite deodată (barieră pe fișier).
import { describe, it, expect, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  citesteArgumente, tarif, rata, costMaxim, costReal, construiesteContinut, corpCerere, textRaspuns, numere, diferentaNumere, ruleaza,
  destinatie, deschideRegistru, stareRegistru, reconciliaza, identitateApel, depProductie, verificaHandle,
  URL_MESAJE, URL_NUMARARE, COLOANE_REZUMAT, DESTINATIE, REGISTRU, LACAT,
} from './compara_56.mjs'
import { ID, MODEL_SONNET, MODEL_HAIKU } from '../../supabase/functions/_shared/modele.mjs'

const NOU = 'claude-test-nou-9-9'   // ID fictiv: modelul nou nu e în modele.mjs până la proba reală
const PDF = Buffer.from('%PDF-1.7\n%%EOF\n')
const CHEIE = 'sk-ant-test-NU-E-REALA-0123456789'
const baza = ['--caz', 'aviz_e3', '--doc', 'aviz.pdf', '--prompt', 'p.md', '--nou', NOU]
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const H = (c) => c.repeat(64)

const deSters = []
afterAll(() => { for (const d of deSters) rmSync(d, { recursive: true, force: true }) })
/** Dosar temporar NOU, în forma lui rezolvată (os.tmpdir() poate fi cu nume scurt 8.3, pe care destinația îl refuză). */
function tmp(prefix = 'banc56-') { const d = realpathSync.native(mkdtempSync(join(tmpdir(), prefix))); deSters.push(d); return d }

function lume({ raspunsNou, numarare = 1200, pretNou = true, argumente = [], rad = tmp() } = {}) {
  const apeluri = [], laApel = []
  const dest = destinatie(rad)
  let k = 0
  const acum = () => new Date(Date.UTC(2026, 11, 22, 8, 0, k++)).toISOString()
  const registru = deschideRegistru(dest, { acum })
  const fetchImpl = async (url, init) => {
    const corp = JSON.parse(init.body)
    apeluri.push({ url, corp, antete: init.headers })
    if (url === URL_MESAJE) {
      // în momentul apelului plătit: lacătul e luat și ultima linie din registru = rezervarea ACESTUI apel, fără rezultat
      const linii = readFileSync(join(rad, REGISTRU), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      laApel.push({ lacat: existsSync(join(rad, LACAT)), ultima: linii[linii.length - 1] })
    }
    if (url === URL_NUMARARE) return new Response(JSON.stringify({ input_tokens: numarare }), { status: 200 })
    if (corp.model === NOU && raspunsNou) return raspunsNou()
    return new Response(JSON.stringify({ stop_reason: 'end_turn', usage: { input_tokens: numarare, output_tokens: 50 },
      content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: `Seria 12345, lungime 12,50 m (${corp.model})` }] }), { status: 200 })
  }
  const cfg = citesteArgumente([...baza, ...(pretNou ? ['--pret-nou', '3,15'] : []), ...argumente])
  const dep = {
    fetchImpl, cheie: CHEIE,
    citeste: (p) => (p === 'p.md' ? Buffer.from('Extrage datele.') : p === 'aviz.pdf' ? PDF : Buffer.from('')),
    dest, registru, acum, log: () => {},
  }
  const reg = () => (existsSync(join(rad, REGISTRU)) ? readFileSync(join(rad, REGISTRU), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const platite = () => apeluri.filter((a) => a.url === URL_MESAJE)
  return { apeluri, laApel, cfg, dep, rad, reg, platite }
}

describe('argumente', () => {
  it('implicit: vechi = Sonnet-ul curent din modele.mjs, gândirea omisă, promptul după documente, plafon 1 USD; fără câmp de destinație', () => {
    const c = citesteArgumente(baza)
    expect([c.mod, c.vechi, c.nou, c.gandire, c.locPrompt, c.plafonUsd, c.repetari, c.schema]).toEqual(['banc', MODEL_SONNET, NOU, 'omis', 'user', 1, 1, null])
    expect(Object.keys(c).filter((k) => /iesire|dest|radacina/i.test(k))).toEqual([])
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
  it('P1: destinația NU se poate schimba din linia de comandă (--iesire și orice variantă = argument necunoscut)', () => {
    for (const a of [['--iesire', '.'], ['--iesire', 'C:\\Users\\Public\\paw-data\\out\\modele_56'], ['--destinatie', 'x'], ['--out', 'x']]) {
      expect(() => citesteArgumente([...baza, ...a]), a[0]).toThrow(/argument necunoscut/)
    }
  })
  it('--pret-nou în $ pe 1M → $ pe token', () => {
    expect(citesteArgumente([...baza, '--pret-nou', '0.5,2.5']).pretNou).toEqual({ in: 0.5 / 1e6, out: 2.5 / 1e6 })
  })
  it('reconcilierea: doar --reconciliaza <uuid> --cost-real-usd <x>, nimic altceva', () => {
    expect(citesteArgumente(['--reconciliaza', U(1), '--cost-real-usd', '0.0123'])).toEqual({ mod: 'reconciliere', id: U(1), costUsd: 0.0123 })
    expect(() => citesteArgumente(['--reconciliaza', 'abc', '--cost-real-usd', '1'])).toThrow(/UUID/)
    expect(() => citesteArgumente(['--reconciliaza', U(1), '--cost-real-usd', '-1'])).toThrow()
    expect(() => citesteArgumente(['--reconciliaza', U(1), '--cost-real-usd', '1,5'])).toThrow(/--cost-real-usd/)
    expect(() => citesteArgumente(['--reconciliaza', U(1), '--cost-real-usd', '25'])).toThrow(/--cost-real-usd/)
    expect(() => citesteArgumente(['--reconciliaza', U(1)])).toThrow(/reconciliere/)
    expect(() => citesteArgumente(['--reconciliaza', U(1), '--cost-real-usd', '1', '--iesire', '.'])).toThrow(/reconciliere/)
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

describe('P1 — destinația fixă, verificată după rezolvarea căii', () => {
  it('producția scrie DOAR în paw-data\\out\\modele_56 (constantă, fără opțiune); depProductie nu atinge discul la creare', () => {
    expect(DESTINATIE).toBe(['C:', 'Users', 'Public', 'paw-data', 'out', 'modele_56'].join('\\'))
    expect(depProductie().dest.radacina).toBe(resolve(DESTINATIE))
  })
  it('nume cu separatori / „..” / „:” (flux alternativ NTFS) / gol / adâncime > 2 = refuz, nimic creat în afară', () => {
    const rad = tmp(), afara = tmp(), d = destinatie(rad)
    const n = d.dosarNou('r1')
    expect(n).toBe(join(rad, 'r1'))
    for (const nume of ['..', '.', '', '../x', '..\\x', 'a/b', 'a\\b', 'C:\\x', 'f.txt:ascuns']) {
      expect(() => d.dosarNou(nume), JSON.stringify(nume)).toThrow(/nume nepermis/)
      expect(() => d.scrieNou('r1', nume, 'x'), JSON.stringify(nume)).toThrow(/nume nepermis/)
    }
    expect(() => d.scrieNou('..', 'x.txt', 'x')).toThrow(/nume nepermis/)
    expect(() => d.adaugaLa(join(afara, 'rezumat.csv'), 'x', 'a\n')).toThrow(/nume nepermis/)
    expect(readdirSync(afara)).toEqual([])
    expect(readdirSync(rad)).toEqual(['r1'])
  })
  it('rădăcina = legătură / joncțiune spre alt dosar = refuz înaintea oricărei scrieri', () => {
    const tinta = tmp(), parinte = tmp()
    const leg = join(parinte, 'modele_56')
    symlinkSync(tinta, leg, 'junction')
    const d = destinatie(leg)
    expect(() => d.dosarNou('r1')).toThrow(/legătură|altă parte/)
    expect(() => d.creeazaExclusiv(LACAT, 'x')).toThrow(/legătură|altă parte/)
    expect(readdirSync(tinta)).toEqual([])
  })
  it('un dosar al rulării înlocuit cu o joncțiune spre afară = refuz la scriere; fișier existent = refuz (fără suprascriere)', () => {
    const rad = tmp(), afara = tmp(), d = destinatie(rad)
    symlinkSync(afara, join(rad, 'evadare'), 'junction')
    expect(() => d.scrieNou('evadare', 'raspuns.json', '{}')).toThrow(/nu e un dosar obișnuit/)
    expect(() => d.dosarNou('evadare')).toThrow()
    expect(readdirSync(afara)).toEqual([])
    d.dosarNou('r2'); d.scrieNou('r2', 'a.json', '1')
    expect(() => d.scrieNou('r2', 'a.json', '2')).toThrow(/EEXIST/)
    expect(readFileSync(join(rad, 'r2', 'a.json'), 'utf8')).toBe('1')
    expect(() => d.dosarNou('r2')).toThrow(/EEXIST/)
  })
  it('fișierele cumulate trebuie să fie fișiere obișnuite (rezumat.csv ca dosar / joncțiune = refuz)', () => {
    const rad = tmp(), afara = tmp(), d = destinatie(rad)
    mkdirSync(join(rad, 'rezumat.csv'))
    expect(() => d.adaugaLa('rezumat.csv', 'x\n', 'a\n')).toThrow(/fișier obișnuit/)
    symlinkSync(afara, join(rad, REGISTRU), 'junction')
    expect(() => d.adaugaDurabil(REGISTRU, '{}\n')).toThrow(/fișier obișnuit/)
    expect(readdirSync(afara)).toEqual([])
  })
})

describe('P1 r3 — nimic creat înaintea verificării; hard link-uri refuzate', () => {
  it('părintele destinației (paw-data\\out) = joncțiune spre „repo” și modele_56 lipsă: refuz și modele_56 NU apare în repo', () => {
    const repo = tmp('banc56-repo-'), sus = tmp()
    symlinkSync(repo, join(sus, 'out'), 'junction')
    const d = destinatie(join(sus, 'out', 'modele_56'))
    expect(() => d.dosarNou('r1')).toThrow(/legătură|altă parte/)
    expect(() => d.creeazaExclusiv(LACAT, 'x')).toThrow(/legătură|altă parte/)
    expect(() => d.adaugaLa('rezumat.csv', 'x\n', 'a\n')).toThrow(/legătură|altă parte/)
    expect(readdirSync(repo)).toEqual([])
  })
  it('o componentă mai sus = joncțiune (părintele e dosar obișnuit, dar se rezolvă în altă parte): refuz, nimic creat', () => {
    const repo = tmp('banc56-repo-'), sus = tmp()
    mkdirSync(join(repo, 'out'))
    symlinkSync(repo, join(sus, 'paw-data'), 'junction')
    const d = destinatie(join(sus, 'paw-data', 'out', 'modele_56'))
    expect(() => d.dosarNou('r1')).toThrow(/altă parte/)
    expect(readdirSync(join(repo, 'out'))).toEqual([])
  })
  it('părintele lipsă = refuz, fără crearea lanțului de dosare; părinte bun + rădăcină lipsă = se creează doar rădăcina', () => {
    const sus = tmp()
    expect(() => destinatie(join(sus, 'lipsa', 'modele_56')).dosarNou('r1')).toThrow(/nu există/)
    expect(readdirSync(sus)).toEqual([])
    const d = destinatie(join(sus, 'modele_56'))
    d.dosarNou('r1')
    expect(readdirSync(sus)).toEqual(['modele_56'])
    expect(readdirSync(join(sus, 'modele_56'))).toEqual(['r1'])
  })
  it('rezumat.csv / registrul = hard link spre un fișier din „repo”: refuz, fișierul din repo rămâne neatins', () => {
    const rad = tmp(), repo = tmp('banc56-repo-'), d = destinatie(rad)
    const tinta = join(repo, 'fisier_repo.txt')
    writeFileSync(tinta, 'original\n')
    linkSync(tinta, join(rad, 'rezumat.csv'))
    linkSync(tinta, join(rad, REGISTRU))
    expect(() => d.adaugaLa('rezumat.csv', 'x\n', 'a\n')).toThrow(/un singur nume/)
    expect(() => d.adaugaDurabil(REGISTRU, '{}\n')).toThrow(/un singur nume/)
    expect(() => d.citesteText(REGISTRU)).toThrow(/un singur nume/)
    expect(() => d.verificaCumulat('rezumat.csv')).toThrow(/un singur nume/)
    expect(readFileSync(tinta, 'utf8')).toBe('original\n')
  })
  it('verificarea e pe handle-ul deschis: fișier cu hard link sau altul decât cel din dosar = refuz; fișierul simplu trece', () => {
    const rad = tmp(), repo = tmp('banc56-repo-')
    const simplu = join(rad, 'simplu.txt'), legat = join(repo, 'legat.txt'), altul = join(rad, 'altul.txt')
    writeFileSync(simplu, 'a'); writeFileSync(legat, 'b'); writeFileSync(altul, 'c')
    linkSync(legat, join(rad, 'link.txt'))
    const cu = (p, q, f) => { const fd = openSync(p, 'r'); try { return f(fd, q) } finally { closeSync(fd) } }
    expect(() => cu(simplu, simplu, verificaHandle)).not.toThrow()
    expect(() => cu(join(rad, 'link.txt'), join(rad, 'link.txt'), verificaHandle)).toThrow(/un singur nume/)
    expect(() => cu(altul, simplu, verificaHandle)).toThrow(/înlocuit/)   // handle pe alt fișier decât intrarea verificată
  })
  it('rularea cu registrul sau rezumatul = hard link: refuz ÎNAINTEA oricărui apel plătit, fișierul din repo neatins', async () => {
    for (const nume of [REGISTRU, 'rezumat.csv']) {
      const rad = tmp(), repo = tmp('banc56-repo-')
      const tinta = join(repo, 'fisier_repo.txt')
      writeFileSync(tinta, nume === REGISTRU ? '' : 'original\n')
      linkSync(tinta, join(rad, nume))
      const w = lume({ rad })
      await expect(ruleaza(w.cfg, w.dep), nume).rejects.toThrow(/un singur nume/)
      expect(w.platite(), nume).toEqual([])
      expect(readFileSync(tinta, 'utf8'), nume).toBe(nume === REGISTRU ? '' : 'original\n')
      expect(existsSync(join(rad, LACAT)), nume).toBe(false)
    }
  })
})

describe('P1 / L22 — registrul de cost (stare)', () => {
  const rez = (id, cost, ident = H('a'), extra = {}) => JSON.stringify({ tip: 'rezervare', id, identitate: ident, model: 'm', repetare: 1, caz: 'c', cost_maxim_usd: cost, ...extra })
  const rzt = (id, stare, cost) => JSON.stringify({ tip: 'rezultat', id, stare, status_http: 200, cost_real_usd: cost })
  const rec = (id, cost) => JSON.stringify({ tip: 'reconciliere', id, cost_usd: cost })
  const txt = (...l) => l.join('\n') + '\n'

  it('angajat = rezervare deschisă (maxim) + ok cu usage (real) + ok fără usage (maxim) + necunoscut (maxim) + eșec 4xx (0) + reconciliat (dat)', () => {
    const s = stareRegistru(txt(
      rez(U(1), 0.5, H('1')),                          // deschisă (crash în timpul apelului) → 0,5
      rez(U(2), 0.5, H('2')), rzt(U(2), 'ok', 0.01),   // → 0,01
      rez(U(3), 0.5, H('3')), rzt(U(3), 'ok', null),   // usage lipsă → 0,5
      rez(U(4), 0.5, H('4')), rzt(U(4), 'necunoscut', null), // → 0,5
      rez(U(5), 0.5, H('5')), rzt(U(5), 'esec', null), // → 0
      rez(U(6), 0.5, H('6')), rzt(U(6), 'necunoscut', null), rec(U(6), 0.02), // → 0,02
      rez(U(7), 0.5, H('7')), rec(U(7), 0),            // deschisă, reconciliată la 0 → 0
    ))
    expect(s.angajat).toBeCloseTo(0.5 + 0.01 + 0.5 + 0.5 + 0 + 0.02 + 0, 12)
    expect(s.nerezolvate.map((e) => e.id)).toEqual([U(1), U(3), U(4)])
    expect(stareRegistru(null)).toMatchObject({ angajat: 0, nerezolvate: [] })
    expect(stareRegistru('')).toMatchObject({ angajat: 0, nerezolvate: [] })
  })
  it('registru stricat = refuz (fail-closed): linie neterminată, nu e JSON, rezultat fără rezervare / dublu, reconciliere pe rezolvat, tip / stare / cost invalid', () => {
    const r = (t) => () => stareRegistru(t)
    expect(r(rez(U(1), 0.5))).toThrow(/neterminată/)
    expect(r(txt('{nu json'))).toThrow(/nu e JSON/)
    expect(r(txt(rzt(U(1), 'ok', 0.1)))).toThrow(/fără rezervare/)
    expect(r(txt(rez(U(1), 0.5), rez(U(1), 0.5)))).toThrow(/rezervare dublă/)
    expect(r(txt(rez(U(1), 0.5), rzt(U(1), 'ok', 0.1), rzt(U(1), 'ok', 0.1)))).toThrow(/al doilea rezultat/)
    expect(r(txt(rez(U(1), 0.5), rzt(U(1), 'ok', 0.1), rec(U(1), 0)))).toThrow(/deja rezolvat/)
    expect(r(txt(rez(U(1), 0.5), rzt(U(1), 'esec', 0.1)))).toThrow(/cost real/)
    expect(r(txt(rez(U(1), 0.5), rzt(U(1), 'gata', 0.1)))).toThrow(/stare/)
    expect(r(txt(rez(U(1), 0)))).toThrow(/incompletă/)
    expect(r(txt(rez(U(1), 0.5, 'x')))).toThrow(/incompletă/)
    expect(r(txt(JSON.stringify({ tip: 'altceva', id: U(1) })))).toThrow(/tip necunoscut/)
    expect(r(txt(JSON.stringify({ tip: 'rezervare', id: 'x' })))).toThrow(/id valid/)
  })
})

describe('P1 / L22 — lacătul registrului', () => {
  it('al doilea deținător refuză cât e luat; după eliberare se poate lua; citirea / scrierea cer lacătul', () => {
    const rad = tmp(), d = destinatie(rad)
    const a = deschideRegistru(d, { pid: 111 }), b = deschideRegistru(d, { pid: 222 })
    expect(() => a.stare()).toThrow(/lacăt/)
    expect(() => a.scrie({})).toThrow(/lacăt/)
    a.ia()
    expect(() => b.ia()).toThrow(/ocupat \(pid 111/)
    a.elibereaza()
    expect(existsSync(join(rad, LACAT))).toBe(false)
    b.ia(); b.elibereaza()
  })
  it('elibereaza șterge DOAR lacătul propriu (un lacăt pus între timp de altcineva rămâne)', () => {
    const rad = tmp(), d = destinatie(rad), a = deschideRegistru(d)
    a.ia()
    writeFileSync(join(rad, LACAT), JSON.stringify({ token: 'altul', pid: 9 }) + '\n')
    a.elibereaza()
    expect(existsSync(join(rad, LACAT))).toBe(true)
  })
  it('două PROCESE reale pornite deodată: exact unul ia lacătul, celălalt refuză', async () => {
    const rad = tmp(), sync = tmp('banc56-sync-')
    const mod = pathToFileURL(resolve(__dirname, 'compara_56.mjs')).href
    const cod = `
      import { destinatie, deschideRegistru } from ${JSON.stringify(mod)};
      import { existsSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const { RAD, SYNC, NR } = process.env;
      writeFileSync(join(SYNC, 'gata-' + NR), '1');
      const t0 = Date.now();
      while (!existsSync(join(SYNC, 'start'))) { if (Date.now() - t0 > 20000) { console.log('fara-start'); process.exit(3) } }
      const r = deschideRegistru(destinatie(RAD));
      try { r.ia() } catch (e) { console.log(/ocupat/.test(e.message) ? 'ocupat' : 'eroare ' + e.message); process.exit(0) }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
      r.elibereaza(); console.log('ok');`
    const porneste = (nr) => new Promise((res, rej) => execFile(process.execPath, ['--input-type=module', '-e', cod],
      { env: { ...process.env, RAD: rad, SYNC: sync, NR: String(nr) }, timeout: 30000 }, (e, out) => (e ? rej(e) : res(out.trim()))))
    const p = [porneste(1), porneste(2)]
    const t0 = Date.now()
    while (!(existsSync(join(sync, 'gata-1')) && existsSync(join(sync, 'gata-2')))) {
      if (Date.now() - t0 > 20000) throw new Error('procesele nu au pornit')
      await new Promise((r) => setTimeout(r, 20))
    }
    writeFileSync(join(sync, 'start'), '1')
    expect((await Promise.all(p)).sort()).toEqual(['ocupat', 'ok'])
    expect(existsSync(join(rad, LACAT))).toBe(false)
  }, 40000)
})

describe('rularea (fetch fals, registru real)', () => {
  it('fără cheie în mediu = oprire înaintea oricărui apel, nimic scris', async () => {
    const w = lume()
    await expect(ruleaza(w.cfg, { ...w.dep, cheie: undefined })).rejects.toThrow(/ANTHROPIC_API_KEY/)
    await expect(ruleaza(w.cfg, { ...w.dep, cheie: '  ' })).rejects.toThrow(/ANTHROPIC_API_KEY/)
    expect(w.apeluri).toEqual([])
    expect(readdirSync(w.rad)).toEqual([])
  })
  it('modelul nou fără tarif = oprire înaintea oricărui apel (nici numărare)', async () => {
    const w = lume({ pretNou: false })
    await expect(ruleaza(w.cfg, w.dep)).rejects.toThrow(/tarif necunoscut/)
    expect(w.apeluri).toEqual([])
  })
  it('costul maxim peste plafon = doar numărările gratuite, zero apeluri plătite, nicio rezervare, lacăt eliberat', async () => {
    const w = lume({ numarare: 400_000 })   // 400K × 3 $/M = 1,2 USD doar pe modelul nou > plafonul de 1 USD
    await expect(ruleaza(w.cfg, w.dep)).rejects.toThrow(/depășește plafonul total/)
    expect(w.apeluri.map((a) => a.url)).toEqual([URL_NUMARARE, URL_NUMARARE])
    expect(readdirSync(w.rad)).toEqual([])
  })
  it('doar estimare = numărări, fără apel plătit, fără rezervare', async () => {
    const w = lume()
    const r = await ruleaza({ ...w.cfg, doarEstimare: true }, w.dep)
    expect(r).toMatchObject({ estimare: true, angajat: 0 })
    expect(w.platite()).toEqual([])
    expect(w.reg()).toEqual([])
    expect(existsSync(join(w.rad, LACAT))).toBe(false)
  })
  it('drumul fericit: rezervare durabilă ÎNAINTEA fiecărui apel (sub lacăt), rezultat după; același corp; rezumat CSV cu antet o dată; cheia nicăieri', async () => {
    const w = lume()
    const r = await ruleaza(w.cfg, w.dep)
    const mesaje = w.platite()
    expect(mesaje.map((a) => a.corp.model)).toEqual([MODEL_SONNET, NOU])
    const { model: _a, ...c1 } = mesaje[0].corp, { model: _b, ...c2 } = mesaje[1].corp
    expect(c1).toEqual(c2)
    expect(w.laApel.map((x) => [x.lacat, x.ultima.tip, x.ultima.model])).toEqual([[true, 'rezervare', MODEL_SONNET], [true, 'rezervare', NOU]])
    expect(w.laApel[0].ultima.identitate).toBe(identitateApel(mesaje[0].corp, 1))
    expect(w.apeluri.every((a) => a.antete['x-api-key'] === CHEIE)).toBe(true)
    expect(r.rezultate.map((x) => [x.model, x.stare, x.cost_usd])).toEqual([[MODEL_SONNET, 'ok', 0.0029], [NOU, 'ok', 0.00435]])
    const reg = w.reg()
    expect(reg.map((x) => x.tip)).toEqual(['rezervare', 'rezultat', 'rezervare', 'rezultat'])
    expect(reg[0].cost_maxim_usd).toBeCloseTo(1200 * 2e-6 + 8000 * 10e-6, 12)
    expect(reg[1]).toMatchObject({ id: reg[0].id, stare: 'ok' }); expect(reg[1].cost_real_usd).toBeCloseTo(0.0029, 12)
    expect(r.dosar.startsWith(w.rad)).toBe(true)
    const csv = readFileSync(join(w.rad, 'rezumat.csv'), 'utf8').split('\n').filter(Boolean)
    expect(csv[0]).toBe(COLOANE_REZUMAT.join(',')); expect(csv).toHaveLength(3)
    for (const f of [join(w.rad, REGISTRU), join(w.rad, 'rezumat.csv'), ...readdirSync(r.dosar).map((n) => join(r.dosar, n))]) {
      expect(readFileSync(f, 'utf8'), f).not.toContain(CHEIE)
    }
    expect(JSON.parse(readFileSync(join(r.dosar, 'cerere.json'), 'utf8')).documente[0].sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(existsSync(join(w.rad, LACAT))).toBe(false)
  })
  it('plafonul e TOTAL între rulări: a doua rulare cu același plafon refuză dacă angajatul + maximul îl depășește (zero apeluri plătite)', async () => {
    const rad = tmp()
    const a = lume({ rad, argumente: ['--max-tokens', '100', '--plafon-usd', '0.01'] })
    await ruleaza(a.cfg, a.dep)                  // real 0,00725 USD; maximul rulării 0,0085 USD
    expect(a.platite()).toHaveLength(2)
    const b = lume({ rad, argumente: ['--max-tokens', '100', '--plafon-usd', '0.01'] })
    await expect(ruleaza(b.cfg, b.dep)).rejects.toThrow(/deja angajat 0\.007[23] USD.*plafonul total 0\.01 USD/)
    expect(b.platite()).toEqual([])
    const c = lume({ rad, argumente: ['--max-tokens', '100', '--plafon-usd', '0.02'] })
    await ruleaza(c.cfg, c.dep)
    expect(c.platite()).toHaveLength(2)
  })
  it('două rulări pornite deodată în același dosar: a doua refuză pe lacăt, fără niciun apel plătit al ei', async () => {
    const rad = tmp()
    const a = lume({ rad }), b = lume({ rad })
    const r = await Promise.allSettled([ruleaza(a.cfg, a.dep), ruleaza(b.cfg, b.dep)])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    const pierde = r[0].status === 'rejected' ? 0 : 1
    expect(r[pierde].reason.message).toMatch(/ocupat/)
    expect([a, b][pierde].platite()).toEqual([]); expect([a, b][1 - pierde].platite()).toHaveLength(2)
    expect(stareRegistru(readFileSync(join(rad, REGISTRU), 'utf8')).intrari.size).toBe(2)
  })
  it('5xx / rețea pe modelul nou = „necunoscut”, rezervarea rămâne la costul maxim, FĂRĂ reîncercare; reluarea refuză până la reconciliere', async () => {
    for (const raspunsNou of [() => new Response('supraîncărcat', { status: 529 }), () => { throw new TypeError('fetch failed') }]) {
      const rad = tmp()
      const w = lume({ rad, raspunsNou })
      const r = await ruleaza(w.cfg, w.dep)
      expect(w.platite()).toHaveLength(2)
      expect(r.rezultate.find((x) => x.model === NOU)).toMatchObject({ stare: 'necunoscut', cost_usd: null })
      expect(r.rezultate.find((x) => x.model === MODEL_SONNET).stare).toBe('ok')
      const idNec = r.rezultate.find((x) => x.model === NOU).rezervare
      const s = stareRegistru(readFileSync(join(rad, REGISTRU), 'utf8'))
      expect(s.nerezolvate.map((e) => e.id)).toEqual([idNec])
      expect(s.angajat).toBeCloseTo(0.0029 + 1200 * 3e-6 + 8000 * 15e-6, 12)
      // aceeași comandă din nou: refuz înaintea oricărui apel plătit (nu se reia automat)
      const w2 = lume({ rad })
      await expect(ruleaza(w2.cfg, w2.dep)).rejects.toThrow(new RegExp(`necunoscut.*${idNec}`))
      expect(w2.platite()).toEqual([])
      // un om reconciliază cu costul din consolă → rularea e din nou posibilă, iar angajatul folosește costul dat
      const w3 = lume({ rad })
      expect(reconciliaza(w3.dep.registru, idNec, 0.004, w3.dep.acum)).toEqual({ id: idNec, cost_usd: 0.004 })
      expect(() => reconciliaza(w3.dep.registru, idNec, 0.004, w3.dep.acum)).toThrow(/nu e nerezolvată/)
      expect(() => reconciliaza(w3.dep.registru, U(99), 0.004, w3.dep.acum)).toThrow(/nu există/)
      expect(existsSync(join(rad, LACAT))).toBe(false)
      await ruleaza(w3.cfg, w3.dep)
      expect(w3.platite()).toHaveLength(2)
    }
  })
  it('crash după apel (rezultatul nu se mai poate scrie): rezervarea rămâne deschisă la costul maxim, lacătul se eliberează, reluarea refuză', async () => {
    const rad = tmp()
    const w = lume({ rad })
    let n = 0
    const orig = w.dep.dest.adaugaDurabil
    w.dep.dest.adaugaDurabil = (nume, linie) => { if (JSON.parse(linie).tip === 'rezultat' && ++n === 1) throw new Error('disc plin'); return orig(nume, linie) }
    await expect(ruleaza(w.cfg, w.dep)).rejects.toThrow(/disc plin/)
    expect(w.platite()).toHaveLength(1)
    expect(existsSync(join(rad, LACAT))).toBe(false)
    const s = stareRegistru(readFileSync(join(rad, REGISTRU), 'utf8'))
    expect(s.nerezolvate).toHaveLength(1)
    expect(s.angajat).toBeCloseTo(1200 * 2e-6 + 8000 * 10e-6, 12)
    const w2 = lume({ rad })
    await expect(ruleaza(w2.cfg, w2.dep)).rejects.toThrow(/necunoscut/)
    expect(w2.platite()).toEqual([])
  })
  it('4xx pe modelul nou (ex. parametru respins) = „esec” cu mesajul API-ului scurtat, fără cheie; cost 0, nu blochează reluarea', async () => {
    const rad = tmp()
    const w = lume({ rad, raspunsNou: () => new Response(JSON.stringify({ error: { message: `thinking.type invalid ${CHEIE}` } }), { status: 400 }) })
    const r = await ruleaza(w.cfg, w.dep)
    const nou = r.rezultate.find((x) => x.model === NOU)
    expect(nou).toMatchObject({ stare: 'esec', status_http: 400 })
    expect(nou.eroare).toContain('thinking.type invalid'); expect(nou.eroare).not.toContain(CHEIE)
    const s = stareRegistru(readFileSync(join(rad, REGISTRU), 'utf8'))
    expect(s.nerezolvate).toEqual([]); expect(s.angajat).toBeCloseTo(0.0029, 12)
    for (const f of readdirSync(r.dosar)) expect(readFileSync(join(r.dosar, f), 'utf8')).not.toContain(CHEIE)
  })
})
