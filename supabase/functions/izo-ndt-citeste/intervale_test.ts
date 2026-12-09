import { strict as assert } from 'node:assert'
import { desfaceIntervale } from './intervale.ts'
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
    assert.equal(r.citire.incerte[0], `Rand 1: interval ${cod} desfacut in 3 suduri`)
    assert.equal(completitudineIntreaga(r.citire).partial, false)
  }
})
Deno.test('intervale invalide și coduri individuale', () => {
  for (const [cod, avertizare] of [['T4S15A', false], ['T4S4', false], ['T4S6-T4S4', true], ['T4S1-501', true], ['T4S1-T5S4', true]] as const) {
    const r = desfaceIntervale(citire(cod), 2000)
    assert.ok(r.ok); assert.equal(r.citire.randuri[0].cod_raw, cod); assert.equal(r.citire.incerte.length, avertizare ? 1 : 0)
  }
})
Deno.test('total diferit și limita după desfacere', () => {
  const r = desfaceIntervale(citire('T4S4-6', 45), 2000)
  assert.ok(r.ok); assert.match(completitudineIntreaga(r.citire).incerte.join(' '), /45.*3/)
  assert.equal(desfaceIntervale(citire('T4S4-6'), 2).ok, false)
})
