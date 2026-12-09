// F02 (audit edge 09.12.2026): entrypoint-ul REAL tuya cu baza simulată (_test/edgeHarness.ts).
// Din interfață, ORICE acțiune (sync, lista, stream, consum, comenzi) cere acces la modulul Clădire înaintea catalogului,
// a cheilor din Vault și a apelurilor Tuya. Comenzile de lumini își păstrează poarta lor (editor / admin).
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)

const baza = (): Stare => ({
  utilizatori: { 'tok-owner': 'u-owner', 'tok-cladire': 'u-cladire', 'tok-strain': 'u-strain' },
  tabele: {
    profiles: [{ id: 'u-owner', is_owner: true }, { id: 'u-cladire', is_owner: false }, { id: 'u-strain', is_owner: false }],
    user_module_access: [{ profile_id: 'u-cladire', module: 'cladire', access_level: 'viewer' }, { profile_id: 'u-strain', module: 'logistica', access_level: 'admin' }],
    iot_dispozitive: [{ sursa: 'tuya', extern_id: 'd1', nume: 'Priza', meta: { categorie: 'cz', model: 'm' }, ultima_citire: { online: true } }],
    iot_integrari: [{ cheie: 'tuya', config: {} }],
  },
  rpc: { iot_secret_get: (a, c) => (c.service && a.p_name === 'IOT_CRON_SECRET' ? 'iot-cron-ok' : null) },
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const atinge = (j: Jurnal) => j.citiri.some((c) => c.tabel === 'iot_dispozitive' || c.tabel === 'iot_integrari' || c.tabel === 'iot_program_lumini')
  || j.scrieri.length > 0 || j.extern.length > 0 || j.rpc.some((r) => r.args?.p_name === 'TUYA_ACCESS_ID')

Deno.test('fără JWT / cheia anon → 401; cont fără Clădire → 403 pe sync / lista / stream / consum / comanda; nimic atins', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403]] as const) {
    for (const actiune of ['sync', 'lista', 'stream', 'consum', 'comanda']) {
      const j = pregateste(baza())
      assert.equal(await st(await h(cerere({ actiune, device_id: 'd1', dispozitiv_id: 3, stare: true }, ant))), cod, `${actiune} ${JSON.stringify(ant)}`)
      assert.equal(atinge(j), false, `${actiune} ${JSON.stringify(ant)}`)
    }
  }
})

Deno.test('cont cu Clădire: lista din catalogul local (calea permisă); eroare la citirea dreptului → 403', async () => {
  pregateste(baza())
  const r = await h(cerere({ actiune: 'lista' }, bearer('tok-cladire')))
  const b = await r.json()
  assert.equal(r.status, 200, JSON.stringify(b)); assert.equal(b.n, 1)
  const s = baza(); s.eroriTabel = { user_module_access: 'cădere' }
  const j = pregateste(s)
  assert.equal(await st(await h(cerere({ actiune: 'lista' }, bearer('tok-cladire')))), 403); assert.equal(atinge(j), false)
})

Deno.test('cont viewer pe Clădire: comanda de lumini rămâne refuzată de poarta ei (editor / admin)', async () => {
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'comanda', dispozitiv_id: 3, stare: true }, bearer('tok-cladire')))), 403)
  assert.equal(j.extern.length, 0)
})

Deno.test('mutant: verificarea doar a contului (codul vechi) → contul străin citește catalogul', async () => {
  await cuSursaModificata(ENTRY, [["const acces = await poartaModul(req, db, ['cladire']);", "const acces = { ok: true as const, userId: 'u-strain' };"]], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    assert.equal(await st(await hm(cerere({ actiune: 'lista' }, bearer('tok-strain')))), 200)
    assert.ok(j.citiri.some((c) => c.tabel === 'iot_dispozitive'))
  })
})
