// Clientul API Rompetrol Fill&Go — DOAR CITIRE (docs/logistica/ROMPETROL_API.md §3, felia R1).
// Reguli tari:
//  - două operații, fiecare cu calea ei constantă; nu există nicio cale prin care un nume de metodă venit din afară să ajungă în URL;
//    metodele care schimbă limitele cardurilor nu există în acest fișier (test: scripts/rompetrolApi.test.js);
//  - corpul cererii se scrie de mână, câmp cu câmp, din texte validate și copiate o singură dată (fără serializarea unui obiect:
//    nici getter-e, nici toJSON moștenit nu-l pot schimba); parametrul care reînnoiește cheia nu există;
//  - cheia de autentificare trăiește doar în închiderea unei citiri; nu e întoarsă, nu e scrisă nicăieri;
//  - niciun text venit de la furnizor nu ajunge în erori: EroareRompetrol poartă doar un cod intern. Identificatorul de eroare al
//    furnizorului se păstrează numai dacă e într-o listă cunoscută (goală până la prima probă reală): forma lui nu dovedește că nu e un secret reflectat.
// Dependențe de încredere: `fetchFn` și `asteapta` sunt cod al apelantului (implicit: fetch-ul platformei). Primesc credențialele și nu
// pot fi constrânse de aici; în producție se folosesc doar cele implicite. Injectarea există pentru teste.
// Doar API-uri web standard (fetch, DecompressionStream, atob), ca modulul să ruleze identic în Deno (edge) și în Node (teste, server).

const BAZA = 'https://manager.fillandgo.ro/API/API.svc/'
const CAI = Object.freeze({ __proto__: null, login: 'login', tranzactii: 'getTransactions' }) // căile din pagina de help a serviciului

export const LIMITE = Object.freeze({
  timeoutMs: 30_000,
  octetiComprimat: 10 * 1024 * 1024,
  octetiDecomprimat: 50 * 1024 * 1024,
  zileInterval: 35,
  pauzeReteaMs: Object.freeze([2_000, 8_000, 30_000]), // reîncercări la getTransactions
  pauzaLoginMs: 30_000,                                // o singură reîncercare la login
  retryAfterMaxS: 60,
})

// Coduri interne (§7). Mesajul erorii = codul; nimic extern.
export const CODURI = Object.freeze(['config', 'parametri', 'metoda', 'retea', 'retea_login', 'autentificare', 'limita', 'cerere', 'api', 'format'])
// Identificatorii de eroare ai furnizorului pe care îi cunoaștem (se completează după prima probă reală, §12.9).
export const ERORI_FURNIZOR_CUNOSCUTE = Object.freeze([])

export class EroareRompetrol extends Error {
  constructor(cod, errorId = null) {
    super(CODURI.includes(cod) ? cod : 'format')
    this.name = 'EroareRompetrol'
    this.cod = this.message
    this.errorId = typeof errorId === 'string' && ERORI_FURNIZOR_CUNOSCUTE.includes(errorId) ? errorId : null
  }
}

// Singurul loc în care se formează un URL. Cheia trebuie să fie EXACT una dintre cheile proprii ale mapei înghețate.
export function urlOperatie(cheie) {
  if (typeof cheie !== 'string' || !Object.hasOwn(CAI, cheie)) throw new EroareRompetrol('metoda')
  return BAZA + CAI[cheie]
}

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/
function ziValida(s) {
  if (typeof s !== 'string') return null
  const m = RE_DATA.exec(s)
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  const d = new Date(t)
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null
  return t
}

// Validează fereastra; întoarce un obiect NOU, înghețat, cu cele două texte citite O SINGURĂ DATĂ (doar proprietăți-valoare proprii, fără getter-e).
export function fereastraValida(intrare) {
  if (intrare === null || typeof intrare !== 'object' || Array.isArray(intrare)) throw new EroareRompetrol('parametri')
  let chei, d1, d2
  try {
    chei = Reflect.ownKeys(intrare)
    d1 = Object.getOwnPropertyDescriptor(intrare, 'deLa')
    d2 = Object.getOwnPropertyDescriptor(intrare, 'panaLa')
  } catch (_) { throw new EroareRompetrol('parametri') }
  if (chei.length !== 2 || !d1 || !d2 || !('value' in d1) || !('value' in d2)) throw new EroareRompetrol('parametri')
  const deLa = d1.value, panaLa = d2.value
  const a = ziValida(deLa), b = ziValida(panaLa)
  if (a === null || b === null || a > b) throw new EroareRompetrol('parametri')
  if ((b - a) / 86_400_000 + 1 > LIMITE.zileInterval) throw new EroareRompetrol('parametri')
  return Object.freeze({ deLa, panaLa })
}

// Limitele pot fi doar STRÂNSE din afară (teste), niciodată lărgite; pauzele și numărul de reîncercări nu se pot schimba.
function limiteValide(l) {
  if (l === undefined || l === null) return LIMITE
  const rez = { ...LIMITE }
  for (const k of ['timeoutMs', 'octetiComprimat', 'octetiDecomprimat']) {
    const d = Object.getOwnPropertyDescriptor(l, k)
    if (!d) continue
    if (!('value' in d) || !Number.isInteger(d.value) || d.value <= 0 || d.value > LIMITE[k]) throw new EroareRompetrol('config')
    rez[k] = d.value
  }
  return Object.freeze(rez)
}

async function citesteCuLimita(flux, limita, codEsec) {
  const bucati = []
  let total = 0
  let cititor
  try { cititor = flux.getReader() } catch (_) { throw new EroareRompetrol(codEsec) }
  for (;;) {
    let pas
    try { pas = await cititor.read() } catch (_) { throw new EroareRompetrol(codEsec) }
    if (pas.done) break
    total += pas.value.byteLength
    if (total > limita) {
      try { cititor.cancel().catch(() => {}) } catch (_) { /* anularea nu se așteaptă: refuzul nu depinde de ea */ }
      throw new EroareRompetrol('format')
    }
    bucati.push(pas.value)
  }
  const tot = new Uint8Array(total)
  let p = 0
  for (const b of bucati) { tot.set(b, p); p += b.byteLength }
  return tot
}

const lungimeBase64 = octeti => Math.ceil(octeti / 3) * 4

// responseCompressed: conținut → GZip → Base64. Întoarce textul UTF-8 decomprimat. Orice abatere = 'format'.
export async function decomprimaText(text, limite = LIMITE) {
  if (typeof text !== 'string' || text.length === 0) throw new EroareRompetrol('format')
  if (text.length > lungimeBase64(limite.octetiComprimat)) throw new EroareRompetrol('format')
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new EroareRompetrol('format')
  let octeti
  try {
    const bin = atob(text)
    if (btoa(bin) !== text) throw new Error('necanonic') // biți de umplutură nenuli
    octeti = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) octeti[i] = bin.charCodeAt(i)
  } catch (_) { throw new EroareRompetrol('format') }
  if (octeti.byteLength > limite.octetiComprimat) throw new EroareRompetrol('format')
  let flux
  try { flux = new Blob([octeti]).stream().pipeThrough(new DecompressionStream('gzip')) } catch (_) { throw new EroareRompetrol('format') }
  const brut = await citesteCuLimita(flux, limite.octetiDecomprimat, 'format')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(brut) } catch (_) { throw new EroareRompetrol('format') }
}

// Metodele de date întorc JSON (getTransactions: listă de obiecte, verificat la proba reală din 11.12.2026).
export async function decomprima(text, limite = LIMITE) {
  const s = await decomprimaText(text, limite)
  try { return JSON.parse(s) } catch (_) { throw new EroareRompetrol('format') }
}

const RE_CHEIE = /^[A-Za-z0-9]{4,12}(-[A-Za-z0-9]{2,12}){2,6}$/
// login întoarce cheia ca TEXT SIMPLU comprimat, nu ca JSON (proba reală 11.12.2026: 36 de octeți, forma 8-4-4-4-12).
// Se acceptă și formele JSON (text, obiect cu authKey, listă cu un element), în caz că furnizorul o schimbă.
function cheieDinText(s) {
  const t = s.trim()
  if (RE_CHEIE.test(t)) return t
  let v
  try { v = JSON.parse(t) } catch (_) { throw new EroareRompetrol('format') }
  return cheieDinRaspuns(v)
}
function cheieDinRaspuns(v) {
  if (Array.isArray(v) && v.length === 1) v = v[0]
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const k = Object.keys(v).filter(n => n.toLowerCase() === 'authkey')
    v = k.length === 1 ? v[k[0]] : null
  }
  if (typeof v !== 'string' || !RE_CHEIE.test(v)) throw new EroareRompetrol('format')
  return v
}

// PRESUPUNERE: lista de tranzacții vine direct ca listă JSON sau ca obiect cu exact o proprietate-listă.
function listaDinRaspuns(v) {
  if (Array.isArray(v)) return v
  if (v && typeof v === 'object') {
    const liste = Object.values(v).filter(Array.isArray)
    if (liste.length === 1) return liste[0]
  }
  throw new EroareRompetrol('format')
}

// JSON.stringify pe un text primitiv nu consultă niciun toJSON; corpul e o concatenare de astfel de texte.
const t = s => JSON.stringify(String(s))
const corpLogin = (user, parola) => `{"user":${t(user)},"password":${t(parola)}}`
const corpTranzactii = (cheie, f) => `{"authKey":${t(cheie)},"fromDate":${t(f.deLa)},"toDate":${t(f.panaLa)}}`

/**
 * @param {{ user: string, parola: string, fetchFn?: typeof fetch, asteapta?: (ms: number) => Promise<void>, limite?: Partial<typeof LIMITE> }} cfg
 * Întoarce un obiect cu o singură operație: citesteTranzactii({ deLa, panaLa }) → { randuri }.
 */
export function creeazaClient(cfg) {
  const fetchFn = cfg?.fetchFn ?? globalThis.fetch
  const asteaptaBrut = cfg?.asteapta ?? (ms => new Promise(r => setTimeout(r, ms)))
  const user = cfg?.user, parola = cfg?.parola
  const areSecrete = typeof user === 'string' && user.length > 0 && typeof parola === 'string' && parola.length > 0
  let limite = null, limiteGresite = false
  try { limite = limiteValide(cfg?.limite) } catch (_) { limiteGresite = true }

  // O pauză care aruncă nu are voie să scoată la suprafață o excepție brută.
  const asteapta = async ms => { try { await asteaptaBrut(ms) } catch (_) { throw new EroareRompetrol('retea') } }

  // Un apel HTTP. `cheie` e literal în cod (doar 'login' / 'tranzactii'); `corp` e text scris de corpLogin / corpTranzactii.
  // Întoarce conținutul decomprimat ca TEXT; fiecare operație îl interpretează (login = text simplu, tranzacții = JSON).
  async function apel(cheie, corp) {
    const url = urlOperatie(cheie) // refuză înaintea oricărui apel de rețea
    let raspuns
    try {
      raspuns = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: corp,
        redirect: 'error',
        signal: AbortSignal.timeout(limite.timeoutMs), // acoperă și citirea corpului
      })
    } catch (_) { throw new EroareRompetrol('retea') }
    let st, ra, flux
    try {
      if (raspuns.redirected || (raspuns.url && raspuns.url !== url)) throw new EroareRompetrol('cerere')
      st = raspuns.status
      ra = raspuns.headers?.get?.('retry-after') ?? ''
      flux = raspuns.body
    } catch (e) { throw e instanceof EroareRompetrol ? e : new EroareRompetrol('format') }
    if (st === 401 || st === 403) throw new EroareRompetrol('autentificare')
    if (st === 429) {
      const e = new EroareRompetrol('limita')
      e.retryAfterS = typeof ra === 'string' && /^\d{1,3}$/.test(ra) ? Number(ra) : null
      throw e
    }
    if (typeof st !== 'number' || st >= 500) throw new EroareRompetrol('retea')
    if (st < 200 || st >= 300) throw new EroareRompetrol('cerere')
    if (!flux) throw new EroareRompetrol('format')
    // corp întrerupt / expirat = rețea (se reîncearcă); corp prea mare = format
    const brut = await citesteCuLimita(flux, lungimeBase64(limite.octetiComprimat) + 4096, 'retea')
    let json
    try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(brut)) }
    catch (_) { throw new EroareRompetrol('format') }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new EroareRompetrol('format')
    const er = json.error
    if (er !== null && er !== undefined) {
      if (typeof er !== 'object' || Array.isArray(er)) throw new EroareRompetrol('format')
      const id = er.errorID
      const idText = typeof id === 'string' ? id.trim() : typeof id === 'number' ? String(id) : ''
      const areEroare = (idText !== '' && idText !== '0') || (typeof er.errorDescription === 'string' && er.errorDescription.trim() !== '')
      // errorDescription NU se citește mai departe: e text extern și poate reflecta parola sau cheia.
      if (areEroare) throw new EroareRompetrol(cheie === 'login' ? 'autentificare' : 'api', idText)
    }
    return await decomprimaText(json.responseCompressed, limite)
  }

  // Reîncercările unui apel: `pauze` = pauzele pentru rețea / 5xx; 429 se reia o singură dată, doar cu Retry-After scurt. Se termină mereu.
  async function cuReincercari(cheie, corp, pauze) {
    let retea = 0, limitaFolosita = false
    for (;;) {
      try { return await apel(cheie, corp) }
      catch (e) {
        if (!(e instanceof EroareRompetrol)) throw new EroareRompetrol('format')
        if (e.cod === 'retea' && retea < pauze.length) { await asteapta(pauze[retea++]); continue }
        if (e.cod === 'limita' && !limitaFolosita && typeof e.retryAfterS === 'number' && e.retryAfterS <= limite.retryAfterMaxS) {
          limitaFolosita = true; await asteapta(e.retryAfterS * 1000); continue
        }
        throw e
      }
    }
  }

  async function citesteTranzactii(intrare) {
    const f = fereastraValida(intrare)
    if (!areSecrete || limiteGresite) throw new EroareRompetrol('config')
    let authKey
    try { authKey = cheieDinText(await cuReincercari('login', corpLogin(user, parola), [limite.pauzaLoginMs])) }
    catch (e) { throw e instanceof EroareRompetrol && e.cod === 'retea' ? new EroareRompetrol('retea_login') : e }
    const text = await cuReincercari('tranzactii', corpTranzactii(authKey, f), limite.pauzeReteaMs)
    let date
    try { date = JSON.parse(text) } catch (_) { throw new EroareRompetrol('format') }
    return { randuri: listaDinRaspuns(date) }
  }

  return Object.freeze({ citesteTranzactii })
}
