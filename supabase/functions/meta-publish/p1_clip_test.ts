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
// 20270318a: încercările de clip „în prelucrare” care NU trebuie să atingă plafonul de 24 h pornesc acum o oră (ceasul real al testului)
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
  await cuSursaModificata(ENTRY, [["if (post.publicare_incercare !== incercareVazuta) return json(", "if (false) return json("], [".eq('publicare_incercare', incercareVazuta).select('id');", ".select('id');"]], async (u) => {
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
  Object.assign(s.tabele.marketing_postari[0], { status: 'in_publicare', publicare_incercare: 'i-3', publicare_inceput_la: '2020-01-01T00:00:00+00:00' })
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
  await cuSursaModificata(ENTRY, [["await cas('in_procesare', {});   // doar updated_at", '//']], async (u) => {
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

// ── 20270318a: plafonul de 24 h al verificării automate a unui clip ──
// Clipul 20 „în prelucrare”, cu încercarea pornită la `inceput`; Facebook răspunde la starea clipului cu `stareFb`.
const PESTE_PLAFON = new Date(Date.now() - 25 * 3600e3).toISOString()
const SUB_PLAFON = new Date(Date.now() - 23 * 3600e3).toISOString()
const inProcesare = (inceput: string, stareFb: Raspuns = () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } })) => {
  const s = baza()
  Object.assign(s.tabele.marketing_postari[1], { status: 'in_procesare', fb_video_id: 'v1', fb_post_id: 'v1', publicare_incercare: IB, publicare_inceput_la: inceput,
    publicat_de: 'u-apr', publicat_la: inceput, aprobat_de: null, aprobat_la: null })
  s.extern = facebook({ 'GET /v22.0/v1': stareFb })
  return s
}
Deno.test('plafon: cron, clip tot în prelucrare după 24 h → de_verificat cu mesaj pentru om, clipul NU se retrimite, codul clipului rămâne', async () => {
  const j = pregateste(inProcesare(PESTE_PLAFON))
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.status, 200, JSON.stringify(r.j))
  assert.deepEqual(r.j.verificate.map((v: any) => [v.id, v.stare]), [[20, 'de_verificat']])
  const p = post(20)
  assert.equal(p.status, 'de_verificat'); assert.equal(p.fb_video_id, 'v1'); assert.equal(p.publicare_incercare, IB)
  assert.match(p.eroare, /după 24 de ore/); assert.match(p.eroare, /NU se retrimite/); assert.match(p.eroare, /Facebook încă îl prelucrează/)
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
  // scrierea e condiționată de starea și încercarea citite (CAS)
  const w = j.scrieri.find((x) => x.tabel === 'marketing_postari' && x.corp?.status === 'de_verificat')!
  assert.equal(new URL(w.url).searchParams.get('status'), 'eq.in_procesare'); assert.equal(new URL(w.url).searchParams.get('publicare_incercare'), `eq.${IB}`)
  // tick-ul următor: nimic de verificat (ceasul din bază nici nu mai cheamă funcția pentru el)
  const r2 = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.deepEqual(r2.j.verificate, [])
})
Deno.test('plafon: starea clipului nu se poate citi deloc după 24 h → tot la om (motivul spus), nu rămâne în bucla ceasului', async () => {
  pregateste(inProcesare(PESTE_PLAFON, timeout))
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, CRON)))
  assert.equal(r.j.verificate[0].stare, 'de_verificat', JSON.stringify(r.j))
  assert.equal(post(20).status, 'de_verificat'); assert.match(post(20).eroare, /nu a putut fi citită/)
  // sub plafon, aceeași eroare de citire NU schimbă starea (se reîncearcă la tick-ul următor)
  pregateste(inProcesare(SUB_PLAFON, timeout))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'in_procesare'); assert.equal(post(20).eroare, null)
})
Deno.test('plafon: clipul gata (chiar după 24 h) → publicata; eroarea de prelucrare → eroare; sub plafon, în prelucrare → rămâne', async () => {
  pregateste(inProcesare(PESTE_PLAFON, () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: '/pg/videos/v1/' })))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'publicata'); assert.equal(post(20).fb_permalink, 'https://www.facebook.com/pg/videos/v1/')
  pregateste(inProcesare(PESTE_PLAFON, () => ok({ status: { video_status: 'error', processing_phase: { error: { message: 'codec' } } } })))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'eroare'); assert.match(post(20).eroare, /codec/)
  pregateste(inProcesare(SUB_PLAFON))
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'in_procesare'); assert.equal(post(20).status, 'in_procesare')
})
Deno.test('plafon: și butonul „Verifică acum” aplică plafonul (aceeași regulă ca ceasul); data de început lipsă = peste plafon', async () => {
  pregateste(inProcesare(PESTE_PLAFON))
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat'); assert.match(r.j.error, /după 24 de ore/); assert.equal(post(20).status, 'de_verificat')
  pregateste(inProcesare('nu-e-data'))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat')
})
Deno.test('plafon: „confirma” pe clipul găsit, tot în prelucrare după 24 h → 409, nimic scris (nu se întoarce în bucla ceasului)', async () => {
  const s = inProcesare(PESTE_PLAFON)
  Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'dupa plafon', fb_video_id: '4004', fb_post_id: '4004' })
  s.extern = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: 'Sarbatori fericite!', created_time: oraGraph(PESTE_PLAFON, 5000), permalink_url: '/pg/videos/4004/' }] }),
    'GET /v22.0/4004': () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } }),
  })
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r.status, 409, JSON.stringify(r.j)); assert.match(r.j.error, /după 24 de ore/)
  assert.equal(post(20).status, 'de_verificat'); assert.equal(j.scrieri.filter((x) => x.tabel === 'marketing_postari').length, 0)
  // același clip, gata între timp → se leagă (publicata)
  const s2 = inProcesare(PESTE_PLAFON)
  Object.assign(s2.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'dupa plafon', fb_video_id: '4004', fb_post_id: '4004' })
  s2.extern = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: 'Sarbatori fericite!', created_time: oraGraph(PESTE_PLAFON, 5000), permalink_url: '/pg/videos/4004/' }] }),
    'GET /v22.0/4004': () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: '/pg/videos/4004/' }),
  })
  pregateste(s2)
  const r2 = await corp(await h(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr'))))
  assert.equal(r2.j.stare, 'publicata', JSON.stringify(r2.j)); assert.equal(post(20).status, 'publicata')
})
// r1 Jakarinos P2: clipul oprit la plafon (codul NOSTRU 4004 rămâne pe rând), descrierea schimbată apoi pe Facebook (nu mai e candidat)
const clipPlafon = (stare4004: Raspuns, descriere = 'Text schimbat pe Facebook') => {
  const s = inProcesare(PESTE_PLAFON)
  Object.assign(s.tabele.marketing_postari[1], { fb_video_id: '4004', fb_post_id: '4004' })
  s.extern = facebook({
    'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: descriere, created_time: oraGraph(PESTE_PLAFON, 5000), permalink_url: '/pg/videos/4004/' }] }),
    'GET /v22.0/4004': stare4004,
  })
  return s
}
const inPrelucrare = () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } })
const gata4004 = () => ok({ status: { video_status: 'ready', publishing_phase: { status: 'complete' } }, permalink_url: '/pg/videos/4004/' })
Deno.test('plafon → descriere modificată pe Facebook → clip gata → „Verifică acum” îl recuperează după codul lui (CAS pe stare + încercare)', async () => {
  // 1. ceasul: tot în prelucrare după 24 h → la om
  let faza: () => Response = inPrelucrare
  const j = pregateste(clipPlafon(() => faza()))
  await (await h(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
  assert.equal(post(20).status, 'de_verificat'); assert.equal(post(20).fb_video_id, '4004')
  // 2. clipul devine gata; descrierea de pe Facebook nu mai e cea din ERP (căutarea după text nu l-ar găsi)
  faza = gata4004
  const inainte = j.scrieri.length
  const r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'publicata', JSON.stringify(r.j)); assert.equal(r.j.permalink, 'https://www.facebook.com/pg/videos/4004/')
  const p = post(20)
  assert.equal(p.status, 'publicata'); assert.equal(p.eroare, null); assert.equal(p.fb_video_id, '4004'); assert.equal(p.fb_permalink, 'https://www.facebook.com/pg/videos/4004/')
  const w = j.scrieri.slice(inainte).filter((x) => x.tabel === 'marketing_postari')
  assert.equal(w.length, 1)
  assert.equal(new URL(w[0].url).searchParams.get('status'), 'eq.de_verificat'); assert.equal(new URL(w[0].url).searchParams.get('publicare_incercare'), `eq.${IB}`)
  assert.equal(j.extern.filter((e) => e.metoda === 'POST').length, 0)
})
Deno.test('plafon, apoi „Verifică acum”: tot în prelucrare / necitibil → rămâne de_verificat (spus omului); eroare la Facebook → eroare', async () => {
  const deVerif = (st: Raspuns) => { const s = clipPlafon(st); Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'dupa plafon' }); return s }
  let j = pregateste(deVerif(inPrelucrare))
  let r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat'); assert.match(r.j.mesaj, /încă în prelucrare/); assert.equal(post(20).status, 'de_verificat')
  assert.equal(j.scrieri.filter((x) => x.tabel === 'marketing_postari').length, 0)
  j = pregateste(deVerif(timeout))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'de_verificat', JSON.stringify(r.j)); assert.match(r.j.mesaj, /nu a putut fi citită/); assert.equal(post(20).status, 'de_verificat')
  assert.equal(j.scrieri.filter((x) => x.tabel === 'marketing_postari').length, 0)
  pregateste(deVerif(() => ok({ status: { video_status: 'error', processing_phase: { error: { message: 'codec' } } } })))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.equal(r.j.stare, 'eroare'); assert.equal(post(20).status, 'eroare'); assert.match(post(20).eroare, /codec/)
  // o încercare nouă pornește chiar cât se citește starea clipului (după citirea rândului) → CAS-ul nu prinde rândul, nimic schimbat
  pregateste(deVerif(() => { Object.assign(post(20), { status: 'in_publicare', publicare_incercare: IB2 }); return gata4004() }))
  r = await corp(await h(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr'))))
  assert.match(r.j.error, /s-a schimbat între timp/, JSON.stringify(r.j))
  assert.equal(post(20).status, 'in_publicare'); assert.equal(post(20).publicare_incercare, IB2); assert.equal(post(20).fb_permalink ?? null, null)
})
Deno.test('mutant 20270318a r2: fără citirea directă a clipului oprit la plafon → clipul gata, cu descrierea schimbată, nu se mai recuperează', async () => {
  await cuSursaModificata(ENTRY, [["if (ps.fb_video_id != null && ID_GRAPH.test(String(ps.fb_video_id))) {", 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = clipPlafon(gata4004)
    Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'dupa plafon' })
    pregateste(s)
    await (await hm(cerere({ actiune: 'verifica', postare_id: 20 }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).status, 'de_verificat', 'mutantul nu mai recuperează clipul')
  })
})
Deno.test('mutanți 20270318a: fără plafon (în prelucrare și la eroare de citire) / fără plafon la confirmare', async () => {
  await cuSursaModificata(ENTRY, [["if (procesareExpirata(ps.publicare_inceput_la, Date.now())) return await laOmDupaPlafon('Facebook încă îl prelucrează');", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(inProcesare(PESTE_PLAFON))
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(post(20).status, 'in_procesare', 'mutantul ține clipul în verificarea automată la nesfârșit')
  })
  await cuSursaModificata(ENTRY, [["if (stare === 'in_procesare' && procesareExpirata(ps.publicare_inceput_la, Date.now())) {", 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(inProcesare(PESTE_PLAFON, timeout))
    await (await hm(cerere({ actiune: 'publica_programate' }, CRON))).body?.cancel()
    assert.equal(post(20).status, 'in_procesare', 'mutantul lasă clipul necitibil în bucla ceasului')
  })
  await cuSursaModificata(ENTRY, [["if (stare === 'in_procesare' && procesareExpirata(post.publicare_inceput_la, Date.now())) {", 'if (false) {']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = inProcesare(PESTE_PLAFON)
    Object.assign(s.tabele.marketing_postari[1], { status: 'de_verificat', eroare: 'dupa plafon', fb_video_id: '4004', fb_post_id: '4004' })
    s.extern = facebook({
      'GET /v22.0/pg/videos': () => ok({ data: [{ id: '4004', description: 'Sarbatori fericite!', created_time: oraGraph(PESTE_PLAFON, 5000), permalink_url: '/pg/videos/4004/' }] }),
      'GET /v22.0/4004': () => ok({ status: { video_status: 'processing', publishing_phase: { status: 'not_started' } } }),
    })
    pregateste(s)
    await (await hm(cerere({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: IB }, bearer('tok-apr')))).body?.cancel()
    assert.equal(post(20).status, 'in_procesare', 'mutantul întoarce clipul expirat în bucla ceasului')
  })
})
