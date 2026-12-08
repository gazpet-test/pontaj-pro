// Clientul API Rompetrol Fill&Go — DOAR CITIRE (docs/logistica/ROMPETROL_API.md §3, felia R1).
// Reguli tari:
//  - două operații, fiecare cu calea ei constantă; nu există nicio cale prin care un nume de metodă venit din afară să ajungă în URL;
//    metodele care schimbă limitele cardurilor nu există în acest fișier (test: scripts/rompetrolApi.test.js);
//  - corpul cererii se construiește câmp cu câmp din valori validate; parametrul care reînnoiește cheia nu există;
//  - cheia de autentificare trăiește doar în închiderea unei citiri; nu e întoarsă, nu e scrisă nicăieri;
//  - niciun text venit de la furnizor nu ajunge în erori: EroareRompetrol poartă doar un cod intern (+ errorID filtrat).
// Doar API-uri web standard (fetch, DecompressionStream, atob), ca modulul să ruleze identic în Deno (edge) și în Node (teste, server).

const BAZA = 'https://manager.fillandgo.ro/API/API.svc/'
const CAI = Object.freeze({ __proto__: null, login: 'Login', tranzactii: 'getTransactions' })

export const LIMITE = Object.freeze({
  timeoutMs: 30_000,
  octetiComprimat: 10 * 1024 * 1024,
  octetiDecomprimat: 50 * 1024 * 1024,
  zileInterval: 35,
  pauzeReteaMs: Object.freeze([2_000, 8_000, 30_000]), // reîncercări la getTransactions
  pauzaLoginMs: 30_000,                                // o singură reîncercare la Login
  retryAfterMaxS: 60,
})

// Coduri interne (§7). Mesajul erorii = codul; nimic extern.
export const CODURI = Object.freeze(['config', 'parametri', 'metoda', 'retea', 'retea_login', 'autentificare', 'limita', 'cerere', 'api', 'format'])

export class EroareRompetrol extends Error {
  constructor(cod, errorId = null) {
    super(CODURI.includes(cod) ? cod : 'format')
    this.name = 'EroareRompetrol'
    this.cod = this.message
    this.errorId = typeof errorId === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(errorId) ? errorId : null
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

// Validează fereastra; întoarce un obiect NOU, doar cu cele două câmpuri.
export function fereastraValida(intrare) {
  if (intrare === null || typeof intrare !== 'object' || Array.isArray(intrare)) throw new EroareRompetrol('parametri')
  const chei = Object.keys(intrare)
  if (chei.length !== 2 || !chei.includes('deLa') || !chei.includes('panaLa')) throw new EroareRompetrol('parametri')
  const a = ziValida(intrare.deLa), b = ziValida(intrare.panaLa)
  if (a === null || b === null || a > b) throw new EroareRompetrol('parametri')
  if ((b - a) / 86_400_000 + 1 > LIMITE.zileInterval) throw new EroareRompetrol('parametri')
  return { deLa: intrare.deLa, panaLa: intrare.panaLa }
}

async function citesteCuLimita(flux, limita) {
  const bucati = []
  let total = 0
  const cititor = flux.getReader()
  try {
    for (;;) {
      const { done, value } = await cititor.read()
      if (done) break
      total += value.byteLength
      if (total > limita) { await cititor.cancel().catch(() => {}); throw new EroareRompetrol('format') }
      bucati.push(value)
    }
  } catch (e) {
    if (e instanceof EroareRompetrol) throw e
    throw new EroareRompetrol('format')
  }
  const tot = new Uint8Array(total)
  let p = 0
  for (const b of bucati) { tot.set(b, p); p += b.byteLength }
  return tot
}

// responseCompressed: JSON → GZip → Base64. Orice abatere = 'format'.
export async function decomprima(text, limite = LIMITE) {
  if (typeof text !== 'string' || text.length === 0) throw new EroareRompetrol('format')
  if (text.length > Math.ceil(limite.octetiComprimat / 3) * 4 + 4) throw new EroareRompetrol('format')
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new EroareRompetrol('format')
  let octeti
  try {
    const bin = atob(text)
    octeti = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) octeti[i] = bin.charCodeAt(i)
  } catch (_) { throw new EroareRompetrol('format') }
  const flux = new Blob([octeti]).stream().pipeThrough(new DecompressionStream('gzip'))
  const brut = await citesteCuLimita(flux, limite.octetiDecomprimat)
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(brut))
  } catch (_) { throw new EroareRompetrol('format') }
}

const RE_CHEIE = /^[A-Za-z0-9]{4,12}(-[A-Za-z0-9]{2,12}){2,6}$/
// PRESUPUNERE (specificația furnizorului nu dă forma exactă): cheia vine ca text JSON, ca obiect cu un câmp authKey, sau ca listă cu un astfel de element.
function cheieDinRaspuns(v) {
  if (Array.isArray(v) && v.length === 1) v = v[0]
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const k = Object.keys(v).find(n => n.toLowerCase() === 'authkey')
    v = k ? v[k] : null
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

/**
 * @param {{ user: string, parola: string, fetchFn?: typeof fetch, asteapta?: (ms: number) => Promise<void>, limite?: typeof LIMITE }} cfg
 * Întoarce un obiect cu o singură operație: citesteTranzactii({ deLa, panaLa }) → { randuri }.
 */
export function creeazaClient(cfg) {
  const fetchFn = cfg?.fetchFn ?? globalThis.fetch
  const asteapta = cfg?.asteapta ?? (ms => new Promise(r => setTimeout(r, ms)))
  const limite = cfg?.limite ?? LIMITE
  const user = cfg?.user, parola = cfg?.parola
  const areSecrete = typeof user === 'string' && user.length > 0 && typeof parola === 'string' && parola.length > 0

  // Un apel HTTP. `cheie` e literal în cod (doar 'login' / 'tranzactii'); `corp` e construit de apelantul intern.
  async function apel(cheie, corp) {
    const url = urlOperatie(cheie) // refuză înaintea oricărui apel de rețea
    let raspuns
    try {
      raspuns = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(corp),
        redirect: 'error',
        signal: AbortSignal.timeout(limite.timeoutMs),
      })
    } catch (_) { throw new EroareRompetrol('retea') }
    if (raspuns.redirected || (raspuns.url && raspuns.url !== url)) throw new EroareRompetrol('cerere')
    const st = raspuns.status
    if (st === 401 || st === 403) throw new EroareRompetrol('autentificare')
    if (st === 429) {
      const e = new EroareRompetrol('limita')
      const ra = raspuns.headers?.get?.('retry-after') ?? ''
      e.retryAfterS = /^\d{1,3}$/.test(ra) ? Number(ra) : null
      throw e
    }
    if (st >= 500) throw new EroareRompetrol('retea')
    if (st < 200 || st >= 300) throw new EroareRompetrol('cerere')
    if (!raspuns.body) throw new EroareRompetrol('format')
    let brut
    try { brut = await citesteCuLimita(raspuns.body, limite.octetiComprimat + 4096) }
    catch (e) { if (e instanceof EroareRompetrol) throw e; throw new EroareRompetrol('retea') }
    let json
    try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(brut)) }
    catch (_) { throw new EroareRompetrol('format') }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new EroareRompetrol('format')
    const er = json.error
    if (er !== null && er !== undefined) {
      if (typeof er !== 'object') throw new EroareRompetrol('format')
      const id = er.errorID
      const areEroare = (id !== null && id !== undefined && String(id).trim() !== '' && String(id).trim() !== '0')
        || (typeof er.errorDescription === 'string' && er.errorDescription.trim() !== '')
      // errorDescription NU se citește mai departe: e text extern și poate reflecta parola sau cheia.
      if (areEroare) throw new EroareRompetrol(cheie === 'login' ? 'autentificare' : 'api', typeof id === 'string' || typeof id === 'number' ? String(id).trim() : null)
    }
    return await decomprima(json.responseCompressed, limite)
  }

  async function login() {
    const corp = { user, password: parola }
    try { return cheieDinRaspuns(await apel('login', corp)) }
    catch (e) {
      if (!(e instanceof EroareRompetrol) || e.cod !== 'retea') throw e
      await asteapta(limite.pauzaLoginMs)
      try { return cheieDinRaspuns(await apel('login', corp)) }
      catch (e2) { throw (e2 instanceof EroareRompetrol && e2.cod === 'retea') ? new EroareRompetrol('retea_login') : e2 }
    }
  }

  async function citesteTranzactii(intrare) {
    const f = fereastraValida(intrare)
    if (!areSecrete) throw new EroareRompetrol('config')
    const authKey = await login()
    const corp = { authKey, fromDate: f.deLa, toDate: f.panaLa }
    let limitaFolosita = false
    for (let i = 0; ; i++) {
      try { return { randuri: listaDinRaspuns(await apel('tranzactii', corp)) } }
      catch (e) {
        if (!(e instanceof EroareRompetrol)) throw new EroareRompetrol('format')
        if (e.cod === 'retea' && i < limite.pauzeReteaMs.length) { await asteapta(limite.pauzeReteaMs[i]); continue }
        if (e.cod === 'limita' && !limitaFolosita && e.retryAfterS !== null && e.retryAfterS <= limite.retryAfterMaxS) {
          limitaFolosita = true; i--; await asteapta(e.retryAfterS * 1000); continue
        }
        throw e
      }
    }
  }

  return Object.freeze({ citesteTranzactii })
}
