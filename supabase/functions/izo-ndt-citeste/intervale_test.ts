import { strict as assert } from 'node:assert'
import { desfaceIntervale, scoateListaSuduri } from './intervale.ts'
import { completitudineIntreaga, type CitireLipita } from './felii.ts'

const citire = (cod: string, total: number | null = null): CitireLipita => ({
  antet: { firma: null, metoda: null, numar: null, data: null, tronson: null, nr_randuri_tiparit: total, partial: false, pagini_necitite: [] },
  randuri: [{ cod_raw: cod, rezultat: 'acceptat', data_inspectie: null, observatii: 'test' }], incerte: [], partial: false, pagini_necitite: [],
})
Deno.test('intervale: prefix repetat sau omis, câmpuri copiate', () => {
  for (const cod of ['T4S4-T4S6', 'T4S4-6']) {
    const r = desfaceIntervale(citire(cod, 3), 2000)
    assert.ok(r.ok)
    assert.deepEqual(r.citire.randuri.map(x => x.cod_raw), ['T4S4', 'T4S5', 'T4S6'])
    assert.equal(r.citire.randuri[1].observatii, 'test')
    assert.equal(r.citire.incerte[0], `Rând 1: intervalul ${cod} desfăcut în 3 suduri`)
    assert.equal(completitudineIntreaga(r.citire).partial, false)
  }
})
Deno.test('intervale invalide și coduri individuale', () => {
  for (const [cod, avertizare] of [['T4S15A', false], ['T4S4', false], ['T4S6-T4S4', true], ['T4S1-501', true], ['T4S1-T5S4', true]] as const) {
    const r = desfaceIntervale(citire(cod), 2000)
    assert.ok(r.ok); assert.equal(r.citire.randuri[0].cod_raw, cod); assert.equal(r.citire.incerte.length, avertizare ? 1 : 0)
    // intervalul nerezolvat = citire parțială (r1 P2), chiar dacă numărul de elemente se potrivește cu totalul
    assert.equal(r.citire.partial, avertizare); assert.equal(r.citire.antet.partial, avertizare)
    if (avertizare) { const t = desfaceIntervale(citire(cod, 1), 2000); assert.ok(t.ok); assert.equal(completitudineIntreaga(t.citire).partial, true) }
  }
})
Deno.test('total diferit și limita după desfacere', () => {
  const r = desfaceIntervale(citire('T4S4-6', 45), 2000)
  assert.ok(r.ok); assert.match(completitudineIntreaga(r.citire).incerte.join(' '), /45.*3/)
  assert.equal(desfaceIntervale(citire('T4S4-6'), 2).ok, false)
})

Deno.test('intervale: zerourile din față se păstrează; lățimi diferite cu zerouri = ambiguu, parțial', () => {
  const r = desfaceIntervale(citire('T4S004-T4S006', 3), 2000)
  assert.ok(r.ok); assert.deepEqual(r.citire.randuri.map(x => x.cod_raw), ['T4S004', 'T4S005', 'T4S006']); assert.equal(r.citire.partial, false)
  const amb = desfaceIntervale(citire('T4S04-T4S100'), 2000)
  assert.ok(amb.ok); assert.equal(amb.citire.randuri.length, 1); assert.equal(amb.citire.partial, true)
  const s = desfaceIntervale(citire('T4S8-T4S12', 5), 2000)
  assert.ok(s.ok); assert.deepEqual(s.citire.randuri.map(x => x.cod_raw), ['T4S8', 'T4S9', 'T4S10', 'T4S11', 'T4S12'])
})
Deno.test('intervale: lista reală PM 53 = 45 de suduri, completă', () => {
  const c = citire('T4S1', 45)
  c.randuri = ['T4S1', 'T4S2', 'T4S3', 'T4S40-T4S44', 'T4S79-T4S115'].map(cod_raw => ({ cod_raw, rezultat: 'acceptat' }))
  const r = desfaceIntervale(c, 2000)
  assert.ok(r.ok); assert.equal(r.citire.randuri.length, 45); assert.equal(completitudineIntreaga(r.citire).partial, false)
})
Deno.test('scoateListaSuduri: semnalul explicit se scoate, restul rămâne neatins', () => {
  assert.deepEqual(scoateListaSuduri({ antet: 1, lista_suduri: true }), { lista: true, rest: { antet: 1 } })
  assert.deepEqual(scoateListaSuduri({ antet: 1, lista_suduri: 'da' }), { lista: false, rest: { antet: 1 } })
  assert.deepEqual(scoateListaSuduri({ antet: 1 }), { lista: false, rest: { antet: 1 } })
  assert.deepEqual(scoateListaSuduri(null), { lista: false, rest: null })
})
