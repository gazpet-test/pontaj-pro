// „Am uitat parola”: PRIMUL import (modulele se evaluează în ordinea importurilor). Linkul din mail (#token_hash=… / #access_token=…
// &type=recovery) se ține în memorie și se șterge din adresă ÎNAINTE ca App.jsx să creeze clienții Supabase (care l-ar folosi ca sesiune
// și ar deschide ERP-ul) și înaintea Sentry.init. Vezi src/parola/parolaLogica.js.
import { tintaRecuperareHostChat } from './parola/parolaPreluareTimpurie.js'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import * as Sentry from '@sentry/react'
import App from './App.jsx'
// Redări teren (01.11.2026, review Jakarinos P1-4 / P2-3): tokenul public din /redari/raspuns/<token> NU ajunge în telemetrie —
// src/redari/sentryScrub.js (testat în sentryScrub.test.js) redactează URL-uri, variante %2F, `p_token`, chei, la orice adâncime.
import { scrubSentryEvent, scrubSentrySpan, esteDinFormularulPublic } from './redari/sentryScrub.js'
// Redări (03.11.2026): pe redari.gazpet.ro se deschid doar paginile publice; orice altă cale merge pe domeniul principal
import { tintaRedirectHostPublic, HOST_PUBLIC_REDARI } from './redari/domeniuPublic.js'
// Portal angajat F1d: preluarea codului de activare din adresa QR (vezi mai jos, înaintea Sentry.init)
import { preiaCodDinAdresa } from './portal/portalIntrareLogica.js'
import { preiaTokenSemnatura } from './semnaturaPreluare.js'
import { tintaRadacinaHostChat, tintaErpDeLaHostChat } from './chat/chatHost.js'

// Chat Web Gazpet: pe adresa proprie a chat-ului (src/chat/chatHost.js, HOST_CHAT), „/” duce la /chat/, iar căile ERP-ului pe domeniul
// principal. Ținta se calculează AICI, înainte ca preluările de mai jos să șteargă codul / tokenul din adresă (altfel s-ar pierde la mutare);
// rămâne doar în memorie, iar mutarea se face mai jos, cu adresa curată pentru telemetrie.
const tintaHostChat = tintaRadacinaHostChat(window.location) || tintaErpDeLaHostChat(window.location)

// Portal angajat F1d: codul de activare din adresa QR (/portal#cod=…) se preia în memorie și se ȘTERGE din adresă ÎNAINTEA telemetriei
// (Sentry.init de mai jos vede deja adresa curată: codul nu ajunge în tranzacții, breadcrumb-uri, istoric sau Referer)
preiaCodDinAdresa(window.location, window.history)
// Semnătura pe telefon (/s#<token>): tokenul se preia în memorie și se ȘTERGE din adresă tot ÎNAINTEA telemetriei (src/semnaturaPreluare.js)
preiaTokenSemnatura(window.location, window.history)

// Forțează tema întunecată pentru controalele native (dropdown-uri select,
// scrollbars, input-uri) pe tot ERP-ul, indiferent de setarea OS light/dark.
document.documentElement.style.colorScheme = 'dark'

Sentry.init({
  beforeSend: scrubSentryEvent,
  beforeSendTransaction: scrubSentryEvent,
  // Jakarinos r7 P1-1: spanurile INP sunt envelope-uri separate care ocolesc beforeSend* și nu pot fi eliminate din beforeSendSpan →
  // INP oprit; fără tracing pe formularul public; beforeSendSpan redactează ce mai trece (spanuri copil ale tranzacțiilor)
  beforeSendSpan: scrubSentrySpan,
  dsn: 'https://78d9760da35bcd9f1271f8d782682e4f@o4511469034864640.ingest.de.sentry.io/4511469069729872',
  integrations: [Sentry.browserTracingIntegration({ enableInp: false })],
  tracesSampler: () => (esteDinFormularulPublic(null) ? 0 : 0.1),
  environment: import.meta.env.MODE,
  enabled: import.meta.env.PROD,
  // 08.09.2026: zgomot din browserele in-app (Facebook/Instagram/TikTok injectează scripturi proprii — „Java object is gone”,
  // iabjs://…) — nu sunt erori ale platformei; nu ne trezesc pe mail
  ignoreErrors: [/Java object is gone/i, /postMessage/i, /iabjs:\/\//i, /ResizeObserver loop/i],
  denyUrls: [/^iabjs:\/\//i, /fbcdn\.net/i, /connect\.facebook\.net/i, /_next-live\//i, /vercel\.live/i],
})

// A doua barieră după regula din vercel.json: cale ERP pe host-ul public → domeniul principal, fără să pornească aplicația.
// Pe adresa chat-ului: ținta calculată sus, tot fără să pornească ERP-ul.
const tintaErp = tintaRedirectHostPublic(window.location) || tintaRecuperareHostChat || tintaHostChat
const pePublic = window.location.hostname.toLowerCase() === HOST_PUBLIC_REDARI

// PWA: service worker doar în producție (în dev ar încurca hot-reload-ul); nu pe host-ul public Redări
if (import.meta.env.PROD && !pePublic && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

if (tintaErp) window.location.replace(tintaErp)
else ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
