import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { planModificareRepere } from './achizitiiModificaRepere.js'

// B1: o comandă emisă (aprobată) nu mai poate fi umflată din „✏️ Modifică repere”; scăderea / 0 rămân permise.
const baza = [
  { id: 11, denumire: 'Țeavă PE Dn110', cantitate: 10, observatii: null },
  { id: 12, denumire: 'Robinet Dn50', cantitate: 2.5, observatii: 'alb' },
]

describe('planModificareRepere — după emitere cantitatea doar scade', () => {
  it('creșterea 10 → 100 e refuzată, nimic de scris', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '100', observatii: '' } })
    expect(r.eroare).toMatch(/nu poate crește/)
    expect(r.eroare).toMatch(/10 → 100/)
    expect(r.actualizari).toEqual([])
  })

  it('creșterea pe O linie oprește tot formularul (nici liniile corecte nu pleacă)', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '5' }, 12: { cantitate: '2.6' } })
    expect(r.eroare).toMatch(/Robinet/)
    expect(r.actualizari).toEqual([])
  })

  it('scăderea și 0 (sau gol) trec, cu CAS pe cantitatea văzută la deschidere', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '4', observatii: ' livrează doar 4 ' }, 12: { cantitate: '' } })
    expect(r.eroare).toBe('')
    expect(r.actualizari).toEqual([
      { id: 11, cantitateVeche: 10, patch: { cantitate: 4, observatii: 'livrează doar 4' } },
      { id: 12, cantitateVeche: 2.5, patch: { cantitate: 0, observatii: null } },
    ])
  })

  it('aceeași cantitate și aceleași observații = nicio scriere', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '10', observatii: '' }, 12: { cantitate: 2.5, observatii: 'alb' } }))
      .toEqual({ eroare: '', actualizari: [] })
  })

  it('prețul nu pleacă niciodată din formular, chiar dacă apare în ce s-a trimis', () => {
    const r = planModificareRepere(baza, { 11: { cantitate: '9', pret_unitar: 999, observatii: '' } })
    expect(Object.keys(r.actualizari[0].patch).sort()).toEqual(['cantitate', 'observatii'])
  })

  it('valori invalide / negative / reper dispărut = eroare', () => {
    expect(planModificareRepere(baza, { 11: { cantitate: '-1' } }).eroare).not.toBe('')
    expect(planModificareRepere(baza, { 11: { cantitate: 'abc' } }).eroare).not.toBe('')
    expect(planModificareRepere(baza, { 99: { cantitate: '1' } }).eroare).toMatch(/nu mai e/)
  })

  it('ecranul folosește planul și scrie cu CAS (.eq pe cantitatea veche + .select)', () => {
    const src = readFileSync(new URL('./Achizitii.jsx', import.meta.url), 'utf8')
    const i = src.indexOf('salveazaModificariRepere: async')
    const corp = src.slice(i, src.indexOf('stergeLinie: async', i))
    expect(corp).toMatch(/planModificareRepere\(baza, patchMap\)/)
    expect(corp).toMatch(/\.eq\('cantitate', a\.cantitateVeche\)/)
    expect(corp).toMatch(/\.select\('id'\)/)
    expect(corp).not.toMatch(/Number\(p\.cantitate\)/)
  })
})
