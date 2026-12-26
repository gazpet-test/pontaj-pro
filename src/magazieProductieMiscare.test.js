import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { valoareMiscare, laSchimbareTip } from './magazieProductieMiscare.js'

describe('Producție → mișcare de stoc: valoarea doar la vânzare', () => {
  it('vânzare: suma românească citită cu cititorul comun; ambiguu / invalid = eroare', () => {
    expect(valoareMiscare('iesire_vanzare', '12.500,00')).toEqual({ eroare: '', valoare: 12500 })
    expect(valoareMiscare('iesire_vanzare', '12.500').eroare).toMatch(/poate însemna/)
    expect(valoareMiscare('iesire_vanzare', 'abc').eroare).toMatch(/nu e o sumă validă/)
    expect(valoareMiscare('iesire_vanzare', '')).toEqual({ eroare: '', valoare: null })
  })
  it('alt tip: o valoare rămasă ascunsă (chiar invalidă) nu pleacă și nu blochează', () => {
    expect(valoareMiscare('iesire_proiect', '12.500')).toEqual({ eroare: '', valoare: null })
    expect(valoareMiscare('iesire_custodie', '999')).toEqual({ eroare: '', valoare: null })
    expect(valoareMiscare('intrare_corectie', 'abc')).toEqual({ eroare: '', valoare: null })
  })
  it('schimbarea tipului golește câmpurile care nu mai sunt pe ecran', () => {
    const f = { tip: 'iesire_vanzare', cantitate: '3', site_id: '7', beneficiar: 'X SRL', valoare_lei: '12.500', note: 'n' }
    expect(laSchimbareTip(f, 'iesire_proiect')).toEqual({ ...f, tip: 'iesire_proiect', valoare_lei: '', beneficiar: '' })
    expect(laSchimbareTip(f, 'iesire_custodie')).toEqual({ ...f, tip: 'iesire_custodie', valoare_lei: '', site_id: '' })
    expect(laSchimbareTip({ ...f, tip: 'iesire_proiect' }, 'iesire_vanzare')).toEqual({ ...f, tip: 'iesire_vanzare', site_id: '' })
  })
  it('ecranul folosește ambele (nu mai trimite valoare_lei pe orice tip)', () => {
    const src = readFileSync(new URL('./MagazieProductie.jsx', import.meta.url), 'utf8').split('\r').join('')
    const i = src.indexOf('function MiscareModal'), modal = src.slice(i, src.indexOf('\nfunction ', i + 10) > 0 ? src.indexOf('\nfunction ', i + 10) : undefined)
    expect(modal).toMatch(/const val = valoareMiscare\(f\.tip, f\.valoare_lei\)\n\s*if \(val\.eroare\) return onError\(val\.eroare\)/)
    expect(modal).toMatch(/valoare_lei: val\.valoare,/)
    expect(modal).toMatch(/onChange=\{e => setF\(laSchimbareTip\(f, e\.target\.value\)\)\}/)
    expect(modal).not.toMatch(/citesteSumaRo\(f\.valoare_lei\)/)
  })
})
