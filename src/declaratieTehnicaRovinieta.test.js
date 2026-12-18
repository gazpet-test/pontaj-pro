// 18.12.2026 (decizia owner-ului): Camion / Cap tractor (peste 3,5 t, taxa pe km TollRo) nu mai cer rovinietă la declarația tehnică;
// autoturismele / autoutilitarele o cer în continuare. Aceeași regulă în view (20270229d, poate_emite_declaratie).
import { describe, it, expect } from 'vitest'
import { cerinteAplicabile, faraRovinieta } from './lib/declaratieTehnicaCerinte.js'

const st = cat_tip => ({ clasa: 'auto', cat_tip, service_ok: true, itp_ok: true, itp_exp: '2027-01-01', rca_ok: true, rca_exp: '2027-01-01', rovinieta_ok: false, rovinieta_exp: null })

describe('rovinieta la declarația tehnică', () => {
  it('Camion / Cap tractor: fără rovinietă în cerințe', () => {
    for (const t of ['Camion', 'Cap tractor']) expect(cerinteAplicabile(st(t)).map(c => c.key)).toEqual(['service', 'itp', 'rca'])
  })
  it('Autoturism / Autoutilitară: rovinieta rămâne cerută', () => {
    for (const t of ['Autoturism', 'Autoutilitară']) expect(cerinteAplicabile(st(t)).map(c => c.key)).toEqual(['service', 'itp', 'rca', 'rovinieta'])
  })
  it('remorcile și utilajele: neschimbate', () => {
    expect(cerinteAplicabile({ ...st('Remorcă'), clasa: 'tractat' }).map(c => c.key)).toEqual(['itp', 'rca'])
    expect(cerinteAplicabile({ clasa: 'utilaj', service_ok: true, necesita_iscir: false }).map(c => c.key)).toEqual(['service'])
  })
  it('faraRovinieta doar pe categorie, exact', () => {
    expect([faraRovinieta('Camion'), faraRovinieta('Cap tractor'), faraRovinieta('camion'), faraRovinieta('Autoutilitară'), faraRovinieta(null)]).toEqual([true, true, false, false, false])
  })
})
