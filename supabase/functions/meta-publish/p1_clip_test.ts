// 20270315a: publicarea o singură dată, clipul, postarea liberă, verificarea fără retrimitere. Entrypoint-ul REAL (index.ts) cu baza și
// Facebook SIMULATE (_test/edgeHarness.ts): nicio adresă externă nu e reală (o adresă nerezolvată de test = eroare vizibilă).
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, tabele, type Jurnal, type Stare } from '../_test/edgeHarness.ts'
import { decideActiune, raspunsSigurRefuzat, type Drepturi } from './acces.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY, { ANTHROPIC_API_KEY: 'cheie-ai-test' })

const UTIL = { 'tok-owner': 'u-owner', 'tok-editor': 'u-editor', 'tok-viewer': 'u-viewer', 'tok-apr': 'u-apr', 'tok-fost': 'u-fost' }
const CRON = { 'x-marketing-secret': 'secret-cron-test' }
const T0 = '2026-12-01T10:00:00+00:00'
const TRECUT = '2026-12-01T08:00:00+00:00'
// 20270318a: încercările de clip „în prelucrare” din prima zi (verificate la fiecare tick) pornesc acum o oră (ceasul real al testului)
const RECENT = new Date(Date.now() - 3600e3).toISOString()
const CLIP = '20/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.mp4'
const POZA_L = '21/aaaaaaaa-bbbb-4ccc-8ddd-000000000001.jpg'
const IB = 'bbbbbbbb-0000-4000-8000-000000000001'   // id-uri de încercare (uuid, ca cele scrise de funcție)
const IB2 = 'bbbbbbbb-0000-4000-8000-000000000002'
const baza0 = {
  aprobat_de: 'u-apr', aprobat_la: T0, programat_la: null, programat_de: null, updated_at: T0, raport_ids: [], eroare: null,
  publicare_incercare: null, publicare_inceput_la: null, fb_post_id: null, fb_video_id: null, fb_permalink: null, publicat_de: null, publicat_la: null,
}

// Facebook simulat: fiecare cale are un răspuns (funcție sau obiect); se numără apelurile pe cale
type Raspuns = Response | ((u: URL) => Response | Promise<Response>)
function facebook(over: Record<string, Raspuns> = {}) {
  const implicit: Record<string, Raspuns> = {
    'GET /v22.0/me/accounts': () => ok({ data: [{ id: 'pg', name: 'Pagina', link: 'https://fb.test/pg', tasks: ['CREATE_CONTENT', 'MANAGE'], access_token: 'page-tok' }] }),
    'GET /v22.0/me/permissions': () => ok({ data: [{ permission: 'pages_manage_posts', status: 'granted' }, { permission: 'pages_read_engagement', status: 'granted' }] }),
    'POST /v22.0/pg/photos': () => ok({ id: `ph${Math.random().toString(36).slice(2, 7)}` }),
    'POST /v22.0/pg/feed': () => ok({ id: 'pg_123' }),
    'GET /v22.0/pg_123': () => ok({ permalink_url: 'https://www.facebook.com/p/123' }),
    'POST /v22.0/pg/videos': () => ok({ id: 'v1' }),
    'GET /v22.0/v1': () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } }, permalink_url: '/pg/videos/v1/' }),
    'GET /v22.0/pg/posts': () => ok({ data: [] }),
    'GET /v22.0/pg/videos': () => ok({ data: [] }),
  }
  const harta = { ...implicit, ...over }
  return (url: URL, init: { method?: string }) => {
    if (url.hostname !== 'graph.facebook.com') return url.hostname === 'api.anthropic.com' ? ok({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Text AI' }] }) : null
    const r = harta[`${init.method || 'GET'} ${url.pathname}`] ?? harta[`${init.method || 'GET'} *`]
    if (!r) throw new TypeError(`Facebook simulat: cale neprevăzută ${init.method} ${url.pathname}`)
    return typeof r === 'function' ? r(url) : r
  }
}
const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
const timeout = () => { throw new DOMException('signal timed out', 'TimeoutError') }

const baza = (o: Partial<Stare> = {}, postari: Record<string, unknown>[] = []): Stare => ({
  utilizatori: UTIL,
  tabele: {
    profiles: Object.values(UTIL).map((id) => ({ id, name: id, is_owner: id === 'u-owner' })),
    marketing_aprobatori: [{ profile_id: 'u-apr' }, { profile_id: 'u-fost' }],
    user_module_access: [
      { profile_id: 'u-editor', module: 'marketing', access_level: 'editor' },
      { profile_id: 'u-viewer', module: 'marketing', access_level: 'viewer' },
      { profile_id: 'u-apr', module: 'marketing', access_level: 'editor' },
      { profile_id: 'u-fost', module: 'marketing', access_level: 'editor' },
    ],
    marketing_postari: [
      { ...baza0, id: 10, tip: 'santier', site_id: 7, status: 'aprobata', text_postare: 'Text santier', poze: ['r/1.jpg', 'r/2.jpg'] },
      { ...baza0, id: 20, tip: 'libera', site_id: null, titlu: 'Craciun', status: 'aprobata', text_postare: 'Sarbatori fericite!', poze: [], clip: CLIP, clip_durata_sec: 42 },
      { ...baza0, id: 21, tip: 'libera', site_id: null, titlu: 'Felicitare', status: 'aprobata', text_postare: 'La multi ani!', poze: [POZA_L], clip: null },
      ...postari,
    ],
    sites: [{ id: 7, name: 'Santier test' }],
    marketing_santiere: [{ site_id: 7, postabil: true }],
    rapoarte_zilnice: [{ id: 1, data: '2026-12-01', lucrari_efectuate: 'raport intern' }],
  },
  rpc: {
    marketing_cron_secret: (_a, c) => (c.service ? 'secret-cron-test' : null),
    marketing_meta_token: (_a, c) => (c.service ? 'meta-token-test' : null),
    // u-fost: rămas în listă cu modul, dar baza spune că NU mai poate aproba (ex. retras între aprobare și ora programată)
    fn_marketing_poate_aproba: (a, c) => (c.service ? ['u-owner', 'u-apr'].includes(a.p_uid) : { __eroare: 'doar server' }),
    fn_marketing_media_lipsa: () => null,
  },
  extern: facebook(),
  ...o,
})
const corp = async (r: Response) => ({ status: r.status, j: await r.json() })
const post = (id: number) => tabele().marketing_postari.find((p) => p.id === id)!
const apeluri = (j: Jurnal, cheie: string) => j.extern.filter((e) => `${e.metoda} ${new URL(e.url).pathname}` === cheie).length
const publica = (id: number, tok = 'tok-apr', extra: Record<string, unknown> = {}) => h(cerere({ actiune: 'publica', postare_id: id, ...extra }, bearer(tok)))

// ── poze (șantier) ──
Deno.test('poze: reușită → publicata, o singură cerere /feed, id de încercare scris, linkul salvat', async () => {
  const j = pregateste(baza())
  const r = await corp(await publica(10))
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.stare, 'publicata'); assert.equal(r.j.poze, 2)
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1); assert.equal(apeluri(j, 'POST /v22.0/pg/photos'), 2)
  const p = post(10)
  assert.equal(p.status, 'publicata'); assert.equal(p.fb_post_id, 'pg_123'); assert.equal(p.fb_permalink, 'https://www.facebook.com/p/123')
  assert.equal(p.publicat_de, 'u-apr'); assert.match(String(p.publicare_incercare), /^[0-9a-f-]{36}$/)
  // pozele șantierului vin din rapoarte-zilnice
  assert.ok(j.storage.every((s) => s.bucket === 'rapoarte-zilnice'))
  // rezervarea: o scriere condiționată pe status = aprobata
  const rez = j.scrieri.find((s) => s.tabel === 'marketing_postari' && s.corp?.status === 'in_publicare')!
  assert.equal(new URL(rez.url).searchParams.get('status'), 'eq.aprobata')
})

Deno.test('poze: refuz CLAR de la Facebook la /feed (400) → eroare, se poate reaproba; nu se retrimite', async () => {
  const j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': () => ok({ error: { message: 'Invalid parameter', code: 100 } }, 400) }) }))
  const r = await corp(await publica(10))
  assert.equal(r.j.stare, 'eroare'); assert.equal(post(10).status, 'eroare'); assert.match(post(10).eroare, /Invalid parameter/)
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1)
})

// r1 Jakarinos P1-1: un 4xx fără cod determinist din lista albă NU dovedește că nu s-a publicat
Deno.test('poze: 4xx fără refuz determinist (fără cod, cod tranzitoriu, limită de apeluri, is_transient) → de_verificat', async () => {
  for (const [nume, rasp] of [
    ['eroare text', () => ok({ error: 'gateway' }, 400)],
    ['obiect fără cod', () => ok({ error: { message: 'x' } }, 400)],
    ['cod necunoscut 1', () => ok({ error: { message: 'An unknown error', code: 1 } }, 400)],
    ['limită de apeluri 4', () => ok({ error: { message: 'Application request limit reached', code: 4 } }, 400)],
    ['cod 100 dar tranzitoriu', () => ok({ error: { message: 'x', code: 100, is_transient: true } }, 400)],
    ['cod ca text', () => ok({ error: { message: 'x', code: '100' } }, 400)],
    ['429', () => ok({ error: { message: 'Too many', code: 32 } }, 429)],
  ] as [string, () => Response][]) {
    const j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': rasp }) }))
    const r = await corp(await publica(10))
    assert.equal(r.j.stare, 'de_verificat', nume); assert.equal(post(10).status, 'de_verificat', nume)
    assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1, nume)
  }
  // refuzurile deterministe din lista albă → eroare
  for (const cod of [10, 100, 190, 200, 368, 506]) {
    pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': () => ok({ error: { message: `refuz ${cod}`, code: cod } }, 400) }) }))
    assert.equal((await corp(await publica(10))).j.stare, 'eroare', String(cod))
  }
})

Deno.test('poze: timp depășit la /feed → de_verificat (NU eroare), al doilea click = 409 fără nicio cerere la Facebook', async () => {
  const j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': timeout }) }))
  const r = await corp(await publica(10))
  assert.equal(r.j.stare, 'de_verificat'); assert.equal(post(10).status, 'de_verificat'); assert.match(post(10).eroare, /NU se retrimite/)
  const r2 = await corp(await publica(10))
  assert.equal(r2.status, 409)
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1)
})

Deno.test('poze: 5xx sau răspuns de necitit la /feed → de_verificat', async () => {
  for (const rasp of [() => ok({ error: { message: 'An unknown error occurred', code: 1 } }, 500), () => new Response('<html>gateway</html>', { status: 200 })]) {
    pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': rasp }) }))
    const r = await corp(await publica(10))
    assert.equal(r.j.stare, 'de_verificat'); assert.equal(post(10).status, 'de_verificat')
  }
})

Deno.test('poze: eroare (chiar și timp depășit) la urcarea pozelor nepublicate → eroare: nimic nu a apărut pe pagină', async () => {
  const j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/photos': timeout }) }))
  const r = await corp(await publica(10))
  assert.equal(r.j.stare, 'eroare'); assert.equal(post(10).status, 'eroare'); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 0)
})

Deno.test('dublu-click (două cereri în paralel) → o singură publicare, cealaltă 409', async () => {
  const j = pregateste(baza())
  const [a, b] = await Promise.all([publica(10), publica(10)])
  const st = [a.status, b.status].sort()
  await a.body?.cancel(); await b.body?.cancel()
  assert.deepEqual(st, [200, 409]); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1); assert.equal(post(10).status, 'publicata')
})

Deno.test('cron + butonul în același timp pe o postare programată scadentă → o singură publicare', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { programat_la: TRECUT, programat_de: 'u-apr' })
  const j = pregateste(s)
  const [a, b] = await Promise.all([h(cerere({ actiune: 'publica_programate' }, CRON)), publica(10)])
  const ra = await corp(a), rb = await corp(b)
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1); assert.equal(post(10).status, 'publicata')
  const castig = [ra.j.publicate?.[0]?.stare, rb.j.stare].filter((x) => x === 'publicata').length
  assert.equal(castig, 1, JSON.stringify([ra.j, rb.j]))
})

Deno.test('versiunea văzută în ecran diferă (postarea schimbată între timp) → 409, fără Facebook', async () => {
  const j = pregateste(baza())
  const r = await corp(await publica(10, 'tok-apr', { versiune: '2026-12-01T09:00:00+00:00' }))
  assert.equal(r.status, 409); assert.equal(j.extern.length, 0); assert.equal(post(10).status, 'aprobata')
})

// ── cron: aprobatorul reverificat ACUM ──
Deno.test('cron: aprobatorul nu mai are drept de aprobare → eroare, fără nicio cerere de publicare', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { aprobat_de: 'u-fost', programat_la: TRECUT, programat_de: 'u-fost' })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.status, 200); assert.equal(r.j.publicate[0].stare, 'eroare')
  assert.equal(post(10).status, 'eroare'); assert.match(post(10).eroare, /^programată: .*drept de aprobare/)
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 0); assert.equal(apeluri(j, 'POST /v22.0/pg/photos'), 0)
  assert.ok(j.rpc.some((x) => x.nume === 'fn_marketing_poate_aproba' && x.args.p_uid === 'u-fost'))
})
Deno.test('cron: cine a programat nu mai are drept (aprobatorul da) → eroare, fără publicare', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { programat_la: TRECUT, programat_de: 'u-fost' })
  const j = pregateste(s)
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(10).status, 'eroare'); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 0)
})
Deno.test('cron: programarea din viitor nu se atinge', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { programat_la: '2099-01-01T08:00:00+00:00', programat_de: 'u-apr' })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r.j.publicate, []); assert.equal(post(10).status, 'aprobata'); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 0)
})

// ── postarea liberă ──
Deno.test('liberă cu poză: fișierul din marketing-media, fără verificarea „postabil” a unui șantier', async () => {
  const j = pregateste(baza())
  const r = await corp(await publica(21))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j))
  assert.deepEqual(j.storage.map((s) => `${s.metoda} ${s.bucket}/${s.cale}`), [`SIGN marketing-media/${POZA_L}`])
  assert.equal(j.citiri.some((c) => c.tabel === 'marketing_santiere'), false)
  assert.ok(j.rpc.some((x) => x.nume === 'fn_marketing_media_lipsa' && x.args.p_id === 21))
})
Deno.test('liberă: fișier lipsă / alt tip (baza spune) → eroare, fără Facebook', async () => {
  const s = baza(); s.rpc!.fn_marketing_media_lipsa = () => 'MARKETING_MEDIA_LIPSA'
  const j = pregateste(s)
  const r = await corp(await publica(20))
  assert.equal(r.j.stare, 'eroare'); assert.match(post(20).eroare, /MARKETING_MEDIA_LIPSA/)
  assert.equal(j.extern.length, 0)
})

// ── clipul ──
Deno.test('clip: /videos cu file_url semnat + descriere, cu tokenul paginii → în prelucrare (stare vizibilă)', async () => {
  const j = pregateste(baza())
  const r = await corp(await publica(20))
  assert.equal(r.status, 200); assert.equal(r.j.stare, 'in_procesare'); assert.equal(r.j.clip, true)
  const v = j.extern.find((e) => e.metoda === 'POST' && new URL(e.url).pathname === '/v22.0/pg/videos')!
  const f = new URLSearchParams(v.corp)
  assert.match(f.get('file_url')!, /^http:\/\/supa\.test\/storage\/v1\/object\/sign\/marketing-media\/20\//)
  assert.equal(f.get('description'), 'Sarbatori fericite!'); assert.equal(f.get('access_token'), 'page-tok')
  assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 0)
  const p = post(20)
  assert.equal(p.status, 'in_procesare'); assert.equal(p.fb_video_id, 'v1'); assert.equal(p.publicat_de, 'u-apr')
})
Deno.test('clip: „Verifică acum” → gata → publicata cu linkul complet; eroare de prelucrare → eroare', async () => {
  let s = baza(); Object.assign(s.tabele.marketing_postari[1], { status: 'in_procesare', fb_video_id: 'v1', fb_post_id: 'v1', publicare_incercare: 'i-1', publicare_inceput_la: T0 })
  s.extern = facebook({ 'GET /v22.0/v1': () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: '/pg/videos/v1/' }) })
  let j = pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata'); assert.equal(post(20).fb_permalink, 'https://www.facebook.com/pg/videos/v1/')
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)

  s = baza(); Object.assign(s.tabele.marketing_postari[1], { status: 'in_procesare', fb_video_id: 'v1', fb_post_id: 'v1', publicare_incercare: 'i-1', publicare_inceput_la: T0 })
  s.extern = facebook({ 'GET /v22.0/v1': () => ok({ status: { video_status: 'error', processing_phase: { status: 'error', error: { message: 'codec' } } } }) })
  j = pregateste(s)
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'eroare'); assert.match(post(20).eroare, /codec/)
})
const oraGraph = (iso: string, plusMs: number) => new Date(Date.parse(iso) + plusMs).toISOString().replace(/\.\d+Z$/, '+0000')
// r1 Jakarinos P1-2: textul + ora dau doar CANDIDAȚI; legarea o face omul („confirma”), cu re-căutare pe server
Deno.test('clip: timp depășit la /videos → de_verificat; „verifica” arată candidatul FĂRĂ să-l lege; „confirma” îl leagă, fără a doua trimitere', async () => {
  let j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/videos': timeout }) }))
  assert.equal((await corp(await publica(20))).j.stare, 'de_verificat')
  const inceput = post(20).publicare_inceput_la
  // a doua stare a lumii: Facebook a primit totuși clipul
  const lume = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [{ id: '9009', description: 'Sarbatori fericite!', created_time: oraGraph(inceput, 5000), permalink_url: '/pg/videos/9009/' }] }),
    'GET /v22.0/9009': () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: '/pg/videos/9009/' }),
  })
  j = pregateste({ ...baza(), tabele: tabele(), extern: lume })
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat', JSON.stringify(r.j)); assert.equal(post(20).status, 'de_verificat')
  assert.deepEqual(r.j.candidati.map((c: any) => [c.id, c.legata_de, c.permalink]), [['9009', null, 'https://www.facebook.com/pg/videos/9009/']])
  const incercare = r.j.incercare
  assert.equal(incercare, post(20).publicare_incercare); assert.equal(r.j.incompleta, false)
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '9009', incercare }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(20).fb_video_id, '9009'); assert.equal(post(20).status, 'publicata')
  assert.equal(apeluri(j, 'POST /v22.0/pg/videos'), 0)
  // un id care nu e printre candidați (sau nu are forma unui id Graph) → refuz, nimic schimbat
  j = pregateste({ ...baza(), tabele: tabele(), extern: lume })
  Object.assign(post(20), { status: 'de_verificat', fb_video_id: null, fb_post_id: null })
  for (const fb_id of ['8008', 'javascript:x', '']) {
    const rr = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id, incercare }, bearer('tok-apr'))))
    assert.ok(rr.status === 409 || rr.status === 400, fb_id); assert.equal(post(20).status, 'de_verificat', fb_id)
  }
})
Deno.test('A publicată, B (același text) cu răspuns neclar: postarea lui A apare la B ca „deja legată” și NU se poate confirma pe B', async () => {
  const s = baza()
  Object.assign(s.tabele.marketing_postari[0], { status: 'publicata', text_postare: 'Acelasi text', fb_post_id: '111_222', publicat_la: T0 })
  s.tabele.marketing_postari.push({ ...baza0, id: 11, tip: 'santier', site_id: 7, status: 'de_verificat', text_postare: 'Acelasi text', poze: ['r/3.jpg'],
    publicare_incercare: IB, publicare_inceput_la: '2026-12-01T10:01:00+00:00', eroare: 'neclar' })
  s.extern = facebook({ 'GET /v22.0/pg/posts': () => ok({ data: [{ id: '111_222', message: 'Acelasi text', created_time: '2026-12-01T10:00:30+0000', permalink_url: 'https://www.facebook.com/111/posts/222' }] }) })
  pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 11 }, bearer('tok-apr'))))
  assert.equal(r.j.candidati[0].legata_de, 10); assert.match(r.j.mesaj, /Nu am găsit/)
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 11, fb_id: '111_222', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.status, 409); assert.equal(post(11).status, 'de_verificat'); assert.equal(post(11).fb_post_id, null)
})
Deno.test('confirma: viewer / editor neaprobator → 403; postare care nu e „de verificat” → 409; fără încercare → 400', async () => {
  for (const t of ['tok-viewer', 'tok-editor']) {
    pregateste(baza())
    assert.equal((await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '1', incercare: IB }, bearer(t))))).status, 403, t)
  }
  pregateste(baza())
  assert.equal((await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '1', incercare: IB }, bearer('tok-apr'))))).status, 409)
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0 })
  const j = pregateste(s)
  for (const incercare of [undefined, '', 'i-b', 42]) {
    assert.equal((await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '1', incercare }, bearer('tok-apr'))))).status, 400, String(incercare))
  }
  assert.equal(j.extern.length, 0); assert.equal(post(10).status, 'de_verificat')
})
// r2 Jakarinos P1: confirmarea din ecranul vechi (încercarea I1) nu poate lega încercarea nouă I2
const candidatX = (u: URL, inceput = '2026-12-01T10:00:00+00:00') => ok({ data: [{ id: '555_1', message: 'Text santier', created_time: oraGraph(inceput, 30000), permalink_url: 'https://www.facebook.com/555/posts/1' }] })
Deno.test('confirmarea pentru încercarea I1 după ce a pornit încercarea I2 → 409, nimic scris, nicio cerere la Facebook', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
  s.extern = facebook({ 'GET /v22.0/pg/posts': (u) => candidatX(u) })
  pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.equal(r.j.incercare, IB); assert.equal(r.j.candidati[0].id, '555_1')
  // între timp: „Nu a apărut” → poză schimbată → aprobată → publicată din nou, tot neclar (I2, aproape în timp)
  Object.assign(post(10), { status: 'de_verificat', publicare_incercare: IB2, publicare_inceput_la: '2026-12-01T10:00:20+00:00', poze: ['r/9.jpg'] })
  const j = pregateste({ ...s, tabele: tabele() })
  const rr = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_1', incercare: r.j.incercare }, bearer('tok-apr'))))
  assert.equal(rr.status, 409, JSON.stringify(rr.j)); assert.match(rr.j.error, /din nou/)
  assert.equal(post(10).status, 'de_verificat'); assert.equal(post(10).fb_post_id, null); assert.equal(j.extern.length, 0)
  // aceeași confirmare, cu încercarea curentă (văzută după o nouă verificare) → trece
  const ok2 = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_1', incercare: IB2 }, bearer('tok-apr'))))
  assert.equal(ok2.j.stare, 'publicata', JSON.stringify(ok2.j)); assert.equal(post(10).fb_post_id, '555_1')
})
// r2 Jakarinos P2: fără trunchiere - paginile se citesc până sub fereastră; peste plafon = căutare semnalată incompletă
const paginiFb = (pagini: Record<string, unknown>[][], urmatoarea = (i: number) => i + 1 < pagini.length) => (u: URL) => {
  const i = Number(u.searchParams.get('after')?.replace('c', '') || 0)
  return ok({ data: pagini[i] ?? [], paging: urmatoarea(i) ? { cursors: { after: `c${i + 1}` }, next: 'https://graph.facebook.com/next' } : { cursors: { after: `c${i}` } } })
}
const altele = (n: number, ora: string) => Array.from({ length: n }, (_, k) => ({ id: `777_${k}`, message: `alt text ${k}`, created_time: ora, permalink_url: 'https://www.facebook.com/777' }))
Deno.test('candidatul de pe pagina a doua se găsește și se confirmă; al 11-lea candidat liber nu dispare', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
  const ora = oraGraph(T0, 60000)
  s.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb([altele(50, ora), [{ id: '555_2', message: 'Text santier', created_time: ora, permalink_url: 'https://www.facebook.com/555/posts/2' }, ...altele(3, '2026-11-30T10:00:00+0000')]]) })
  let j = pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.deepEqual(r.j.candidati.map((c: any) => c.id), ['555_2']); assert.equal(r.j.incompleta, false)
  assert.equal(apeluri(j, 'GET /v22.0/pg/posts'), 2)
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_2', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(10).fb_post_id, '555_2')
  // 10 potriviri deja legate de alte rânduri + a 11-a liberă
  const s2 = baza(); Object.assign(s2.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
  const potriviri = Array.from({ length: 11 }, (_, k) => ({ id: `888_${k}`, message: 'Text santier', created_time: ora, permalink_url: 'https://www.facebook.com/888' }))
  for (let k = 0; k < 10; k++) s2.tabele.marketing_postari.push({ ...baza0, id: 300 + k, tip: 'santier', site_id: 7, status: 'publicata', text_postare: 'Text santier', poze: ['r/1.jpg'], fb_post_id: `888_${k}` })
  s2.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb([potriviri]) })
  j = pregateste(s2)
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.equal(r.j.candidati.length, 11); assert.deepEqual(r.j.candidati.filter((c: any) => c.legata_de == null).map((c: any) => c.id), ['888_10'])
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '888_10', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(10).fb_post_id, '888_10')
})
Deno.test('pagina cu prea multe postări în fereastră → căutarea e semnalată incompletă (mesaj pentru om), nimic legat', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
  const ora = oraGraph(T0, 60000)
  s.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb(Array.from({ length: 30 }, () => altele(50, ora))) })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.equal(r.j.incompleta, true); assert.match(r.j.mesaj, /toată pagina/); assert.equal(apeluri(j, 'GET /v22.0/pg/posts'), 20)
  const rr = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '777_1', incercare: IB }, bearer('tok-apr'))))
  assert.equal(rr.status, 409); assert.match(rr.j.error, /toată pagina/); assert.equal(post(10).status, 'de_verificat')
})
// r3 Jakarinos P2: completă DOAR la capătul listei sau sub fereastră; pagină goală cu continuare = se citește mai departe
const deVerificat10 = () => { const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' }); return s }
Deno.test('pagină goală cu continuare → căutarea merge mai departe și găsește candidatul de după ea', async () => {
  const s = deVerificat10()
  s.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb([[], [], [{ id: '555_3', message: 'Text santier', created_time: oraGraph(T0, 60000), permalink_url: 'https://www.facebook.com/555/posts/3' }]]) })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.deepEqual(r.j.candidati.map((c: any) => c.id), ['555_3']); assert.equal(r.j.incompleta, false); assert.equal(apeluri(j, 'GET /v22.0/pg/posts'), 3)
})
Deno.test('continuare fără cursor / cursor care nu avansează / răspuns fără listă → căutare incompletă (spus omului), nu „negăsit” sigur', async () => {
  const forme: Record<string, (u: URL) => Response> = {
    'next fără cursor': () => ok({ data: [], paging: { next: 'https://graph.facebook.com/next' } }),
    'cursor ciudat': () => ok({ data: [], paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'a b' } } }),
    'cursor care nu avansează': () => ok({ data: [], paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'c0' } } }),
    'fără listă': () => ok({ data: { id: '1' } }),
    'listă lipsă': () => ok({}),
  }
  for (const [nume, f] of Object.entries(forme)) {
    const s = deVerificat10(); s.extern = facebook({ 'GET /v22.0/pg/posts': f })
    pregateste(s)
    const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
    assert.equal(r.j.incompleta, true, nume); assert.match(r.j.mesaj, /Nu am putut citi toată pagina/, nume); assert.equal(post(10).status, 'de_verificat', nume)
  }
})
Deno.test('mutanți r3: pagina goală tratată ca sfârșit / continuarea fără cursor tratată ca sfârșit', async () => {
  await cuSursaModificata(ENTRY, [['if (celMaiVechi < deLa || !r?.paging?.next) {', 'if (!date.length || celMaiVechi < deLa || !r?.paging?.next) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = deVerificat10()
    s.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb([[], [{ id: '555_3', message: 'Text santier', created_time: oraGraph(T0, 60000), permalink_url: 'https://www.facebook.com/555/posts/3' }]]) })
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
    assert.equal(r.j.candidati?.length ?? 0, 0, 'mutantul se oprește la pagina goală'); assert.equal(r.j.incompleta, false)
  })
  await cuSursaModificata(ENTRY, [["if (typeof urm !== 'string' || !/^[A-Za-z0-9_\\-=%]{1,512}$/.test(urm) || urm === after) break;", "if (typeof urm !== 'string' || !/^[A-Za-z0-9_\\-=%]{1,512}$/.test(urm) || urm === after) { incompleta = false; break; }"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = deVerificat10(); s.extern = facebook({ 'GET /v22.0/pg/posts': () => ok({ data: [], paging: { next: 'https://graph.facebook.com/next' } }) })
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
    assert.equal(r.j.incompleta, false, 'mutantul declară completă o căutare oprită')
  })
})
Deno.test('mutanți r2: confirmare fără verificarea încercării / căutare doar pe prima pagină', async () => {
  await cuSursaModificata(ENTRY, [["if (post.publicare_incercare !== incercareVazuta) return json(", "if (false) return json("], [".eq('id', post.id).eq('status', 'de_verificat').eq('publicare_incercare', incercareVazuta);", ".eq('id', post.id).eq('status', 'de_verificat');"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB2, publicare_inceput_la: '2026-12-01T10:00:20+00:00', eroare: 'neclar' })
    s.extern = facebook({ 'GET /v22.0/pg/posts': (u2) => candidatX(u2) })
    pregateste(s)
    await (await hm(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_1', incercare: IB }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(10).fb_post_id, '555_1', 'mutantul leagă candidatul văzut pentru I1 de încercarea I2')
  })
  await cuSursaModificata(ENTRY, [['      after = urm;', '      break;']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
    const ora = oraGraph(T0, 60000)
    s.extern = facebook({ 'GET /v22.0/pg/posts': paginiFb([altele(50, ora), [{ id: '555_2', message: 'Text santier', created_time: ora, permalink_url: 'https://www.facebook.com/555/posts/2' }]]) })
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
    assert.equal(r.j.candidati?.length ?? 0, 0, 'mutantul nu vede pagina a doua')
  })
})
// r1 Jakarinos P2-4: rezultatul unei încercări vechi nu rămâne pe rând
Deno.test('reîncercare cu poze după un clip refuzat la prelucrare: id-ul vechi de clip și statisticile vechi se golesc', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[2], { fb_video_id: '7007', fb_post_id: '7007', fb_permalink: 'https://www.facebook.com/x', fb_reach: 9, publicat_la: T0 })
  pregateste(s)
  assert.equal((await corp(await publica(21))).j.stare, 'publicata')
  const p = post(21)
  assert.equal(p.fb_video_id, null); assert.equal(p.fb_post_id, 'pg_123'); assert.equal(p.fb_reach, null)
})
// r1 Jakarinos P2-5: rotația — un clip verificat fără rezultat trece la coada listei, al 21-lea ajunge la rând
Deno.test('cron: peste 20 de clipuri în prelucrare → al doilea tick le verifică pe cele rămase (rotație pe updated_at)', async () => {
  const s = baza()
  for (let i = 0; i < 21; i++) {
    s.tabele.marketing_postari.push({ ...baza0, id: 100 + i, tip: 'libera', site_id: null, titlu: 't', status: 'in_procesare', text_postare: 'x', poze: [], clip: CLIP,
      fb_video_id: `vv${i}`, fb_post_id: `vv${i}`, publicare_incercare: `i-${i}`, publicare_inceput_la: RECENT, updated_at: `2026-12-01T09:${String(10 + i).padStart(2, '0')}:00+00:00` })
  }
  s.extern = facebook({ 'GET *': () => ok({ status: { video_status: 'processing' } }) })
  pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate.length, 20); assert.equal(r.j.verificate.some((v: any) => v.id === 120), false)
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate.some((v: any) => v.id === 120), true, 'al 21-lea clip e verificat la al doilea tick')
})
Deno.test('de_verificat negăsit pe pagină → rămâne de_verificat (decide omul), nimic trimis', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: 'i-2', publicare_inceput_la: T0, eroare: 'x' })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 10 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat'); assert.match(r.j.mesaj, /Nu a apărut/); assert.equal(post(10).status, 'de_verificat')
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
})
Deno.test('cron: încercare rămasă „in_publicare” > 15 min → de_verificat; una proaspătă nu se atinge', async () => {
  const s = baza()
  // 20270318a r2: peste 25 h o închide local ceasul din bază, iar funcția nu o mai selectează (P2-01); aici încercarea are 16 minute
  Object.assign(s.tabele.marketing_postari[0], { status: 'in_publicare', publicare_incercare: 'i-3', publicare_inceput_la: new Date(Date.now() - 16 * 60e3).toISOString() })
  Object.assign(s.tabele.marketing_postari[2], { status: 'in_publicare', publicare_incercare: 'i-4', publicare_inceput_la: new Date().toISOString() })
  const j = pregateste(s)
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(10).status, 'de_verificat'); assert.equal(post(21).status, 'in_publicare')
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
})

// ── generare AI pe postarea liberă ──
Deno.test('genereaza pe liberă: fără indicații → 400 fără AI; cu indicații → AI primește DOAR indicațiile (fără rapoarte, șantier, fișiere)', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[2], { status: 'ciorna', aprobat_de: null, aprobat_la: null })
  let j = pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 21 }, bearer('tok-editor'))))
  assert.equal(r.status, 400); assert.equal(j.extern.filter((e) => e.url.startsWith('https://api.anthropic.com')).length, 0)
  j = pregateste(s)
  r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 21, indicatii: 'Felicitare de Craciun pentru colegi si clienti' }, bearer('tok-editor'))))
  assert.equal(r.status, 200, JSON.stringify(r.j))
  const ai = j.extern.find((e) => e.url.startsWith('https://api.anthropic.com'))!
  const cerereAi = JSON.parse(ai.corp)
  assert.match(cerereAi.system, /DOAR pe baza indicațiilor/)
  assert.match(cerereAi.messages[0].content, /Felicitare de Craciun/); assert.doesNotMatch(cerereAi.messages[0].content, /raport intern|Santier test/)
  for (const t of ['rapoarte_zilnice', 'sites', 'marketing_santiere']) assert.equal(j.citiri.some((c) => c.tabel === t), false, t)
  assert.equal(j.storage.length, 0)
})

// ── statistici ──
Deno.test('analiza: postare liberă fără șantier + clip → nu pică; clipul fără câmpul shares, cu video_insights', async () => {
  const s = baza(); s.tabele.marketing_postari = [
    { ...baza0, id: 30, tip: 'libera', site_id: null, titlu: 'Clip', status: 'publicata', fb_post_id: 'v5', fb_video_id: 'v5', publicat_la: T0, poze: [], clip: CLIP },
    { ...baza0, id: 31, tip: 'santier', site_id: 7, status: 'publicata', fb_post_id: 'pg_9', publicat_la: T0, poze: [] },
  ]
  s.extern = facebook({
    'GET /v22.0/v5': () => ok({ reactions: { summary: { total_count: 4 } }, comments: { summary: { total_count: 1 } } }),
    'GET /v22.0/v5/video_insights': () => ok({ data: [{ name: 'total_video_impressions_unique', values: [{ value: 40 }] }, { name: 'total_video_impressions', values: [{ value: 55 }] }] }),
    'GET /v22.0/pg_9': () => ok({ reactions: { summary: { total_count: 2 } }, comments: { summary: { total_count: 0 } }, shares: { count: 1 } }),
    'GET /v22.0/pg_9/insights': () => ok({ data: [{ name: 'post_impressions_unique', values: [{ value: 10 }] }, { name: 'post_impressions', values: [{ value: 12 }] }] }),
  })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'analiza' }, bearer('tok-viewer'))))
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.deepEqual(r.j.erori, [])
  const clip = r.j.postari.find((x: any) => x.id === 30)
  assert.equal(clip.site_id, null); assert.equal(clip.video, true); assert.equal(clip.fb_reach, 40); assert.equal(clip.fb_reactii, 4)
  const v = j.extern.find((e) => new URL(e.url).pathname === '/v22.0/v5')!
  assert.doesNotMatch(new URL(v.url).searchParams.get('fields')!, /shares/)
})

// ── status: dreptul de publicare verificat FĂRĂ a publica ──
Deno.test('status: sarcina CREATE_CONTENT + permisiunea pages_manage_posts, doar citiri (nicio cerere POST)', async () => {
  let j = pregateste(baza())
  let r = await corp(await h(cerere({ actiune: 'status' }, bearer('tok-viewer'))))
  assert.equal(r.j.poate_publica, true); assert.deepEqual(r.j.permisiuni, ['pages_manage_posts', 'pages_read_engagement'])
  assert.equal(j.extern.filter((e) => e.metoda !== 'GET').length, 0); assert.equal(r.j.pagina.access_token, undefined)
  j = pregateste(baza({ extern: facebook({ 'GET /v22.0/me/permissions': () => ok({ data: [{ permission: 'pages_manage_posts', status: 'declined' }] }) }) }))
  r = await corp(await h(cerere({ actiune: 'status' }, bearer('tok-viewer'))))
  assert.equal(r.j.poate_publica, false)
})

// ── drepturi ──
Deno.test('verifica / publica: viewer și editor neaprobator → 403 fără Facebook; regula clasificării răspunsurilor', async () => {
  for (const t of ['tok-viewer', 'tok-editor']) {
    for (const actiune of ['verifica', 'publica']) {
      const j = pregateste(baza())
      const r = await corp(await h(cerere({ actiune, postare_id: 10 }, bearer(t))))
      assert.equal(r.status, 403, `${t} ${actiune}`); assert.equal(j.extern.length, 0)
    }
  }
  const d = (o: Partial<Drepturi>): Drepturi => ({ cron: false, owner: false, nivel: null, aprobator: false, ...o })
  assert.equal(decideActiune('verifica', d({ nivel: 'editor', aprobator: true })).ok, true)
  assert.equal(decideActiune('verifica', d({ cron: true })).ok, false)
  assert.equal(raspunsSigurRefuzat(400, { code: 100 }), true); assert.equal(raspunsSigurRefuzat(403, { code: 230 }), true)
  assert.equal(raspunsSigurRefuzat(400, {}), false); assert.equal(raspunsSigurRefuzat(400, 'gateway'), false); assert.equal(raspunsSigurRefuzat(400, null), false)
  assert.equal(raspunsSigurRefuzat(400, [{ code: 100 }]), false); assert.equal(raspunsSigurRefuzat(400, { code: 100.5 }), false)
  assert.equal(raspunsSigurRefuzat(500, { code: 100 }), false); assert.equal(raspunsSigurRefuzat(200, { code: 100 }), false)
  assert.equal(decideActiune('confirma', d({ nivel: 'editor', aprobator: true })).ok, true); assert.equal(decideActiune('confirma', d({ nivel: 'viewer', aprobator: true })).ok, false)
})

// ── mutanți: fiecare apărare scoasă face să pice cazul ei ──
Deno.test('mutanți: fără condiția de rezervare / timpul depășit tratat ca refuz / fără reverificarea aprobatorului', async () => {
  await cuSursaModificata(ENTRY, [[".eq('id', id).eq('status', 'aprobata').not('aprobat_de', 'is', null);", ".eq('id', id);"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const j = pregateste(baza())
    const rs = await Promise.all([hm(cerere({ actiune: 'publica', postare_id: 10 }, bearer('tok-apr'))), hm(cerere({ actiune: 'publica', postare_id: 10 }, bearer('tok-apr')))])
    for (const r of rs) await r.body?.cancel()
    assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 2, 'mutantul fără rezervare publică de două ori')
  })
  await cuSursaModificata(ENTRY, [['raspunsSigurRefuzat(r.status, j?.error)', 'true']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/feed': () => ok({ error: { message: 'x', code: 1 } }, 500) }) }))
    await (await hm(cerere({ actiune: 'publica', postare_id: 10 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(10).status, 'eroare', 'mutantul trece un 5xx în eroare (se poate republica)')
  })
  await cuSursaModificata(ENTRY, [["if (are !== true) return await esec('cine a aprobat sau a programat postarea nu mai are drept de aprobare; trebuie aprobată din nou');", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[0], { aprobat_de: 'u-fost', programat_la: TRECUT, programat_de: 'u-fost' })
    const j = pregateste(s)
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1, 'mutantul publică postarea aprobată de cineva fără drept')
  })
  await cuSursaModificata(ENTRY, [["if (trimis && !ge?.sigur) {", 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/videos': timeout }) }))
    await (await hm(cerere({ actiune: 'publica', postare_id: 20 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).status, 'eroare', 'mutantul trece clipul cu timp depășit în eroare')
  })
})
Deno.test('mutanți r1: confirmare fără verificarea legăturii / rezervare fără golirea rezultatului vechi / verificare fără rotație', async () => {
  await cuSursaModificata(ENTRY, [['const c = cand.find((x) => x.id === fbId && x.legata_de == null);', 'const c = cand.find((x) => x.id === fbId);']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza()
    Object.assign(s.tabele.marketing_postari[0], { status: 'publicata', text_postare: 'Acelasi text', fb_post_id: '111_222', publicat_la: T0 })
    s.tabele.marketing_postari.push({ ...baza0, id: 11, tip: 'santier', site_id: 7, status: 'de_verificat', text_postare: 'Acelasi text', poze: ['r/3.jpg'],
      publicare_incercare: IB, publicare_inceput_la: '2026-12-01T10:01:00+00:00', eroare: 'neclar' })
    s.extern = facebook({ 'GET /v22.0/pg/posts': () => ok({ data: [{ id: '111_222', message: 'Acelasi text', created_time: '2026-12-01T10:00:30+0000', permalink_url: 'https://www.facebook.com/111/posts/222' }] }) })
    pregateste(s)
    await (await hm(cerere({ actiune: 'confirma', postare_id: 11, fb_id: '111_222', incercare: IB }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(11).fb_post_id, '111_222', 'mutantul leagă postarea lui A de B')
  })
  await cuSursaModificata(ENTRY, [['updated_at: acum, ...fara })', 'updated_at: acum })']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[2], { fb_video_id: '7007', fb_reach: 9 })
    pregateste(s)
    await (await hm(cerere({ actiune: 'publica', postare_id: 21 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(21).fb_reach, 9, 'mutantul păstrează statisticile încercării vechi')
  })
  await cuSursaModificata(ENTRY, [["\n        const wp = await cas('in_procesare', {});\n        if (wp !== 'ok') return wp === 'conflict' ? conflict : eroareScriere;\n", '\n']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza()
    for (let i = 0; i < 21; i++) {
      s.tabele.marketing_postari.push({ ...baza0, id: 100 + i, tip: 'libera', site_id: null, titlu: 't', status: 'in_procesare', text_postare: 'x', poze: [], clip: CLIP,
        fb_video_id: `vv${i}`, fb_post_id: `vv${i}`, publicare_incercare: `i-${i}`, publicare_inceput_la: RECENT, updated_at: `2026-12-01T09:${String(10 + i).padStart(2, '0')}:00+00:00` })
    }
    s.extern = facebook({ 'GET *': () => ok({ status: { video_status: 'processing' } }) })
    pregateste(s)
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    const r = await corp(await hm(cerere({ actiune: 'publica_programate' }, CRON)))
    assert.equal(r.j.verificate.some((v: any) => v.id === 120), false, 'mutantul fără rotație nu ajunge la al 21-lea clip')
  })
})

// ── 20270318a r2 (Astra 6.3): clipul „în prelucrare” NU trece la om; codul cunoscut nu se înlocuiește; scrieri condiționate exact ──
// Clipul 20 „în prelucrare”, cu încercarea pornită la `inceput`; Facebook răspunde la starea clipului cu `stareFb`.
const ACUM = Date.now()
const inUrma = (ms: number) => new Date(ACUM - ms).toISOString()
const VECHI_25H = inUrma(25 * 3600e3)
const SUB_O_ZI = inUrma(23 * 3600e3)
const inPrelucrare = () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } })
const gata = (id: string) => () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: `/pg/videos/${id}/` })
const eroareFb = () => ok({ status: { video_status: 'error', processing_phase: { error: { message: 'codec' } } } })
const inProcesare = (inceput: string, stareFb: Raspuns = inPrelucrare, extra: Record<string, unknown> = {}) => {
  const s = baza()
  Object.assign(s.tabele.marketing_postari[1], { status: 'in_procesare', fb_video_id: 'v1', fb_post_id: 'v1', publicare_incercare: IB, publicare_inceput_la: inceput,
    publicat_de: 'u-apr', publicat_la: inceput, aprobat_de: null, aprobat_la: null, ...extra })
  s.extern = facebook({ 'GET /v22.0/v1': stareFb })
  return s
}
// clipul 20 trecut la om (de_verificat) cu codul NOSTRU 4004 pe rând; pe pagină: 4004 și un alt clip 5005 cu același text, în fereastra încercării
const laOmCuCod = (stare4004: Raspuns, stare5005: Raspuns = gata('5005')) => {
  const s = inProcesare(VECHI_25H)
  Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'Publicarea s-a intrerupt fara raspuns (proba)', fb_video_id: '4004', fb_post_id: '4004' })
  s.extern = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [
      { id: '4004', description: 'Sarbatori fericite!', created_time: oraGraph(VECHI_25H, 5000), permalink_url: '/pg/videos/4004/' },
      { id: '5005', description: 'Sarbatori fericite!', created_time: oraGraph(VECHI_25H, 9000), permalink_url: '/pg/videos/5005/' },
    ] }),
    'GET /v22.0/4004': stare4004, 'GET /v22.0/5005': stare5005,
  })
  return s
}
const scrieriPostari = (j: Jurnal) => j.scrieri.filter((x) => x.tabel === 'marketing_postari')
const apeluriFb = (j: Jurnal) => j.extern.filter((e) => new URL(e.url).hostname === 'graph.facebook.com').length
const param = (w: { url: string }, k: string) => new URL(w.url).searchParams.get(k)

Deno.test('P1-01: clip tot „în prelucrare” după 25 h → rămâne in_procesare (cron și buton), cu mesajul „de peste o zi”; nu trece la om, codul și încercarea rămân', async () => {
  const j = pregateste(inProcesare(VECHI_25H))
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.status, 200, JSON.stringify(r.j))
  assert.deepEqual(r.j.verificate.map((v: any) => [v.id, v.stare]), [[20, 'in_procesare']])
  assert.match(r.j.verificate[0].mesaj, /de peste o zi/); assert.match(r.j.verificate[0].mesaj, /NU se retrimite/)
  const p = post(20)
  assert.equal(p.status, 'in_procesare'); assert.equal(p.fb_video_id, 'v1'); assert.equal(p.publicare_incercare, IB); assert.equal(p.eroare, null)
  // singura scriere: updated_at (rotația / ritmul rar), condiționată de stare + încercare
  const w = scrieriPostari(j)
  assert.equal(w.length, 1); assert.deepEqual(Object.keys(w[0].corp), ['updated_at'])
  assert.equal(param(w[0], 'status'), 'eq.in_procesare'); assert.equal(param(w[0], 'publicare_incercare'), `eq.${IB}`)
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0, 'nimic retrimis')
  // butonul „Verifică acum”: aceeași regulă
  pregateste(inProcesare(VECHI_25H))
  const r2 = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r2.j.stare, 'in_procesare'); assert.match(r2.j.mesaj, /de peste o zi/); assert.equal(post(20).status, 'in_procesare')
  // sub o zi: mesajul obișnuit („câteva minute”)
  pregateste(inProcesare(SUB_O_ZI))
  const r3 = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r3.j.stare, 'in_procesare'); assert.doesNotMatch(r3.j.mesaj, /de peste o zi/); assert.match(r3.j.mesaj, /câteva minute/)
  // data de început lipsă / de necitit = „vechi” (necunoscut nu înseamnă proaspăt), tot in_procesare
  pregateste(inProcesare('nu-e-data'))
  const r4 = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r4.j.stare, 'in_procesare'); assert.match(r4.j.mesaj, /de peste o zi/); assert.equal(post(20).status, 'in_procesare')
})
Deno.test('P1-01: starea clipului de necitit (timp depășit) după 25 h → rămâne in_procesare și se reîncearcă (nu la om); gata → publicata; eroare la Facebook → eroare', async () => {
  const j = pregateste(inProcesare(VECHI_25H, timeout))
  let r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate[0].stare, 'in_procesare', JSON.stringify(r.j)); assert.match(r.j.verificate[0].error, /nu a mers acum/)
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).eroare, null)
  assert.deepEqual(scrieriPostari(j).map((w) => Object.keys(w.corp)), [['updated_at']])
  pregateste(inProcesare(VECHI_25H, gata('v1')))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'publicata'); assert.equal(post(20).fb_permalink, 'https://www.facebook.com/pg/videos/v1/'); assert.equal(post(20).eroare, null)
  pregateste(inProcesare(VECHI_25H, eroareFb))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'eroare'); assert.equal(post(20).status, 'eroare'); assert.match(post(20).eroare, /codec/); assert.match(post(20).eroare, /se poate aproba din nou/)
})

Deno.test('P1-02: „confirma” pe o postare cu codul clipului cunoscut NU poate lega alt id: 409 înainte de orice apel la Facebook, nimic scris; același id se leagă', async () => {
  let j = pregateste(laOmCuCod(gata('4004')))
  let r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '5005', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.status, 409, JSON.stringify(r.j)); assert.match(r.j.error, /deja codul primit de la Facebook/)
  assert.equal(apeluriFb(j), 0, 'refuzul vine înaintea oricărui apel la Facebook')
  assert.equal(scrieriPostari(j).length, 0); assert.equal(post(20).status, 'de_verificat'); assert.equal(post(20).fb_video_id, '4004')
  // același cod: se leagă (clipul gata → publicata)
  j = pregateste(laOmCuCod(gata('4004')))
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(20).status, 'publicata'); assert.equal(post(20).fb_video_id, '4004')
  assert.equal(post(20).fb_permalink, 'https://www.facebook.com/pg/videos/4004/')
  // același cod, încă în prelucrare: legarea îl pune înapoi în in_procesare (Facebook l-a confirmat), nu la om
  pregateste(laOmCuCod(inPrelucrare))
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'in_procesare', JSON.stringify(r.j)); assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).fb_video_id, '4004')
  // o postare cu poze (fără cod cunoscut) se leagă în continuare de candidatul ales
  const s = baza()
  Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: VECHI_25H, eroare: 'neclar' })
  s.extern = facebook({ 'GET /v22.0/pg/posts': () => ok({ data: [{ id: '555_1', message: 'Text santier', created_time: oraGraph(VECHI_25H, 30000), permalink_url: 'https://www.facebook.com/555/posts/1' }] }) })
  pregateste(s)
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_1', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(10).fb_post_id, '555_1')
})

Deno.test('de_verificat cu codul clipului cunoscut, „Verifică acum”: „se prelucrează” → înapoi în in_procesare (fără candidați); necitibil → rămâne la om cu motivul; eroare → eroare; gata (descriere schimbată pe pagină) → publicata', async () => {
  const faraCandidati = (st: Raspuns) => { const s = laOmCuCod(st); s.extern = facebook({ 'GET /v22.0/4004': st, 'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: 'Text schimbat pe Facebook', created_time: oraGraph(VECHI_25H, 5000), permalink_url: '/pg/videos/4004/' }] }) }); return s }
  let j = pregateste(faraCandidati(inPrelucrare))
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'in_procesare', JSON.stringify(r.j)); assert.match(r.j.mesaj, /NU se retrimite/); assert.equal(r.j.candidati, undefined)
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).eroare, null); assert.equal(post(20).fb_video_id, '4004'); assert.equal(post(20).publicare_incercare, IB)
  let w = scrieriPostari(j)
  assert.equal(w.length, 1); assert.equal(param(w[0], 'status'), 'in.(in_procesare,de_verificat)'); assert.equal(param(w[0], 'publicare_incercare'), `eq.${IB}`); assert.equal(param(w[0], 'fb_video_id'), 'eq.4004')
  // ceasul îl urmărește mai departe (vechi: la ritmul rar - ultima verificare de peste 6 h)
  post(20).updated_at = inUrma(7 * 3600e3)
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r.j.verificate.map((v: any) => [v.id, v.stare]), [[20, 'in_procesare']])
  // necitibil → rămâne de_verificat, motivul spus, FĂRĂ candidați căutați pe pagină (r3, P2-02), nimic scris
  j = pregateste(faraCandidati(timeout))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat', JSON.stringify(r.j)); assert.match(r.j.mesaj, /nu a putut fi citită/); assert.equal(post(20).status, 'de_verificat')
  assert.equal(scrieriPostari(j).length, 0); assert.deepEqual(r.j.candidati, []); assert.equal(apeluri(j, 'GET /v22.0/pg/videos'), 0)
  pregateste(faraCandidati(eroareFb))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'eroare'); assert.equal(post(20).status, 'eroare'); assert.match(post(20).eroare, /codec/)
  j = pregateste(faraCandidati(gata('4004')))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(20).status, 'publicata'); assert.equal(post(20).fb_permalink, 'https://www.facebook.com/pg/videos/4004/')
  w = scrieriPostari(j); assert.equal(w.length, 1); assert.equal(param(w[0], 'status'), 'in.(in_procesare,de_verificat)')
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
})

Deno.test('P2-01: cron-ul selectează exact ce pornește ceasul: clipurile din prima zi sau cele vechi neverificate de peste 6 h; încercările in_publicare între 15 min și 25 h', async () => {
  const s = baza()
  // 20 de clipuri vechi (26 h), verificate acum 1 h → NU; clipul proaspăt (1 h, verificat acum 1 h) → DA
  for (let i = 0; i < 20; i++) {
    s.tabele.marketing_postari.push({ ...baza0, id: 100 + i, tip: 'libera', site_id: null, titlu: 't', status: 'in_procesare', text_postare: 'x', poze: [], clip: CLIP,
      fb_video_id: `vv${i}`, fb_post_id: `vv${i}`, publicare_incercare: `i-${i}`, publicare_inceput_la: inUrma(26 * 3600e3), updated_at: inUrma(3600e3) })
  }
  Object.assign(s.tabele.marketing_postari[1], { status: 'in_procesare', fb_video_id: 'v1', fb_post_id: 'v1', publicare_incercare: IB, publicare_inceput_la: inUrma(3600e3), updated_at: inUrma(3600e3) })
  s.extern = facebook({ 'GET *': inPrelucrare })
  let j = pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r.j.verificate.map((v: any) => v.id), [20], JSON.stringify(r.j))
  // citirea poartă exact pragurile ceasului (prima zi = 24 h de la început; rar = ultima verificare de peste 6 h)
  const c = j.citiri.find((x) => x.tabel === 'marketing_postari' && param(x, 'status') === 'eq.in_procesare')!
  const m = /^\(publicare_inceput_la\.gt\.([^,]+),updated_at\.lt\.([^)]+)\)$/.exec(param(c, 'or') || '')
  assert.ok(m, String(param(c, 'or')))
  assert.ok(Math.abs(ACUM - 24 * 3600e3 - Date.parse(m![1])) < 120e3); assert.ok(Math.abs(ACUM - 6 * 3600e3 - Date.parse(m![2])) < 120e3)
  // aceleași clipuri vechi, ultima verificare acum 7 h → se verifică (cele mai demult verificate întâi, cel mult 20 / apel)
  for (const p of s.tabele.marketing_postari) if (p.id >= 100) p.updated_at = inUrma(7 * 3600e3)
  j = pregateste(s)
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate.length, 20); assert.ok(r.j.verificate.every((v: any) => v.id >= 100 && v.id < 120 && v.stare === 'in_procesare'), JSON.stringify(r.j.verificate))
  // la 24 h fix de la început clipul nu mai e „din prima zi” (verificat acum 1 h → nu); la 24 h - 1 min încă da
  for (const [inceput, asteptat] of [[inUrma(24 * 3600e3 + 1000), []], [inUrma(24 * 3600e3 - 60e3), [20]]] as [string, number[]][]) {
    pregateste(inProcesare(inceput, inPrelucrare, { updated_at: inUrma(3600e3) }))
    r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
    assert.deepEqual(r.j.verificate.map((v: any) => v.id), asteptat, inceput)
  }
  // încercări întrerupte: 16 min → verificată (la om); 26 h → NU (o închide ceasul din bază, local); 5 min → nu
  const s2 = baza()
  for (const [id, inceput] of [[200, inUrma(16 * 60e3)], [201, inUrma(26 * 3600e3)], [202, inUrma(5 * 60e3)]] as [number, string][]) {
    s2.tabele.marketing_postari.push({ ...baza0, id, tip: 'santier', site_id: 7, status: 'in_publicare', text_postare: 'a', poze: ['r/1.jpg'], publicare_incercare: `i-${id}`, publicare_inceput_la: inceput })
  }
  j = pregateste(s2)
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r.j.verificate.map((v: any) => [v.id, v.stare]), [[200, 'de_verificat']], JSON.stringify(r.j))
  assert.equal(post(201).status, 'in_publicare'); assert.equal(post(202).status, 'in_publicare')
  const cb = j.citiri.find((x) => x.tabel === 'marketing_postari' && param(x, 'status') === 'eq.in_publicare')!
  const lim = param(cb, 'publicare_inceput_la') || ''
  assert.match(lim, /^lt\./); assert.ok(Math.abs(ACUM - 15 * 60e3 - Date.parse(lim.slice(3))) < 120e3)
  const limInch = new URL(cb.url).searchParams.getAll('publicare_inceput_la').find((x) => x.startsWith('gt.')) || ''
  assert.ok(Math.abs(ACUM - 25 * 3600e3 - Date.parse(limInch.slice(3))) < 120e3, limInch)
})

Deno.test('P2-02: clipul gata, dar rândul trecut la om (de_verificat, aceeași încercare + același cod) între citire și scriere → rezultatul nu se pierde: publicata', async () => {
  const j = pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { status: 'de_verificat', eroare: 'inchis de ceas (proba)' }); return gata('v1')() }))
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate[0].stare, 'publicata', JSON.stringify(r.j)); assert.equal(post(20).status, 'publicata'); assert.equal(post(20).eroare, null)
  const w = scrieriPostari(j).find((x) => x.corp?.status === 'publicata')!
  assert.equal(param(w, 'status'), 'in.(in_procesare,de_verificat)'); assert.equal(param(w, 'publicare_incercare'), `eq.${IB}`); assert.equal(param(w, 'fb_video_id'), 'eq.v1')
  // la fel pentru eroarea de prelucrare
  pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { status: 'de_verificat', eroare: 'inchis' }); return eroareFb() }))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'eroare'); assert.match(post(20).eroare, /codec/)
})

Deno.test('P2-06: aceeași stare, dar altă încercare (sau alt cod de clip) între citire și scriere → nimic scris, „s-a schimbat între timp”', async () => {
  let j = pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { publicare_incercare: IB2 }); return gata('v1')() }))
  let r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.match(r.j.verificate[0].error, /s-a schimbat între timp/, JSON.stringify(r.j))
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).publicare_incercare, IB2); assert.equal(post(20).fb_permalink, null); assert.equal(post(20).updated_at, T0)
  j = pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { fb_video_id: 'v2', fb_post_id: 'v2' }); return gata('v1')() }))
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.match(r.j.verificate[0].error, /s-a schimbat între timp/, JSON.stringify(r.j))
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).fb_video_id, 'v2'); assert.equal(post(20).fb_permalink, null)
  // și la om: altă încercare pornită cât se citește starea → nimic
  j = pregateste(laOmCuCod(() => { Object.assign(post(20), { status: 'in_publicare', publicare_incercare: IB2 }); return gata('4004')() }))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.match(r.j.error, /s-a schimbat între timp/, JSON.stringify(r.j))
  assert.equal(post(20).status, 'in_publicare'); assert.equal(post(20).publicare_incercare, IB2); assert.equal(post(20).fb_permalink ?? null, null)
})

Deno.test('P2-03: răspuns 200 fără video_status (sau cu valoare necunoscută) ≠ „se prelucrează”: citire fără rezultat, nimic schimbat; eroarea la scriere e spusă ca atare', async () => {
  for (const [nume, rasp] of [['fără status', () => ok({})], ['status gol', () => ok({ status: {} })], ['valoare necunoscută', () => ok({ status: { video_status: 'uploading' } })], ['număr', () => ok({ status: { video_status: 7 } })]] as [string, () => Response][]) {
    // in_procesare: nu e nici gata, nici eroare, nici „se prelucrează” → citire fără rezultat (eroare spusă), starea rămâne
    let j = pregateste(inProcesare(VECHI_25H, rasp))
    let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
    assert.equal(r.j.ok, false, nume); assert.match(r.j.error, /nu a spus starea clipului/, nume); assert.equal(post(20).status, 'in_procesare', nume)
    // de_verificat cu codul cunoscut: NU se întoarce în in_procesare (ar fi un „se prelucrează” inventat); rămâne la om cu motivul, nimic scris
    j = pregateste(laOmCuCod(rasp))
    r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
    assert.equal(r.j.stare, 'de_verificat', nume); assert.match(r.j.mesaj, /nu a spus starea clipului/, nume); assert.equal(post(20).status, 'de_verificat', nume)
    assert.equal(scrieriPostari(j).length, 0, nume)
    // ... și nu caută candidați pe pagină (r3, P2-02: alt clip nu poate fi legat oricum, „Nu a apărut” nu există pentru rândul cu cod)
    assert.deepEqual(r.j.candidati, [], nume); assert.equal(apeluri(j, 'GET /v22.0/pg/videos'), 0, nume); assert.match(r.j.mesaj, /nu se leagă de alt clip/, nume)
    // ... iar „confirma” pe același cod nu inventează o stare: rămâne de_verificat, codul rămâne (r3, P1-04), nimic retrimis
    j = pregateste(laOmCuCod(rasp))
    r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
    assert.equal(r.status, 200, nume + ' ' + JSON.stringify(r.j)); assert.equal(r.j.stare, 'de_verificat', nume)
    assert.equal(post(20).status, 'de_verificat', nume); assert.equal(post(20).fb_video_id, '4004', nume); assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0, nume)
  }
  // eroare la scriere (baza refuză UPDATE-ul): „nu a putut fi salvat”, nu „s-a schimbat între timp”; starea raportată = cea de dinainte
  const s = inProcesare(VECHI_25H, gata('v1')); s.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
  pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.ok, false, JSON.stringify(r.j)); assert.match(r.j.error, /nu a putut fi salvat/); assert.doesNotMatch(r.j.error, /s-a schimbat între timp/); assert.equal(r.j.stare, 'in_procesare')
  assert.equal(post(20).status, 'in_procesare')
  const s2 = laOmCuCod(inPrelucrare); s2.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
  pregateste(s2)
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.match(r.j.error, /nu a putut fi salvat/, JSON.stringify(r.j)); assert.equal(r.j.stare, 'de_verificat'); assert.equal(post(20).status, 'de_verificat')
})

// ── 20270318a r3 (Jakarinos P1-04, P2-01, P2-02) ──
// Pagina cu două clipuri cu textul postării 20 în fereastra încercării pornite la `inceput`: 4004 (al nostru) și 5005; starea lui 4004 = `st4004`.
const paginaDouaClipuri = (inceput: string, st4004: Raspuns, descriere4004 = 'Sarbatori fericite!') => facebook({
  'GET /v22.0/pg/videos': () => ok({ data: [
    { id: '4004', description: descriere4004, created_time: oraGraph(inceput, 5000), permalink_url: '/pg/videos/4004/' },
    { id: '5005', description: 'Sarbatori fericite!', created_time: oraGraph(inceput, 9000), permalink_url: '/pg/videos/5005/' },
  ] }),
  'GET /v22.0/4004': st4004, 'GET /v22.0/5005': gata('5005'),
})
const faraStare = () => ok({ id: '4004', permalink_url: '/pg/videos/4004/' })   // HTTP 200 cu id și link, fără video_status (scenariul din verificare)
Deno.test('P1-04: trimiterea expiră; omul alege clipul 4004, Facebook nu-i spune starea → codul se PĂSTREAZĂ (de_verificat cu cod protejat), fără republicare; mai târziu „Verifică acum” îl recunoaște după cod', async () => {
  // 1. trimiterea inițială expiră fără răspuns → de_verificat, fără cod
  let j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/videos': timeout }) }))
  assert.equal((await corp(await publica(20))).j.stare, 'de_verificat')
  const inceput = post(20).publicare_inceput_la
  assert.equal(post(20).fb_video_id, null); assert.equal(post(20).fb_post_id, null)
  // 2. „Verifică acum”: ambele clipuri sunt candidați (nelegate)
  j = pregateste({ ...baza(), tabele: tabele(), extern: paginaDouaClipuri(inceput, faraStare) })
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.deepEqual(r.j.candidati.map((c: any) => [c.id, c.legata_de]), [['4004', null], ['5005', null]], JSON.stringify(r.j))
  const incercare = r.j.incercare
  // 3. „Da, asta e” pe 4004: Facebook răspunde 200 cu id și link, dar fără video_status → 200, codul salvat, rămâne de_verificat, nimic retrimis
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare }, bearer('tok-apr'))))
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.ok, true); assert.equal(r.j.stare, 'de_verificat'); assert.match(r.j.mesaj, /codul e salvat/); assert.match(r.j.mesaj, /Verifică acum/)
  let p = post(20)
  assert.equal(p.status, 'de_verificat'); assert.equal(p.fb_video_id, '4004'); assert.equal(p.fb_post_id, '4004'); assert.equal(p.fb_permalink, 'https://www.facebook.com/pg/videos/4004/')
  assert.equal(p.publicare_incercare, incercare); assert.match(p.eroare, /codul e salvat/); assert.equal(p.publicat_de, 'u-apr')
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0, 'nimic retrimis')
  // scrierea legăturii: o singură scriere, condiționată de stare + încercare + codurile de dinainte (nule)
  const w = scrieriPostari(j)
  assert.equal(w.length, 1); assert.equal(w[0].corp.status, undefined, 'starea nu se atinge (rămâne de_verificat prin filtru)'); assert.equal(w[0].corp.fb_video_id, '4004')
  assert.equal(param(w[0], 'status'), 'eq.de_verificat'); assert.equal(param(w[0], 'publicare_incercare'), `eq.${incercare}`)
  assert.equal(param(w[0], 'fb_video_id'), 'is.null'); assert.equal(param(w[0], 'fb_post_id'), 'is.null')
  // 4. fără republicare: alt clip (5005) e refuzat înaintea oricărui apel la Facebook; „Publică” e refuzat (nu e aprobată); codul rămâne
  j = pregateste({ ...baza(), tabele: tabele(), extern: paginaDouaClipuri(inceput, faraStare) })
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '5005', incercare }, bearer('tok-apr'))))
  assert.equal(r.status, 409, JSON.stringify(r.j)); assert.match(r.j.error, /deja codul primit de la Facebook/); assert.equal(apeluriFb(j), 0)
  assert.equal((await corp(await publica(20))).status, 409); assert.equal(apeluri(j, 'POST /v22.0/pg/videos'), 0)
  assert.equal(post(20).fb_video_id, '4004'); assert.equal(post(20).status, 'de_verificat'); assert.equal(scrieriPostari(j).length, 0)
  // „Verifică acum” cât starea tot nu se citește: rămâne la om, fără candidați (alt clip nu se poate lega), nimic scris
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat', JSON.stringify(r.j)); assert.deepEqual(r.j.candidati, []); assert.match(r.j.mesaj, /nu se leagă de alt clip/)
  assert.equal(post(20).status, 'de_verificat'); assert.equal(scrieriPostari(j).length, 0)
  // 5. mai târziu: descrierea schimbată pe Facebook (nu mai e candidat după text) și clipul gata → recunoscut după cod → publicata
  j = pregateste({ ...baza(), tabele: tabele(), extern: paginaDouaClipuri(inceput, gata('4004'), 'Text schimbat pe Facebook') })
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j))
  p = post(20)
  assert.equal(p.status, 'publicata'); assert.equal(p.fb_video_id, '4004'); assert.equal(p.fb_permalink, 'https://www.facebook.com/pg/videos/4004/'); assert.equal(p.eroare, null)
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
  // 6. același drum, cu „se prelucrează” la confirmare: codul salvat și clipul înapoi la ceas (in_procesare), ca până acum
  j = pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/videos': timeout }) }))
  await (await publica(20)).body?.cancel()
  j = pregateste({ ...baza(), tabele: tabele(), extern: paginaDouaClipuri(post(20).publicare_inceput_la, inPrelucrare) })
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: post(20).publicare_incercare }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'in_procesare', JSON.stringify(r.j)); assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).fb_video_id, '4004'); assert.equal(post(20).eroare, null)
  assert.equal(param(scrieriPostari(j)[0], 'fb_video_id'), 'is.null')
})

Deno.test('P1-05: linkul deja salvat nu se pierde când Facebook răspunde „gata” fără permalink (al doilea tab / „Verifică acum”)', async () => {
  pregateste(baza({ extern: facebook({ 'POST /v22.0/pg/videos': timeout }) }))
  await (await publica(20)).body?.cancel()
  const inceput = post(20).publicare_inceput_la
  pregateste({ ...baza(), tabele: tabele(), extern: paginaDouaClipuri(inceput, faraStare) })
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  const incercare = r.j.incercare
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare }, bearer('tok-apr'))))
  const link = 'https://www.facebook.com/pg/videos/4004/'
  assert.equal(post(20).fb_permalink, link)
  // gata, dar fără link: și în listă, și la clip
  const faraLink = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: 'Sarbatori fericite!', created_time: oraGraph(inceput, 5000) }] }),
    'GET /v22.0/4004': () => ok({ id: '4004', status: { video_status: 'ready', publishing_phase: { status: 'complete' } } }),
  })
  pregateste({ ...baza(), tabele: tabele(), extern: faraLink })
  r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare }, bearer('tok-apr'))))
  if (r.status !== 200) r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(post(20).status, 'publicata', JSON.stringify(r.j))
  assert.equal(post(20).fb_permalink, link, 'linkul salvat rămâne')
  assert.equal(r.j.permalink, link)
})

Deno.test('P1-04: un cod apărut pe rând între citire și scriere (alt tab, ceasul) nu e suprascris de confirmare: 409 „s-a schimbat între timp”, codul nou rămâne', async () => {
  for (const [nume, st4004] of [['stare necunoscută', faraStare], ['gata', gata('4004')], ['se prelucrează', inPrelucrare]] as [string, Raspuns][]) {
    const s = baza()
    Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: VECHI_25H, eroare: 'neclar' })
    s.extern = paginaDouaClipuri(VECHI_25H, st4004)
    // cât se caută candidații, alt proces leagă rândul de clipul v9 (ex. o confirmare din alt tab)
    const lume = s.extern
    s.extern = (u, init) => { if (u.pathname === '/v22.0/pg/videos') Object.assign(post(20), { fb_video_id: 'v9', fb_post_id: 'v9' }); return lume(u, init) }
    const j = pregateste(s)
    const r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
    assert.equal(r.status, 409, nume + ' ' + JSON.stringify(r.j)); assert.match(r.j.error, /s-a schimbat între timp/, nume)
    assert.equal(post(20).fb_video_id, 'v9', nume); assert.equal(post(20).fb_post_id, 'v9', nume); assert.equal(post(20).status, 'de_verificat', nume)
    const w = scrieriPostari(j)
    assert.equal(w.length, 1, nume); assert.equal(param(w[0], 'fb_video_id'), 'is.null', nume); assert.equal(param(w[0], 'fb_post_id'), 'is.null', nume)
  }
  // postarea cu poze: codul anterior (fb_post_id) e și el în condiție
  const s = baza(); Object.assign(s.tabele.marketing_postari[0], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: T0, eroare: 'neclar' })
  s.extern = facebook({ 'GET /v22.0/pg/posts': (u) => { Object.assign(post(10), { fb_post_id: '999_9' }); return candidatX(u) } })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 10, fb_id: '555_1', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.status, 409, JSON.stringify(r.j)); assert.equal(post(10).fb_post_id, '999_9'); assert.equal(post(10).status, 'de_verificat')
  assert.equal(param(scrieriPostari(j)[0], 'fb_post_id'), 'is.null'); assert.equal(param(scrieriPostari(j)[0], 'fb_video_id'), 'is.null')
})

Deno.test('P2-01: clipul acceptat (codul salvat) cu prima citire a stării fără rezultat NU e raportat ca eșec: ok + avertisment, fără `error`; eroarea de prelucrare rămâne eroare', async () => {
  let j = pregateste(baza({ extern: facebook({ 'GET /v22.0/v1': () => ok({ id: 'v1' }) }) }))
  let r = await corp(await publica(20))
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.ok, true); assert.equal(r.j.stare, 'in_procesare'); assert.equal(r.j.clip, true); assert.equal(r.j.fb_video_id, 'v1')
  assert.equal(r.j.error, undefined); assert.match(r.j.avertisment, /nu a spus starea clipului/); assert.equal(r.j.cod_salvat, true)
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).fb_video_id, 'v1'); assert.equal(apeluri(j, 'POST /v22.0/pg/videos'), 1)
  // r3 Jakarinos P2: codul NU s-a putut salva (scrierea in_procesare refuzată imediat după acceptare) → cod_salvat: false, avertismentul vechi
  // („starea nu s-a salvat”), nu „codul e salvat”; rândul rămâne in_publicare cu încercarea (nu se poate republica: nu e aprobată)
  const s0 = baza(); const erori0: Record<string, string> = {}; s0.eroriScriere = erori0
  s0.extern = facebook({ 'POST /v22.0/pg/videos': () => { erori0.marketing_postari = 'statement timeout (proba)'; return ok({ id: 'v1' }) } })
  j = pregateste(s0)
  r = await corp(await publica(20))
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.stare, 'in_procesare'); assert.equal(r.j.cod_salvat, false); assert.match(r.j.avertisment, /starea nu s-a salvat/)
  assert.equal(r.j.error, undefined); assert.equal(post(20).status, 'in_publicare'); assert.equal(post(20).fb_video_id, null); assert.equal(apeluri(j, 'GET /v22.0/v1'), 0)
  assert.equal((await corp(await publica(20))).status, 409)
  // consemnarea verificării (updated_at) refuzată de bază DUPĂ ce codul s-a scris: tot avertisment, nu eșec (clipul a plecat, codul e salvat);
  // `eroriScriere` e același obiect în banc (pregateste copiază doar tabelele), deci se poate porni când Facebook răspunde
  const s = baza(); const erori: Record<string, string> = {}; s.eroriScriere = erori
  s.extern = facebook({ 'GET /v22.0/v1': () => { erori.marketing_postari = 'statement timeout (proba)'; return inPrelucrare() } })
  j = pregateste(s)
  r = await corp(await publica(20))
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.stare, 'in_procesare'); assert.equal(r.j.error, undefined); assert.match(r.j.avertisment, /nu a putut fi salvat/)
  assert.equal(r.j.cod_salvat, true); assert.equal(post(20).fb_video_id, 'v1'); assert.equal(post(20).status, 'in_procesare')
  // starea clipului „se prelucrează” citită normal: fără avertisment, ca până acum
  pregateste(baza())
  r = await corp(await publica(20))
  assert.equal(r.j.ok, true); assert.equal(r.j.stare, 'in_procesare'); assert.equal(r.j.avertisment, undefined); assert.equal(r.j.error, undefined); assert.equal(r.j.cod_salvat, true)
  // eroare de prelucrare spusă de Facebook imediat: eșec real, spus ca atare
  pregateste(baza({ extern: facebook({ 'GET /v22.0/v1': eroareFb }) }))
  r = await corp(await publica(20))
  assert.equal(r.j.stare, 'eroare', JSON.stringify(r.j)); assert.match(r.j.error, /codec/); assert.equal(post(20).status, 'eroare')
  // (r3 Jakarinos P2) poze: postarea a apărut, dar scrierea finală (publicata + link) e refuzată → ok, permalink prezent, avertismentul
  // „starea nu s-a salvat”; rândul rămâne in_publicare (nu se poate republica: 409). Ecranul NU trebuie să spună „Link salvat”.
  const s1 = baza(); const erori1: Record<string, string> = {}; s1.eroriScriere = erori1
  s1.extern = facebook({ 'POST /v22.0/pg/feed': () => { erori1.marketing_postari = 'statement timeout (proba)'; return ok({ id: 'pg_123' }) } })
  j = pregateste(s1)
  r = await corp(await publica(10))
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.equal(r.j.stare, 'publicata'); assert.equal(r.j.permalink, 'https://www.facebook.com/p/123')
  assert.match(r.j.avertisment, /starea nu s-a salvat/); assert.equal(r.j.error, undefined)
  assert.equal(post(10).status, 'in_publicare'); assert.equal(post(10).fb_permalink, null); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1)
  assert.equal((await corp(await publica(10))).status, 409); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1)
})

Deno.test('mutanți 20270318a r3: codul ales pierdut când starea nu se citește / scrierea fără codul anterior / avertismentul raportat ca eșec / candidați căutați la cod cunoscut necitibil', async () => {
  // P1-04: fără păstrarea codului (forma de dinainte: eroarea urcă → 500) → codul ales de om se pierde
  await cuSursaModificata(ENTRY, [['try { s = await stareClip(c.id, PT); } catch (e) { motivNecitit = (e as Error)?.message || String(e); }', 's = await stareClip(c.id, PT);']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: VECHI_25H, eroare: 'neclar' })
    s.extern = paginaDouaClipuri(VECHI_25H, faraStare)
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
    assert.equal(r.status, 500, 'mutantul răspunde 500'); assert.equal(post(20).fb_video_id, null, 'mutantul pierde codul ales de om')
  })
  // P1-04: scrierea fără condiția pe codul anterior → codul apărut între timp e suprascris
  await cuSursaModificata(ENTRY, [["for (const col of ['fb_video_id', 'fb_post_id'] as const) q = post[col] == null ? q.is(col, null) : q.eq(col, String(post[col]));", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', publicare_incercare: IB, publicare_inceput_la: VECHI_25H, eroare: 'neclar' })
    const lume = paginaDouaClipuri(VECHI_25H, gata('4004'))
    s.extern = (u2, init) => { if (u2.pathname === '/v22.0/pg/videos') Object.assign(post(20), { fb_video_id: 'v9', fb_post_id: 'v9' }); return lume(u2, init) }
    pregateste(s)
    await (await hm(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).fb_video_id, '4004', 'mutantul scrie peste codul apărut între timp')
  })
  // P2-01: citirea fără rezultat raportată ca `error` → ecranul spune „Publicarea a eșuat” deși clipul a plecat
  await cuSursaModificata(ENTRY, [["if (!v.ok && v.stare === 'in_procesare') return { ok: true, stare: 'in_procesare', clip: true, poze: 0, fb_video_id: rezultat.videoId, cod_salvat: true, avertisment: v.error };", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(baza({ extern: facebook({ 'GET /v22.0/v1': () => ok({ id: 'v1' }) }) }))
    const r = await corp(await hm(cerere({ actiune: 'publica', postare_id: 20 }, bearer('tok-apr'))))
    assert.match(String(r.j.error), /nu a spus starea clipului/, 'mutantul raportează eșec')
  })
  // P2-02: la cod cunoscut cu stare necitibilă se caută candidați → omului i se oferă clipuri pe care serverul le refuză
  await cuSursaModificata(ENTRY, [['return { ok: true, stare, candidati: [], incompleta: false, incercare: ps.publicare_incercare,', 'if (false) return { ok: true, stare, candidati: [], incompleta: false, incercare: ps.publicare_incercare,']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(laOmCuCod(timeout))
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
    assert.equal(r.j.candidati?.length ?? 0, 2, 'mutantul oferă candidați care nu pot fi legați')
  })
})

// r5 Jakarinos P2: la „se prelucrează”, scrierea rotației (updated_at) are rezultat: nescrisă → spusă ca atare (nu „ok”); rândul schimbat
// între citire și scriere → „s-a schimbat între timp”. Altfel ceasul l-ar chema la fiecare tick, iar răspunsul ar pretinde succes.
Deno.test('r5: „se prelucrează” cu scrierea rotației refuzată → eroare spusă (nu „ok”), nimic schimbat; altă încercare între timp → „s-a schimbat între timp”', async () => {
  const s = inProcesare(VECHI_25H); s.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
  pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.ok, false, JSON.stringify(r.j)); assert.match(r.j.error, /nu a putut fi salvat/); assert.doesNotMatch(JSON.stringify(r.j), /de peste o zi/)
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).updated_at, T0)
  // cron: la fel, pe rândul lui
  pregateste(s)
  r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate[0].ok, false, JSON.stringify(r.j)); assert.match(r.j.verificate[0].error, /nu a putut fi salvat/); assert.equal(r.j.verificate[0].mesaj, undefined)
  // altă încercare pornită între citire și scriere → conflict, nu „ok”
  pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { publicare_incercare: IB2 }); return inPrelucrare() }))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.ok, false, JSON.stringify(r.j)); assert.match(r.j.error, /s-a schimbat între timp/); assert.equal(post(20).updated_at, T0)
  // starea de necitit + rotația nescrisă: ambele spuse
  const s3 = inProcesare(VECHI_25H, timeout); s3.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
  pregateste(s3)
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.match(r.j.error, /nu a mers acum/, JSON.stringify(r.j)); assert.match(r.j.error, /nici ultima verificare nu s-a putut consemna/)
  // scrierea reușită: mesajul obișnuit, ok
  pregateste(inProcesare(VECHI_25H))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.ok, true, JSON.stringify(r.j)); assert.match(r.j.mesaj, /de peste o zi/); assert.notEqual(post(20).updated_at, T0)
})

// r5 Jakarinos P2-05: rândul programat din fixtura PGlite t7 (supabase/tests/pglite/20270318a_marketing_cron_local.mjs, FIXTURA_9100: aprobată de un
// aprobator cu drept de aprobare, text, șantier postabil, scadentă) trece prin handler până la trimiterea simulată și salvarea rezultatului.
const FIXTURA_9100 = { id: 9100, tip: 'santier', site_id: 7, status: 'aprobata', text_postare: 'Postare programata (proba)', poze: ['r/1.jpg'],
  aprobat_de: 'u-apr', aprobat_la: TRECUT, programat_la: TRECUT, programat_de: 'u-apr' }
Deno.test('P2-05: postarea programată (fixtura t7) e publicată de cron prin handler: reverificări trecute, POST la Facebook, publicata cu cine a aprobat-o; fără aprobat_de nu pleacă', async () => {
  const s = baza(); s.tabele.marketing_postari.push({ ...baza0, ...FIXTURA_9100 })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r.j.publicate.map((p: any) => [p.id, p.stare]), [[9100, 'publicata']], JSON.stringify(r.j))
  assert.equal(apeluri(j, 'POST /v22.0/pg/photos'), 1); assert.equal(apeluri(j, 'POST /v22.0/pg/feed'), 1)
  const p = post(9100)
  assert.equal(p.status, 'publicata'); assert.equal(p.fb_post_id, 'pg_123'); assert.equal(p.publicat_de, 'u-apr'); assert.equal(p.programat_la, null); assert.equal(p.eroare, null)
  assert.ok(j.rpc.some((x) => x.nume === 'fn_marketing_poate_aproba' && x.args.p_uid === 'u-apr'), 'aprobatorul e reverificat în bază')
  // fără aprobat_de (fixtura veche a lui t7): rezervarea nu o ia (409 pe rând), nimic trimis, rămâne aprobată
  const s2 = baza(); s2.tabele.marketing_postari.push({ ...baza0, ...FIXTURA_9100, aprobat_de: null })
  const j2 = pregateste(s2)
  const r2 = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r2.j.publicate.map((p: any) => [p.id, p.ok, p.http]), [[9100, false, 409]], JSON.stringify(r2.j))
  assert.equal(j2.extern.filter((e) => e.metoda === 'POST').length, 0); assert.equal(post(9100).status, 'aprobata')
})

Deno.test('mutanți 20270318a r2: fiecare slăbire a unei reguli e prinsă de testul ei', async () => {
  // P2-02: rezultatul scris doar din in_procesare → trecerea la om între citire și scriere pierde rezultatul
  await cuSursaModificata(ENTRY, [[".in('status', ['in_procesare', 'de_verificat'])", ".eq('status', 'in_procesare')"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { status: 'de_verificat', eroare: 'inchis' }); return gata('v1')() }))
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(post(20).status, 'de_verificat', 'mutantul pierde rezultatul clipului')
  })
  // P1-02: fără refuzul codului cunoscut → omul leagă alt clip peste al nostru
  await cuSursaModificata(ENTRY, [['if (codCunoscut != null && String(codCunoscut) !== fbId) {', 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(laOmCuCod(gata('4004')))
    await (await hm(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '5005', incercare: IB }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).fb_video_id, '5005', 'mutantul leagă alt clip peste codul cunoscut')
  })
  // P2-03: orice 200 tratat ca „se prelucrează” → clipul de la om se întoarce în bucla ceasului fără dovadă
  await cuSursaModificata(ENTRY, [["if (typeof vs !== 'string' || !STARI_CLIP.has(vs)) {", 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(laOmCuCod(() => ok({})))
    await (await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).status, 'in_procesare', 'mutantul inventează „se prelucrează”')
  })
  // P2-03: eroarea de scriere raportată ca „modificare concurentă”
  await cuSursaModificata(ENTRY, [["error ? 'eroare' : data?.length ? 'ok' : 'conflict'", "data?.length ? 'ok' : 'conflict'"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = inProcesare(VECHI_25H, gata('v1')); s.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
    assert.match(r.j.error, /s-a schimbat între timp/, 'mutantul spune „modificare concurentă” la o eroare de scriere')
  })
  // P2-01: selecția cron fără pragurile ceasului → clipurile vechi verificate de curând ocupă locurile din apel
  await cuSursaModificata(ENTRY, [['.or(`publicare_inceput_la.gt.${limitaDeasa},updated_at.lt.${limitaRara}`)', '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza()
    for (let i = 0; i < 20; i++) {
      s.tabele.marketing_postari.push({ ...baza0, id: 100 + i, tip: 'libera', site_id: null, titlu: 't', status: 'in_procesare', text_postare: 'x', poze: [], clip: CLIP,
        fb_video_id: `vv${i}`, fb_post_id: `vv${i}`, publicare_incercare: `i-${i}`, publicare_inceput_la: inUrma(26 * 3600e3), updated_at: inUrma(3600e3) })
    }
    s.extern = facebook({ 'GET *': inPrelucrare })
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'publica_programate' }, CRON)))
    assert.equal(r.j.verificate.length, 20, 'mutantul verifică clipurile vechi la fiecare tick')
  })
  // P2-01: încercările de peste 25 h (închise local de ceas) selectate în continuare
  await cuSursaModificata(ENTRY, [[".gt('publicare_inceput_la', limitaInchidere)", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza()
    s.tabele.marketing_postari.push({ ...baza0, id: 201, tip: 'santier', site_id: 7, status: 'in_publicare', text_postare: 'a', poze: ['r/1.jpg'], publicare_incercare: 'i-201', publicare_inceput_la: inUrma(26 * 3600e3) })
    pregateste(s)
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(post(201).status, 'de_verificat', 'mutantul ia și încercările de peste 25 h')
  })
  // de_verificat + cod cunoscut: fără întoarcerea în in_procesare → clipul confirmat de Facebook rămâne la om (cale de republicare)
  await cuSursaModificata(ENTRY, [["return dupaScriere(await casClip({ status: 'in_procesare', eroare: null }),", "if (false) return dupaScriere(await casClip({ status: 'in_procesare', eroare: null }),"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(laOmCuCod(inPrelucrare))
    await (await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).status, 'de_verificat', 'mutantul lasă clipul confirmat la om')
  })
  // P2-06: scrierea rezultatului fără codul clipului → un cod schimbat între timp e suprascris
  await cuSursaModificata(ENTRY, [[".eq('fb_video_id', String(ps.fb_video_id)).select('id'));", ".select('id'));"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(inProcesare(VECHI_25H, () => { Object.assign(post(20), { fb_video_id: 'v2', fb_post_id: 'v2' }); return gata('v1')() }))
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(post(20).status, 'publicata', 'mutantul scrie rezultatul clipului v1 peste codul v2')
  })
  // r5: rezultatul scrierii rotației ignorat → „ok” deși nimic nu s-a scris (ceasul îl cheamă la fiecare tick)
  await cuSursaModificata(ENTRY, [["if (wp !== 'ok') return wp === 'conflict' ? conflict : eroareScriere;", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = inProcesare(VECHI_25H); s.eroriScriere = { marketing_postari: 'statement timeout (proba)' }
    pregateste(s)
    const r = await corp(await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
    assert.equal(r.j.ok, true, 'mutantul spune „ok” deși rotația nu s-a scris')
  })
})
