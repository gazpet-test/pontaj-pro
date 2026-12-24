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
