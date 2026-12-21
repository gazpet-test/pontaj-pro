// Arhiva avizelor: avizele istorice (de pe hârtie) grupate din eticheta de pe bucăți (tichetele 0416 / 0417). Date inventate.
import { describe, it, expect } from 'vitest'
import { grupeazaAvizeIstorice, filtruIstoric, optiuniDepozit, COLOANE_BUCATA_ISTORIC } from './izoAviz.js'

describe('optiuniDepozit (Jakarinos r1 P2: depozitul dezactivat rămâne filtrabil)', () => {
  it('activele în ordinea primită, apoi cele referite care lipsesc, marcate inactive, fără dubluri / goluri', () => {
    expect(optiuniDepozit([{ id: 9, name: 'Nord' }, { id: 3, name: '' }], [9, '11', 11, null, '', '4', 3], { 11: 'Vechi' })).toEqual([
      { id: '9', name: 'Nord', inactiv: false }, { id: '3', name: '3', inactiv: false },
      { id: '4', name: 'depozit #4', inactiv: true }, { id: '11', name: 'Vechi', inactiv: true }])
  })
  it('fără referite = doar activele; liste nule tolerate', () => {
    expect(optiuniDepozit([{ id: 1, name: 'A' }], [])).toEqual([{ id: '1', name: 'A', inactiv: false }])
    expect(optiuniDepozit(null, null)).toEqual([])
  })
})

const b = (id, nr, data, extra = {}) => ({ id, parinte_id: null, serie: `S${id}`, uid: `U${id}`, stare: 'pe_tronson', tronson_id: 7, depozit_id: null,
  lungime_mm: 12000, greutate_kg: 500, aviz: nr === null ? null : { nr, data }, origine: '3', ...extra })

describe('grupeazaAvizeIstorice', () => {
  it('grupează pe număr: bucăți, m, kg, tronsoane, depozite, serii', () => {
    const g = grupeazaAvizeIstorice([b(1, 'CJPT 0007', '2026-05-02'), b(2, 'CJPT 0007', '2026-05-02', { tronson_id: 8, greutate_kg: 250.5 }),
      b(3, 'CJPT 0008', '2026-05-04', { lungime_mm: 6000 })])
    expect(g).toHaveLength(2)
    expect(g[0]).toMatchObject({ nr: 'CJPT 0008', data: '2026-05-04', n: 1, m: 6, kg: 500 })
    expect(g[1]).toMatchObject({ nr: 'CJPT 0007', data: '2026-05-02', date: ['2026-05-02'], n: 2, m: 24, kg: 750.5, kgLipsa: 0,
      tronsoane: ['7', '8'], depozite: ['3'], serii: ['S1', 'S2'] })
  })
  it('copilul tăiat după ieșire (aceeași etichetă ca părintele) nu dublează m / kg; nepotul nici el', () => {
    const g = grupeazaAvizeIstorice([b(1, 'A 1', '2026-05-02', { stare: 'taiata' }), b(2, 'A 1', '2026-05-02', { parinte_id: 1, lungime_mm: 7000 }),
      b(3, 'A 1', '2026-05-02', { parinte_id: 2, lungime_mm: 3000 })])
    expect(g).toEqual([expect.objectContaining({ nr: 'A 1', n: 1, m: 12, kg: 500, serii: ['S1'] })])
  })
  it('copilul tăiat ÎNAINTE de ieșire (părintele fără etichetă sau cu alt aviz) se numără', () => {
    const g = grupeazaAvizeIstorice([b(1, null, null, { stare: 'taiata' }), b(2, 'A 1', '2026-05-02', { parinte_id: 1, lungime_mm: 7000 }),
      b(3, 'A 2', '2026-05-03', { parinte_id: 9 }), b(9, 'A 9', '2026-04-01')])
    expect(g.map(x => [x.nr, x.n, x.m])).toEqual([['A 2', 1, 12], ['A 1', 1, 7], ['A 9', 1, 12]])
  })
  it('bucățile anulate, etichetele goale / fără nr text nu intră; un părinte anulat nu ascunde copilul', () => {
    const g = grupeazaAvizeIstorice([b(1, 'A 1', '2026-05-02', { stare: 'anulata' }), b(2, 'A 1', '2026-05-02', { parinte_id: 1 }),
      b(3, '  ', '2026-05-02'), b(4, 7, '2026-05-02'), { ...b(5, null, null), aviz: 'A 1' }, b(6, ' A 1 ', '2026-05-02')])
    expect(g).toEqual([expect.objectContaining({ nr: 'A 1', n: 2, serii: ['S2', 'S6'] })])
  })
  it('date lipsă / diferite / invalide; masa lipsă; depozitul din origine, altfel depozit_id; fără serie = uid', () => {
    const g = grupeazaAvizeIstorice([b(1, 'B 1', null, { greutate_kg: null, origine: null, depozit_id: 4, serie: null }), b(2, 'B 1', '2026-05-09'),
      b(3, 'B 1', '2026-05-01'), b(4, 'B 1', '02.05.2026', { tronson_id: null }), b(5, 'C 1', null, { lungime_mm: null })])
    expect(g[0]).toMatchObject({ nr: 'B 1', date: ['2026-05-01', '2026-05-09'], data: '2026-05-09', n: 4, kg: 1500, kgLipsa: 1,
      depozite: ['4', '3'], tronsoane: ['7'], serii: ['U1', 'S2', 'S3', 'S4'] })
    expect(g[1]).toMatchObject({ nr: 'C 1', date: [], data: null, m: 0, curbe: 0, mLipsa: 1 })
  })
  it('curbele (fără lungime) se numără separat, nu ca 0 m; lungimea 0 rămâne lungime', () => {
    const g = grupeazaAvizeIstorice([b(1, 'K 1', '2026-05-02', { tip_cod: 'curba', lungime_mm: null }), b(2, 'K 1', '2026-05-02', { tip_cod: 'curba', lungime_mm: null }),
      b(3, 'K 1', '2026-05-02', { tip_cod: 'teava', lungime_mm: 6000 }), b(4, 'K 1', '2026-05-02', { tip_cod: 'teava', lungime_mm: 0 }), b(5, 'K 1', '2026-05-02', { tip_cod: 'teava', lungime_mm: '' })])
    expect(g[0]).toMatchObject({ n: 5, m: 6, curbe: 2, mLipsa: 1 })
  })
  it('data trebuie să fie o zi reală: 2026-02-31 / 2026-13-01 / 2025-02-29 = lipsă; 2024-02-29 e valabilă', () => {
    const g = grupeazaAvizeIstorice([b(1, 'D 1', '2026-02-31'), b(2, 'D 1', '2026-13-01'), b(3, 'D 1', '2025-02-29'), b(4, 'D 2', '2024-02-29')])
    expect(g.map(x => [x.nr, x.date])).toEqual([['D 2', ['2024-02-29']], ['D 1', []]])
  })
  it('ordinea: data descrescător (fără dată la final), apoi numărul natural', () => {
    const g = grupeazaAvizeIstorice([b(1, 'X 10', '2026-05-02'), b(2, 'X 9', '2026-05-02'), b(3, 'X 1', null), b(4, 'X 2', '2026-06-01')])
    expect(g.map(x => x.nr)).toEqual(['X 2', 'X 9', 'X 10', 'X 1'])
  })
  it('intrare goală / nulă', () => {
    expect(grupeazaAvizeIstorice([])).toEqual([])
    expect(grupeazaAvizeIstorice(null)).toEqual([])
  })
  it('citește eticheta și depozitul de origine din atribute, fără coloane inventate', () => {
    expect(COLOANE_BUCATA_ISTORIC).toContain('aviz:atribute->aviz_iesire')
    expect(COLOANE_BUCATA_ISTORIC).toContain('origine:atribute->>depozit_origine_id')
  })
})

describe('filtruIstoric', () => {
  const g = { nr: 'A 1', date: ['2026-05-01', '2026-05-09'], tronsoane: ['7'], depozite: ['3'] }
  const gol = { depozit: '', tronson: '', stare: '', de: '', pana: '' }
  it('fără filtre și cu „istoric” trece; „emis” / „anulat” îl ascund', () => {
    expect(filtruIstoric(g, gol)).toBe(true)
    expect(filtruIstoric(g, { ...gol, stare: 'istoric' })).toBe(true)
    expect(filtruIstoric(g, { ...gol, stare: 'emis' })).toBe(false)
    expect(filtruIstoric(g, { ...gol, stare: 'anulat' })).toBe(false)
  })
  it('depozit / tronson pe oricare bucată', () => {
    expect(filtruIstoric(g, { ...gol, depozit: '3' })).toBe(true)
    expect(filtruIstoric(g, { ...gol, depozit: '4' })).toBe(false)
    expect(filtruIstoric(g, { ...gol, tronson: '7' })).toBe(true)
    expect(filtruIstoric(g, { ...gol, tronson: '8' })).toBe(false)
  })
  it('perioada: oricare dată a grupului; grup fără dată iese la orice filtru de perioadă', () => {
    expect(filtruIstoric(g, { ...gol, de: '2026-05-05' })).toBe(true)
    expect(filtruIstoric(g, { ...gol, de: '2026-05-02', pana: '2026-05-08' })).toBe(false)
    expect(filtruIstoric(g, { ...gol, pana: '2026-05-01' })).toBe(true)
    expect(filtruIstoric({ ...g, date: [] }, { ...gol, pana: '2026-12-31' })).toBe(false)
  })
})
