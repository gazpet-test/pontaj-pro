import { describe, expect, it } from 'vitest'
import { DEDUCERE_PERSONALA_IMPLICITA, deducereLaDeschidere, deducerePentruSalvare } from './salariiDeducere.js'

// Comportamentul VECHI din SalariiPage (App.jsx, înainte de fix), copiat ca referință.
const vechiDeschidere = (v) => ({ personal_deduction: v ?? 587, use_personal_deduction: v != null && v > 0 })
const vechiSalvare = (_use, v) => Number(v) || 587

// Calculul estimativ din fișă (App.jsx, „Calcul Estimativ”), copiat neschimbat: fix-ul nu-l atinge.
const netEstimativ = (s) => {
  const brut = Number(s.salary_gross) || 0
  const cas = brut * Number(s.cas_employee) / 100
  const cass = brut * Number(s.cass_employee) / 100
  const dp = (!s.tax_exempt && s.use_personal_deduction) ? Number(s.personal_deduction) || 0 : 0
  const bazaImpozit = Math.max(0, brut - cas - cass - dp)
  const impozit = s.tax_exempt ? 0 : (bazaImpozit * Number(s.income_tax) / 100)
  const altele = Number(s.other_deductions) || 0
  return Math.round((brut - cas - cass - impozit - altele) * 100) / 100
}
const fisa = (brut, extra = {}) => ({ salary_gross: brut, cas_employee: 25, cass_employee: 10, income_tax: 10, tax_exempt: false, other_deductions: 0, ...extra })

// Salvare → BD → redeschidere, ca în ecran
const ciclu = (use, valoare) => {
  const r = deducerePentruSalvare(use, valoare)
  if (!r.ok) return r
  return { ok: true, salvat: r.valoare, redeschis: deducereLaDeschidere(r.valoare) }
}

describe('Deducere personală — salvare', () => {
  it('bifa oprită se salvează ca 0, indiferent de valoarea din câmp', () => {
    expect(deducerePentruSalvare(false, 587)).toEqual({ ok: true, valoare: 0 })
    expect(deducerePentruSalvare(false, '1200')).toEqual({ ok: true, valoare: 0 })
    expect(deducerePentruSalvare(false, '')).toEqual({ ok: true, valoare: 0 })
    expect(deducerePentruSalvare(undefined, 587)).toEqual({ ok: true, valoare: 0 })
  })
  it('0 explicit cu bifa pornită rămâne 0 (nu devine 587)', () => {
    expect(deducerePentruSalvare(true, 0)).toEqual({ ok: true, valoare: 0 })
    expect(deducerePentruSalvare(true, '0')).toEqual({ ok: true, valoare: 0 })
  })
  it('doar valoarea absentă (null / lipsă) ia implicitul 587', () => {
    expect(deducerePentruSalvare(true, null)).toEqual({ ok: true, valoare: 587 })
    expect(deducerePentruSalvare(true, undefined)).toEqual({ ok: true, valoare: 587 })
    expect(DEDUCERE_PERSONALA_IMPLICITA).toBe(587)
  })
  it('valoarea din câmp se salvează exact', () => {
    expect(deducerePentruSalvare(true, '587')).toEqual({ ok: true, valoare: 587 })
    expect(deducerePentruSalvare(true, 300)).toEqual({ ok: true, valoare: 300 })
    expect(deducerePentruSalvare(true, '412.50')).toEqual({ ok: true, valoare: 412.5 })
  })
  it('peste 2 zecimale = refuz exact, fără toleranță (jak r1: BD le-ar rotunji în tăcere)', () => {
    for (const v of ['0.000000001', '587.000000001', '587.001', '1e-9', '5.87123e2', 1e-9, 587.001, 0.005]) {
      const r = deducerePentruSalvare(true, v)
      expect(r.ok, String(v)).toBe(false)
      expect(r.mesaj).toMatch(/cel mult 2 zecimale/)
    }
  })
  it('notație exponențială / forme fără cifră întreagă: acceptate doar dacă au cel mult 2 zecimale exacte', () => {
    expect(deducerePentruSalvare(true, '5.87e2')).toEqual({ ok: true, valoare: 587 })
    expect(deducerePentruSalvare(true, '5.871e2')).toEqual({ ok: true, valoare: 587.1 })
    expect(deducerePentruSalvare(true, '58712e-2')).toEqual({ ok: true, valoare: 587.12 })
    expect(deducerePentruSalvare(true, '.5')).toEqual({ ok: true, valoare: 0.5 })
    expect(deducerePentruSalvare(true, '587.')).toEqual({ ok: true, valoare: 587 })
    expect(deducerePentruSalvare(true, '587.10')).toEqual({ ok: true, valoare: 587.1 })
    expect(deducerePentruSalvare(true, '587.1000')).toEqual({ ok: true, valoare: 587.1 })
    expect(deducerePentruSalvare(true, 412.35)).toEqual({ ok: true, valoare: 412.35 })
    expect(deducerePentruSalvare(true, '0x10').ok).toBe(false)
    expect(deducerePentruSalvare(true, '+5').ok).toBe(false)
  })
  it('câmp gol sau invalid cu bifa pornită = refuz (nu se salvează nimic, nu se ghicește 587)', () => {
    for (const v of ['', '   ', 'abc', '-5', -1, NaN, Infinity, '12.345', '1e9', true, {}]) {
      const r = deducerePentruSalvare(true, v)
      expect(r.ok, String(v)).toBe(false)
      expect(r.mesaj).toMatch(/deducerea personală/i)
    }
  })
})

describe('Deducere personală — redeschidere', () => {
  it('fără rând / NULL = implicitul 587, bifa pornită (cum s-ar salva)', () => {
    expect(deducereLaDeschidere(undefined)).toEqual({ personal_deduction: 587, use_personal_deduction: true })
    expect(deducereLaDeschidere(null)).toEqual({ personal_deduction: 587, use_personal_deduction: true })
  })
  it('0 salvat = bifa oprită; valoare pozitivă = bifa pornită cu acea valoare', () => {
    expect(deducereLaDeschidere(0)).toEqual({ personal_deduction: 0, use_personal_deduction: false })
    expect(deducereLaDeschidere(587)).toEqual({ personal_deduction: 587, use_personal_deduction: true })
    expect(deducereLaDeschidere(300.5)).toEqual({ personal_deduction: 300.5, use_personal_deduction: true })
  })
  it('debifare → salvare → redeschidere: bifa rămâne oprită (defectul #15)', () => {
    const r = ciclu(false, 587)
    expect(r.salvat).toBe(0)
    expect(r.redeschis.use_personal_deduction).toBe(false)
    // comportamentul vechi: salva 587 și bifa revenea
    expect(vechiSalvare(false, 587)).toBe(587)
    expect(vechiDeschidere(587).use_personal_deduction).toBe(true)
  })
  it('0 explicit → salvare → redeschidere: 0, deducere neaplicată (vechi: 587)', () => {
    const r = ciclu(true, '0')
    expect(r.salvat).toBe(0)
    expect(r.redeschis).toEqual({ personal_deduction: 0, use_personal_deduction: false })
    expect(vechiSalvare(true, '0')).toBe(587)
  })
})

describe('Neregresie: calculul cu bifa pornită rămâne identic', () => {
  // Valori așteptate calculate de mână (CAS 25%, CASS 10%, impozit 10%):
  //   4050, dp 587: 4050 − 1012,5 − 405 = 2632,5; baza 2045,5; impozit 204,55 → net 2427,95
  //   5000, dp 587: 5000 − 1250 − 500 = 3250; baza 2663; impozit 266,3 → net 2983,70
  //   5000, dp 300: baza 2950; impozit 295 → net 2955
  //   7500, dp 587: 7500 − 2625 = 4875; baza 4288; impozit 428,8 → net 4446,20
  //   12000, dp 0:  12000 − 4200 = 7800; baza 7800; impozit 780 → net 7020
  const cazuri = [
    { brut: 4050, salvatInainte: null, net: 2427.95 },
    { brut: 4050, salvatInainte: undefined, net: 2427.95 }, // angajat fără rând de salariu
    { brut: 5000, salvatInainte: 587, net: 2983.7 },
    { brut: 5000, salvatInainte: 300, net: 2955 },
    { brut: 7500, salvatInainte: 587, net: 4446.2 },
  ]
  for (const c of cazuri) {
    it(`brut ${c.brut}, deducere salvată ${c.salvatInainte}: aceeași valoare salvată și același net ca înainte`, () => {
      const deschis = deducereLaDeschidere(c.salvatInainte)
      expect(deschis.use_personal_deduction).toBe(true)
      const nou = ciclu(deschis.use_personal_deduction, deschis.personal_deduction)
      const vechi = vechiSalvare(true, deschis.personal_deduction)
      expect(nou.salvat).toBe(vechi)
      expect(netEstimativ(fisa(c.brut, nou.redeschis))).toBe(c.net)
      expect(netEstimativ(fisa(c.brut, vechiDeschidere(vechi)))).toBe(c.net)
    })
  }
  it('fișă salvată fără modificări: valoarea din BD nu se schimbă pentru orice deducere pozitivă', () => {
    for (const v of [1, 100, 412.5, 587, 1000]) {
      const d = deducereLaDeschidere(v)
      expect(ciclu(d.use_personal_deduction, d.personal_deduction).salvat).toBe(vechiSalvare(true, d.personal_deduction))
    }
  })
  it('scutit de impozit: deducerea nu contează, net identic', () => {
    expect(netEstimativ(fisa(5000, { tax_exempt: true, ...deducereLaDeschidere(587) }))).toBe(3250)
    expect(netEstimativ(fisa(5000, { tax_exempt: true, ...deducereLaDeschidere(0) }))).toBe(3250)
  })
  it('bifa oprită: net fără deducere (12000 → 7020; 5000 → 2925)', () => {
    expect(netEstimativ(fisa(12000, ciclu(false, 587).redeschis))).toBe(7020)
    expect(netEstimativ(fisa(5000, ciclu(false, 587).redeschis))).toBe(2925)
  })
})
