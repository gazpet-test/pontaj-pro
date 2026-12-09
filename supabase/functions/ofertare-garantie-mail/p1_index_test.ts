// F02 (audit edge 09.12.2026): entrypoint-ul REAL ofertare-garantie-mail cu baza / Resend simulate (_test/edgeHarness.ts).
// cerere / actualizare / plata / achitata: drept Ofertare (fn_are_acces_ofertare pe clientul utilizatorului) înaintea citirii
// garanției cu service_role, a mailului și a marcajelor. cerere_registru: poarta ei existentă (fn_poate_scrie_garantii), neschimbată.
import { strict as assert } from 'node:assert'
import { bearer, cerere, CHEIE_SERVICE, cuSursaModificata, incarcaEntrypoint, pregateste, tabele, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const ENV = { RESEND_API_KEY: 'resend-test' }
const h = await incarcaEntrypoint(ENTRY, ENV)

const UTIL = { 'tok-ofertare': 'u-ofertare', 'tok-strain': 'u-strain', 'tok-financiar': 'u-financiar' }
const baza = (): Stare => ({
  utilizatori: UTIL,
  tabele: {
    profiles: [
      { id: 'u-ofertare', name: 'Ofertant', email: 'of@test.local' },
      { id: 'u-strain', name: 'Strain', email: 'st@test.local' },
      { id: 'u-financiar', name: 'Financiar', email: 'fin@test.local' },
    ],
    ofertare_garantii: [{
      id: 5, licitatie_id: 95, cerere_text: 'Text cerere', cerere_atasamente: [], valabil_de: null, valabil_pana: null, draft_path: null, decont_path: null,
      broker: { nume: 'Broker', email: 'broker@test.local' },
      licitatie: { id: 95, nr_anunt: 'CN-TEST', autoritate: 'Autoritate', obiect: 'Obiect', responsabil_id: 'u-ofertare', responsabil2_id: null },
    }],
    ofertare_brokeri: [{ id: 3, nume: 'Broker', email: 'broker@test.local', activ: true }],
  },
  rpc: {
    fn_are_acces_ofertare: (_a, c) => c.uid === 'u-ofertare',
    fn_poate_scrie_garantii: (_a, c) => c.uid === 'u-financiar',
  },
  extern: (url) => url.hostname === 'api.resend.com' ? new Response(JSON.stringify({ id: 'resend-1' }), { status: 200 }) : null,
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const mailuri = (j: Jurnal) => j.extern.filter((e) => e.url.startsWith('https://api.resend.com')).length
const atinseGarantia = (j: Jurnal) => j.citiri.some((c) => c.tabel === 'ofertare_garantii') || j.scrieri.some((s) => s.tabel === 'ofertare_garantii')

Deno.test('cont fără Ofertare (și cel doar cu financiar.garantii): cerere / actualizare / plata / achitata → 403, garanția neatinsă, fără mail', async () => {
  for (const t of ['tok-strain', 'tok-financiar']) {
    for (const actiune of ['cerere', 'actualizare', 'plata', 'achitata', 'necunoscuta']) {
      const j = pregateste(baza())
      assert.equal(await st(await h(cerere({ actiune, garantie_id: 5 }, bearer(t)))), 403, `${t} ${actiune}`)
      assert.equal(atinseGarantia(j), false, `${t} ${actiune}`); assert.equal(mailuri(j), 0)
      assert.equal(tabele().ofertare_garantii[0].cerere_trimisa_la, undefined)
    }
  }
})

Deno.test('fără JWT / cheia anon → 401', async () => {
  for (const ant of [{}, bearer('cheie-anon-test')]) {
    const j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune: 'cerere', garantie_id: 5 }, ant))), 401)
    assert.equal(atinseGarantia(j), false); assert.equal(mailuri(j), 0)
  }
})

Deno.test('cu drept Ofertare: cerere trimite mailul și marchează garanția (calea permisă); poarta e pe tokenul lui', async () => {
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'cerere', garantie_id: 5 }, bearer('tok-ofertare')))), 200)
  assert.equal(mailuri(j), 1)
  assert.equal(tabele().ofertare_garantii[0].cerere_trimisa_de, 'u-ofertare')
  const apel = j.rpc.find((r) => r.nume === 'fn_are_acces_ofertare')!
  assert.equal(apel.token, 'tok-ofertare'); assert.notEqual(apel.token, CHEIE_SERVICE)
})

Deno.test('cu drept Ofertare: actualizare / plata (cu atașamente) / achitata trimit și marchează (căile permise)', async () => {
  const s = baza()
  Object.assign(s.tabele.ofertare_garantii[0], { draft_path: 'g/draft.pdf', decont_path: 'g/decont.pdf', op_path: 'g/op.pdf' })
  s.storage = ({ metoda, cale }) => metoda === 'GET' ? new Response(new TextEncoder().encode(`%PDF ${cale}`), { status: 200 }) : null
  for (const actiune of ['actualizare', 'plata', 'achitata']) {
    const j = pregateste(s)
    const r = await h(cerere({ actiune, garantie_id: 5 }, bearer('tok-ofertare')))
    const b = await r.json()
    assert.equal(r.status, 200, `${actiune} ${JSON.stringify(b)}`)
    assert.equal(mailuri(j), 1, actiune)
    assert.ok(j.scrieri.some((x) => x.tabel === 'ofertare_garantii'), `${actiune}: marcajul scris`)
    if (actiune === 'plata') {
      const corp = JSON.parse(j.extern.find((e) => e.url.startsWith('https://api.resend.com'))!.corp)
      assert.equal(corp.attachments?.length, 2)   // draft + decont
    }
  }
})

Deno.test('profilul propriu se citește DUPĂ poartă: refuzul nu citește profiles cu service_role', async () => {
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'cerere', garantie_id: 5 }, bearer('tok-strain')))), 403)
  assert.equal(j.citiri.some((c) => c.tabel === 'profiles'), false)
})

Deno.test('cu drept Ofertare: acțiune necunoscută → 400 fără citirea garanției', async () => {
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'sterge', garantie_id: 5 }, bearer('tok-ofertare')))), 400)
  assert.equal(atinseGarantia(j), false)
})

Deno.test('cerere_registru rămâne pe poarta ei: financiar.garantii trece, contul Ofertare fără garanții → 403', async () => {
  const corp = { actiune: 'cerere_registru', tip: 'avans', broker_id: 3, subiect: 'Cerere', text: 'Text' }
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere(corp, bearer('tok-financiar')))), 200); assert.equal(mailuri(j), 1)
  j = pregateste(baza())
  assert.equal(await st(await h(cerere(corp, bearer('tok-ofertare')))), 403); assert.equal(mailuri(j), 0)
})

Deno.test('mutant: fără poarta Ofertare → contul străin trimite mailul și marchează garanția (testul de refuz ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['const refuzOfertare = await poartaOfertare(req);', 'const refuzOfertare = null;']], async (u) => {
    const hm = await incarcaEntrypoint(u, ENV)
    const j = pregateste(baza())
    assert.equal(await st(await hm(cerere({ actiune: 'cerere', garantie_id: 5 }, bearer('tok-strain')))), 200)
    assert.equal(mailuri(j), 1); assert.equal(tabele().ofertare_garantii[0].cerere_trimisa_de, 'u-strain')
  })
})
