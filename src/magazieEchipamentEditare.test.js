// Bug hunt 09.12.2026 #7: editarea echipamentului trimite doar câmpurile schimbate, cu CAS pe valorile văzute.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { modificariEchipament, cuConditii, payloadEchipament } from './magazieEchipamentEditare.js'

const RAND = { id: 5, denumire: 'Flex 230', categorie: 'echipament', este_eip: false, um: 'buc', serie: null, cantitate_total: 10, stare: 'functional', observatii: 'primit 10', cantitate_asignata: 2 }
const formDin = r => ({ ...r, este_eip: !!r.este_eip, serie: r.serie ?? '', observatii: r.observatii ?? '' })

// BD simulat pentru UPDATE condiționat (PostgREST): aplică filtrele eq / is și întoarce rândurile atinse.
function bd(rand) {
  const stare = { rand: { ...rand } }
  const upd = schimbari => {
    const filtre = []
    const q = {
      eq(c, v) { filtre.push(r => r[c] === v || (typeof r[c] === 'number' && Number(v) === r[c])); return q },
      is(c, v) { filtre.push(r => r[c] === v); return q },
      select() {
        const ok = filtre.every(f => f(stare.rand))
        if (ok) Object.assign(stare.rand, schimbari)
        return Promise.resolve({ data: ok ? [{ id: stare.rand.id }] : [], error: null })
      },
    }
    return q
  }
  return { stare, salveaza: (vazut, form) => { const { schimbate, conditii } = modificariEchipament(vazut, form); return cuConditii(upd(schimbate).eq('id', vazut.id), conditii).select('id') } }
}

describe('modificariEchipament (#7)', () => {
  it('scenariul din constatare: A schimbă doar denumirea după intrarea lui B → totalul și observațiile lui B rămân', async () => {
    const db = bd(RAND)
    const vazutDeA = { ...RAND }
    // B: + Intrare 5 (total 15, linie nouă în observații)
    Object.assign(db.stare.rand, { cantitate_total: 15, observatii: 'primit 10\n+5 factura 12' })
    const r = await db.salveaza(vazutDeA, { ...formDin(vazutDeA), denumire: 'Flex 230 Bosch' })
    assert.equal(r.data.length, 1)
    assert.equal(db.stare.rand.denumire, 'Flex 230 Bosch')
    assert.equal(db.stare.rand.cantitate_total, 15)
    assert.equal(db.stare.rand.observatii, 'primit 10\n+5 factura 12')
  })

  it('A schimbă totalul pe o valoare veche după intrarea lui B → conflict (0 rânduri), nimic suprascris', async () => {
    const db = bd(RAND)
    const vazutDeA = { ...RAND }
    Object.assign(db.stare.rand, { cantitate_total: 15 })
    const r = await db.salveaza(vazutDeA, { ...formDin(vazutDeA), cantitate_total: '12' })
    assert.equal(r.data.length, 0)
    assert.equal(db.stare.rand.cantitate_total, 15)
  })

  it('fără concurență, schimbarea totalului trece', async () => {
    const db = bd(RAND)
    const r = await db.salveaza({ ...RAND }, { ...formDin(RAND), cantitate_total: '12' })
    assert.equal(r.data.length, 1)
    assert.equal(db.stare.rand.cantitate_total, 12)
  })

  it('doar câmpurile schimbate, cu condiții pe valorile văzute (null → is)', () => {
    const { schimbate, conditii } = modificariEchipament(RAND, { ...formDin(RAND), serie: ' SN-1 ', observatii: '' })
    assert.deepEqual(schimbate, { serie: 'SN-1', observatii: null })
    assert.deepEqual(conditii, [['serie', null], ['observatii', 'primit 10']])
  })

  it('nimic schimbat → nicio scriere; normalizarea formularului nu produce schimbări false', () => {
    assert.deepEqual(modificariEchipament(RAND, formDin(RAND)).schimbate, {})
    assert.deepEqual(modificariEchipament({ ...RAND, cantitate_total: '10.000' }, { ...formDin(RAND), cantitate_total: '10' }).schimbate, {})
  })

  it('este_eip null în BD: neschimbat dacă formularul îl lasă fals? nu — null ≠ false, se scrie explicit cu CAS pe null', () => {
    const r = modificariEchipament({ ...RAND, este_eip: null }, formDin({ ...RAND, este_eip: null }))
    assert.deepEqual(r.schimbate, { este_eip: false })
    assert.deepEqual(r.conditii, [['este_eip', null]])
  })

  it('payloadEchipament păstrează regulile de dinainte (EIP forțat la categoria eip, UM implicit buc)', () => {
    const p = payloadEchipament({ ...formDin(RAND), categorie: 'eip', este_eip: false, um: ' ' })
    assert.equal(p.este_eip, true)
    assert.equal(p.um, 'buc')
  })
})
