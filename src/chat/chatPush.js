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
//   * operațiile pe abonament rulează pe rând, sub un lacăt comun filelor; ieșirea din cont le oprește („epoca”), vezi cuLacat;
//   * „Oprește” e ținut minte: nici notificările făcute de pagina deschisă nu mai apar până la o nouă pornire;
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
// valori: '1' = pornite de om pe acest dispozitiv; '0' = oprite EXPLICIT de om („Oprește”: nici notificările paginii deschise); lipsă = nealese
export const cheieMarcaj = uid => 'gazpet-chat-push:' + uid
// stocarea care refuză scrierea (plină / blocată): intenția rămâne în memoria paginii (r3 Jakarinos), legată de starea stocării comune
// de la acel moment (marcajul + epoca); orice intenție ulterioară scrisă de altă filă (marcaj sau epocă schimbate) o înlocuiește (r4)
const faraStocare = {}
const marcajeMemorie = new WeakMap()
const memorie = stocare => {
  const k = stocare && typeof stocare === 'object' ? stocare : faraStocare
  if (!marcajeMemorie.has(k)) marcajeMemorie.set(k, new Map())
  return marcajeMemorie.get(k)
}
const dinStocare = (stocare, k) => { try { return stocare?.getItem(k) ?? null } catch { return null } }
// starea stocării comune, sau null când nu se poate CITI: „nu știu” nu e „lipsă”, deci nici dovada unei intenții din altă filă (r5)
const bazaComuna = (stocare, uid) => {
  try { return stocare ? (stocare.getItem(cheieMarcaj(uid)) ?? null) + '|' + (stocare.getItem(CHEIE_EPOCA) ?? null) : null } catch { return null }
}
const valoareMarcaj = (stocare, uid) => {
  if (!uid) return null
  const mem = memorie(stocare)
  const e = mem.get(uid)
  if (e) {
    const acum = bazaComuna(stocare, uid)
    if (acum === null || acum === e.baza) return e.v
    // intenția a fost luată cât stocarea nu se putea citi: revenirea ei singură nu o anulează; doar o oprire găsită acolo câștigă (sigur)
    if (e.baza === null && dinStocare(stocare, cheieMarcaj(uid)) !== '0') {
      // oprirea se scrie acum și în stocare, ca reîncărcarea paginii să nu găsească vechiul „pornit”
      if (e.v === '0') try { stocare.setItem(cheieMarcaj(uid), '0') } catch { /* rămâne în memorie */ }
      e.baza = bazaComuna(stocare, uid)
      return e.v
    }
    mem.delete(uid)   // altă filă a scris o intenție mai nouă
  }
  return dinStocare(stocare, cheieMarcaj(uid))
}
export const citesteMarcaj = (stocare, uid) => valoareMarcaj(stocare, uid) === '1'
export const opriteExplicit = (stocare, uid) => valoareMarcaj(stocare, uid) === '0'
function puneMarcaj(stocare, uid, v) {
  if (!uid) return
  const mem = memorie(stocare)
  try {
    if (!stocare) throw new Error('fără stocare')
    if (v === null) stocare.removeItem(cheieMarcaj(uid)); else stocare.setItem(cheieMarcaj(uid), v)
    mem.delete(uid)
  } catch { mem.set(uid, { v, baza: bazaComuna(stocare, uid) }) }
}
// epoca scrisă chiar de această filă nu e „intenția altei file”: baza intențiilor din memorie se actualizează
function rebazeaza(stocare) {
  const mem = memorie(stocare)
  for (const [uid, e] of mem) e.baza = bazaComuna(stocare, uid)
}
const scrieMarcaj = (stocare, uid) => puneMarcaj(stocare, uid, '1')
const scrieOprit = (stocare, uid) => puneMarcaj(stocare, uid, '0')
const stergeMarcaj = (stocare, uid) => puneMarcaj(stocare, uid, null)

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
const OPRITA = Object.freeze({ stare: STARE.OPRIT, intrerupta: true })   // operația a fost oprită (ieșire din cont / pagina închisă)

// ─── serializarea operațiilor pe dispozitiv (r1–r2 Jakarinos) ───
// Toate operațiile care ating abonamentul (pornire, sincronizare, probă, ieșire) rulează pe rând, sub un lacăt comun TUTUROR filelor
// (Web Locks; fără el: o coadă în fila curentă), iar starea (marcajul, abonamentul) se citește abia după ce lacătul e luat.
// Oprirea și ieșirea NU așteaptă lacătul peste un termen scurt: scriu întâi intenția și „epoca” în stocarea comună filelor, apoi anulează
// abonamentul local (și rândul de pe server), cu sau fără lacăt. O operație în curs (în orice filă) verifică înaintea FIECĂRUI efect
// (anulare, abonare, înregistrare) și după RPC: epoca filei, epoca comună, pagina vie și — la abonare — intenția „pornite” a contului;
// altfel se oprește, iar un abonament creat între timp e anulat. Înainte de înregistrare se verifică și că sesiunea e a contului (L08).
const NUME_LACAT = 'gazpet-chat-push'
export const CHEIE_EPOCA = 'gazpet-chat-push-epoca'
const epociFila = new WeakMap()       // pe fila (navigator): epoca locală + coada de rezervă
const fila = m => {
  const k = m?.nav && typeof m.nav === 'object' ? m.nav : fila
  if (!epociFila.has(k)) epociFila.set(k, { epoca: 0, coada: Promise.resolve() })
  return epociFila.get(k)
}
const epocaComuna = m => { try { return m?.stocare?.getItem(CHEIE_EPOCA) ?? null } catch { return null } }
/** ieșirea din cont / oprirea: operațiile în curs se opresc la următorul pas, în această filă și în celelalte (stocarea comună) */
export function invalideaza(m) {
  fila(m).epoca++
  try {
    m?.stocare?.setItem(CHEIE_EPOCA, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10))
    rebazeaza(m.stocare)
  } catch { /* doar fila curentă */ }
}
// așteptarea unei cereri de rețea SUB LACĂT: se abandonează când intenția s-a schimbat (oprire / pornire / ieșire, în orice filă) sau după
// termen, ca lacătul să se elibereze (r4 Jakarinos: o probă agățată ținea pe loc „Pornește”). Cererea poate sosi mai târziu: vezi aboneaza.
const RENUNTAT = Symbol('renuntat')
const TIMP_RETEA_MS = 20000
function cuRenuntare(p, ok, ms = TIMP_RETEA_MS) {
  let t, iv
  const gata = new Promise(res => {
    iv = setInterval(() => { if (!ok()) res(RENUNTAT) }, 100)
    t = setTimeout(() => res(RENUNTAT), ms)
  })
  return Promise.race([Promise.resolve(p), gata]).finally(() => { clearInterval(iv); clearTimeout(t) })
}
/** ca cuRenuntare, dar cererea abandonată = `rezerva` (necunoscut); apelantul verifică apoi ok() */
const asteaptaRetea = async (p, ok, rezerva) => { const r = await cuRenuntare(p, ok); return r === RENUNTAT ? rezerva : r }
/** intenția curentă: true cât nu a venit altă intenție (pornire / oprire / ieșire) în această filă sau în alta */
const intentiaCurenta = m => { const F = fila(m), e = F.epoca, ec = epocaComuna(m); return () => e === F.epoca && ec === epocaComuna(m) }
function cuLacat(m, f, viu = null) {
  const F = fila(m)
  const e = F.epoca, ec = epocaComuna(m)
  const ok = () => e === F.epoca && ec === epocaComuna(m) && (typeof viu !== 'function' || viu() === true)
  const ruleaza = () => (ok() ? f(ok) : OPRITA)
  const locks = m?.nav?.locks
  if (locks && typeof locks.request === 'function') {
    try { return Promise.resolve(locks.request(NUME_LACAT, ruleaza)) } catch { /* coada locală */ }
  }
  const p = F.coada.then(ruleaza, ruleaza)
  F.coada = p.catch(() => {})
  return p
}
/** sesiunea clientului e chiar a contului pentru care lucrăm (clientul fără auth, din teste: da) */
async function sesiuneaContului(client, uid) {
  if (typeof client?.auth?.getSession !== 'function') return true
  try { const { data } = await client.auth.getSession(); return !!uid && data?.session?.user?.id === uid } catch { return false }
}

// abonamentul browserului (nou dacă lipsește sau are altă cheie) + înregistrarea lui pe cont (idempotentă). Marcajul e deja scris.
async function aboneaza(m, { client, uid, reg, cheie, nou = false, ok }) {
  // ok(): „Oprește” / ieșirea din ORICE filă (epoca din stocarea comună) opresc abonarea la pasul următor (cuLacat)
  let sub = await abonamentBrowser(reg)
  if (!ok()) return OPRITA
  if (sub && nou) { await anuleaza(sub); sub = null }
  if (sub) {
    let bun = aceeasiCheie(sub, cheie)
    if (bun === null) {
      // browserul nu spune cheia: decide rândul de pe server; o citire eșuată = NECUNOSCUT, abonamentul rămâne (L05 / L18)
      const r = await asteaptaRetea(randulMeu(client, sub.endpoint), ok, { eroare: true })
      if (!ok()) return OPRITA
      if (r.lipsa) return { stare: STARE.INDISPONIBIL }
      if (r.eroare) return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
      bun = !!r.rand && r.rand.cheie_vapid === cheie
    }
    if (!ok()) return OPRITA
    if (!bun) { await anuleaza(sub); sub = null }
  }
  if (!sub) {
    if (!ok()) return OPRITA
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: dinBase64Url(cheie) })
  }
  // ieșirea a venit între timp (sau sesiunea nu e a contului): abonamentul, chiar dacă tocmai creat, se anulează
  if (!(await sesiuneaContului(client, uid)) || !ok()) { await anuleaza(sub); return OPRITA }
  const j = typeof sub.toJSON === 'function' ? sub.toJSON() : {}
  const cerere = (async () => {
    try { return (await client.rpc('fn_chat_push_aboneaza', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_cheie: cheie })).error || null }
    catch (e) { return { message: String(e?.message || e), code: '' } }
  })()
  const rez = await cuRenuntare(cerere, ok)
  // oprirea / ieșirea a venit cât aștepta răspunsul: abonamentul se anulează și rândul abia scris se șterge DUPĂ ce cererea s-a încheiat,
  // chiar dacă sosește târziu (dacă sesiunea e tot a contului; altfel rândul rămas primește 410 și îl șterge plasa serverului).
  // Lacătul nu așteaptă o cerere agățată (r4).
  if (!ok()) {
    await anuleaza(sub)
    const sterge = cerere.then(async () => {
      if (await sesiuneaContului(client, uid)) await client.from('chat_push_abonamente').delete().eq('endpoint', j.endpoint)
    }).catch(() => {})
    if (rez !== RENUNTAT) await cuTermen(sterge, 2000)
    return OPRITA
  }
  // termen depășit fără răspuns: NECUNOSCUT (L05), intenția rămâne
  if (rez === RENUNTAT) return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
  const error = rez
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

async function sincronizeazaSub(m, { client, uid, ok }) {
  const loc = stareLocala(m)
  if (loc) return { stare: loc }
  const reg = await asteaptaSw(m.nav)
  if (!ok()) return OPRITA
  // marcajul se citește sub lacăt, după așteptare (o pornire terminată între timp în altă filă se vede)
  const marcaj = citesteMarcaj(m.stocare, uid)
  if (!reg) return { stare: marcaj ? STARE.PORNIT : STARE.OPRIT, neconfirmat: marcaj, mesaj: marcaj ? MESAJ_NECONFIRMAT : undefined }
  const sub = await abonamentBrowser(reg)
  if (!ok()) return OPRITA
  if (!citesteMarcaj(m.stocare, uid)) {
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
  const cfg = await asteaptaRetea(citesteConfig(client), ok, { necunoscut: true })
  if (!ok()) return OPRITA
  if (cfg.lipsa) return { stare: STARE.INDISPONIBIL }
  if (!cfg.cheie) return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
  try { return { ...(await aboneaza(m, { client, uid, reg, cheie: cfg.cheie, ok })), cheie: cfg.cheie } }
  catch { return { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT, cheie: cfg.cheie } }
}

/** la deschiderea paginii: starea reală. Fără marcajul contului: nicio cerere la server (abonamentul străin se anulează local). */
export function sincronizeaza(m, { client, uid, viu = null }) {
  return cuLacat(m, ok => sincronizeazaSub(m, { client, uid, ok }), viu)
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

/** butonul „Pornește”: permisiunea ÎNTÂI (în gestul omului, înaintea lacătului), apoi sub lacăt marcajul (intenția), abonarea, înregistrarea */
export async function porneste(m, { client, uid, cheie = null, viu = null }) {
  const loc = stareLocala(m)
  if (loc) return { stare: loc }
  let perm = m.Notif.permission
  if (perm !== 'granted') {
    try { perm = await m.Notif.requestPermission() } catch { perm = m.Notif.permission }
  }
  if (perm === 'denied') return { stare: STARE.BLOCAT }
  if (perm !== 'granted') return { stare: STARE.OPRIT, mesaj: 'Nu ai permis notificările. Apasă din nou când vrei.' }
  invalideaza(m)   // intenție nouă: o oprire întârziată (fără lacăt, în orice filă) nu mai atinge abonamentul care urmează
  return cuLacat(m, async ok => {
    const k = cheie || (await asteaptaRetea(citesteConfig(client), ok, { necunoscut: true })).cheie
    if (!ok()) return OPRITA
    if (!k) return { stare: STARE.INDISPONIBIL }
    const reg = await asteaptaSw(m.nav)
    if (!ok()) return OPRITA
    if (!reg) return { stare: STARE.NESUPORTAT, mesaj: 'Pagina nu e gata pentru notificări. Reîncarcă pagina și încearcă din nou.' }
    scrieMarcaj(m.stocare, uid)
    try { return { ...(await aboneaza(m, { client, uid, reg, cheie: k, ok })), cheie: k } }
    catch {
      // abonarea browserului a eșuat (serviciul de push indisponibil / refuz): nimic înregistrat
      stergeMarcaj(m.stocare, uid)
      return { stare: STARE.OPRIT, cheie: k, mesaj: 'Abonarea nu a reușit. Încearcă din nou peste un minut.' }
    }
  }, viu)
}

// rândul meu șters + abonamentul browserului anulat, ÎN PARALEL (anularea locală nu așteaptă rețeaua). Nu aruncă.
// ok(): intenția oprii e tot cea curentă (verificat după așteptări, înaintea efectelor; și pe calea fără lacăt)
async function scoate(m, client, msRetea, ok = () => true) {
  if (!suportaPush(m)) return
  const reg = await asteaptaSw(m.nav, Math.min(msRetea, 1500))
  if (!ok()) return
  const sub = await cuTermen(abonamentBrowser(reg), 1000, null)
  if (!sub || !ok()) return
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const sterge = (async () => {
    let q = client.from('chat_push_abonamente').delete().eq('endpoint', sub.endpoint)
    if (ctl && typeof q.abortSignal === 'function') q = q.abortSignal(ctl.signal)
    await q
  })().catch(() => {})
  await Promise.all([cuTermen(sterge, msRetea), cuTermen(anuleaza(sub), 1500)])
  try { ctl?.abort() } catch { /* nimic */ }
}
// doar anularea locală (fără server), cu termen
async function anuleazaLocal(m) {
  if (!suportaPush(m)) return
  const reg = await asteaptaSw(m.nav, 1000)
  await cuTermen(anuleaza(await cuTermen(abonamentBrowser(reg), 1000, null)), 1000)
}

/** „Oprește pe acest dispozitiv”: oprirea e ținută minte (nici notificările paginii deschise nu mai apar) până la o nouă pornire */
export async function opreste(m, { client, uid }, msMax = 4000) {
  scrieOprit(m.stocare, uid)        // ÎNTÂI intenția (stocare refuzată: în memoria paginii): orice operație în curs se oprește la pasul următor
  invalideaza(m)
  const ok = intentiaCurenta(m)     // o pornire ulterioară (în orice filă) schimbă epoca: oprirea nu mai atinge abonamentul ei
  const t0 = Date.now()
  let gata = false
  try {
    await cuTermen(cuLacat(m, async () => {
      // lacătul venit după termen sau după o nouă pornire: nu mai atinge nimic (scoaterea s-a făcut fără lacăt / omul a repornit)
      if (Date.now() - t0 >= msMax || !ok()) return
      await scoate(m, client, Math.max(300, msMax - 500 - (Date.now() - t0)), ok)
      gata = true
    }), msMax)
  } catch { /* mai jos */ }
  if (!gata && ok()) { try { await cuTermen(scoate(m, client, 1500, ok), 2500) } catch { /* nimic */ } }
  return { stare: stareLocala(m) || STARE.OPRIT }
}

/** la ieșirea din cont, ÎNAINTEA signOut (ștergerea rândului cere încă sesiunea). Operațiile în curs se opresc; marcajul contului rămâne:
 *  la o nouă intrare a ACELUIAȘI cont notificările repornesc singure; alt cont nu are marcajul și nu primește nimic.
 *  Nu aruncă, nu durează mai mult de ~msMax: dacă lacătul nu se eliberează la timp, abonamentul se anulează local, fără lacăt. */
export async function dezleaga({ client }, m = mediu(), msMax = 3000) {
  invalideaza(m)
  const t0 = Date.now()
  let gata = false
  try {
    await cuTermen(cuLacat(m, async () => {
      if (Date.now() - t0 >= msMax) return   // lacătul a venit după termen: ieșirea s-a făcut deja, nu mai atingem nimic pe server
      await scoate(m, client, Math.max(300, msMax - 500 - (Date.now() - t0)))
      gata = true
    }), msMax)
  } catch { /* ieșirea merge oricum */ }
  if (!gata) { try { await anuleazaLocal(m) } catch { /* nimic */ } }
}

/** sesiunea s-a încheiat fără butonul „Ieși” (alt tab, sesiune expirată): operațiile se opresc, abonamentul browserului se anulează local */
export async function dezleagaLocal(m = mediu(), msMax = 3000) {
  invalideaza(m)
  let gata = false
  try { await cuTermen(cuLacat(m, async () => { await anuleazaLocal(m); gata = true }), msMax) } catch { /* nimic */ }
  if (!gata) { try { await anuleazaLocal(m) } catch { /* nimic */ } }
}

/** „Trimite o notificare de probă” */
export function trimiteProba(m, { client, uid, viu = null }) {
  return cuLacat(m, async ok => {
    const reg = await asteaptaSw(m.nav)
    const sub = await abonamentBrowser(reg)
    if (!ok()) return OPRITA
    if (!sub) return sincronizeazaSub(m, { client, uid, ok })
    let res
    // cererea agățată nu ține lacătul: „Oprește” / „Pornește” / ieșirea o abandonează (r4)
    try { res = await asteaptaRetea(client.functions.invoke(EDGE, { body: { actiune: 'proba', endpoint: sub.endpoint } }), ok, { error: {} }) } catch { res = { error: {} } }
    if (!ok()) return OPRITA
    if (!res?.error) return { stare: STARE.PORNIT, mesaj: 'Proba a plecat: notificarea ar trebui să apară în câteva secunde.' }
    const s = statusEroare(res.error)
    const corp = await asteaptaRetea(corpEroare(res.error), ok, null)
    if (s === 429) return { stare: STARE.PORNIT, mesaj: 'Ai cerut o probă acum câteva secunde. Mai încearcă peste jumătate de minut.' }
    if (s === 503 || (s === 404 && corp?.eroare !== 'ABONAMENT_LIPSA')) return { stare: STARE.INDISPONIBIL }
    if (s === 403) return { stare: STARE.OPRIT, mesaj: 'Contul nu poate primi notificări.' }
    if (s === 404 || s === 409 || s === 410) {
      // 404 = înregistrarea a dispărut; 409 = cheile serverului s-au schimbat; 410 = abonamentul browserului a expirat (abonament nou)
      if (!ok()) return OPRITA   // „Oprește” venit cât se citea răspunsul: marcajul „oprite” nu se rescrie
      scrieMarcaj(m.stocare, uid)
      const cfg = await asteaptaRetea(citesteConfig(client), ok, { necunoscut: true })
      if (!ok()) return OPRITA
      if (!cfg.cheie) return cfg.lipsa ? { stare: STARE.INDISPONIBIL } : { stare: STARE.PORNIT, neconfirmat: true, mesaj: MESAJ_NECONFIRMAT }
      let r
      try { r = await aboneaza(m, { client, uid, reg, cheie: cfg.cheie, nou: s === 410, ok }) }
      catch { r = { stare: STARE.OPRIT, mesaj: 'Reînnoirea abonamentului nu a reușit. Oprește și pornește din nou notificările.' } }
      return { ...r, cheie: cfg.cheie, mesaj: r.stare === STARE.PORNIT && !r.neconfirmat ? 'Am reînnoit înregistrarea dispozitivului. Apasă din nou „Trimite o probă”.' : r.mesaj }
    }
    if (s === 502) return { stare: STARE.PORNIT, mesaj: 'Serviciul de notificări al browserului nu a primit proba. Mai încearcă peste un minut.' }
    // rețea / răspuns ilizibil: nu dovedește nimic despre înregistrare → confirmarea de dinainte rămâne (L05 / L18)
    return { stare: STARE.PORNIT, pastreazaConfirmarea: true, mesaj: 'Proba nu a putut fi trimisă (fără internet?). Încearcă din nou.' }
  }, viu)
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

/** pagina deschisă poate face ea notificarea unui mesaj nou? Citit în MOMENTUL afișării (stocarea e comună filelor):
 *  oprite explicit → nu; nealese → da (ca înainte); pornite → doar dacă fila asta știe că push-ul nu e sigur (neconfirmat / server lipsă);
 *  o filă rămasă în urmă (stare veche „oprit”) nu dublează notificarea service worker-ului. */
export function paginaPoateNotifica(m, uid, { stare, neconfirmat } = {}) {
  const v = valoareMarcaj(m?.stocare, uid)
  if (v === '0') return false
  if (v !== '1') return true
  return stare === STARE.INDISPONIBIL || (stare === STARE.PORNIT && neconfirmat === true)
}

/** eticheta notificării unei conversații: aceeași în sw.js și în notificările paginii (una o înlocuiește pe cealaltă, nu se dublează) */
export const etichetaChat = chatId => 'chat-' + chatId
