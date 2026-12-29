// Service worker PontajPRO + Chat Web Gazpet — minim și sigur (unul singur pentru tot domeniul).
// Regula de aur: paginile (navigațiile) mereu network-first (deploy-urile ajung instant); doar /assets/ (fișiere cu hash, imuabile) și
// iconițele sunt cache-first. Manifestele sunt network-first (numele / iconițele aplicației instalate se schimbă fără reinstalare).
// Se păstrează DOAR răspunsurile reușite, ale noastre, nedirecționate (un 404 / 500 / pagină de eroare nu devine „shell” offline).
// Două shell-uri: /chat.html pentru /chat și /chat/... (Chat Web Gazpet), /index.html pentru restul (ERP).
const VER = 'pontajpro-v2'
const PARTAJARE_PREFIX = 'gazpet-partajare-'             // depozitele „Partajare” + marcajul contului (mai jos): date ale omului, nu cache de versiune
const SHELL_ERP = '/index.html'
const SHELL_CHAT = '/chat.html'

// și /chat.html deschis direct e pagina chat-ului (altfel HTML-ul lui ar ajunge shell-ul ERP-ului)
const esteCaleChat = p => p === '/chat' || p === SHELL_CHAT || p.startsWith('/chat/')
const bunDePastrat = r => !!r && r.ok && r.status === 200 && r.type === 'basic' && !r.redirected
const esteHtml = r => /^text\/html\b/i.test(r.headers.get('content-type') || '')
const pastreaza = (cheie, r) => { const c = r.clone(); return caches.open(VER).then(x => x.put(cheie, c)).catch(() => {}) }

self.addEventListener('install', () => { self.skipWaiting() })

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VER && !k.startsWith(PARTAJARE_PREFIX)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return // Supabase & co. rămân direct pe rețea
  if (url.pathname.startsWith('/api/')) return // funcțiile serverului nu trec prin cache

  // Navigații: rețea întâi; offline → shell-ul aplicației potrivite (chat sau ERP), dacă a fost salvat vreodată
  if (req.mode === 'navigate') {
    const shell = esteCaleChat(url.pathname) ? SHELL_CHAT : SHELL_ERP
    e.respondWith(
      fetch(req)
        .then(r => { if (bunDePastrat(r) && esteHtml(r)) e.waitUntil(pastreaza(shell, r)); return r })
        .catch(() => caches.match(shell).then(hit => hit || Response.error()))
    )
    return
  }

  // Manifestele: rețea întâi, cache doar offline
  if (url.pathname.endsWith('.webmanifest')) {
    e.respondWith(
      fetch(req)
        .then(r => { if (bunDePastrat(r)) e.waitUntil(pastreaza(req, r)); return r })
        .catch(() => caches.match(req).then(hit => hit || Response.error()))
    )
    return
  }

  // Asset-uri hash-uite de Vite și iconițele: cache-first
  if (url.pathname.startsWith('/assets/') || /\.png$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(r => {
        if (bunDePastrat(r)) e.waitUntil(pastreaza(req, r))
        return r
      }))
    )
  }
})

// ─── Chat Web Gazpet: notificări cu aplicația închisă (Web Push; docs/chat/CHAT_PUSH.md) ───
// Partea de mai sus (cache, versiune) NU se schimbă: aplicațiile deja instalate primesc doar cele două ascultătoare noi.
// Conținutul (de la funcția edge chat-push): { v: 1, c: chat, m: mesaj, t: titlu, b: text, n: necitite } sau { v: 1, proba: true, t, b, n }.
// Fiecare push ARATĂ ceva (cerința browserelor); dacă exact acea conversație e pe ecran (fereastră vizibilă și activă), notificarea e
// tăcută și se închide imediat. Eticheta = conversația („chat-<id>”, ca la notificările paginii): una o înlocuiește pe cealaltă.
const PUSH_VIZIBIL = 'gazpet-chat-vizibil'
const PUSH_DESCHIDE = 'gazpet-chat-deschide'
const PUSH_ICON = '/chat/icon-192.png'
const PUSH_TITLU = 'Chat Web Gazpet'
const idChat = x => (Number.isSafeInteger(x) && x > 0 ? x : null)
const textScurt = (s, max) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, max) : null)

/** conținutul push-ului, validat; null = ilizibil (se arată o notificare generală) */
function continutPush(e) {
  let d = null
  try { d = e.data ? e.data.json() : null } catch { d = null }
  if (!d || typeof d !== 'object' || d.v !== 1) return null
  const n = Number.isInteger(d.n) && d.n >= 0 ? Math.min(d.n, 999) : null
  if (d.proba === true) return { proba: true, titlu: textScurt(d.t, 80) || PUSH_TITLU, text: textScurt(d.b, 200) || 'Notificările merg pe acest dispozitiv.', n: null }
  const chat = idChat(d.c)
  if (!chat) return null
  return { chat, titlu: textScurt(d.t, 80) || PUSH_TITLU, text: textScurt(d.b, 200) || 'Mesaj nou', n }
}

const ferestreChat = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  .then(l => l.filter(c => { try { return esteCaleChat(new URL(c.url).pathname) } catch { return false } }))
  .catch(() => [])

/** întreabă o fereastră (MessageChannel); null dacă nu răspunde în ms */
function intreaba(client, mesaj, ms) {
  return new Promise(res => {
    let gata = false
    const t = setTimeout(() => { if (!gata) { gata = true; res(null) } }, ms)
    try {
      const canal = new MessageChannel()
      canal.port1.onmessage = ev => { if (!gata) { gata = true; clearTimeout(t); res(ev.data || null) } }
      client.postMessage(mesaj, [canal.port2])
    } catch { if (!gata) { gata = true; clearTimeout(t); res(null) } }
  })
}

async function conversatiaPeEcran(chat) {
  for (const c of await ferestreChat()) {
    if (c.visibilityState !== 'visible' || c.focused !== true) continue
    const r = await intreaba(c, { tip: PUSH_VIZIBIL, chatId: chat }, 500)
    if (r && r.chatId === chat && r.vizibil === true) return true
  }
  return false
}

function insignaPush(n) {
  try {
    const nav = self.navigator
    if (n > 0 && nav && typeof nav.setAppBadge === 'function') return Promise.resolve(nav.setAppBadge(n)).catch(() => {})
    if (n === 0 && nav && typeof nav.clearAppBadge === 'function') return Promise.resolve(nav.clearAppBadge()).catch(() => {})
  } catch { /* fără iconiță cu număr */ }
  return Promise.resolve()
}

async function arataPush(e) {
  const d = continutPush(e)
  const reg = self.registration
  if (!d) return reg.showNotification(PUSH_TITLU, { body: 'Ai un mesaj nou.', tag: 'chat', icon: PUSH_ICON, data: { chatId: null } })
  if (d.proba) return reg.showNotification(d.titlu, { body: d.text, tag: 'chat-proba', icon: PUSH_ICON, data: { chatId: null } })
  if (d.n != null) await insignaPush(d.n)
  const tag = 'chat-' + d.chat
  if (await conversatiaPeEcran(d.chat)) {
    await reg.showNotification(d.titlu, { body: d.text, tag, silent: true, icon: PUSH_ICON, data: { chatId: d.chat } })
    const l = await reg.getNotifications({ tag }).catch(() => [])
    for (const x of l) { try { x.close() } catch { /* nimic */ } }
    return undefined
  }
  return reg.showNotification(d.titlu, { body: d.text, tag, renotify: true, icon: PUSH_ICON, badge: PUSH_ICON, data: { chatId: d.chat } })
}

self.addEventListener('push', (e) => {
  e.waitUntil(arataPush(e).catch(() => self.registration.showNotification(PUSH_TITLU, { body: 'Ai un mesaj nou.', tag: 'chat', icon: PUSH_ICON, data: { chatId: null } })))
})

// clic pe notificare: fereastra chat-ului deja deschisă vine în față și deschide conversația (fără reîncărcare); altfel o fereastră nouă
async function deschideDinNotificare(data) {
  const chat = idChat(Number(data && data.chatId))
  const url = new URL(chat ? '/chat/c/' + chat : '/chat/', location.origin).href
  const l = await ferestreChat()
  const c = l.find(x => x.focused === true) || l.find(x => x.visibilityState === 'visible') || l[0]
  if (c) {
    try { await c.focus() } catch { /* nimic */ }
    if (!chat) return undefined
    const r = await intreaba(c, { tip: PUSH_DESCHIDE, chatId: chat }, 1000)
    if (r && r.deschis === true) return undefined
    try { if (typeof c.navigate === 'function' && await c.navigate(url)) return undefined } catch { /* fereastră necontrolată */ }
  }
  return self.clients.openWindow(url)
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(deschideDinNotificare(e.notification.data).catch(() => self.clients.openWindow('/chat/')))
})

// ─── Chat Web Gazpet: „Partajare” din telefon (Web Share Target; share_target din /chat/manifest.webmanifest) ───
// Mai sus (cache, notificări) s-a schimbat un singur lucru: activarea nu mai șterge cache-urile PARTAJARE_PREFIX (depozitele de aici).
// Aici un ascultător SEPARAT prinde DOAR POST-ul pe /chat/partajare-primire venit ca navigare de pagină (meniul Partajare al telefonului
// deschide aplicația instalată). Fișierele (cel mult 10) și textul se pun într-un depozit local temporar (Cache Storage: un cache pe
// partajare, cu id aleator), apoi răspuns 303 spre pagina de alegere. De aici NU pleacă nimic: trimiterea o face omul din pagină (alege
// conversația + Trimite). Partajarea nealeasă expiră după o oră și rămân cel mult 3 nealese (curățate la următoarea partajare și de
// pagină). După Trimite, depozitul poartă EXPEDIEREA: pagina o reia până la confirmarea serverului și o șterge după 24 de ore (cu mesaj);
// aici se șterge doar după 7 zile (chat-ul nedeschis). Contul logat la momentul partajării (marcajul scris de pagină) se notează, ca alt
// cont să nu-l vadă. Aceleași nume și limite ca în src/chat/chatPartajare.js (testul de paritate din sw.test.js).
const PARTAJARE_PRIMIRE = '/chat/partajare-primire'
const PARTAJARE_PAGINA = '/chat/partajare'
const PARTAJARE_DEPOZIT = 'gazpet-partajare-d-'          // + id: un cache pe partajare
const PARTAJARE_CONT = 'gazpet-partajare-cont'           // cache-ul marcajului contului logat (scris / șters de pagină)
const PARTAJARE_CHEIE_DATE = '/chat/__partajare/date'
const PARTAJARE_CHEIE_FISIER = '/chat/__partajare/f/'
const PARTAJARE_CHEIE_CONT = '/chat/__partajare/cont'
const PARTAJARE_CHEIE_EXPEDIERE = '/chat/__partajare/expediere'   // scrisă de pagină la Trimite
const PARTAJARE_MAX_FISIERE = 10
const PARTAJARE_MAX_OCTETI = 26214400                    // 25 MB, ca documentele; peste = doar numele și mărimea (pagina spune motivul)
const PARTAJARE_MAX_TEXT = 4000
const PARTAJARE_DURATA_MS = 3600000                      // o oră (nealeasă)
const PARTAJARE_PASTRARE_MS = 604800000                  // 7 zile (expedierea nereluată de pagină)
const PARTAJARE_MAX_NEALESE = 3
const PARTAJARE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function idPartajareNou() {
  const c = self.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID().toLowerCase()
  const b = new Uint8Array(16)
  c.getRandomValues(b)
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const textPartajat = v => (typeof v === 'string' ? v.slice(0, PARTAJARE_MAX_TEXT) : '')
const sprePagina = sufix => Response.redirect(new URL(PARTAJARE_PAGINA + sufix, location.origin).href, 303)

async function contulMarcat() {
  try {
    const r = await (await caches.open(PARTAJARE_CONT)).match(PARTAJARE_CHEIE_CONT)
    const d = r ? await r.json() : null
    const cont = d && typeof d.cont === 'string' ? d.cont.toLowerCase() : null
    return cont && PARTAJARE_UUID.test(cont) ? cont : null
  } catch { return null }
}

// partajările NEALESE expirate (peste o oră), din viitor sau fără date (rămase dintr-o scriere întreruptă) se șterg, iar dintre cele
// valabile rămân cele mai noi MAX_NEALESE − 1 (cu cea care vine: cel mult MAX_NEALESE). Expedierile (Trimite apăsat) nu intră la număr
// și se șterg aici doar după 7 zile; până atunci le reia / le închide pagina.
async function curataPartajariVechi(acum) {
  let nume = []
  try { nume = (await caches.keys()).filter(k => k.startsWith(PARTAJARE_DEPOZIT)) } catch { return }
  const nealese = []
  for (const n of nume) {
    let creat = NaN, trimis = null
    try {
      const c = await caches.open(n)
      const e = await c.match(PARTAJARE_CHEIE_EXPEDIERE)
      if (e) { const x = await e.json(); trimis = x && x.v === 1 && Number.isSafeInteger(x.trimis) ? x.trimis : NaN }
      const r = await c.match(PARTAJARE_CHEIE_DATE)
      creat = r ? Number((await r.json()).creat) : NaN
    } catch { creat = NaN; trimis = null }
    if (trimis !== null) {
      if (!(Number.isSafeInteger(trimis) && trimis <= acum + 60000 && acum - trimis < PARTAJARE_PASTRARE_MS)) await caches.delete(n).catch(() => {})
    } else if (!(Number.isSafeInteger(creat) && creat <= acum + 60000 && acum - creat < PARTAJARE_DURATA_MS)) await caches.delete(n).catch(() => {})
    else nealese.push({ n, creat })
  }
  nealese.sort((a, b) => b.creat - a.creat)
  for (const x of nealese.slice(PARTAJARE_MAX_NEALESE - 1)) await caches.delete(x.n).catch(() => {})
}

async function primestePartajare(req) {
  const acum = Date.now()
  await curataPartajariVechi(acum)
  let form
  try { form = await req.formData() } catch { return sprePagina('?eroare=citire') }
  const id = idPartajareNou()
  const nume = PARTAJARE_DEPOZIT + id
  try {
    const cache = await caches.open(nume)
    const fisiere = form.getAll('fisiere').filter(f => f && typeof f === 'object' && typeof f.size === 'number')
    const lista = []
    const date = { v: 1, creat: acum, cont: await contulMarcat(), titlu: textPartajat(form.get('titlu')), text: textPartajat(form.get('text')),
      url: textPartajat(form.get('url')), fisiere: lista, peste: Math.max(0, fisiere.length - PARTAJARE_MAX_FISIERE), complet: false }
    const scrieDate = () => cache.put(PARTAJARE_CHEIE_DATE, new Response(JSON.stringify(date), { headers: { 'content-type': 'application/json' } }))
    await scrieDate()             // întâi datele (cu „complet: false”): o scriere întreruptă nu arată ca o partajare întreagă
    for (const [n, f] of fisiere.slice(0, PARTAJARE_MAX_FISIERE).entries()) {
      const el = { n, nume: typeof f.name === 'string' ? f.name.slice(0, 300) : '', tip: typeof f.type === 'string' ? f.type.slice(0, 120) : '', marime: f.size, salvat: false }
      if (f.size > 0 && f.size <= PARTAJARE_MAX_OCTETI) {
        await cache.put(PARTAJARE_CHEIE_FISIER + n, new Response(f, { headers: { 'content-type': el.tip || 'application/octet-stream' } }))
        el.salvat = true
      }
      lista.push(el)
    }
    date.complet = true
    await scrieDate()
    return sprePagina('?id=' + id)
  } catch {
    await caches.delete(nume).catch(() => {})
    return sprePagina('?eroare=spatiu')
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  // doar navigarea de pagină (nu fetch() dintr-o pagină, nu un iframe): o pagină străină nu poate umple depozitul pe ascuns
  if (req.method !== 'POST' || req.mode !== 'navigate' || req.destination !== 'document') return
  let url
  try { url = new URL(req.url) } catch { return }
  if (url.origin !== location.origin || url.pathname !== PARTAJARE_PRIMIRE) return
  // inițiatorul: partajarea din meniul telefonului e o navigare pornită de browser, FĂRĂ referrer; un formular trimis dintr-o pagină
  // străină poartă de regulă adresa ei → refuz, nimic citit sau păstrat. CE NU SE POATE DEOSEBI aici: o pagină străină cu
  // referrerpolicy="no-referrer" arată la fel (referrer gol; antetele Sec-Fetch-* nu se văd în service worker, iar clientId-ul unei
  // navigări e gol în ambele cazuri). Plasa pentru ea: conținutul stă doar în depozit (cel mult 3 nealese, o oră), nu poate alege
  // conversația și nu pleacă nimic fără alegerea omului + Trimite.
  if (!referrerPermis(req.referrer)) { e.respondWith(Promise.resolve(sprePagina('?eroare=strain'))); return }
  e.respondWith(primestePartajare(req).catch(() => sprePagina('?eroare=citire')))
})
function referrerPermis(r) {
  if (!r || r === 'about:client') return true               // fără referrer (partajarea reală) / implicit
  try { return new URL(r).origin === location.origin } catch { return false }
}
