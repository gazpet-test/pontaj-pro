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

/** înainte de ieșire: mesajele încă netrimise se pierd (coada e a contului) → omul confirmă; true = poate ieși */
export function confirmaIesireChat(uid, confirma = t => window.confirm(t), s = stocareImplicita()) {
  const netrimise = numaraNetrimiseChat(uid, s)
  if (netrimise <= 0) return true
  return !!confirma(`Ai ${netrimise} ${netrimise === 1 ? 'mesaj netrimis' : 'mesaje netrimise'} în chat. Dacă ieși acum, se pierd. Ieși oricum?`)
}
