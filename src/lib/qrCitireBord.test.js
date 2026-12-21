import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import {
  tipCitireBord, citesteValoareBord, valideazaCitireBord, textConfirmareCitireBord, TEXT_LIPSA_ORICARE,
} from './qrCitireBord.js'

// Așteptările sunt scrise de mână din regula owner-ului (07.12.2026), nu derivate din cod (L25):
// mașină (metric_tip 'km') → km obligatoriu; utilaj ('ore') → ore obligatorii; altfel cel puțin una.
// Plafoanele comune (citiriBord.js): km 1.500.000, salt 80.000; ore 50.000, salt 1.500.

describe('tipCitireBord — ce citire cerem', () => {
  const cazuri = [
    [{ metric_tip: 'km' }, 'km'],
    [{ metric_tip: 'ore' }, 'ore'],
    [{ metric_tip: 'none' }, 'oricare'],
    [{ metric_tip: null }, 'oricare'],
    [{}, 'oricare'],
    [null, 'oricare'],
    [undefined, 'oricare'],
    [{ metric_tip: 'KM' }, 'oricare'],      // valoare necunoscută ≠ mașină sigură
    [{ metric_tip: 'h' }, 'oricare'],
    [{ metric_tip: 'km ' }, 'oricare'],
  ]
  for (const [u, asteptat] of cazuri) {
    it(`${JSON.stringify(u)} → ${asteptat}`, () => assert.equal(tipCitireBord(u), asteptat))
  }
})

describe('citesteValoareBord', () => {
  const cazuri = [
    ['', { gol: true }],
    ['   ', { gol: true }],
    [null, { gol: true }],
    [undefined, { gol: true }],
    ['125400', { gol: false, valoare: 125400 }],
    [' 3450.5 ', { gol: false, valoare: 3450.5 }],
    ['007', { gol: false, valoare: 7 }],
    ['0', { gol: false, valoare: null }],
    ['0.0', { gol: false, valoare: null }],
    ['-5', { gol: false, valoare: null }],
    // forme valide ale lui input type="number" (HTML „valid floating-point number”), pozitive
    ['1e5', { gol: false, valoare: 100000 }],
    ['1.25E2', { gol: false, valoare: 125 }],
    ['.5', { gol: false, valoare: 0.5 }],
    ['12.', { gol: false, valoare: 12 }],
    ['1e-400', { gol: false, valoare: null }],   // se rotunjește la 0
    ['1e400', { gol: false, valoare: null }],    // infinit
    // ce nu e număr în forma HTML
    ['12,5', { gol: false, valoare: null }],
    ['1e', { gol: false, valoare: null }],
    ['0x10', { gol: false, valoare: null }],
    ['+5', { gol: false, valoare: null }],
    ['1 000', { gol: false, valoare: null }],
    ['abc', { gol: false, valoare: null }],
    ['Infinity', { gol: false, valoare: null }],
    [42, { gol: false, valoare: 42 }],
    [0, { gol: false, valoare: null }],
    [NaN, { gol: false, valoare: null }],
    [{}, { gol: false, valoare: null }],
  ]
  for (const [intrare, asteptat] of cazuri) {
    it(`${JSON.stringify(intrare)}`, () => assert.deepEqual(citesteValoareBord(intrare), asteptat))
  }
  it('câmp cu text necitibil (badInput: value = "") e GREȘIT, nu gol', () => {
    assert.deepEqual(citesteValoareBord('', true), { gol: false, valoare: null })
    assert.deepEqual(citesteValoareBord('125400', true), { gol: false, valoare: null })
    assert.deepEqual(citesteValoareBord('', false), { gol: true })
  })
})

const GRESIT_KM = 'Km: scrie un număr mai mare ca 0, ex: 125400'
const GRESIT_ORE = 'Ore: scrie un număr mai mare ca 0, ex: 3450 sau 3450.5 (cu punct)'

describe('valideazaCitireBord — mașină (km obligatoriu)', () => {
  it('fără km → blocat, mesaj „Scrie km de la bord”, lipsa = true', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '', ore: '' })
    assert.equal(r.ok, false)
    assert.equal(r.mesaj, 'Scrie km de la bord')
    assert.equal(r.erori.km, 'Scrie km de la bord')
    assert.equal(r.erori.ore, null)
    assert.equal(r.lipsa, true)
    assert.deepEqual(r.valori, { km: null, ore: null })
  })
  it('orele singure nu ajung la mașină (câmpul de ore nu se cere și nu se trimite)', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '', ore: '3450' })
    assert.equal(r.ok, false)
    assert.equal(r.mesaj, 'Scrie km de la bord')
  })
  it('km valid → ok, se trimite doar km', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '125400', ore: '999', ultimKm: 125000 })
    assert.equal(r.ok, true)
    assert.deepEqual(r.valori, { km: 125400, ore: null })
    assert.deepEqual(r.avertismente, [])
    assert.equal(r.mesaj, null)
    assert.equal(r.lipsa, false)
  })
  it('km greșit (0 / negativ / litere) → blocat cu mesaj de format, lipsa = false', () => {
    for (const km of ['0', '-10', 'abc']) {
      const r = valideazaCitireBord({ tip: 'km', km })
      assert.equal(r.ok, false, km)
      assert.equal(r.mesaj, GRESIT_KM, km)
      assert.equal(r.lipsa, false, km)
    }
  })
  it('km cu text necitibil (badInput) → eroare de format, nu „Scrie km”', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '', kmInvalid: true })
    assert.equal(r.ok, false)
    assert.equal(r.mesaj, GRESIT_KM)
    assert.equal(r.lipsa, false)
  })
  it('badInput pe câmpul care nu se cere (ore la mașină) nu contează', () => {
    assert.equal(valideazaCitireBord({ tip: 'km', km: '125400', ore: '', oreInvalid: true }).ok, true)
  })
  it('km sub ultima valoare → NU blochează, avertisment', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '124000', ultimKm: 125400 })
    assert.equal(r.ok, true)
    assert.equal(r.avertismente.length, 1)
    assert.match(r.avertismente[0], /mai puțin decât ultima valoare cunoscută \(125\.400 km\)/)
    assert.match(r.avertismente[0], /124\.000 km/)
  })
  it('km egal cu ultima valoare → fără avertisment', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '125400', ultimKm: 125400 })
    assert.deepEqual(r.avertismente, [])
  })
  it('o cifră în plus → avertisment, nu blocare; spune că biroul verifică', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '1254000', ultimKm: 125400 })
    assert.equal(r.ok, true)
    assert.equal(r.avertismente.length, 1)
    assert.match(r.avertismente[0], /cu 1\.128\.600 km peste ultima valoare cunoscută/)
    assert.match(r.avertismente[0], /alimentarea se salvează, iar biroul verifică cifra\.$/)
  })
  it('TKT-2026-0413: salt exact la pragul gărzii (3.000 km) → fără avertisment; 3.001 → avertisment (cazul 226.000 → 335.298)', () => {
    assert.deepEqual(valideazaCitireBord({ tip: 'km', km: '103000', ultimKm: 100000 }).avertismente, [])
    assert.equal(valideazaCitireBord({ tip: 'km', km: '103001', ultimKm: 100000 }).avertismente.length, 1)
    assert.match(valideazaCitireBord({ tip: 'km', km: '335298', ultimKm: 226000 }).avertismente[0], /cu 109\.298 km peste ultima valoare cunoscută \(226\.000 km\)/)
  })
  it('TKT-2026-0413: ore — pragul gărzii e 300 h', () => {
    assert.deepEqual(valideazaCitireBord({ tip: 'ore', ore: '5300', ultimOre: 5000 }).avertismente, [])
    assert.equal(valideazaCitireBord({ tip: 'ore', ore: '5301', ultimOre: 5000 }).avertismente.length, 1)
  })
  it('peste plafon (1.500.000 km) fără istoric → avertisment', () => {
    const r = valideazaCitireBord({ tip: 'km', km: '1500001' })
    assert.equal(r.ok, true)
    assert.equal(r.avertismente.length, 1)
    assert.match(r.avertismente[0], /pare prea mult/)
    assert.deepEqual(valideazaCitireBord({ tip: 'km', km: '1500000' }).avertismente, [])
  })
  it('ultima valoare lipsă / 0 / text → fără avertisment de regres', () => {
    for (const ultimKm of [null, undefined, 0, '', 'abc', -5]) {
      assert.deepEqual(valideazaCitireBord({ tip: 'km', km: '10', ultimKm }).avertismente, [], String(ultimKm))
    }
  })
  it('ultima valoare venită ca text numeric („125400”) e folosită', () => {
    assert.equal(valideazaCitireBord({ tip: 'km', km: '100', ultimKm: '125400' }).avertismente.length, 1)
  })
})

describe('valideazaCitireBord — utilaj (ore obligatorii)', () => {
  it('fără ore → blocat, „Scrie orele de la bord”', () => {
    const r = valideazaCitireBord({ tip: 'ore', km: '125400', ore: '' })
    assert.equal(r.ok, false)
    assert.equal(r.mesaj, 'Scrie orele de la bord')
    assert.equal(r.erori.ore, 'Scrie orele de la bord')
    assert.equal(r.erori.km, null)
    assert.equal(r.lipsa, true)
  })
  it('ore cu zecimale → ok, se trimit doar orele', () => {
    const r = valideazaCitireBord({ tip: 'ore', km: '5', ore: '3450.5', ultimOre: 3440 })
    assert.equal(r.ok, true)
    assert.deepEqual(r.valori, { km: null, ore: 3450.5 })
    assert.deepEqual(r.avertismente, [])
  })
  it('ore sub ultima valoare → avertisment', () => {
    const r = valideazaCitireBord({ tip: 'ore', ore: '3400', ultimOre: 3450 })
    assert.equal(r.ok, true)
    assert.equal(r.avertismente.length, 1)
    assert.match(r.avertismente[0], /3\.400 ore, mai puțin decât ultima valoare cunoscută \(3\.450 ore\)/)
  })
  it('ore: salt peste 300 (garda TKT-2026-0413) → avertisment; peste plafonul de 50.000 → „pare prea mult”', () => {
    assert.equal(valideazaCitireBord({ tip: 'ore', ore: '3751', ultimOre: 3450 }).avertismente.length, 1)
    assert.deepEqual(valideazaCitireBord({ tip: 'ore', ore: '3750', ultimOre: 3450 }).avertismente, [])
    assert.match(valideazaCitireBord({ tip: 'ore', ore: '50001' }).avertismente[0], /pare prea mult/)
  })
})

describe('valideazaCitireBord — tip nesigur (cel puțin una)', () => {
  it('ambele goale → blocat, mesajul comun pe ambele câmpuri', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '', ore: '' })
    assert.equal(r.ok, false)
    assert.equal(r.mesaj, TEXT_LIPSA_ORICARE)
    assert.equal(r.erori.km, TEXT_LIPSA_ORICARE)
    assert.equal(r.erori.ore, TEXT_LIPSA_ORICARE)
    assert.equal(r.lipsa, true)
  })
  it('doar km → ok', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '88000', ore: '' })
    assert.equal(r.ok, true)
    assert.deepEqual(r.valori, { km: 88000, ore: null })
  })
  it('doar ore → ok', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '', ore: '1200' })
    assert.equal(r.ok, true)
    assert.deepEqual(r.valori, { km: null, ore: 1200 })
  })
  it('ambele → ok, se trimit ambele', () => {
    assert.deepEqual(valideazaCitireBord({ tip: 'oricare', km: '88000', ore: '1200' }).valori, { km: 88000, ore: 1200 })
  })
  it('una bună + una greșită → blocat pe cea greșită (nu trimitem gunoi)', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '88000', ore: '0' })
    assert.equal(r.ok, false)
    assert.equal(r.erori.ore, GRESIT_ORE)
    assert.equal(r.erori.km, null)
    assert.equal(r.lipsa, false)
    assert.deepEqual(r.valori, { km: null, ore: null })
    assert.deepEqual(r.avertismente, [])
  })
  it('km bun + ore cu text necitibil (badInput, value "") → blocat pe ore, nu trimite ore null (Jakarinos r1)', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '88000', ore: '', oreInvalid: true })
    assert.equal(r.ok, false)
    assert.equal(r.erori.ore, GRESIT_ORE)
    assert.equal(r.erori.km, null)
    assert.deepEqual(r.valori, { km: null, ore: null })
  })
  it('utilaj: ore cu text necitibil → eroare de format, nu „Scrie orele”', () => {
    const r = valideazaCitireBord({ tip: 'ore', ore: '', oreInvalid: true })
    assert.equal(r.mesaj, GRESIT_ORE)
    assert.equal(r.lipsa, false)
  })
  it('tip necunoscut / lipsă se tratează ca „oricare”', () => {
    assert.equal(valideazaCitireBord({ tip: undefined, km: '', ore: '5' }).ok, true)
    assert.equal(valideazaCitireBord({ tip: 'altceva', km: '', ore: '' }).mesaj, TEXT_LIPSA_ORICARE)
  })
  it('avertismentele ambelor câmpuri se adună', () => {
    const r = valideazaCitireBord({ tip: 'oricare', km: '100', ore: '10', ultimKm: 200, ultimOre: 20 })
    assert.equal(r.ok, true)
    assert.equal(r.avertismente.length, 2)
  })
})

describe('textConfirmareCitireBord', () => {
  it('listează avertismentele și întreabă „Trimit oricum?”', () => {
    const t = textConfirmareCitireBord(['A', 'B'])
    assert.equal(t, '⚠️ Verifică cifra de la bord:\n\n• A\n• B\n\nTrimit oricum?')
  })
})
