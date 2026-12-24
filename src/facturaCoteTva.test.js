// Teste pentru verificarea cotelor de TVA pe facturile emise (facturaCoteTva.js).
// Valorile așteptate sunt calculate de mână (L25), nu cu funcțiile testate. Date fictive.
import { describe, it, expect } from 'vitest'
import { cotaRand, analizeazaCoteTva, textConfirmareTva, fmtLeiTva } from './facturaCoteTva.js'

const r = (valoare, tva_pct, denumire = 'Poziție test') => ({ denumire, um: 'buc', cantitate: 1, pret_unitar: valoare, valoare, tva_pct })

describe('cotaRand = regula veche a totalurilor (paritate)', () => {
  // Formula copiată din FacturaModal înainte de schimbare (sursa independentă a parității)
  const vechi = (a, tvaF) => { const cota = (a.tva_pct !== undefined && a.tva_pct !== '' && a.tva_pct !== null) ? parseFloat(a.tva_pct) : (parseFloat(tvaF) || 21); return cota || 0 }
  const cazuri = [
    [{ tva_pct: 21 }, 21], [{ tva_pct: 0 }, 21], [{ tva_pct: '0' }, 21], [{ tva_pct: '' }, 21], [{ tva_pct: null }, 21],
    [{}, 21], [{}, 19], [{}, ''], [{}, 0], [{ tva_pct: 'abc' }, 21], [{ tva_pct: '5.5' }, 21], [{ tva_pct: 9 }, '19'],
    [{ tva_pct: undefined }, undefined], [{ tva_pct: -0 }, 21],
  ]
  it.each(cazuri)('%j cu cota facturii %j', (a, tvaF) => { expect(cotaRand(a, tvaF)).toBe(vechi(a, tvaF)) })
  it('valori explicite', () => {
    expect(cotaRand({ tva_pct: 0 }, 21)).toBe(0)
    expect(cotaRand({ tva_pct: '' }, 21)).toBe(21)
    expect(cotaRand({}, '')).toBe(21)
    expect(cotaRand({ tva_pct: 'abc' }, 21)).toBe(0)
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

  it('cotă necitibilă pe rând = 0 în totaluri → semnalată', () => {
    const an = analizeazaCoteTva([r('100', 21), r('100', 'abc')], 21)
    expect(an.motive).toEqual(['cote_diferite', 'rand_zero'])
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
