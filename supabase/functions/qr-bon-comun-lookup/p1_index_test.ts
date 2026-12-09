// F05 (audit edge 09.12.2026): entrypoint-ul REAL qr-bon-comun-lookup (public) cu baza simulată.
// Lista pe șantier: fără codurile bonurilor și fără creator; căutarea după cod: fără creator; ziua din România; eroare ≠ listă goală.
import { strict as assert } from 'node:assert'
import { cuSursaModificata, incarcaEntrypoint, pregateste, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)

const aziRO = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date())   // scris aici, nu importat (L25)
const bon = (o: Record<string, unknown>) => ({
  status: 'deschis', data_bon: aziRO, site_id: 4, qr_sursa: 'rompetrol', total_litri_bon: 500, litri_distribuiti: 100, litri_ramasi: 400,
  nr_utilaje: 1, creat_de_nume: 'POPESCU ION', status_distributie: 'partial', creat_la: '2026-12-09T06:00:00+00:00', ...o,
})
const baza = (): Stare => ({
  tabele: { v_bonuri_comune_status: [bon({ id: 77, cod_bon: '4321' }), bon({ id: 78, cod_bon: '8765', site_id: 5 }), bon({ id: 79, cod_bon: '1111', data_bon: '2020-01-01' })] },
})
const get = (q: string) => h(new Request(`http://edge.test/?${q}`, { method: 'GET' }))

Deno.test('lista pe șantier: doar bonurile de azi ale șantierului, FĂRĂ cod și FĂRĂ creator (calea permisă, răspuns minim)', async () => {
  const j = pregateste(baza())
  const r = await get('site_id=4')
  const b = await r.json()
  assert.equal(r.status, 200)
  assert.deepEqual(b.bonuri, [{ id: 77, qr_sursa: 'rompetrol', total_litri: 500, litri_distribuiti: 100, litri_ramasi: 400, nr_utilaje: 1 }])
  const text = JSON.stringify(b)
  for (const interzis of ['4321', 'cod_bon', 'POPESCU', 'creat_de']) assert.ok(!text.includes(interzis), interzis)
  // ziua = cea din România
  assert.equal(new URL(j.citiri[0].url).searchParams.get('data_bon'), `eq.${aziRO}`)
})

Deno.test('căutarea după cod: codul trimis se întoarce, creatorul nu; cod greșit = 404; formă invalidă = 400', async () => {
  pregateste(baza())
  let r = await get('cod=4321')
  const b = await r.json()
  assert.equal(r.status, 200)
  assert.deepEqual(b.bon, { id: 77, qr_sursa: 'rompetrol', total_litri: 500, litri_distribuiti: 100, litri_ramasi: 400, nr_utilaje: 1, cod_bon: '4321' })
  assert.ok(!JSON.stringify(b).includes('POPESCU'))
  r = await get('cod=9999'); await r.body?.cancel(); assert.equal(r.status, 404)
  for (const q of ['cod=12', 'cod=abc', 'site_id=4x', 'site_id=-1', '']) { r = await get(q); await r.body?.cancel(); assert.equal(r.status, 400, q) }
})

Deno.test('eroare la citire → 500 (nu listă goală / „bon inexistent”)', async () => {
  const s = baza(); s.eroriTabel = { v_bonuri_comune_status: 'cădere' }
  pregateste(s)
  let r = await get('site_id=4'); await r.body?.cancel(); assert.equal(r.status, 500)
  r = await get('cod=4321'); await r.body?.cancel(); assert.equal(r.status, 500)
})

// r1 P2 (jak): ziua din România pe momente FIXE, la granița dintre miezul nopții RO și miezul nopții UTC, iarna (UTC+2) și vara (UTC+3).
// Valorile așteptate sunt scrise de mână; varianta veche (toISOString().split('T')[0]) ar da ziua precedentă pe fiecare caz de mai jos.
Deno.test('aziRomania: momente fixe între 00:00 RO și 00:00 UTC (iarnă / vară) → ziua din România, nu cea UTC', async () => {
  const { aziRomania } = await import(ENTRY.href) as { aziRomania: (d?: Date) => string }   // același modul deja încărcat (fără alt Deno.serve)
  const cazuri: [string, string, string][] = [
    ['2026-12-09T22:30:00Z', '2026-12-10', '2026-12-09'],   // iarnă: 00:30 RO
    ['2026-12-31T22:00:00Z', '2027-01-01', '2026-12-31'],   // iarnă, schimbarea anului: 00:00 RO
    ['2026-07-14T21:15:00Z', '2026-07-15', '2026-07-14'],   // vară: 00:15 RO
    ['2026-07-14T23:59:00Z', '2026-07-15', '2026-07-14'],   // vară: 02:59 RO
    ['2026-07-15T08:00:00Z', '2026-07-15', '2026-07-15'],   // mijlocul zilei: la fel ca UTC
  ]
  for (const [moment, ro, utc] of cazuri) {
    assert.equal(aziRomania(new Date(moment)), ro, moment)
    assert.equal(new Date(moment).toISOString().split('T')[0], utc, `varianta veche: ${moment}`)
  }
})

Deno.test('mutant: maparea veche (cu cod și creator) → lista expune codurile (testul răspunsului minim ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['  nr_utilaje: bon.nr_utilaje,\n});', '  nr_utilaje: bon.nr_utilaje,\n  cod_bon: bon.cod_bon,\n  creat_de: bon.creat_de_nume,\n});']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    pregateste(baza())
    const b = await (await hm(new Request('http://edge.test/?site_id=4'))).json()
    assert.equal(b.bonuri[0].cod_bon, '4321')
  })
})
