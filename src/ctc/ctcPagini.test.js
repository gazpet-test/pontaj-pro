import { describe, it, expect } from 'vitest'
import { parseIntervale, formatIntervale, comutaPagina, numeFisierPagini, scaraRandare, poateAtasa } from './ctcPagini.js'

describe('parseIntervale', () => {
  it('intervale, pagini izolate, liniuță lungă, dubluri, ordine inversă', () => {
    expect(parseIntervale('3-5, 8, 10–12', 20)).toEqual({ pagini: [3, 4, 5, 8, 10, 11, 12], eroare: null })
    expect(parseIntervale('5-3 4 4', 20)).toEqual({ pagini: [3, 4, 5], eroare: null })
    expect(parseIntervale('  ', 20)).toEqual({ pagini: [], eroare: null })
  })
  it('în afara cărții sau text nevalid → eroare, fără pagini', () => {
    expect(parseIntervale('3-25', 20).eroare).toMatch(/în afara cărții/)
    expect(parseIntervale('0', 20).eroare).toMatch(/în afara cărții/)
    expect(parseIntervale('3-a', 20).eroare).toMatch(/nu e o pagină/)
    expect(parseIntervale('3-a', 20).pagini).toEqual([])
  })
})

describe('formatIntervale', () => {
  it('comprimă intervalele', () => {
    expect(formatIntervale([10, 3, 4, 5, 8, 11])).toBe('3-5, 8, 10-11')
    expect(formatIntervale([])).toBe('')
  })
  it('dus-întors cu parseIntervale', () => {
    const p = [1, 2, 3, 7, 9, 10]
    expect(parseIntervale(formatIntervale(p), 10).pagini).toEqual(p)
  })
})

describe('comutaPagina', () => {
  it('click simplu bifează / debifează', () => {
    expect([...comutaPagina(new Set([2]), 3)]).toEqual([2, 3])
    expect([...comutaPagina(new Set([2, 3]), 3)]).toEqual([2])
  })
  it('Shift: intervalul de la ultima apăsată ia starea paginii curente', () => {
    expect([...comutaPagina(new Set([2]), 6, { ultima: 2, shift: true })].sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6])
    expect([...comutaPagina(new Set([2, 3, 4, 5, 6]), 3, { ultima: 6, shift: true })]).toEqual([2])
  })
})

describe('numeFisierPagini', () => {
  it('fără diacritice / caractere speciale, cu paginile', () => {
    expect(numeFisierPagini('Certificat de calitate țeavă / DN300', [3, 4, 5, 8])).toBe('Certificat_de_calitate_teava_DN300_p3-5,8.pdf')
  })
  it('listă lungă de pagini se scurtează', () => {
    const n = numeFisierPagini('X', [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21])
    expect(n).toMatch(/_etc\.pdf$/)
    expect(n.length).toBeLessThan(40)
  })
})

describe('scaraRandare', () => {
  it('A4 → ~160 dpi', () => { expect(scaraRandare(595, 842)).toBeCloseTo(160 / 72, 5) })
  it('planșă A0 → plafonată la 3500 px pe latura mare', () => { expect(scaraRandare(2384, 3370) * 3370).toBeCloseTo(3500, 3) })
})

describe('poateAtasa', () => {
  const baza = { pagini: [2], lucrez: false, deschid: false, eroareText: null, areCarte: true }
  it('permis doar în starea normală', () => { expect(poateAtasa(baza)).toBe(true) })
  it('blocat cât se deschide altă carte (Jak r2)', () => { expect(poateAtasa({ ...baza, deschid: true })).toBe(false) })
  it('blocat fără pagini / în lucru / cu eroare / fără carte', () => {
    expect(poateAtasa({ ...baza, pagini: [] })).toBe(false)
    expect(poateAtasa({ ...baza, lucrez: true })).toBe(false)
    expect(poateAtasa({ ...baza, eroareText: 'x' })).toBe(false)
    expect(poateAtasa({ ...baza, areCarte: false })).toBe(false)
  })
})
