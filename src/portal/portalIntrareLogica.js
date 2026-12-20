/* portalIntrareLogica.js — logica pură a ecranului de ACTIVARE + INTRARE al angajatului (portal F1d): fără React, ca să fie testată direct
   (src/portal/portalIntrare.test.js). Contractul = edge-ul `portal-acces` (supabase/functions/_shared/portalAcces.mjs) + migrarea 20270306b:
   - activare: POST { actiune:'activare', nume, telefon, cod, cheie, pin } -> { ok:true, dispozitiv_id } | { ok:false[, pin_slab | dispozitive_maxim] }
   - login:    POST { actiune:'login', dispozitiv_id, cheie, nume, pin } -> { ok:true, access_token, refresh_token, expires_at, tichet, expira_la } | { ok:false }
   - sms:      POST { actiune:'sms', nume, telefon } -> mereu { ok:true } (calea B; OPRITĂ în ecran până la „da”, vezi SMS_ACTIV)
   - erorile tehnice = 503 { ok:false, eroare:'temporar' } (necunoscut, nu refuz); edge-ul oprit = 503 'inactiv' / 'configurare'.
   Validările de aici sunt doar ajutor pentru om (aceleași reguli ca serverul, L19: paritate testată pe PGlite față de funcțiile SQL);
   serverul decide. Nimic de aici nu scrie în consolă (fără PIN / cheie / tichet / nume în loguri). */

// ── Constante ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const STOCARE_DISPOZITIVE = 'portal_dispozitive_v1'   // localStorage: [{ dispozitiv_id, cheie, nume, activat_la }] — fără PIN / tichet / sesiune
export const MAX_NUME_PE_TELEFON = 10                          // telefon comun: cel mult atâtea nume păstrate (protecție de stocare)
export const TTL_SESIUNE_MS = 15 * 60 * 1000                   // sesiunea de date: 15 minute ABSOLUT de la PIN (spec 2.5, fn_portal_login)
export const VERIFICARE_SESIUNE_MS = 60 * 1000                 // cât de des se întreabă serverul dacă sesiunea mai e validă
export const PRAG_INCERCARI = 5                                 // după atâtea refuzuri la rând: mesajul „prea multe încercări” (serverul blochează 30 min)
export const TIMEOUT_EDGE_MS = 20000
// Calea B (cod prin SMS): furnizorul e NO-OP și comutatorul din BD e oprit (portal_setari.sms_activare = false) => butonul NU apare
// până la „da”-ul separat (ca CREARE_ACTIVA din ecranul HR). Pilotul folosește doar calea C (cod de la HR pe hârtie / QR).
export const SMS_ACTIV = false

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RE_HEX64 = /^[0-9a-f]{64}$/
// Forma codului acceptată de fn_portal_activare_confirma (după normalizare): SMS = 6 cifre; hârtie = 10, QR = 24 din alfabetul fără confuzii
export const RE_COD = /^([0-9]{6}|[2-9A-HJKMNP-Z]{10}|[2-9A-HJKMNP-Z]{24})$/

// ── Numele (aceeași cheie ca fn_portal_nume_cheie) ──────────────────────────────────────────────────────────────────────────────
// Diacriticele românești (virgulă și sedilă) -> litere simple; litere mici DOAR pe A-Z (ca PostgreSQL în locale C: un caracter non-ASCII
// rămâne separator); cuvintele = secvențe [a-z0-9], sortate; cel puțin două cuvinte; cel mult 200 de caractere (puncte de cod).
const DIACRITICE = { 'Ă': 'A', 'Â': 'A', 'Î': 'I', 'Ș': 'S', 'Ş': 'S', 'Ț': 'T', 'Ţ': 'T', 'ă': 'a', 'â': 'a', 'î': 'i', 'ș': 's', 'ş': 's', 'ț': 't', 'ţ': 't' }
const RE_DIACRITICE = new RegExp('[' + Object.keys(DIACRITICE).join('') + ']', 'g')
export function numeCheie(nume) {
  if (typeof nume !== 'string' || [...nume].length > 200) return null
  const s = nume.replace(RE_DIACRITICE, c => DIACRITICE[c]).replace(/[A-Z]/g, c => c.toLowerCase())
  const cuv = s.split(/[^a-z0-9]+/).filter(Boolean)
  if (cuv.length < 2) return null
  // ordinea COLLATE "C" = ordinea codurilor (doar [a-z0-9] aici)
  return cuv.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(' ')
}
export const numeValid = nume => numeCheie(nume) !== null

// ── Telefonul (aceeași regulă ca fn_portal_telefon_e164: doar mobil RO, +407xxxxxxxx) ──────────────────────────────────────────
export function telefonE164(t) {
  if (typeof t !== 'string' || [...t].length > 40) return null
  let v = t.replace(/[ \t\n\v\f\r().-]/g, '')
  if (/^00407[0-9]{8}$/.test(v)) v = '+' + v.slice(2)
  else if (/^07[0-9]{8}$/.test(v)) v = '+4' + v
  else if (/^407[0-9]{8}$/.test(v)) v = '+' + v
  return /^[+]407[0-9]{8}$/.test(v) ? v : null
}

// ── Codul de activare (aceeași normalizare ca fn_portal_activare_confirma) ──────────────────────────────────────────────────────
export const normalizeazaCod = cod => (typeof cod === 'string' ? cod.replace(/[^0-9A-Za-z]/g, '').toUpperCase() : '')
export function tipCod(cod) {
  const c = normalizeazaCod(cod)
  if (!RE_COD.test(c)) return null
  return c.length === 6 ? 'sms' : c.length === 10 ? 'hartie' : 'qr'
}
// Afișarea codului de pe hârtie ca XXXXX-XXXXX (în timp ce omul scrie); restul rămâne normalizat
export function formateazaCod(cod) {
  const c = normalizeazaCod(cod).slice(0, 24)
  return c.length > 5 && c.length <= 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : c
}
// Ajutor pentru greșelile frecvente: codurile HR nu conțin O, I, L, 0, 1 (se confundă la citire)
// (Jakarinos r1 P2-4) o formă VALIDĂ (tipCod) e acceptată înaintea oricărui diagnostic: codurile HR pot fi formate numai din cifre 2-9
export function problemaCod(cod) {
  const c = normalizeazaCod(cod)
  if (!c) return 'COD_GOL'
  if (tipCod(c) !== null) return null
  const numeric = /^[0-9]+$/.test(c)
  // 0 / 1 sunt valide doar în codul SMS (6 cifre); într-un cod mai lung sau cu litere = confuzie de citire
  if (/[OIL]/.test(c) || (/[01]/.test(c) && (!numeric || c.length >= 10))) return 'COD_LITERE'
  return 'COD_LUNGIME'
}

// ── PIN-ul (partea fără fișă a fn_portal_pin_slab; data nașterii / telefonul din fișă le verifică doar serverul -> răspuns pin_slab) ──
export function pinSlab(pin) {
  if (typeof pin !== 'string' || !/^[0-9]{6}$/.test(pin)) return true
  let cresc = true, desc = true
  for (let i = 1; i < 6; i++) {
    const d = (Number(pin[i]) - Number(pin[i - 1]) + 10) % 10
    if (d !== 1) cresc = false
    if (d !== 9) desc = false
  }
  return cresc || desc || pin.split('').every(c => c === pin[0])
    || (pin.slice(0, 2) === pin.slice(2, 4) && pin.slice(2, 4) === pin.slice(4, 6))   // ababab
    || pin.slice(0, 3) === pin.slice(3, 6)                                              // abcabc
    || (pin[0] === pin[1] && pin[2] === pin[3] && pin[4] === pin[5])                    // aabbcc
}
export function problemaPin(pin, pin2) {
  if (typeof pin !== 'string' || !/^[0-9]{6}$/.test(pin)) return 'PIN_FORMA'
  if (pinSlab(pin)) return 'PIN_SLAB'
  if (pin2 !== undefined && pin2 !== pin) return 'PIN_DIFERIT'
  return null
}

// ── Cheia de dispozitiv: 32 de octeți din CSPRNG (crypto.getRandomValues), hex (forma cerută de server: ^[0-9a-f]{64}$) ──────────
export function cheieNoua(cripto = globalThis.crypto) {
  if (!cripto || typeof cripto.getRandomValues !== 'function') throw new Error('CSPRNG_LIPSA')
  const b = cripto.getRandomValues(new Uint8Array(32))
  const hex = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  if (!RE_HEX64.test(hex)) throw new Error('CSPRNG_LIPSA')
  return hex
}

// ── Dispozitivele activate pe ACEST telefon (localStorage): { dispozitiv_id, cheie, nume, activat_la } ─────────────────────────
// Fără PIN, fără tichet, fără sesiune. Intrările stricate se ignoră (și se numără, nu dispar tăcut: L12).
// Identitatea unei intrări = dispozitiv_id (Jakarinos r1 P2-5): doi omonimi pe același telefon au intrări DISTINCTE; nimic nu se elimină
// implicit (nici la plafon: plafonul se verifică ÎNAINTEA activării, deci înainte să se consume codul). activat_la (ziua) = doar pentru afișare.
const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
const intrareValida = x => x && typeof x === 'object' && RE_UUID.test(String(x.dispozitiv_id || '')) && RE_HEX64.test(String(x.cheie || ''))
  && typeof x.nume === 'string' && numeValid(x.nume) && (x.activat_la == null || RE_ZI.test(String(x.activat_la)))
const curata = x => ({ dispozitiv_id: String(x.dispozitiv_id).toLowerCase(), cheie: x.cheie, nume: x.nume, activat_la: x.activat_la ?? null })
export function citesteDispozitive(storage) {
  let brut = null
  try { brut = storage?.getItem(STOCARE_DISPOZITIVE) ?? null } catch { return { lista: [], stricate: 0, eroare: true } }
  if (brut == null) return { lista: [], stricate: 0, eroare: false }
  let v
  try { v = JSON.parse(brut) } catch { return { lista: [], stricate: 1, eroare: false } }
  if (!Array.isArray(v)) return { lista: [], stricate: 1, eroare: false }
  const lista = v.filter(intrareValida).map(curata)
  return { lista, stricate: v.length - lista.length, eroare: false }
}
export const areDispozitive = storage => citesteDispozitive(storage).lista.length > 0
// Mai e loc pe telefon pentru încă un nume? (se întreabă ÎNAINTEA activării)
export const locLiber = storage => citesteDispozitive(storage).lista.length < MAX_NUME_PE_TELEFON
// Lista pentru afișare (telefon comun): DOAR numele, ziua activării și id-ul dispozitivului (fără cheie)
export const numeAfisate = storage => citesteDispozitive(storage).lista.map(x => ({ dispozitiv_id: x.dispozitiv_id, nume: x.nume, activat_la: x.activat_la }))
export const gasesteDispozitiv = (storage, id) => citesteDispozitive(storage).lista.find(x => x.dispozitiv_id === String(id || '').toLowerCase()) || null

function scrieLista(storage, lista) {
  const text = JSON.stringify(lista.map(x => ({ dispozitiv_id: x.dispozitiv_id, cheie: x.cheie, nume: x.nume, activat_la: x.activat_la ?? null })))
  storage.setItem(STOCARE_DISPOZITIVE, text)
  // verificare după scriere (o scriere tăcută eșuată = eroare, nu „salvat”)
  if (storage.getItem(STOCARE_DISPOZITIVE) !== text) throw new Error('STOCARE_NEVERIFICATA')
}
// Un dispozitiv nou activat: se ADAUGĂ (aceeași intrare doar pentru același dispozitiv_id); peste plafon = false, fără să elimine nimic
export function salveazaDispozitiv(storage, { dispozitiv_id, cheie, nume, activat_la = null }) {
  const nou = { dispozitiv_id: String(dispozitiv_id || '').toLowerCase(), cheie, nume: String(nume || '').trim(), activat_la }
  if (!intrareValida(nou)) return false
  try {
    const rest = citesteDispozitive(storage).lista.filter(x => x.dispozitiv_id !== nou.dispozitiv_id)
    if (rest.length + 1 > MAX_NUME_PE_TELEFON) return false
    scrieLista(storage, [nou, ...rest])
    return true
  } catch { return false }
}
export function scoateDispozitiv(storage, id) {
  try {
    const { lista } = citesteDispozitive(storage)
    const rest = lista.filter(x => x.dispozitiv_id !== String(id || '').toLowerCase())
    if (rest.length) scrieLista(storage, rest)
    else { storage.removeItem(STOCARE_DISPOZITIVE); if (storage.getItem(STOCARE_DISPOZITIVE) != null) return false }
    return true
  } catch { return false }
}
// Telefonul poate păstra activarea? (mod privat / memorie plină = NU se trimite nimic: altfel cheia s-ar pierde după activare)
export function stocareDisponibila(storage) {
  try {
    const k = STOCARE_DISPOZITIVE + '_proba'
    storage.setItem(k, '1')
    const ok = storage.getItem(k) === '1'
    storage.removeItem(k)
    return ok
  } catch { return false }
}

// ── Intenția de activare (Jakarinos r1 P2-6) ────────────────────────────────────────────────────────────────────────────────────
// Cheia de dispozitiv se refolosește DOAR la reîncercarea ACELEIAȘI activări (același nume, același cod, același telefon) după un rezultat
// necunoscut (L05). Un cod nou (ex. HR a revocat dispozitivul creat „pe jumătate” și a dat alt cod) = intenție nouă = cheie nouă: cheia veche
// poate fi deja înregistrată pe server și ar fi refuzată.
export const amprentaActivare = ({ nume, cod, telefon = null }) => `${numeCheie(nume) || ''}|${normalizeazaCod(cod)}|${telefon == null ? '' : (telefonE164(telefon) || '')}`

// ── Corpurile cererilor (EXACT câmpurile edge-ului) ─────────────────────────────────────────────────────────────────────────────
export const corpActivare = ({ nume, telefon = null, cod, cheie, pin }) =>
  ({ actiune: 'activare', nume: String(nume).trim(), telefon: telefon == null ? null : telefonE164(telefon), cod: normalizeazaCod(cod), cheie, pin })
export const corpLogin = ({ dispozitiv_id, cheie, nume, pin }) => ({ actiune: 'login', dispozitiv_id, cheie, nume, pin })
export const corpSms = ({ nume, telefon }) => ({ actiune: 'sms', nume: String(nume).trim(), telefon: telefonE164(telefon) })

// ── Răspunsul edge-ului ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// ok | refuz (4xx / 200 cu ok:false, uniform) | pin_slab | dispozitive_maxim | indisponibil (edge oprit) | temporar (necunoscut: rețea,
// 5xx, corp ilizibil — NU e refuz, L05)
export function clasificaRaspuns(status, corp) {
  const c = corp && typeof corp === 'object' && !Array.isArray(corp) ? corp : null
  if (status === 200 && c?.ok === true) return { tip: 'ok', date: c }
  if (status === 200 && c?.ok === false && c.pin_slab === true) return { tip: 'pin_slab' }
  if (status === 200 && c?.ok === false && c.dispozitive_maxim === true) return { tip: 'dispozitive_maxim' }
  if (status === 503 && c?.ok === false && (c.eroare === 'inactiv' || c.eroare === 'configurare')) return { tip: 'indisponibil' }
  if (c?.ok === false && c.eroare == null && (status === 200 || (status >= 400 && status < 500))) return { tip: 'refuz' }
  return { tip: 'temporar' }
}
// Sesiunea primită la login: forma exactă (altfel = temporar, nu se folosește nimic din ea)
export function sesiuneValida(d) {
  return !!d && typeof d.access_token === 'string' && d.access_token.length > 0 && typeof d.refresh_token === 'string' && d.refresh_token.length > 0
    && RE_HEX64.test(String(d.tichet || '')) && typeof d.expira_la === 'string' && Number.isFinite(Date.parse(d.expira_la))
}
export const activareValida = d => !!d && RE_UUID.test(String(d.dispozitiv_id || ''))
// Identificatorul contului din tokenul de acces (claim-ul „sub”, uuid) — doar pentru registrul local al formularelor F1b; identitatea
// reală o stabilește serverul (auth.uid() + session_id în fn_portal_sesiune_valida). Token ilizibil = null (intrarea nu continuă).
export function subJwt(token) {
  if (typeof token !== 'string') return null
  const p = token.split('.')
  if (p.length !== 3 || !p[1]) return null
  try {
    const b64 = p[1].replace(/-/g, '+').replace(/_/g, '/')
    const j = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
    return typeof j?.sub === 'string' && RE_UUID.test(j.sub) ? j.sub.toLowerCase() : null
  } catch { return null }
}

// Apelul edge-ului: fetch simplu (fără sesiune: antetul apikey = cheia publică; niciun token de utilizator), cu timeout. Nu aruncă și NU
// scrie nimic în consolă: întoarce clasificarea. Corpul cererii nu se păstrează nicăieri.
export async function apelPortalAcces(corp, { url, cheiePublica, fetchFn = globalThis.fetch, timeoutMs = TIMEOUT_EDGE_MS } = {}) {
  if (!url || typeof fetchFn !== 'function') return { tip: 'temporar' }
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null
  try {
    const r = await fetchFn(url, {
      method: 'POST', body: JSON.stringify(corp), signal: ctl?.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(cheiePublica ? { apikey: cheiePublica } : {}) },
    })
    let j = null
    try { j = await r.json() } catch { j = null }
    return clasificaRaspuns(r.status, j)
  } catch { return { tip: 'temporar' } } finally { if (t) clearTimeout(t) }
}

// ── Erorile RPC ale sesiunii (fn_portal_sesiune_*): refuz cert vs necunoscut ────────────────────────────────────────────────────
// 42501 / 401 / 403 / FARA_SESIUNE / JWT expirat = sesiunea nu (mai) e validă; rețea / 5xx = necunoscut (L05, L18)
export function eroareSesiune(res) {
  if (!res) return 'necunoscut'
  const e = res.error
  if (!e) return null
  const cod = String(e.code || '')
  if (cod === '42501' || cod === 'FARA_SESIUNE' || /^PGRST30[123]$/.test(cod) || res.status === 401 || res.status === 403) return 'invalida'
  return 'necunoscut'
}

// ── Termenul sesiunii: relativ la ceasul telefonului din momentul trimiterii PIN-ului (serverul a pornit cele 15 minute DUPĂ trimitere,
// deci termenul local e cel mult cel al serverului; ceasul greșit al telefonului nu contează: diferență, nu oră absolută) ─────────
export const termenSesiune = tTrimis => tTrimis + TTL_SESIUNE_MS
export const minuteRamase = (termen, acum) => Math.max(0, Math.ceil((termen - acum) / 60000))
// (Jakarinos r1 P2-3) două ceasuri: cel al telefonului (Date.now, merge și în somn) și cel monoton (performance.now, nu poate fi dat înapoi);
// sesiunea e expirată când ORICARE dintre ele a trecut de termen: corectarea ceasului telefonului înapoi nu mai prelungește afișarea.
export const termeneSesiune = (tPerete, tMonoton) => ({ termen: termenSesiune(tPerete), termenMonoton: termenSesiune(tMonoton) })
export const sesiuneExpirata = (s, acumPerete, acumMonoton) => acumPerete >= s.termen || acumMonoton >= s.termenMonoton
export const minuteRamaseSesiune = (s, acumPerete, acumMonoton) => Math.min(minuteRamase(s.termen, acumPerete), minuteRamase(s.termenMonoton, acumMonoton))
export const ceasMonoton = () => (globalThis.performance && typeof globalThis.performance.now === 'function' ? globalThis.performance.now() : Date.now())

// ── Codul din adresa QR (/portal#cod=… sau /portal?cod=…) ───────────────────────────────────────────────────────────────────────
// Preluat O DATĂ, la pornirea aplicației, ÎNAINTEA telemetriei (main.jsx): adresa se curăță imediat (history.replaceState), deci codul nu
// rămâne în istoric, în Sentry sau în antetul Referer. Codul stă doar în memoria paginii până la activare.
let codMemorat = null
export function preiaCodDinAdresa(loc = globalThis.location, hist = globalThis.history) {
  try {
    if (!loc || !/^\/portal\/?$/.test(loc.pathname || '')) return null
    const dinHash = new URLSearchParams(String(loc.hash || '').replace(/^#/, '')).get('cod')
    const dinQuery = new URLSearchParams(String(loc.search || '')).get('cod')
    const brut = dinHash || dinQuery
    if (brut == null) return null
    if (hist && typeof hist.replaceState === 'function') hist.replaceState(hist.state ?? null, '', loc.pathname)
    const c = normalizeazaCod(brut)
    codMemorat = tipCod(c) ? c : null
    return codMemorat
  } catch { return null }
}
export const codDinAdresa = () => codMemorat
export const uitaCodul = () => { codMemorat = null }

// ── Textele ecranului (simple, pentru oameni de pe șantier) ─────────────────────────────────────────────────────────────────────
export const MESAJE = {
  NUME_INVALID: 'Scrie numele întreg: numele de familie și prenumele.',
  TELEFON_INVALID: 'Scrie numărul de mobil, de exemplu 0722 123 456.',
  COD_GOL: 'Scrie codul primit de la HR.',
  COD_LUNGIME: 'Codul de pe hârtie are 10 caractere (de exemplu ABCDE-23456). Verifică-l.',
  COD_LITERE: 'Codurile nu conțin literele O, I, L și nici cifrele 0 sau 1. Verifică-l.',
  PIN_FORMA: 'PIN-ul are exact 6 cifre.',
  PIN_SLAB: 'PIN-ul e prea ușor de ghicit (cifre la rând, aceeași cifră, repetări). Alege altul.',
  PIN_DIFERIT: 'Cele două PIN-uri nu sunt la fel. Scrie-l din nou.',
  STOCARE: 'Telefonul nu poate păstra activarea (poate e deschis în mod privat). Deschide pagina în browserul obișnuit.',
  STOCARE_DUPA: 'Activarea a reușit, dar telefonul nu a putut-o păstra. Cere un cod nou de la HR.',
  PREA_MULTE_NUME: 'Pe acest telefon sunt deja 10 nume activate. Scoate un nume care nu mai e folosit, apoi activează.',
  ACTIVARE_REFUZ: 'Date sau cod invalide. Verifică și încearcă din nou; dacă nu merge, cere un cod nou de la HR.',
  ACTIVARE_PIN_SLAB: 'PIN-ul ales nu e permis (seamănă cu data nașterii sau cu numărul de telefon). Alege alt PIN.',
  ACTIVARE_MAXIM: 'Ai deja 2 telefoane activate. Cere la HR să scoată telefonul vechi.',
  ACTIVARE_NECUNOSCUT: 'Nu știm dacă activarea a reușit (legătura s-a întrerupt). Apasă din nou; dacă nu merge, cere un cod nou de la HR.',
  ACTIVAT: 'Gata, telefonul e activat. Acum intră cu PIN-ul.',
  LOGIN_REFUZ: 'PIN greșit sau acces oprit. Încearcă din nou; dacă nu merge, cere ajutor la HR.',
  LOGIN_BLOCAT: 'Prea multe încercări. Încearcă mai târziu (peste 30 de minute) sau cere ajutor la HR.',
  TEMPORAR: 'Nu am putut verifica acum (legătura). Încearcă din nou.',
  INDISPONIBIL: 'Portalul nu este încă pornit. Încearcă mai târziu.',
  EXPIRAT: 'Au trecut cele 15 minute. Scrie din nou PIN-ul ca să continui.',
  IESIT: 'Ai ieșit din portal.',
  SMS_TRIMIS: 'Dacă numele și numărul sunt corecte, primești un SMS cu codul în câteva minute.',
  CRIPTO: 'Telefonul nu poate genera cheia de siguranță. Folosește alt browser (Chrome).',
}
