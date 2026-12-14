// F02 (audit edge 09.12.2026): entrypoint-ul REAL salus cu baza / cloud-ul SALUS simulate (_test/edgeHarness.ts).
// Din interfață: acces la modulul Clădire înaintea Vault-ului SALUS, a cloud-ului și a scrierilor; dispozitivele private nu ies
// în răspunsul către interfață. Login-ul Cognito (SRP, criptografie de server) nu se poate simula prin fetch: pentru calea completă
// a sincronizării, copia testată înlocuiește DOAR apelul cognitoLogin cu un token fix (restul codului = cel livrat).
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
    iot_integrari: [{ cheie: 'salus', config: { gateways: { 'gw-firma': { nume: 'Gazpet' }, 'gw-casa': { nume: 'Casa', privat: true } } } }],
    iot_dispozitive: [], iot_citiri: [],
  },
  rpc: {
    iot_secret_get: (a, c) => (!c.service ? null : ({ IOT_CRON_SECRET: 'iot-cron-ok', SALUS_USER: 'u', SALUS_PASS: 'p' } as Record<string, string>)[a.p_name] ?? null),
  },
  extern: (url) => {
    if (url.hostname !== 'service-api.eu.premium.salusconnect.io') return null
    const t = (device_code: string) => ({ device_code, payload: JSON.stringify({ state: { reported: { x: { model: 'TH', properties: { 'ep9:sIT600TH:LocalTemperature_x100': 2150 } } } } }) })
    if (url.pathname.endsWith('/slider_list')) return new Response(JSON.stringify({ data: [{ type: 'gateway', id: 'gw-firma' }, { type: 'gateway', id: 'gw-casa' }] }))
    if (url.pathname.endsWith('/slider_details')) {
      const gw = url.searchParams.get('id')
      return new Response(JSON.stringify({ data: { items: [{ device_code: gw === 'gw-casa' ? 'dev-casa' : 'dev-firma', name: gw === 'gw-casa' ? 'Termostat casa' : 'Termostat birou' }] } }))
    }
    if (url.pathname.endsWith('/device_shadows')) return new Response(JSON.stringify({ data: { success_list: [t('dev-firma'), t('dev-casa')] } }))
    return null
  },
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const atinge = (j: Jurnal) => j.extern.length > 0 || j.scrieri.length > 0 || j.rpc.some((r) => r.args?.p_name === 'SALUS_USER' || r.args?.p_name === 'SALUS_PASS')
const COGNITO: [string, string][] = [['try { t = await cognitoLogin(u, p); }', "try { t = { id: 'id-test', access: 'acc-test', refresh: 'r' }; }"]]

Deno.test('fără JWT / cheia anon → 401; cont fără Clădire → 403; nici Vault SALUS, nici cloud, nici scrieri', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403], [{ 'x-iot-secret': 'gresit' }, 401]] as const) {
    const j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune: 'sync' }, ant))), cod, JSON.stringify(ant))
    assert.equal(atinge(j), false, JSON.stringify(ant))
  }
  const s = baza(); s.eroriTabel = { user_module_access: 'cădere' }
  const j = pregateste(s)
  assert.equal(await st(await h(cerere({ actiune: 'sync' }, bearer('tok-cladire')))), 403); assert.equal(atinge(j), false)
})

Deno.test('cont cu Clădire: trece de poartă (citește credențialele din Vault)', async () => {
  const s = baza(); s.rpc!.iot_secret_get = (a, c) => (c.service && a.p_name === 'IOT_CRON_SECRET' ? 'iot-cron-ok' : null)  // fără creds = 500 imediat după poartă
  const j = pregateste(s)
  assert.equal(await st(await h(cerere({ actiune: 'sync' }, bearer('tok-cladire')))), 500)
  assert.ok(j.rpc.some((r) => r.args?.p_name === 'SALUS_USER'))
})

Deno.test('sincronizare completă: interfața NU primește dispozitivele private (doar numărul lor); cron-ul primește tot; BD-ul păstrează privat=true', async () => {
  await cuSursaModificata(ENTRY, COGNITO, async (u) => {
    const hm = await incarcaEntrypoint(u)
    let j = pregateste(baza())
    let r = await hm(cerere({ actiune: 'sync' }, bearer('tok-cladire')))
    let b = await r.json()
    assert.equal(r.status, 200, JSON.stringify(b))
    assert.deepEqual(b.dispozitive.map((d: { device: string }) => d.device), ['dev-firma'])
    assert.equal(b.private_omise, 1); assert.equal(b.gateways, 1)
    assert.ok(!JSON.stringify(b).includes('casa'), 'nimic din gateway-ul privat în răspuns')
    assert.ok(!JSON.stringify(b).includes('_privat'))
    const casa = j.scrieri.find((s) => s.tabel === 'iot_dispozitive' && s.corp?.extern_id === 'dev-casa')
    assert.equal(casa?.corp?.privat, true)

    j = pregateste(baza())
    r = await hm(cerere({ actiune: 'sync' }, { 'x-iot-secret': 'iot-cron-ok' }))
    b = await r.json()
    assert.equal(r.status, 200)
    assert.deepEqual(b.dispozitive.map((d: { device: string }) => d.device).sort(), ['dev-casa', 'dev-firma'])
  })
})

// r2 (review jak F02b r1, P1-1): configurația gateway-urilor eșuează ÎNCHIS
Deno.test('configurație indisponibilă / lipsă / goală / nevalidă → nicio sincronizare: fără Vault, fără cloud, fără scrieri de dispozitive', async () => {
  const variante: [string, (s: Stare) => void][] = [
    ['eroare la citire', (s) => { s.eroriTabel = { iot_integrari: 'cădere' } }],
    ['rând lipsă', (s) => { s.tabele.iot_integrari = [] }],
    ['gateways gol', (s) => { s.tabele.iot_integrari[0].config = { gateways: {} } }],
    ['gateways nevalid', (s) => { s.tabele.iot_integrari[0].config = { gateways: ['gw-firma'] } }],
    ['intrare nevalidă', (s) => { s.tabele.iot_integrari[0].config = { gateways: { 'gw-firma': true } } }],
  ]
  await cuSursaModificata(ENTRY, COGNITO, async (u) => {
    const hm = await incarcaEntrypoint(u)
    for (const [nume, f] of variante) {
      for (const ant of [bearer('tok-cladire'), { 'x-iot-secret': 'iot-cron-ok' }]) {
        const s = baza(); f(s)
        const j = pregateste(s)
        const r = await hm(cerere({ actiune: 'sync' }, ant))
        const b = await r.json()
        assert.equal(r.status, 500, nume)
        assert.equal(j.extern.length, 0, `${nume}: fără cloud`)
        assert.equal(j.rpc.some((x) => x.args?.p_name === 'SALUS_USER'), false, `${nume}: fără Vault`)
        assert.equal(j.scrieri.some((x) => x.tabel === 'iot_dispozitive' || x.tabel === 'iot_citiri'), false, `${nume}: fără scrieri`)
        assert.ok(!JSON.stringify(b).includes('casa'), nume)
      }
    }
  })
})

// r2 (P1-2): erorile furnizorului nu ajung (identificatori / corp) nici în răspuns, nici în iot_integrari.eroare
Deno.test('eroare la detaliile gateway-ului privat: răspuns generic către interfață, mesaj controlat în BD, fără id / corpul furnizorului', async () => {
  await cuSursaModificata(ENTRY, COGNITO, async (u) => {
    const hm = await incarcaEntrypoint(u)
    for (const ant of [bearer('tok-cladire'), { 'x-iot-secret': 'iot-cron-ok' }]) {
      const s = baza(); const ext = s.extern!
      s.extern = (url, init) => url.pathname.endsWith('/slider_details') && url.searchParams.get('id') === 'gw-casa'
        ? new Response(JSON.stringify({ message: 'Casa Popescu, str. Secretă 7' }), { status: 500 }) : ext(url, init)
      const j = pregateste(s)
      const r = await hm(cerere({ actiune: 'sync' }, ant))
      const text = await r.text()
      assert.equal(r.status, 500)
      for (const interzis of ['gw-casa', 'Popescu', 'Secretă']) assert.ok(!text.includes(interzis), `răspuns: ${interzis}`)
      const eroare = j.scrieri.filter((x) => x.tabel === 'iot_integrari').map((x) => JSON.stringify(x.corp)).join(' ')
      assert.match(eroare, /SALUS detaliile unui gateway: HTTP 500/)
      for (const interzis of ['gw-casa', 'Popescu', 'Secretă']) assert.ok(!eroare.includes(interzis), `BD: ${interzis}`)
      if ('Authorization' in ant) assert.match(text, /sincronizarea SALUS a eșuat/)
    }
  })
})

Deno.test('mutanți r2: config „fără listă = toate” (codul vechi) și erorile brute → casa ajunge în răspuns / BD (testele r2 ar pica)', async () => {
  const VECHI_CFG: [string, string][] = [
    ...COGNITO,
    ["    if (!cfgGw) throw new EroareSalus('configurația gateway-urilor SALUS lipsește sau nu e validă (iot_integrari.config.gateways)');\n", ''],
    ['const cfgGw = gatewayuriConfigurate(integ?.config);', 'const cfgGw: Record<string, { nume?: string; privat?: boolean }> = integ?.config?.gateways || {};'],
    ['Object.hasOwn(cfgGw, String(x.id))', '(!Object.keys(cfgGw).length || cfgGw[x.id])'],
  ]
  await cuSursaModificata(ENTRY, VECHI_CFG, async (u) => {
    const hm = await incarcaEntrypoint(u)
    const s = baza(); s.tabele.iot_integrari = []
    const j = pregateste(s)
    const r = await hm(cerere({ actiune: 'sync' }, bearer('tok-cladire')))
    const b = await r.json()
    assert.equal(r.status, 200); assert.ok(JSON.stringify(b).includes('dev-casa'), 'mutantul publică dispozitivul casei')
    assert.equal(j.scrieri.find((x) => x.tabel === 'iot_dispozitive' && x.corp?.extern_id === 'dev-casa')?.corp?.privat, false)
  })
  await cuSursaModificata(ENTRY, [...COGNITO, ['throw new EroareSalus(`SALUS ${etapa}: HTTP ${r.status}`);', 'throw new EroareSalus(`${path}: ${r.status} ${JSON.stringify(j).slice(0, 200)}`);'], ["return json({ error: dinCron ? msg : 'sincronizarea SALUS a eșuat (detaliile sunt în integrare)' }, 500);", 'return json({ error: msg }, 500);']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const s = baza(); const ext = s.extern!
    s.extern = (url, init) => url.pathname.endsWith('/slider_details') && url.searchParams.get('id') === 'gw-casa'
      ? new Response(JSON.stringify({ message: 'Casa Popescu' }), { status: 500 }) : ext(url, init)
    pregateste(s)
    const text = await (await hm(cerere({ actiune: 'sync' }, bearer('tok-cladire')))).text()
    assert.ok(text.includes('gw-casa') && text.includes('Popescu'), 'mutantul scapă id-ul și corpul furnizorului')
  })
})

Deno.test('mutant: verificarea doar a contului (codul vechi) → contul străin ajunge la Vault-ul SALUS', async () => {
  await cuSursaModificata(ENTRY, [["const acces = await poartaModul(req, db, ['cladire']);", "const acces = { ok: true as const, userId: 'u-strain' };"]], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    const r = await hm(cerere({ actiune: 'sync' }, bearer('tok-strain'))); await r.body?.cancel()
    assert.notEqual(r.status, 403); assert.ok(j.rpc.some((x) => x.args?.p_name === 'SALUS_USER'))
  })
})
