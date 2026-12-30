// echipeTrimitere.js — trimiterea fișierului exportat din fila „👥 Echipe” (fără React). Omul alege canalul și confirmă; nimic automat.
//   • telefon: meniul de partajare al sistemului cu FIȘIERUL (navigator.canShare / share, ca în src/ttsFlux.js); apelul pornește direct din apăsare,
//     cu fișierul pregătit dinainte (iPhone pierde „gestul utilizatorului” dacă între apăsare și share e o așteptare). Anularea omului ≠ eroare.
//   • chat ERP: motorul existent (src/chat/chatMotor.js: trimiteDocument = verificaDocument + încărcare + reluare; trimiteText = coada cu cheie),
//     cu chei STABILE derivate din conținutul fișierului + conversație (clientIdPartajare): reîncercarea / dublu-clicul nu dublează mesajul (L04 / L05).
//   • calculator: descărcare + „Deschide mailul” (mailto, fără atașare automată) + „Deschide WhatsApp Web” (doar textul).
import { clientIdPartajare } from '../chat/chatPartajare.js'

const nav0 = () => globalThis.navigator
/** poate telefonul / browserul să partajeze fișierul? (ca poatePartaja din ttsFlux.js) */
export function poatePartajaFisier(f, nav = nav0()) {
  try { return !!(f && nav && typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [f] })) } catch { return false }
}
/** meniul de partajare cu fișierul: 'trimis' | 'anulat' (omul a închis meniul: NU e eroare); altă eroare = aruncată.
 *  Se cheamă DIRECT din handler-ul apăsării, fără `await` înainte. */
export async function partajeazaFisier(f, { titlu = '', text = '' } = {}, nav = nav0()) {
  try { await nav.share({ files: [f], title: titlu, ...(text ? { text } : {}) }); return 'trimis' }
  catch (e) { if (e?.name === 'AbortError') return 'anulat'; throw e }
}
/** salvarea fișierului pe dispozitiv (calculator sau browser fără partajare) */
export function descarcaFisier(f, doc = globalThis.document, url = globalThis.URL) {
  const a = doc.createElement('a')
  const href = url.createObjectURL(f)
  a.href = href; a.download = f.name; a.rel = 'noopener'
  doc.body.appendChild(a)
  try { a.click() } finally { doc.body.removeChild(a); setTimeout(() => { try { url.revokeObjectURL(href) } catch { /* nimic */ } }, 60000) }
}

// ── Textele (fără termeni tehnici; autorul e omul care trimite) ──
export function subiectMesaj({ proiect, perioadaText, simulare }) {
  return `${simulare ? 'SIMULARE - ' : ''}Planul echipelor - ${proiect || 'proiect'} - ${perioadaText}`
}
export function textMesaj({ proiect, perioadaText, simulare, numeFisier, ciorne = 0 }) {
  return [
    `${simulare ? 'SIMULARE (nu e un plan aprobat). ' : ''}Planul echipelor pentru ${proiect || 'proiect'}, ${perioadaText}.`,
    ciorne ? `${ciorne === 1 ? 'O echipă nu e încă completă (marcată CIORNA)' : `${ciorne} echipe nu sunt încă complete (marcate CIORNA)`}.` : '',
    numeFisier ? `Fișierul: ${numeFisier}` : '',
  ].filter(Boolean).join('\n')
}
// mailto: subiect + text; fișierul NU se atașează singur (mailto nu poate atașa) — ecranul o spune
export const legaturaMail = (subiect, corp) => `mailto:?subject=${encodeURIComponent(subiect)}&body=${encodeURIComponent(corp)}`
// WhatsApp Web: doar textul; fișierul se atașează de mână
export const legaturaWhatsApp = text => `https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`

// ── Chat ERP: cheile trimiterii ──
// id-ul fișierului = SHA-256 al conținutului, în forma unui UUID; cheile = clientIdPartajare(id, eticheta) (aceeași construcție ca la Partajare).
// Același fișier în aceeași conversație = aceleași chei (orice reîncercare, dublu-clic, a doua filă) → serverul recunoaște mesajul, nu-l dublează.
export async function idFisier(octeti, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('chei de trimitere indisponibile')
  const h = new Uint8Array(await subtle.digest('SHA-256', octeti)).slice(0, 16)
  h[6] = (h[6] & 15) | 64; h[8] = (h[8] & 63) | 128
  const x = Array.from(h, b => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}
export async function cheiChat(octeti, chatId, subtle = globalThis.crypto?.subtle) {
  const id = await idFisier(octeti, subtle)
  return { doc: await clientIdPartajare(id, `echipe|${chatId}|doc`, subtle), text: await clientIdPartajare(id, `echipe|${chatId}|text`, subtle) }
}

// Starea unei trimiteri, citită din starea motorului (st): elementul cu cheia mea în coada lui.
//   lipsă + pornit = 'trimis' (motorul scoate elementul DOAR la confirmarea serverului); 'esuat' = refuz sigur (motivul; „Reîncearcă” cu aceeași cheie);
//   'nesigur' = rezultat necunoscut (rețea / timp): motorul reia singur cu ACEEAȘI cheie, nu se dublează; 'in_curs' = în lucru.
export function stareDocChat(st, cid, pornit) {
  if (!pornit || !cid) return { stare: 'nepornit' }
  const el = (st?.documente || []).find(x => x.client_id === cid)
  if (!el) return { stare: 'trimis' }
  if (el.stare === 'esuat') return { stare: 'esuat', motiv: el.motiv || 'Serverul a refuzat fișierul.' }
  if (el.rpcNecunoscut || (el.incercari || 0) > 1) return { stare: 'nesigur' }
  return { stare: 'in_curs', progres: Number(el.progres) || 0, faza: el.faza || null }
}
export function stareTextChat(st, cid, pornit) {
  if (!pornit || !cid) return { stare: 'nepornit' }
  const el = (st?.coada || []).find(x => x.client_id === cid)
  if (!el) return { stare: 'trimis' }
  if (el.stare === 'esuat') return { stare: 'esuat', motiv: el.motiv || 'Serverul a refuzat mesajul.' }
  if (el.stare === 'necunoscut' || (el.incercari || 0) > 1) return { stare: 'nesigur' }
  return { stare: 'in_curs' }
}
