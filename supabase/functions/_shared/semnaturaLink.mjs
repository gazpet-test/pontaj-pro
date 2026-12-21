// semnaturaLink.mjs — linkul personal de semnătură (invitațiile HR prin SMS, 21.12.2026), comun pentru:
//   edge sms-trimite (compune SMS-ul personal la trimitere), edge instruiri-semnatura-primeste (CORS + redirecționarea paginii vechi),
//   pagina publică /s din ERP (src/SemnaturaPublicPage.jsx) și ecranul HR. Fără dependențe, fără rețea: Node (vitest), browser (Vite), Deno.
//
// De ce aici și nu în BD: tokenul în clar NU se scrie nicăieri. Îl generează BD-ul (fn_hr_semnatura_sms_emite, migrarea 20270308a) chiar în
//   momentul trimiterii, îl întoarce O SINGURĂ DATĂ funcției edge, iar ea îl pune doar în textul SMS-ului (în BD rămâne doar sha256).
// Linkul scurt: tokenul (64 de cifre hex = 32 de octeți) se scrie în base64url (43 de caractere), ca SMS-ul să încapă în 160 de caractere
//   (un singur SMS: concatenarea e oprită în modulul SMS). Pagina îl transformă înapoi în hex înainte de POST (edge-ul cere tot hex64).
// Tokenul stă în FRAGMENT (#…): nu ajunge în jurnalele serverelor (Vercel / Supabase); pagina îl scoate din adresă după citire.
import { lungimeGsm, nepermise, textFinal, MAX_GSM } from './smsText.mjs'

// domeniul ERP (aceeași valoare ca ORIGINE_ERP din src/redari/domeniuPublic.js; testul de paritate le compară)
export const ORIGINE_PAGINA_SEMNATURA = 'https://pontaj-pro-sooty.vercel.app'
export const CALE_PAGINA_SEMNATURA = '/s'
// marcajul din textul lotului, înlocuit la trimitere cu linkul PERSONAL al fiecărui om
export const MARCAJ_LINK = '<link>'
// șablonul (textul lotului SMS); ACEEAȘI valoare ca public.fn_hr_semnatura_sms_sablon() din migrarea 20270308a (testul de paritate)
export const SABLON_SMS_SEMNATURA = 'Gazpet: inregistreaza-ti semnatura in ERP (1 minut): <link> Link personal, 7 zile'
export const VALABILITATE_SMS_ZILE = 7

const ALFABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const RX_HEX = /^[0-9a-f]{64}$/
const RX_SCURT = /^[A-Za-z0-9_-]{43}$/

/** hex64 (litere mici) → base64url fără padding (43 de caractere); altceva → null. */
export function tokenInScurt(hex) {
  if (typeof hex !== 'string' || !RX_HEX.test(hex)) return null
  const oct = []
  for (let i = 0; i < 64; i += 2) oct.push(parseInt(hex.slice(i, i + 2), 16))
  let s = ''
  for (let i = 0; i < oct.length; i += 3) {
    const a = oct[i], b = oct[i + 1], c = oct[i + 2]
    s += ALFABET[a >> 2]
    s += ALFABET[((a & 3) << 4) | ((b ?? 0) >> 4)]
    if (b === undefined) break
    s += ALFABET[((b & 15) << 2) | ((c ?? 0) >> 6)]
    if (c === undefined) break
    s += ALFABET[c & 63]
  }
  return s
}

/** base64url (exact 43 de caractere, forma canonică: ultimii 2 biți zero) → hex64; altceva → null (nu „ghicește”). */
export function scurtInToken(s) {
  if (typeof s !== 'string' || !RX_SCURT.test(s)) return null
  const v = Array.from(s, ch => ALFABET.indexOf(ch))
  if ((v[42] & 3) !== 0) return null
  let biti = 0, acc = 0
  const oct = []
  for (const x of v) {
    acc = (acc << 6) | x; biti += 6
    if (biti >= 8) { biti -= 8; oct.push((acc >> biti) & 255) }
    acc &= (1 << biti) - 1
  }
  if (oct.length !== 32) return null
  return oct.map(o => o.toString(16).padStart(2, '0')).join('')
}

/** Linkul personal: https://<ERP>/s#<token scurt>. Token invalid → null. */
export function linkSemnaturaSms(hex) {
  const scurt = tokenInScurt(hex)
  return scurt ? `${ORIGINE_PAGINA_SEMNATURA}${CALE_PAGINA_SEMNATURA}#${scurt}` : null
}

/**
 * Textul SMS-ului personal: șablonul lotului cu marcajul înlocuit de linkul omului. Refuză (nimic nu pleacă) dacă textul lotului nu e EXACT
 * șablonul, dacă tokenul e invalid sau dacă rezultatul nu e un singur SMS GSM-7 (≤ 160, fără caractere nepermise, neschimbat de normalizare).
 */
export function textSmsSemnatura(textLot, hex) {
  if (textLot !== SABLON_SMS_SEMNATURA) return { ok: false, motiv: 'sablon_necunoscut' }
  if (textLot.split(MARCAJ_LINK).length !== 2) return { ok: false, motiv: 'sablon_necunoscut' }
  const link = linkSemnaturaSms(hex)
  if (!link) return { ok: false, motiv: 'token_invalid' }
  const text = textLot.replace(MARCAJ_LINK, link)
  if (textFinal(text) !== text || nepermise(text).length || lungimeGsm(text) > MAX_GSM) return { ok: false, motiv: 'text_prea_lung' }
  return { ok: true, text }
}

/** Textul lotului conține marcajul de link personal (lotul cere token la trimitere; altfel NU pleacă cu marcajul în clar). */
export const cereLinkPersonal =textLot => typeof textLot === 'string' && textLot.includes(MARCAJ_LINK)

/** Tokenul din fragmentul adresei: „#<43 base64url>” (SMS) sau „#t=<hex64>” (linkurile de telefon / tabletă ale MP-ului). Altceva → null. */
export function tokenDinFragment(hash) {
  const h = String(hash || '')
  let m = /^#t=([0-9a-f]{64})$/.exec(h)
  if (m) return m[1]
  m = /^#([A-Za-z0-9_-]{43})$/.exec(h)
  return m ? scurtInToken(m[1]) : null
}

// CORS pentru POST-ul paginii (pagina e pe domeniul ERP, funcția pe supabase.co): DOAR originea ERP. Securitatea nu stă în CORS
// (tokenul de unică folosință e dovada), dar alte site-uri nu primesc răspunsul în browser.
export const ORIGINI_PAGINA_SEMNATURA = [ORIGINE_PAGINA_SEMNATURA]
export function antetCorsPagina(origine) {
  if (!ORIGINI_PAGINA_SEMNATURA.includes(String(origine || ''))) return { Vary: 'Origin' }
  return { 'Access-Control-Allow-Origin': origine, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600', Vary: 'Origin' }
}

/**
 * Ce face funcția edge instruiri-semnatura-primeste cu o cerere, înainte de corp (decizie pură, testată):
 *   GET     → redirecționare 302 spre pagina din ERP (Supabase servește HTML-ul funcțiilor ca text simplu pe supabase.co, deci pagina e în ERP);
 *             browserul PĂSTREAZĂ fragmentul (#t=…) la redirecționare, deci linkurile vechi (telefon / tabletă) merg mai departe;
 *   OPTIONS → 204 cu CORS (doar originea ERP primește antetele);
 *   POST    → se procesează, cu antetele CORS ale originii;
 *   altceva → 405.
 */
export function decizieCererePagina(metoda, origine) {
  const cors = antetCorsPagina(origine)
  if (metoda === 'GET') return { tip: 'redirect', status: 302, antete: { Location: `${ORIGINE_PAGINA_SEMNATURA}${CALE_PAGINA_SEMNATURA}` } }
  if (metoda === 'OPTIONS') return { tip: 'optiuni', status: 204, antete: cors }
  if (metoda === 'POST') return { tip: 'post', status: 200, antete: cors }
  return { tip: 'interzis', status: 405, antete: { Allow: 'GET, POST, OPTIONS' } }
}
