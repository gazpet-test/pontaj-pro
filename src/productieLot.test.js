// Bug hunt 09.12.2026 #13: finalizarea lotului doar cu cantitatea SALVATĂ.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { verificaFinalizare, esecSigur } from './productieLot.js'

describe('verificaFinalizare (#13)', () => {
  it('cazul din constatare: 10 buc salvate, formularul arată 12 → refuz (salvează întâi)', () => {
    const r = verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '12')
    assert.equal(r.ok, false)
    assert.match(r.eroare, /12/)
    assert.match(r.eroare, /10 buc/)
  })

  it('formular = BD → se finalizează cantitatea din BD', () => {
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, 10), { ok: true, cant: 10 })
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: '10', status: null }, ' 10 '), { ok: true, cant: 10 })
  })

  it('lot deja finalizat (dublu-click / alt tab) → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'finalizat' }, '10').ok, false)
  })

  it('cantitate salvată invalidă (zecimală, 0, lipsă) → refuz; lot inexistent → refuz', () => {
    for (const cantitate of [2.5, 0, null, '']) assert.equal(verificaFinalizare({ id: 1, cantitate, status: 'in_lucru' }, String(cantitate ?? '')).ok, false)
    assert.equal(verificaFinalizare(null, '10').ok, false)
  })

  it('formular gol → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '').ok, false)
  })
})

describe('esecSigur (L05)', () => {
  it('doar 4xx e eșec sigur; rețea (0), 5xx sau fără status = necunoscut', () => {
    assert.equal(esecSigur({ status: 400 }), true)
    assert.equal(esecSigur({ status: 403 }), true)
    assert.equal(esecSigur({ status: 0 }), false)
    assert.equal(esecSigur({ status: 504 }), false)
    assert.equal(esecSigur({}), false)
  })
})
