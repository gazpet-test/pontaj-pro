// F02 (audit edge 09.12.2026): entrypoint-ul REAL ofertare-etapa1-mail cu baza / Resend simulate (_test/edgeHarness.ts).
// Poarta Ofertare (fn_are_acces_ofertare pe clientul utilizatorului) înaintea oricărei citiri; cron = doar raport_zilnic;
// utilizatorul nu pornește raport_zilnic. Căile permise: previzualizare + etapa1 cu drept, raport_zilnic din cron.
import { strict as assert } from 'node:assert'
import { bearer, cerere, CHEIE_SERVICE, cuSursaModificata, incarcaEntrypoint, pregateste, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const ENV = { RESEND_API_KEY: 'resend-test' }
const h = await incarcaEntrypoint(ENTRY, ENV)

const UTIL = { 'tok-owner': 'u-owner', 'tok-ofertare': 'u-ofertare', 'tok-strain': 'u-strain' }
const CU_OFERTARE = new Set(['u-owner', 'u-ofertare'])
const baza = (): Stare => ({
  utilizatori: UTIL,
  tabele: {
    profiles: [
      { id: 'u-owner', name: 'Owner', email: 'owner@test.local', is_owner: true },
      { id: 'u-ofertare', name: 'Ofertant', email: 'of@test.local', is_owner: false },
      { id: 'u-strain', name: 'Strain', email: 'st@test.local', is_owner: false },
    ],
    user_module_access: [{ profile_id: 'u-ofertare', module: 'ofertare' }, { profile_id: 'u-strain', module: 'logistica' }],
    ofertare_licitatii: [{ id: 95, nr_anunt: 'CN-TEST', autoritate: 'Autoritate', obiect: 'Obiect', termen_depunere: null, responsabil_id: 'u-ofertare', responsabil2_id: null, status: 'castigata' }],
    ofertare_documente_atribuire: [], ofertare_cerinte: [], ofertare_clarificari: [], ofertare_garantii: [], ofertare_acoperire: [], ofertare_mailuri: [],
  },
  rpc: {
    // ca în BD: auth.uid() din JWT; cheia service / anon → uid null → false
    fn_are_acces_ofertare: (_a, c) => !!c.uid && CU_OFERTARE.has(c.uid),
    fn_verifica_radar_secret: (a, c) => c.service && a.p_secret === 'radar-ok',
  },
  extern: (url) => url.hostname === 'api.resend.com' ? new Response(JSON.stringify({ id: 'resend-1' }), { status: 200 }) : null,
})
const st = async (r: Response) => { await r.body?.cancel(); return r.status }
const mailuri = (j: Jurnal) => j.extern.filter((e) => e.url.startsWith('https://api.resend.com')).length
const citiriOfertare = (j: Jurnal) => j.citiri.filter((c) => c.tabel.startsWith('ofertare_')).length

Deno.test('fără JWT / cheia anon → 401; cont fără Ofertare → 403, fără citiri ofertare_* și fără mail', async () => {
  for (const [ant, cod] of [[{}, 401], [bearer('cheie-anon-test'), 401], [bearer('tok-strain'), 403]] as const) {
    for (const actiune of ['previzualizare', 'etapa1']) {
      const j = pregateste(baza())
      assert.equal(await st(await h(cerere({ actiune, licitatie_id: 95 }, ant))), cod, `${actiune} ${JSON.stringify(ant)}`)
      assert.equal(citiriOfertare(j), 0); assert.equal(mailuri(j), 0)
    }
  }
})

Deno.test('poarta se cere pe clientul UTILIZATORULUI (tokenul lui), nu pe cheia service', async () => {
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'previzualizare', licitatie_id: 95 }, bearer('tok-ofertare')))), 200)
  const apel = j.rpc.find((r) => r.nume === 'fn_are_acces_ofertare')!
  assert.equal(apel.token, 'tok-ofertare'); assert.notEqual(apel.token, CHEIE_SERVICE)
})

Deno.test('cu drept Ofertare: previzualizare fără mail, etapa1 trimite și jurnalizează (calea permisă)', async () => {
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'previzualizare', licitatie_id: 95 }, bearer('tok-ofertare')))), 200)
  assert.equal(mailuri(j), 0)
  j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'etapa1', licitatie_id: 95 }, bearer('tok-ofertare')))), 200)
  assert.equal(mailuri(j), 1)
  const ins = j.scrieri.find((s) => s.tabel === 'ofertare_mailuri')!
  assert.equal(ins.corp.trimis_de, 'u-ofertare')
})

Deno.test('utilizatorul (chiar owner) nu pornește raport_zilnic; cron-ul nu pornește etapa1 / previzualizare', async () => {
  for (const t of ['tok-ofertare', 'tok-owner']) {
    const j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune: 'raport_zilnic' }, bearer(t)))), 403, t)
    assert.equal(citiriOfertare(j), 0); assert.equal(mailuri(j), 0)
  }
  for (const actiune of ['etapa1', 'previzualizare']) {
    const j = pregateste(baza())
    assert.equal(await st(await h(cerere({ actiune, licitatie_id: 95 }, { 'x-radar-secret': 'radar-ok' }))), 403, actiune)
    assert.equal(citiriOfertare(j), 0); assert.equal(mailuri(j), 0)
  }
  // secret greșit = 401, nimic citit
  const j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'raport_zilnic' }, { 'x-radar-secret': 'gresit' }))), 401)
  assert.equal(citiriOfertare(j), 0)
})

Deno.test('cron cu secret valid: raport_zilnic scrie raportul și trimite reminderul unei licitații active (calea permisă)', async () => {
  const s = baza()
  const termen = new Date(Date.now() + 3 * 86400000).toISOString()   // 3 zile → reminder (≤ 5 zile)
  s.tabele.ofertare_licitatii.push({ id: 96, nr_anunt: 'CN-ACTIV', autoritate: 'A', obiect: 'O', termen_depunere: termen, responsabil_id: 'u-ofertare', responsabil2_id: null, status: 'go' })
  const j = pregateste(s)
  assert.equal(await st(await h(cerere({ actiune: 'raport_zilnic' }, { 'x-radar-secret': 'radar-ok' }))), 200)
  const rap = j.scrieri.filter((x) => x.tabel === 'ofertare_raport_zilnic')
  assert.equal(rap.length, 1); assert.equal(rap[0].corp.licitatie_id, 96)   // licitația câștigată (95) e exclusă
  assert.equal(mailuri(j), 1)
  const jurnalMail = j.scrieri.find((x) => x.tabel === 'ofertare_mailuri')!
  assert.equal(jurnalMail.corp.tip, 'reminder_depunere'); assert.equal(jurnalMail.corp.licitatie_id, 96)
})

Deno.test('reply_to: emailul din profil; fără email în profil → emailul din identitatea verificată (ca înainte)', async () => {
  let j = pregateste(baza())
  assert.equal(await st(await h(cerere({ actiune: 'etapa1', licitatie_id: 95 }, bearer('tok-ofertare')))), 200)
  assert.equal(JSON.parse(j.extern.find((e) => e.url.startsWith('https://api.resend.com'))!.corp).reply_to, 'of@test.local')
  const s = baza(); s.tabele.profiles[1].email = null
  j = pregateste(s)
  assert.equal(await st(await h(cerere({ actiune: 'etapa1', licitatie_id: 95 }, bearer('tok-ofertare')))), 200)
  assert.equal(JSON.parse(j.extern.find((e) => e.url.startsWith('https://api.resend.com'))!.corp).reply_to, 'u-ofertare@test.local')
})

Deno.test('mutant: fără poarta Ofertare → contul străin ajunge la trimitere (testul de refuz ar pica)', async () => {
  // mutantul = codul vechi: utilizatorul identificat, fără verificarea modulului
  await cuSursaModificata(ENTRY, [['await poartaOfertare(req, { context: ctx })', "(ctx.userId = 'u-strain', null)"]], async (u) => {
    const hm = await incarcaEntrypoint(u, ENV)
    const j = pregateste(baza())
    const r = await hm(cerere({ actiune: 'etapa1', licitatie_id: 95 }, bearer('tok-strain')))
    await r.body?.cancel()
    assert.notEqual(r.status, 403); assert.ok(mailuri(j) > 0 || citiriOfertare(j) > 0)
  })
})
