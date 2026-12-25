// ════════════════════════════════════════════════════════════════════════════
// „Am uitat parola” (ERP + Chat Web Gazpet): logica fără ecran, comună pentru formularul de cerere, pagina /parola-noua și teste.
//
// Fluxul ales (vezi docs/PAROLA_UITATA.md):
//   1. pe ecranul de intrare omul scrie adresa → resetPasswordForEmail(email, { redirectTo: <originea ERP>/parola-noua[?din=chat] });
//      răspunsul afișat e MEREU același (nu se află dacă adresa are cont), cu excepția limitei de ritm (429) și a rețelei căzute;
//   2. mailul (șablonul „Reset Password” din Supabase) duce la /parola-noua#token_hash=…&type=recovery: linkul NU consumă nimic la
//      deschidere (scanerele de mail îl pot deschide fără grijă), codul se verifică abia la apăsarea butonului „Continuă” (verifyOtp);
//      merge și pe alt dispozitiv decât cel de pe care s-a cerut (nu depinde de nimic păstrat în browserul care a cerut, ca PKCE);
//   3. sesiunea de recuperare stă DOAR în memoria paginii (client separat, fără localStorage): reîncărcarea, altă filă sau tasta înapoi
//      nu deschid ERP-ul / chat-ul cu ea; după salvare: ieșire de pe toate dispozitivele și înapoi la intrare.
//
// Modulul NU importă clientul Supabase al aplicației: main.jsx îl încarcă PRIMUL (parolaPreluareTimpurie.js), ca linkul să fie scos din
// adresă înaintea clienților Supabase și a telemetriei (Sentry).
// ════════════════════════════════════════════════════════════════════════════
import { ORIGINE_ERP, HOST_PUBLIC_REDARI } from '../redari/domeniuPublic.js'
import { HOST_CHAT } from '../chat/chatHost.js'

export const CALE_PAROLA_NOUA = '/parola-noua'
export const PAUZA_MS = 60000
export const CHEIE_ULTIMA_CERERE = 'gazpetParolaUitataUltima'
export const PAROLA_MIN = 8
// conturile de portal (teren) intră cu PIN, nu cu parolă; domeniul nu primește mail (docs/portal_angajat/PLAN_ETAPA1.md)
export const DOMENIU_TEREN = 'teren.gazpet.ro'

export const MESAJE = Object.freeze({
  TRIMIS: 'Dacă adresa are cont, primești un mail în câteva minute. Uită-te și în Spam.',
  RITM: 'Prea multe cereri într-un timp scurt. Așteaptă câteva minute și încearcă din nou.',
  RETEA_CERERE: 'Nu știm dacă cererea a ajuns (probleme cu internetul). Verifică mailul peste câteva minute; dacă nu vine, încearcă din nou.',
  EMAIL_INVALID: 'Scrie adresa de email a contului, de exemplu nume@gazpet.ro.',
  CONT_PIN: 'Contul de pe telefon (portalul angajatului) intră cu PIN, nu cu parolă. Pentru PIN, cere ajutor la HR.',
  FARA_LINK: 'Deschide linkul primit pe mail. Dacă nu-l mai ai sau nu merge, cere altul.',
  LINK_EXPIRAT: 'Linkul a expirat sau a fost deja folosit. Cere altul.',
  CONT_INACTIV: 'Contul nu este activ. Pentru acces, vorbește cu administratorul.',
  VERIFICARE_RETEA: 'Nu am putut verifica linkul (probleme cu internetul). Încearcă din nou.',
  VERIFICARE_EROARE: 'Linkul nu a putut fi verificat. Cere altul.',
  // aceleași texte ca fereastra „Schimbă parola” (ChangePasswordModal din App.jsx folosește tot valideazaParolaNoua)
  PAROLA_SCURTA: 'Parola nouă trebuie minim 8 caractere',
  PAROLE_DIFERITE: 'Parolele nu se potrivesc',
  PAROLA_LA_FEL: 'Parola nouă trebuie să fie diferită de cea veche',
  PAROLA_SLABA: 'Parola e prea ușor de ghicit. Alege alta, mai lungă, cu litere și cifre.',
  SALVARE_RETEA: 'Nu știm dacă parola s-a schimbat (probleme cu internetul). Apasă din nou „Salvează parola”; dacă nu merge, cere alt link.',
  SALVARE_EROARE: 'Parola nu a putut fi schimbată. Cere alt link și încearcă din nou.',
  SCHIMBATA: 'Parola a fost schimbată. Intră cu parola nouă.',
  SCHIMBATA_FARA_IESIRE: 'Parola a fost schimbată. Intră cu parola nouă. Dacă erai conectat și pe alte dispozitive, ieși și de acolo.',
})

// ── Linkul din mail: preluat din adresă O DATĂ, la pornire, înaintea clienților Supabase și a telemetriei ──────────────────────────
// Ce rămâne în memorie: { tip: 'cod', tokenHash } (șablonul nou), { tip: 'sesiune', accessToken, refreshToken } (șablonul implicit
// Supabase, cu {{ .ConfirmationURL }}: sesiunea vine deja în adresă), { tip: 'eroare', cod } (link expirat / folosit) sau null.
let preluare = null
let dinChatMemorat = false

const normalHost = h => String(h || '').trim().toLowerCase().replace(/\.$/, '')
const esteCaleaParolaNoua = p => /^\/parola-noua\/*$/i.test(String(p || ''))

function parametriFragment(hash) {
  const s = String(hash || '').replace(/^#/, '')
  try { return new URLSearchParams(s) } catch { return new URLSearchParams() }
}

/** decide ce e în fragment (fără efecte); null = nu e un link de recuperare */
export function citesteFragmentRecuperare(hash, pePagina) {
  const p = parametriFragment(hash)
  const tip = (p.get('type') || '').toLowerCase()
  const tokenHash = p.get('token_hash')
  const accessToken = p.get('access_token'), refreshToken = p.get('refresh_token')
  const cod = p.get('error_code') || p.get('error')
  if (tip === 'recovery' && tokenHash && /^[A-Za-z0-9_-]{8,256}$/.test(tokenHash)) return { tip: 'cod', tokenHash }
  if (tip === 'recovery' && accessToken && refreshToken) return { tip: 'sesiune', accessToken, refreshToken }
  if (tip === 'recovery') return { tip: 'eroare', cod: cod || 'link_invalid' }
  // pe /parola-noua orice fragment (eroare de la Supabase: otp_expired / access_denied, sau ceva stricat) = link nefolosibil
  if (pePagina && (cod || tokenHash || accessToken || p.get('error_description'))) return { tip: 'eroare', cod: cod || 'link_invalid' }
  return null
}

/**
 * Apelată din main.jsx (prin parolaPreluareTimpurie.js) înaintea oricărui client Supabase și a Sentry.init.
 * Un link de recuperare (pe /parola-noua sau, dacă Supabase a întors la adresa de bază, pe orice cale cu type=recovery) se ține în memorie
 * și adresa devine /parola-noua (fără fragment; cu ?din=chat dacă cererea a pornit din chat). Altceva = nimic atins.
 */
export function preiaRecuperareDinAdresa(loc = globalThis.location, hist = globalThis.history, fereastra = null) {
  try {
    if (!loc) return null
    // index.html: scriptul clasic din <head> (rulează înaintea oricărui modul, deci și a pachetelor comune unde se creează clientul Supabase)
    // a mutat deja fragmentul în fereastra.__gazpetLinkParola; aici se decide pe adresa ORIGINALĂ
    const sursa = iaAdresaPastrata(fereastra) || loc
    const pePagina = esteCaleaParolaNoua(sursa.pathname)
    const gasit = citesteFragmentRecuperare(sursa.hash, pePagina)
    if (!gasit && !pePagina) { repuneAdresa(sursa, loc, hist); return null }
    const q = new URLSearchParams(String(sursa.search || ''))
    if (gasit) { preluare = gasit; dinChatMemorat = q.get('din') === 'chat' }
    else if (q.get('din') === 'chat') dinChatMemorat = true
    const curata = CALE_PAROLA_NOUA + (dinChatMemorat ? '?din=chat' : '')
    const actual = String(loc.pathname || '') + String(loc.search || '') + String(loc.hash || '')
    if (actual !== curata && hist && typeof hist.replaceState === 'function') hist.replaceState(hist.state ?? null, '', curata)
    return gasit
  } catch { return null }
}
// adresa originală păstrată de scriptul din <head> (o singură citire: după ea dispare din fereastră)
export const CHEIE_FEREASTRA = '__gazpetLinkParola'
function iaAdresaPastrata(fereastra) {
  if (!fereastra) return null
  const a = fereastra[CHEIE_FEREASTRA]
  try { delete fereastra[CHEIE_FEREASTRA] } catch { fereastra[CHEIE_FEREASTRA] = undefined }
  return a && typeof a === 'object' && typeof a.hash === 'string' ? { pathname: String(a.pathname || '/'), search: String(a.search || ''), hash: a.hash } : null
}
// scriptul din <head> filtrează larg; ce nu e link de recuperare primește fragmentul înapoi (adresa rămâne exact ca înainte)
function repuneAdresa(sursa, loc, hist) {
  if (sursa === loc || !hist || typeof hist.replaceState !== 'function') return
  const orig = sursa.pathname + sursa.search + sursa.hash
  if (String(loc.pathname || '') + String(loc.search || '') + String(loc.hash || '') !== orig) hist.replaceState(hist.state ?? null, '', orig)
}
/**
 * Chat Web (chat.html) nu are pagina /parola-noua: un link de recuperare ajuns totuși pe /chat… (de ex. adresa de bază setată greșit) se scoate
 * din adresă ÎNAINTEA clientului Supabase al chat-ului (care l-ar folosi ca sesiune) și se trimite la pagina ERP; întoarce adresa țintă sau null.
 */
export function recuperareSpreParolaNoua(loc = globalThis.location, hist = globalThis.history, fereastra = null) {
  try {
    if (!loc) return null
    const sursa = iaAdresaPastrata(fereastra) || loc
    if (!citesteFragmentRecuperare(sursa.hash, false)) { repuneAdresa(sursa, loc, hist); return null }
    // pe adresa proprie a chat-ului se merge direct pe domeniul ERP: a doua mutare (main.jsx) ar pierde fragmentul deja preluat
    const peChat = !!normalHost(HOST_CHAT) && normalHost(loc.hostname) === normalHost(HOST_CHAT)
    const tinta = `${peChat ? ORIGINE_ERP : ''}${CALE_PAROLA_NOUA}?din=chat${sursa.hash}`
    if (hist && typeof hist.replaceState === 'function') hist.replaceState(hist.state ?? null, '', String(sursa.pathname || '/') + String(sursa.search || ''))
    return tinta
  } catch { return null }
}
/** ce s-a preluat din link (sau null) */
export const recuperarePreluata = () => preluare
export const cerereDinChat = () => dinChatMemorat
/** după folosire (verificat, salvat, abandonat): linkul nu se mai poate refolosi din memorie */
export function uitaRecuperarea() { preluare = null }
/** doar pentru teste */
export function reseteazaPreluarea() { preluare = null; dinChatMemorat = false }

// ── Adresa la care trimite mailul (redirectTo) ─────────────────────────────────────────────────────────────────────────────────
/** pe adresele de producție (ERP, chat-ul pe host propriu, Redări public) = ORIGINE_ERP; pe preview / local = originea curentă */
export function origineRedirect(loc = globalThis.location, { origineErp = ORIGINE_ERP, hostChat = HOST_CHAT } = {}) {
  const h = normalHost(loc?.hostname)
  let hostErp = ''
  try { hostErp = normalHost(new URL(origineErp).hostname) } catch { hostErp = '' }
  if (!h || h === hostErp || h === normalHost(HOST_PUBLIC_REDARI) || (normalHost(hostChat) && h === normalHost(hostChat))) return origineErp
  const o = String(loc?.origin || '')
  return /^https?:\/\/[^/]+$/i.test(o) ? o : origineErp
}
export const redirectParolaNoua = (loc, { dinChat = false, ...opt } = {}) => `${origineRedirect(loc, opt)}${CALE_PAROLA_NOUA}${dinChat ? '?din=chat' : ''}`

// ── Formularul de cerere ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const normalizeazaEmail = e => String(e || '').trim()
export const emailValid = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeazaEmail(e))
export const esteEmailTeren = e => normalizeazaEmail(e).toLowerCase().endsWith('@' + DOMENIU_TEREN)

/** cererea a rămas fără niciun răspuns HTTP (rețea căzută / întreruptă): supabase-js dă AuthRetryableFetchError cu status 0 */
const faraRaspuns = e => Number(e?.status) === 0 && e?.name !== 'AuthApiError'

/**
 * Răspunsul cererii → ce afișăm. 'ritm' (429), 'retea' (NICIUN răspuns HTTP: nu știm dacă a ajuns) sau 'trimis' pentru ORICE alt răspuns
 * al serverului, inclusiv 5xx / porți 502–504 / corp neinterpretabil (Jakarinos r1 P1-1): o eroare care ar apărea doar pentru o adresă cu cont
 * (de ex. mailul nu a plecat) nu se deosebește pe ecran de „adresa nu are cont”.
 */
export function clasificaCerere(rezultat, exceptie) {
  if (exceptie) return 'retea'
  const e = rezultat?.error
  if (!e) return 'trimis'
  if (Number(e.status) === 429 || /rate_limit/i.test(String(e.code || ''))) return 'ritm'
  if (faraRaspuns(e)) return 'retea'
  return 'trimis'
}
export const mesajCerere = c => (c === 'ritm' ? MESAJE.RITM : c === 'retea' ? MESAJE.RETEA_CERERE : MESAJE.TRIMIS)

// ── Pauza de 60 s între cereri (Jakarinos r1 P2-4 / P2-5) ──
// Termenul pauzei stă în MEMORIA paginii, pe ceasul monoton (ceasul telefonului mutat nu-l schimbă; merge și fără stocare).
// localStorage e doar canalul între reîncărcări și file: o valoare NOUĂ găsită acolo (cererea din altă filă / de dinaintea reîncărcării) se
// transformă O DATĂ în termen monoton (restul pauzei; una din viitor = ceas dat înapoi = o pauză întreagă) și se ține minte ca văzută.
// Jakarinos r2 P2-1 / P2-2: termenul monoton se ia și la restaurare, iar cererile altor file se citesc la fiecare verificare.
export const ceasMonoton = () => (globalThis.performance && typeof globalThis.performance.now === 'function' ? globalThis.performance.now() : Date.now())
export function ultimaCerere(stocare) {
  try { const v = Number(stocare?.getItem(CHEIE_ULTIMA_CERERE)); return Number.isFinite(v) && v > 0 ? v : 0 } catch { return 0 }
}
/** o pauză (o pagină); creeazaPauza() separat = altă filă, pentru teste */
export function creeazaPauza() {
  let termen = -Infinity   // termenul pauzei pe ceasul monoton
  let vazut = 0            // ultima valoare din stocare deja transformată în termen
  const prelungeste = t => { if (t > termen) termen = t }
  return {
    noteaza(stocare, acum, monoton = ceasMonoton()) {
      prelungeste(monoton + PAUZA_MS)
      vazut = acum
      try { stocare?.setItem(CHEIE_ULTIMA_CERERE, String(acum)) } catch { /* fără stocare: rămâne termenul din memorie */ }
    },
    secunde(stocare, acum, monoton = ceasMonoton()) {
      const ultima = ultimaCerere(stocare)
      if (ultima && ultima !== vazut && Number.isFinite(acum)) {
        vazut = ultima
        const ramas = ultima > acum ? PAUZA_MS : PAUZA_MS - (acum - ultima)
        if (ramas > 0) prelungeste(monoton + Math.min(PAUZA_MS, ramas))
        if (ultima > acum) {   // ceas dat înapoi: normalizat în stocare (la reîncărcare nu mai blochează); dacă scrierea pică, ajunge termenul din memorie
          try { stocare?.setItem(CHEIE_ULTIMA_CERERE, String(acum)); vazut = acum } catch { /* nimic */ }
        }
      }
      const ms = termen - monoton
      return ms > 0 ? Math.ceil(Math.min(PAUZA_MS, ms) / 1000) : 0
    },
  }
}
let pauzaPagina = creeazaPauza()
export const noteazaCerere = (stocare, acum, monoton) => pauzaPagina.noteaza(stocare, acum, monoton)
/** secunde rămase din pauză (0 = poate cere) */
export const secundePauza = (stocare, acum, monoton) => pauzaPagina.secunde(stocare, acum, monoton)
/** doar pentru teste */
export function reseteazaPauza() { pauzaPagina = creeazaPauza() }

// ── Notificările Chat Web după schimbarea parolei ──
/**
 * Un abonament push nu depinde de sesiune: un telefon pierdut ar primi notificări și după ieșirea de pe toate dispozitivele. La parola nouă se
 * șterg abonamentele contului (RLS: doar ale lui), înaintea ieșirii. Cel mult două încercări, cu termen; nu blochează schimbarea parolei.
 */
export async function scoateNotificarile(client, uid, ms = 4000) {
  if (!uid) return false
  for (let i = 0; i < 2; i++) {
    let t
    try {
      const cerere = Promise.resolve(client.from('chat_push_abonamente').delete().eq('user_id', uid)).catch(() => null)
      const r = await Promise.race([cerere, new Promise(res => { t = setTimeout(() => res(null), ms) })])
      if (r && !r.error) return true
    } catch { return false } finally { clearTimeout(t) }
  }
  return false
}

// ── Verificarea linkului și parola nouă ─────────────────────────────────────────────────────────────────────────────────────
/** eroarea de la verifyOtp / setSession → 'expirat' | 'inactiv' | 'retea' | 'altul' */
export function clasificaVerificare(error, exceptie) {
  if (exceptie) return 'retea'
  if (!error) return null
  const cod = String(error.code || '').toLowerCase(), status = Number(error.status)
  if (cod === 'user_banned' || /banned/i.test(String(error.message || ''))) return 'inactiv'
  if (error.name === 'AuthRetryableFetchError' || status === 0) return 'retea'
  if (['otp_expired', 'otp_disabled', 'flow_state_expired', 'flow_state_not_found', 'bad_jwt', 'session_not_found', 'session_expired', 'access_denied', 'link_invalid', 'user_not_found'].includes(cod)) return 'expirat'
  if (status === 401 || status === 403 || status === 404 || error.name === 'AuthSessionMissingError') return 'expirat'
  return 'altul'
}
export const mesajVerificare = c => ({ expirat: MESAJE.LINK_EXPIRAT, inactiv: MESAJE.CONT_INACTIV, retea: MESAJE.VERIFICARE_RETEA }[c] || MESAJE.VERIFICARE_EROARE)

/** regulile parolei noi (aceleași ca „Schimbă parola”); '' = în regulă */
export function valideazaParolaNoua(nou, confirmare) {
  if (String(nou || '').length < PAROLA_MIN) return MESAJE.PAROLA_SCURTA
  if (nou !== confirmare) return MESAJE.PAROLE_DIFERITE
  return ''
}

/**
 * Răspunsul updateUser → { stare: 'ok' | 'necunoscut' | 'refuz' | 'expirat', mesaj }.
 * L05: o încercare fără răspuns SAU cu răspuns 5xx / neinterpretabil e „necunoscut” (parola poate fi deja schimbată; Jakarinos r1 P1-2).
 * La reluare, „aceeași parolă ca cea veche” pentru EXACT parola încercată atunci înseamnă că încercarea de atunci a reușit.
 */
export function clasificaSalvare(rezultat, exceptie, { parolaNecunoscuta = null, parola = null } = {}) {
  if (exceptie) return { stare: 'necunoscut', mesaj: MESAJE.SALVARE_RETEA }
  const e = rezultat?.error
  if (!e) return { stare: 'ok', mesaj: '' }
  const cod = String(e.code || '').toLowerCase(), status = Number(e.status)
  if (e.name === 'AuthRetryableFetchError' || e.name === 'AuthUnknownError' || !Number.isFinite(status) || status === 0 || status >= 500) return { stare: 'necunoscut', mesaj: MESAJE.SALVARE_RETEA }
  if (cod === 'same_password') {
    if (parolaNecunoscuta != null && parola === parolaNecunoscuta) return { stare: 'ok', mesaj: '' }
    return { stare: 'refuz', mesaj: MESAJE.PAROLA_LA_FEL }
  }
  if (cod === 'weak_password' || e.name === 'AuthWeakPasswordError') return { stare: 'refuz', mesaj: MESAJE.PAROLA_SLABA }
  if (cod === 'user_banned') return { stare: 'expirat', mesaj: MESAJE.CONT_INACTIV }
  if (status === 401 || status === 403 || cod === 'session_not_found' || cod === 'bad_jwt' || e.name === 'AuthSessionMissingError') return { stare: 'expirat', mesaj: MESAJE.LINK_EXPIRAT }
  return { stare: 'refuz', mesaj: MESAJE.SALVARE_EROARE }   // alt 4xx: refuz sigur (parola NU s-a schimbat)
}

/** contul recuperat e unul de portal (intră cu PIN): nu i se pune parolă de aici */
export const esteContTeren = user => user?.app_metadata?.tip_cont === 'teren' || esteEmailTeren(user?.email)

// ── Mesajul de pe ecranul de intrare după schimbare (?parola=schimbata / ?parola=schimbata-local) ──────────────────────────────────
export const PARAM_SCHIMBATA = 'parola'
export function mesajDupaSchimbare(search) {
  const v = new URLSearchParams(String(search || '')).get(PARAM_SCHIMBATA)
  return v === 'schimbata' ? MESAJE.SCHIMBATA : v === 'schimbata-local' ? MESAJE.SCHIMBATA_FARA_IESIRE : ''
}
/** adresa ecranului de intrare după schimbare (ERP: /login; chat: /chat/) */
export const adresaIntrareDupa = ({ dinChat, iesireGlobala }) => `${dinChat ? '/chat/' : '/login'}?${PARAM_SCHIMBATA}=${iesireGlobala ? 'schimbata' : 'schimbata-local'}`
