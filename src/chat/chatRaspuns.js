// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: RĂSPUNSUL LA UN MESAJ (logica PURĂ, fără React și fără rețea; testată separat în chatRaspuns.test.js).
//   - gestul de pe telefon: glisare spre dreapta pe o bulă. Direcția se decide la începutul gestului (orizontal = răspuns, vertical =
//     derularea obișnuită); gestul nu pornește de la marginile ecranului (acolo e gestul „înapoi” al telefonului), nici cu două degete,
//     nici după o apăsare lungă (selecția textului), nici cât un text e selectat. Eliberarea peste prag = răspuns, sub prag = revine.
//   - ce se arată din mesajul citat (autor + un rând), citit LIVE din mesajul original după id (nu se copiază în mesajul nou):
//     original șters = „Mesaj șters”, fără drept / dispărut = „Mesajul nu mai e disponibil”, fără conținutul vechi.
//   - regula comună (motor + ecran): se poate răspunde doar la un mesaj CONFIRMAT de server, din conversația deschisă.
// Contractul cu baza (20270312a): chat_messages.reply_to_id, cheie străină compusă (chat_id, reply_to_id) → (chat_id, id) ON DELETE
// SET NULL: răspunsul arată doar spre un mesaj din ACELAȘI chat; ștergerea definitivă a originalului lasă răspunsul fără citat.
// ════════════════════════════════════════════════════════════════════════════
import { PREFIX_DOCUMENT } from './chatDocumente.js'
import { citesteLocatie } from './chatLocatie.js'

export const MARGINE_ECRAN = 24      // px: de aici pornește gestul „înapoi” al telefonului (stânga; pe unele Android și dreapta)
export const PRAG_DIRECTIE = 10      // px: sub atât degetul încă „tremură”, direcția nu e decisă
export const PRAG_RASPUNS = 64       // px: eliberarea peste prag = răspuns
export const LIMITA_GLISARE = 96     // px: cât poate merge bula cel mult
export const APASARE_LUNGA_MS = 450  // ms: degetul ținut pe loc mai mult = selecție de text / meniu al browserului, nu glisare

/**
 * Începutul gestului. null = gestul NU pornește (margine, mai multe degete, mouse, text selectat).
 *  x, y: poziția degetului; t: momentul (ms); latime: lățimea ferestrei; pointeri: câte degete ating ecranul; tip: pointerType.
 */
export function incepeGest({ x, y, t = 0, latime, pointeri = 1, tip = 'touch', selectie = false }) {
  if (tip === 'mouse') return null                                     // pe calculator: butonul „Răspunde”
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  if (pointeri !== 1 || selectie) return null
  if (x < MARGINE_ECRAN) return null
  if (Number.isFinite(latime) && latime > 0 && x > latime - MARGINE_ECRAN) return null
  return { x0: x, y0: y, t0: t, faza: 'nehotarat', dx: 0, deplasare: 0, pragAtins: false, vibreaza: false, vibrat: false }
}

/** deplasarea bulei: urmează degetul până la prag, apoi mai greu, cel mult LIMITA_GLISARE; spre stânga nu se mișcă */
export function deplasareDin(dx) {
  if (!(dx > 0)) return 0
  const d = dx <= PRAG_RASPUNS ? dx : PRAG_RASPUNS + (dx - PRAG_RASPUNS) * 0.4
  return Math.min(LIMITA_GLISARE, d)
}

/**
 * Mișcarea degetului. Faza: 'nehotarat' (încă în pragul de direcție) → 'orizontal' (glisare de răspuns) sau 'abandonat' (derulare
 * verticală, spre stânga, apăsare lungă): un gest abandonat nu mai revine la glisare. vibreaza = adevărat DOAR la prima trecere a pragului.
 */
export function miscaGest(g, { x, y, t = 0 }) {
  if (!g || g.faza === 'abandonat') return g
  const dx = x - g.x0, dy = y - g.y0
  if (g.faza === 'nehotarat') {
    if (Math.abs(dx) < PRAG_DIRECTIE && Math.abs(dy) < PRAG_DIRECTIE) return { ...g, vibreaza: false }
    // direcția se decide o singură dată: mai mult pe verticală, spre stânga sau după o apăsare lungă = nu e glisare de răspuns
    if (t - g.t0 > APASARE_LUNGA_MS || Math.abs(dy) >= Math.abs(dx) || dx <= 0) return { ...g, faza: 'abandonat', dx: 0, deplasare: 0, pragAtins: false, vibreaza: false }
  }
  const deplasare = deplasareDin(dx)
  const pragAtins = dx >= PRAG_RASPUNS
  const vibreaza = pragAtins && !g.vibrat
  return { ...g, faza: 'orizontal', dx, deplasare, pragAtins, vibreaza, vibrat: g.vibrat || pragAtins }
}

/** eliberarea: 'raspunde' doar pentru o glisare orizontală care e ÎNCĂ peste prag; altfel bula revine */
export const terminaGest = g => (g && g.faza === 'orizontal' && g.pragAtins ? 'raspunde' : 'revine')

// ─── mesajul citat ─────────────────────────────────────────────────────────
const eId = id => Number.isSafeInteger(Number(id)) && Number(id) > 0

/**
 * Originalul unui citat, din starea motorului: rândul (din mesajele încărcate sau din citatele aduse separat), null = serverul nu l-a
 * dat (șters definitiv / fără drept), 'eroare' = citirea a eșuat (se reia), undefined = încă necitit.
 */
export function originalCitat(st, id, harta = null) {
  if (!eId(id)) return null
  const k = String(Number(id))
  const m = harta ? harta.get(k) : (st?.conv?.mesaje || []).find(x => String(x.id) === k)
  if (m) return m
  const c = st?.citate || {}
  if (Object.prototype.hasOwnProperty.call(c, k)) return c[k]
  if (st?.citateEroare?.[k]) return 'eroare'
  return undefined
}

/** se poate răspunde la mesajul `id` din conversația `chatId`: conversația deschisă, mesaj confirmat de server, viu, din același chat */
export function raspunsPermis(st, chatId, id, harta = null) {
  const c = Number(chatId)
  if (!eId(id) || !eId(chatId) || st?.conv?.chatId == null || Number(st.conv.chatId) !== c) return false
  const o = originalCitat(st, id, harta)
  return !!o && typeof o === 'object' && !o.local && o.deleted !== true && Number(o.chat_id) === c && String(o.id) === String(Number(id))
}

/** un rând, fără rânduri noi și spații în plus (bucăți de text: ecranul le pune ca text, nu ca HTML) */
const unRand = (t, max = 300) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/**
 * Ce arată citatul: { stare, autor, rand, fel }.
 *  stare: 'ok' | 'necitit' | 'eroare' | 'sters' | 'indisponibil'; fel: 'text' | 'poza' | 'document' | 'locatie' | null.
 *  Mesajul șters / indisponibil nu arată NIMIC din conținutul vechi (nici autorul).
 */
export function descrieCitat(original, { uid = null, numeAutor = () => 'Necunoscut' } = {}) {
  if (original === undefined) return { stare: 'necitit', autor: '', rand: 'Se încarcă mesajul…', fel: null }
  if (original === 'eroare') return { stare: 'eroare', autor: '', rand: 'Mesajul citat nu s-a putut încărca.', fel: null }
  if (!original || typeof original !== 'object') return { stare: 'indisponibil', autor: '', rand: 'Mesajul nu mai e disponibil', fel: null }
  if (original.deleted === true) return { stare: 'sters', autor: '', rand: 'Mesaj șters', fel: null }
  const autor = uid && original.sender_id === uid ? 'Tu' : (numeAutor(original.sender_id) || 'Necunoscut')
  const c = String(original.content ?? '')
  if (c.startsWith(PREFIX_DOCUMENT) && !original.imagine_path) return { stare: 'ok', autor, rand: '📄 ' + unRand(c.slice(PREFIX_DOCUMENT.length)), fel: 'document' }
  if (original.imagine_path) return { stare: 'ok', autor, rand: unRand(c) ? '📷 ' + unRand(c) : '📷 Poză', fel: 'poza' }
  if (citesteLocatie(c)) return { stare: 'ok', autor, rand: '📍 Locație', fel: 'locatie' }
  return { stare: 'ok', autor, rand: unRand(c), fel: 'text' }
}

/** id-urile citatelor de adus din server: mesajele conversației cu reply_to_id spre un original neîncărcat și încă necerut */
export function citateDeAdus(mesaje, { chatId, incarcate, cunoscute = {} }) {
  const c = Number(chatId)
  const ids = new Set()
  for (const m of mesaje || []) {
    if (!m || Number(m.chat_id) !== c || m.reply_to_id == null || !eId(m.reply_to_id)) continue
    const k = String(Number(m.reply_to_id))
    if (incarcate?.has(k) || Object.prototype.hasOwnProperty.call(cunoscute, k)) continue
    ids.add(Number(k))
  }
  return [...ids].sort((a, b) => a - b)
}

/** refuzul cheii străine a citatului (23503 pe chat_messages_reply_to_fkey): originalul a dispărut, NIMIC nu s-a scris */
export function eCitatRefuzat(error) {
  if (!error || String(error.code) !== '23503') return false
  return /reply_to/.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`)
}
