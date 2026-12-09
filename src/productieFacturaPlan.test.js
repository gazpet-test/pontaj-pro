// Bug hunt 09.12.2026 #4: factura de producție — material identificat neambiguu, refuz la UM diferită, plan înaintea scrierilor.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { planFactura, canonDenumire, canonUm, modelIlike, costMediuDupaIntrare, PLAFON_CANDIDATI } from './productieFacturaPlan.js'

// Căutarea simulată: ILIKE (fără diferență de litere, % = orice, \ escapează) pe lista de materiale.
const cautaIn = materiale => async model => {
  const re = new RegExp('^' + model.replace(/\\([\\%_])|([%_])|([^\\%_]+)/g, (m, esc, meta, lit) =>
    esc ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : meta === '%' ? '.*' : meta === '_' ? '.' : lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) + '$', 'is')
  return { data: materiale.filter(m => re.test(m.denumire)), error: null }
}
const MAT = [
  { id: 1, denumire: 'Țeavă OL 114x4', um: 'kg', cantitate: 500, cost_mediu: 6 },
  { id: 2, denumire: 'Flanșă DN100', um: 'buc', cantitate: 10, cost_mediu: 80 },
]
const linie = o => ({ descriere: 'Țeavă OL 114x4', cantitate: '12', um: 'kg', pret_unitar: '6,5', este_serviciu: false, ...o })

describe('planFactura (#4)', () => {
  it('cazul din constatare: factura în metri pe o denumire ținută în kilograme → refuz, nimic de scris', async () => {
    const r = await planFactura([linie({ um: 'm' })], cautaIn(MAT))
    assert.equal(r.ok, false)
    assert.match(r.eroare, /UM „m”/)
    assert.match(r.eroare, /„kg”/)
  })

  it('aceeași denumire, alt fel de scriere (litere, spații) + același UM → materialul existent', async () => {
    const r = await planFactura([linie({ descriere: '  țeavă  ol 114X4 ', um: 'KG.' })], cautaIn(MAT))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material.id, 1)
    assert.equal(r.plan[0].cant, 12)
    assert.equal(r.plan[0].pret, 6.5)
  })

  it('NU se mai alege „primul asemănător”: denumire care doar începe la fel → material nou', async () => {
    const r = await planFactura([linie({ descriere: 'Țeavă OL 114x4 zincată' })], cautaIn(MAT))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material, null)
  })

  it('două materiale cu aceeași denumire canonică în stoc → ambiguu, refuz', async () => {
    const r = await planFactura([linie()], cautaIn([...MAT, { id: 9, denumire: 'ȚEAVĂ OL 114X4', um: 'kg', cantitate: 1, cost_mediu: 5 }]))
    assert.equal(r.ok, false)
    assert.match(r.eroare, /2 materiale/)
  })

  it('metacaracterele din denumire (% _) nu potrivesc altceva', async () => {
    const r = await planFactura([linie({ descriere: 'Flanșă DN1_0', um: 'buc' })], cautaIn(MAT))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material, null)
    assert.equal(modelIlike('a%b_c\\d'), 'a\\%b\\_c\\\\d')
  })

  it('aceeași denumire de două ori în factură cu UM diferite → refuz', async () => {
    const r = await planFactura([linie({ descriere: 'Cot 90 DN100', um: 'buc' }), linie({ descriere: 'cot 90 dn100', um: 'kg' })], cautaIn(MAT))
    assert.equal(r.ok, false)
    assert.match(r.eroare, /Liniile 1 și 2/)
  })

  it('linia de stoc invalidă oprește (înainte era sărită tacit): cantitate 0 / text / „1.000” ambiguu, UM lipsă, descriere lipsă, preț invalid', async () => {
    for (const o of [{ cantitate: '0' }, { cantitate: 'abc' }, { cantitate: '1.000' }, { um: '' }, { descriere: '' }, { pret_unitar: '-3' }, { pret_unitar: '0' }]) {
      const r = await planFactura([linie(o)], cautaIn(MAT))
      assert.equal(r.ok, false, JSON.stringify(o))
      assert.match(r.eroare, /^Linia 1/)
    }
  })

  it('serviciile nu intră în stoc și nu se validează ca stoc; prețul gol e permis', async () => {
    const r = await planFactura([linie({ este_serviciu: true, cantitate: 'x', um: '' }), linie({ pret_unitar: '' })], cautaIn(MAT))
    assert.equal(r.ok, true)
    assert.equal(r.plan.length, 1)
    assert.equal(r.plan[0].nr, 2)
    assert.equal(r.plan[0].pret, null)
  })

  it('eroarea de căutare sau prea mulți candidați = excepție (nimic scris), nu „material nou”', async () => {
    await assert.rejects(planFactura([linie()], async () => ({ data: null, error: { message: 'timeout' } })), /Nimic nu a fost scris/)
    const multe = Array.from({ length: PLAFON_CANDIDATI + 1 }, (_, i) => ({ id: 100 + i, denumire: 'Țeavă OL 114x4 v' + i, um: 'kg' }))
    await assert.rejects(planFactura([linie()], async () => ({ data: multe, error: null })), /Prea multe/)
  })

  it('canonizări', () => {
    assert.equal(canonDenumire('  Țeavă   OL '), 'țeavă ol')
    assert.equal(canonUm(' Buc. '), 'buc')
    assert.notEqual(canonUm('m'), canonUm('ml'))
  })
})

describe('costMediuDupaIntrare — formula de dinainte, neschimbată', () => {
  it('ponderat, preț lipsă păstrează costul vechi, stoc gol ia prețul nou', () => {
    assert.deepEqual(costMediuDupaIntrare(500, 6, 100, 7.2), { cantitate: 600, cost_mediu: (500 * 6 + 100 * 7.2) / 600 })
    assert.deepEqual(costMediuDupaIntrare(500, 6, 100, null), { cantitate: 600, cost_mediu: 6 })
    assert.deepEqual(costMediuDupaIntrare(0, null, 10, 5), { cantitate: 10, cost_mediu: 5 })
    assert.deepEqual(costMediuDupaIntrare('500', '6', 100, 7.2).cantitate, 600)
  })
})
