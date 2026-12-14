import { describe, it, expect } from 'vitest'
import { parseCandidati, esteDeRepartizat, egalConstant, storageKeySafe, caleStorage, dataSigura, eObiectExistent, incarcaFaraSuprascriere, sha256Hex } from './candidati.js'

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
  it('recunoaște doar „obiectul există deja”, în forma documentată (cod 409 + Duplicate / mesajul exact)', () => {
    expect(eObiectExistent({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })).toBe(true)
    expect(eObiectExistent({ status: 409, error: 'Duplicate' })).toBe(true)
    expect(eObiectExistent({ statusCode: '409', message: 'The resource already exists' })).toBe(true)
  })
  it('orice altceva rămâne eroare de încărcare', () => {
    expect(eObiectExistent({ statusCode: '409', error: 'Conflict', message: 'Lock not available' })).toBe(false)
    expect(eObiectExistent({ status: 409, message: 'x' })).toBe(false)
    expect(eObiectExistent({ message: 'The resource already exists' })).toBe(false)
    expect(eObiectExistent({ statusCode: '400', error: 'Duplicate', message: 'The resource already exists' })).toBe(false)
    expect(eObiectExistent({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' })).toBe(false)
    expect(eObiectExistent({ statusCode: '500', message: 'Duplicate entry while handling request' })).toBe(false)
    expect(eObiectExistent({ message: 'duplicate key value violates unique constraint' })).toBe(false)
    expect(eObiectExistent(null)).toBe(false)
    expect(eObiectExistent('The resource already exists')).toBe(false)
  })
})

describe('incarcaFaraSuprascriere', () => {
  const EXISTA = { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }
  // bucket fals: ține obiectele în memorie și refuză suprascrierea, ca Storage cu upsert: false
  const bucket = (initial = {}) => {
    const b = { obiecte: new Map(Object.entries(initial)), incarcari: 0,
      upload: async (cale, bytes, opt) => { b.incarcari++; if (opt.upsert !== false) throw new Error('testul cere upsert: false'); if (b.obiecte.has(cale)) return { error: EXISTA }; b.obiecte.set(cale, bytes); return { error: null } },
      download: async (cale) => (b.obiecte.has(cale) ? { data: new Blob([b.obiecte.get(cale)]), error: null } : { data: null, error: { message: 'Object not found' } }) }
    return b
  }
  const A = new Uint8Array([1, 2, 3, 4]), B = new Uint8Array([1, 2, 3, 5]), C = new Uint8Array([1, 2, 3])

  it('obiect nou: încărcat, cu amprenta conținutului', async () => {
    const b = bucket()
    expect(await incarcaFaraSuprascriere(b, 'p/a.pdf', A, 'application/pdf')).toEqual({ ok: true, hash: await sha256Hex(A) })
    expect(b.obiecte.get('p/a.pdf')).toBe(A)
  })
  it('obiect existent cu ACELAȘI conținut (reîncercare, orfan): acceptat, nimic rescris', async () => {
    const b = bucket({ 'p/a.pdf': A })
    expect(await incarcaFaraSuprascriere(b, 'p/a.pdf', new Uint8Array([1, 2, 3, 4]), 'application/pdf')).toEqual({ ok: true, hash: await sha256Hex(A) })
    expect(b.obiecte.get('p/a.pdf')).toBe(A)
  })
  it('obiect existent cu ALT conținut (coliziune de cale sau fișier schimbat): continut_diferit, obiectul rămâne cel vechi', async () => {
    for (const nou of [B, C]) {
      const b = bucket({ 'p/a.pdf': A })
      expect(await incarcaFaraSuprascriere(b, 'p/a.pdf', nou, 'application/pdf')).toMatchObject({ ok: false, eroare: 'continut_diferit', status: 409 })
      expect(b.obiecte.get('p/a.pdf')).toBe(A)
    }
  })
  it('două apeluri simultane cu conținut diferit: unul câștigă, celălalt primește continut_diferit', async () => {
    const b = bucket()
    const r = await Promise.all([incarcaFaraSuprascriere(b, 'p/a.pdf', A, 'x'), incarcaFaraSuprascriere(b, 'p/a.pdf', B, 'x')])
    expect(r.filter(x => x.ok)).toHaveLength(1)
    expect(r.filter(x => x.eroare === 'continut_diferit')).toHaveLength(1)
    expect(r.find(x => x.ok).hash).toBe(await sha256Hex(b.obiecte.get('p/a.pdf')))
  })
  it('altă eroare de încărcare sau obiect existent care nu poate fi citit: eroare 500, fără „ok”', async () => {
    const b = bucket()
    b.upload = async () => ({ error: { statusCode: '413', error: 'Payload too large', message: 'prea mare' } })
    expect(await incarcaFaraSuprascriere(b, 'p/a.pdf', A, 'x')).toEqual({ ok: false, eroare: 'storage_upload', status: 500, detaliu: 'prea mare' })
    const d2 = bucket({ 'p/a.pdf': A })
    d2.download = async () => ({ data: null, error: { message: 'timeout' } })
    expect(await incarcaFaraSuprascriere(d2, 'p/a.pdf', A, 'x')).toEqual({ ok: false, eroare: 'storage_verificare', status: 500, detaliu: 'timeout' })
  })
})
