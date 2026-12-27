import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { valoareMiscare, laSchimbareTip, cantitateProductie, campuriMiscare } from './magazieProductieMiscare.js'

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
  // review r4 #1527 (P2): vânzare → custodie → vânzare ștergea valoarea scrisă (și beneficiarul) și lăsa salvarea cu NULL; main păstra valoarea
  it('schimbarea tipului NU șterge ce a scris omul: vânzare → custodie → vânzare păstrează valoarea și beneficiarul', () => {
    const f = { tip: 'iesire_vanzare', cantitate: '3', site_id: '7', beneficiar: 'X SRL', valoare_lei: '1.250,50', note: 'n' }
    const custodie = laSchimbareTip(f, 'iesire_custodie')
    expect(custodie).toEqual({ ...f, tip: 'iesire_custodie' })
    expect(laSchimbareTip(custodie, 'iesire_vanzare')).toEqual(f)
    expect(laSchimbareTip(laSchimbareTip(f, 'iesire_proiect'), 'iesire_vanzare')).toEqual(f)
  })
  it('la salvare pleacă doar câmpurile tipului ales: valoarea / beneficiarul / șantierul rămase din alt tip nu pleacă și nu blochează', () => {
    const f = { tip: 'iesire_vanzare', cantitate: '3', site_id: '7', beneficiar: ' X SRL ', valoare_lei: '1.250,50', note: 'n' }
    expect(campuriMiscare(f)).toEqual({ eroare: '', site_id: null, beneficiar: 'X SRL', valoare_lei: 1250.5 })
    expect(campuriMiscare({ ...f, tip: 'iesire_custodie' })).toEqual({ eroare: '', site_id: null, beneficiar: 'X SRL', valoare_lei: null })
    expect(campuriMiscare({ ...f, tip: 'iesire_proiect' })).toEqual({ eroare: '', site_id: 7, beneficiar: null, valoare_lei: null })
    expect(campuriMiscare({ ...f, tip: 'iesire_proiect', site_id: '' })).toEqual({ eroare: '', site_id: null, beneficiar: null, valoare_lei: null })
    expect(campuriMiscare({ ...f, tip: 'intrare_corectie', valoare_lei: 'abc' })).toEqual({ eroare: '', site_id: null, beneficiar: null, valoare_lei: null })
    // la vânzare valoarea ambiguă / invalidă = refuz, nimic nu pleacă
    expect(campuriMiscare({ ...f, valoare_lei: '12.500' })).toEqual({ eroare: expect.stringMatching(/^Valoare vânzare: „12\.500” poate însemna/), site_id: null, beneficiar: null, valoare_lei: null })
    expect(campuriMiscare({ ...f, valoare_lei: '' })).toEqual({ eroare: '', site_id: null, beneficiar: 'X SRL', valoare_lei: null })
  })
  it('ecranul folosește campuriMiscare la salvare și laSchimbareTip la selector (nu mai trimite valoare_lei / site_id / beneficiar pe orice tip)', () => {
    const src = readFileSync(new URL('./MagazieProductie.jsx', import.meta.url), 'utf8').split('\r').join('')
    const i = src.indexOf('function MiscareModal'), modal = src.slice(i, src.indexOf('\nfunction ', i + 10) > 0 ? src.indexOf('\nfunction ', i + 10) : undefined)
    expect(modal).toMatch(/const campuri = campuriMiscare\(f\)\n\s*if \(campuri\.eroare\) return onError\(campuri\.eroare\)/)
    expect(modal).toMatch(/site_id: campuri\.site_id,\n\s*beneficiar: campuri\.beneficiar,\n\s*valoare_lei: campuri\.valoare_lei,/)
    expect(modal).toMatch(/onChange=\{e => setF\(laSchimbareTip\(f, e\.target\.value\)\)\}/)
    expect(modal).not.toMatch(/citesteSumaRo\(f\.valoare_lei\)/)
    expect(modal).not.toMatch(/Number\(String\(f\.valoare_lei\)/)
    expect(modal).not.toMatch(/f\.site_id \? Number\(f\.site_id\)/)
  })
})
