// Service worker-ul unic (public/sw.js) rulat într-un vm cu self / caches / fetch falși: shell separat pentru chat, doar răspunsurile
// reușite se păstrează, manifestele network-first, /api neatins, cache-urile vechi șterse.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'

const COD = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
const ORIGINE = 'https://erp.exemplu.test'

class Raspuns {
  constructor(corp, { status = 200, tip = 'text/html', type = 'basic', redirected = false } = {}) {
    this.corp = corp; this.status = status; this.ok = status >= 200 && status < 300; this.type = type; this.redirected = redirected
    this.headers = { get: k => (k.toLowerCase() === 'content-type' ? tip : null) }
  }
  clone() { return new Raspuns(this.corp, { status: this.status, tip: this.headers.get('content-type'), type: this.type, redirected: this.redirected }) }
  static error() { return new Raspuns(null, { status: 0, type: 'error' }) }
}

function mediu({ cacheInitial = {} } = {}) {
  const ascult = {}
  const cache = new Map(Object.entries(cacheInitial))
  const cheie = k => (typeof k === 'string' ? k : new URL(k.url).pathname)
  const caches = {
    nume: new Set(['pontajpro-v1', 'altceva']),
    keys: async () => [...caches.nume],
    delete: async k => caches.nume.delete(k),
    open: async n => { caches.nume.add(n); return { put: async (k, r) => { cache.set(cheie(k), r) } } },
    match: async k => cache.get(cheie(k)),
  }
  let retea = () => Promise.reject(new TypeError('Failed to fetch'))
  const self = { addEventListener: (t, f) => { ascult[t] = f }, skipWaiting: () => {}, clients: { claim: async () => {} } }
  vm.runInNewContext(COD, { self, caches, fetch: req => retea(req), location: new URL(ORIGINE), URL, Response: Raspuns, Promise, console })
  const cere = async (cale, { mode = 'cors', method = 'GET', origine = ORIGINE } = {}) => {
    let raspuns = null
    const asteptari = []
    const ev = { request: { url: origine + cale, mode, method }, respondWith: p => { raspuns = Promise.resolve(p) }, waitUntil: p => asteptari.push(p) }
    ascult.fetch(ev)
    const r = raspuns ? await raspuns : undefined
    await Promise.all(asteptari)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    return { r, interceptat: !!raspuns }
  }
  return { ascult, cache, caches, cere, seteazaRetea: f => { retea = f } }
}

describe('service worker (public/sw.js)', () => {
  it('navigațiile /chat și /chat/... își păstrează shell-ul propriu (/chat.html); restul → /index.html', async () => {
    const m = mediu()
    m.seteazaRetea(() => Promise.resolve(new Raspuns('<chat>')))
    await m.cere('/chat/c/12', { mode: 'navigate' })
    expect(m.cache.get('/chat.html')?.corp).toBe('<chat>')
    expect(m.cache.has('/index.html')).toBe(false)
    m.seteazaRetea(() => Promise.resolve(new Raspuns('<erp>')))
    await m.cere('/hr', { mode: 'navigate' })
    expect(m.cache.get('/index.html')?.corp).toBe('<erp>')
    expect(m.cache.get('/chat.html')?.corp).toBe('<chat>')
    // offline: fiecare aplicație își primește shell-ul
    m.seteazaRetea(() => Promise.reject(new TypeError('Failed to fetch')))
    expect((await m.cere('/chat', { mode: 'navigate' })).r.corp).toBe('<chat>')
    expect((await m.cere('/chat/', { mode: 'navigate' })).r.corp).toBe('<chat>')
    expect((await m.cere('/', { mode: 'navigate' })).r.corp).toBe('<erp>')
    expect((await m.cere('/chatbot', { mode: 'navigate' })).r.corp).toBe('<erp>')
  })
  it('/chat.html deschis direct e tot chat-ul: nu suprascrie shell-ul ERP (offline „/” rămâne ERP-ul)', async () => {
    const m = mediu()
    m.seteazaRetea(() => Promise.resolve(new Raspuns('<erp>')))
    await m.cere('/', { mode: 'navigate' })
    m.seteazaRetea(() => Promise.resolve(new Raspuns('<chat>')))
    await m.cere('/chat.html', { mode: 'navigate' })
    await m.cere('/chat.html?x=1', { mode: 'navigate' })
    expect(m.cache.get('/index.html').corp).toBe('<erp>')
    expect(m.cache.get('/chat.html').corp).toBe('<chat>')
    m.seteazaRetea(() => Promise.reject(new TypeError('Failed to fetch')))
    expect((await m.cere('/', { mode: 'navigate' })).r.corp).toBe('<erp>')
    expect((await m.cere('/chat.html', { mode: 'navigate' })).r.corp).toBe('<chat>')
  })
  it('un răspuns eșuat / redirecționat / care nu e HTML NU devine shell (offline rămâne ultima pagină bună)', async () => {
    const m = mediu({ cacheInitial: { '/chat.html': new Raspuns('<bun>') } })
    for (const r of [new Raspuns('<500>', { status: 500 }), new Raspuns('<404>', { status: 404 }), new Raspuns('<redir>', { redirected: true }),
      new Raspuns('{}', { tip: 'application/json' }), new Raspuns('<opac>', { type: 'opaque' })]) {
      m.seteazaRetea(() => Promise.resolve(r))
      const { r: primit } = await m.cere('/chat/', { mode: 'navigate' })
      expect(primit).toBe(r)                                   // omul vede răspunsul real
      expect(m.cache.get('/chat.html').corp).toBe('<bun>')     // dar nu se salvează
    }
    // offline fără shell salvat: eroare de rețea, nu o pagină inventată
    const g = mediu()
    expect((await g.cere('/chat/', { mode: 'navigate' })).r.type).toBe('error')
  })
  it('manifestele: rețea întâi (nu cache-first); cache doar offline; un manifest eșuat nu se salvează', async () => {
    const m = mediu({ cacheInitial: { '/chat/manifest.webmanifest': new Raspuns('vechi', { tip: 'application/manifest+json' }) } })
    m.seteazaRetea(() => Promise.resolve(new Raspuns('nou', { tip: 'application/manifest+json' })))
    expect((await m.cere('/chat/manifest.webmanifest')).r.corp).toBe('nou')
    expect(m.cache.get('/chat/manifest.webmanifest').corp).toBe('nou')
    m.seteazaRetea(() => Promise.resolve(new Raspuns('eroare', { status: 503 })))
    expect((await m.cere('/chat/manifest.webmanifest')).r.status).toBe(503)
    expect(m.cache.get('/chat/manifest.webmanifest').corp).toBe('nou')
    m.seteazaRetea(() => Promise.reject(new TypeError('Failed to fetch')))
    expect((await m.cere('/chat/manifest.webmanifest')).r.corp).toBe('nou')
    expect((await m.cere('/manifest.webmanifest')).r.type).toBe('error')
  })
  it('/assets și iconițele: cache-first, dar doar răspunsurile reușite se păstrează', async () => {
    const m = mediu()
    m.seteazaRetea(() => Promise.resolve(new Raspuns('lipsa', { status: 404, tip: 'text/html' })))
    expect((await m.cere('/assets/chat-abc.js')).r.status).toBe(404)
    expect(m.cache.has('/assets/chat-abc.js')).toBe(false)
    let cereri = 0
    m.seteazaRetea(() => { cereri++; return Promise.resolve(new Raspuns('js', { tip: 'text/javascript' })) })
    await m.cere('/assets/chat-abc.js'); await m.cere('/assets/chat-abc.js')
    expect(cereri).toBe(1)
    await m.cere('/chat/icon-192.png')
    expect(m.cache.has('/chat/icon-192.png')).toBe(true)
  })
  it('nu se atinge: /api, alte origini, alte metode decât GET', async () => {
    const m = mediu()
    expect((await m.cere('/api/seap-import', { mode: 'navigate' })).interceptat).toBe(false)
    expect((await m.cere('/api/x')).interceptat).toBe(false)
    expect((await m.cere('/rest/v1/chat_messages', { origine: 'https://baza.exemplu.test' })).interceptat).toBe(false)
    expect((await m.cere('/chat/', { mode: 'navigate', method: 'POST' })).interceptat).toBe(false)
  })
  it('la activare se șterg cache-urile vechi (versiunea nouă)', async () => {
    const m = mediu()
    let p = null
    m.ascult.activate({ waitUntil: x => { p = x } })
    await p
    expect([...m.caches.nume]).toEqual([])
    expect(COD).toContain("const VER = 'pontajpro-v2'")
  })
})
