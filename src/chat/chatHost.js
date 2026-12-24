// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: adresa proprie (host separat), pregătită dar NEALEASĂ încă.
// Când se alege adresa (ex. un subdomeniu al firmei), se scrie DOAR aici, în HOST_CHAT (fără https://, fără /). Atunci:
//   - „/” pe acel host duce la /chat/ (main.jsx, înainte să pornească ERP-ul);
//   - legătura din panoul ERP deschide chat-ul pe acel host, iar cea din chat duce înapoi la ERP (ORIGINE_ERP).
// Cât HOST_CHAT e gol, chat-ul trăiește pe aceeași adresă cu ERP-ul, la /chat/.
// ════════════════════════════════════════════════════════════════════════════
import { ORIGINE_ERP } from '../redari/domeniuPublic.js'

export const HOST_CHAT = ''
export const CALE_CHAT = '/chat/'

const normal = h => String(h || '').trim().toLowerCase().replace(/\.$/, '')

/** suntem pe adresa proprie a chat-ului (host = HOST_CHAT, dacă e ales) */
export const esteHostChat = (loc, host = HOST_CHAT) => !!normal(host) && normal(loc?.hostname) === normal(host)

/** pe adresa proprie, rădăcina „/” (cu sau fără query / fragment) duce la /chat/; altfel null (nimic de făcut) */
export function tintaRadacinaHostChat(loc, host = HOST_CHAT) {
  if (!esteHostChat(loc, host)) return null
  return (loc.pathname || '/') === '/' ? CALE_CHAT + (loc.search || '') + (loc.hash || '') : null
}

/** legătura din panoul ERP spre chat: pe adresa proprie dacă există, altfel /chat/ pe aceeași adresă */
export const legaturaChat = (host = HOST_CHAT) => (normal(host) ? `https://${normal(host)}${CALE_CHAT}` : CALE_CHAT)

/** legătura din chat spre ERP: pe adresa proprie a chat-ului ERP-ul e pe domeniul principal; altfel „/” pe aceeași adresă */
export const legaturaErp = (loc, host = HOST_CHAT) => (esteHostChat(loc, host) ? `${ORIGINE_ERP}/` : '/')
