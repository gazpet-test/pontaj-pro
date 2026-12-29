// „Trimite locația”: contractul mesajului (chatLocatie.js). Textele așteptate sunt scrise de mână (L25); coordonate inventate.
import { describe, it, expect } from 'vitest'
import { textLocatie, citesteLocatie, metriPrecizie, textEroareLocatie, adresaHarta } from './chatLocatie.js'

const PIN = String.fromCodePoint(0x1F4CD)
const PM = String.fromCharCode(0xB1)
const BUN = `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=44.946512,26.012345`

describe('locația: formatul mesajului', () => {
  it('textul trimis: 6 zecimale, precizia în metri întregi (cel puțin 1)', () => {
    expect(textLocatie(44.9465123, 26.0123449, 12.4)).toBe(BUN)
    expect(textLocatie(-33.8, -70.65, 0.2)).toBe(`${PIN} Locație (${PM}1 m): https://www.google.com/maps?q=-33.800000,-70.650000`)
    expect(textLocatie(0, 0, 1500.5)).toBe(`${PIN} Locație (${PM}1501 m): https://www.google.com/maps?q=0.000000,0.000000`)
    expect(textLocatie(90, 180, 5)).toBe(`${PIN} Locație (${PM}5 m): https://www.google.com/maps?q=90.000000,180.000000`)
  })
  it('poziție invalidă → nimic de trimis', () => {
    for (const [la, lo, p] of [[91, 0, 5], [0, 180.1, 5], [-90.5, 0, 5], [NaN, 1, 5], [1, Infinity, 5], [1, 2, -1], [1, 2, NaN], [null, 2, 3], ['x', 2, 3]]) {
      expect(textLocatie(la, lo, p)).toBeNull()
    }
    expect(metriPrecizie(undefined)).toBeNull()
  })
  it('bula recunoaște exact formatul (și reface linkul din numere)', () => {
    expect(citesteLocatie(BUN)).toEqual({ lat: 44.946512, lng: 26.012345, precizie: 12, url: 'https://www.google.com/maps?q=44.946512,26.012345' })
    expect(citesteLocatie(`${PIN} Locație (${PM}7 m): https://www.google.com/maps?q=-0.000001,-179.999999`)).toMatchObject({ lat: -0.000001, lng: -179.999999, precizie: 7 })
    expect(citesteLocatie(textLocatie(45.1, 25.2, 30))).toMatchObject({ lat: 45.1, lng: 25.2, precizie: 30 })
    expect(adresaHarta(45.1, 25.2)).toBe('https://www.google.com/maps?q=45.100000,25.200000')
  })
  it.each([
    ['coordonate în afara intervalului (lat 91)', `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=91.000000,26.012345`],
    ['coordonate în afara intervalului (lng 180.5)', `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=44.000000,180.500000`],
    ['text în plus după', BUN + ' vino aici'],
    ['rând nou după', BUN + '\n'],
    ['text în plus înainte', 'Uite: ' + BUN],
    ['alt domeniu', `${PIN} Locație (${PM}12 m): https://maps.exemplu.test/maps?q=44.946512,26.012345`],
    ['subdomeniu fals', `${PIN} Locație (${PM}12 m): https://www.google.com.exemplu.test/maps?q=44.946512,26.012345`],
    ['http în loc de https', `${PIN} Locație (${PM}12 m): http://www.google.com/maps?q=44.946512,26.012345`],
    ['5 zecimale', `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=44.94651,26.012345`],
    ['zero în față', `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=044.946512,26.012345`],
    ['parametru în plus', BUN + '&z=3'],
    ['fără ±', `${PIN} Locație (12 m): https://www.google.com/maps?q=44.946512,26.012345`],
    ['precizie 0', `${PIN} Locație (${PM}0 m): https://www.google.com/maps?q=44.946512,26.012345`],
    ['fără pin', `Locație (${PM}12 m): https://www.google.com/maps?q=44.946512,26.012345`],
    ['fără diacritice', `${PIN} Locatie (${PM}12 m): https://www.google.com/maps?q=44.946512,26.012345`],
    ['link simplu', 'https://www.google.com/maps?q=44.946512,26.012345'],
  ])('rămâne text simplu: %s', (_, text) => { expect(citesteLocatie(text)).toBeNull() })
  it('nu e text → null', () => { for (const x of [null, undefined, 12, {}]) expect(citesteLocatie(x)).toBeNull() })
})

describe('locația: mesajele de eroare', () => {
  it('refuz / fără semnal / timp depășit / fără suport: ce are omul de făcut', () => {
    expect(textEroareLocatie({ code: 1 })).toMatch(/^Nu ai dat voie la locație\. Permite-o/)
    expect(textEroareLocatie({ code: 2 })).toMatch(/fără semnal/)
    expect(textEroareLocatie({ code: 3 })).toMatch(/nu a venit la timp/)
    expect(textEroareLocatie(null)).toBe('Locația nu se poate afla pe acest dispozitiv / browser.')
  })
})
