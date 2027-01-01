// Tichetele de șantier (20270401a): logica ecranului fără React. Date sintetice.
import { describe, it, expect } from 'vitest'
import {
  clasifica, esteLipsa, curataTitlu, curataText, ziValida, valideazaFormular, cerereDeschidere, cerereModificare, caleFisier, textIstoric,
  stareTermen, imparteLista, citesteUrgenteTv, urcaSiAtaseaza, deschide, MARIME_MAXIMA,
} from './tichete.js'
import { citesteTot, toateKeyset } from './tvDate.js'
import { clientFals } from './tvClientFals.testutil.js'

const UUID = '0b6c5a57-3f0d-4a39-9a3e-5b1c2d3e4f50'

describe('clasificarea răspunsurilor (L05: doar refuzul cert e „refuz”)', () => {
  it('ok / lipsa migrării / refuz cu cod / necunoscut', () => {
    expect(clasifica({ data: { ok: true }, error: null })).toEqual({ stare: 'ok', date: { ok: true } })
    for (const code of ['PGRST202', 'PGRST205', '42883', '42P01']) expect(clasifica({ error: { code } }).stare).toBe('lipsa')
    expect(clasifica({ error: { code: 'PT409', hint: 'TICHET_VERSIUNE', message: 'schimbat' } })).toEqual({ stare: 'refuz', cod: 'TICHET_VERSIUNE', mesaj: 'schimbat', http: 'PT409' })
    expect(clasifica({ error: { code: '42501', message: 'fara drept' } }).stare).toBe('refuz')
    expect(clasifica({ error: { code: 'PT400' } }).stare).toBe('refuz')
    expect(clasifica({ error: { code: '23514' } }).stare).toBe('refuz')
    // rețea, timeout, serverul căzut, cod necunoscut: NU se știe dacă s-a scris
    for (const e of [{ message: 'Failed to fetch' }, { code: '' }, { code: '57014' }, { code: '40001' }, { code: '55P03' }, { code: 'PGRST000' }, { code: '08006' }]) {
      expect(clasifica({ error: e }).stare, JSON.stringify(e)).toBe('necunoscut')
    }
    // un hint care nu e codul nostru nu face un 5xx „refuz”
    expect(clasifica({ error: { code: '57014', hint: 'altceva' } }).stare).toBe('necunoscut')
    expect(esteLipsa(null)).toBe(false)
  })
  it('apelul care aruncă (rețea) = necunoscut, nu excepție', async () => {
    const c = { rpc: () => Promise.reject(new Error('rețea')) }
    expect((await deschide(c, UUID, {})).stare).toBe('necunoscut')
  })
})

describe('formularul', () => {
  it('titlul ajunge pe un rând, fără caractere de control, spații strânse', () => {
    expect(curataTitlu('  Drum\tinundat \n pe  DN1 ')).toBe('Drum inundat pe DN1')
    expect(curataTitlu(`a${String.fromCharCode(0)}b`)).toBe('a b')
    expect(curataText('  \r\nrând 1\r\nrând 2  ')).toBe('rând 1\nrând 2')
    expect(curataText('   ')).toBe(null)
  })
  it('zile valide doar în forma AAAA-LL-ZZ, zile reale', () => {
    expect(ziValida('2027-02-28')).toBe(true); expect(ziValida('2027-02-30')).toBe(false); expect(ziValida('28.02.2027')).toBe(false)
  })
  it('validarea: tip, titlu, urgență obligatorii; lungimi; id-uri', () => {
    const v = valideazaFormular({ tip: '', titlu: ' ', urgenta: 'x', termen: '2027-13-01', responsabil_employee_id: '-3', tronson_id: 'a' })
    expect(Object.keys(v.erori).sort()).toEqual(['responsabil_employee_id', 'termen', 'tip', 'titlu', 'tronson_id', 'urgenta'])
    expect(valideazaFormular({ tip: 'altul', titlu: 'x'.repeat(121), urgenta: 'normala' }).erori.titlu).toMatch(/120/)
    expect(valideazaFormular({ tip: 'altul', titlu: 'T', urgenta: 'normala', descriere: 'd'.repeat(4001) }).erori.descriere).toMatch(/4\.000/)
    const ok = valideazaFormular({ tip: 'drum_blocat', titlu: ' Drum  blocat ', urgenta: 'urgenta', termen: '', responsabil_employee_id: '12', tronson_id: '' })
    expect(ok.ok).toBe(true)
    expect(cerereDeschidere(25, ok.date)).toEqual({ proiect_id: 25, tip: 'drum_blocat', titlu: 'Drum blocat', descriere: null, urgenta: 'urgenta', termen: null,
      responsabil_employee_id: 12, tronson_id: null })
  })
  it('modificarea trimite DOAR câmpurile schimbate', () => {
    const t = { tip: 'altul', titlu: 'A', descriere: null, urgenta: 'normala', termen: '2027-01-10', responsabil_employee_id: 12, tronson_id: null }
    expect(cerereModificare(t, { ...t })).toEqual({})
    expect(cerereModificare(t, { ...t, urgenta: 'urgenta', termen: null, responsabil_employee_id: 12 })).toEqual({ urgenta: 'urgenta', termen: null })
  })
})

describe('fișierele', () => {
  it('calea: <proiect>/<tichet>/<uuid>.jpg|pdf, altfel refuz', () => {
    expect(caleFisier(25, 7, UUID, 'jpg')).toBe(`25/7/${UUID}.jpg`)
    expect(() => caleFisier('25/..', 7, UUID, 'jpg')).toThrow()
    expect(() => caleFisier(25, 7, 'x', 'jpg')).toThrow()
    expect(() => caleFisier(25, 7, UUID, 'png')).toThrow()
  })
  const clientFis = (up, rpc = { data: { ok: true, id: 1 }, error: null }) => {
    const ap = []
    return { ap, storage: { from: b => ({ upload: async (cale, blob, opt) => { ap.push(['upload', b, cale, opt]); return up } }) },
      rpc: async (n, a) => { ap.push(['rpc', n, a]); return rpc } }
  }
  const blob = { size: 10 }
  it('urcare fără suprascriere + înregistrare; „există deja” (reluare) = se trece la înregistrare', async () => {
    const c = clientFis({ data: {}, error: null })
    expect((await urcaSiAtaseaza(c, { proiectId: 25, tichetId: 7, uuid: UUID, blob, ext: 'jpg', numeFisier: 'p.jpg', rol: 'dovada' })).stare).toBe('ok')
    expect(c.ap[0]).toEqual(['upload', 'executie-tichete', `25/7/${UUID}.jpg`, { contentType: 'image/jpeg', upsert: false }])
    expect(c.ap[1]).toEqual(['rpc', 'fn_executie_tichet_ataseaza', { p_tichet: 7, p_cale: `25/7/${UUID}.jpg`, p_nume_fisier: 'p.jpg', p_rol: 'dovada' }])
    const d = clientFis({ data: null, error: { statusCode: '409', message: 'The resource already exists' } })
    expect((await urcaSiAtaseaza(d, { proiectId: 25, tichetId: 7, uuid: UUID, blob, ext: 'jpg', numeFisier: 'p.jpg', rol: 'poza' })).stare).toBe('ok')
    expect(d.ap.map(x => x[0])).toEqual(['upload', 'rpc'])
  })
  it('refuz 4xx la urcare = refuz (fără înregistrare); 5xx / rețea = necunoscut; peste 10 MB = refuz fără urcare', async () => {
    const a = clientFis({ data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } })
    expect((await urcaSiAtaseaza(a, { proiectId: 25, tichetId: 7, uuid: UUID, blob, ext: 'jpg', numeFisier: 'p', rol: 'poza' })).stare).toBe('refuz')
    expect(a.ap.map(x => x[0])).toEqual(['upload'])
    const b = clientFis({ data: null, error: { statusCode: '500', message: 'internal' } })
    expect((await urcaSiAtaseaza(b, { proiectId: 25, tichetId: 7, uuid: UUID, blob, ext: 'pdf', numeFisier: 'p', rol: 'poza' })).stare).toBe('necunoscut')
    const m = clientFis({ data: {}, error: null })
    expect((await urcaSiAtaseaza(m, { proiectId: 25, tichetId: 7, uuid: UUID, blob: { size: MARIME_MAXIMA + 1 }, ext: 'pdf', numeFisier: 'p', rol: 'poza' })).stare).toBe('refuz')
    expect(m.ap).toEqual([])
  })
})

describe('lista și istoricul', () => {
  it('termen depășit / azi; împărțirea deschise / închise', () => {
    expect(stareTermen('2027-01-01', '2027-01-02')).toBe('depasit'); expect(stareTermen('2027-01-02', '2027-01-02')).toBe('azi')
    expect(stareTermen('2027-01-03', '2027-01-02')).toBe(null); expect(stareTermen(null, '2027-01-02')).toBe(null)
    const l = imparteLista([{ id: 1, stare: 'deschis' }, { id: 2, stare: 'inchis' }, { id: 3, stare: 'in_lucru' }])
    expect(l.deschise.map(x => x.id)).toEqual([1, 3]); expect(l.inchise.map(x => x.id)).toEqual([2])
  })
  it('istoricul în cuvinte, fără id-uri de oameni', () => {
    expect(textIstoric({ actiune: 'stare', detalii: { stare: ['deschis', 'in_lucru'] } })).toBe('a schimbat starea: starea (deschis → în lucru)')
    expect(textIstoric({ actiune: 'modificat', detalii: { termen: [null, '2027-01-15'], responsabil_employee_id: [11, 12] } }))
      .toBe('a modificat: termenul (— → 15.01.2027), responsabilul')
    expect(textIstoric({ actiune: 'atasament', detalii: { rol: 'dovada', nume_fisier: 'drum.jpg' } })).toBe('a atașat o dovadă: drum.jpg')
    expect(textIstoric({ actiune: 'deschis', detalii: { titlu: 'x' } })).toBe('a deschis tichetul')
  })
})

describe('televizorul: doar numărul și titlurile urgențelor deschise', () => {
  it('citire din tabel: filtrele exacte, doar id + titlu', async () => {
    const c = clientFals({ executie_tichete: [{ id: 1, titlu: 'Drum inundat' }, { id: 2, titlu: 'Lipsă țeavă' }] })
    const r = await citesteUrgenteTv(c, 25, toateKeyset)
    expect(r).toEqual({ instalat: true, nr: 2, titluri: ['Drum inundat', 'Lipsă țeavă'] })
    const st = c.apeluri[0]
    expect(st.coloane).toBe('id,titlu')
    expect(st.filtre).toEqual([['eq', 'proiect_id', 25], ['eq', 'urgenta', 'urgenta'], ['in', 'stare', ['deschis', 'in_lucru']]])
  })
  it('tabel lipsă = slide ascuns; altă eroare = eroare (nu „0”)', async () => {
    expect(await citesteUrgenteTv(clientFals({ executie_tichete: { error: { code: 'PGRST205' } } }), 25, toateKeyset)).toEqual({ instalat: false, nr: 0, titluri: [] })
    await expect(citesteUrgenteTv(clientFals({ executie_tichete: { error: { code: '57014' } } }), 25, toateKeyset)).rejects.toBeTruthy()
  })
  it('citesteTot: pe TV citește urgențele, în filă NU (acolo e cardul cu RPC)', async () => {
    const tv = clientFals({ executie_tichete: [{ id: 4, titlu: 'Utilaj defect' }] })
    const d = await citesteTot(tv, { id: 25, site_id: 3 }, new Date('2026-12-11T08:00:00Z'))
    expect(d.tichete).toEqual({ ok: true, date: { instalat: true, nr: 1, titluri: ['Utilaj defect'] } })
    const fila = clientFals({})
    const f = await citesteTot(fila, { id: 25, site_id: 3 }, new Date('2026-12-11T08:00:00Z'), { fila: true })
    expect(f.tichete).toBe(undefined)
    expect(fila.apeluri.some(a => a.tabel === 'executie_tichete')).toBe(false)
  })
})
