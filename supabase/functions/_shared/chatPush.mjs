// chatPush.mjs — logica edge-ului „chat-push” (Chat Web Gazpet, notificari Web Push; migrarea 20270313a). NEPUBLICAT: publicarea, secretele
// si aplicarea migrarii = decizie separata, cu „da”. JS simplu (fara Deno / TypeScript in logica), testat cu vitest: src/chatPushEdge.test.js.
// Contractul:
//   * apel INTERN (trigger-ul mesajelor noi / plasa pg_cron, prin pg_net): POST { mod: 'mesaj' | 'plasa' } cu antetul x-chat-push-secret =
//     Vault CHAT_PUSH_SECRET, verificat in BD prin fn_verifica_secret (fail closed; accepta si _VECHI pe durata unei rotiri). Apoi, pana la
//     TIMP_MAXIM_MS: fn_chat_push_preia (lot cu tokenul rularii) -> trimiterea fiecarei notificari (cel mult PARALEL deodata, TIMEOUT_MS fiecare)
//     -> fn_chat_push_rezultate (CAS pe token). Regulile (destinatari, reluari, curatenie) sunt in BD; aici doar se executa.
//   * apel al UTILIZATORULUI (Authorization: Bearer <JWT>):
//       { actiune: 'config' }            -> cheia publica VAPID (publica prin natura ei; clientul o compara cu cea a abonamentului la pornire);
//       { actiune: 'proba', endpoint }   -> fn_chat_push_proba CA UTILIZATORUL (doar abonamentul lui, una la 30 s) -> o notificare de proba.
//   * endpoint-ul se trimite DOAR daca e al unui serviciu de push cunoscut (ENDPOINT_RE, acelasi text ca CHECK-ul din migrare; testul static
//     le compara): edge-ul nu face cereri spre alte adrese.
//   * clasificarea raspunsului serviciului de push: 2xx = trimis; 404 / 410 = abonament expirat (sters de plasa); 429 / 5xx / timeout / retea =
//     reluare (Retry-After respectat, cel mult 1 ora); alte 4xx / criptare esuata = esuat. Nimic din raspuns nu se scrie in jurnal, doar codul.
export const ANTET_SECRET = 'x-chat-push-secret'
export const ENDPOINT_TEXT = '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]{1,63}[.]notify[.]windows[.]com|web[.]push[.]apple[.]com)/[!-~]+$'
export const ENDPOINT_RE = new RegExp(ENDPOINT_TEXT)
export const ENDPOINT_MAX = 1000
export const LOT = 50
export const PARALEL = 10
export const TIMEOUT_MS = 10000
export const TIMP_MAXIM_MS = 40000
export const TTL_S = 86400
const RE_SECRET = /^[0-9a-f]{64}$/
const RE_CHEIE_PUBLICA = /^[A-Za-z0-9_-]{87}$/
const RE_CHEIE_PRIVATA = /^[A-Za-z0-9_-]{43}$/
const RE_SUBIECT = /^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/
const RE_COD = /^[a-z0-9_]{1,40}$/
const ANTETE_PERMISE = 'authorization, x-client-info, apikey, content-type'

export const endpointPermis = e => typeof e === 'string' && e.length <= ENDPOINT_MAX && ENDPOINT_RE.test(e)

// cheile VAPID din Edge Secrets (doar forma; valorile nu se scriu nicaieri)
export function configVapid(env) {
  const publica = env('VAPID_PUBLIC_KEY') || '', privata = env('VAPID_PRIVATE_KEY') || '', subiect = env('VAPID_SUBJECT') || ''
  if (!RE_CHEIE_PUBLICA.test(publica) || !RE_CHEIE_PRIVATA.test(privata) || !RE_SUBIECT.test(subiect)) return null
  return { publica, privata, subiect }
}

export function antetCors(req, env) {
  const permis = (env('CHAT_PUSH_ORIGINE') || '').split(',').map(s => s.trim()).filter(Boolean)
  const o = req.headers.get('origin') || ''
  return permis.includes(o) ? { 'access-control-allow-origin': o, vary: 'origin', 'access-control-allow-headers': ANTETE_PERMISE,
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600' } : {}
}
function json(status, corp, cors = {}) {
  return new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } })
}

// Retry-After: secunde sau data HTTP; lipsa / invalid = 0; plafon 3600
export function secundeRetryAfter(v, acum = Date.now()) {
  if (v == null || v === '') return 0
  const s = String(v).trim()
  if (/^[0-9]{1,9}$/.test(s)) return Math.min(Number(s), 3600)
  const t = Date.parse(s)
  if (!Number.isFinite(t)) return 0
  return Math.max(0, Math.min(Math.ceil((t - acum) / 1000), 3600))
}

// raspunsul serviciului de push -> rezultatul pentru fn_chat_push_rezultate
export function clasifica(r, acum = Date.now()) {
  if (!r || r.eroare) {
    const cod = r && r.eroare === 'timeout' ? 'timeout' : r && r.eroare === 'criptare' ? 'criptare' : 'retea'
    return cod === 'criptare' ? { rezultat: 'esuat', cod } : { rezultat: 'reia', cod }
  }
  const st = Number(r.status)
  const cod = Number.isInteger(st) && st >= 100 && st <= 599 ? 'http_' + st : 'http_necunoscut'
  if (st >= 200 && st < 300) return { rezultat: 'trimis', cod }
  if (st === 404 || st === 410) return { rezultat: 'abonament_expirat', cod }
  if (st === 429 || (st >= 500 && st <= 599)) {
    const s = secundeRetryAfter(r.retryAfter, acum)
    return s > 0 ? { rezultat: 'reia', cod, reia_dupa_s: s } : { rezultat: 'reia', cod }
  }
  return { rezultat: 'esuat', cod }
}

// o trimitere: detaliile cererii (criptare aes128gcm + VAPID, prin biblioteca web-push) -> fetch cu termen -> clasificare
//   detalii(abonament, text, optiuni) -> { endpoint, method, headers, body } (aruncare = criptare esuata)
export async function trimiteUnul({ endpoint, p256dh, auth, continut, topic }, { vapid, detalii, fetchFn, timeoutMs = TIMEOUT_MS, acum = () => Date.now() }) {
  if (!endpointPermis(endpoint)) return { rezultat: 'esuat', cod: 'endpoint_interzis' }
  let d
  try {
    d = detalii({ endpoint, keys: { p256dh, auth } }, JSON.stringify(continut), {
      vapidDetails: { subject: vapid.subiect, publicKey: vapid.publica, privateKey: vapid.privata },
      TTL: TTL_S, urgency: 'high', contentEncoding: 'aes128gcm', ...(topic ? { topic } : {}),
    })
  } catch {
    return clasifica({ eroare: 'criptare' })
  }
  // reverificare: cererea pleaca DOAR spre endpoint-ul abonamentului (permis)
  if (!d || d.endpoint !== endpoint || !endpointPermis(d.endpoint)) return { rezultat: 'esuat', cod: 'endpoint_interzis' }
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetchFn(d.endpoint, { method: d.method || 'POST', headers: d.headers, body: d.body, signal: ctl.signal, redirect: 'manual' })
    try { await r.body?.cancel?.() } catch { /* corpul raspunsului nu se citeste */ }
    return clasifica({ status: r.status, retryAfter: r.headers?.get?.('retry-after') }, acum())
  } catch (e) {
    return clasifica({ eroare: ctl.signal.aborted ? 'timeout' : 'retea' })
  } finally {
    clearTimeout(t)
  }
}

// cel mult n promisiuni deodata, ordinea rezultatelor = ordinea elementelor
export async function inParalel(elemente, n, f) {
  const rez = new Array(elemente.length)
  let i = 0
  const lucrator = async () => { while (i < elemente.length) { const k = i++; rez[k] = await f(elemente[k], k) } }
  await Promise.all(Array.from({ length: Math.min(n, elemente.length) }, lucrator))
  return rez
}

// un rand intors de fn_chat_push_preia -> forma trimiterii (null = rand invalid, se raporteaza esuat)
export function randPreluat(x) {
  if (!x || typeof x !== 'object' || !Number.isSafeInteger(Number(x.coada_id)) || Number(x.coada_id) <= 0) return null
  const c = x.continut
  if (!c || typeof c !== 'object' || c.v !== 1) return null
  const chat = Number(c.c)
  return { id: Number(x.coada_id), endpoint: x.ab_endpoint, p256dh: x.ab_p256dh, auth: x.ab_auth, continut: c,
    topic: Number.isSafeInteger(chat) && chat > 0 ? 'c' + chat : null }
}

// modul intern: loturi pana se goleste coada sau se termina timpul. Intoarce numaratoarea (fara date ale oamenilor).
// Contractul cu fn_chat_push_preia: preluarea inchide INTAI toate sarcinile scadente care nu mai trebuie trimise, deci un lot mai scurt decat
// `lot` inseamna ca nu mai e nimic scadent (randurile tinute de alta rulare le trimite aceea). Fiecare sarcina se verifica DIN NOU in BD
// (fn_chat_push_verifica) chiar inainte de cererea ei: mesaj sters / destinatar iesit / abonament expirat / cheie schimbata intre timp = nu
// se mai trimite (BD o inchide); verificare esuata = reluare mai tarziu, fara trimitere. O cerere deja plecata nu se mai poate opri.
export async function proceseazaCoada({ rpc, vapid, detalii, fetchFn, token, acum = () => Date.now(), timpMaximMs = TIMP_MAXIM_MS, lot = LOT, paralel = PARALEL, timeoutMs = TIMEOUT_MS }) {
  const start = acum()
  const total = { loturi: 0, trimise: 0, reluate: 0, esuate: 0, expirate: 0, anulate: 0, neinregistrate: 0 }
  while (acum() - start + timeoutMs < timpMaximMs) {
    const { data, error } = await rpc('fn_chat_push_preia', { p_token: token, p_limita: lot, p_cheie: vapid.publica })
    if (error) { total.eroare = 'preia'; break }
    const randuri = Array.isArray(data) ? data : []
    if (randuri.length === 0) break
    total.loturi++
    const rezultate = await inParalel(randuri, paralel, async x => {
      const r = randPreluat(x)
      if (!r) return Number.isSafeInteger(Number(x?.coada_id)) && Number(x.coada_id) > 0 ? { id: Number(x.coada_id), rezultat: 'esuat', cod: 'continut_invalid' } : null
      let v
      try { v = await rpc('fn_chat_push_verifica', { p_token: token, p_id: r.id, p_cheie: vapid.publica }) } catch { v = { error: true } }
      if (v?.error) return { id: r.id, rezultat: 'reia', cod: 'verificare' }
      if (v?.data !== true) { total.anulate++; return null }   // inchisa deja in BD (sau nu mai e a acestei rulari)
      return { id: r.id, ...(await trimiteUnul(r, { vapid, detalii, fetchFn, timeoutMs, acum })) }
    })
    const lista = rezultate.filter(Boolean).map(r => ({ id: r.id, rezultat: r.rezultat, cod: RE_COD.test(r.cod || '') ? r.cod : r.rezultat,
      ...(r.reia_dupa_s ? { reia_dupa_s: r.reia_dupa_s } : {}) }))
    for (const r of lista) {
      if (r.rezultat === 'trimis') total.trimise++
      else if (r.rezultat === 'reia') total.reluate++
      else if (r.rezultat === 'abonament_expirat') total.expirate++
      else total.esuate++
    }
    const scr = await rpc('fn_chat_push_rezultate', { p_token: token, p_rezultate: lista })
    if (scr.error) { total.eroare = 'rezultate'; break }
    // randurile neinchise (CAS pierdut: alt lucrator le-a preluat dupa un lease expirat) nu se mai ating
    total.neinregistrate += Math.max(0, lista.length - Number(scr.data || 0))
    if (randuri.length < lot) break
  }
  return total
}

// u = calea relativa (fara domeniu): sw.js o deschide pe originea lui, ca la mesaje (/chat/c/<id>)
const CONTINUT_PROBA = { v: 1, proba: true, u: '/chat/', t: 'Chat Gazpet', b: 'Notificările merg pe acest dispozitiv.', n: 0 }

// intrarea: deps = { env, server: { rpc } (service_role), caUtilizator(auth) -> { rpc }, detalii, fetchFn, uuid, acum }
export async function trateaza(req, deps) {
  const cors = antetCors(req, deps.env)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json(405, { ok: false, eroare: 'METODA' }, cors)
  let corp
  try {
    const text = await req.text()
    if (text.length > 4096) return json(413, { ok: false, eroare: 'CERERE_PREA_MARE' }, cors)
    corp = JSON.parse(text)
  } catch { return json(400, { ok: false, eroare: 'CERERE_INVALIDA' }, cors) }
  if (!corp || typeof corp !== 'object' || Array.isArray(corp)) return json(400, { ok: false, eroare: 'CERERE_INVALIDA' }, cors)

  // --- apelul intern (BD): antetul secret, verificat in BD, fail closed
  const secret = req.headers.get(ANTET_SECRET)
  if (secret != null) {
    if (!RE_SECRET.test(secret) || (corp.mod !== 'mesaj' && corp.mod !== 'plasa') || Object.keys(corp).length !== 1) return json(401, { ok: false, eroare: 'NEAUTORIZAT' })
    let bun = false
    try { const { data, error } = await deps.server.rpc('fn_verifica_secret', { p_nume: 'CHAT_PUSH_SECRET', p_secret: secret }); bun = !error && data === true } catch { bun = false }
    if (!bun) return json(401, { ok: false, eroare: 'NEAUTORIZAT' })
    const vapid = configVapid(deps.env)
    if (!vapid) return json(503, { ok: false, eroare: 'CHAT_PUSH_NECONFIGURAT' })
    try {
      const total = await proceseazaCoada({ rpc: (n, a) => deps.server.rpc(n, a), vapid, detalii: deps.detalii, fetchFn: deps.fetchFn, token: deps.uuid(), acum: deps.acum })
      return json(total.eroare ? 500 : 200, { ok: !total.eroare, ...total })
    } catch { return json(500, { ok: false, eroare: 'RULARE' }) }
  }

  // --- apelul utilizatorului
  const auth = req.headers.get('authorization') || ''
  if (!/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(auth)) return json(401, { ok: false, eroare: 'AUTENTIFICARE' }, cors)
  const vapid = configVapid(deps.env)
  if (corp.actiune === 'config' && Object.keys(corp).length === 1) {
    return vapid ? json(200, { ok: true, cheie_publica: vapid.publica }, cors) : json(503, { ok: false, eroare: 'CHAT_PUSH_NECONFIGURAT' }, cors)
  }
  if (corp.actiune === 'proba' && Object.keys(corp).sort().join(',') === 'actiune,endpoint' && endpointPermis(corp.endpoint)) {
    if (!vapid) return json(503, { ok: false, eroare: 'CHAT_PUSH_NECONFIGURAT' }, cors)
    let r
    try { r = await deps.caUtilizator(auth).rpc('fn_chat_push_proba', { p_endpoint: corp.endpoint }) } catch { return json(502, { ok: false, eroare: 'BD', necunoscut: true }, cors) }
    if (r.error) {
      const c = r.error.code
      if (c === 'PT429') return json(429, { ok: false, eroare: 'PREA_DES' }, cors)
      if (c === 'PT404') return json(404, { ok: false, eroare: 'ABONAMENT_LIPSA' }, cors)
      if (c === '42501') return json(403, { ok: false, eroare: 'ACCES' }, cors)
      if (c === 'PGRST202' || c === '42883') return json(503, { ok: false, eroare: 'CHAT_PUSH_INDISPONIBIL' }, cors)
      return json(502, { ok: false, eroare: 'BD', necunoscut: true }, cors)
    }
    const ab = Array.isArray(r.data) ? r.data[0] : null
    if (!ab || ab.ab_endpoint !== corp.endpoint) return json(404, { ok: false, eroare: 'ABONAMENT_LIPSA' }, cors)
    if (ab.ab_cheie !== vapid.publica) return json(409, { ok: false, eroare: 'CHEIE_SCHIMBATA' }, cors)
    const rez = await trimiteUnul({ endpoint: ab.ab_endpoint, p256dh: ab.ab_p256dh, auth: ab.ab_auth, continut: CONTINUT_PROBA, topic: 'proba' },
      { vapid, detalii: deps.detalii, fetchFn: deps.fetchFn, acum: deps.acum })
    if (rez.rezultat === 'abonament_expirat') {
      // 404 / 410: abonamentul testat se marcheaza expirat (doar al omului, doar versiunea testata; plasa il sterge). Un esec aici nu schimba
      // raspunsul: clientul se reaboneaza oricum (abonament nou), iar abonamentul vechi primeste 404 / 410 si la urmatorul mesaj.
      let marcat = false
      try { const m = await deps.caUtilizator(auth).rpc('fn_chat_push_proba_expirat', { p_id: ab.ab_id, p_versiune: ab.ab_versiune }); marcat = !m.error && m.data === true } catch { marcat = false }
      return json(410, { ok: false, eroare: 'ABONAMENT_EXPIRAT', rezultat: rez.rezultat, cod: rez.cod, marcat }, cors)
    }
    return json(rez.rezultat === 'trimis' ? 200 : 502, { ok: rez.rezultat === 'trimis', rezultat: rez.rezultat, cod: rez.cod }, cors)
  }
  return json(400, { ok: false, eroare: 'CERERE_INVALIDA' }, cors)
}
