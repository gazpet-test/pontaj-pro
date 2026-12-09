// Bug hunt 09.12.2026 #4: factura de producție — material identificat neambiguu, refuz la UM diferită, plan înaintea scrierilor.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { planFactura, canonDenumire, canonUm, modelIlike, costMediuDupaIntrare, actualizeazaStocCas, cautaMaterialeComplet } from './productieFacturaPlan.js'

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

  it('r2 (contraexemplul Jakarinos): spații la margini / multiple în BD — „Tabla” și „ Tabla ” = ambiguu, nu primul găsit', async () => {
    const bd = [{ id: 1, denumire: 'Tabla', um: 'kg', cantitate: 5, cost_mediu: 1 }, { id: 2, denumire: ' Tabla ', um: 'm', cantitate: 3, cost_mediu: 2 }]
    const r = await planFactura([linie({ descriere: 'Tabla', um: 'kg' })], cautaIn(bd))
    assert.equal(r.ok, false)
    assert.match(r.eroare, /2 materiale/)
  })

  it('r2: doar varianta cu spații există în BD → se găsește (nu se creează un material nou)', async () => {
    const r = await planFactura([linie({ descriere: 'tabla  zincata', um: 'kg' })], cautaIn([{ id: 7, denumire: '  Tabla   Zincata ', um: 'kg', cantitate: 5, cost_mediu: 1 }]))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material.id, 7)
  })

  it('metacaracterele din denumire (% _) nu potrivesc altceva', async () => {
    const r = await planFactura([linie({ descriere: 'Flanșă DN1_0', um: 'buc' })], cautaIn(MAT))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material, null)
    assert.equal(modelIlike('a%b_c\\d'), '%a\\%b\\_c\\\\d%')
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

  it('eroarea de căutare sau răspunsul fără listă = excepție (nimic scris), nu „material nou”', async () => {
    await assert.rejects(planFactura([linie()], async () => ({ data: null, error: { message: 'timeout' } })), /Nimic nu a fost scris/)
    await assert.rejects(planFactura([linie()], async () => ({ data: null, error: null })), /Nimic nu a fost scris/)
  })

  it('mulți candidați asemănători nu mai sunt plafonați: se alege doar potrivirea exactă', async () => {
    const multe = Array.from({ length: 120 }, (_, i) => ({ id: 100 + i, denumire: 'Țeavă OL 114x4 v' + i, um: 'kg' }))
    const r = await planFactura([linie()], cautaIn([...multe, MAT[0]]))
    assert.equal(r.ok, true)
    assert.equal(r.plan[0].material.id, 1)
  })

  it('canonizări', () => {
    assert.equal(canonDenumire('  Țeavă   OL '), 'țeavă ol')
    assert.equal(canonUm(' Buc. '), 'buc')
    assert.notEqual(canonUm('m'), canonUm('ml'))
  })
})

describe('cautaMaterialeComplet + planFactura (#4 r3, L18 / L23)', () => {
  // BD simulat cu plafon de server; `strica(nrPagina)` poate întoarce o pagină fără listă și fără eroare
  const db = (randuri, { cap = 2, strica = () => false } = {}) => {
    let nr = 0
    return {
      from() {
        const st = { f: [] }
        const q = {
          select() { return q }, order() { return q },
          ilike(c, model) { const re = new RegExp('^' + model.replace(/%/g, '.*') + '$', 'is'); st.f.push(r => re.test(r[c])); return q },
          limit(n) { st.n = n; return q },
          gt(c, v) { st.f.push(r => r[c] > v); return q },
          then(res, rej) {
            nr++
            if (strica(nr)) return Promise.resolve({ data: null, error: null }).then(res, rej)
            const data = randuri.filter(r => st.f.every(f => f(r))).sort((a, b) => a.id - b.id).slice(0, Math.min(st.n, cap))
            return Promise.resolve({ data, error: null }).then(res, rej)
          },
        }
        return q
      },
    }
  }
  const BD = [
    { id: 1, denumire: 'Tabla', um: 'kg', cantitate: 5, cost_mediu: 1 },
    { id: 2, denumire: 'Tabla zincata', um: 'kg', cantitate: 5, cost_mediu: 1 },
    { id: 3, denumire: ' Tabla ', um: 'm', cantitate: 3, cost_mediu: 2 },
  ]
  const cauta = baza => model => cautaMaterialeComplet(baza, model, 2)

  it('citire completă pe pagini (plafon 2): dublura de pe pagina a doua e văzută → ambiguu', async () => {
    const r = await planFactura([linie({ descriere: 'Tabla', um: 'kg' })], cauta(db(BD)))
    assert.equal(r.ok, false)
    assert.match(r.eroare, /2 materiale/)
  })

  it('contraexemplul Jakarinos: PRIMA pagină fără listă → excepție, nu „material nou”', async () => {
    await assert.rejects(planFactura([linie({ descriere: 'Tabla', um: 'kg' })], cauta(db(BD, { strica: n => n === 1 }))), /Nimic nu a fost scris/)
  })

  it('contraexemplul Jakarinos: o pagină ULTERIOARĂ fără listă → excepție, nu ambiguitate ascunsă', async () => {
    await assert.rejects(planFactura([linie({ descriere: 'Tabla', um: 'kg' })], cauta(db(BD, { strica: n => n === 2 }))), /Nimic nu a fost scris/)
  })
})

describe('actualizeazaStocCas (#4 r2, L01)', () => {
  // BD simulat: UPDATE condiționat care aplică filtrele eq / is pe rândul curent
  const bd = rand => {
    const stare = { rand: { ...rand } }
    return {
      stare,
      from(t) {
        assert.equal(t, 'productie_materiale')
        return {
          update(val) {
            const f = []
            const q = {
              eq(c, v) { f.push(r => r[c] === v); return q },
              is(c, v) { f.push(r => r[c] === v); return q },
              select() {
                const ok = f.every(x => x(stare.rand))
                if (ok) Object.assign(stare.rand, val)
                return Promise.resolve({ data: ok ? [{ id: stare.rand.id }] : [], error: null })
              },
            }
            return q
          },
        }
      },
    }
  }

  it('contraexemplul Jakarinos: planul a citit „kg”, între timp UM-ul devine „m” (cantitate și cost neschimbate) → conflict, nimic adunat', async () => {
    const citit = { id: 1, denumire: 'Țeavă OL 114x4', um: 'kg', cantitate: 500, cost_mediu: 6 }
    const db = bd({ ...citit, um: 'm' })
    const r = await actualizeazaStocCas(db, citit, { cantitate: 512, cost_mediu: 6.01 })
    assert.equal(r.data.length, 0)
    assert.equal(db.stare.rand.cantitate, 500)
  })

  it('denumire schimbată între timp → conflict; fără schimbări → actualizat; cost null → condiție is null', async () => {
    const citit = { id: 1, denumire: 'Țeavă OL 114x4', um: 'kg', cantitate: 500, cost_mediu: null }
    assert.equal((await actualizeazaStocCas(bd({ ...citit, denumire: 'Altceva' }), citit, { cantitate: 512, cost_mediu: 6 })).data.length, 0)
    const db = bd(citit)
    assert.equal((await actualizeazaStocCas(db, citit, { cantitate: 512, cost_mediu: 6 })).data.length, 1)
    assert.equal(db.stare.rand.cantitate, 512)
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
