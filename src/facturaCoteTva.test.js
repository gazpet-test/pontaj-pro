// Teste pentru verificarea cotelor de TVA pe facturile emise (facturaCoteTva.js).
// Valorile așteptate sunt calculate de mână (L25), nu cu funcțiile testate. Date fictive.
import { describe, it, expect } from 'vitest'
import { cotaRand, cotaFactura, cotaComunaRanduri, cotaFacturaDeSalvat, articoleCuCota, analizeazaCoteTva, textConfirmareTva, fmtLeiTva } from './facturaCoteTva.js'

const r = (valoare, tva_pct, denumire = 'Poziție test') => ({ denumire, um: 'buc', cantitate: 1, pret_unitar: valoare, valoare, tva_pct })

describe('cotaRand = regula veche a totalurilor, în afara cazurilor reparate (paritate)', () => {
  // Formula copiată din FacturaModal înainte de #1504 (sursa independentă a parității)
  const vechi = (a, tvaF) => { const cota = (a.tva_pct !== undefined && a.tva_pct !== '' && a.tva_pct !== null) ? parseFloat(a.tva_pct) : (parseFloat(tvaF) || 21); return cota || 0 }
  const cazuri = [
    [{ tva_pct: 21 }, 21], [{ tva_pct: 0 }, 21], [{ tva_pct: '0' }, 21], [{ tva_pct: '' }, 21], [{ tva_pct: null }, 21],
    [{}, 21], [{}, 19], [{}, ''], [{ tva_pct: '5.5' }, 21], [{ tva_pct: 9 }, '19'],
    [{ tva_pct: undefined }, undefined], [{ tva_pct: -0 }, 21], [{ tva_pct: 0 }, 0], [{ tva_pct: 21 }, 0], [{ tva_pct: '21' }, '0'],
  ]
  it.each(cazuri)('%j cu cota facturii %j', (a, tvaF) => { expect(cotaRand(a, tvaF)).toBe(vechi(a, tvaF)) })
  it('valori explicite', () => {
    expect(cotaRand({ tva_pct: 0 }, 21)).toBe(0)
    expect(cotaRand({ tva_pct: '' }, 21)).toBe(21)
    expect(cotaRand({}, '')).toBe(21)
  })
  // Cazurile schimbate intenționat (cota facturii 0 nu mai devine 21; cota de rând necitibilă = cota moștenită de la factură)
  it.each([
    [{}, 0, 0, 21], [{ tva_pct: '' }, '0', 0, 21], [{ tva_pct: null }, 0, 0, 21], [{ tva_pct: undefined }, '0.00', 0, 21],
    [{ tva_pct: 'abc' }, 21, 21, 0], [{ tva_pct: 'abc' }, 0, 0, 0], [{ tva_pct: '5abc' }, 21, 21, 5], [{ tva_pct: -5 }, 9, 9, -5],
  ])('reparat: %j cu cota facturii %j → %j (înainte %j)', (a, tvaF, acum, inainte) => {
    expect(cotaRand(a, tvaF)).toBe(acum)
    expect(vechi(a, tvaF)).toBe(inainte)
  })
})

describe('cotaFactura: cota generală 0 rămâne 0', () => {
  it.each([[0, 0], ['0', 0], ['0.00', 0], [21, 21], ['21', 21], [5.5, 5.5], [9, 9]])('%j → %j', (v, e) => { expect(cotaFactura(v)).toBe(e) })
  it.each([[undefined], [null], [''], ['abc'], [-1], [101], [NaN]])('lipsă / necitibil %j → 21', v => { expect(cotaFactura(v)).toBe(21) })
})

describe('cotaComunaRanduri (eticheta din ecran și PDF)', () => {
  it('toate rândurile cu valoare au aceeași cotă → acea cotă', () => {
    expect(cotaComunaRanduri([r('100', 21), r('50', '21'), r('', 0)], 21)).toBe(21)
    expect(cotaComunaRanduri([r('100', 0), r('50', '0')], 0)).toBe(0)
    expect(cotaComunaRanduri([r('100', undefined), r('50', null)], 0)).toBe(0)      // moștenesc cota facturii 0
  })
  it('cote diferite → null', () => { expect(cotaComunaRanduri([r('100', 21), r('-5', 0)], 21)).toBeNull() })
  it('fără rânduri cu valoare → cota facturii (0 rămâne 0)', () => {
    expect(cotaComunaRanduri([r('', 21)], 0)).toBe(0)
    expect(cotaComunaRanduri([], undefined)).toBe(21)
  })
})

describe('cotaFacturaDeSalvat (cota generală scrisă în BD, afișată de email lângă TVA)', () => {
  it('o singură cotă pe rândurile cu valoare → acea cotă (0 rămâne 0)', () => {
    expect(cotaFacturaDeSalvat([r('100', 0), r('50', '0'), r('20', undefined)], 0)).toBe(0)
    expect(cotaFacturaDeSalvat([r('1000', 21)], 0)).toBe(21)               // factura 0, singurul rând 21 → 21 (= ecran / PDF)
    expect(cotaFacturaDeSalvat([r('100', 0), r('50', 0)], 21)).toBe(0)     // factura 21, toate rândurile 0 → 0
    expect(cotaFacturaDeSalvat([r('100', 21), r('0', 0)], 21)).toBe(21)
    expect(cotaFacturaDeSalvat([r('100', 5.5)], 21)).toBe(5.5)
  })
  it('cote diferite → cota facturii, neschimbată (0 rămâne 0)', () => {
    expect(cotaFacturaDeSalvat([r('100', 21), r('-5', 0)], 21)).toBe(21)
    expect(cotaFacturaDeSalvat([r('100', 21), r('-5', 0)], 0)).toBe(0)
    expect(cotaFacturaDeSalvat([r('100', 21), r('-5', 0)], undefined)).toBe(21)
  })
  it('fără rânduri cu valoare → cota facturii', () => {
    expect(cotaFacturaDeSalvat([r('', 21)], 0)).toBe(0)
    expect(cotaFacturaDeSalvat([], 'abc')).toBe(21)
  })
})

describe('articoleCuCota (rândurile salvate)', () => {
  it('cotele valide puse de om rămân (inclusiv 0); lipsa / necitibilul primesc cota folosită în totaluri', () => {
    const intrare = [r('100', 21), r('50', 0), r('20', '0'), r('10', undefined), r('5', ''), r('1', 'abc'), r('2', 9)]
    expect(articoleCuCota(intrare, 0).map(a => a.tva_pct)).toEqual([21, 0, 0, 0, 0, 0, 9])
    expect(articoleCuCota(intrare, 21).map(a => a.tva_pct)).toEqual([21, 0, 0, 21, 21, 21, 9])
    expect(articoleCuCota(intrare, 21).map(a => a.valoare)).toEqual(intrare.map(a => a.valoare))
    expect(intrare[3].tva_pct).toBeUndefined()            // intrarea nu e modificată
  })
})

describe('analizeazaCoteTva', () => {
  it('toate rândurile la cota facturii → fără confirmare', () => {
    const an = analizeazaCoteTva([r('1000', 21), r('500.50', 21), r('20', undefined)], 21)
    expect(an.necesitaConfirmare).toBe(false)
    expect(an.motive).toEqual([])
    expect(an.tvaAcum).toBeCloseTo(319.305, 6)            // 1520,50 × 21%
  })

  it('cazul raportat: 6 rânduri, unul cu 0 și restul cu 21 → confirmare, ambele motive', () => {
    const art = [r('1000', 21), r('2000', 21), r('300', 21), r('400', 0), r('50', 21), r('250', 21)]
    const an = analizeazaCoteTva(art, 21)
    expect(an.necesitaConfirmare).toBe(true)
    expect(an.motive).toEqual(['cote_diferite', 'rand_zero'])
    expect(an.randuri.map(x => [x.nr, x.cota])).toEqual([[1, 21], [2, 21], [3, 21], [4, 0], [5, 21], [6, 21]])
    expect(an.tvaAcum).toBeCloseTo(756, 6)                // (4000 − 400) × 21%
    expect(an.tvaCuCotaFacturii).toBeCloseTo(840, 6)      // 4000 × 21%
  })

  it('toate rândurile cu 0 cât cota facturii e 21 → confirmare doar pe „rând zero”', () => {
    const an = analizeazaCoteTva([r('100', 0), r('200', '0')], 21)
    expect(an.motive).toEqual(['rand_zero'])
    expect(an.tvaAcum).toBe(0)
    expect(an.tvaCuCotaFacturii).toBeCloseTo(63, 6)
  })

  it('cote diferite fără niciun 0 → confirmare doar pe „cote diferite”', () => {
    const an = analizeazaCoteTva([r('100', 21), r('100', 9)], 21)
    expect(an.motive).toEqual(['cote_diferite'])
    expect(an.tvaAcum).toBeCloseTo(30, 6)
  })

  it('rândurile fără valoare nu contează (linie goală cu 0)', () => {
    const an = analizeazaCoteTva([r('100', 21), r('', 0), r('0', 0), r('0.00', 5)], 21)
    expect(an.necesitaConfirmare).toBe(false)
    expect(an.randuri.map(x => x.nr)).toEqual([1])
  })

  it('reținere negativă cu 0 (GBE) → confirmare, cu TVA-ul pe cota facturii mai mic', () => {
    const an = analizeazaCoteTva([r('1000', 21), r('500', 21), r('-50', 0, 'Reținere GBE 5% test')], 21)
    expect(an.necesitaConfirmare).toBe(true)
    expect(an.tvaAcum).toBeCloseTo(315, 6)
    expect(an.tvaCuCotaFacturii).toBeCloseTo(304.5, 6)
  })

  it('cotă necitibilă pe rând = cota facturii (nu mai e 0 ca înainte)', () => {
    const an = analizeazaCoteTva([r('100', 21), r('100', 'abc')], 21)
    expect(an.motive).toEqual([])
    expect(an.tvaAcum).toBeCloseTo(42, 6)                 // 200 × 21%
  })

  // Factura cu cota generală 0 (cerința 24.12.2026)
  it('cota facturii 0, toate rândurile 0 (număr, „0”, fără cotă) → fără alarmă, TVA 0', () => {
    const an = analizeazaCoteTva([r('100', 0), r('50', '0'), r('25', undefined)], 0)
    expect(an.cotaFactura).toBe(0)
    expect(an.necesitaConfirmare).toBe(false)
    expect(an.tvaAcum).toBe(0)
    expect(an.randuri.map(x => x.cota)).toEqual([0, 0, 0])
  })
  it('cota facturii 0 ca text „0” → la fel, fără alarmă', () => {
    expect(analizeazaCoteTva([r('100', 0)], '0').necesitaConfirmare).toBe(false)
  })
  it('cota facturii 0 și un rând cu 21 → avertisment „cote diferite”', () => {
    const an = analizeazaCoteTva([r('100', 0), r('200', 21)], 0)
    expect(an.motive).toEqual(['cote_diferite'])
    expect(an.tvaAcum).toBeCloseTo(42, 6)                 // 200 × 21%
    expect(an.tvaCuCotaFacturii).toBe(0)
  })
  it('o singură cotă pe rânduri, alta decât a facturii (fără 0 sub o cotă > 0) → fără confirmare, ca în #1504', () => {
    expect(analizeazaCoteTva([r('100', 21), r('200', '21')], 0).motive).toEqual([])
    expect(analizeazaCoteTva([r('100', 9), r('200', 9)], 21).motive).toEqual([])
    expect(analizeazaCoteTva([r('100', 21), r('200', 21)], 21).motive).toEqual([])
  })

  it('rând fără cotă moștenește cota facturii', () => {
    expect(analizeazaCoteTva([r('100', 21), r('100', null), r('5', '')], 21).necesitaConfirmare).toBe(false)
  })

  it('semnătura se schimbă la orice schimbare de valoare / cotă / cota facturii și e stabilă altfel', () => {
    const baza = [r('100', 21), r('50', 0)]
    const s = analizeazaCoteTva(baza, 21).semnatura
    expect(analizeazaCoteTva([r('100', 21), r('50', 0)], 21).semnatura).toBe(s)
    expect(analizeazaCoteTva([r('100', 21), r('51', 0)], 21).semnatura).not.toBe(s)
    expect(analizeazaCoteTva([r('100', 21), r('50', 9)], 21).semnatura).not.toBe(s)
    expect(analizeazaCoteTva([r('100', 21), r('50', 0)], 19).semnatura).not.toBe(s)
    expect(analizeazaCoteTva([r('50', 0), r('100', 21)], 21).semnatura).not.toBe(s)
  })

  it('intrare invalidă nu aruncă', () => {
    expect(analizeazaCoteTva(null, 21).necesitaConfirmare).toBe(false)
    expect(analizeazaCoteTva([null, r('10', 21)], 21).necesitaConfirmare).toBe(false)
  })
})

describe('textConfirmareTva', () => {
  it('arată rândurile, cota fiecăruia, TVA-ul acum și cu cota facturii', () => {
    const an = analizeazaCoteTva([r('1000', 21, 'Lucrări test'), r('400', 0, 'Poziție fără TVA')], 21)
    const t = textConfirmareTva(an)
    expect(t.explicatie).toBe('Rândurile cu valoare au cote de TVA diferite. Cel puțin un rând are TVA 0%, deși cota facturii este 21%.')
    expect(t.randuri.map(x => x.text)).toEqual([
      'Rândul 1 · Lucrări test · valoare 1.000,00 lei · TVA 21% = 210,00 lei',
      'Rândul 2 · Poziție fără TVA · valoare 400,00 lei · TVA 0% = 0,00 lei (cu 21%: 84,00 lei)',
    ])
    expect(t.randuri.map(x => x.diferitDeFactura)).toEqual([false, true])
    expect(t.tvaAcum).toBe('TVA calculat acum: 210,00 lei')
    expect(t.tvaCuCota).toBe('TVA dacă toate rândurile ar avea 21%: 294,00 lei')
    expect(t.diferenta).toBe('Diferență: 84,00 lei')
  })

  it('cote zecimale și denumiri lungi', () => {
    const lung = 'x'.repeat(100)
    const t = textConfirmareTva(analizeazaCoteTva([r('200', '5.5', lung), r('100', 21, '')], 21))
    expect(t.randuri[0].text).toBe(`Rândul 1 · ${'x'.repeat(69)}… · valoare 200,00 lei · TVA 5,5% = 11,00 lei (cu 21%: 42,00 lei)`)
    expect(t.randuri[1].text).toBe('Rândul 2 · (fără denumire) · valoare 100,00 lei · TVA 21% = 21,00 lei')
  })

  it('fmtLeiTva rotunjește la bani și nu afișează -0', () => {
    expect(fmtLeiTva(-0.001)).toBe('0,00 lei')
    expect(fmtLeiTva(1234567.891)).toBe('1.234.567,89 lei')
    expect(fmtLeiTva(-10.5)).toBe('-10,50 lei')
  })
})
