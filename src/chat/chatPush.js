// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet, pasul 3: notificările cu aplicația închisă (Web Push), partea de client (livrarea B).
// Serverul (migrarea 20270313a + funcția edge chat-push) e descris în docs/chat/CHAT_PUSH.md. Clientul merge și fără el: dacă edge-ul nu
// răspunde la { actiune: 'config' }, starea e „indisponibil deocamdată”, fără eroare; notificările paginii deschise rămân ca înainte.
// Reguli:
//   * abonarea se face DOAR din pagina Chat Web (chat.gazpet.ro), niciodată din ERP: un singur abonament pe dispozitiv, nu două;
//   * la încărcarea paginii NU se cere nimic serverului cât omul nu a pornit notificările pe acest dispozitiv (marcajul local al contului):
//     un cont fără notificări nu face nicio cerere (nici înainte ca livrarea A să fie aplicată);
//   * permisiunea se cere DOAR la apăsare și PRIMA (Safari o refuză dacă vine după o cerere de rețea);
//   * marcajul local „le-am pornit pe acest dispozitiv” e al CONTULUI (cheia conține id-ul) și se scrie ÎNAINTEA abonării (intenția;
//     o altă filă deschisă între timp nu anulează abonamentul în lucru), se șterge la „Oprește” sau la un refuz sigur;
//   * un abonament găsit în browser fără marcajul contului logat (rămas de la alt cont sau fără stăpân) se ANULEAZĂ, nu se preia;
//   * la pornire, cu marcaj: reînregistrare idempotentă; dacă s-a schimbat cheia serverului, abonament nou;
//   * la ieșirea din cont (înainte de signOut): rândul propriu șters ȘI abonamentul browserului anulat, în paralel, cu termen scurt;
//     fără rețea abonamentul se anulează oricum local (serviciul de push răspunde apoi 410 și serverul șterge rândul);
//   * nimic de aici nu aruncă spre ecran: fiecare funcție întoarce { stare, mesaj?, neconfirmat? }; eroare ≠ gol ≠ necunoscut (L18).
// Mediul (navigator, window, Notification, localStorage) se dă ca parametru, ca testele să ruleze fără browser.
// ════════════════════════════════════════════════════════════════════════════

export const STARE = Object.freeze({
  VERIFIC: 'verific', NESUPORTAT: 'nesuportat', IPHONE: 'iphone_neinstalat', BLOCAT: 'blocat', OPRIT: 'oprit', PORNIT: 'pornit',
  INDISPONIBIL: 'indisponibil',
})
export const EDGE = 'chat-push'
export const MESAJ_SW_VIZIBIL = 'gazpet-chat-vizibil'
export const MESAJ_SW_DESCHIDE = 'gazpet-chat-deschide'
const RE_CHEIE = /^[A-Za-z0-9_-]{87}$/
const TIMP_SW_MS = 5000

export const mediu = () => ({ nav: globalThis.navigator, win: globalThis.window, Notif: globalThis.Notification, stocare: globalThis.localStorage })

/** promisiunea sau `rezerva` după ms (fără să arunce) */
export function cuTermen(p, ms, rezerva = undefined) {
  let t
  return Promise.race([Promise.resolve(p).catch(() => rezerva), new Promise(res => { t = setTimeout(() => res(rezerva), Math.max(0, ms)) })])
    .finally(() => clearTimeout(t))
}

// ─── marcajul local „le-am pornit eu, pe acest dispozitiv” (pe cont) ───
export const cheieMarcaj = uid => 'gazpet-chat-push:' + uid
export function citesteMarcaj(stocare, uid) { try { return !!uid && stocare?.getItem(cheieMarcaj(uid)) === '1' } catch { return false } }
function scrieMarcaj(stocare, uid) { try { if (uid) stocare?.setItem(cheieMarcaj(uid), '1') } catch { /* fără stocare: rămâne doar rândul din BD */ } }
function stergeMarcaj(stocare, uid) { try { if (uid) stocare?.removeItem(cheieMarcaj(uid)) } catch { /* nimic */ } }

// ─── platforma ───
/** versiunea iOS din userAgent ([major, minor]) sau null */
export function versiuneIos(ua) {
  const m = /\bOS (\d+)[_.](\d+)/.exec(ua) || /\bVersion\/(\d+)\.(\d+)/.exec(ua)
  return m ? [Number(m[1]), Number(m[2])] : null
}
export function platforma({ nav, win } = mediu()) {
  const ua = String(nav?.userAgent || '')
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1)
  const android = /Android/i.test(ua)
  let instalata = nav?.standalone === true
  try { instalata = instalata || !!win?.matchMedia?.('(display-mode: standalone)')?.matches } catch { /* fără matchMedia */ }
  const v = ios ? versiuneIos(ua) : null
  const iosVechi = !!v && (v[0] < 16 || (v[0] === 16 && v[1] < 4))
  return { ios, android, instalata, iosVechi }
}
export const suportaPush = ({ nav, win, Notif } = mediu()) =>
  !!(nav && nav.serviceWorker && win && 'PushManager' in win && Notif && typeof Notif.requestPermission === 'function')

/** starea care se vede fără rețea: iPhone neinstalat / browser fără push / permisiune blocată; null = depinde de server și de abonament */
export function stareLocala(m = mediu()) {
  const p = platforma(m)
  if (p.ios && !p.instalata && !p.iosVechi) return STARE.IPHONE
  if (!suportaPush(m)) return STARE.NESUPORTAT
  if (m.Notif.permission === 'denied') return STARE.BLOCAT
  return null
}
/** starea arătată imediat la deschiderea paginii (fără nicio cerere) */
export const stareInitiala = (m, uid) => stareLocala(m) || (citesteMarcaj(m.stocare, uid) ? STARE.VERIFIC : STARE.OPRIT)

// ─── chei ───
export function dinBase64Url(s) {
  const b = String(s).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4))
  return Uint8Array.from(bin, c => c.charCodeAt(0))
}
export function laBase64Url(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const x of u) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
/** abonamentul browserului e făcut cu cheia dată? true / false; null = browserul nu spune */
export function aceeasiCheie(abonament, cheie) {
  const k = abonament?.options?.applicationServerKey
  if (!k) return null
  try { return laBase64Url(k) === cheie } catch { return null }
}

// ─── serverul ───
const statusEroare = e => { const s = Number(e?.context?.status ?? e?.status); return Number.isInteger(s) && s > 0 ? s : null }
/** RPC / tabel care nu există încă (livrarea A neaplicată) */
export const lipsaServer = e => !!e && ['PGRST202', 'PGRST205', '42883', '42P01'].includes(e.code)
/** corpul JSON al unui răspuns de eroare al funcției edge (FunctionsHttpError.context = Response), dacă se poate citi */
async function corpEroare(e) {
  try { const r = e?.context; if (r && typeof r.clone === 'function') return await r.clone().json() } catch { /* corp ilizibil */ }
  return null
}

/** cheia publică VAPID, citită de la edge (fără rebuild). { cheie } / { lipsa } (funcție nepublicată / neconfigurată) / { necunoscut } (rețea, 5xx) */
export async function citesteConfig(client) {
  if (typeof client?.functions?.invoke !== 'function') return { lipsa: true }
  try {
    const { data, error } = await client.functions.invoke(EDGE, { body: { actiune: 'config' } })
    if (!error) return data?.ok === true && RE_CHEIE.test(String(data?.cheie_publica || '')) ? { cheie: data.cheie_publica } : { lipsa: true }
    const s = statusEroare(error)
    if (s === 404 || s === 503) return { lipsa: true }
    return { necunoscut: true }
  } catch { return { necunoscut: true } }
}

export async function asteaptaSw(nav, ms = TIMP_SW_MS) {
  try {
    const r = await cuTermen(nav.serviceWorker.ready, ms, null)
    return r && r.pushManager ? r : null
  } catch { return null }
}
const abonamentBrowser = reg => (reg ? Promise.resolve().then(() => reg.pushManager.getSubscription()).catch(() => null) : Promise.resolve(null))
const anuleaza = sub => (sub ? Promise.resolve().then(() => sub.unsubscribe()).catch(() => false) : Promise.resolve(false))

/** rândul meu pentru acest endpoint (RLS: doar ale mele). { rand } / { lipsa } / { eroare } */
async function randulMeu(client, endpoint) {
  try {
    const { data, error } = await client.from('chat_push_abonamente').select('id, cheie_vapid').eq('endpoint', endpoint).maybeSingle()
    if (error) return lipsaServer(error) ? { lipsa: true } : { eroare: true }
    return { rand: data || null }
  } catch { return { eroare: true } }
}

const MESAJ_NECONFIRMAT = 'Pornite pe acest dispozitiv, dar nu am putut confirma cu serverul (fără internet?). Se reîncearcă la următoarea deschidere.'

// abonamentul browserului (nou dacă lipsește sau are altă cheie) + înregistrarea lui pe cont (idempotentă). Marcajul e deja scris.
async function aboneaza(m, { client, uid, reg, cheie, nou = false }) {
  let sub = await abonamentBrowser(reg)
  if (sub && nou) { await anuleaza(sub); sub = null }
  if (sub) {
    let bun = aceeasiCheie(sub, cheie)
    if (bun === null) { const r = await randulMeu(client, sub.endpoint); bun = r.rand?.cheie_vapid === cheie }
    if (!bun) { await anuleaza(sub); sub = null }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: dinBase64Url(cheie) })
  const j = typeof sub.toJSON === 'function' ? sub.toJSON() : {}
  let error
  try { ({ error } = await client.rpc('fn_chat_push_aboneaza', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_cheie: cheie })) }
  catch (e) { error = { message: String(e?.message || e), code: '' } }
  if (!error) return { stare: STARE.PORNIT }
  if (lipsaServer(error)) return { stare: STARE.INDISPONIBIL }
  if (error.code === 'PT400') {
    // serviciul de push al acestui browser nu e pe lista serverului: abonamentul nu folosește la nimic
    await anuleaza(sub)
    stergeMarcaj(m.stocare, uid)
    return { stare: STARE.NESUPORTAT, mesaj: 'Browserul acesta folosește un serviciu de notificări pe care nu îl putem folosi. Încearcă din Chrome, Edge sau Safari.' }
  }
  if (error.code === '42501') {
    await anuleaza(sub)
    stergeMarcaj(m.stocare, uid)
    return { stare: STARE.OPRIT, mesaj: 'Contul nu poate primi notificări.' }
  }
  // rețea / 5xx: NECUNOSCUT (L05) — intenția rămâne, se reîncearcă la următoarea deschidere
  return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
}

/** la deschiderea paginii: starea reală. Fără marcajul contului: nicio cerere la server (abonamentul străin se anulează local). */
export async function sincronizeaza(m, { client, uid }) {
  const loc = stareLocala(m)
  if (loc) return { stare: loc }
  const marcaj = citesteMarcaj(m.stocare, uid)
  const reg = await asteaptaSw(m.nav)
  if (!reg) return { stare: marcaj ? STARE.PORNIT : STARE.OPRIT, neconfirmat: marcaj, mesaj: marcaj ? MESAJ_NECONFIRMAT : undefined }
  const sub = await abonamentBrowser(reg)
  if (!marcaj) {
    // abonament rămas de la alt cont (sau fără stăpân) pe acest dispozitiv: nu se preia
    if (sub) await anuleaza(sub)
    return { stare: STARE.OPRIT }
  }
  if (m.Notif.permission !== 'granted') {
    // permisiunea a fost resetată din browser: notificările nu mai pot apărea
    stergeMarcaj(m.stocare, uid)
    if (sub) await anuleaza(sub)
    return { stare: STARE.OPRIT }
  }
  const cfg = await citesteConfig(client)
  if (cfg.lipsa) return { stare: STARE.INDISPONIBIL }
  if (!cfg.cheie) return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
  try { return { ...(await aboneaza(m, { client, uid, reg, cheie: cfg.cheie })), cheie: cfg.cheie } }
  catch { return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT, cheie: cfg.cheie } }
}

/** la deschiderea ferestrei de notificări (clic pe clopoțel): cheia serverului, ca abonarea să urmeze imediat după permisiune */
export async function pregateste(m, { client }) {
  const loc = stareLocala(m)
  if (loc) return { stare: loc }
  const cfg = await citesteConfig(client)
  if (cfg.lipsa) return { stare: STARE.INDISPONIBIL }
  if (!cfg.cheie) return { stare: STARE.OPRIT, mesaj: 'Nu am putut verifica serverul de notificări (fără internet?). Încearcă din nou.' }
  return { stare: STARE.OPRIT, cheie: cfg.cheie }
}

/** butonul „Pornește”: permisiunea ÎNTÂI (în gestul omului), apoi marcajul (intenția), abonarea și înregistrarea */
export async function porneste(m, { client, uid, cheie = null }) {
  const loc = stareLocala(m)
  if (loc) return { stare: loc }
  let perm = m.Notif.permission
  if (perm !== 'granted') {
    try { perm = await m.Notif.requestPermission() } catch { perm = m.Notif.permission }
  }
  if (perm === 'denied') return { stare: STARE.BLOCAT }
  if (perm !== 'granted') return { stare: STARE.OPRIT, mesaj: 'Nu ai permis notificările. Apasă din nou când vrei.' }
  const k = cheie || (await citesteConfig(client)).cheie
  if (!k) return { stare: STARE.INDISPONIBIL }
  const reg = await asteaptaSw(m.nav)
  if (!reg) return { stare: STARE.NESUPORTAT, mesaj: 'Pagina nu e gata pentru notificări. Reîncarcă pagina și încearcă din nou.' }
  scrieMarcaj(m.stocare, uid)
  try { return { ...(await aboneaza(m, { client, uid, reg, cheie: k })), cheie: k } }
  catch {
    // abonarea browserului a eșuat (serviciul de push indisponibil / refuz): nimic înregistrat
    stergeMarcaj(m.stocare, uid)
    return { stare: STARE.OPRIT, cheie: k, mesaj: 'Abonarea nu a reușit. Încearcă din nou peste un minut.' }
  }
}

// rândul meu șters + abonamentul browserului anulat, ÎN PARALEL (anularea locală nu așteaptă rețeaua). Nu aruncă.
async function scoate(m, client, msRetea) {
  if (!suportaPush(m)) return
  const reg = await asteaptaSw(m.nav, Math.min(msRetea, 1500))
  const sub = await cuTermen(abonamentBrowser(reg), 1000, null)
  if (!sub) return
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const sterge = (async () => {
    let q = client.from('chat_push_abonamente').delete().eq('endpoint', sub.endpoint)
    if (ctl && typeof q.abortSignal === 'function') q = q.abortSignal(ctl.signal)
    await q
  })().catch(() => {})
  await Promise.all([cuTermen(sterge, msRetea), cuTermen(anuleaza(sub), 1500)])
  try { ctl?.abort() } catch { /* nimic */ }
}

/** „Oprește pe acest dispozitiv” */
export async function opreste(m, { client, uid }) {
  stergeMarcaj(m.stocare, uid)
  try { await scoate(m, client, 5000) } catch { /* nimic */ }
  return { stare: stareLocala(m) || STARE.OPRIT }
}

/** la ieșirea din cont, ÎNAINTEA signOut (ștergerea rândului cere încă sesiunea). Marcajul contului rămâne: la o nouă intrare a ACELUIAȘI
 *  cont notificările repornesc singure; alt cont nu are marcajul și nu primește nimic. Nu aruncă, nu durează mai mult de ~msMax. */
export async function dezleaga({ client }, m = mediu(), msMax = 3000) {
  try { await cuTermen(scoate(m, client, msMax - 500), msMax) } catch { /* ieșirea merge oricum */ }
}

/** sesiunea s-a încheiat fără butonul „Ieși” (alt tab, sesiune expirată): abonamentul browserului se anulează local */
export async function dezleagaLocal(m = mediu()) {
  try {
    if (!suportaPush(m)) return
    const reg = await asteaptaSw(m.nav, 1500)
    await anuleaza(await abonamentBrowser(reg))
  } catch { /* nimic */ }
}

/** „Trimite o notificare de probă” */
export async function trimiteProba(m, { client, uid }) {
  const reg = await asteaptaSw(m.nav)
  const sub = await abonamentBrowser(reg)
  if (!sub) return sincronizeaza(m, { client, uid })
  let res
  try { res = await client.functions.invoke(EDGE, { body: { actiune: 'proba', endpoint: sub.endpoint } }) } catch { res = { error: {} } }
  if (!res?.error) return { stare: STARE.PORNIT, mesaj: 'Proba a plecat: notificarea ar trebui să apară în câteva secunde.' }
  const s = statusEroare(res.error)
  const corp = await corpEroare(res.error)
  if (s === 429) return { stare: STARE.PORNIT, mesaj: 'Ai cerut o probă acum câteva secunde. Mai încearcă peste jumătate de minut.' }
  if (s === 503 || (s === 404 && corp?.eroare !== 'ABONAMENT_LIPSA')) return { stare: STARE.INDISPONIBIL }
  if (s === 403) return { stare: STARE.OPRIT, mesaj: 'Contul nu poate primi notificări.' }
  if (s === 404 || s === 409 || s === 410) {
    // 404 = înregistrarea a dispărut; 409 = cheile serverului s-au schimbat; 410 = abonamentul browserului a expirat (abonament nou)
    scrieMarcaj(m.stocare, uid)
    const cfg = await citesteConfig(client)
    if (!cfg.cheie) return cfg.lipsa ? { stare: STARE.INDISPONIBIL } : { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
    let r
    try { r = await aboneaza(m, { client, uid, reg, cheie: cfg.cheie, nou: s === 410 }) }
    catch { r = { stare: STARE.OPRIT, mesaj: 'Reînnoirea abonamentului nu a reușit. Oprește și pornește din nou notificările.' } }
    return { ...r, cheie: cfg.cheie, mesaj: r.stare === STARE.PORNIT && !r.neconfirmat ? 'Am reînnoit înregistrarea dispozitivului. Apasă din nou „Trimite o probă”.' : r.mesaj }
  }
  if (s === 502) return { stare: STARE.PORNIT, mesaj: 'Serviciul de notificări al browserului nu a primit proba. Mai încearcă peste un minut.' }
  return { stare: STARE.PORNIT, mesaj: 'Proba nu a putut fi trimisă (fără internet?). Încearcă din nou.' }
}

// ─── „arată textul mesajului” ───
/** true / false; null = necunoscut (eroare, server lipsă) */
export async function citesteArataText(client, uid) {
  try {
    const { data, error } = await client.from('chat_push_setari').select('arata_text').eq('user_id', uid).maybeSingle()
    return error ? null : data?.arata_text === true
  } catch { return null }
}
export async function seteazaArataText(client, valoare) {
  try {
    const { data, error } = await client.rpc('fn_chat_push_setari', { p_arata_text: valoare === true })
    return error ? { eroare: true } : { arataText: data === true }
  } catch { return { eroare: true } }
}

// ─── legătura cu service worker-ul (public/sw.js) ───
/** sw.js întreabă paginile dacă arată deja conversația (atunci notificarea nu se vede) și cere deschiderea unei conversații la clic pe
 *  notificare. vizibil(chatId) -> boolean; deschide(chatId) -> boolean (true = deschisă). Întoarce funcția de oprire. */
export function ascultaServiceWorker({ vizibil, deschide }, nav = globalThis.navigator) {
  const sw = nav?.serviceWorker
  if (!sw || typeof sw.addEventListener !== 'function') return () => {}
  const h = e => {
    const d = e?.data
    if (!d || typeof d !== 'object') return
    const id = Number(d.chatId)
    const idBun = Number.isSafeInteger(id) && id > 0
    const port = e.ports && e.ports[0]
    if (d.tip === MESAJ_SW_VIZIBIL && port) {
      let v = false
      try { v = idBun && vizibil(id) === true } catch { v = false }
      try { port.postMessage({ chatId: id, vizibil: v }) } catch { /* sw-ul nu mai ascultă */ }
    } else if (d.tip === MESAJ_SW_DESCHIDE && idBun) {
      let ok = false
      try { ok = typeof deschide === 'function' && deschide(id) === true } catch { ok = false }
      try { port?.postMessage({ chatId: id, deschis: ok }) } catch { /* nimic */ }
    }
  }
  sw.addEventListener('message', h)
  try { sw.startMessages?.() } catch { /* nimic */ }
  return () => sw.removeEventListener('message', h)
}

/** conversația e chiar în fața omului (aceeași regulă ca notificările paginii: vizibilă ȘI fereastra activă) */
export function peEcran(doc = globalThis.document) {
  try { return doc?.visibilityState === 'visible' && doc.hasFocus() === true } catch { return false }
}

/** numărul de pe iconița aplicației instalate (unde browserul îl suportă) */
export function insigna(n, nav = globalThis.navigator) {
  try {
    if (Number.isFinite(n) && n > 0 && typeof nav?.setAppBadge === 'function') return void Promise.resolve(nav.setAppBadge(Math.min(n, 999))).catch(() => {})
    if (typeof nav?.clearAppBadge === 'function') Promise.resolve(nav.clearAppBadge()).catch(() => {})
  } catch { /* nimic */ }
}

/** eticheta notificării unei conversații: aceeași în sw.js și în notificările paginii (una o înlocuiește pe cealaltă, nu se dublează) */
export const etichetaChat = chatId => 'chat-' + chatId
