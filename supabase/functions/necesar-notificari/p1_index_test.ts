// F02 (audit edge 09.12.2026): entrypoint-ul REAL necesar-notificari, ramura „sosire” (din ecranul Consumabile).
// Doar cine gestionează consumabilele (owner / administrativ* / consumabile* / achizitii, ca Consumabile.jsx → canManage)
// și doar pe o rundă marcată „primita”; refuzul vine înaintea citirii liniilor și a oricărui mail.
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const ENV = { RESEND_API_KEY: 'resend-test' }
const h = await incarcaEntrypoint(ENTRY, ENV)

const UTIL = { 'tok-owner': 'u-owner', 'tok-adm': 'u-adm', 'tok-adm-sub': 'u-adm-sub', 'tok-ach': 'u-ach', 'tok-ach-sub': 'u-ach-sub', 'tok-strain': 'u-strain', 'tok-fals': 'u-fals', 'tok-cons': 'u-cons', 'tok-cons-sub': 'u-cons-sub' }
const baza = (status = 'primita'): Stare => ({
  utilizatori: UTIL,
  tabele: {
    profiles: [
      { id: 'u-owner', is_owner: true, email: 'o@test.local' }, { id: 'u-adm', is_owner: false }, { id: 'u-adm-sub', is_owner: false },
      { id: 'u-ach', is_owner: false }, { id: 'u-ach-sub', is_owner: false }, { id: 'u-strain', is_owner: false }, { id: 'u-fals', is_owner: false },
      { id: 'u-cons', is_owner: false }, { id: 'u-cons-sub', is_owner: false },
      { id: 'u-cerut', name: 'Cerut', email: 'cerut@test.local', email_notifications_enabled: true },
    ],
    user_module_access: [
      { profile_id: 'u-adm', module: 'administrativ' }, { profile_id: 'u-adm-sub', module: 'administrativ.cladire' },
      { profile_id: 'u-ach', module: 'achizitii' }, { profile_id: 'u-ach-sub', module: 'achizitii.comenzi' },
      { profile_id: 'u-strain', module: 'logistica' }, { profile_id: 'u-fals', module: 'administrativx' },
      { profile_id: 'u-cons', module: 'consumabile' }, { profile_id: 'u-cons-sub', module: 'consumabile.sediu' },
    ],
    necesar_runde: [{ id: 9, saptamana: '2026-12-07', status }],
    necesar_linii: [{ runda_id: 9, cerut_de: 'u-cerut', site_id: 1, cantitate: 2, um: 'buc', status_linie: 'primita', sites: { name: 'Sediu' }, necesar_articole: { denumire: 'Hârtie' } }],
    necesar_notif_log: [],
  },
  extern: (url) => url.hostname === 'api.resend.com' ? new Response(JSON.stringify({ id: 'r1' }), { status: 200 }) : null,
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const mailuri = (j: Jurnal) => j.extern.filter((e) => e.url.startsWith('https://api.resend.com')).length
const sosire = (t?: string) => cerere({ actiune: 'sosire', runda_id: 9 }, t ? bearer(t) : {})

Deno.test('fără JWT / cheia anon → 401; cont fără gestiune (inclusiv „administrativx” și achizitii.*) → 403, fără citiri și mail', async () => {
  for (const [t, cod] of [[undefined, 401], ['cheie-anon-test', 401], ['tok-strain', 403], ['tok-fals', 403], ['tok-ach-sub', 403]] as const) {
    const j = pregateste(baza())
    assert.equal(await st(await h(sosire(t))), cod, String(t))
    assert.equal(j.citiri.some((c) => c.tabel.startsWith('necesar_')), false, String(t)); assert.equal(mailuri(j), 0)
  }
})

Deno.test('gestionarii (owner, administrativ, administrativ.*, achizitii, consumabile, consumabile.*) anunță sosirea (calea permisă)', async () => {
  for (const t of ['tok-owner', 'tok-adm', 'tok-adm-sub', 'tok-ach', 'tok-cons', 'tok-cons-sub']) {
    const j = pregateste(baza())
    assert.equal(await st(await h(sosire(t))), 200, t)
    assert.equal(mailuri(j), 1, t)
  }
})

Deno.test('runda care NU e „primita” → 409, fără mail; eroare la citirea drepturilor → 403', async () => {
  for (const s of ['deschisa', 'blocata', 'comandata']) {
    const j = pregateste(baza(s))
    assert.equal(await st(await h(sosire('tok-adm'))), 409, s); assert.equal(mailuri(j), 0)
  }
  const s = baza(); s.eroriTabel = { user_module_access: 'cădere' }
  const j = pregateste(s)
  assert.equal(await st(await h(sosire('tok-adm'))), 403); assert.equal(mailuri(j), 0)
})

Deno.test('mutanți: fără poartă / fără verificarea stării → contul străin, respectiv runda nesosită, trimit mailuri', async () => {
  await cuSursaModificata(ENTRY, [['if (!acces.ok) return', 'if (acces.status === 401) return']], async (u) => {
    const hm = await incarcaEntrypoint(u, ENV)
    const j = pregateste(baza())
    assert.equal(await st(await hm(sosire('tok-strain'))), 200); assert.equal(mailuri(j), 1)
  })
  await cuSursaModificata(ENTRY, [["if (runda.status !== 'primita')", 'if (false)']], async (u) => {
    const hm = await incarcaEntrypoint(u, ENV)
    const j = pregateste(baza('deschisa'))
    assert.equal(await st(await hm(sosire('tok-adm'))), 200); assert.equal(mailuri(j), 1)
  })
})
