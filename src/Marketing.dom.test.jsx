// Marketing: ecranul REAL în jsdom, cu un client Supabase FALS (tabele în memorie, funcția meta-publish simulată, Storage simulat pentru
// urcarea cu reluare). Fără rețea, date inventate. Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
vi.mock('./lib/supabase.js', () => ({ supabase: {} }))
import './chat/domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'
import { supabase } from './lib/supabase.js'
import Marketing from './Marketing.jsx'
import { aplicaTema } from './marketing/marketingTema.js'

const T0 = '2026-12-20T10:00:00.123456+00:00'
const ORIGINE = 'https://proiect.supabase.co'
const enc = (s) => new TextEncoder().encode(s)
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const lipeste = (...p) => { const t = p.reduce((a, x) => a + x.length, 0); const o = new Uint8Array(t); let i = 0; for (const x of p) { o.set(x, i); i += x.length } return o }
const cutie = (tip, ...c) => { const x = lipeste(...c); return lipeste(new Uint8Array(be32(8 + x.length)), enc(tip), x) }
const zero = (n) => new Uint8Array(n)
const pista = (fel, cod) => cutie('trak', cutie('mdia', cutie('hdlr', zero(8), enc(fel), zero(12)), cutie('minf', cutie('stbl', cutie('stsd', zero(4), new Uint8Array(be32(1)), cutie(cod, zero(78)))))))
const mp4 = (marca = 'isom') => lipeste(cutie('ftyp', enc(marca), zero(4), enc('isomavc1')),
  cutie('moov', cutie('mvhd', zero(12), new Uint8Array(be32(1000)), new Uint8Array(be32(42000)), zero(80)), pista('vide', 'avc1'), pista('soun', 'mp4a')), cutie('mdat', zero(32)))
const JPG = lipeste(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]), zero(60))
const fisier = (b, nume, type = '') => new File([b], nume, { type, lastModified: 1700000000000 })

const pS = { id: 10, tip: 'santier', site_id: 7, status: 'ciorna', text_postare: 'Text din șantier', poze: ['r/1.jpg'], etapa: 'executie', updated_at: T0, created_at: T0, creat_de: 'u-apr' }
const pL = (o = {}) => ({ id: 20, tip: 'libera', site_id: null, titlu: 'Crăciun', status: 'ciorna', text_postare: 'Sărbători fericite!', poze: [], clip: null, clip_durata_sec: null, updated_at: T0, created_at: T0, creat_de: 'u-apr', ...o })

// ── clientul fals ──
let B   // starea bazei false + jurnalul
function pregateste({ postari = [pS], disponibil = true, nivel = 'editor', aprobator = true, owner = false, invoke = {}, conflictUpdate = null } = {}) {
  B = {
    tabele: {
      profiles: [{ id: 'u-apr', name: 'APROBATOR TEST', is_owner: owner }],
      user_module_access: nivel ? [{ profile_id: 'u-apr', module: 'marketing', access_level: nivel }] : [],
      marketing_aprobatori: aprobator ? [{ profile_id: 'u-apr' }] : [],
      sites: [{ id: 7, name: 'Șantier test', active: true }],
      marketing_santiere: [{ site_id: 7, postabil: true, descriere_publica: 'rețea test' }],
      marketing_postari: postari.map((p) => ({ ...p })),
      rapoarte_zilnice: [{ id: 1, site_id: 7, data: '2026-12-19', sef_santier: 'Șef', lucrari_efectuate: 'săpătură', poze: ['r/9.jpg'] }],
    },
    scrieri: [], invocari: [], semnate: [], urcari: new Map(), patch: [], nId: 100,
  }
  const potriveste = (r, f) => f.every(([op, c, v]) => (op === 'eq' ? String(r[c]) === String(v) : op === 'is' ? r[c] == null : op === 'gte' ? r[c] >= v : op === 'in' ? v.includes(r[c]) : true))
  const from = (tabel) => {
    const q = { tabel, op: 'select', f: [], payload: null, cols: '*', unic: null, cuSelect: false }
    const b = {
      select(c) { if (q.op === 'select') q.cols = c || '*'; else q.cuSelect = true; return b },
      eq(c, v) { q.f.push(['eq', c, v]); return b }, is(c, v) { q.f.push(['is', c, v]); return b }, gte(c, v) { q.f.push(['gte', c, v]); return b }, in(c, v) { q.f.push(['in', c, v]); return b },
      order() { return b }, limit() { return b },
      maybeSingle() { q.unic = 'maybe'; return b }, single() { q.unic = 'single'; return b },
      insert(p) { q.op = 'insert'; q.payload = p; return b }, update(p) { q.op = 'update'; q.payload = p; return b }, upsert(p, o) { q.op = 'upsert'; q.payload = p; q.o = o; return b },
      then(ok, ko) { return Promise.resolve().then(() => executa(q)).then(ok, ko) },
    }
    return b
  }
  const executa = (q) => {
    const rows = B.tabele[q.tabel] || []
    if (q.op === 'select') {
      if (!disponibil && q.tabel === 'marketing_postari' && /\btip\b/.test(q.cols)) return { data: null, error: { message: 'column marketing_postari.tip does not exist', code: '42703' } }
      const r = rows.filter((x) => potriveste(x, q.f))
      return { data: q.unic ? (r[0] ?? null) : r, error: null }
    }
    B.scrieri.push({ tabel: q.tabel, op: q.op, payload: q.payload, f: q.f })
    if (q.op === 'insert') { const r = { id: ++B.nId, status: 'ciorna', updated_at: T0, created_at: T0, ...q.payload }; rows.push(r); return { data: q.unic ? { id: r.id } : [r], error: null } }
    if (q.op === 'upsert') return { data: null, error: null }
    // update
    if (conflictUpdate) { const e = conflictUpdate(q); if (e) return e }
    const tinte = rows.filter((x) => potriveste(x, q.f))
    tinte.forEach((x) => Object.assign(x, q.payload))
    return { data: q.cuSelect ? tinte.map((x) => ({ id: x.id })) : null, error: null }
  }
  Object.assign(supabase, {
    supabaseUrl: ORIGINE, supabaseKey: 'anon-test',
    auth: { getUser: async () => ({ data: { user: { id: 'u-apr' } } }), getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    from,
    storage: { from: (bucket) => ({ createSignedUrls: async (paths) => { B.semnate.push([bucket, ...paths]); return { data: paths.map((p) => ({ path: p, signedUrl: `${ORIGINE}/semnat/${bucket}/${p}` })) } } }) },
    functions: { invoke: async (nume, { body }) => {
      B.invocari.push(body)
      const h = invoke[body.actiune]
      if (h) return h(body)
      if (body.actiune === 'status') return { data: { pagina: { name: 'Pagina test' }, user: 'APROBATOR TEST' }, error: null }
      return { data: { ok: true }, error: null }
    } },
  })
  // Storage: urcarea cu reluare (protocolul tus) — PATCH-ul poate fi ținut în loc (oprire / reluare)
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url)
    if (init.signal?.aborted) throw new DOMException('oprit', 'AbortError')
    if (u.origin !== ORIGINE) throw new Error('cerere neașteptată: ' + url)
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]))
    if (init.method === 'POST') {
      const meta = Object.fromEntries(h['upload-metadata'].split(',').map((x) => { const [k, v] = x.split(' '); return [k, atob(v)] }))
      const id = `u${B.urcari.size + 1}`; B.urcari.set(id, { meta, total: Number(h['upload-length']), n: 0 })
      return new Response(null, { status: 201, headers: { location: `${ORIGINE}/storage/v1/upload/resumable/${id}` } })
    }
    const x = B.urcari.get(u.pathname.split('/').pop())
    if (!x) return new Response(null, { status: 404 })
    if (init.method === 'HEAD') return new Response(null, { status: 200, headers: { 'upload-offset': String(x.n) } })
    B.patch.push(Number(h['upload-offset']))
    if (B.tine) {
      await new Promise((res, rej) => { B.elibereaza = res; init.signal?.addEventListener('abort', () => rej(new DOMException('oprit', 'AbortError'))) })
    }
    const b = new Uint8Array(await init.body.arrayBuffer()); x.n += b.length
    return new Response(null, { status: 204, headers: { 'upload-offset': String(x.n) } })
  }
}
const stocare = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size }, m } }
let fetchVechi, lsVechi, confirmari
beforeEach(() => { fetchVechi = globalThis.fetch; lsVechi = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); Object.defineProperty(globalThis, 'localStorage', { value: stocare(), configurable: true, writable: true }); confirmari = [] })
afterEach(() => { curataTot(); globalThis.fetch = fetchVechi; if (lsVechi) Object.defineProperty(globalThis, 'localStorage', lsVechi); else delete globalThis.localStorage; aplicaTema('intunecata') })
async function deschide(opt) {
  pregateste(opt)
  const m = await monteaza(<MemoryRouter><Marketing /></MemoryRouter>)
  m.j.window.confirm = (t) => { confirmari.push(t); return opt?.confirm !== false }
  await m.pana(() => m.text().includes('Marketing') && !m.text().includes('Se încarcă'))
  return m
}
const scrieriPostari = (op) => B.scrieri.filter((s) => s.tabel === 'marketing_postari' && (!op || s.op === op))
const intrare = (m, et) => m.d.querySelector(`[aria-label="${et}"]`)

domObligatoriu('Marketing › ecran (postări libere, clip, publicare o singură dată)', () => {
  it('fără regulile noi din bază: „Liberă” e indisponibilă deocamdată; „Din șantier” merge ca înainte (inserarea cu etapa)', async () => {
    const m = await deschide({ disponibil: false })
    await m.apasa(m.buton('＋ Postare nouă'))
    await m.pana(() => m.text().includes('Indisponibil deocamdată'))
    expect(m.buton('Liberă').disabled).toBe(true)
    await m.apasa(m.buton('Din șantier'))
    await m.pana(() => m.text().includes('Ciornă nouă'))
    await m.apasa(m.d.querySelector('img[src*="r/9.jpg"]').parentElement)
    await m.apasa(m.buton('Creează goală'))
    await m.pana(() => scrieriPostari('insert').length === 1)
    expect(scrieriPostari('insert')[0].payload).toMatchObject({ site_id: 7, poze: ['r/9.jpg'], raport_ids: [1], etapa: 'executie', text_postare: '' })
  })

  it('postare liberă fără fișiere: inserarea are tip, titlu, fără șantier și fără etapă; Aprobă e oprit până apar poze / clip', async () => {
    const m = await deschide({ postari: [] })
    await m.apasa(m.buton('＋ Postare nouă'))
    await m.pana(() => !m.buton('Liberă').disabled)
    await m.apasa(m.buton('Liberă'))
    await m.scrie(intrare(m, 'Titlu'), 'Felicitare de Crăciun')
    await m.scrie(intrare(m, 'Textul postării'), 'Sărbători fericite!')
    await m.apasa(m.buton('Creează (textul îl scriu eu)'))
    await m.pana(() => scrieriPostari('insert').length === 1 && m.text().includes('Postarea nu are încă poze sau clip'))
    const p = scrieriPostari('insert')[0].payload
    expect(p).toMatchObject({ tip: 'libera', site_id: null, titlu: 'Felicitare de Crăciun', text_postare: 'Sărbători fericite!', poze: [], raport_ids: [] })
    expect('etapa' in p).toBe(false)
    expect(m.buton('Aprobă').disabled).toBe(true)
  })

  it('cu text AI: fără indicații nu pleacă nimic; cu indicații funcția primește DOAR indicațiile (fără fișiere)', async () => {
    const m = await deschide({ postari: [] })
    await m.apasa(m.buton('＋ Postare nouă')); await m.pana(() => !m.buton('Liberă').disabled); await m.apasa(m.buton('Liberă'))
    await m.scrie(intrare(m, 'Titlu'), 'Crăciun')
    await m.apasa(m.buton('Creează cu text AI'))
    expect(scrieriPostari('insert').length).toBe(0); expect(m.text()).toMatch(/indicațiile/)
    await m.scrie(intrare(m, 'Indicații pentru AI'), 'urare caldă')
    await m.apasa(m.buton('Creează cu text AI'))
    await m.pana(() => B.invocari.some((b) => b.actiune === 'genereaza'))
    expect(B.invocari.find((b) => b.actiune === 'genereaza')).toEqual({ actiune: 'genereaza', postare_id: 101, indicatii: 'urare caldă' })
  })

  it('postare liberă cu o poză aleasă: se creează, poza se urcă în marketing-media/<id>/<uuid>.jpg și se atașează', async () => {
    const m = await deschide({ postari: [] })
    await m.apasa(m.buton('＋ Postare nouă')); await m.pana(() => !m.buton('Liberă').disabled); await m.apasa(m.buton('Liberă'))
    await m.scrie(intrare(m, 'Titlu'), 'Felicitare')
    await m.scrie(intrare(m, 'Textul postării'), 'La mulți ani!')
    await m.alegeFisier(intrare(m, 'Fișierele postării'), fisier(JPG, 'poza.jpg', 'image/jpeg'))
    await m.apasa(m.buton('Creează (textul îl scriu eu)'))
    await m.pana(() => scrieriPostari('update').length === 1, 6000)
    const u = scrieriPostari('update')[0]
    expect(u.payload.poze).toHaveLength(1); expect(u.payload.poze[0]).toMatch(/^101\/[0-9a-f-]{36}\.jpg$/); expect(u.payload.clip).toBe(null)
    const urc = [...B.urcari.values()][0]
    expect(urc.meta).toMatchObject({ bucketName: 'marketing-media', objectName: u.payload.poze[0], contentType: 'image/jpeg' })
    expect(u.f).toEqual(expect.arrayContaining([['eq', 'id', 101], ['eq', 'status', 'ciorna'], ['eq', 'updated_at', T0]]))
    await m.pana(() => B.semnate.some((s) => s[0] === 'marketing-media'))
    expect([...globalThis.localStorage.m.keys()].some((k) => k.startsWith('mk_urcare:'))).toBe(false)   // atașat → registrul curat
  })

  it('atașarea nu suprascrie o postare schimbată între timp; fișierul urcat rămâne și, ales din nou, nu se mai trimite', async () => {
    let conflict = true
    const m = await deschide({ postari: [pL()], conflictUpdate: (q) => (conflict && 'poze' in (q.payload || {}) ? { data: [], error: null } : null) })
    await m.apasa(m.buton('Adaugă poze sau clip'))
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(JPG, 'poza.jpg', 'image/jpeg'))
    await m.apasa(m.buton('Urcă fișierul'))
    await m.pana(() => m.text().includes('s-a schimbat între timp'))
    expect(B.tabele.marketing_postari[0].poze).toEqual([])
    expect([...globalThis.localStorage.m.values()].some((v) => JSON.parse(v).urcat === true)).toBe(true)
    const patchInainte = B.patch.length
    conflict = false
    await m.apasa(m.buton('Adaugă poze sau clip'))
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(JPG, 'poza.jpg', 'image/jpeg'))
    await m.apasa(m.buton('Urcă fișierul'))
    await m.pana(() => B.tabele.marketing_postari[0].poze.length === 1)
    expect(B.patch.length).toBe(patchInainte)          // nimic trimis a doua oară
    expect(B.urcari.size).toBe(1)
  })

  it('o alegere veche (verificare lentă) nu înlocuiește alegerea nouă', async () => {
    const m = await deschide({ postari: [pL()] })
    await m.apasa(m.buton('Adaugă poze sau clip'))
    let elibereaza
    const blocat = new Promise((r) => { elibereaza = r })
    const real = fisier(mp4(), 'lent.mp4', 'video/mp4')
    const lent = { name: 'lent.mp4', type: 'video/mp4', size: real.size, lastModified: 1, slice: (a, b) => ({ arrayBuffer: async () => { await blocat; return real.slice(a, b).arrayBuffer() } }) }
    await m.alegeFisier(intrare(m, 'Alege fișierele'), lent)
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(JPG, 'noua.jpg', 'image/jpeg'))
    await m.pana(() => m.butoane().some((b) => b.textContent.includes('Urcă fișierul')))
    elibereaza(); await m.asteapta(10)
    expect(m.text()).not.toContain('Clip · 0:42')
    expect(m.d.querySelectorAll('[aria-label="Poze sau clip"] img').length).toBe(1)
  })

  it('cât se verifică o alegere nouă, lotul vechi nu mai poate fi urcat (butonul dispare, nimic trimis)', async () => {
    const m = await deschide({ postari: [pL()] })
    await m.apasa(m.buton('Adaugă poze sau clip'))
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(JPG, 'a.jpg', 'image/jpeg'))
    await m.pana(() => m.butoane().some((b) => b.textContent.includes('Urcă fișierul')))
    let elibereaza
    const blocat = new Promise((r) => { elibereaza = r })
    const real = fisier(JPG, 'b.jpg', 'image/jpeg')
    const lent = { name: 'b.jpg', type: 'image/jpeg', size: real.size, lastModified: 2, slice: (a, b) => ({ arrayBuffer: async () => { await blocat; return real.slice(a, b).arrayBuffer() } }) }
    await m.alegeFisier(intrare(m, 'Alege fișierele'), lent)
    expect(m.text()).toContain('Verific fișierele')
    expect(m.butoane().some((b) => b.textContent.includes('Urcă'))).toBe(false)
    expect(B.urcari.size).toBe(0)
    elibereaza(); await m.pana(() => m.butoane().some((b) => b.textContent.includes('Urcă fișierul')))
  })

  it('„Nu a apărut” scrie doar pentru încercarea văzută; altă încercare pornită între timp → mesaj, nimic marcat', async () => {
    const I = 'bbbbbbbb-0000-4000-8000-000000000001'
    const p = pL({ status: 'de_verificat', poze: ['20/a.jpg'], publicare_incercare: I })
    let m = await deschide({ postari: [p] })
    await m.apasa(m.buton('Nu a apărut pe pagină'))
    await m.pana(() => scrieriPostari('update').length === 1)
    expect(scrieriPostari('update')[0].f).toEqual(expect.arrayContaining([['eq', 'id', 20], ['eq', 'status', 'de_verificat'], ['eq', 'publicare_incercare', I], ['eq', 'updated_at', T0]]))
    curataTot()
    m = await deschide({ postari: [p], conflictUpdate: (q) => (q.f.some((f) => f[1] === 'publicare_incercare') ? { data: [], error: null } : null) })
    await m.apasa(m.buton('Nu a apărut pe pagină'))
    await m.pana(() => m.text().includes('s-a schimbat între timp'))
  })

  it('clip .mov → mesaj clar, nimic urcat; clip .mp4 → urcat și atașat cu durata', async () => {
    const m = await deschide({ postari: [pL()] })
    await m.apasa(m.buton('Adaugă poze sau clip'))
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(mp4('qt  '), 'IMG_0001.MOV', 'video/quicktime'))
    await m.pana(() => m.text().includes('Clipul este .mov'))
    expect(B.urcari.size).toBe(0)
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(mp4(), 'clip.mp4', 'video/mp4'))
    await m.pana(() => m.text().includes('Clip · 0:42'))
    expect(m.d.querySelector('[aria-label="Poze sau clip"] video')).not.toBe(null)
    await m.apasa(m.buton('Urcă fișierul'))
    await m.pana(() => scrieriPostari('update').length === 1)
    expect(scrieriPostari('update')[0].payload).toMatchObject({ clip_durata_sec: 42, poze: [] })
    expect(scrieriPostari('update')[0].payload.clip).toMatch(/^20\/[0-9a-f-]{36}\.mp4$/)
  })

  it('urcarea se oprește și se reia de unde a rămas (fără să mai trimită ce a ajuns)', async () => {
    const m = await deschide({ postari: [pL()] })
    await m.apasa(m.buton('Adaugă poze sau clip'))
    await m.alegeFisier(intrare(m, 'Alege fișierele'), fisier(mp4(), 'clip.mp4', 'video/mp4'))
    await m.pana(() => m.text().includes('Clip · 0:42'))
    B.tine = true
    await m.apasa(m.buton('Urcă fișierul'))
    await m.pana(() => B.patch.length === 1 && m.butoane().some((b) => b.textContent.includes('Oprește')))
    await m.apasa(m.buton('Oprește'))
    await m.pana(() => m.text().includes('Urcarea e oprită'))
    expect(scrieriPostari('update').length).toBe(0)
    expect([...globalThis.localStorage.m.keys()].some((k) => k.startsWith('mk_urcare:20:'))).toBe(true)
    B.tine = false
    await m.apasa(m.buton('Continuă'))
    await m.pana(() => scrieriPostari('update').length === 1)
    expect(B.urcari.size).toBe(1)                      // aceeași urcare, nu una nouă
    expect(B.patch).toEqual([0, 0])                    // prima bucată nu ajunsese (oprită), se trimite o dată de la poziția citită
    expect([...globalThis.localStorage.m.keys()].some((k) => k.startsWith('mk_urcare:'))).toBe(false)
  })

  it('Aprobă scrie doar dacă postarea e cea văzută (starea + versiunea); schimbată între timp → mesaj, nimic aprobat', async () => {
    let m = await deschide()
    await m.apasa(m.buton('Aprobă'))
    await m.pana(() => scrieriPostari('update').length === 1)
    const u = scrieriPostari('update')[0]
    expect(u.payload).toMatchObject({ status: 'aprobata' })
    expect(u.f).toEqual(expect.arrayContaining([['eq', 'id', 10], ['eq', 'status', 'ciorna'], ['eq', 'updated_at', T0]]))
    curataTot()
    m = await deschide({ conflictUpdate: (q) => (q.f.some((f) => f[1] === 'updated_at') ? { data: [], error: null } : null) })
    await m.apasa(m.buton('Aprobă'))
    await m.pana(() => m.text().includes('s-a schimbat între timp'))
  })

  it('publicarea unui clip: confirmarea spune clipul + durata + textul; trimite versiunea văzută; „neclar” nu e afișat ca eșec', async () => {
    const clip = pL({ status: 'aprobata', clip: '20/0f0e0d0c-0b0a-4908-8706-050403020100.mp4', clip_durata_sec: 42 })
    const m = await deschide({ postari: [clip], invoke: { publica: () => ({ data: { ok: false, stare: 'de_verificat', error: 'Facebook nu a dat un raspuns clar.' }, error: null }) } })
    expect(m.d.querySelector('[aria-label="Clipul postării"]').getAttribute('src')).toContain('/semnat/marketing-media/20/')
    await m.apasa(m.buton('Publică pe Facebook'))
    await m.pana(() => B.invocari.some((b) => b.actiune === 'publica'))
    expect(confirmari[0]).toMatch(/„Crăciun”, cu un clip de 0:42\?[\s\S]*Sărbători fericite!/)
    expect(B.invocari.find((b) => b.actiune === 'publica')).toEqual({ actiune: 'publica', postare_id: 20, versiune: T0 })
    await m.pana(() => m.text().includes('Facebook nu a dat un raspuns clar.'))
    expect(m.text()).not.toContain('Publicarea a eșuat')
  })

  // 20270318a r3 (P2-01 / P1-04): clipul acceptat cu starea necitită = avertisment, nu eșec; „Da, asta e” fără stare de la Facebook = legat, cod păstrat
  it('clip acceptat cu starea necitită: „codul e salvat”, nu „Publicarea a eșuat”; „Da, asta e” cu stare necunoscută: mesajul serverului, nu eroare', async () => {
    const clip = pL({ status: 'aprobata', clip: '20/0f0e0d0c-0b0a-4908-8706-050403020100.mp4', clip_durata_sec: 42 })
    let m = await deschide({ postari: [clip], invoke: { publica: () => ({ data: { ok: true, stare: 'in_procesare', clip: true, fb_video_id: 'v1', cod_salvat: true, avertisment: 'Facebook nu a spus starea clipului (fără stare)' }, error: null }) } })
    await m.apasa(m.buton('Publică pe Facebook'))
    await m.pana(() => m.text().includes('codul lui e salvat'))
    expect(m.text()).toContain('nu a spus starea clipului'); expect(m.text()).toContain('nu se retrimite'); expect(m.text()).not.toContain('Publicarea a eșuat')
    curataTot()
    // r3 Jakarinos P2: codul NU s-a putut salva (ramura veche, fără cod_salvat) → avertismentul serverului ca atare, NU „codul lui e salvat”
    m = await deschide({ postari: [clip], invoke: { publica: () => ({ data: { ok: true, stare: 'in_procesare', clip: true, fb_video_id: 'v1', cod_salvat: false, avertisment: 'Clipul a plecat, dar starea nu s-a salvat; se verifică automat.' }, error: null }) } })
    await m.apasa(m.buton('Publică pe Facebook'))
    await m.pana(() => m.text().includes('starea nu s-a salvat'))
    expect(m.text()).not.toContain('codul lui e salvat'); expect(m.text()).not.toContain('Publicarea a eșuat')
    curataTot()
    // r3 Jakarinos P2 (r2): codul salvat, starea CITITĂ („se prelucrează”), dar consemnarea nescrisă → avertismentul serverului ca atare, fără „nu s-a putut citi”
    m = await deschide({ postari: [clip], invoke: { publica: () => ({ data: { ok: true, stare: 'in_procesare', clip: true, fb_video_id: 'v1', cod_salvat: true, avertisment: 'Rezultatul verificării nu a putut fi salvat (eroare la scriere); starea rămâne cea de dinainte, reîncearcă.' }, error: null }) } })
    await m.apasa(m.buton('Publică pe Facebook'))
    await m.pana(() => m.text().includes('codul lui e salvat'))
    expect(m.text()).toContain('nu a putut fi salvat'); expect(m.text()).not.toContain('nu s-a putut citi'); expect(m.text()).not.toContain('Publicarea a eșuat')
    curataTot()
    // r3 Jakarinos P2 (r2): poze — postarea a apărut, dar starea / linkul nu s-au salvat → avertismentul serverului, NU „Link salvat”
    m = await deschide({ postari: [{ ...pS, status: 'aprobata', poze: ['r/1.jpg', 'r/2.jpg'] }], invoke: { publica: () => ({ data: { ok: true, stare: 'publicata', fb_post_id: 'pg_123', permalink: 'https://www.facebook.com/p/123', poze: 2, avertisment: 'Postarea a apărut, dar starea nu s-a salvat; se verifică automat.' }, error: null }) } })
    await m.apasa(m.buton('Publică pe Facebook'))
    await m.pana(() => m.text().includes('starea nu s-a salvat'))
    expect(m.text()).not.toContain('Link salvat'); expect(m.text()).not.toContain('Publicat!')
    curataTot()
    const I = 'bbbbbbbb-0000-4000-8000-000000000001'
    m = await deschide({ postari: [pL({ status: 'de_verificat', clip: '20/a.mp4', eroare: 'neclar', publicare_incercare: I })], invoke: {
      verifica: () => ({ data: { ok: true, stare: 'de_verificat', incercare: I, incompleta: false, mesaj: 'Am găsit pe pagină 2 postări cu același text.',
        candidati: [{ id: '4004', video: true, permalink: 'https://www.facebook.com/pg/videos/4004/', la: T0, legata_de: null }, { id: '5005', video: true, permalink: 'https://www.facebook.com/pg/videos/5005/', la: T0, legata_de: null }] }, error: null }),
      confirma: () => ({ data: { ok: true, stare: 'de_verificat', permalink: 'https://www.facebook.com/pg/videos/4004/', mesaj: 'Clipul ales e legat de postare (codul e salvat), dar Facebook nu i-a spus starea acum (fără stare). Nu se retrimite: apasă „Verifică acum” mai târziu.' }, error: null }),
    } })
    await m.apasa(m.buton('Verifică acum'))
    await m.pana(() => m.butoane().filter((b) => b.textContent.includes('Da, asta e')).length === 2)
    await m.apasa(m.butoane().filter((b) => b.textContent.includes('Da, asta e'))[0])
    await m.pana(() => m.text().includes('codul e salvat'))
    expect(B.invocari.find((b) => b.actiune === 'confirma')).toEqual({ actiune: 'confirma', postare_id: 20, fb_id: '4004', incercare: I })
    expect(m.text()).not.toContain('Eroare'); expect(scrieriPostari('update').length).toBe(0)
  })

  it('publicarea unei postări cu poze: confirmarea spune numărul de poze; fără confirmare nu pleacă nimic', async () => {
    const m = await deschide({ postari: [{ ...pS, status: 'aprobata', poze: ['r/1.jpg', 'r/2.jpg'] }], confirm: false })
    await m.apasa(m.buton('Publică pe Facebook'))
    expect(confirmari[0]).toMatch(/„Șantier test”, cu 2 poze/)
    expect(B.invocari.some((b) => b.actiune === 'publica')).toBe(false)
  })

  it('de verificat: „Verifică acum” arată ce e pe pagină; „Da, asta e” trimite încercarea văzută; „Nu a apărut” trece în eroare', async () => {
    const I = 'bbbbbbbb-0000-4000-8000-000000000001'
    const p = pL({ status: 'de_verificat', poze: ['20/0f0e0d0c-0b0a-4908-8706-050403020100.jpg'], eroare: 'Facebook nu a dat un răspuns clar. Postarea NU se retrimite singură: verifică pagina.', publicare_incercare: I })
    const m = await deschide({ postari: [p], invoke: {
      verifica: () => ({ data: { ok: true, stare: 'de_verificat', incercare: I, incompleta: false, mesaj: 'Am găsit pe pagină o postare cu același text.',
        candidati: [{ id: '555_1', video: false, permalink: 'https://www.facebook.com/555/posts/1', la: T0, legata_de: null }, { id: '555_2', video: false, permalink: 'https://www.facebook.com/555/posts/2', la: T0, legata_de: 10 }] }, error: null }),
      confirma: () => ({ data: { ok: true, stare: 'publicata' }, error: null }),
    } })
    expect(m.text()).toContain('NU se retrimite singură')
    await m.apasa(m.buton('Verifică acum'))
    await m.pana(() => m.text().includes('Am găsit pe pagină'))
    expect(m.text()).toContain('e deja postarea #10')
    expect(m.butoane().filter((b) => b.textContent.includes('Da, asta e')).length).toBe(1)
    await m.apasa(m.buton('Da, asta e'))
    await m.pana(() => B.invocari.some((b) => b.actiune === 'confirma'))
    expect(B.invocari.find((b) => b.actiune === 'confirma')).toEqual({ actiune: 'confirma', postare_id: 20, fb_id: '555_1', incercare: I })
    await m.apasa(m.buton('Nu a apărut pe pagină'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.status === 'eroare'))
  })

  // 20270318a: mesajul scris de server pe postare (ex. încercarea închisă de ceas după 25 h) se vede la „de verificat”; fără mesaj, textul general
  it('de verificat: mesajul serverului (încercare închisă de ceas) se vede; fără mesaj rămâne textul general', async () => {
    const msg = 'Publicarea s-a intrerupt fara raspuns si nu a putut fi verificata automat. Postarea NU se retrimite singura. Uita-te pe pagina de Facebook: daca a aparut, apasa "Verifica acum"; daca nu a aparut, apasa "Nu a aparut pe pagina" si o poti aproba din nou.'
    let m = await deschide({ postari: [pL({ status: 'de_verificat', clip: '20/a.mp4', eroare: msg, publicare_incercare: 'bbbbbbbb-0000-4000-8000-000000000001' })] })
    expect(m.text()).toContain('nu a putut fi verificata automat'); expect(m.text()).not.toContain('Eroare: Publicarea')
    expect(m.butoane().filter((x) => x.textContent.includes('Nu a apărut pe pagină')).length).toBe(1)
    m = await deschide({ postari: [pL({ status: 'de_verificat', poze: ['20/a.jpg'], eroare: null })] })
    expect(m.text()).toContain('Facebook nu a dat un răspuns clar. Postarea NU se retrimite singură.')
  })

  // 20270318a r2 (P1-01 / P1-02): clipul „în prelucrare” nu trece la om; de peste o zi = mesaj; un clip cu codul de la Facebook nu primește „Nu a apărut”
  it('clip în prelucrare: sub o zi „câteva minute”, de peste o zi mesajul rar; de verificat cu codul clipului: fără „Nu a apărut”, cu lămurire', async () => {
    const I = 'bbbbbbbb-0000-4000-8000-000000000001'
    const acum = Date.now()
    let m = await deschide({ postari: [pL({ status: 'in_procesare', clip: '20/a.mp4', fb_video_id: '4004', publicare_incercare: I, publicare_inceput_la: new Date(acum - 3600e3).toISOString() })] })
    expect(m.text()).toContain('de obicei câteva minute'); expect(m.text()).not.toContain('de peste o zi')
    expect(m.butoane().filter((x) => x.textContent.includes('Verifică acum')).length).toBe(1)
    expect(m.butoane().filter((x) => x.textContent.includes('Nu a apărut pe pagină')).length).toBe(0)
    m = await deschide({ postari: [pL({ status: 'in_procesare', clip: '20/a.mp4', fb_video_id: '4004', publicare_incercare: I, publicare_inceput_la: new Date(acum - 25 * 3600e3).toISOString() })] })
    expect(m.text()).toContain('de peste o zi'); expect(m.text()).toContain('NU se retrimite')
    // la 24 h fix nu e „vechi”; fără data de început = vechi
    m = await deschide({ postari: [pL({ status: 'in_procesare', clip: '20/a.mp4', fb_video_id: '4004', publicare_incercare: I, publicare_inceput_la: new Date(acum - 24 * 3600e3 + 60e3).toISOString() })] })
    expect(m.text()).not.toContain('de peste o zi')
    m = await deschide({ postari: [pL({ status: 'in_procesare', clip: '20/a.mp4', fb_video_id: '4004', publicare_incercare: I, publicare_inceput_la: null })] })
    expect(m.text()).toContain('de peste o zi')
    // de verificat cu codul clipului cunoscut: „Verifică acum” da, „Nu a apărut” nu (ar duce la a doua trimitere), lămurirea se vede
    m = await deschide({ postari: [pL({ status: 'de_verificat', clip: '20/a.mp4', fb_video_id: '4004', publicare_incercare: I, eroare: 'Publicarea s-a intrerupt (proba)' })] })
    expect(m.butoane().filter((x) => x.textContent.includes('Verifică acum')).length).toBe(1)
    expect(m.butoane().filter((x) => x.textContent.includes('Nu a apărut pe pagină')).length).toBe(0)
    expect(m.text()).toContain('„Verifică acum” îi citește starea direct')
    expect(scrieriPostari('update').length).toBe(0)
    // fără cod (poze sau clipul a picat înainte de a primi codul): butonul rămâne
    m = await deschide({ postari: [pL({ status: 'de_verificat', clip: '20/a.mp4', fb_video_id: null, publicare_incercare: I })] })
    expect(m.butoane().filter((x) => x.textContent.includes('Nu a apărut pe pagină')).length).toBe(1)
  })

  it('căutare incompletă pe pagină → avertisment clar că lipsa din listă nu dovedește că nu a apărut', async () => {
    const m = await deschide({ postari: [pL({ status: 'de_verificat', poze: ['20/a.jpg'] })], invoke: {
      verifica: () => ({ data: { ok: true, stare: 'de_verificat', incercare: 'bbbbbbbb-0000-4000-8000-000000000001', incompleta: true, candidati: [], mesaj: 'Nu am găsit-o pe pagină.' }, error: null }),
    } })
    await m.apasa(m.buton('Verifică acum'))
    await m.pana(() => m.text().includes('nu am putut citi toată pagina'))
    expect(m.text()).toContain('NU înseamnă că nu a apărut')
  })

  it('celelalte scrieri ale ecranului rămân: textul, programarea, anularea programării, înapoi în ciornă, anulare, șantier postabil', async () => {
    let m = await deschide()
    await m.apasa(m.buton('Editează'))
    await m.scrie(m.d.querySelector('textarea'), 'Text nou')
    await m.apasa(m.buton('Salvează textul'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.text_postare === 'Text nou'))
    await m.apasa(m.buton('✕ Anulează'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.status === 'anulata'))
    curataTot()
    m = await deschide({ postari: [{ ...pS, status: 'aprobata', aprobat_de: 'u-apr' }] })
    await m.apasa(m.buton('Programează'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.programat_la && s.payload.programat_de === 'u-apr'))
    curataTot()
    m = await deschide({ postari: [{ ...pS, status: 'aprobata', programat_la: '2027-01-05T16:30:00+00:00', programat_de: 'u-apr' }] })
    await m.apasa(m.buton('Anulează programarea'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.programat_la === null && !('status' in s.payload)))
    await m.apasa(m.buton('Înapoi în ciornă'))
    await m.pana(() => scrieriPostari('update').some((s) => s.payload.status === 'ciorna'))
    curataTot()
    m = await deschide({ owner: true })
    await m.apasa(m.buton('Șantiere postabile'))
    await m.scrie(m.d.querySelector('input[placeholder^="#GazpetInstal"]'), '#test')
    await m.apasa(m.buton('💾'))
    await m.pana(() => B.scrieri.some((s) => s.tabel === 'marketing_santiere' && s.op === 'upsert' && s.payload.hashtaguri === '#test'))
  })

  it('cititor (viewer): nu vede „Postare nouă” și niciun buton de scriere', async () => {
    const m = await deschide({ nivel: 'viewer', aprobator: false, postari: [pS, pL({ status: 'de_verificat' })] })
    expect(m.text()).not.toContain('Postare nouă')
    for (const t of ['Aprobă', 'Editează', 'Verifică acum', 'Adaugă poze', 'Anulează']) expect(m.butoane().some((b) => b.textContent.includes(t)), t).toBe(false)
  })

  it('tema: comutatorul trece pe luminos (și se ține minte), apoi înapoi', async () => {
    const m = await deschide()
    const radacina = () => m.d.getElementById('r').firstElementChild
    expect(radacina().style.background).toMatch(/rgb\(13, 17, 23\)|#0D1117/i)
    await m.apasa(m.buton('Luminos'))
    expect(radacina().style.background).toMatch(/rgb\(246, 248, 250\)|#F6F8FA/i)
    expect(globalThis.localStorage.getItem('mk_tema')).toBe('luminoasa')
    await m.apasa(m.buton('Întunecat'))
    expect(globalThis.localStorage.getItem('mk_tema')).toBe('intunecata')
  })
})
