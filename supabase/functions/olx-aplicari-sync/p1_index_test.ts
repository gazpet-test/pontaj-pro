// F06 (audit edge 09.12.2026): entrypoint-ul REAL olx-aplicari-sync cu baza / OLX / Storage simulate (_test/edgeHarness.ts).
// Un atașament cu URL în afara OLX nu primește nicio cerere (deci nici tokenul); cel de pe olx.ro primește tokenul și se salvează.
import { strict as assert } from 'node:assert'
import { cerere, cuSursaModificata, incarcaEntrypoint, pregateste, tabele, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)
const TOK = 'olx-token-test'

const baza = (atasamente: unknown[]): Stare => ({
  tabele: {
    olx_tokens: [{ id: 1, access_token: TOK, expires_at: '2099-01-01T00:00:00+00:00' }],
    hr_recrutare_pozitii: [{ id: 3, denumire: 'Sudor', olx_advert_id: 555, deleted_at: null }],
    olx_mesaje_procesate: [], hr_recrutare_candidati: [], hr_recrutare_interactiuni: [],
  },
  rpc: { fn_verifica_radar_secret: (a, c) => c.service && a.p_secret === 'radar-ok' },
  storage: ({ metoda }) => metoda === 'POST' ? new Response(JSON.stringify({ Key: 'ok' }), { status: 200 }) : null,
  extern: (url) => {
    if (url.hostname === 'www.olx.ro' && url.pathname === '/api/partner/threads') return new Response(JSON.stringify({ data: [{ id: 9, advert_id: 555, interlocutor_id: 1 }] }))
    if (url.hostname === 'www.olx.ro' && url.pathname === '/api/partner/threads/9/messages') {
      return new Response(JSON.stringify({ data: [{ id: 91, type: 'received', created_at: '2026-12-09T08:00:00Z', text: 'Datele mele de contact:\nIon Pop\nE-mail: ion@test.local', attachments: atasamente }] }))
    }
    if (url.hostname === 'www.olx.ro' && url.pathname === '/cv/91.pdf') return new Response(new Uint8Array([37, 80, 68, 70]), { headers: { 'content-type': 'application/pdf' } })
    if (url.hostname === 'api.resend.com') return new Response(JSON.stringify({ id: 'r' }))
    return null
  },
})
const rulaza = async (s: Stare) => { const j = pregateste(s); const r = await h(cerere({}, { 'x-radar-secret': 'radar-ok' })); return { j, r, b: await r.json() } }

Deno.test('atașament cu URL în afara OLX: nicio cerere spre gazda străină (deci nici tokenul), fișier nesalvat, eroarea notată pe mesaj', async () => {
  const { j, r, b } = await rulaza(baza([{ url: 'https://attacker.example/cv.pdf', name: 'cv.pdf' }]))
  assert.equal(r.status, 200, JSON.stringify(b))
  assert.equal(j.extern.some((e) => e.url.includes('attacker.example')), false)
  assert.equal(j.storage.some((s) => s.metoda === 'POST'), false)
  assert.match(String(tabele().olx_mesaje_procesate[0]?.eroare), /gazdă în afara listei/)
  for (const e of j.extern) if (e.antete.authorization) assert.equal(new URL(e.url).hostname, 'www.olx.ro', `token trimis spre ${e.url}`)
})

Deno.test('atașament pe www.olx.ro: tokenul pleacă doar acolo, fișierul se salvează (calea permisă)', async () => {
  const { j, b } = await rulaza(baza([{ url: 'https://www.olx.ro/cv/91.pdf', name: 'cv.pdf' }]))
  assert.equal(b.cv_uri, 1, JSON.stringify(b))
  const desc = j.extern.find((e) => e.url === 'https://www.olx.ro/cv/91.pdf')!
  assert.equal(desc.antete.authorization, `Bearer ${TOK}`)
  assert.ok(j.storage.some((s) => s.metoda === 'POST' && s.bucket === 'recrutare-cv'))
  for (const e of j.extern) if (e.antete.authorization) assert.equal(new URL(e.url).hostname, 'www.olx.ro')
})

// r2 (jak F06 r1 P2): decizia celei de-a doua încercări, prin entrypoint
Deno.test('cod HTTP de eroare cu token → a doua încercare FĂRĂ token pe tot lanțul (inclusiv redirect), apoi salvare', async () => {
  const s = baza([{ url: 'https://www.olx.ro/cv/a.pdf', name: 'cv.pdf' }])
  const ext = s.extern!
  s.extern = (url, init) => {
    if (url.pathname === '/cv/a.pdf') return (init.headers as Record<string, string>)?.Authorization || new Headers(init.headers).get('authorization')
      ? new Response('interzis', { status: 403 })
      : new Response(null, { status: 302, headers: { location: '/cv/b.pdf' } })
    if (url.pathname === '/cv/b.pdf') return new Response(new Uint8Array([37, 80, 68, 70]), { headers: { 'content-type': 'application/pdf' } })
    return ext(url, init)
  }
  const { j, b } = await rulaza(s)
  assert.equal(b.cv_uri, 1, JSON.stringify(b))
  const lant = j.extern.filter((e) => e.url.includes('/cv/'))
  assert.deepEqual(lant.map((e) => [new URL(e.url).pathname, !!e.antete.authorization]), [['/cv/a.pdf', true], ['/cv/a.pdf', false], ['/cv/b.pdf', false]])
})

Deno.test('fără a doua încercare după refuz de redirect / plafon de mărime (o singură cerere, eroarea notată)', async () => {
  for (const [nume, raspuns, eroare] of [
    ['redirect străin', () => new Response(null, { status: 302, headers: { location: 'https://attacker.example/x' } }), /gazdă în afara listei/],
    ['peste plafon', () => new Response('x', { headers: { 'content-length': String(50 * 1024 * 1024) } }), /prea mare/],
  ] as const) {
    const s = baza([{ url: 'https://www.olx.ro/cv/c.pdf', name: 'cv.pdf' }])
    const ext = s.extern!
    s.extern = (url, init) => url.pathname === '/cv/c.pdf' ? raspuns() : ext(url, init)
    const { j } = await rulaza(s)
    assert.equal(j.extern.filter((e) => e.url.includes('/cv/c.pdf')).length, 1, nume)
    assert.equal(j.extern.some((e) => e.url.includes('attacker.example')), false, nume)
    assert.match(String(tabele().olx_mesaje_procesate[0]?.eroare), eroare, nume)
  }
})

Deno.test('fără secretul radar → 401, nimic citit din OLX', async () => {
  const j = pregateste(baza([]))
  const r = await h(cerere({}, {})); await r.body?.cancel()
  assert.equal(r.status, 401); assert.equal(j.extern.length, 0)
})

Deno.test('mutant: descărcarea veche (fetch direct cu tokenul) → tokenul ajunge la gazda străină (testul de refuz ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['try { rez = await descarca(f.url, tok, { cuToken: true }) }', "try { const rf = await fetch(f.url, { headers: H(tok) }); rez = { buf: new Uint8Array(await rf.arrayBuffer()), ctype: '' } }"]], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const s = baza([{ url: 'https://attacker.example/cv.pdf', name: 'cv.pdf' }])
    const ext = s.extern!
    s.extern = (url, init) => url.hostname === 'attacker.example' ? new Response('furat') : ext(url, init)
    const j = pregateste(s)
    const r = await hm(cerere({}, { 'x-radar-secret': 'radar-ok' })); await r.body?.cancel()
    assert.equal(j.extern.find((e) => e.url.includes('attacker.example'))?.antete.authorization, `Bearer ${TOK}`)
  })
})
