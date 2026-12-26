// F01 (audit edge 09.12.2026): entrypoint-ul REAL meta-publish/index.ts, cu baza și lumea externă simulate (_test/edgeHarness.ts).
// Se verifică: poarta înaintea oricărei ramuri (fără token Meta, fără AI, fără scriere la refuz), generarea doar pe ciornă / eroare,
// scrierea condiționată (o aprobare venită în timpul apelului AI nu e suprascrisă) și golirea aprobării la schimbarea textului.
import { strict as assert } from 'node:assert'
import { bearer, cerere, cuSursaModificata, incarcaEntrypoint, pregateste, tabele, type Stare } from '../_test/edgeHarness.ts'
// import doar de tip: `deno test` verifică tipurile entrypoint-ului (importul real e dinamic, mai jos)
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY, { ANTHROPIC_API_KEY: 'cheie-ai-test' })

const UTIL = { 'tok-owner': 'u-owner', 'tok-editor': 'u-editor', 'tok-viewer': 'u-viewer', 'tok-strain': 'u-strain', 'tok-apr-viewer': 'u-apr-viewer', 'tok-apr-editor': 'u-apr-editor' }
const T0 = '2026-12-01T10:00:00+00:00'
const baza = (o: Partial<Stare> = {}): Stare => ({
  utilizatori: UTIL,
  tabele: {
    profiles: Object.values(UTIL).map((id) => ({ id, name: id, is_owner: id === 'u-owner' })),
    marketing_aprobatori: [{ profile_id: 'u-apr-viewer' }, { profile_id: 'u-apr-editor' }],
    user_module_access: [
      { profile_id: 'u-editor', module: 'marketing', access_level: 'editor' },
      { profile_id: 'u-viewer', module: 'marketing', access_level: 'viewer' },
      { profile_id: 'u-apr-viewer', module: 'marketing', access_level: 'viewer' },
      { profile_id: 'u-apr-editor', module: 'marketing', access_level: 'editor' },
      { profile_id: 'u-strain', module: 'logistica', access_level: 'admin' },
    ],
    marketing_postari: [
      { id: 1, site_id: 7, status: 'ciorna', text_postare: 'vechi', raport_ids: [], poze: [], updated_at: T0, aprobat_de: null, aprobat_la: null },
      { id: 2, site_id: 7, status: 'aprobata', text_postare: 'aprobat de om', raport_ids: [], poze: [], updated_at: T0, aprobat_de: 'u-apr-editor', aprobat_la: T0, programat_la: '2026-12-10T08:00:00+00:00' },
      { id: 3, site_id: 7, status: 'eroare', text_postare: 'cu eroare', raport_ids: [], poze: [], updated_at: T0, aprobat_de: 'u-apr-editor', aprobat_la: T0 },
    ],
    sites: [{ id: 7, name: 'Santier test' }],
    marketing_santiere: [{ site_id: 7, postabil: true, descriere_publica: 'retea gaze' }],
    rapoarte_zilnice: [],
  },
  rpc: {
    marketing_cron_secret: (_a, c) => (c.service ? 'secret-cron-test' : null),
    marketing_meta_token: (_a, c) => (c.service ? 'meta-token-test' : null),
    // 20270315a: reverificarea aprobatorului la publicare (aceeași regulă ca acces.ts: owner sau aprobator cu drept de editare)
    fn_marketing_poate_aproba: (a) => ['u-owner', 'u-apr-editor'].includes(a.p_uid),
    fn_marketing_media_lipsa: () => null,
  },
  extern: (url) => {
    if (url.hostname === 'api.anthropic.com') return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Text nou generat' }] }), { status: 200 })
    if (url.hostname === 'graph.facebook.com') return new Response(JSON.stringify({ data: [{ id: 'pg', name: 'Pagina', link: 'https://fb.test/pg', access_token: 'page-tok' }] }), { status: 200 })
    return null
  },
  ...o,
})
const corp = async (r: Response) => ({ status: r.status, j: await r.json() })
const post = (id: number) => tabele().marketing_postari.find((p) => p.id === id)!
const ai = (j: { extern: { url: string }[] }) => j.extern.filter((e) => e.url.startsWith('https://api.anthropic.com')).length
const scrieriPostari = (j: { scrieri: { tabel: string }[] }) => j.scrieri.filter((s) => s.tabel === 'marketing_postari').length

Deno.test('fără JWT / cu cheia anon (nu e utilizator) → 401, nimic citit din Vault', async () => {
  for (const ant of [{}, bearer('cheie-anon-test')]) {
    const j = pregateste(baza())
    const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, ant)))
    assert.equal(r.status, 401)
    assert.equal(j.rpc.some((x) => x.nume === 'marketing_meta_token'), false)
    assert.equal(ai(j), 0)
  }
})

Deno.test('cont fără modul Marketing: refuz pe status / analiza / genereaza / publica, ÎNAINTE de tokenul Meta, AI sau scriere', async () => {
  for (const actiune of ['status', 'analiza', 'genereaza', 'publica']) {
    const j = pregateste(baza())
    const r = await corp(await h(cerere({ actiune, postare_id: 1 }, bearer('tok-strain'))))
    assert.equal(r.status, 403, actiune)
    assert.equal(j.rpc.some((x) => x.nume === 'marketing_meta_token'), false, actiune)
    assert.equal(j.extern.length, 0, actiune)
    assert.equal(scrieriPostari(j), 0, actiune)
    assert.equal(j.citiri.some((c) => c.tabel === 'marketing_postari'), false, actiune)
  }
})

Deno.test('viewer: status permis, genereaza refuzat (fără AI, text neschimbat)', async () => {
  let j = pregateste(baza())
  assert.equal((await corp(await h(cerere({ actiune: 'status' }, bearer('tok-viewer'))))).status, 200)
  j = pregateste(baza())
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-viewer'))))
  assert.equal(r.status, 403)
  assert.equal(ai(j), 0); assert.equal(post(1).text_postare, 'vechi')
})

Deno.test('eroare la citirea drepturilor → 403 (fail closed), fără AI', async () => {
  const j = pregateste(baza({ eroriTabel: { user_module_access: 'cădere' } }))
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 403); assert.equal(ai(j), 0)
})

Deno.test('secretul cron autorizează DOAR publica_programate (nu genereaza / publica / status)', async () => {
  for (const actiune of ['genereaza', 'publica', 'status', 'analiza']) {
    const j = pregateste(baza())
    const r = await corp(await h(cerere({ actiune, postare_id: 1 }, { 'x-marketing-secret': 'secret-cron-test' })))
    assert.equal(r.status, 403, actiune); assert.equal(ai(j), 0, actiune); assert.equal(scrieriPostari(j), 0, actiune)
  }
  pregateste(baza())
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, { 'x-marketing-secret': 'secret-cron-test' })))
  assert.equal(r.status, 200)
})

Deno.test('editor pe postare APROBATĂ: 409, fără AI, textul și aprobarea rămân', async () => {
  const j = pregateste(baza())
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 2 }, bearer('tok-editor'))))
  assert.equal(r.status, 409)
  assert.equal(ai(j), 0); assert.equal(scrieriPostari(j), 0)
  assert.equal(post(2).text_postare, 'aprobat de om'); assert.equal(post(2).status, 'aprobata')
})

Deno.test('editor pe ciornă: AI + scriere condiționată; pe eroare: aprobarea veche se golește', async () => {
  let j = pregateste(baza())
  let r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 200); assert.equal(ai(j), 2)   // textul postării + textul de distribuire
  assert.equal(post(1).text_postare, 'Text nou generat'); assert.equal(post(1).status, 'ciorna')
  const w = j.scrieri.find((s) => s.tabel === 'marketing_postari')!
  const q = new URL(w.url).searchParams
  assert.equal(q.get('status'), 'in.(ciorna,eroare)'); assert.equal(q.get('updated_at'), `eq.${T0}`)

  j = pregateste(baza())
  r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 3 }, bearer('tok-editor'))))
  assert.equal(r.status, 200)
  assert.equal(post(3).aprobat_de, null); assert.equal(post(3).aprobat_la, null); assert.equal(post(3).text_postare, 'Text nou generat')
})

Deno.test('aprobare venită ÎN TIMPUL apelului AI: 409, textul aprobat nu e suprascris', async () => {
  const s = baza()
  const ext = s.extern!
  s.extern = (url, init) => {
    if (url.hostname === 'api.anthropic.com' && post(1).status === 'ciorna') {
      Object.assign(post(1), { status: 'aprobata', aprobat_de: 'u-apr-editor', updated_at: '2026-12-01T10:05:00+00:00' })
    }
    return ext(url, init)
  }
  pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 409)
  assert.equal(post(1).text_postare, 'vechi'); assert.equal(post(1).status, 'aprobata'); assert.equal(post(1).aprobat_de, 'u-apr-editor')
})

// r1 P2-1 (Jakarinos): fiecare condiție a CAS-ului dovedită separat, plus updated_at NULL și programarea golită
const cuSchimbareInAi = (s: Stare, patch: Record<string, unknown>, id = 1) => {
  const ext = s.extern!
  s.extern = (url, init) => { if (url.hostname === 'api.anthropic.com') Object.assign(post(id), patch); return ext(url, init) }
  return s
}
Deno.test('CAS: editare concurentă cu status încă ciornă (doar updated_at schimbat) → 409, editarea celuilalt rămâne', async () => {
  pregateste(cuSchimbareInAi(baza(), { text_postare: 'editat de coleg', updated_at: '2026-12-01T10:07:00+00:00' }))
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 409); assert.equal(post(1).text_postare, 'editat de coleg')
})
Deno.test('CAS: status schimbat cu același updated_at → 409 (condiția pe status lucrează singură)', async () => {
  pregateste(cuSchimbareInAi(baza(), { status: 'aprobata' }))
  const r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 409); assert.equal(post(1).text_postare, 'vechi')
})
Deno.test('CAS: updated_at NULL — generarea merge (IS NULL), iar o scriere concurentă care îl completează dă 409', async () => {
  let s = baza(); s.tabele.marketing_postari[0].updated_at = null
  let j = pregateste(s)
  let r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 200); assert.equal(post(1).text_postare, 'Text nou generat')
  assert.equal(new URL(j.scrieri.find((x) => x.tabel === 'marketing_postari')!.url).searchParams.get('updated_at'), 'is.null')
  s = baza(); s.tabele.marketing_postari[0].updated_at = null
  j = pregateste(cuSchimbareInAi(s, { text_postare: 'editat', updated_at: '2026-12-01T10:07:00+00:00' }))
  r = await corp(await h(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))))
  assert.equal(r.status, 409); assert.equal(post(1).text_postare, 'editat')
})
Deno.test('textul nou golește și o programare efectiv nenulă rămasă pe o postare în eroare', async () => {
  const s = baza(); Object.assign(s.tabele.marketing_postari[2], { programat_la: '2026-12-10T08:00:00+00:00' })
  pregateste(s)
  assert.equal((await corp(await h(cerere({ actiune: 'genereaza', postare_id: 3 }, bearer('tok-editor'))))).status, 200)
  assert.equal(post(3).programat_la, null); assert.equal(post(3).aprobat_de, null)
})
Deno.test('secret cron greșit → 401, fără token Meta și fără citiri de postări', async () => {
  const j = pregateste(baza())
  const r = await corp(await h(cerere({ actiune: 'publica_programate' }, { 'x-marketing-secret': 'gresit' })))
  assert.equal(r.status, 401)
  assert.equal(j.rpc.some((x) => x.nume === 'marketing_meta_token'), false)
  assert.equal(j.citiri.some((c) => c.tabel === 'marketing_postari'), false)
})

Deno.test('publica: aprobator doar viewer → 403; editor neaprobator → 403 (fără Graph)', async () => {
  for (const t of ['tok-apr-viewer', 'tok-editor']) {
    const j = pregateste(baza())
    const r = await corp(await h(cerere({ actiune: 'publica', postare_id: 2 }, bearer(t))))
    assert.equal(r.status, 403, t); assert.equal(j.extern.length, 0, t)
  }
})

Deno.test('publica: aprobator cu drept de editare → publică postarea aprobată (calea permisă)', async () => {
  const s = baza()
  s.extern = (url) => {
    if (url.hostname !== 'graph.facebook.com') return null
    if (url.pathname.endsWith('/me/accounts')) return new Response(JSON.stringify({ data: [{ id: 'pg', name: 'Pagina', access_token: 'page-tok' }] }))
    if (url.pathname.endsWith('/pg/feed')) return new Response(JSON.stringify({ id: 'pg_123' }))
    return new Response(JSON.stringify({ permalink_url: 'https://fb.test/p/123' }))
  }
  const j = pregateste(s)
  const r = await corp(await h(cerere({ actiune: 'publica', postare_id: 2 }, bearer('tok-apr-editor'))))
  assert.equal(r.status, 200, JSON.stringify(r.j))
  assert.equal(post(2).status, 'publicata'); assert.equal(post(2).publicat_de, 'u-apr-editor')
  const feed = j.extern.find((e) => e.url.includes('/pg/feed'))!
  assert.equal(new URLSearchParams(feed.corp).get('message'), 'aprobat de om')
})

// Mutanți: dacă poarta e scoasă / mutată după ramuri, testele de mai sus trebuie să pice. Rulează handler-ul modificat.
Deno.test('mutanți: fără verdict sau fără CAS → contul străin / aprobarea concurentă trec (testele ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['if (!verdict.ok) return json({ error: verdict.error }, verdict.status);', '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const j = pregateste(baza())
    const r = await hm(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-strain')))
    await r.body?.cancel()
    assert.notEqual(r.status, 403); assert.ok(ai(j) > 0, 'mutantul fără poartă ajunge la AI')
  })
  await cuSursaModificata(ENTRY, [[".eq('id', post.id).in('status', [...STARI_EDITABILE]);", ".eq('id', post.id);"], ["upd = post.updated_at == null ? upd.is('updated_at', null) : upd.eq('updated_at', post.updated_at);", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    const s = baza(); const ext = s.extern!
    s.extern = (url, init) => { if (url.hostname === 'api.anthropic.com') Object.assign(post(1), { status: 'aprobata', updated_at: 'x' }); return ext(url, init) }
    pregateste(s)
    const r = await hm(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor')))
    await r.body?.cancel()
    assert.equal(r.status, 200); assert.equal(post(1).text_postare, 'Text nou generat', 'mutantul fără CAS suprascrie textul aprobat')
  })
})

Deno.test('mutanți separați: fără condiția pe status / fără condiția pe updated_at → cazul ei trece (testul ei ar pica)', async () => {
  // doar status scos: schimbarea de status cu același updated_at nu mai e prinsă
  await cuSursaModificata(ENTRY, [[".eq('id', post.id).in('status', [...STARI_EDITABILE]);", ".eq('id', post.id);"]], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(cuSchimbareInAi(baza(), { status: 'aprobata' }))
    const r = await hm(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))); await r.body?.cancel()
    assert.equal(r.status, 200); assert.equal(post(1).text_postare, 'Text nou generat')
  })
  // doar updated_at scos: editarea concurentă cu status încă ciornă nu mai e prinsă
  await cuSursaModificata(ENTRY, [["upd = post.updated_at == null ? upd.is('updated_at', null) : upd.eq('updated_at', post.updated_at);", '']], async (u) => {
    const hm = await incarcaEntrypoint(u, { ANTHROPIC_API_KEY: 'cheie-ai-test' })
    pregateste(cuSchimbareInAi(baza(), { text_postare: 'editat de coleg', updated_at: '2026-12-01T10:07:00+00:00' }))
    const r = await hm(cerere({ actiune: 'genereaza', postare_id: 1 }, bearer('tok-editor'))); await r.body?.cancel()
    assert.equal(r.status, 200); assert.equal(post(1).text_postare, 'Text nou generat')
  })
})
