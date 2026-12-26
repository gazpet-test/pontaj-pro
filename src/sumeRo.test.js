import { describe, it, expect } from 'vitest'
import { citesteSumaRo, sumaSauNull } from './sumeRo.js'

// Așteptările sunt scrise de mână (cum citește un contabil suma), nu derivate din cod (L25).
describe('citesteSumaRo — sume scrise românește', () => {
  const corecte = [
    ['12.500,00', 12500],
    ['12500.50', 12500.5],
    ['1,5', 1.5],
    ['12500', 12500],
    ['12500,50', 12500.5],
    ['1.250.000', 1250000],
    ['1.250.000,75', 1250000.75],
    ['1 250', 1250],
    ['1\u00a0250,50', 1250.5],
    ['12,500', 12.5],
    ['0,99', 0.99],
    ['  7 ', 7],
  ]
  it.each(corecte)('%s → %s', (text, asteptat) => {
    const r = citesteSumaRo(text)
    expect(r.eroare).toBe('')
    expect(r.ambiguu).toBeNull()
    expect(r.valoare).toBe(asteptat)
  })

  it('12.500 e ambiguu: nu ghicește, întreabă (12500 sau 12,5)', () => {
    const r = citesteSumaRo('12.500')
    expect(r.valoare).toBeNull()
    expect(r.ambiguu).toEqual([12500, 12.5])
    expect(r.eroare).toMatch(/12500/)
    expect(r.eroare).toMatch(/12,5/)
    expect(citesteSumaRo('1.000').ambiguu).toEqual([1000, 1])
  })

  const invalide = ['abc', '1.234,56,7', '1,2,3', '-5', '12 50', '1.2.3', '12.500.0', '1e5', '12,500.00', '€12', '12.50.000']
  it.each(invalide)('„%s” = eroare, fără valoare', text => {
    const r = citesteSumaRo(text)
    expect(r.valoare).toBeNull()
    expect(r.eroare).not.toBe('')
  })

  it('gol = fără valoare și fără eroare (obligativitatea o decide ecranul)', () => {
    for (const t of ['', '   ', null, undefined]) expect(citesteSumaRo(t)).toEqual({ valoare: null, eroare: '', ambiguu: null })
  })

  it('formele care stricau valoarea înainte (1.234,56 → 1,234; 12.500 → 12,5) nu mai trec tăcut', () => {
    expect(citesteSumaRo('1.234,56').valoare).toBe(1234.56)
    expect(sumaSauNull('12.500')).toBeNull()
    expect(sumaSauNull('1.250.000')).toBe(1250000)
  })
})
