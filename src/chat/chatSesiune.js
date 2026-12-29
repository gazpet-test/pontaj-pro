// Chat: ce ține de sesiune, comun pentru ERP (App.jsx) și pagina Chat Web (ChatWebApp.jsx).
// Coada de mesaje netrimise și ciornele sunt ale contului logat (chatLogica.js): la ieșire (SIGNED_OUT explicit) se golesc, la intrarea
// altui cont rămân doar ale lui. O sesiune doar ne-restaurată încă (ex. telefon fără internet la pornire) NU golește coada.
// localStorage poate lipsi / refuza (navigare privată): nimic de aici nu blochează autentificarea.
import { curataChatLocal, citesteCoada } from './chatLogica.js'

// aceeași stocare ca motorul (chatMotor.js: globalThis.localStorage; în browser globalThis = window)
const stocareImplicita = () => { try { return globalThis.localStorage || null } catch { return null } }

export function curataChatLocalSigur(pastreaza, s = stocareImplicita()) { try { if (s) curataChatLocal(s, pastreaza) } catch { /* fără stocare locală */ } }
export function numaraNetrimiseChat(uid, s = stocareImplicita()) { try { return uid && s ? citesteCoada(s, uid).length : 0 } catch { return 0 } }

/** evenimentul de autentificare → curățarea chat-ului local (aceeași regulă în ERP și în Chat Web) */
export function laEvenimentAuthChat(ev, session, s = stocareImplicita()) {
  if (ev === 'SIGNED_OUT') curataChatLocalSigur(null, s)
  else if (session?.user?.id) curataChatLocalSigur(session.user.id, s)
}

/** înainte de ieșire: mesajele încă netrimise se pierd (coada e a contului) → omul confirmă; true = poate ieși.
 *  partajari = expedierile „Partajare” (Chat Web) cu Trimite apăsat și neconfirmate, care se șterg tot la ieșire (chatPartajare.js) */
export function confirmaIesireChat(uid, confirma = t => window.confirm(t), s = stocareImplicita(), partajari = 0) {
  const netrimise = numaraNetrimiseChat(uid, s)
  const p = Number.isSafeInteger(partajari) && partajari > 0 ? partajari : 0
  if (netrimise <= 0 && p <= 0) return true
  const parti = []
  if (netrimise > 0) parti.push(`${netrimise} ${netrimise === 1 ? 'mesaj netrimis' : 'mesaje netrimise'}`)
  if (p > 0) parti.push(`${p} ${p === 1 ? 'partajare netrimisă' : 'partajări netrimise'} (din meniul Partajare al telefonului)`)
  return !!confirma(`Ai ${parti.join(' și ')} în chat. Dacă ieși acum, se pierd. Ieși oricum?`)
}
