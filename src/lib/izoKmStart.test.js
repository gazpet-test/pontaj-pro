// TKT-2026-0401 — km start al pachetului provizoriu: propunerea din pachetul precedent, citirea km-ului scris de om,
// salvarea cu CAS (un singur UPDATE; recalculul pozițiilor îl face trigger-ul BD). Valorile așteptate sunt calculate de mână
// din regula owner-ului (sfârșit = km start + lungimea totală), nu din codul testat (L25).
import { describe, it, expect } from 'vitest'
import { propuneKmStart, textPropunere, citesteKmStart, salveazaKmStart, efecteSchimbare, citestePacheteTronson, recitestePachet } from './izoKmStart.js'
import { verificaExport } from './izoNdt.js'

const TR = { id: 7, cod: 'T7', km_start_m: 1000, km_end_m: 9000 }
const P = (id, numar_document, km_start_m, total_lungime_m, extra = {}) =>
  ({ id, tronson_id: 7, numar_document, cod_document_full: `GZ${String(numar_document).padStart(5, '0')}`, parent_pachet_id: null, km_start_m, total_lungime_m, status: 'draft', tip_pachet: 'lansare_conducta', ...extra })

describe('propuneKmStart — pachet nou', () => {
  it('primul pachet de pe tronson pornește de la începutul tronsonului', () => {
    expect(propuneKmStart({ pachete: [], tronson: TR })).toMatchObject({ valoare: 1000, motiv: 'inceput_tronson' })
  })
  it('al doilea pachet pornește unde s-a terminat primul (1000 + 236,40 → 1236)', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 236.4)], tronson: TR })
    expect(r).toMatchObject({ valoare: 1236, motiv: 'pachet_precedent' })
    expect(r.sursa).toMatchObject({ id: 1, cod: 'GZ00001', km_start_m: 1000 })
  })
  it('după o porțiune sărită: pornește de la sfârșitul celui mai avansat pachet (2500 + 120,6 → 2621), nu de la cumulul lungimilor', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 236.4), P(2, 2, 2500, 120.6)], tronson: TR })
    expect(r.valoare).toBe(2621)
    expect(r.sursa.id).toBe(2)
  })
  it('ordinea primită nu contează', () => {
    const a = [P(1, 1, 1000, 200), P(2, 2, 1200, 300), P(3, 3, 1500, 50)]
    expect(propuneKmStart({ pachete: a, tronson: TR }).valoare).toBe(1550)
    expect(propuneKmStart({ pachete: [...a].reverse(), tronson: TR }).valoare).toBe(1550)
  })
  it('ignoră pachetele altui tronson, pachetul final al tronsonului și pe cele respinse', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 200), P(9, 9, 5000, 10, { tronson_id: 8 }),
      P(4, 4, 8000, 900, { tip_pachet: 'final_tronson' }), P(5, 5, 3000, 100, { status: 'respins' })], tronson: TR })
    expect(r.valoare).toBe(1200)
  })
  it('lungimea venită ca text zecimal din PostgREST se citește; km-ul lipsă nu e 0 (L18)', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, '200.50'), P(2, 2, null, 300)], tronson: TR })
    expect(r).toMatchObject({ valoare: 1201, faraKm: 1 })   // 1200,5 → rotunjit la metru (ca poz_km_m)
    expect(textPropunere(r)).toMatch(/Un pachet anterior nu are km start/)
  })
  it('precedenți toți fără km → nicio propunere (nu începutul tronsonului)', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, null, 300)], tronson: TR })
    expect(r).toMatchObject({ valoare: null, motiv: 'necunoscut', faraKm: 1 })
  })
  it('tronson fără km și fără pachete → necunoscut', () => {
    expect(propuneKmStart({ pachete: [], tronson: { id: 7, km_start_m: null } })).toMatchObject({ valoare: null, motiv: 'necunoscut' })
  })
  it('datele vechi (toate pachetele de la începutul tronsonului) sunt semnalate ca suprapuse', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 200), P(2, 2, 1000, 300)], tronson: TR })
    expect(r).toMatchObject({ valoare: 1300, suprapuse: 2 })
    expect(textPropunere(r)).toMatch(/2 pachete anterioare pornesc de la același km/)
  })
  it('la egalitate de sfârșit alege pachetul cu numărul de document mai mare', () => {
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 200), P(2, 2, 1100, 100)], tronson: TR })
    expect(r.valoare).toBe(1200)
    expect(r.sursa.id).toBe(2)
  })
})

describe('propuneKmStart — pachet existent (corectarea km-ilor vechi)', () => {
  const vechi = [P(1, 1, 1000, 200), P(2, 2, 1000, 300), P(3, 3, 1000, 150)]   // starea dinaintea reparației: toate de la 1000
  it('se sprijină doar pe pachetele create înaintea lui', () => {
    expect(propuneKmStart({ pachete: vechi, tronson: TR, pachet: vechi[1] }).valoare).toBe(1200)
    expect(propuneKmStart({ pachete: vechi, tronson: TR, pachet: vechi[0] })).toMatchObject({ valoare: 1000, motiv: 'inceput_tronson' })
  })
  it('corectând în ordine, fiecare propunere vine din cele deja corectate', () => {
    const dupa2 = [vechi[0], { ...vechi[1], km_start_m: 1200 }, vechi[2]]
    expect(propuneKmStart({ pachete: dupa2, tronson: TR, pachet: dupa2[2] }).valoare).toBe(1500)
  })
  it('o revizie nu pornește de la sfârșitul originalului ei', () => {
    const rev = P(5, 5, 1200, 300, { parent_pachet_id: 2, revizie: 1 })
    const r = propuneKmStart({ pachete: [P(1, 1, 1000, 200), P(2, 2, 1200, 300), rev], tronson: TR, pachet: rev })
    expect(r.valoare).toBe(1200)
    expect(r.sursa.id).toBe(1)
  })
  it('pachet existent fără număr de document → necunoscut', () => {
    const p = P(6, null, 1000, 10)
    expect(propuneKmStart({ pachete: [P(1, 1, 1000, 200), p], tronson: TR, pachet: p })).toMatchObject({ valoare: null, motiv: 'necunoscut' })
  })
})

describe('propunerea nu contrazice verificarea golului de km de la exportul IZO (aceeași definiție, L19)', () => {
  it('pachetul pornit la propunere nu are „gol_km” față de precedent; unul sărit are', () => {
    const ant = P(1, 1, 1000, 236.4)
    const kmProp = propuneKmStart({ pachete: [ant], tronson: TR }).valoare
    const fara = verificaExport({ pachet: { km_start_m: kmProp }, randuri: [], stare: { suduri: {} }, metodeObligatorii: [], pachetAnterior: ant, tronson: 7, eliminate: [] })
    expect(fara.avertismente.map(a => a.cod)).not.toContain('gol_km')
    const sarit = verificaExport({ pachet: { km_start_m: kmProp + 80 }, randuri: [], stare: { suduri: {} }, metodeObligatorii: [], pachetAnterior: ant, tronson: 7, eliminate: [] })
    expect(sarit.avertismente.map(a => a.cod)).toContain('gol_km')
  })
})

describe('citesteKmStart', () => {
  it('formele km+metri și metri', () => {
    expect(citesteKmStart('1+250', TR)).toEqual({ valoare: 1250 })
    expect(citesteKmStart(' 1250 ', TR)).toEqual({ valoare: 1250 })
    expect(citesteKmStart('', TR)).toEqual({ valoare: null })
  })
  it('refuză formele ambigue (zecimale, separatori, km incomplet) — nu ghicește', () => {
    for (const s of ['1,25', '1.250', '1+25', '1+2500', '-5', 'abc', '1 + 250']) expect(citesteKmStart(s, TR).eroare).toBeTruthy()
  })
  it('în afara tronsonului = avertisment, nu refuz', () => {
    const r = citesteKmStart('0+500', TR)
    expect(r.valoare).toBe(500)
    expect(r.avertisment).toMatch(/iese din tronson/)
    expect(citesteKmStart('9+001', TR).avertisment).toBeTruthy()
    expect(citesteKmStart('9+000', TR).avertisment).toBeUndefined()
  })
})

// client fals: înregistrează lanțul de filtre al UPDATE-ului și întoarce răspunsul dat
function clientFals({ update, citire } = {}) {
  const jurnal = []
  const lant = (op, payload) => {
    const f = []
    const q = {
      eq: (c, v) => { f.push(['eq', c, v]); return q },
      is: (c, v) => { f.push(['is', c, v]); return q },
      gt: (c, v) => { f.push(['gt', c, v]); return q },
      order: () => q,
      limit: () => q,
      select: () => { if (op === 'update') { jurnal.push({ op, payload, f }); return Promise.resolve(update) } jurnal.push({ op: 'select', f }); return q },
      maybeSingle: () => Promise.resolve(citire),
      then: (ok, ko) => Promise.resolve(citire).then(ok, ko),
    }
    return q
  }
  return { jurnal, from: () => ({ update: p => lant('update', p), select: () => { jurnal.push({ op: 'select' }); return lant('select') } }) }
}
const PACHET = { id: 54, km_start_m: 1000, updated_at: '2026-12-07T10:00:00.123456+00:00' }

describe('salveazaKmStart', () => {
  it('un singur UPDATE, cu CAS pe id + km-ul văzut + versiunea văzută', async () => {
    const c = clientFals({ update: { data: [{ id: 54, km_start_m: 1236 }], error: null } })
    expect(await salveazaKmStart(c, PACHET, 1236)).toEqual({ stare: 'ok' })
    expect(c.jurnal).toHaveLength(1)
    expect(c.jurnal[0].payload).toEqual({ km_start_m: 1236 })
    expect(c.jurnal[0].f).toEqual([['eq', 'id', 54], ['eq', 'km_start_m', 1000], ['eq', 'updated_at', PACHET.updated_at]])
  })
  it('km vechi gol → CAS cu IS NULL', async () => {
    const c = clientFals({ update: { data: [{ id: 54, km_start_m: 500 }], error: null } })
    await salveazaKmStart(c, { ...PACHET, km_start_m: null }, 500)
    expect(c.jurnal[0].f[1]).toEqual(['is', 'km_start_m', null])
  })
  it('0 rânduri = conflict (altcineva a schimbat pachetul), nimic declarat salvat', async () => {
    const c = clientFals({ update: { data: [], error: null } })
    expect((await salveazaKmStart(c, PACHET, 1236)).stare).toBe('conflict')
  })
  it('aceeași valoare = nicio scriere', async () => {
    const c = clientFals()
    expect(await salveazaKmStart(c, PACHET, 1000)).toEqual({ stare: 'neschimbat' })
    expect(c.jurnal).toHaveLength(0)
  })
  it('valoare nevalidă = nicio scriere', async () => {
    const c = clientFals()
    for (const v of [12.5, -1, NaN]) expect((await salveazaKmStart(c, PACHET, v)).stare).toBe('eroare')
    expect(c.jurnal).toHaveLength(0)
  })
  // răspunsurile de eroare au forma reală supabase-js: { data, error, status } — statusul HTTP e SEPARAT de error (Jakarinos #1297 r1)
  const citiri = c => c.jurnal.filter(j => j.op === 'select').length
  it('42501 de la garda fluxului de montaj / fără drept (HTTP 403) = refuz cu motivul potrivit, fără recitire', async () => {
    const flux = clientFals({ update: { data: null, status: 403, error: { code: '42501', message: 'E4a flux: scriere client refuzata pe executie_pachete_lansare' } } })
    expect(await salveazaKmStart(flux, PACHET, 1236)).toMatchObject({ stare: 'refuz', mesaj: expect.stringMatching(/fluxul de montaj/) })
    expect(citiri(flux)).toBe(0)
    const drept = clientFals({ update: { data: null, status: 403, error: { code: '42501', message: 'Execuție: nu ai drept de scriere pe acest proiect' } } })
    expect(await salveazaKmStart(drept, PACHET, 1236)).toMatchObject({ stare: 'refuz', mesaj: expect.stringMatching(/drept de scriere/) })
  })
  it('eroare de rețea (status 0) = necunoscut (L05): recitește și NU declară „ok” chiar dacă pe server e valoarea cerută', async () => {
    const c = clientFals({ update: { data: null, status: 0, error: { message: 'TypeError: Failed to fetch', code: '' } }, citire: { data: { id: 54, km_start_m: 1236 }, error: null } })
    const r = await salveazaKmStart(c, PACHET, 1236)
    expect(r.stare).toBe('necunoscut')
    expect(r.mesaj).toMatch(/pe server km start este acum 1\+236/)
    expect(citiri(c)).toBe(1)
    const d = clientFals({ update: { data: null, status: 0, error: { message: 'Failed to fetch', code: '' } }, citire: { data: { id: 54, km_start_m: 1000 }, error: null } })
    expect((await salveazaKmStart(d, PACHET, 1236)).mesaj).toMatch(/nu pare salvat/)
  })
  it('5xx cu cod PostgREST (503 PGRST003, 500 40001) = necunoscut + recitire, nu „nu s-a salvat” (r1 P2)', async () => {
    for (const [status, code] of [[503, 'PGRST003'], [500, '40001'], [502, '42501'], [504, '']]) {
      const c = clientFals({ update: { data: null, status, error: { code, message: 'pool timeout' } }, citire: { data: { id: 54, km_start_m: 1000 }, error: null } })
      expect((await salveazaKmStart(c, PACHET, 1236)).stare).toBe('necunoscut')
      expect(citiri(c)).toBe(1)
    }
  })
  it('recitirea eșuată după un răspuns pierdut = tot necunoscut', async () => {
    const c = clientFals({ update: { data: null, status: 503, error: { code: 'PGRST003', message: 'x' } }, citire: { data: null, status: 503, error: { message: 'y' } } })
    expect(await salveazaKmStart(c, PACHET, 1236)).toMatchObject({ stare: 'necunoscut', mesaj: expect.stringMatching(/Nu știm/) })
  })
  it('excepție aruncată de client = necunoscut, nu crash', async () => {
    const c = { from: () => ({ update: () => ({ eq() { return this }, is() { return this }, select: () => Promise.reject(new Error('abort')) }), select: () => { throw new Error('x') } }) }
    expect((await salveazaKmStart(c, PACHET, 1236)).stare).toBe('necunoscut')
  })
  it('altă eroare deterministă (23514, HTTP 400) = eroare, fără recitire', async () => {
    const c = clientFals({ update: { data: null, status: 400, error: { code: '23514', message: 'check' } } })
    expect((await salveazaKmStart(c, PACHET, 1236)).stare).toBe('eroare')
    expect(citiri(c)).toBe(0)
  })
  it('mesajul de conflict nu pretinde că pachetul a fost reîncărcat (reîncărcarea o raportează ecranul)', async () => {
    const c = clientFals({ update: { data: [], status: 200, error: null } })
    expect((await salveazaKmStart(c, PACHET, 1236)).mesaj).not.toMatch(/reîncărcat/)
  })
})

describe('recitestePachet', () => {
  const client = ({ pachet, pagini }) => ({
    from: t => ({ select: () => {
      const q = { eq: () => q, gt: () => q, order: () => q,
        maybeSingle: () => Promise.resolve(pachet),
        limit: () => Promise.resolve(t === 'executie_tevi' ? pagini.shift() : { data: [], error: null }) }
      return q } }),
  })
  it('pachetul + toate rândurile (keyset), în ordinea din pachet', async () => {
    const r = await recitestePachet(client({ pachet: { data: { id: 54 }, error: null },
      pagini: [{ data: [{ id: 1, poz_in_pachet: 2 }, { id: 2, poz_in_pachet: 1 }], error: null }, { data: [], error: null }] }), 54)
    expect(r.pachet).toEqual({ id: 54 })
    expect(r.tevi.map(t => t.id)).toEqual([2, 1])
  })
  it('eroarea la pachet sau la rânduri = eroare raportată, nu „reîncărcat” (L18)', async () => {
    expect((await recitestePachet(client({ pachet: { data: null, error: { message: 'jwt expired' } }, pagini: [] }), 54)).eroare).toBe('jwt expired')
    expect((await recitestePachet(client({ pachet: { data: null, error: null }, pagini: [] }), 54)).eroare).toMatch(/nu mai e vizibil/)
    expect((await recitestePachet(client({ pachet: { data: { id: 54 }, error: null }, pagini: [{ data: null, error: { message: 'timeout' } }] }), 54)).eroare).toBe('timeout')
  })
})

describe('efecteSchimbare (textul de dinaintea salvării)', () => {
  it('mutarea pozițiilor, exportul IZO, NDT, pachetul trimis', () => {
    const e = efecteSchimbare({ vechi: 1000, nou: 1236, nrRanduri: 12, areExportIzo: true, status: 'aprobat' }).join('\n')
    expect(e).toMatch(/se mută cu \+236 m/)
    expect(e).toMatch(/„depășit”: trebuie refăcut/)
    expect(e).toMatch(/Buletinele NDT nu se schimbă/)
    expect(e).toMatch(/deja trimis/)
  })
  it('export necunoscut ≠ fără export (L18); scădere cu semn', () => {
    const e = efecteSchimbare({ vechi: 1236, nou: 1000, nrRanduri: 3, areExportIzo: null, status: 'draft' }).join('\n')
    expect(e).toMatch(/−236 m/)
    expect(e).toMatch(/nu s-au putut citi/)
    expect(e).not.toMatch(/deja trimis/)
    expect(efecteSchimbare({ vechi: 1, nou: 2, nrRanduri: 1, areExportIzo: false }).join('\n')).not.toMatch(/IZO/)
  })
})

describe('citestePacheteTronson', () => {
  it('paginează keyset pe id până la pagina goală, filtrat pe tronson', async () => {
    const pagini = [[{ id: 1 }, { id: 2 }], [{ id: 3 }], []]
    const filtre = []
    const c = { from: () => ({ select: () => { const f = []; const q = { eq: (a, b) => { f.push(['eq', a, b]); return q }, gt: (a, b) => { f.push(['gt', a, b]); return q }, order: () => q,
      limit: () => { filtre.push(f); return Promise.resolve({ data: pagini.shift(), error: null }) } }; return q } }) }
    expect((await citestePacheteTronson(c, 7)).map(p => p.id)).toEqual([1, 2, 3])
    expect(filtre[0]).toEqual([['eq', 'tronson_id', 7]])
    expect(filtre[1]).toEqual([['eq', 'tronson_id', 7], ['gt', 'id', 2]])
  })
  it('eroarea se propagă (nu „niciun pachet”)', async () => {
    const c = { from: () => ({ select: () => { const q = { eq: () => q, gt: () => q, order: () => q, limit: () => Promise.resolve({ data: null, error: { message: 'jwt expired' } }) }; return q } }) }
    await expect(citestePacheteTronson(c, 7)).rejects.toMatchObject({ message: 'jwt expired' })
  })
})
