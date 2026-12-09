// F05 (audit edge 09.12.2026): entrypoint-ul REAL iot-camera, acțiunea „poza” (URL semnat), cu baza / Storage simulate.
// Acces Clădire înaintea citirii camerei și a semnării; camera privată = doar owner (404 identic pentru ceilalți).
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)

const baza = (): Stare => ({
  utilizatori: { 'tok-owner': 'u-owner', 'tok-cladire': 'u-cladire', 'tok-strain': 'u-strain' },
  tabele: {
    profiles: [{ id: 'u-owner', is_owner: true }, { id: 'u-cladire', is_owner: false }, { id: 'u-strain', is_owner: false }],
    user_module_access: [{ profile_id: 'u-cladire', module: 'cladire' }, { profile_id: 'u-strain', module: 'logistica' }],
    iot_dispozitive: [
      { sursa: 'qnap_cam', extern_id: 'cam1', activ: true, privat: false, meta: { path: 'snapshot_cam1.jpg' }, citit_la: '2026-12-09T10:00:00+00:00' },
      { sursa: 'qnap_cam', extern_id: 'cam-casa', activ: true, privat: true, meta: { path: 'snapshot_cam-casa.jpg' }, citit_la: '2026-12-09T10:00:00+00:00' },
    ],
  },
})
const semnari = (j: Jurnal) => j.storage.filter((s) => s.metoda === 'SIGN').length
const poza = (extern_id: string, ant: Record<string, string>) => h(cerere({ actiune: 'poza', extern_id }, ant))

Deno.test('fără JWT / cheia anon → 401; cont fără Clădire → 403; fără citirea camerei și fără URL semnat', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403]] as const) {
    const j = pregateste(baza())
    const r = await poza('cam1', ant); await r.body?.cancel()
    assert.equal(r.status, cod, JSON.stringify(ant))
    assert.equal(semnari(j), 0); assert.equal(j.citiri.some((c) => c.tabel === 'iot_dispozitive'), false)
  }
})

Deno.test('cont cu Clădire: URL semnat pentru camera obișnuită (calea permisă); camera privată = 404, ca o cameră necunoscută', async () => {
  let j = pregateste(baza())
  let r = await poza('cam1', bearer('tok-cladire'))
  const b = await r.json()
  assert.equal(r.status, 200, JSON.stringify(b)); assert.ok(String(b.url).includes('snapshot_cam1.jpg')); assert.equal(semnari(j), 1)
  j = pregateste(baza())
  r = await poza('cam-casa', bearer('tok-cladire'))
  const privat = await r.json()
  assert.equal(r.status, 404); assert.equal(semnari(j), 0)
  j = pregateste(baza())
  r = await poza('nu-exista', bearer('tok-cladire'))
  assert.deepEqual(await r.json(), privat, 'același răspuns pentru privată și necunoscută')
})

Deno.test('owner: URL semnat și pentru camera privată; eroare la citirea camerei / profilului → 403, fără semnare', async () => {
  let j = pregateste(baza())
  const r = await poza('cam-casa', bearer('tok-owner')); await r.body?.cancel()
  assert.equal(r.status, 200); assert.equal(semnari(j), 1)
  for (const t of ['iot_dispozitive', 'profiles']) {
    const s = baza(); s.eroriTabel = { [t]: 'cădere' }
    j = pregateste(s)
    const x = await poza('cam1', bearer(t === 'profiles' ? 'tok-owner' : 'tok-cladire')); await x.body?.cancel()
    assert.equal(x.status, 403, t); assert.equal(semnari(j), 0, t)
  }
})

Deno.test('mutanți: verificarea doar a contului (codul vechi) / fără regula „privat” → semnare pentru contul străin / camera casei', async () => {
  await cuSursaModificata(ENTRY, [["const acces = await poartaModul(req, db, ['cladire']);", "const acces = { ok: true as const, userId: 'u-strain' };"]], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    const r = await hm(cerere({ actiune: 'poza', extern_id: 'cam1' }, bearer('tok-strain'))); await r.body?.cancel()
    assert.equal(r.status, 200); assert.equal(semnari(j), 1)
  })
  await cuSursaModificata(ENTRY, [[' || (disp.privat === true && prof?.is_owner !== true)', '']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    const r = await hm(cerere({ actiune: 'poza', extern_id: 'cam-casa' }, bearer('tok-cladire'))); await r.body?.cancel()
    assert.equal(r.status, 200); assert.equal(semnari(j), 1)
  })
})
