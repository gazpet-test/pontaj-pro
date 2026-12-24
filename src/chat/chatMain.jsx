// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: intrarea paginii /chat/ (chat.html). Aplicație separată de ERP (alt pachet, alt manifest), cu aceeași sesiune
// Supabase (pe chat.gazpet.ro: intrare separată de ERP, o dată pe dispozitiv) și același motor de chat ca panoul din ERP. Panoul ERP NU se montează aici.
// ════════════════════════════════════════════════════════════════════════════
// PRIMUL import: un link „Am uitat parola” ajuns aici se scoate din adresă înaintea clientului Supabase / Sentry și merge la /parola-noua
import { tintaRecuperareChat } from '../parola/chatPreluareTimpurie.js'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import * as Sentry from '@sentry/react'
import { scrubSentryEvent, scrubSentrySpan } from '../redari/sentryScrub.js'
import { tintaRedirectHostPublic, HOST_PUBLIC_REDARI } from '../redari/domeniuPublic.js'
import { tintaChatDeLaErp } from './chatHost.js'
import ChatWebApp from './ChatWebApp.jsx'

// aceeași telemetrie curățată ca ERP-ul (fără conținutul mesajelor: Sentry primește doar erorile, nu starea)
Sentry.init({
  beforeSend: scrubSentryEvent,
  beforeSendTransaction: scrubSentryEvent,
  beforeSendSpan: scrubSentrySpan,
  dsn: 'https://78d9760da35bcd9f1271f8d782682e4f@o4511469034864640.ingest.de.sentry.io/4511469069729872',
  integrations: [Sentry.browserTracingIntegration({ enableInp: false })],
  tracesSampleRate: 0.1,
  environment: import.meta.env.MODE,
  enabled: import.meta.env.PROD,
  initialScope: { tags: { aplicatie: 'chat-web' } },
  ignoreErrors: [/Java object is gone/i, /postMessage/i, /iabjs:\/\//i, /ResizeObserver loop/i],
  denyUrls: [/^iabjs:\/\//i, /fbcdn\.net/i, /connect\.facebook\.net/i, /_next-live\//i, /vercel\.live/i],
})

// host-ul public Redări nu servește chat-ul (regula din vercel.json o face întâi; aici a doua barieră)
// chat-ul deschis pe domeniul ERP-ului (linkuri / iconițe vechi) se mută pe adresa proprie, la aceeași conversație
const tinta = tintaRedirectHostPublic(window.location) || tintaChatDeLaErp(window.location)
const pePublic = window.location.hostname.toLowerCase() === HOST_PUBLIC_REDARI

// același service worker ca ERP-ul (/sw.js): pentru chat are shell-ul lui (/chat.html)
if (import.meta.env.PROD && !pePublic && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}

// linkul „Am uitat parola” are întâietate: a plecat deja spre /parola-noua (chatPreluareTimpurie.js), cu tot cu fragmentul lui
if (tintaRecuperareChat) { /* nu pornește chat-ul și nu se schimbă ținta */ }
else if (tinta) window.location.replace(tinta)
else ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename="/chat">
      <ChatWebApp />
    </BrowserRouter>
  </React.StrictMode>,
)
