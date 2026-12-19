// portalAcces.mjs — logica edge-ului „portal-acces” (portal angajat F1c: activare B / C + login). NEDEPLOYAT (decizie separată, cu „da”).
// JS simplu (fără Deno / TypeScript în logică), ca să fie testat cu vitest: supabase/functions/_shared/portalAcces.test.js.
// Contractul (spec 5, migrarea 20270306b):
//   * cererea vine de la un telefon NEAUTENTIFICAT (verify_jwt = false la publicare): poarta reală e în BD (RPC-uri EXECUTE doar
//     service_role, cu limite atomice și răspunsuri uniforme); edge-ul doar calculează sursa (HMAC pe IP), apelează RPC-ul, trimite SMS-ul
//     prin furnizorul ales (aici DOAR NO-OP) și, la login reușit, obține sesiunea GoTrue a contului (link magic generat + verificat pe server,
//     fără mail: domeniul teren nu primește mail);
//   * răspunsurile către telefon sunt uniforme (aceleași câmpuri, aceeași durată minimă); câmpul intern „trimite” / codul SMS nu ies niciodată;
//   * comutatoare (doar nume de secrete / variabile, fără valori): PORTAL_ACCES_ACTIV = 'da' (altfel 503, edge inert),
//     PORTAL_IP_HMAC_CHEIE (>= 32 caractere; altfel 503), plus comutatorul SMS din BD (portal_setari.sms_activare, OPRIT la instalare);
//   * service_role e folosit DOAR pentru RPC-urile portalului (fără acces direct la tabele: nu are drepturi pe ele) și pentru API-ul admin
//     Auth (generarea link-ului de autentificare a contului teren, ca să nu existe parolă).
//   * erorile tehnice (RPC / rețea / Auth) = 503 {ok:false, eroare:'temporar'} (necunoscut ≠ refuz: telefonul reîncearcă; limitele din BD
//     se aplică oricum). Niciun detaliu de eroare, telefon, nume sau cod nu se scrie în loguri.

export const REFUZ = Object.freeze({ ok: false })
export const DURATA_MINIMA_MS = 900
export const CORP_MAXIM = 4096
const RE_HEX64 = /^[0-9a-f]{64}$/
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Furnizorul de mesaje: interfața { nume, trimite({ catre, text }) -> { stare: 'trimis' | 'esuat' | 'necunoscut' } }.
// SINGURA implementare din F1c = NO-OP: nu iese nimic în rețea (trimiterea reală = decizie separată, cu „da”, prin adaptorul SMS existent).
export const furnizorNoop = Object.freeze({
  nume: 'noop',
  async trimite() { return { stare: 'esuat', motiv: 'furnizor_noop' } }
})

// Textul SMS: GSM-7, fără diacritice, sub 160 de caractere, fără date personale; doar codul.
export function textSms(cod) {
  if (!/^[0-9]{6}$/.test(String(cod || ''))) return null
  return `Cod activare portal Gazpet: ${cod}. Valabil 10 minute. Nu il spune nimanui.`
}

// IP-ul pentru plafonul pe sursa: DOAR din antete puse de infrastructura, nu de client. Prima valoare din x-forwarded-for o poate trimite
// clientul (rotind-o ar ocoli plafonul) => se ia cf-connecting-ip (suprascris de proxy), altfel x-real-ip, altfel ULTIMA intrare din
// x-forwarded-for (adaugata de proxy-ul cel mai apropiat). Antetul real al platformei se confirma la publicare (sonda), inainte de "da".
export function ipDinCerere(req) {
  const cf = (req.headers.get('cf-connecting-ip') || '').trim()
  if (cf) return cf
  const xr = (req.headers.get('x-real-ip') || '').trim()
  if (xr) return xr
  const xff = (req.headers.get('x-forwarded-for') || '').split(',').map(s => s.trim()).filter(Boolean)
  return xff.length ? xff[xff.length - 1] : 'necunoscut'
}

// HMAC-SHA256(ip) cu cheia din PORTAL_IP_HMAC_CHEIE, hex: IP-ul nu se păstrează nicăieri în clar (spec 7.9).
export async function hmacSursa(ip, cheie, subtle = globalThis.crypto.subtle) {
  const enc = new TextEncoder()
  const k = await subtle.importKey('raw', enc.encode(cheie), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const s = new Uint8Array(await subtle.sign('HMAC', k, enc.encode(String(ip))))
  return Array.from(s, b => b.toString(16).padStart(2, '0')).join('')
}

// Doar câmpurile permise ies spre telefon (listă albă), pe fiecare acțiune.
export function raspunsActivare(d) {
  if (d && d.ok === true && RE_UUID.test(String(d.dispozitiv_id || ''))) return { ok: true, dispozitiv_id: d.dispozitiv_id }
  if (d && d.ok === false && d.pin_slab === true) return { ok: false, pin_slab: true }
  if (d && d.ok === false && d.dispozitive_maxim === true) return { ok: false, dispozitive_maxim: true }
  return { ...REFUZ }
}

function json(status, corp, cors) {
  return new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } })
}
// CORS doar pentru originea aplicatiei (PORTAL_ORIGINE, lista separata prin virgula), cu antetele trimise de supabase-js
// (functions.invoke: authorization, x-client-info, apikey, content-type). Alta origine = fara antete (browserul blocheaza).
export const ANTETE_PERMISE = 'authorization, x-client-info, apikey, content-type'
export function antetCors(req, env) {
  const permis = (env('PORTAL_ORIGINE') || '').split(',').map(s => s.trim()).filter(Boolean)
  const o = req.headers.get('origin') || ''
  return permis.includes(o) ? { 'access-control-allow-origin': o, vary: 'origin', 'access-control-allow-headers': ANTETE_PERMISE,
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600' } : {}
}

// Sesiunea GoTrue a contului teren, fără parolă și fără mail: link magic generat cu API-ul admin, verificat imediat pe server.
export async function sesiunePentru(email, { admin, anon }) {
  const g = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  const hash = g?.data?.properties?.hashed_token
  if (g?.error || !hash) throw new Error('auth_link')
  const v = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: hash })
  const s = v?.data?.session
  if (v?.error || !s?.access_token || !s?.refresh_token) throw new Error('auth_sesiune')
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null }
}

/**
 * Handler-ul edge-ului. deps = { sb (client service_role), admin (client service_role pentru Auth admin), anon (client cu cheia anon),
 * env (k => valoare), furnizor (implicit NO-OP), acum (ms), asteapta (ms => Promise) }.
 */
export async function trateaza(req, deps) {
  const { sb, env } = deps
  const acum = deps.acum || Date.now
  const asteapta = deps.asteapta || (ms => new Promise(r => setTimeout(r, ms)))
  const furnizor = deps.furnizor || furnizorNoop
  const t0 = acum()
  const cors = antetCors(req, env)
  const gata = async (status, corp) => {
    const rest = DURATA_MINIMA_MS - (acum() - t0)
    if (rest > 0) await asteapta(rest)
    return json(status, corp, cors)
  }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json(405, REFUZ, cors)
  if (env('PORTAL_ACCES_ACTIV') !== 'da') return json(503, { ok: false, eroare: 'inactiv' }, cors)
  const cheie = env('PORTAL_IP_HMAC_CHEIE') || ''
  if (cheie.length < 32) return json(503, { ok: false, eroare: 'configurare' }, cors)
  let corp
  try {
    const text = await req.text()
    if (text.length > CORP_MAXIM) return gata(400, REFUZ)
    corp = JSON.parse(text)
  } catch { return gata(400, REFUZ) }
  if (!corp || typeof corp !== 'object') return gata(400, REFUZ)
  let sursa
  try { sursa = await hmacSursa(ipDinCerere(req), cheie) } catch { return gata(503, { ok: false, eroare: 'temporar' }) }
  if (!RE_HEX64.test(sursa)) return gata(503, { ok: false, eroare: 'temporar' })
  const str = v => (typeof v === 'string' ? v : null)
  try {
    if (corp.actiune === 'sms') {
      const r = await sb.rpc('fn_portal_sms_cere', { p_nume: str(corp.nume), p_telefon: str(corp.telefon), p_sursa: sursa })
      if (r.error) return gata(503, { ok: false, eroare: 'temporar' })
      const d = r.data
      if (d && d.trimite === true) {
        const text = textSms(d.cod)
        let stare = 'necunoscut'
        try {
          const t = text ? await furnizor.trimite({ catre: d.telefon, text }) : { stare: 'esuat' }
          stare = ['trimis', 'esuat', 'necunoscut'].includes(t?.stare) ? t.stare : 'necunoscut'
        } catch { stare = 'necunoscut' }
        // rezultatul se scrie o singura data (CAS in BD); o eroare aici nu schimba raspunsul uniform
        try { await sb.rpc('fn_portal_sms_rezultat', { p_trimitere: d.trimitere_id, p_stare: stare }) } catch { /* ramane de_trimis = necunoscut */ }
      }
      return gata(200, { ok: true })
    }
    if (corp.actiune === 'activare') {
      const r = await sb.rpc('fn_portal_activare_confirma', { p_nume: str(corp.nume), p_telefon: str(corp.telefon), p_cod: str(corp.cod),
        p_cheie: str(corp.cheie), p_pin: str(corp.pin), p_sursa: sursa })
      if (r.error) return gata(503, { ok: false, eroare: 'temporar' })
      return gata(200, raspunsActivare(r.data))
    }
    if (corp.actiune === 'login') {
      const r = await sb.rpc('fn_portal_login', { p_dispozitiv: str(corp.dispozitiv_id), p_cheie: str(corp.cheie), p_nume: str(corp.nume),
        p_pin: str(corp.pin), p_sursa: sursa })
      if (r.error) return gata(503, { ok: false, eroare: 'temporar' })
      const d = r.data
      if (!d || d.ok !== true) return gata(200, { ...REFUZ })
      if (!RE_HEX64.test(String(d.tichet || '')) || typeof d.email !== 'string') return gata(503, { ok: false, eroare: 'temporar' })
      let s
      try { s = await sesiunePentru(d.email, deps) } catch { return gata(503, { ok: false, eroare: 'temporar' }) }
      return gata(200, { ok: true, ...s, tichet: d.tichet, expira_la: d.expira_la })
    }
    return gata(400, REFUZ)
  } catch {
    return gata(503, { ok: false, eroare: 'temporar' })
  }
}
