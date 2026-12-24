// Service worker PontajPRO + Chat Web Gazpet — minim și sigur (unul singur pentru tot domeniul).
// Regula de aur: paginile (navigațiile) mereu network-first (deploy-urile ajung instant); doar /assets/ (fișiere cu hash, imuabile) și
// iconițele sunt cache-first. Manifestele sunt network-first (numele / iconițele aplicației instalate se schimbă fără reinstalare).
// Se păstrează DOAR răspunsurile reușite, ale noastre, nedirecționate (un 404 / 500 / pagină de eroare nu devine „shell” offline).
// Două shell-uri: /chat.html pentru /chat și /chat/... (Chat Web Gazpet), /index.html pentru restul (ERP).
const VER = 'pontajpro-v2'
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
      .then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k))))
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
