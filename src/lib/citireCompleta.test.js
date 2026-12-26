// Ajutorul comun de citire completă (audit 26.12.2026 D1/D3/D5/D6/D8/D14): până la pagina goală, eroarea se aruncă, niciodată listă parțială tăcută.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { citesteToate, citesteToateRange, ordinePontaj, ordineCantitati, mesajCitireIncompleta, generatieNoua } from './citireCompleta.js'

// client fals: un tabel cu `n` rânduri (id 1..n), servit cu plafonul `plafon` pe cerere (ca max-rows din PostgREST), indiferent de limit
function clientFals(randuri, { plafon = 1000, eroareLaPagina = null } = {}) {
  const apeluri = []
  const fabrica = () => {
    const q = { _gt: null, _limit: null, _range: null }
    q.order = () => q
    q.limit = n => { q._limit = n; return q }
    q.gt = (_c, v) => { q._gt = v; return q }
    q.range = (a, b) => { q._range = [a, b]; return q }
    q.then = (ok, ko) => {
      apeluri.push({ gt: q._gt, limit: q._limit, range: q._range })
      if (eroareLaPagina != null && apeluri.length === eroareLaPagina) return Promise.resolve({ data: null, error: { message: 'timeout pagina ' + eroareLaPagina } }).then(ok, ko)
      let r = randuri
      if (q._gt != null) r = r.filter(x => x.id > q._gt)
      if (q._range) r = r.slice(q._range[0], q._range[1] + 1)
      r = r.slice(0, Math.min(plafon, q._limit ?? Infinity, q._range ? q._range[1] - q._range[0] + 1 : Infinity))
      return Promise.resolve({ data: r, error: null }).then(ok, ko)
    }
    return q
  }
  return { fabrica, apeluri }
}
const tabel = n => Array.from({ length: n }, (_, i) => ({ id: i + 1 }))

describe('citesteToate (keyset pe id)', () => {
  it('3523 rânduri cu plafon de 1000 pe cerere: vin TOATE (codul vechi cu .limit(50000) primea 1000)', async () => {
    const { fabrica, apeluri } = clientFals(tabel(3523))
    const r = await citesteToate(fabrica)
    expect(r.length).toBe(3523)
    expect(r[3522].id).toBe(3523)
    expect(apeluri.length).toBe(5)   // 1000 + 1000 + 1000 + 523, apoi pagina goală care oprește (nu „mai puțin de 1000”)
    expect(apeluri.map(a => a.gt)).toEqual([null, 1000, 2000, 3000, 3523])
  })
  it('se oprește la pagina GOALĂ, nu la „mai puțin de 1000” (un plafon mai mic decât pasul nu taie)', async () => {
    const { fabrica, apeluri } = clientFals(tabel(2500), { plafon: 700 })
    expect((await citesteToate(fabrica)).length).toBe(2500)
    expect(apeluri.length).toBe(5)   // 700, 700, 700, 400, apoi pagina goală
  })
  it('o pagină picată ARUNCĂ (codul vechi: `if(!p||p.length===0)break` lua eroarea drept sfârșit de date și continua cu lista parțială)', async () => {
    const { fabrica } = clientFals(tabel(2500), { eroareLaPagina: 2 })
    await expect(citesteToate(fabrica)).rejects.toMatchObject({ message: 'timeout pagina 2' })
  })
})

describe('citesteToateRange (poziție, pentru vederi fără id)', () => {
  it('citește până la pagina goală și avansează cu câte rânduri au venit', async () => {
    const { fabrica, apeluri } = clientFals(tabel(1684), { plafon: 1000 })
    expect((await citesteToateRange(fabrica)).length).toBe(1684)
    expect(apeluri.map(a => a.range)).toEqual([[0, 999], [1000, 1999], [1684, 2683]])
  })
  it('eroarea se aruncă; peste plafonul maxim se aruncă „trunchiat”', async () => {
    await expect(citesteToateRange(clientFals(tabel(10), { eroareLaPagina: 1 }).fabrica)).rejects.toMatchObject({ message: 'timeout pagina 1' })
    await expect(citesteToateRange(clientFals(tabel(30)).fabrica, 10, 15)).rejects.toThrow(/trunchiat/)
  })
})

describe('ordini în client (în locul .order() din cererile vechi)', () => {
  it('pontaj: angajat, zi, id', () => {
    const r = [{ id: 3, employee_id: 2, date: '2026-12-02' }, { id: 1, employee_id: 2, date: '2026-12-01' }, { id: 2, employee_id: 1, date: '2026-12-05' }]
    expect([...r].sort(ordinePontaj).map(x => x.id)).toEqual([2, 1, 3])
  })
  it('cantități: ordine crescător, NULL la sfârșit, apoi id', () => {
    const r = [{ id: 1, ordine: null }, { id: 2, ordine: 5 }, { id: 3, ordine: 2 }, { id: 4, ordine: 5 }]
    expect([...r].sort(ordineCantitati).map(x => x.id)).toEqual([3, 2, 4, 1])
  })
  it('mesajul spune ce a picat și că nu s-a salvat nimic', () => {
    expect(mesajCitireIncompleta('Pontajul lunii', { message: 'timeout' })).toBe('Pontajul lunii nu s-a putut citi complet (timeout). Nimic nu a fost calculat sau salvat — reîncearcă.')
  })
})

describe('D6 — buclele manuale din Pontaj au dispărut', () => {
  const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
  it('nicio buclă `if(!p||p.length===0)break` / `page.length < 1000` pe pontaj_records (o pagină picată = nimic salvat, cu mesaj)', () => {
    expect(app).not.toMatch(/if\s*\(\s*!p\s*\|\|\s*p\.length\s*===\s*0\s*\)\s*break/)
    expect(app).not.toMatch(/if \(!page \|\| page\.length === 0\) break/)
    expect((app.match(/catch\s*\(e\)\s*\{\s*(if\(!actuala\(\)\) return; )?showToast\(mesajCitireIncompleta\('Pontajul/g) || []).length).toBe(6)   // plată, ordine, raport lunar (cu generație), export diurne, BT, suplimente
  })
})

describe('generația încărcării (L24; review #1530 r2 P1/P2): răspunsul vechi nu se aplică peste cel nou', () => {
  // simulează ecranul: `aplica` e ce ar face loadReport după await (setData / eroare / setLoad(false))
  const ecran = () => {
    const ref = { current: 0 }, stare = { date: 'nimic', incarca: false, erori: [] }
    const incarca = async (luna, promisiune) => {
      stare.incarca = true; stare.date = []
      const actuala = generatieNoua(ref)
      try { const d = await promisiune; if (!actuala()) return; stare.date = d; stare.incarca = false }
      catch (e) { if (!actuala()) return; stare.erori.push(`${luna}: ${e.message}`); stare.incarca = false }
    }
    return { stare, incarca }
  }
  const amanat = () => { let ok, nu; const p = new Promise((a, b) => { ok = a; nu = b }); return { p, ok, nu } }
  it('A pornește, B pornește, B pică, A termină → raportul rămâne GOL cu eroarea lui B (codul din r1 lăsa datele lui A exportabile sub filtrele lui B)', async () => {
    const { stare, incarca } = ecran()
    const a = amanat(), b = amanat()
    const pa = incarca('A', a.p), pb = incarca('B', b.p)
    b.nu(new Error('timeout')); await pb
    expect(stare).toMatchObject({ date: [], incarca: false, erori: ['B: timeout'] })
    a.ok(['rânduri A']); await pa
    expect(stare).toMatchObject({ date: [], incarca: false, erori: ['B: timeout'] })   // A nu mai scrie nimic
  })
  it('A pornește, B pornește, A pică, B termină → datele lui B, fără eroarea lui A și fără „se încarcă” blocat', async () => {
    const { stare, incarca } = ecran()
    const a = amanat(), b = amanat()
    const pa = incarca('A', a.p), pb = incarca('B', b.p)
    a.nu(new Error('x')); await pa
    expect(stare).toMatchObject({ date: [], incarca: true, erori: [] })   // A e veche: nu raportează, nu oprește „se încarcă” al lui B
    b.ok(['rânduri B']); await pb
    expect(stare).toMatchObject({ date: ['rânduri B'], incarca: false, erori: [] })
  })
  it('ecranele folosesc garda după FIECARE await: Raport Lunar (App.jsx) și Cantități (licitația curentă + generația)', () => {
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect(app).toMatch(/const actuala=generatieNoua\(genRaport\)/)
    expect((app.match(/if\(!actuala\(\)\) return/g) || []).length).toBe(4)   // eroarea pontajului, pontajul citit, angajații, înainte de setData
    const cant = readFileSync(new URL('../OfertareCantitati.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect(cant).toMatch(/const licCurenta = useRef\(licId\)\n\s*useLayoutEffect\(\(\) => \{ licCurenta\.current = licId \}, \[licId\]\)[^\n]*\n\s*useEffect\(\(\) => \(\) => \{ genLoad\.current\+\+ \}, \[\]\)[^\n]*\n\s*const load = async \(\) => \{\n\s*const id = licId\n\s*if \(!id \|\| id !== licCurenta\.current\) return\n\s*const gen = generatieNoua\(genLoad\)\n\s*const actuala = \(\) => gen\(\) && id === licCurenta\.current/)
    expect((cant.match(/if \(!actuala\(\)\) return/g) || []).length).toBe(2)   // rezultat + eroare
    expect(cant).toMatch(/useEffect\(\(\) => \{ setCant\(null\); setNrClar\(null\); load\(\) \}, \[licId\]\)/)
  })
})
