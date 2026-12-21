import { describe, it, expect } from 'vitest'
import { numeTracker, legaturaPentru, pregatesteImport, esteTabelLipsa, clasificaRaspunsLegare, continutZi, rotunjestePg } from './evogpsLegare.js'

const L = [
  { id: 1, tracker_nume: 'Dacia Duster PH 03 GAZ', asset_id: 144, valabil_de_la: '2026-05-01', valabil_pana_la: '2026-06-30', anulata_la: null },
  { id: 2, tracker_nume: 'Dacia Duster PH 03 GAZ', asset_id: 150, valabil_de_la: '2026-07-01', valabil_pana_la: null, anulata_la: null },
  { id: 3, tracker_nume: 'PWT LIEBHERR LGP 714', asset_id: 136, valabil_de_la: '2026-01-01', valabil_pana_la: null, anulata_la: null },
  { id: 4, tracker_nume: 'EXCAVATOR X', asset_id: 30, valabil_de_la: '2026-01-01', valabil_pana_la: null, anulata_la: '2026-12-01T10:00:00Z' },
]

describe('numeTracker', () => {
  it('păstrează numele EXACT (fără trim / majuscule / spații comprimate)', () => {
    expect(numeTracker('PWT LIEBHERR  LGP 714')).toBe('PWT LIEBHERR  LGP 714')
    expect(numeTracker(' x ')).toBe(' x ')
  })
  it('gol / doar spații POSIX / non-text = null', () => {
    for (const v of [null, undefined, '', '   ', '\t\n', 12]) expect(numeTracker(v)).toBeNull()
  })
  it('un spațiu care NU e în clasa POSIX (NBSP) nu face numele gol (ca în BD)', () => {
    expect(numeTracker(' ')).toBe(' ')
  })
})

describe('legaturaPentru', () => {
  it('capetele perioadei sunt incluse; tracker mutat = altă legătură după data mutării', () => {
    expect(legaturaPentru(L, 'Dacia Duster PH 03 GAZ', '2026-05-01').asset_id).toBe(144)
    expect(legaturaPentru(L, 'Dacia Duster PH 03 GAZ', '2026-06-30').asset_id).toBe(144)
    expect(legaturaPentru(L, 'Dacia Duster PH 03 GAZ', '2026-07-01').asset_id).toBe(150)
    expect(legaturaPentru(L, 'Dacia Duster PH 03 GAZ', '2026-04-30')).toBeNull()
  })
  it('numele se compară exact: două spații ≠ un spațiu, majusculele contează', () => {
    expect(legaturaPentru(L, 'PWT LIEBHERR  LGP 714', '2026-05-05')).toBeNull()
    expect(legaturaPentru(L, 'pwt liebherr lgp 714', '2026-05-05')).toBeNull()
    expect(legaturaPentru(L, 'PWT LIEBHERR LGP 714', '2026-05-05').asset_id).toBe(136)
  })
  it('legătura anulată nu contează', () => {
    expect(legaturaPentru(L, 'EXCAVATOR X', '2026-05-05')).toBeNull()
  })
  it('zi invalidă = null; două legături potrivite = eroare (invariantul BD)', () => {
    expect(legaturaPentru(L, 'Dacia Duster PH 03 GAZ', '05.05.2026')).toBeNull()
    const dublu = [...L, { id: 9, tracker_nume: 'PWT LIEBHERR LGP 714', asset_id: 137, valabil_de_la: '2026-03-01', valabil_pana_la: null, anulata_la: null }]
    expect(() => legaturaPentru(dublu, 'PWT LIEBHERR LGP 714', '2026-05-05')).toThrow(/suprapuse/)
  })
})

const zi = (data, km, extra = {}) => ({ data, total_km_zi: km, km_sfarsit_zi: null, ore_motor_secunde: 0, ...extra })

describe('pregatesteImport', () => {
  it('rândurile legate primesc utilajul LEGĂTURII zilei, cele nelegate rămân fără utilaj („de legat”)', () => {
    const r = pregatesteImport([{ evogps_name: 'Dacia Duster PH 03 GAZ', days: [zi('2026-04-30', 5), zi('2026-06-30', 10), zi('2026-07-01', 20)] }], L, { fisier: 'f.xlsx', acum: 'T' })
    expect(r.legate.map(x => [x.data, x.asset_id])).toEqual([['2026-06-30', 144], ['2026-07-01', 150]])
    expect(r.deLegat.map(x => [x.data, x.asset_id])).toEqual([['2026-04-30', null]])
    expect(r.dubluri).toEqual([])
    expect(r.rezumat[0]).toMatchObject({ zile: 3, zileLegate: 2, zileDeLegat: 1, active: [144, 150], numeComun: false })
    expect(r.legate[0].raw_data).toEqual({ evogps_name: 'Dacia Duster PH 03 GAZ', file: 'f.xlsx', imported_at: 'T' })
    expect(r.legate[0].sursa).toBe('evogps')
  })
  it('același nume în două tabele cu conținut diferit în aceeași zi = nume comun DOAR pe acea zi (ca în BD); celelalte zile normal', () => {
    const r = pregatesteImport([
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 1), zi('2026-05-06', 2)] },
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 7)] },
    ], L)
    expect(r.dubluri.map(x => [x.data, x.total_km_zi])).toEqual([['2026-05-05', 1], ['2026-05-05', 7]])
    expect(r.legate.map(x => [x.data, x.asset_id])).toEqual([['2026-05-06', 136]])
    expect([...r.zileDuble]).toEqual(['PWT LIEBHERR LGP 714|2026-05-05'])
    expect(r.rezumat[0]).toMatchObject({ numeComun: true, zileNumeComun: 1, zileLegate: 1, zileDeLegat: 0 })
  })
  it('aceeași zi repetată IDENTIC (aceeași tabelă citită de două ori) se trimite o singură dată și nu e nume comun', () => {
    const r = pregatesteImport([
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 1)] },
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 1)] },
    ], L)
    expect(r.legate.length).toBe(1)
    expect(r.rezumat[0].numeComun).toBe(false)
  })
  it('numele cu două spații nu e același tracker cu cel cu un spațiu', () => {
    const r = pregatesteImport([{ evogps_name: 'PWT LIEBHERR  LGP 714', days: [zi('2026-05-05', 1)] }], L)
    expect(r.legate).toEqual([])
    expect(r.deLegat.length).toBe(1)
  })
  it('vehiculele fără nume / zilele invalide nu se trimit', () => {
    const r = pregatesteImport([{ evogps_name: '  ', days: [zi('2026-05-05', 1)] }, { evogps_name: 'A', days: [{ data: null }] }], L)
    expect(r.legate.length + r.deLegat.length + r.dubluri.length).toBe(0)
  })
  it('conținutul zilei ignoră activul și raw_data', () => {
    expect(continutZi({ ...zi('2026-05-05', 1), asset_id: 1, raw_data: { a: 1 } })).toBe(continutZi({ ...zi('2026-05-05', 1), asset_id: 2 }))
  })
})

describe('rotunjestePg / continutZi (r5 P2: ca rotunjirea coloanelor din BD)', () => {
  it('numeric(…,2): jumătatea departe de zero, pe text (nu pe float)', () => {
    expect(rotunjestePg(1.231, 2)).toBe('1.23')
    expect(rotunjestePg(1.232, 2)).toBe('1.23')
    expect(rotunjestePg(1.005, 2)).toBe('1.01')
    expect(rotunjestePg(99.995, 2)).toBe('100')
    expect(rotunjestePg(-2.345, 2)).toBe('-2.35')
    expect(rotunjestePg(0.004, 2)).toBe('0')
    expect(rotunjestePg(12, 2)).toBe('12')
    expect(rotunjestePg('7.50', 2)).toBe('7.5')
    expect(rotunjestePg(null, 2)).toBeNull()
  })
  it('integer: 2,5 → 3, -2,5 → -3', () => {
    expect(rotunjestePg(2.5, 0)).toBe('3')
    expect(rotunjestePg(-2.5, 0)).toBe('-3')
    expect(rotunjestePg(2.4, 0)).toBe('2')
  })
  it('două variante care devin identice în BD = același conținut (nu „nume dublu”)', () => {
    expect(continutZi(zi('2026-05-05', 1.231))).toBe(continutZi(zi('2026-05-05', 1.232)))
    const r = pregatesteImport([
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 1.231)] },
      { evogps_name: 'PWT LIEBHERR LGP 714', days: [zi('2026-05-05', 1.232)] },
    ], L)
    expect(r.dubluri).toEqual([]); expect(r.legate.length).toBe(1); expect(r.zileDuble.size).toBe(0)
  })
})

describe('esteTabelLipsa / clasificaRaspunsLegare', () => {
  it('doar 42P01 / PGRST205 = migrarea neaplicată; altă eroare NU e „lipsă” (L18)', () => {
    expect(esteTabelLipsa({ code: 'PGRST205' })).toBe(true)
    expect(esteTabelLipsa({ code: '42P01' })).toBe(true)
    expect(esteTabelLipsa({ code: '42501' })).toBe(false)
    expect(esteTabelLipsa(null)).toBe(false)
  })
  it('refuzurile de business au mesaj; 5xx / rețea = necunoscut', () => {
    expect(clasificaRaspunsLegare(null)).toEqual({ tip: 'ok' })
    expect(clasificaRaspunsLegare({ code: 'PT409', message: 'EVOGPS_NUME_COMUN' }, 409)).toMatchObject({ tip: 'refuz', cod: 'EVOGPS_NUME_COMUN' })
    expect(clasificaRaspunsLegare({ code: '42501', message: 'permission denied' }, 403)).toMatchObject({ tip: 'refuz' })
    expect(clasificaRaspunsLegare({ message: 'Failed to fetch' }, 0).tip).toBe('necunoscut')
    expect(clasificaRaspunsLegare({ code: '57014', message: 'canceling statement' }, 500).tip).toBe('necunoscut')
  })
})
