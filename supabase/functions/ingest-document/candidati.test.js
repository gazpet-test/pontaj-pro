import { describe, it, expect } from 'vitest'
import { parseCandidati, esteDeRepartizat, egalConstant, storageKeySafe, caleStorage, dataSigura, eObiectExistent } from './candidati.js'

describe('candidați', () => {
  it('array sau text, fără prefix Automatizari/, deduplicat fără majuscule', () => {
    expect(parseCandidati(['Automatizari/Prunisor-Jupa-Lot1', 'prunisor-jupa-lot1', ' Prunisor-Jupa-Lot2 ', ''])).toEqual(['Prunisor-Jupa-Lot1', 'Prunisor-Jupa-Lot2'])
    expect(parseCandidati('A, B;C')).toEqual(['A', 'B', 'C'])
    expect(parseCandidati(null)).toEqual([])
    expect(parseCandidati({ x: 1 })).toEqual([])
  })
  it('limite: max 20 candidați × 80 caractere', () => {
    expect(parseCandidati(Array.from({ length: 30 }, (_, i) => 'P' + i))).toHaveLength(20)
    expect(parseCandidati(['x'.repeat(200)])[0]).toHaveLength(80)
  })
  it('slug de coadă', () => {
    expect(esteDeRepartizat('_de_repartizat')).toBe(true)
    expect(esteDeRepartizat(' _DE_REPARTIZAT ')).toBe(true)
    expect(esteDeRepartizat('Bentu')).toBe(false)
  })
})

describe('secret și cale', () => {
  it('dataSigura: invalid/lipsă → acum, valid → păstrat', () => {
    expect(dataSigura('2026-10-13T08:00:00Z').toISOString()).toBe('2026-10-13T08:00:00.000Z')
    expect(Number.isNaN(dataSigura('nu e data').getTime())).toBe(false)
    expect(Number.isNaN(dataSigura(undefined).getTime())).toBe(false)
  })
  it('egalConstant', () => {
    expect(egalConstant('abc', 'abc')).toBe(true)
    expect(egalConstant('abd', 'abc')).toBe(false)
    expect(egalConstant('', '')).toBe(false)
    expect(egalConstant('x', undefined)).toBe(false)
  })
  it('cale Storage identică cu v16 pentru proiecte și sub _de_repartizat pentru coadă', () => {
    const d = new Date('2026-10-13T08:00:00Z')
    expect(caleStorage({ prefix: '27', dataMail: d, messageId: '18f0abcd12345678', numeFisier: 'Proces verbal ș.a.pdf' })).toBe('27/2026/10/12345678_Proces_verbal_s.a.pdf')
    expect(caleStorage({ prefix: '_de_repartizat', dataMail: d, messageId: 'm1', numeFisier: '' })).toBe('_de_repartizat/2026/10/m1_fisier')
    expect(storageKeySafe('ăîșțâ__x')).toBe('aista_x')
  })
})

describe('Storage fără suprascriere', () => {
  it('recunoaște doar „obiectul există deja”', () => {
    expect(eObiectExistent({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })).toBe(true)
    expect(eObiectExistent({ status: 409, message: 'x' })).toBe(true)
    expect(eObiectExistent({ message: 'The resource already exists' })).toBe(true)
    expect(eObiectExistent({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' })).toBe(false)
    expect(eObiectExistent({ statusCode: '500', message: 'Internal error' })).toBe(false)
    expect(eObiectExistent({ message: 'duplicate key value violates unique constraint' })).toBe(false)
    expect(eObiectExistent(null)).toBe(false)
    expect(eObiectExistent('The resource already exists')).toBe(false)
  })
})
