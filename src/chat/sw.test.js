// Service worker-ul unic (public/sw.js) rulat într-un vm cu self / caches / fetch falși: shell separat pentru chat, doar răspunsurile
// reușite se păstrează, manifestele network-first, /api neatins, cache-urile vechi șterse.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { createHash } from 'node:crypto'
import * as P from './chatPartajare.js'
import { citestePartajare, marcheazaCont, stergeToatePartajarile } from './chatPartajare.js'
import { cachesFals } from './partajareFals.testutil.js'

const COD = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
const ORIGINE = 'https://erp.exemplu.test'
// amprenta părții de cache a sw.js (LF), aceeași ca înainte de notificările push (origin/main 141a7f59): o schimbare voită o actualizează aici
const AMPRENTA_CACHE = '729b9b105a739aaabc046dbd7cba0cee669ba818c04a73e819f593ada8c606e7'
// singura schimbare voită a părții de sus („Partajare” r2): activarea NU mai șterge cache-urile „gazpet-partajare-” (depozitele omului).
// Amprentele de mai jos se verifică pe textul cu schimbarea scoasă înapoi: altceva schimbat sus = amprentă greșită.
const LINIE_PREFIX = "const PARTAJARE_PREFIX = 'gazpet-partajare-'             // depozitele „Partajare” + marcajul contului (mai jos): date ale omului, nu cache de versiune\n"
const ACTIVARE_NOUA = '.then(ks => Promise.all(ks.filter(k => k !== VER && !k.startsWith(PARTAJARE_PREFIX)).map(k => caches.delete(k))))'
const ACTIVARE_VECHE = '.then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k))))'
function faraSchimbareaActivarii(cod) {
  expect([cod.split(LINIE_PREFIX).length, cod.split(ACTIVARE_NOUA).length]).toEqual([2, 2])     // exact o dată fiecare
  return cod.replace(LINIE_PREFIX, '').replace(ACTIVARE_NOUA, ACTIVARE_VECHE)
}

class Raspuns {
  constructor(corp, { status = 200, tip = 'text/html', type = 'basic', redirected = false } = {}) {
    this.corp = corp; this.status = status; this.ok = status >= 200 && status < 300; this.type = type; this.redirected = redirected
    this.headers = { get: k => (k.toLowerCase() === 'content-type' ? tip : null) }
  }
  clone() { return new Raspuns(this.corp, { status: this.status, tip: this.headers.get('content-type'), type: this.type, redirected: this.redirected }) }
  static error() { return new Raspuns(null, { status: 0, type: 'error' }) }
}

// ca în browser, toate ascultătoarele aceluiași eveniment primesc evenimentul, în ordinea înregistrării (sw.js are două pe „fetch”:
// cache-ul, doar GET, și partajarea, doar POST-ul ei)
function adauga(ascult, t, f) { const v = ascult[t]; ascult[t] = v ? (ev => { v(ev); f(ev) }) : f }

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
  const self = { addEventListener: (t, f) => { adauga(ascult, t, f) }, skipWaiting: () => {}, clients: { claim: async () => {} } }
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
    const cache = faraSchimbareaActivarii(COD.replace(/\r\n/g, '\n')).split('// ─── Chat Web Gazpet: notificări cu aplicația închisă')[0].trimEnd()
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
    addEventListener: (t, f) => { adauga(ascult, t, f) }, skipWaiting: () => {}, registration,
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

// ─── „Partajare” din telefon (Web Share Target): Response / FormData / File reale (Node), Cache Storage fals (partajareFals.testutil.js) ───
const UA = '00000000-0000-4000-8000-0000000000a1'
const UB = '00000000-0000-4000-8000-0000000000b2'
const T0 = Date.UTC(2026, 11, 29, 9, 0, 0)
function mediuPartajare({ cadePut = null } = {}) {
  const ascult = {}
  const cs = cachesFals({ origine: ORIGINE, cadePut })
  const ceas = { t: T0 }
  class Data extends Date { static now() { return ceas.t } }
  const self = { addEventListener: (t, f) => { adauga(ascult, t, f) }, skipWaiting: () => {}, clients: { claim: async () => {} }, registration: {}, crypto: globalThis.crypto }
  vm.runInNewContext(COD, { self, caches: cs, fetch: () => Promise.reject(new TypeError('Failed to fetch')), location: new URL(ORIGINE), URL, Response, Promise, console,
    Date: Data, setTimeout, clearTimeout, Uint8Array })
  /** o cerere ca a browserului (Node nu construiește Request cu mode „navigate”) */
  // referrer: partajarea reală (navigare pornită de browser) vine fără referrer = '' (Request.referrer pentru „no-referrer”)
  const cere = async (cale, { metoda = 'POST', mode = 'navigate', destination = 'document', date = null, formular = null, origine = ORIGINE, referrer = '' } = {}) => {
    let raspuns = null
    const asteptari = []
    const request = { url: origine + cale, method: metoda, mode, destination, referrer, formData: formular || (async () => date) }
    ascult.fetch({ request, respondWith: p => { raspuns = Promise.resolve(p) }, waitUntil: p => asteptari.push(p) })
    const r = raspuns ? await raspuns : undefined
    await Promise.all(asteptari)
    return { r, interceptat: !!raspuns }
  }
  const activeaza = async () => { let p = null; ascult.activate({ waitUntil: x => { p = x } }); await p }
  return { cs, ceas, cere, activeaza }
}
const fd = (campuri = {}, fisiere = []) => { const f = new FormData(); for (const [k, v] of Object.entries(campuri)) f.append(k, v); for (const x of fisiere) f.append('fisiere', x); return f }
const pdf = (nume = 'Deviz lot 2.pdf') => new File(['%PDF-1.7 continut de proba'], nume, { type: 'application/pdf' })
const idDin = r => /^https:\/\/erp\.exemplu\.test\/chat\/partajare\?id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(r.headers.get('location') || '')?.[1] || null

describe('service worker: „Partajare” din telefon (Web Share Target)', () => {
  it('POST-ul partajării: fișierele + textul în depozit (id aleator), 303 spre pagina de alegere; pagina citește exact ce a pus service worker-ul', async () => {
    const m = mediuPartajare()
    expect(await marcheazaCont(UA, m.cs)).toBe(true)                       // contul logat, notat de pagină
    const poza = new File([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3])], 'IMG_0001.jpg', { type: 'image/jpeg' })
    const { r, interceptat } = await m.cere('/chat/partajare-primire', {
      date: fd({ titlu: 'Raport săptămânal', text: 'Vezi raportul https://exemplu.test/r/1', url: 'https://exemplu.test/r/1' }, [pdf(), poza]) })
    expect(interceptat).toBe(true)
    expect(r.status).toBe(303)
    const id = idDin(r)
    expect(id).not.toBeNull()
    expect(m.cs.nume()).toEqual(['gazpet-partajare-cont', `gazpet-partajare-d-${id}`])
    const d = await citestePartajare(id, UA, { caches: m.cs, acum: T0 + 5000 })
    expect(d).toMatchObject({ stare: 'ok', creat: T0, titlu: 'Raport săptămânal', text: 'Vezi raportul https://exemplu.test/r/1', url: 'https://exemplu.test/r/1', peste: 0 })
    expect(d.fisiere.map(x => [x.n, x.nume, x.tip, x.marime])).toEqual([[0, 'Deviz lot 2.pdf', 'application/pdf', 26], [1, 'IMG_0001.jpg', 'image/jpeg', 7]])
    expect(await d.fisiere[0].fisier.text()).toBe('%PDF-1.7 continut de proba')
    expect([...new Uint8Array(await d.fisiere[1].fisier.arrayBuffer())]).toEqual([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3])
    // alt cont logat decât cel de la partajare: nu vede nimic, iar depozitul se șterge
    expect(await citestePartajare(id, UB, { caches: m.cs, acum: T0 + 5000 })).toEqual({ stare: 'lipsa' })
    expect(m.cs.depozite()).toEqual([])
    // două partajări = două id-uri diferite
    const a = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'unu' }) })).r)
    const b = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'doi' }) })).r)
    expect(a).not.toBe(b)
  })

  it('NU prinde: GET pe aceeași cale, fetch() dintr-o pagină, iframe, alte căi, altă origine (nimic în depozit)', async () => {
    const m = mediuPartajare()
    const date = fd({ text: 'x' }, [pdf()])
    // GET (o navigare obișnuită): regulile vechi, rețea întâi (aici fără rețea și fără shell → eroare de rețea), nimic în depozit
    expect((await m.cere('/chat/partajare-primire', { metoda: 'GET', date })).r.type).toBe('error')
    expect((await m.cere('/chat/partajare-primire', { mode: 'cors', destination: '', date })).interceptat).toBe(false)
    expect((await m.cere('/chat/partajare-primire', { mode: 'no-cors', destination: '', date })).interceptat).toBe(false)
    expect((await m.cere('/chat/partajare-primire', { destination: 'iframe', date })).interceptat).toBe(false)
    expect((await m.cere('/chat/partajare', { date })).interceptat).toBe(false)
    expect((await m.cere('/chat/partajare-primire/x', { date })).interceptat).toBe(false)
    expect((await m.cere('/chat/', { date })).interceptat).toBe(false)
    expect((await m.cere('/chat/partajare-primire', { date, origine: 'https://alt.exemplu.test' })).interceptat).toBe(false)
    expect(m.cs.nume()).toEqual([])
  })

  it('cel mult 10 fișiere (restul numărate); un fișier peste 25 MB: doar numele și mărimea (pagina spune motivul)', async () => {
    const m = mediuPartajare()
    const fis = Array.from({ length: 11 }, (_, i) => new File([`fisier ${i}`], `f${i}.txt`, { type: 'text/plain' }))
    const id = idDin((await m.cere('/chat/partajare-primire', { date: fd({}, fis) })).r)
    const d = await citestePartajare(id, UA, { caches: m.cs, acum: T0 })
    expect(d.fisiere.map(x => x.nume)).toEqual(['f0.txt', 'f1.txt', 'f2.txt', 'f3.txt', 'f4.txt', 'f5.txt', 'f6.txt', 'f7.txt', 'f8.txt', 'f9.txt'])
    expect(d.peste).toBe(1)
    const mare = new File([new Uint8Array(26214401)], 'Plan mare.pdf', { type: 'application/pdf' })
    const id2 = idDin((await m.cere('/chat/partajare-primire', { date: fd({}, [mare, pdf('Mic.pdf')]) })).r)
    const d2 = await citestePartajare(id2, UA, { caches: m.cs, acum: T0 })
    expect(d2.fisiere.map(x => [x.nume, x.marime, x.fisier === null])).toEqual([['Plan mare.pdf', 26214401, true], ['Mic.pdf', 26, false]])
    expect((await (await m.cs.open('gazpet-partajare-d-' + id2)).keys()).length).toBe(2)   // datele + fișierul mic
  })

  it('depozitele de peste o oră și cele fără date se șterg la următoarea partajare; cele recente și cache-ul aplicației rămân', async () => {
    const m = mediuPartajare()
    await m.cs.open('pontajpro-v2')
    await m.cs.open('gazpet-partajare-d-00000000-0000-4000-8000-00000000dead')   // rămas dintr-o scriere întreruptă (fără date)
    const vechi = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'vechi' }) })).r)
    m.ceas.t = T0 + 30 * 60000
    const recent = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'recent' }) })).r)
    expect(m.cs.depozite()).toHaveLength(2)                // cel fără date a plecat deja; „vechi” are 30 de minute
    m.ceas.t = T0 + 60 * 60000                             // exact o oră: „vechi” a expirat
    const nou = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'nou' }) })).r)
    expect(m.cs.depozite().sort()).toEqual([`gazpet-partajare-d-${recent}`, `gazpet-partajare-d-${nou}`].sort())
    expect(m.cs.nume()).toContain('pontajpro-v2')
    expect(vechi).not.toBe(recent)
    // și pagina refuză un depozit expirat (și îl șterge)
    expect(await citestePartajare(recent, null, { caches: m.cs, acum: T0 + 90 * 60000 })).toEqual({ stare: 'expirat' })
    expect(m.cs.depozite()).toEqual([`gazpet-partajare-d-${nou}`])
  })

  it('spațiu plin la un fișier: depozitul parțial se șterge, 303 spre pagină cu ?eroare=spatiu; formular ilizibil → ?eroare=citire', async () => {
    const m = mediuPartajare({ cadePut: (n, u) => u.endsWith('/chat/__partajare/f/1') })
    const { r } = await m.cere('/chat/partajare-primire', { date: fd({}, [pdf('A.pdf'), pdf('B.pdf')]) })
    expect([r.status, r.headers.get('location')]).toEqual([303, ORIGINE + '/chat/partajare?eroare=spatiu'])
    expect(m.cs.depozite()).toEqual([])
    const m2 = mediuPartajare()
    const { r: r2 } = await m2.cere('/chat/partajare-primire', { formular: async () => { throw new TypeError('corp stricat') } })
    expect([r2.status, r2.headers.get('location')]).toEqual([303, ORIGINE + '/chat/partajare?eroare=citire'])
    expect(m2.cs.depozite()).toEqual([])
  })

  it('fără marcaj de cont (nimeni logat la partajare): depozitul are cont necunoscut și îl vede contul care intră după', async () => {
    const m = mediuPartajare()
    const id = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'fără cont' }) })).r)
    expect((await citestePartajare(id, UB, { caches: m.cs, acum: T0 })).stare).toBe('ok')
    // marcajul șters la ieșire: următoarea partajare nu mai poartă contul vechi
    await marcheazaCont(UA, m.cs)
    await stergeToatePartajarile(m.cs)
    expect(m.cs.nume()).toEqual([])
    const id2 = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'după ieșire' }) })).r)
    expect((await citestePartajare(id2, UB, { caches: m.cs, acum: T0 })).stare).toBe('ok')
  })

  it('activarea unei versiuni noi a service worker-ului: depozitele (și cu expediere) și marcajul contului rămân; cache-urile vechi pleacă', async () => {
    const m = mediuPartajare()
    await marcheazaCont(UA, m.cs)
    const id = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'în lucru' }, [pdf()]) })).r)
    const id2 = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'trimisă' }) })).r)
    await (await m.cs.open('gazpet-partajare-d-' + id2)).put('/chat/__partajare/expediere', new Response(JSON.stringify({ v: 1, trimis: T0 })))
    for (const n of ['pontajpro-v1', 'pontajpro-v2', 'altceva', 'gazpet-altceva']) await m.cs.open(n)
    await m.activeaza()
    expect(m.cs.nume()).toEqual(['gazpet-partajare-cont', `gazpet-partajare-d-${id}`, `gazpet-partajare-d-${id2}`, 'pontajpro-v2'].sort())
    const d = await citestePartajare(id, UA, { caches: m.cs, acum: T0 + 1000 })
    expect([d.stare, d.text, await d.fisiere[0].fisier.text()]).toEqual(['ok', 'în lucru', '%PDF-1.7 continut de proba'])
  })

  it('POST cu referrer de ALTĂ origine: refuz (303 cu mesaj), formularul nici nu se citește; fără referrer / aceeași origine: primit', async () => {
    const m = mediuPartajare()
    let citiri = 0
    const formular = async () => { citiri++; return fd({ text: 'din altă parte' }, [pdf()]) }
    for (const referrer of ['https://alt.exemplu.test/pagina', 'http://erp.exemplu.test/chat/', 'https://erp.exemplu.test.alt.test/', 'nu e adresă']) {
      const { r, interceptat } = await m.cere('/chat/partajare-primire', { formular, referrer })
      expect([referrer, interceptat, r.status, r.headers.get('location')]).toEqual([referrer, true, 303, ORIGINE + '/chat/partajare?eroare=strain'])
    }
    expect(citiri).toBe(0)
    expect(m.cs.depozite()).toEqual([])
    for (const referrer of ['', 'about:client', ORIGINE + '/chat/']) expect(idDin((await m.cere('/chat/partajare-primire', { formular, referrer })).r)).not.toBeNull()
    expect(citiri).toBe(3)
  })

  it('cel mult 3 partajări nealese (cele mai noi); o expediere (Trimite apăsat) nu intră la număr și rămâne 7 zile', async () => {
    const m = mediuPartajare()
    const ids = []
    for (let i = 0; i < 4; i++) { m.ceas.t = T0 + i * 60000; ids.push(idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'p' + i }) })).r)) }
    const dep = l => l.map(x => 'gazpet-partajare-d-' + x).sort()
    expect(m.cs.depozite().sort()).toEqual(dep(ids.slice(1)))
    // ids[1] trimisă (expedierea scrisă de pagină): după 2 ore nealesele vechi pleacă, ea rămâne
    await (await m.cs.open('gazpet-partajare-d-' + ids[1])).put('/chat/__partajare/expediere', new Response(JSON.stringify({ v: 1, trimis: T0 + 60000 })))
    m.ceas.t = T0 + 2 * 3600000
    const nou = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'nou' }) })).r)
    expect(m.cs.depozite().sort()).toEqual(dep([ids[1], nou]))
    // încă 3 nealese peste ea: expedierea nu ia locul niciuneia
    const alte = []
    for (let i = 0; i < 3; i++) { m.ceas.t = T0 + 2 * 3600000 + (i + 1) * 1000; alte.push(idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'a' + i }) })).r)) }
    expect(m.cs.depozite().sort()).toEqual(dep([ids[1], ...alte]))
    // 7 zile după Trimite (chat-ul nedeschis): se șterge și ea
    m.ceas.t = T0 + 60000 + 604800000 - 1
    const x1 = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'x1' }) })).r)
    expect(m.cs.depozite()).toContain('gazpet-partajare-d-' + ids[1])
    m.ceas.t = T0 + 60000 + 604800000
    const x2 = idDin((await m.cere('/chat/partajare-primire', { date: fd({ text: 'x2' }) })).r)
    expect(m.cs.depozite().sort()).toEqual(dep([x1, x2]))
  })

  it('notificările push și cache-ul rămân neatinse: tot ce e înaintea părții de partajare e identic cu sw.js din origin/main (b1382ea2), în afara activării', () => {
    // amprenta (LF, fără rândul gol final) a fișierului întreg de pe origin/main, calculată separat cu git show | tr -d '\r' | sha256sum
    const inainte = faraSchimbareaActivarii(COD.replace(/\r\n/g, '\n')).split('// ─── Chat Web Gazpet: „Partajare” din telefon')[0].trimEnd()
    expect(createHash('sha256').update(inainte).digest('hex')).toBe('e64900e1e6ecb755d77a609ec46effe62933c48f34a8e20359b546d3c1e061a3')
  })

  it('paritate: numele și limitele din sw.js sunt aceleași cu ale paginii (chatPartajare.js)', () => {
    const dinSw = Object.fromEntries([...COD.matchAll(/^const (PARTAJARE_[A-Z_]+) = ('[^'\r\n]*'|\d+)(?=[ \r\n])/gm)].map(([, k, v]) => [k, v.startsWith("'") ? v.slice(1, -1) : Number(v)]))
    expect(Object.keys(dinSw).sort()).toEqual(['PARTAJARE_CHEIE_CONT', 'PARTAJARE_CHEIE_DATE', 'PARTAJARE_CHEIE_EXPEDIERE', 'PARTAJARE_CHEIE_FISIER', 'PARTAJARE_CONT',
      'PARTAJARE_DEPOZIT', 'PARTAJARE_DURATA_MS', 'PARTAJARE_MAX_FISIERE', 'PARTAJARE_MAX_NEALESE', 'PARTAJARE_MAX_OCTETI', 'PARTAJARE_MAX_TEXT', 'PARTAJARE_PAGINA',
      'PARTAJARE_PASTRARE_MS', 'PARTAJARE_PREFIX', 'PARTAJARE_PRIMIRE'])
    for (const [k, v] of Object.entries(dinSw)) expect([k, P[k]]).toEqual([k, v])
    // valorile scrise de mână (contractul): 10 fișiere, 25 MB, 4000 de caractere, o oră, 3 nealese, 24 de ore (pagina), 7 zile (service worker)
    expect([P.PARTAJARE_MAX_FISIERE, P.PARTAJARE_MAX_OCTETI, P.PARTAJARE_MAX_TEXT, P.PARTAJARE_DURATA_MS, P.PARTAJARE_MAX_NEALESE, P.PARTAJARE_EXPEDIERE_MS, P.PARTAJARE_PASTRARE_MS])
      .toEqual([10, 26214400, 4000, 3600000, 3, 86400000, 604800000])
    // depozitele și marcajul contului poartă prefixul păstrat la activare
    expect([P.PARTAJARE_DEPOZIT, P.PARTAJARE_CONT].every(n => n.startsWith(P.PARTAJARE_PREFIX))).toBe(true)
  })
})
