// ════════════════════════════════════════════════════════════════════════════
// auth-mail — mailurile de cont Supabase („Send Email Hook”) trimise prin Resend. Logica, fără Deno și fără importuri
// (testată cu vitest în src/parola/authMail.test.js; entrypoint: supabase/functions/auth-mail/index.ts). Vezi docs/AUTH_MAIL_HOOK.md.
//
// Ordinea porților (nimic nu pleacă până nu trec toate):
//   1. doar POST, corp ≤ CORP_MAX octeți;
//   2. semnătura Standard Webhooks (webhook-id / webhook-timestamp / webhook-signature, HMAC-SHA256 cu secretul SEND_EMAIL_HOOK_SECRET,
//      forma „v1,whsec_<base64>”), marcaj de timp în ±TOLERANTA_S; altfel 401, nimic trimis;
//   3. doar email_action_type = 'recovery' (ERP-ul nu folosește alte mailuri de cont: înscrierea publică e oprită, conturile se creează
//      din Dashboard / API admin fără mail, emailul se schimbă prin RPC admin); orice alt tip = refuz clar (400), logat fără date personale;
//   4. conturile de teren (PIN, fără mail) și cele dezactivate (banned_until în viitor) = 200 fără trimitere (nu se dezvăluie nimic);
//   5. linkul = ORIGINE_ERP constantă + /parola-noua (+ ?din=chat doar pe varianta exactă permisă) + #token_hash=…&type=recovery.
// În jurnale: fără token, fără adresa întreagă (doar domeniul), fără corpul furnizorului.
// ════════════════════════════════════════════════════════════════════════════

// aceeași valoare ca src/redari/domeniuPublic.js ORIGINE_ERP (testul de paritate le compară)
export const ORIGINE_ERP = 'https://pontaj-pro-sooty.vercel.app'
export const CALE_PAROLA_NOUA = '/parola-noua'
// aceeași valoare ca DOMENIU_TEREN din src/parola/parolaLogica.js (conturile portalului intră cu PIN)
export const DOMENIU_TEREN = 'teren.gazpet.ro'
export const FROM = 'PontajPRO <rapoarte@gazpet.ro>'
export const SUBIECT = 'Resetarea parolei contului Gazpet'
export const URL_RESEND = 'https://api.resend.com/emails'

export const CORP_MAX = 64 * 1024        // payload-ul hook-ului are ~1–2 KB
export const TOLERANTA_S = 5 * 60        // Standard Webhooks: ±5 minute
// Supabase așteaptă un hook HTTP cel mult 5 s; răspundem înainte, cu marjă
export const TERMEN_TOTAL_MS = 4000
export const TIMEOUT_INCERCARE_MS = 2500
export const MARJA_MS = 300
export const PAUZA_RELUARE_MS = 250
export const MIN_RELUARE_MS = 1000       // reluarea pornește doar dacă mai are cel puțin atât
export const TIMP_CORP_MS = 1000         // corpul (~1–2 KB) trebuie să sosească în cel mult atât
const EXPIRAT = Symbol('expirat')

const RX_TOKEN_HASH = /^[A-Za-z0-9_-]{8,256}$/  // la fel ca citesteFragmentRecuperare din parolaLogica.js
const RX_WEBHOOK_ID = /^[A-Za-z0-9_.:-]{1,200}$/
const RX_TIMESTAMP = /^[0-9]{1,12}$/

// ── Răspunsuri în forma cerută de Supabase ───────────────────────────────────
const JSON_H = { 'Content-Type': 'application/json' }
export const ok = () => new Response('{}', { status: 200, headers: JSON_H })
// Supabase reia un hook HTTP doar la 429 / 503 CU antet Retry-After nevid (în același buget total de 5 s)
export const eroare = (http_code, message) =>
  new Response(JSON.stringify({ error: { http_code, message } }), {
    status: http_code, headers: http_code === 429 || http_code === 503 ? { ...JSON_H, 'Retry-After': '1' } : JSON_H,
  })

// ── Jurnal fără date personale ───────────────────────────────────────────────
export function domeniuEmail(email) {
  const s = String(email || '')
  const i = s.lastIndexOf('@')
  return i > 0 ? s.slice(i + 1).toLowerCase().slice(0, 100) : '?'
}

// ── Corpul, citit cu plafon de mărime ȘI de timp (Content-Length poate lipsi sau minți; un corp lent nu ține funcția peste termen) ──
// rezultat: textul | null (prea mare / nu e UTF-8) | undefined (lent, întrerupt sau eroare de flux)
export async function citesteCorp(req, max = CORP_MAX, termenMs = TIMP_CORP_MS) {
  const cl = req.headers.get('content-length')
  if (cl !== null && (!/^[0-9]{1,12}$/.test(cl) || Number(cl) > max)) return null
  if (!req.body) return ''
  let reader
  try { reader = req.body.getReader() } catch { return undefined }
  // anularea nu se așteaptă (poate rămâne agățată); eventuala ei eroare e înghițită
  const anuleaza = () => { try { Promise.resolve(reader.cancel()).catch(() => {}) } catch { /* nimic */ } }
  let timer
  const expira = new Promise(res => { timer = setTimeout(() => res(EXPIRAT), termenMs) })
  const bucati = []
  let total = 0
  try {
    for (;;) {
      const pas = await Promise.race([reader.read(), expira])
      if (pas === EXPIRAT) { anuleaza(); return undefined }
      const { done, value } = pas
      if (done) break
      if (!(value instanceof Uint8Array)) { anuleaza(); return undefined }
      total += value.byteLength
      if (total > max) { anuleaza(); return null }
      bucati.push(value)
    }
  } catch { anuleaza(); return undefined } finally { clearTimeout(timer) }
  const tot = new Uint8Array(total)
  let p = 0
  for (const b of bucati) { tot.set(b, p); p += b.byteLength }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(tot) } catch { return null }
}

// ── Semnătura Standard Webhooks ──────────────────────────────────────────────
function b64LaOcteti(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 !== 0) return null
  try {
    const bin = atob(s)
    const u = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
    return u
  } catch { return null }
}
function octetiLaB64(u) {
  let bin = ''
  for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i])
  return btoa(bin)
}
function egalTimpConstant(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]
  return d === 0
}

/** cheia HMAC din „v1,whsec_<base64>” (forma din Dashboard); null = secret lipsă / stricat */
export function cheieDinSecret(secret) {
  const s = String(secret || '').trim()
  const m = /^(?:v1,)?whsec_([A-Za-z0-9+/]+={0,2})$/.exec(s)
  if (!m) return null
  const k = b64LaOcteti(m[1])
  return k && k.length >= 16 ? k : null
}

export async function semnaturaV1(cheie, id, ts, corp) {
  const k = await crypto.subtle.importKey('raw', cheie, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${id}.${ts}.${corp}`))
  return octetiLaB64(new Uint8Array(sig))
}

/** true doar dacă antetele sunt bine formate, marcajul e în fereastră și o semnătură v1 se potrivește */
export async function verificaSemnatura(cheie, headers, corp, acumMs) {
  const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sigs = headers.get('webhook-signature')
  if (!cheie || !id || !ts || !sigs) return false
  if (!RX_WEBHOOK_ID.test(id) || !RX_TIMESTAMP.test(ts)) return false
  const t = Number(ts)
  if (!Number.isFinite(acumMs) || Math.abs(Math.floor(acumMs / 1000) - t) > TOLERANTA_S) return false
  const asteptat = b64LaOcteti(await semnaturaV1(cheie, id, ts, corp))
  let gasit = false
  for (const parte of String(sigs).split(' ')) {
    const [ver, val] = parte.split(',', 2)
    if (ver !== 'v1' || !val) continue
    if (egalTimpConstant(asteptat, b64LaOcteti(val))) gasit = true
  }
  return gasit
}

// ── Destinatar, conturi excluse, link ────────────────────────────────────────
export function emailValid(e) {
  return typeof e === 'string' && e.length <= 254 && /^[^\s@<>",;:()\[\]\\]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e)
}
export function esteTeren(user) {
  const d = domeniuEmail(user?.email)
  return d === DOMENIU_TEREN || d.endsWith('.' + DOMENIU_TEREN) || user?.app_metadata?.tip_cont === 'teren'
}
/** dezactivat = banned_until în viitor; o valoare care nu se poate citi = tratată ca dezactivat (nu se trimite) */
export function esteDezactivat(user, acumMs) {
  const b = user?.banned_until
  if (b === undefined || b === null || b === '' || b === 'none') return false
  const t = Date.parse(String(b))
  if (!Number.isFinite(t)) return true
  return t > acumMs
}
export const REDIRECT_CHAT = `${ORIGINE_ERP}${CALE_PAROLA_NOUA}?din=chat`
/** linkul din mail: originea e mereu constanta; redirect_to decide DOAR dacă se adaugă ?din=chat (potrivire exactă) */
export function construiesteLink(tokenHash, redirectTo) {
  if (typeof tokenHash !== 'string' || !RX_TOKEN_HASH.test(tokenHash)) return null
  const q = redirectTo === REDIRECT_CHAT ? '?din=chat' : ''
  return `${ORIGINE_ERP}${CALE_PAROLA_NOUA}${q}#token_hash=${encodeURIComponent(tokenHash)}&type=recovery`
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function compuneMail(link) {
  const L = esc(link)
  const text = [
    'Resetarea parolei',
    '',
    'Cineva a cerut o parolă nouă pentru contul tău Gazpet. Ca să alegi parola nouă, deschide linkul de mai jos:',
    '',
    link,
    '',
    'Linkul merge o singură dată și expiră după o oră.',
    'Dacă nu ai cerut tu, ignoră mailul: parola rămâne aceeași.',
    '',
    'Gazpet Instal',
  ].join('\n')
  const html = `<!doctype html><html lang="ro"><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Segoe UI,Arial,sans-serif;color:#1f2328">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d0d7de;border-radius:10px;padding:24px">
<h2 style="margin:0 0 12px;font-size:20px">Resetarea parolei</h2>
<p style="font-size:15px;line-height:1.5">Cineva a cerut o parolă nouă pentru contul tău Gazpet. Ca să alegi parola nouă, apasă butonul:</p>
<p style="margin:20px 0"><a href="${L}" style="background:#1f6feb;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">Alege parola nouă</a></p>
<p style="font-size:13px;line-height:1.5;color:#57606a">Dacă butonul nu merge, copiază linkul în browser:<br><span style="word-break:break-all">${L}</span></p>
<p style="font-size:14px;line-height:1.5">Linkul merge o singură dată și expiră după o oră.<br>Dacă nu ai cerut tu, ignoră mailul: parola rămâne aceeași.</p>
<p style="font-size:13px;color:#57606a;margin-top:24px">Gazpet Instal</p>
</div></body></html>`
  return { subject: SUBIECT, html, text }
}

// ── Trimiterea prin Resend: cheie de idempotență = id-ul webhook-ului, o reluare doar la 429 / 5xx dacă încape ──
const asteapta = ms => new Promise(r => setTimeout(r, ms))

async function incercare(fetcher, cheieApi, cheieIdem, corp, timeoutMs) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const r = await fetcher(URL_RESEND, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cheieApi, 'Content-Type': 'application/json', 'Idempotency-Key': cheieIdem },
      body: corp, signal: ac.signal,
    })
    try { await r.text() } catch { /* corpul furnizorului nu se folosește și nu se loghează */ }
    return { status: r.status }
  } catch {
    return { status: 0 } // timeout / rețea = necunoscut (L05)
  } finally { clearTimeout(t) }
}

/** { rezultat: 'trimis' | 'esec' | 'necunoscut', status, incercari } */
export async function trimiteResend({ fetcher, cheieApi, webhookId, mesaj, startMs, acum }) {
  const cheieIdem = `auth-mail/${webhookId}`
  const corp = JSON.stringify(mesaj)
  const ramas = () => TERMEN_TOTAL_MS - (acum() - startMs)
  let incercari = 0, status = 0
  for (;;) {
    const disponibil = ramas() - MARJA_MS
    if (disponibil <= 0) break
    incercari++
    ;({ status } = await incercare(fetcher, cheieApi, cheieIdem, corp, Math.min(TIMEOUT_INCERCARE_MS, disponibil)))
    if (status >= 200 && status < 300) return { rezultat: 'trimis', status, incercari }
    const reluabil = status === 429 || status >= 500
    if (!reluabil || incercari >= 2) break
    if (ramas() - MARJA_MS - PAUZA_RELUARE_MS < MIN_RELUARE_MS) break
    await asteapta(PAUZA_RELUARE_MS)
  }
  const rezultat = status === 0 || status === 409 || status === 429 || status >= 500 ? 'necunoscut' : 'esec'
  return { rezultat, status, incercari }
}

// ── Handler ──────────────────────────────────────────────────────────────────
/**
 * @param {Request} req
 * @param {{ env: (k:string)=>string|undefined, fetcher: typeof fetch, acum?: ()=>number, log?: (o:object)=>void }} dep
 */
export async function trateaza(req, dep) {
  const log = dep.log || (o => console.log(JSON.stringify(o)))
  try {
    return await trateazaIntern(req, { ...dep, log })
  } catch {
    // orice excepție neprevăzută = răspuns generic în forma Supabase, fără detalii (nimic nu s-a trimis după un throw înaintea fetch-ului)
    try { log({ ev: 'auth_mail_eroare', motiv: 'exceptie' }) } catch { /* nimic */ }
    return eroare(500, 'Eroare internă')
  }
}

async function trateazaIntern(req, dep) {
  const acum = dep.acum || (() => Date.now())
  const log = dep.log
  const startMs = acum()
  if (req.method !== 'POST') return eroare(405, 'Metodă nepermisă')

  const corp = await citesteCorp(req)
  if (corp === null) { log({ ev: 'auth_mail_refuz', motiv: 'corp_prea_mare' }); return eroare(413, 'Cerere prea mare') }
  if (corp === undefined) { log({ ev: 'auth_mail_refuz', motiv: 'corp_necitit' }); return eroare(400, 'Cerere invalidă') }

  const cheie = cheieDinSecret(dep.env('SEND_EMAIL_HOOK_SECRET'))
  if (!cheie) { log({ ev: 'auth_mail_eroare', motiv: 'secret_hook_lipsa' }); return eroare(500, 'Configurare incompletă') }
  if (!(await verificaSemnatura(cheie, req.headers, corp, acum()))) {
    log({ ev: 'auth_mail_refuz', motiv: 'semnatura' })
    return eroare(401, 'Semnătură invalidă')
  }

  let date
  try { date = JSON.parse(corp) } catch { date = null }
  const user = date?.user, ed = date?.email_data
  if (!user || typeof user !== 'object' || !ed || typeof ed !== 'object') {
    log({ ev: 'auth_mail_refuz', motiv: 'payload' })
    return eroare(400, 'Cerere invalidă')
  }
  const tip = typeof ed.email_action_type === 'string' ? ed.email_action_type.slice(0, 60).replace(/[^a-z_]/g, '?') : '?'
  if (ed.email_action_type !== 'recovery') {
    log({ ev: 'auth_mail_refuz', motiv: 'tip_neacceptat', tip })
    return eroare(400, `Tipul de mail „${tip}” nu este folosit de ERP`)
  }
  if (!emailValid(user.email)) { log({ ev: 'auth_mail_refuz', motiv: 'email_invalid', tip }); return eroare(400, 'Cerere invalidă') }
  const domeniu = domeniuEmail(user.email)
  if (esteTeren(user)) { log({ ev: 'auth_mail_omis', motiv: 'cont_teren', tip, domeniu }); return ok() }
  if (esteDezactivat(user, acum())) { log({ ev: 'auth_mail_omis', motiv: 'cont_dezactivat', tip, domeniu }); return ok() }

  const link = construiesteLink(ed.token_hash, ed.redirect_to)
  if (!link) { log({ ev: 'auth_mail_refuz', motiv: 'token_invalid', tip, domeniu }); return eroare(400, 'Cerere invalidă') }
  const cheieApi = dep.env('RESEND_API_KEY')
  if (!cheieApi) { log({ ev: 'auth_mail_eroare', motiv: 'resend_lipsa', tip, domeniu }); return eroare(500, 'Configurare incompletă') }

  const m = compuneMail(link)
  const r = await trimiteResend({
    fetcher: dep.fetcher, cheieApi, webhookId: req.headers.get('webhook-id'), startMs, acum,
    mesaj: { from: FROM, to: [user.email], subject: m.subject, html: m.html, text: m.text },
  })
  log({ ev: 'auth_mail_trimitere', tip, domeniu, rezultat: r.rezultat, status: r.status, incercari: r.incercari })
  if (r.rezultat === 'trimis') return ok()
  return eroare(r.rezultat === 'necunoscut' ? 503 : 500, 'Mailul nu a putut fi trimis acum')
}
