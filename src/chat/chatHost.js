// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: adresa proprie chat.gazpet.ro (24.12.2026). Motivul: pe aceeași adresă cu ERP-ul, aplicația ERP
// instalată (scope „/”) cuprinde „/chat/” și iconița ei putea deschide chat-ul. Adresa se scrie DOAR aici, în HOST_CHAT:
//   - pe acel host, „/” duce la /chat/, iar orice cale a ERP-ului duce pe domeniul principal (main.jsx, înainte să pornească ERP-ul);
//   - /chat/... deschis pe domeniul principal duce la aceeași conversație pe adresa proprie (chatMain.jsx, înainte să pornească chat-ul);
//   - legătura din panoul ERP deschide chat-ul pe acel host, iar cea din chat duce înapoi la ERP (ORIGINE_ERP).
// Pe adresele de probă (previzualizări, local) nu se redirecționează nimic. Cu HOST_CHAT gol, chat-ul trăiește la /chat/ pe adresa ERP.
// ════════════════════════════════════════════════════════════════════════════
import { ORIGINE_ERP } from '../redari/domeniuPublic.js'

export const HOST_CHAT = 'chat.gazpet.ro'
export const CALE_CHAT = '/chat/'

const normal = h => String(h || '').trim().toLowerCase().replace(/\.$/, '')

/** suntem pe adresa proprie a chat-ului (host = HOST_CHAT, dacă e ales) */
export const esteHostChat = (loc, host = HOST_CHAT) => !!normal(host) && normal(loc?.hostname) === normal(host)

/** pe adresa proprie, rădăcina „/” (cu sau fără query / fragment) duce la /chat/; altfel null (nimic de făcut) */
export function tintaRadacinaHostChat(loc, host = HOST_CHAT) {
  if (!esteHostChat(loc, host)) return null
  return (loc.pathname || '/') === '/' ? CALE_CHAT + (loc.search || '') + (loc.hash || '') : null
}

const coada = loc => (loc.search || '') + (loc.hash || '')

/** pe adresa proprie, o cale a ERP-ului (nu „/”, nu /chat, nu /chat/...) → aceeași cale pe domeniul principal; altfel null */
export function tintaErpDeLaHostChat(loc, host = HOST_CHAT) {
  if (!esteHostChat(loc, host)) return null
  const cale = loc.pathname || '/'
  if (cale === '/' || cale === '/chat' || cale === '/chat.html' || cale.startsWith(CALE_CHAT)) return null
  return ORIGINE_ERP + cale + coada(loc)
}

/** chat-ul deschis pe domeniul principal al ERP-ului → aceeași pagină pe adresa proprie; altfel null (previzualizări, local) */
export function tintaChatDeLaErp(loc, host = HOST_CHAT) {
  if (!normal(host) || normal(loc?.hostname) !== normal(new URL(ORIGINE_ERP).hostname)) return null
  const cale = String(loc.pathname || '').startsWith(CALE_CHAT) ? loc.pathname : CALE_CHAT
  return `https://${normal(host)}${cale}${coada(loc)}`
}

/** legătura din panoul ERP spre chat: din ERP-ul de producție pe adresa proprie; din previzualizare / local /chat/ pe aceeași adresă */
export const legaturaChat = (loc, host = HOST_CHAT) => tintaChatDeLaErp({ hostname: loc?.hostname, pathname: CALE_CHAT }, host) || CALE_CHAT

/** legătura din chat spre ERP: pe adresa proprie a chat-ului ERP-ul e pe domeniul principal; altfel „/” pe aceeași adresă */
export const legaturaErp = (loc, host = HOST_CHAT) => (esteHostChat(loc, host) ? `${ORIGINE_ERP}/` : '/')
