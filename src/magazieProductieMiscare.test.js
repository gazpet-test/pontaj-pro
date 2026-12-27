import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { valoareMiscare, laSchimbareTip, cantitateProductie } from './magazieProductieMiscare.js'

// review r3 #1527 (P1): cantitatea „1,5” a componentei lotului pleca drept NULL, fără avertisment; „1 250” la consumul din stoc dădea NaN → „Alege materialul”
describe('Producție → cantitatea componentei / consumului, prin cititorul comun', () => {
  it('scriere românească citită corect; neînțeleasă / ambiguă = refuz cu mesaj, nu NULL tăcut', () => {
    expect(cantitateProductie('1,5')).toEqual({ eroare: '', valoare: 1.5 })
    expect(cantitateProductie('1 250')).toEqual({ eroare: '', valoare: 1250 })
    expect(cantitateProductie('1.234,56')).toEqual({ eroare: '', valoare: 1234.56 })
    expect(cantitateProductie('abc')).toEqual({ eroare: 'Cantitate: „abc” nu e o cantitate validă. Exemple: 1250 · 1 250 · 1234,56 · 1,5.', valoare: null })
    expect(cantitateProductie('1.250').eroare).toMatch(/^Cantitate: „1\.250” poate însemna 1250 sau 1,25/)
    expect(cantitateProductie('1.250').valoare).toBeNull()
  })
  it('componenta (opțională): gol / 0 = fără cantitate, fără eroare; consumul (obligatoriu): gol / 0 = eroare', () => {
    expect(cantitateProductie('')).toEqual({ eroare: '', valoare: null })
    expect(cantitateProductie('0')).toEqual({ eroare: '', valoare: null })
    expect(cantitateProductie('', { obligatorie: true })).toEqual({ eroare: 'Completează cantitatea (mai mare ca 0).', valoare: null })
    expect(cantitateProductie('0', { obligatorie: true }).eroare).toMatch(/mai mare ca 0/)
    expect(cantitateProductie('2,5', { obligatorie: true })).toEqual({ eroare: '', valoare: 2.5 })
  })
  it('ecranul lotului folosește cititorul la componentă și la consumul din stoc (nu Number() / replace)', () => {
    const src = readFileSync(new URL('./MagazieProductie.jsx', import.meta.url), 'utf8').split('\r').join('')
    const i = src.indexOf('function LotModal'), lot = src.slice(i, src.indexOf('\nfunction ', i + 10))
    expect(lot).toMatch(/const cant = cantitateProductie\(cNou\.cantitate\)\n\s*if \(cant\.eroare\) return onError\(cant\.eroare\)/)
    expect(lot).toMatch(/cantitate: cant\.valoare, um: cNou\.um \|\| null,/)
    expect(lot).toMatch(/const cc = cantitateProductie\(matCant, \{ obligatorie: true \}\)\n\s*if \(cc\.eroare\) return onError\(cc\.eroare\)\n\s*const cant = cc\.valoare/)
    expect(lot).not.toMatch(/Number\(cNou\.cantitate\)/)
    expect(lot).not.toMatch(/Number\(String\(matCant\)/)
    // cititorul rulează înaintea oricărei scrieri (upload / insert)
    expect(lot.indexOf('cantitateProductie(cNou.cantitate)')).toBeLessThan(lot.indexOf("supabase.storage.from('productie').upload"))
  })
})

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
