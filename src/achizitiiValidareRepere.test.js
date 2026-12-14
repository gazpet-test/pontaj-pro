// Bug hunt 09.12.2026 #14 (+ aceeași regulă la cererea internă): rândul început și invalid oprește salvarea, cu numărul lui.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { valideazaRepere, randInceput, REPERE_COMANDA, LINII_CERERE } from './achizitiiValidareRepere.js'

const gol = () => ({ denumire: '', um: 'buc', cantitate: '', pret_unitar: '', termen_livrare: '', observatii: '' })

describe('valideazaRepere — comanda către furnizor (#14)', () => {
  it('cazul din constatare: 2 repere, al doilea cu denumire dar fără cantitate → refuz pe reperul 2 (nu salvare cu 1)', () => {
    const r = valideazaRepere([
      { ...gol(), denumire: 'Țeavă PE 110', cantitate: '12' },
      { ...gol(), denumire: 'Cot 90°', cantitate: '' },
    ], REPERE_COMANDA)
    assert.equal(r.ok, false)
    assert.equal(r.nr, 2)
    assert.match(r.eroare, /Reperul nr\. 2/)
    assert.match(r.eroare, /Cot 90°/)
  })

  it('rândurile complet goale (inclusiv UM implicit) se ignoră; cele valide se întorc în ordine, cu numărul din formular', () => {
    const r = valideazaRepere([gol(), { ...gol(), denumire: 'A', cantitate: '1' }, gol(), { ...gol(), denumire: 'B', cantitate: 2.5, pret_unitar: 0 }], REPERE_COMANDA)
    assert.equal(r.ok, true)
    assert.deepEqual(r.valide.map(v => [v.linie.denumire, v.nr]), [['A', 2], ['B', 4]])
  })

  it('rând început doar cu preț / termen / observații / UM schimbat, fără denumire → refuz', () => {
    for (const camp of [{ pret_unitar: '10' }, { termen_livrare: '2026-12-20' }, { observatii: 'urgent' }, { um: 'kg' }]) {
      const r = valideazaRepere([{ ...gol(), denumire: 'A', cantitate: '1' }, { ...gol(), ...camp }], REPERE_COMANDA)
      assert.equal(r.ok, false, JSON.stringify(camp))
      assert.equal(r.nr, 2)
      assert.match(r.eroare, /denumirea/)
    }
  })

  it('cantitate 0, negativă, nenumerică sau cu virgulă → refuz (nu ghicim separatorul)', () => {
    for (const cantitate of ['0', '-3', 'abc', '1,5', 0, NaN]) {
      const r = valideazaRepere([{ ...gol(), denumire: 'A', cantitate }], REPERE_COMANDA)
      assert.equal(r.ok, false, String(cantitate))
      assert.match(r.eroare, /cantitatea/)
    }
  })

  it('preț completat invalid → refuz; preț gol e permis', () => {
    assert.equal(valideazaRepere([{ ...gol(), denumire: 'A', cantitate: '1', pret_unitar: '-1' }], REPERE_COMANDA).ok, false)
    assert.equal(valideazaRepere([{ ...gol(), denumire: 'A', cantitate: '1', pret_unitar: 'x' }], REPERE_COMANDA).ok, false)
    assert.equal(valideazaRepere([{ ...gol(), denumire: 'A', cantitate: '1', pret_unitar: '' }], REPERE_COMANDA).ok, true)
  })

  it('niciun rând valid → refuz general', () => {
    const r = valideazaRepere([gol(), gol()], REPERE_COMANDA)
    assert.equal(r.ok, false)
    assert.equal(r.nr, null)
  })

  it('reperele venite din BD (cantitate număr, UM gol) se validează la fel', () => {
    assert.equal(valideazaRepere([{ denumire: 'A', um: '', cantitate: 3, pret_unitar: 12.5, termen_livrare: '', observatii: '' }], REPERE_COMANDA).ok, true)
    assert.equal(randInceput({ denumire: '', um: '', cantitate: '' }, REPERE_COMANDA), false)
  })
})

describe('valideazaRepere — cererea internă', () => {
  it('rândul început fără cantitate → refuz cu numărul rândului', () => {
    const r = valideazaRepere([
      { denumire: 'Flanșă', cantitate: '4', um: 'buc', observatii: '' },
      { denumire: 'Garnitură', cantitate: '', um: 'buc', observatii: '' },
    ], LINII_CERERE)
    assert.equal(r.ok, false)
    assert.match(r.eroare, /^Rândul 2/)
  })
})
