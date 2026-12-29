// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: logica PURĂ (fără React, fără rețea), folosită de motorul chat-ului (chatMotor.js) și testată separat.
//   - ordinea mesajelor: (created_at, id), cu timpul citit la microsecundă (serverul și Realtime pot scrie timpul în formate diferite);
//   - combinarea listelor (paginare, Realtime, reconciliere) fără dubluri, cu mesajele șterse scoase;
//   - coada de trimitere pe utilizator (doar text) și ciornele pe conversație, în localStorage, citite / scrise mereu din stocare
//     (mai multe file ale aceluiași om lucrează pe aceeași coadă: fiecare mesaj stă pe CHEIA LUI, ca o filă să nu suprascrie
//     adăugările alteia printr-un citește → modifică → scrie pe o listă comună);
//   - clasificarea erorilor la trimitere: refuz sigur (4xx) ≠ necunoscut (rețea, 5xx, timp depășit) ≠ duplicat (23505) ≠ coloană lipsă
//     (migrarea chat-ului încă neaplicată).
// Contractul cu baza (chat_comun.md): client_id uuid unic pe (sender_id, client_id); ultimele 50, cursor (created_at, id) descrescător.
// ════════════════════════════════════════════════════════════════════════════

export const PAGINA = 50
export const LUNGIME_MAXIMA = 4000          // CHECK chat_messages_content_check: length(content) <= 4000
export const COLOANE = 'id, chat_id, sender_id, content, imagine_path, created_at, edited_at, deleted'
// client_id și reply_to_id vin din aceeași migrare (20270312a): fără ea, citirea se face fără amândouă
export const COLOANE_CU_CLIENT = COLOANE + ', client_id, reply_to_id'
/** originalul unui citat: doar ce se arată (autor, conținut, poză, ștergere); citit fără filtrul „deleted” */
export const COLOANE_CITAT = 'id, chat_id, sender_id, content, imagine_path, created_at, deleted'
export const PREFIX_STOCARE = 'gazpet_chat_'
/** prefixul cheilor cozii unui utilizator; un mesaj = cheieCoada(uid) + client_id */
export const cheieCoada = uid => `${PREFIX_STOCARE}coada:${uid}:`
export const cheieElement = (uid, clientId) => cheieCoada(uid) + clientId
export const cheieCiorne = uid => `${PREFIX_STOCARE}ciorne:${uid}`
export const cheieLacat = uid => `${PREFIX_STOCARE}lacat:${uid}`
/** stările unui mesaj din coadă: în așteptare (se trimite singur) · eșuat (refuz sigur) · necunoscut (poate a plecat: decide omul) */
export const STARI_COADA = ['asteptare', 'esuat', 'necunoscut']

// ─── timp ───────────────────────────────────────────────────────────────────
const RE_TS = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d(?::?\d\d)?)?$/i
/** microsecunde de la 1970 (număr; < 2^53 până în anul 2255) sau NaN dacă textul nu e un moment valid */
export function microsDin(ts) {
  if (ts == null || ts === '') return NaN
  const m = RE_TS.exec(String(ts).trim())
  if (!m) return NaN
  const [, a, l, z, h, mi, s, fr = '', fus = 'Z'] = m
  const ms = Date.UTC(+a, +l - 1, +z, +h, +mi, +s)
  if (!Number.isFinite(ms)) return NaN
  let dec = 0
  if (fus.toUpperCase() !== 'Z') {
    const semn = fus[0] === '-' ? -1 : 1
    const cifre = fus.slice(1).replace(':', '')
    dec = semn * ((+cifre.slice(0, 2)) * 60 + (+(cifre.slice(2, 4) || 0))) * 60000
  }
  const us = +(fr + '000000').slice(0, 6)
  return (ms - dec) * 1000 + us
}
/** forma canonică pentru filtre: 2026-12-24T10:00:00.123456Z */
export function isoDinMicros(us) {
  const ms = Math.floor(us / 1000)
  const rest = us - ms * 1000
  return new Date(ms).toISOString().replace('Z', String(rest).padStart(3, '0') + 'Z')
}
export const isoCanonic = ts => { const us = microsDin(ts); return Number.isFinite(us) ? isoDinMicros(us) : null }

// ─── ordinea și combinarea mesajelor ────────────────────────────────────────
const idNum = id => (typeof id === 'number' ? id : Number(id))
/** (created_at, id) crescător; timpul invalid merge la sfârșit (nu dispare) */
export function comparaMesaje(a, b) {
  const ta = microsDin(a.created_at), tb = microsDin(b.created_at)
  if (ta !== tb) {
    if (!Number.isFinite(ta)) return 1
    if (!Number.isFinite(tb)) return -1
    return ta - tb
  }
  return idNum(a.id) - idNum(b.id)
}

/** lista (sortată) + rânduri noi → listă nouă: același id = rândul nou îl înlocuiește; deleted = true scoate mesajul */
export function combinaMesaje(lista, noi) {
  const m = new Map((lista || []).map(x => [String(x.id), x]))
  for (const n of noi || []) {
    if (!n || n.id == null) continue
    const k = String(n.id)
    if (n.deleted === true) m.delete(k)
    else m.set(k, m.has(k) ? { ...m.get(k), ...n } : n)
  }
  return [...m.values()].sort(comparaMesaje)
}

/**
 * Reconcilierea ultimei ferestre (ultimele PAGINA mesaje necitite din server): editările se aplică, iar un mesaj local care era
 * DEJA cunoscut la plecarea cererii (cunoscuteLaCerere) și cade în intervalul ferestrei, dar lipsește din ea, a fost șters între timp.
 * Mesajele sosite prin Realtime după plecarea cererii nu se scot (fereastra e o fotografie mai veche decât ele).
 *  plin = fereastra a venit plină (PAGINA rânduri) → intervalul începe la cel mai vechi rând al ei; altfel acoperă tot istoricul.
 */
export function aplicaFereastra(lista, fereastra, { plin, cunoscuteLaCerere }) {
  const f = [...(fereastra || [])].filter(x => x && x.id != null).sort(comparaMesaje)
  const ids = new Set(f.map(x => String(x.id)))
  const jos = plin && f.length ? f[0] : null
  const sus = f.length ? f[f.length - 1] : null
  const pastrate = (lista || []).filter(x => {
    if (ids.has(String(x.id))) return true
    if (!cunoscuteLaCerere?.has(String(x.id))) return true
    if (jos && comparaMesaje(x, jos) < 0) return true          // sub fereastră: nu am informații despre el
    if (sus && comparaMesaje(x, sus) > 0) return true          // peste fereastră: mai nou decât fotografia
    if (!sus && plin) return true
    return false                                               // în fereastră, cunoscut, absent → șters
  })
  return combinaMesaje(pastrate, f)
}

/**
 * Recitirea unor mesaje cunoscute după id (cerere fără filtrul deleted): rândul venit înlocuiește mesajul, deleted = true îl scoate,
 * iar un id cerut care nu mai vine deloc (șters definitiv / fără drept) dispare de pe ecran.
 */
export function aplicaRecitire(lista, idsCerute, randuri) {
  const venite = new Map((randuri || []).filter(x => x && x.id != null).map(x => [String(x.id), x]))
  const cerute = new Set((idsCerute || []).map(String))
  const pastrate = (lista || []).filter(x => !cerute.has(String(x.id)) || (venite.has(String(x.id)) && venite.get(String(x.id)).deleted !== true))
  return combinaMesaje(pastrate, [...venite.values()].filter(x => cerute.has(String(x.id))))
}

// ─── cursoare (PostgREST .or) ───────────────────────────────────────────────
/** mesajele STRICT mai vechi decât m în ordinea (created_at, id) */
export function filtruMaiVechi(m) {
  const ts = isoCanonic(m.created_at)
  return `created_at.lt."${ts}",and(created_at.eq."${ts}",id.lt.${idNum(m.id)})`
}
/** mesajele STRICT mai noi decât m în ordinea (created_at, id) */
export function filtruMaiNoi(m) {
  const ts = isoCanonic(m.created_at)
  return `created_at.gt."${ts}",and(created_at.eq."${ts}",id.gt.${idNum(m.id)})`
}

// ─── erori ──────────────────────────────────────────────────────────────────
const CODURI_SESIUNE = new Set(['FARA_SESIUNE', 'PGRST301', 'PGRST302', 'PGRST303'])
/** lipsește coloana client_id (migrarea chat-ului încă neaplicată): PostgREST PGRST204 la scriere, 42703 la citire */
export function eLipsaColoana(error, coloana = 'client_id') {
  if (!error) return false
  const t = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`
  if (error.code === 'PGRST204' || error.code === '42703') return t.includes(coloana)
  return false
}
/** lipsește funcția (PGRST202 la PostgREST, 42883 la Postgres) */
export const eLipsaFunctie = (error, fn) => !!error && (error.code === 'PGRST202' || error.code === '42883') && `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.includes(fn)

/**
 * 'duplicat'     23505: mesajul cu același client_id e deja în bază (retrimitere după o confirmare pierdută)
 * 'lipsa_coloana' migrarea cu client_id nu e aplicată: cererea NU a scris nimic, se reface fără coloană
 * 'refuz'        4xx determinist (drept, CHECK, FK): nu se reîncearcă singur
 * 'sesiune'      fără sesiune / token expirat: se reia după relogare
 * 'necunoscut'   rețea, timp depășit, 5xx, 408 / 429: poate s-a scris, poate nu → se reia cu ACEEAȘI cheie
 */
export function clasificaEroare(error, status) {
  const cod = error?.code
  if (cod === '23505') return 'duplicat'
  if (eLipsaColoana(error)) return 'lipsa_coloana'
  if (cod === '42501') return 'refuz'                       // RLS: nu ești membru (403)
  if (CODURI_SESIUNE.has(cod) || status === 401) return 'sesiune'
  const s = Number(status ?? error?.status ?? error?.statusCode)
  if (!Number.isFinite(s) || s === 0 || s >= 500 || s === 408 || s === 429) return 'necunoscut'
  if (s === 403) return 'sesiune'
  if (s >= 400) return 'refuz'
  return 'necunoscut'
}
/** eroare la încărcarea fișierului în Storage: același tipar (fișierul există deja = încărcat de o încercare anterioară) */
export function clasificaEroareStorage(error) {
  if (!error) return null
  const t = `${error.message || ''} ${error.error || ''}`
  const s = Number(error.statusCode ?? error.status)
  if (/already exists|duplicate/i.test(t) || s === 409) return 'exista'
  if (!Number.isFinite(s) || s === 0 || s >= 500 || s === 408 || s === 429) return 'necunoscut'
  if (s === 401) return 'sesiune'
  if (s >= 400) return 'refuz'
  return 'necunoscut'
}
export const textEroare = error => (eColegInactiv(error) ? 'Colegul nu mai are cont activ; conversația rămâne de citit.'
  : String(error?.message || error?.error || 'eroare necunoscută').slice(0, 200))
/** scrierea într-o conversație în doi cu un cont inactiv (trigger-ul 20270327a, pe orice cale de mesaj): PT409 CHAT_DIRECT_CONT_INACTIV */
export const eColegInactiv = error => !!error && error.code === 'PT409' && String(error.message ?? '').trim() === 'CHAT_DIRECT_CONT_INACTIV'

// ─── stocarea locală (localStorage) ─────────────────────────────────────────
export function citesteJson(stocare, cheie, implicit) {
  try {
    const t = stocare?.getItem(cheie)
    if (t == null) return implicit
    const v = JSON.parse(t)
    return v ?? implicit
  } catch { return implicit }
}
export function scrieJson(stocare, cheie, valoare) {
  try { stocare.setItem(cheie, JSON.stringify(valoare)); return true } catch { return false }
}
const eUuid = s => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
/** un element valid al cozii (orice altceva din stocare se ignoră, nu se trimite) */
export function elementCoadaValid(x) {
  return !!x && eUuid(x.client_id) && Number.isSafeInteger(Number(x.chat_id)) && Number(x.chat_id) > 0
    && typeof x.content === 'string' && x.content.trim().length > 0 && x.content.length <= LUNGIME_MAXIMA
    && STARI_COADA.includes(x.stare) && Number.isFinite(microsDin(x.creat_local))
    && (x.tab == null || typeof x.tab === 'string')
    // răspunsul la un mesaj (opțional): un element vechi fără câmp merge ca până acum; o valoare stricată nu se trimite
    && (x.reply_to_id == null || (Number.isSafeInteger(x.reply_to_id) && x.reply_to_id > 0))
}
/** cheile stocării (copie: lista se poate schimba cât o parcurgem) */
function cheiStocare(stocare) {
  const chei = []
  try { for (let i = 0; i < stocare.length; i++) { const k = stocare.key(i); if (k) chei.push(k) } } catch { /* stocare inaccesibilă */ }
  return chei
}
function citesteElement(stocare, uid, clientId) {
  const x = citesteJson(stocare, cheieElement(uid, clientId), null)
  return elementCoadaValid(x) && x.client_id === clientId ? x : null
}
/** coada unui utilizator: un element pe cheie, în ordinea scrierii (ce nu e valid sau nu corespunde cheii se ignoră, nu se trimite) */
export function citesteCoada(stocare, uid) {
  const p = cheieCoada(uid)
  return cheiStocare(stocare).filter(k => k.startsWith(p)).map(k => citesteElement(stocare, uid, k.slice(p.length))).filter(Boolean)
    .sort((a, b) => microsDin(a.creat_local) - microsDin(b.creat_local) || (a.client_id < b.client_id ? -1 : 1))
}
/** un element nou (sau rescris întreg); false = stocarea a refuzat scrierea */
export function scrieElement(stocare, uid, el) {
  if (!elementCoadaValid(el)) return false
  return scrieJson(stocare, cheieElement(uid, el.client_id), el)
}
/**
 * Modifică UN element, doar dacă încă există (confirmat / șters de altă filă = nimic de făcut): fn(element) → element nou sau null (scos).
 * Întoarce { el, ok }: el = rezultatul (null = nu mai e în coadă), ok = false dacă stocarea a refuzat scrierea.
 */
export function modificaElement(stocare, uid, clientId, fn) {
  const x = citesteElement(stocare, uid, clientId)
  if (!x) return { el: null, ok: true }
  const nou = fn(x)
  if (nou == null) { try { stocare.removeItem(cheieElement(uid, clientId)); return { el: null, ok: true } } catch { return { el: x, ok: false } } }
  if (!elementCoadaValid(nou) || nou.client_id !== clientId) return { el: x, ok: true }
  return { el: nou, ok: scrieJson(stocare, cheieElement(uid, clientId), nou) }
}
export function citesteCiorne(stocare, uid) {
  const v = citesteJson(stocare, cheieCiorne(uid), {})
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}
export function scrieCiorna(stocare, uid, chatId, text) {
  const c = citesteCiorne(stocare, uid)
  if (text && text.length) c[String(chatId)] = String(text).slice(0, LUNGIME_MAXIMA * 2)
  else delete c[String(chatId)]
  if (Object.keys(c).length) return scrieJson(stocare, cheieCiorne(uid), c)
  try { stocare.removeItem(cheieCiorne(uid)) } catch { /* nimic de șters */ }
  return true
}
/** la ieșirea din cont: șterge coada, ciornele și lacătul chat-ului (pastreazaUid = utilizatorul care rămâne logat, dacă e cazul) */
export function curataChatLocal(stocare, pastreazaUid = null) {
  if (!stocare) return 0
  const chei = cheiStocare(stocare).filter(k => k.startsWith(PREFIX_STOCARE))
  let n = 0
  for (const k of chei) {
    // forma cheilor: gazpet_chat_<tip>:<uid>[:<client_id>]
    if (pastreazaUid && k.slice(PREFIX_STOCARE.length).split(':')[1] === pastreazaUid) continue
    try { stocare.removeItem(k); n++ } catch { /* continuă cu restul */ }
  }
  return n
}

// ─── ce se afișează în conversație ──────────────────────────────────────────
/**
 * Mesajele din server + cele încă netrimise (coada text + pozele în zbor) ale conversației. Un element trimis a cărui confirmare a venit
 * deja (același client_id în server) nu se mai arată de două ori. Netrimisele stau la final, în ordinea în care au fost scrise.
 */
export function mesajeAfisate(server, netrimise, chatId) {
  const ids = new Set((server || []).map(m => m.client_id).filter(Boolean))
  const loc = (netrimise || []).filter(x => String(x.chat_id) === String(chatId) && !ids.has(x.client_id))
    .sort((a, b) => microsDin(a.creat_local) - microsDin(b.creat_local))
    .map(x => ({ ...x, id: 'loc:' + x.client_id, created_at: x.creat_local, local: true }))
  return [...(server || []), ...loc]
}

/** există mesaje ale altora mai noi decât ultima citire (sau contorul serverului e > 0) */
export function areNecitite(chat, mesaje, uid) {
  if (!chat) return false
  if ((chat.unread_count || 0) > 0) return true
  const cit = microsDin(chat.last_read_at)
  return (mesaje || []).some(m => !m.local && m.sender_id !== uid && (!Number.isFinite(cit) || microsDin(m.created_at) > cit))
}

/**
 * Conversația e „la zi” (se poate marca citită): mesajele aduse CONTINUU din server (până la ancoră = cel mai nou rând citit fără
 * gol) acoperă tot ce se știe mai nou: rândurile venite prin Realtime (pot avea un gol înaintea lor) și ultimul mesaj din listă.
 */
export function laZi(ancora, chat, mesaje) {
  if (!chat) return false
  const ultimLista = microsDin(chat.last_message_at)
  const ultimMesaj = (mesaje || []).filter(m => !m.local).reduce((a, m) => (!a || comparaMesaje(m, a) > 0 ? m : a), null)
  if (!ancora) return !ultimMesaj && !Number.isFinite(ultimLista)
  if (ultimMesaj && comparaMesaje(ultimMesaj, ancora) > 0) return false
  return !Number.isFinite(ultimLista) || ultimLista <= microsDin(ancora.created_at)
}

/** cel mai nou rând dintr-o listă, în ordinea (created_at, id); null dacă lista e goală */
export const celMaiNou = (...liste) => liste.flat().filter(x => x && x.id != null).reduce((a, m) => (!a || comparaMesaje(m, a) > 0 ? m : a), null)

/**
 * notificare doar pentru: mesaj al altcuiva, într-o conversație din lista mea, fără „fără sunet”, care nu e chiar sub ochii omului.
 * mentionat = true: mesajul mă menționează ȘI serverul are regula etapei 3 (migrarea 20270327a: mențiunea trece de „fără sunet”);
 * „notificări oprite” blochează oricum (ca fn_chat_push_destinatar)
 */
export function trebuieNotificat({ mesaj, chat, uid, conversatieVizibila, chatDeschisId, fereastraActiva, mentionat = false }) {
  if (!mesaj || mesaj.sender_id === uid || mesaj.deleted) return false
  if (!chat) return false
  if (chat.notifications_enabled === false) return false
  if (chat.muted === true && mentionat !== true) return false
  if (conversatieVizibila && fereastraActiva && String(chatDeschisId) === String(mesaj.chat_id)) return false
  return true
}

/** totalul de necitite pentru buton / titlul filei: conversațiile „fără sunet” nu intră (ca fn_chat_total_unread) */
export const totalNecitite = chats => (chats || []).reduce((s, c) => s + (c.muted ? 0 : Math.max(0, Number(c.unread_count) || 0)), 0)

/** legătura semnată trebuie cerută din nou (lipsă sau expiră în mai puțin de marginea dată) */
export const trebuieReinnoit = (intrare, acumMs, margineMs = 5 * 60 * 1000) => !intrare || !intrare.url || !(intrare.expira > acumMs + margineMs)

/** pasul următor de reîncercare automată a cozii (secunde): 2, 5, 15, 30, apoi 60 */
export const pauzaReincercare = n => [2, 5, 15, 30, 60][Math.min(Math.max(0, n | 0), 4)] * 1000

/** text acceptat pentru trimitere: fără spații la capete, nevid, cel mult LUNGIME_MAXIMA (peste = refuz, nu tăiere) */
export function verificaText(text) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, motiv: 'gol' }
  if (t.length > LUNGIME_MAXIMA) return { ok: false, motiv: `Mesajul are ${t.length} caractere; se pot trimite cel mult ${LUNGIME_MAXIMA}.` }
  return { ok: true, text: t }
}

/** uuid v4 (crypto.randomUUID sau, în browsere vechi, getRandomValues) */
export function uuidNou() {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID()
  const b = new Uint8Array(16)
  c.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// ─── conversații în doi (etapa 3, migrarea 20270327a) ───────────────────────
// Numele chat-ului în bază e neutru („Conversație în doi”); ecranul arată numele CELUILALT, din fn_chat_directe_mele.
export const NUME_TEHNIC_DIRECT = 'Conversație în doi'
export const NUME_COLEG_STERS = 'Coleg (cont șters)'
export const MOTIV_COLEG_INACTIV = 'Colegul nu mai are cont activ; conversația rămâne de citit.'
/**
 * lista din v_chat_list + conversațiile mele în doi ({ [chat_id]: { celalalt, nume, poate_scrie } }) → lista afișată:
 *  - un chat „direct” fără mine ca membru (my_role lipsă) NU apare (nici owner-ului; serverul oricum nu-l dă după migrare);
 *  - chat-ul în doi primește name = numele celuilalt (nume_tehnic păstrează numele din bază), direct, celalalt, poate_scrie;
 *  - în doi, dar lipsă din fn_chat_directe_mele: citită deja (incarcat) = celălalt cont șters de tot (perechea a dispărut), de citit;
 *    necitită încă (eroare / la pornire) = numele neutru, poate_scrie necunoscut (serverul decide).
 * Idempotentă: se poate aplica din nou pe o listă deja transformată.
 */
export function aplicaDirecte(chats, directe, incarcat = false) {
  const d0 = directe || {}
  return (chats || []).filter(c => !(c?.chat_type === 'direct' && !c?.my_role)).map(c => {
    const d = Object.prototype.hasOwnProperty.call(d0, c.id) ? d0[c.id] : null
    if (!d && c.chat_type !== 'direct' && !c.direct) return c
    const tehnic = c.nume_tehnic ?? c.name
    if (d) return { ...c, direct: true, nume_tehnic: tehnic, name: d.nume, celalalt: d.celalalt, poate_scrie: d.poate_scrie }
    return { ...c, direct: true, nume_tehnic: tehnic, name: incarcat ? NUME_COLEG_STERS : (c.direct ? c.name : NUME_TEHNIC_DIRECT),
      celalalt: c.direct ? c.celalalt ?? null : null, poate_scrie: incarcat ? false : (c.poate_scrie ?? null) }
  })
}
/** rândurile fn_chat_directe_mele → { [chat_id]: { celalalt, nume, poate_scrie } } (rândurile stricate se ignoră) */
export function directeDinRanduri(randuri) {
  const o = {}
  for (const x of randuri || []) {
    const id = Number(x?.chat_id)
    if (!Number.isSafeInteger(id) || id <= 0 || typeof x?.celalalt !== 'string') continue
    o[id] = { celalalt: x.celalalt, nume: String(x.nume ?? '').replace(/\s+/g, ' ').trim() || 'Coleg', poate_scrie: x.poate_scrie === true }
  }
  return o
}
/** text pentru căutare: litere mici, fără diacritice (ș / ş / s, ț / ţ / t, ă / â / a, î / i), spații comprimate */
export const faraDiacritice = t => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** se potrivește căutarea? (fiecare cuvânt căutat apare în text, fără diacritice și majuscule) */
export function potrivesteCautarea(text, cautare) {
  const q = faraDiacritice(cautare)
  if (!q) return true
  const t = faraDiacritice(text)
  return q.split(' ').every(c => t.includes(c))
}
/** partajarea: cheile țintelor (conversații în doi, `chat-<id>`) al căror nume (fără diacritice / majuscule) apare de cel puțin două ori */
export function dubluriDirecte(chats) {
  const pe = new Map()
  for (const c of chats || []) {
    if (!c?.direct) continue
    const k = faraDiacritice(c.name)
    pe.set(k, [...(pe.get(k) || []), `chat-${c.id}`])
  }
  const r = new Set()
  for (const l of pe.values()) if (l.length > 1) for (const x of l) r.add(x)
  return r
}
/**
 * colegii pentru „Mesaj nou” (profiles: id, name, email): fără mine, fără conturi fără nume, ordonați după nume (româna);
 * dublura = alt coleg cu EXACT același nume (fără majuscule / diacritice): ecranul arată atunci și adresa, ca să nu se confunde
 */
export function colegiDinProfile(profile, uid) {
  const l = (profile || []).filter(p => p && typeof p.id === 'string' && p.id !== uid)
    .map(p => ({ id: p.id, nume: String(p.name ?? '').replace(/\s+/g, ' ').trim(), email: p.email || null }))
    .filter(p => p.nume)
  const n = new Map()
  for (const p of l) { const k = faraDiacritice(p.nume); n.set(k, (n.get(k) || 0) + 1) }
  return l.map(p => ({ ...p, dublura: n.get(faraDiacritice(p.nume)) > 1 }))
    .sort((a, b) => a.nume.localeCompare(b.nume, 'ro') || (a.id < b.id ? -1 : 1))
}

/** extensia fișierului de poză (doar litere / cifre; implicit din tipul MIME) */
export function extensiePoza(fisier) {
  const dinNume = String(fisier?.name || '').split('.').pop()
  const curat = (fisier?.name?.includes('.') ? dinNume : '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
  if (curat) return curat
  const dinTip = String(fisier?.type || '').split('/')[1] || 'png'
  return dinTip.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'png'
}
