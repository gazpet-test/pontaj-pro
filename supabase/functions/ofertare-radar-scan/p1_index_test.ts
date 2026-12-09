// F02 (audit edge 09.12.2026): entrypoint-ul REAL ofertare-radar-scan cu baza / SEAP simulate (_test/edgeHarness.ts).
// Fără secretul cron: drept Ofertare (fn_are_acces_ofertare pe clientul utilizatorului) înaintea jurnalului de scan, SEAP și AI.
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
// Fără `import type` din index.ts: entrypoint-ul are erori de tipuri vechi (e?.message pe catch, r._sectiune), în afara
// acestei reparații; CI nu face `deno check` pe el. Testul îl rulează real (import dinamic).

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)

const baza = (): Stare => ({
  utilizatori: { 'tok-ofertare': 'u-ofertare', 'tok-strain': 'u-strain' },
  tabele: { ofertare_radar_scan_log: [], ofertare_radar: [] },
  rpc: {
    fn_are_acces_ofertare: (_a, c) => c.uid === 'u-ofertare',
    fn_verifica_radar_secret: (a, c) => c.service && a.p_secret === 'radar-ok',
  },
  extern: (url) => url.hostname === 'e-licitatie.ro' ? new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }) : null,
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const efecte = (j: Jurnal) => j.extern.length + j.scrieri.length

Deno.test('fără JWT / cheia anon → 401; cont fără Ofertare → 403; fără jurnal de scan, SEAP sau AI', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403], [{ 'x-radar-secret': 'gresit' }, 401]] as const) {
    const j = pregateste(baza())
    assert.equal(await st(await h(cerere({ zile: 2 }, ant))), cod, JSON.stringify(ant))
    assert.equal(efecte(j), 0, JSON.stringify(ant))
  }
})

Deno.test('cu drept Ofertare (pe tokenul lui) sau cu secretul cron: scanul pornește (calea permisă)', async () => {
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere({ zile: 2 }, bearer('tok-ofertare')))), 200)
  assert.ok(j.extern.some((e) => e.url.startsWith('https://e-licitatie.ro')))
  assert.equal(j.rpc.find((r) => r.nume === 'fn_are_acces_ofertare')!.token, 'tok-ofertare')
  j = pregateste(baza())
  assert.equal(await st(await h(cerere({ zile: 2 }, { 'x-radar-secret': 'radar-ok' }))), 200)
  assert.equal(j.rpc.some((r) => r.nume === 'fn_are_acces_ofertare'), false)
})

Deno.test('mutant: verificarea doar a contului (codul vechi) → contul străin pornește scanul', async () => {
  await cuSursaModificata(ENTRY, [['const refuz = await poartaOfertare(req);', 'const refuz = null as Response | null;']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const j = pregateste(baza())
    assert.equal(await st(await hm(cerere({ zile: 2 }, bearer('tok-strain')))), 200)
    assert.ok(efecte(j) > 0)
  })
})
