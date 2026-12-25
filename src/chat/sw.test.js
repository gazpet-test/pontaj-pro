// Service worker-ul unic (public/sw.js) rulat într-un vm cu self / caches / fetch falși: shell separat pentru chat, doar răspunsurile
// reușite se păstrează, manifestele network-first, /api neatins, cache-urile vechi șterse.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { createHash } from 'node:crypto'

const COD = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
const ORIGINE = 'https://erp.exemplu.test'
// amprenta părții de cache a sw.js (LF), aceeași ca înainte de notificările push (origin/main 141a7f59): o schimbare voită o actualizează aici
const AMPRENTA_CACHE = '729b9b105a739aaabc046dbd7cba0cee669ba818c04a73e819f593ada8c606e7'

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
  it('notificările push NU schimbă cache-ul: partea de cache e identică cu cea dinainte (amprentă), versiunea rămâne pontajpro-v2', () => {
    // aplicațiile deja instalate nu-și pierd cache-ul la actualizare: VER neschimbat, iar regulile de mai sus au aceeași amprentă
    const cache = COD.replace(/\r\n/g, '\n').split('// ─── Chat Web Gazpet: notificări cu aplicația închisă')[0].trimEnd()
    expect(createHash('sha256').update(cache).digest('hex')).toBe(AMPRENTA_CACHE)
  })
})

// ─── Web Push: push + notificationclick ───
class CanalFals {
  constructor() { this.port1 = { onmessage: null }; this.port2 = { postMessage: d => queueMicrotask(() => this.port1.onmessage?.({ data: d })) } }
}
/** o fereastră a site-ului; raspunde(mesaj) = ce trimite pagina înapoi pe port (undefined = pagina nu răspunde: versiune veche) */
function fereastra({ cale = '/chat/', vizibila = true, activa = true, raspunde = () => undefined } = {}) {
  const f = { url: ORIGINE + cale, visibilityState: vizibila ? 'visible' : 'hidden', focused: activa, primite: [], focalizari: 0, navigari: [] }
  f.postMessage = (msg, porturi) => { f.primite.push(msg); const r = raspunde(msg); if (r !== undefined) porturi[0].postMessage(r) }
  f.focus = async () => { f.focalizari++; return f }
  f.navigate = async u => { f.navigari.push(u); return f }
  return f
}
function mediuPush({ ferestre = [] } = {}) {
  const ascult = {}
  const afisate = []
  const deschise = []
  const insigne = []
  const registration = {
    showNotification: async (titlu, o) => { afisate.push({ titlu, ...o, inchisa: false }) },
    getNotifications: async ({ tag }) => afisate.filter(n => n.tag === tag && !n.inchisa).map(n => ({ close: () => { n.inchisa = true } })),
  }
  const self = {
    addEventListener: (t, f) => { ascult[t] = f }, skipWaiting: () => {}, registration,
    clients: { claim: async () => {}, matchAll: async o => (o?.type === 'window' && o?.includeUncontrolled ? ferestre : []), openWindow: async u => { deschise.push(u); return null } },
    navigator: { setAppBadge: async n => { insigne.push(n) }, clearAppBadge: async () => { insigne.push(0) } },
  }
  vm.runInNewContext(COD, { self, caches: {}, fetch: () => Promise.reject(new Error('fără rețea')), location: new URL(ORIGINE), URL, Response: Raspuns, Promise, console,
    setTimeout, clearTimeout, MessageChannel: CanalFals, queueMicrotask })
  const push = async date => {
    let p = null
    ascult.push({ data: date === undefined ? null : { json: () => (typeof date === 'string' ? JSON.parse(date) : date) }, waitUntil: x => { p = x } })
    await p
  }
  const clic = async (data, n = { inchisa: false }) => {
    let p = null
    ascult.notificationclick({ notification: { data, close: () => { n.inchisa = true } }, waitUntil: x => { p = x } })
    await p
    return n
  }
  const vizibile = () => afisate.filter(n => !n.inchisa)
  return { afisate, vizibile, deschise, insigne, push, clic }
}
const MESAJ = { v: 1, c: 12, m: 501, t: 'Șantier test', b: 'Mesaj nou de la Ion', n: 3 }

describe('service worker: notificări push (Chat Web Gazpet)', () => {
  it('mesaj nou, aplicația închisă: notificare cu titlul chat-ului, textul primit, eticheta conversației; numărul pe iconiță', async () => {
    const m = mediuPush()
    await m.push(MESAJ)
    expect(m.vizibile()).toHaveLength(1)
    expect(m.vizibile()[0]).toMatchObject({ titlu: 'Șantier test', body: 'Mesaj nou de la Ion', tag: 'chat-12', renotify: true, data: { chatId: 12 } })
    expect(m.insigne).toEqual([3])
    // al doilea mesaj în aceeași conversație: aceeași etichetă (browserul îl înlocuiește pe primul, nu le adună)
    await m.push({ ...MESAJ, m: 502, n: 4 })
    expect(new Set(m.vizibile().map(n => n.tag))).toEqual(new Set(['chat-12']))
    await m.push({ ...MESAJ, n: 0 })
    expect(m.insigne.at(-1)).toBe(0)
  })
  it('conversația chiar pe ecran (fereastră vizibilă ȘI activă, pagina confirmă): notificarea apare tăcută și se închide imediat', async () => {
    const f = fereastra({ cale: '/chat/c/12', raspunde: msg => ({ chatId: msg.chatId, vizibil: msg.chatId === 12 }) })
    const m = mediuPush({ ferestre: [f] })
    await m.push(MESAJ)
    expect(m.afisate).toHaveLength(1)                       // cerința browserelor: push-ul arată ceva
    expect(m.afisate[0].silent).toBe(true)
    expect(m.vizibile()).toEqual([])                        // dar omul nu vede o dublură
    expect(f.primite).toEqual([{ tip: 'gazpet-chat-vizibil', chatId: 12 }])
    // altă conversație pe ecran → notificare normală
    await m.push({ ...MESAJ, c: 13, t: 'Birou' })
    expect(m.vizibile()).toMatchObject([{ tag: 'chat-13', titlu: 'Birou' }])
  })
  it('fereastra în fundal sau inactivă nu e întrebată; pagina veche care nu răspunde → notificare normală (după termen scurt)', async () => {
    const ascunsa = fereastra({ vizibila: false, raspunde: () => ({ chatId: 12, vizibil: true }) })
    const inactiva = fereastra({ activa: false, raspunde: () => ({ chatId: 12, vizibil: true }) })
    const veche = fereastra()
    const erp = fereastra({ cale: '/hr', raspunde: () => ({ chatId: 12, vizibil: true }) })
    const m = mediuPush({ ferestre: [ascunsa, inactiva, erp, veche] })
    await m.push(MESAJ)
    expect(ascunsa.primite).toEqual([]); expect(inactiva.primite).toEqual([]); expect(erp.primite).toEqual([])
    expect(veche.primite).toHaveLength(1)
    expect(m.vizibile()).toHaveLength(1)
    // un răspuns pentru ALT chat nu ascunde notificarea
    const minte = fereastra({ raspunde: () => ({ chatId: 99, vizibil: true }) })
    const m2 = mediuPush({ ferestre: [minte] })
    await m2.push(MESAJ)
    expect(m2.vizibile()).toHaveLength(1)
  })
  it('conținut ilizibil / altă versiune / chat invalid → tot se arată ceva (notificare generală, fără text inventat); proba are eticheta ei', async () => {
    for (const d of [undefined, '{rupt', { v: 2, c: 12 }, { v: 1, c: -4, t: 'x' }, { v: 1, c: '12' }]) {
      const m = mediuPush()
      await m.push(d)
      expect(m.vizibile()).toMatchObject([{ titlu: 'Chat Web Gazpet', body: 'Ai un mesaj nou.', tag: 'chat' }])
    }
    const m = mediuPush()
    await m.push({ v: 1, proba: true, t: 'Chat Gazpet', b: 'Notificările merg pe acest dispozitiv.', n: 0 })
    expect(m.vizibile()).toMatchObject([{ tag: 'chat-proba', body: 'Notificările merg pe acest dispozitiv.' }])
    expect(m.insigne).toEqual([])
    // texte prea lungi se taie (titlu 80, text 200)
    const m3 = mediuPush()
    await m3.push({ ...MESAJ, t: 'T'.repeat(300), b: 'B'.repeat(300) })
    expect(m3.vizibile()[0].titlu).toHaveLength(80)
    expect(m3.vizibile()[0].body).toHaveLength(200)
  })
  it('clic: fereastra chat-ului deja deschisă vine în față și deschide /chat/c/<id> fără reîncărcare; altfel fereastră nouă', async () => {
    const f = fereastra({ activa: false, raspunde: msg => (msg.tip === 'gazpet-chat-deschide' ? { chatId: msg.chatId, deschis: true } : undefined) })
    const m = mediuPush({ ferestre: [fereastra({ cale: '/hr' }), f] })
    const n = await m.clic({ chatId: 12 })
    expect(n.inchisa).toBe(true)
    expect(f.focalizari).toBe(1)
    expect(f.primite).toEqual([{ tip: 'gazpet-chat-deschide', chatId: 12 }])
    expect(f.navigari).toEqual([])
    expect(m.deschise).toEqual([])
    // pagina nu confirmă (versiune veche) → navigare în aceeași fereastră
    const veche = fereastra()
    const m2 = mediuPush({ ferestre: [veche] })
    await m2.clic({ chatId: 12 })
    expect(veche.navigari).toEqual([ORIGINE + '/chat/c/12'])
    expect(m2.deschise).toEqual([])
    // nicio fereastră de chat (doar ERP-ul pe aceeași adresă) → fereastră nouă pe conversație
    const m3 = mediuPush({ ferestre: [fereastra({ cale: '/hr' })] })
    await m3.clic({ chatId: 12 })
    expect(m3.deschise).toEqual([ORIGINE + '/chat/c/12'])
    // proba / generală (fără chat) → lista
    const m4 = mediuPush()
    await m4.clic({ chatId: null })
    expect(m4.deschise).toEqual([ORIGINE + '/chat/'])
    const m5 = mediuPush()
    await m5.clic({ chatId: '12/../../evil' })
    expect(m5.deschise).toEqual([ORIGINE + '/chat/'])
  })
})
