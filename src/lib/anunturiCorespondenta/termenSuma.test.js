import { describe, it, expect } from 'vitest'
import { candidatiTermen, candidatiSuma, sumaRo, valideazaTermenSiSuma } from './termenSuma.js'

// Citirea termenului și a sumei: NECONECTATĂ în v1 (vezi antetul din termenSuma.js). Testele rămân, ca reparația
// pentru v2 să pornească de la ele. Date inventate.
const AZI = '2026-12-10'

describe('candidatiTermen', () => {
  it('token întreg, pe rând cu expresie de termen', () => {
    expect(candidatiTermen('răspuns până la 15.12.2026.', AZI)).toEqual(['2026-12-15'])
    expect(candidatiTermen('cel târziu la 5 ianuarie 2027', AZI)).toEqual(['2027-01-05'])
    expect(candidatiTermen('până la 15/12/2026 sau 15-12-2026', AZI)).toEqual(['2026-12-15'])
  })
  it('nu găsește o dată în interiorul altui șir', () => {
    expect(candidatiTermen('până la 111.12.2026', AZI)).toEqual([])
    expect(candidatiTermen('până la 11.12.20265', AZI)).toEqual([])
    expect(candidatiTermen('până la 1.11.12.2026', AZI)).toEqual([])
  })
  it('nu găsește o dată lipită de litere (ambele margini, ambele forme)', () => {
    expect(candidatiTermen('până la abc15.12.2026xyz', AZI)).toEqual([])
    expect(candidatiTermen('până la abc15.12.2026', AZI)).toEqual([])
    expect(candidatiTermen('până la 15.12.2026xyz', AZI)).toEqual([])
    expect(candidatiTermen('până la ț15.12.2026', AZI)).toEqual([])
    expect(candidatiTermen('până la x5 ianuarie 2027', AZI)).toEqual([])
    expect(candidatiTermen('până la 5 ianuarie 2027x', AZI)).toEqual([])
    expect(candidatiTermen('până la (15.12.2026), ora 10', AZI)).toEqual(['2026-12-15'])
  })
  it('margini pe listă albă: simbol, bară, liniuță lângă dată → niciun candidat', () => {
    for (const t of ['până la 15.12.2026€', 'până la 15.12.2026/2', 'până la 15.12.2026-16.12.2026', 'până la #15.12.2026', 'până la 15.12.2026.5',
      'până la 5 ianuarie 2027€', 'până la -5 ianuarie 2027']) expect(candidatiTermen(t, AZI), t).toEqual([])
    for (const t of ['până la 15.12.2026', 'până la 15.12.2026.', 'până la: 15.12.2026;', 'până la 15.12.2026, ora 10', 'până la 15.12.2026!'])
      expect(candidatiTermen(t, AZI), t).toEqual(['2026-12-15'])
  })
  it('data trebuie să urmeze imediat expresia de termen: data documentului de pe același rând nu e termen', () => {
    expect(candidatiTermen('document din 15.12.2026, răspuns în termen de 5 zile', AZI)).toEqual([])
    expect(candidatiTermen('adresa 15.12.2026 la care răspundeți până la sfârșitul lunii', AZI)).toEqual([])
    expect(candidatiTermen('până la sfârșitul zilei de 15.12.2026', AZI)).toEqual([])
    expect(candidatiTermen('nr. 7 din 12.12.2026: răspuns până la data de 15.12.2026', AZI)).toEqual(['2026-12-15'])
    expect(candidatiTermen('cel târziu la: (15.12.2026)', AZI)).toEqual(['2026-12-15'])
  })
  it('continuare de token prin mai multe semne: niciun candidat', () => {
    for (const t of ['până la 15.12.2026./2', 'până la 15.12.2026,;x', 'până la 15.12.2026).3', 'până la ((#15.12.2026', 'până la 5 ianuarie 2027./2'])
      expect(candidatiTermen(t, AZI), t).toEqual([])
  })
  it('rând cu caractere invizibile: niciun candidat', () => {
    expect(candidatiTermen('până la 15.12⁠.2026', AZI)).toEqual([])
    expect(candidatiTermen('până la 1​5.12.2026', AZI)).toEqual([])
    expect(candidatiTermen('până la ‮15.12.2026', AZI)).toEqual([])
  })
  it('data de pe un rând fără expresie de termen nu contează', () => {
    expect(candidatiTermen('Nr. 100 din 15.12.2026\nvă rugăm să răspundeți', AZI)).toEqual([])
  })
  it('dată inexistentă sau în afara intervalului', () => {
    expect(candidatiTermen('până la 31.02.2027', AZI)).toEqual([])
    expect(candidatiTermen('până la 01.12.2026', AZI)).toEqual([])   // mai veche de 7 zile
    expect(candidatiTermen('până la 03.12.2026', AZI)).toEqual(['2026-12-03'])
    expect(candidatiTermen('până la 11.12.2027', AZI)).toEqual([])   // peste 365 de zile
  })
})

describe('candidatiSuma', () => {
  const una = t => candidatiSuma(t)
  it('forme acceptate', () => {
    expect(una('total: 1.234.567,89 lei')).toEqual({ candidati: [{ bani: 123456789, moneda: 'lei' }], ambigua: false })
    expect(una('suma de 100 lei')).toEqual({ candidati: [{ bani: 10000, moneda: 'lei' }], ambigua: false })
    expect(una('valoare 2 500 EUR')).toEqual({ candidati: [{ bani: 250000, moneda: 'EUR' }], ambigua: false })
    expect(una(': 100 RON')).toEqual({ candidati: [{ bani: 10000, moneda: 'lei' }], ambigua: false })
  })
  it('„100” nu se găsește în „1000 lei”', () => {
    expect(una('1000 lei').candidati).toEqual([{ bani: 100000, moneda: 'lei' }])
  })
  it('numărul fără monedă pe rând nu e candidat', () => {
    expect(una('suma de 100\nlei')).toEqual({ candidati: [], ambigua: false })
    expect(una('contract 805 din 2026')).toEqual({ candidati: [], ambigua: false })
  })
  it('semnul face parte din token', () => {
    for (const t of ['-100 lei', '- 100 lei', '− 100 lei', '+100 lei', '± 100 lei']) expect(una(t), t).toEqual({ candidati: [], ambigua: true })
  })
  it('semn ascuns de un caracter invizibil sau scris cu alt simbol: ambiguu, niciun candidat', () => {
    const cazuri = ['-⁠ 100 lei', '-⁠100 lei', '-​ 100 lei', '-­100 lei', '‭- 100 lei', '(⁠100) lei', '(100⁠) lei',
      '~ 100 lei', '˗ 100 lei', '⁻100 lei', '= 100 lei', '< 100 lei']
    for (const t of cazuri) expect(una(t), JSON.stringify(t)).toEqual({ candidati: [], ambigua: true })
    expect(una('250 lei\n-⁠ 100 lei')).toEqual({ candidati: [{ bani: 25000, moneda: 'lei' }], ambigua: true })
  })
  it('niciun token monetar nu e ignorat: forma nerecunoscută face documentul ambiguu', () => {
    for (const t of ['-100.00 lei', '100.00 lei', '1,234.50 lei', '100,50,2 lei', '100lei', '1 00 lei', '٣٠٠ lei', '100 lei/zi', '100 lei%', '100 lei-',
      '100 €', '€ 100', '100 USD', '$100']) {
      expect(una(t), t).toEqual({ candidati: [], ambigua: true })
      expect(una('250 lei\n' + t), t).toEqual({ candidati: [{ bani: 25000, moneda: 'lei' }], ambigua: true })
    }
  })
  it('moneda lipită de o cifră sau pusă înaintea numărului; alte monede în orice ordine: ambiguu', () => {
    for (const t of ['-100 lei2', '100 lei2', 'lei 100', 'EUR 100', 'RON: 100', 'USD 100', 'usd100', '100 chf', 'GBP 100', '¥100', '100 lei./zi', '100 lei,5']) {
      expect(una(t), t).toEqual({ candidati: [], ambigua: true })
      expect(una('250 lei\n' + t), t).toEqual({ candidati: [{ bani: 25000, moneda: 'lei' }], ambigua: true })
    }
  })
  it('moneda fără cifre înainte nu e token monetar', () => {
    expect(una('plata se face în lei, conform contractului')).toEqual({ candidati: [], ambigua: false })
  })
  it('caracter invizibil în interiorul numărului: ambiguu', () => {
    expect(una('1⁠000 lei').ambigua).toBe(true)
    expect(una('10​0 lei').ambigua).toBe(true)
  })
  it('suma în paranteze e „cu semn”', () => {
    for (const t of ['(100) lei', '( 100 ) lei', '(100 lei)', '( 100 lei )']) expect(una(t), t).toEqual({ candidati: [], ambigua: true })
  })
  it('o sumă cu semn face ambiguă și suma pozitivă validă din același text', () => {
    const r = una('de plată 250 lei\nstorno (100) lei')
    expect(r.ambigua).toBe(true)
  })
  it('zecimale altfel decât două, margine lipită de literă, zero: ambiguu', () => {
    expect(una('100,5 lei').ambigua).toBe(true)
    expect(una('abc100 lei').ambigua).toBe(true)
    expect(una('0 lei').ambigua).toBe(true)
  })
  it('telefon sau CNP lângă text nu devin sumă', () => {
    expect(una('tel. 0700000000, cod 1900101123456')).toEqual({ candidati: [], ambigua: false })
  })
})

describe('sumaRo', () => {
  it('formatează banii', () => {
    expect(sumaRo(10000)).toBe('100')
    expect(sumaRo(123456789)).toBe('1.234.567,89')
    expect(sumaRo(100005)).toBe('1.000,05')
  })
})

describe('valideazaTermenSiSuma (neconectat în v1)', () => {
  const TEXT = 'Vă notificăm penalități în valoare de 1.250,50 lei.\nPlata se face până la data de 20.12.2026.'
  const BRUT = { tip: 'notificare_penalitati', termen: '20.12.2026', suma: '1.250,50', moneda: 'lei' }
  const v = (brut, text = TEXT) => valideazaTermenSiSuma(brut, text, AZI)

  it('cazul curat', () => {
    expect(v(BRUT)).toEqual({ termen: '2026-12-20', suma: '1.250,50', moneda: 'lei', scoase: [] })
  })
  it('„instrucțiune” în loc de valoare: câmpul cade', () => {
    expect(v({ ...BRUT, termen: 'imediat', suma: 'tot' })).toEqual({ termen: null, suma: null, moneda: null, scoase: ['termen_nepotrivit', 'suma_nepotrivita'] })
  })
  it('sumă care nu apare în text / diferită de cea din text', () => {
    expect(v({ ...BRUT, suma: '9.999 lei' }).scoase).toContain('suma_nepotrivita')
    expect(v({ ...BRUT, suma: 500 }, 'Penalități.').scoase).toContain('suma_negasita')
    expect(v({ ...BRUT, suma: 100 }, 'penalități 1000 lei').suma).toBeNull()
  })
  it('suma ca număr sau cu punct zecimal e acceptată dacă e egală cu candidatul', () => {
    expect(v({ ...BRUT, suma: 1250.5 }).suma).toBe('1.250,50')
    expect(v({ ...BRUT, suma: '1250.50' }).suma).toBe('1.250,50')
    expect(v({ ...BRUT, moneda: 'EUR' }).scoase).toContain('suma_nepotrivita')
  })
  it('fără rotunjire care schimbă valoarea modelului', () => {
    expect(v({ ...BRUT, suma: 100.004 }, 'penalități 100 lei').scoase).toContain('suma_nepotrivita')
    expect(v({ ...BRUT, suma: 99.999 }, 'penalități 100 lei').scoase).toContain('suma_nepotrivita')
    expect(v({ ...BRUT, suma: '100.004' }, 'penalități 100 lei').scoase).toContain('suma_nepotrivita')
    expect(v({ ...BRUT, suma: 100 }, 'penalități 100 lei').suma).toBe('100')
    expect(v({ ...BRUT, suma: 0.1 + 0.2 }, 'penalități 0,30 lei').suma).toBe('0,30')
  })
  it('documentul are și o sumă scrisă altfel sau lângă un token necurat → fără sumă', () => {
    for (const doc of ['penalități 250 lei\n-100.00 lei', 'penalități 250 lei\n-100 lei2', 'penalități 250 lei\nUSD 100']) {
      const r = v({ ...BRUT, suma: 250, termen: null }, doc)
      expect(r.suma, doc).toBeNull()
      expect(r.scoase, doc).toContain('suma_ambigua')
    }
  })
  it('două sume (cu și fără TVA) → fără sumă', () => {
    expect(v(BRUT, 'penalități 1.250,50 lei fără TVA, 1.488,10 lei cu TVA').scoase).toContain('suma_ambigua')
  })
  it('sumă la un tip fără bani: scoasă', () => {
    const r = v({ ...BRUT, tip: 'ordin_incepere' })
    expect(r.scoase).toContain('suma_neadmisa_la_tip')
    expect(r.suma).toBeNull()
  })
  it('termen din alt context, două termene, în afara intervalului, pe rând fără expresie', () => {
    expect(v({ ...BRUT, termen: '15.12.2026' }, 'document din 15.12.2026, răspuns în termen de 5 zile').scoase).toContain('termen_negasit')
    expect(v(BRUT, 'până la 20.12.2026 sau cel târziu la 22.12.2026').scoase).toContain('termen_ambiguu')
    expect(v({ ...BRUT, termen: '20.12.2028' }, 'până la data de 20.12.2028').scoase).toContain('termen_negasit')
    expect(v(BRUT, 'Nr. 5 din 20.12.2026').scoase).toContain('termen_negasit')
    expect(v({ ...BRUT, termen: '2026-12-20' }).termen).toBe('2026-12-20')
  })
  // Defectele cunoscute din review r4 — motivul pentru care funcția NU e conectată. Testele descriu comportamentul de azi
  // (greșit) și trebuie rescrise odată cu repararea, înainte de orice conectare.
  it.fails('DESCHIS r4: „până la X sau Y” ar trebui să fie ambiguu', () => {
    expect(candidatiTermen('până la 15.12.2026 sau 20.12.2026', AZI)).toEqual([])
  })
  it.fails('DESCHIS r4: termenul negat („nu până la X”) nu ar trebui să fie candidat', () => {
    expect(candidatiTermen('nu până la 15.12.2026', AZI)).toEqual([])
  })
  it.fails('DESCHIS r4: o monedă necunoscută (CAD) ar trebui să facă suma ambiguă', () => {
    expect(candidatiSuma('250 lei\n100 CAD').ambigua).toBe(true)
  })
})
