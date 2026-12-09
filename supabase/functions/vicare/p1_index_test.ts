// F02 (audit edge 09.12.2026): entrypoint-ul REAL vicare cu baza / Viessmann simulate (_test/edgeHarness.ts).
// Din interfață: acces la modulul Clădire înaintea integrării, a tokenului din Vault și a scrierilor; auth_url / callback /
// deconecteaza cer în plus owner. Secretul cron: doar sync.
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
    iot_integrari: [{ cheie: 'vicare', config: { client_id: 'cid', redirect_uri: 'https://app.test/cb' }, stare: 'conectat' }],
    iot_dispozitive: [], iot_citiri: [],
  },
  rpc: {
    iot_secret_get: (a, c) => (!c.service ? null : a.p_name === 'IOT_CRON_SECRET' ? 'iot-cron-ok' : a.p_name === 'VICARE_REFRESH_TOKEN' ? 'rt-vechi' : null),
    iot_secret_set: (_a, c) => (c.service ? null : { __eroare: 'doar service' }),
  },
  extern: (url) => {
    if (url.hostname === 'iam.viessmann-climatesolutions.com') return new Response(JSON.stringify({ access_token: 'acc', refresh_token: 'rt-vechi' }))
    if (url.hostname === 'api.viessmann-climatesolutions.com') return new Response(JSON.stringify({ data: [] }))
    return null
  },
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const efecte = (j: Jurnal) => j.extern.length + j.scrieri.length + j.rpc.filter((r) => r.nume !== 'iot_secret_get' || r.args?.p_name !== 'IOT_CRON_SECRET').length
const atinge = (j: Jurnal) => j.citiri.some((c) => c.tabel === 'iot_integrari') || efecte(j) > 0

Deno.test('fără JWT / cheia anon → 401; cont fără Clădire → 403 pe sync și pe acțiunile owner; nimic atins', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403]] as const) {
    for (const actiune of ['sync', 'auth_url', 'deconecteaza']) {
      const j = pregateste(baza())
      assert.equal(await st(await h(cerere({ actiune }, ant))), cod, `${actiune} ${JSON.stringify(ant)}`)
      assert.equal(atinge(j), false, `${actiune} ${JSON.stringify(ant)}`)
    }
  }
})

Deno.test('cont cu Clădire: sync rulează (calea permisă); acțiunile owner rămân refuzate (403) fără scrieri', async () => {
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'sync' }, bearer('tok-cladire')))), 200)
  assert.ok(j.extern.some((e) => e.url.startsWith('https://iam.viessmann-climatesolutions.com')))
  for (const actiune of ['auth_url', 'deconecteaza', 'callback']) {
    j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune, code: 'x' }, bearer('tok-cladire')))), 403, actiune)
    assert.equal(j.scrieri.length, 0, actiune); assert.equal(j.rpc.some((r) => r.nume === 'iot_secret_set'), false, actiune)
  }
})

Deno.test('owner: auth_url permis; eroare la citirea profilului / dreptului → 403', async () => {
  pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'auth_url' }, bearer('tok-owner')))), 200)
  for (const t of ['profiles', 'user_module_access']) {
    const s = baza(); s.eroriTabel = { [t]: 'cădere' }
    const j = pregateste(s)
    assert.equal(await st(await h(cerere({ actiune: 'sync' }, bearer('tok-cladire')))), 403, t)
    assert.equal(j.extern.length, 0, t)
  }
})

Deno.test('secretul cron: sync permis, restul acțiunilor 403; secret greșit 401', async () => {
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'sync' }, { 'x-iot-secret': 'iot-cron-ok' }))), 200)
  for (const actiune of ['auth_url', 'deconecteaza', 'callback', '']) {
    j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune }, { 'x-iot-secret': 'iot-cron-ok' }))), 403, actiune)
    assert.equal(j.scrieri.length + j.extern.length, 0)
  }
  j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'sync' }, { 'x-iot-secret': 'gresit' }))), 401)
})

Deno.test('mutant: verificarea doar a contului (codul vechi) → contul străin sincronizează', async () => {
  await cuSursaModificata(ENTRY, [["const acces = await poartaModul(req, db, ['cladire']);", "const acces = { ok: true as const, userId: 'u-strain' };"]], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    assert.equal(await st(await hm(cerere({ actiune: 'sync' }, bearer('tok-strain')))), 200)
    assert.ok(j.extern.length > 0)
  })
})
