// Pagina QR — „Rezervor șantier”, r9 (Jakarinos r8, varianta B aprobată de owner 07.12.2026): registrul cheilor cererii PE TELEFON.
// Starea cheii fiecărui utilaj (vezi qrCerere.js: cheie, în zbor, nesigur, încheiată, rezultat, cantitățile trimise) stă în localStorage,
// ca după reîncărcarea / remontarea paginii ACEEAȘI alimentare să plece tot cu cheia ei (serverul deduplică doar după cheie) și o cheie
// încheiată să fie uitată tot DOAR de cele două butoane explicite („+ Altă alimentare” / „Am mai alimentat o dată”).
//
// Ce NU se scrie pe telefon (fără date personale): PIN-ul, numele șoferului, mesajul serverului cu numele, poza, orele / km.
// Semnătura unei trimiteri (conține PIN-ul și poza) rămâne doar în memoria paginii; în localStorage ajunge în locul ei un jeton
// ALEATOR (UUID), legat de semnătură doar în memoria acestei instanțe a paginii. După reîncărcare jetoanele vechi nu se mai potrivesc
// cu nicio semnătură → comparațiile pe semnătură devin doar mai prudente (cheia ținută, „cel mai probabil” poate dispărea), niciodată
// mai permisive: cheia încheiată / nesigură / în zbor se ține indiferent de semnătură (cheiaCererii).
//
// localStorage indisponibil, plin sau cu o intrare coruptă → memoria paginii (comportamentul de dinainte), fără excepții spre pagină (L18).
// Expirare: 12 ore de la ultima schimbare a intrării (după aceea o trimitere e oricum altă alimentare); curățare la fiecare scriere.
import { uuidNou } from './qrCerere.js'

export const PREFIX_CHEIE = 'gazpet.qr.rezervor.cheie.v1:'
export const EXPIRARE_MS = 12 * 60 * 60 * 1000
export const MAX_INTRARI = 50
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_TRIMISE = 200
const MAX_TEXT = 500

/** localStorage-ul paginii, dacă se poate folosi (citire + scriere de probă); altfel null (navigare privată, blocat, lipsă). */
export function stocareLocala(w = globalThis.window) {
  try {
    const s = w?.localStorage
    if (!s) return null
    const proba = PREFIX_CHEIE + 'proba'
    s.setItem(proba, '1'); s.removeItem(proba)
    return s
  } catch { return null }
}

/** Starea ține cheia (cheiaCererii n-o schimbă singură): încheiată pe server, rezultat necunoscut sau trimitere în zbor. */
export const tineCheia = s => !!s && (s.incheiata === true || s.nesigur === true || (s.inZbor || 0) > 0)

const esteObiect = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const textScurt = x => typeof x === 'string' && x.length <= MAX_TEXT
const intreg = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max

/**
 * Rezultatul de succes păstrat pe telefon = doar ce nu e personal (listă albă); fără sofer_nume și fără message (conține numele).
 * null = nu e un succes valid (pagina tratează la citire o intrare cu rezultat nevalid ca fiind coruptă).
 */
export function rezultatPastrat(r) {
  if (!esteObiect(r) || r.success !== true || !intreg(r.alimentare_id, 1, Number.MAX_SAFE_INTEGER)) return null
  const p = { success: true, alimentare_id: r.alimentare_id }
  if (Number.isFinite(r.cantitate_litri)) p.cantitate_litri = r.cantitate_litri
  for (const c of ['utilaj', 'statie', 'bon_mode', 'bon_comun_cod', 'sursa']) if (textScurt(r[c])) p[c] = r[c]
  if (typeof r.deja === 'boolean') p.deja = r.deja
  return p
}

/** Rezultatul citit de pe telefon: aceeași listă albă, exact (orice câmp în plus sau de alt tip = corupt → null). */
function rezultatCitit(r) {
  if (!esteObiect(r)) return null
  const p = rezultatPastrat(r)
  if (!p) return null
  for (const k of Object.keys(r)) if (!(k in p)) return null
  return p
}

/**
 * Intrarea din localStorage → starea cheii (cu jetoane în loc de semnături) sau un motiv: 'expirat' | 'corupt'.
 * Validare strictă, pe lista albă a câmpurilor (L18: o intrare pe jumătate citibilă nu e „gol”, dar nici nu se folosește — corupt).
 */
export function citesteIntrarea(brut, utilajId, acum) {
  let o
  try { o = JSON.parse(brut) } catch { return 'corupt' }
  if (!esteObiect(o) || o.v !== 1 || o.utilaj !== String(utilajId) || o.sursa !== 'oscar') return 'corupt'
  if (!Number.isFinite(o.ora) || !Number.isFinite(o.creat) || o.creat > o.ora) return 'corupt'
  if (!Number.isFinite(acum)) return 'corupt'
  // „a expirat” pe momentul exact; o oră din viitor (ceasul telefonului dat înapoi) peste fereastră = nu ne putem baza pe ea
  if (acum - o.ora > EXPIRARE_MS || o.ora - acum > EXPIRARE_MS) return 'expirat'
  if (typeof o.cheie !== 'string' || !RE_UUID.test(o.cheie)) return 'corupt'
  if (o.semnatura !== null && !(typeof o.semnatura === 'string' && RE_UUID.test(o.semnatura))) return 'corupt'
  if (!intreg(o.inZbor, 0, 1000) || typeof o.nesigur !== 'boolean' || typeof o.incheiata !== 'boolean') return 'corupt'
  if (o.mesaj !== null && !textScurt(o.mesaj)) return 'corupt'
  let rezultat = null
  if (o.rezultat !== null) {
    rezultat = rezultatCitit(o.rezultat)
    if (!rezultat || !o.incheiata) return 'corupt'   // un rezultat există doar pe o cheie încheiată (terminaTrimiterea)
  }
  if (!esteObiect(o.trimise)) return 'corupt'
  const chei = Object.keys(o.trimise)
  if (chei.length > MAX_TRIMISE) return 'corupt'
  const trimise = {}
  for (const k of chei) {
    if (!RE_UUID.test(k) || !Number.isFinite(o.trimise[k])) return 'corupt'
    trimise[k] = o.trimise[k]
  }
  if (!Array.isArray(o.alte) || o.alte.length > MAX_TRIMISE || o.alte.some(a => typeof a !== 'string' || !RE_UUID.test(a))) return 'corupt'
  return {
    stare: { cheie: o.cheie, semnatura: o.semnatura, inZbor: o.inZbor, nesigur: o.nesigur, incheiata: o.incheiata, rezultat, mesaj: o.mesaj, trimise, alte: [...o.alte] },
    creat: o.creat, ora: o.ora,
  }
}

/**
 * Registrul cheilor (pe utilaj), cu forma unui Map pentru pagină: get(id) / set(id, stare) / delete(id). Nu aruncă niciodată.
 *   get   = intrarea din localStorage dacă e validă (poate fi scrisă de altă instanță a paginii: o trimitere pornită înainte de remontare,
 *           alt tab); lipsă = null (eliberată / expirată în altă parte); localStorage nefolosibil / intrare coruptă = memoria paginii.
 *   set   = memoria + localStorage; dacă scrierea pică (plin, blocat), memoria devine sursa pentru utilaj în această instanță și intrarea
 *           veche se scoate din localStorage (să nu rămână una învechită).
 *   delete = la fel, pentru eliberarea explicită a cheii.
 */
export function creeazaRegistruChei({ stocare = null, acum = () => Date.now(), gen = uuidNou } = {}) {
  const mem = new Map()            // utilaj → { stare, autoritar, creat }
  const jeton = new Map()          // semnătură (doar în memorie) → jeton aleator
  const semnatura = new Map()      // jeton → semnătură (doar pentru jetoanele acestei instanțe)
  const cheieStocare = id => PREFIX_CHEIE + String(id)
  const jetonPentru = s => {
    if (typeof s !== 'string') return null
    // jeton deja (citit din localStorage, al altei instanțe): rămâne așa; o semnătură e un tablou JSON („[…”), niciodată un UUID
    if (RE_UUID.test(s)) return s
    let j = jeton.get(s)
    if (!j) { j = gen(); jeton.set(s, j); semnatura.set(j, s) }
    return j
  }
  const inapoi = j => (semnatura.has(j) ? semnatura.get(j) : j)
  const sterge = k => { try { stocare.removeItem(k) } catch { /* nimic de făcut */ } }

  function curata(t) {
    try {
      const libere = []
      let tinute = 0
      for (let i = stocare.length - 1; i >= 0; i--) {
        const k = stocare.key(i)
        if (typeof k !== 'string' || !k.startsWith(PREFIX_CHEIE)) continue
        const id = k.slice(PREFIX_CHEIE.length)
        const r = citesteIntrarea(stocare.getItem(k), id, t)
        if (typeof r === 'string') { sterge(k); continue }
        // r9b (Jakarinos r9 #1): o intrare care ȚINE o cheie (încheiată / nesigură / în zbor) nu se scoate decât la expirare;
        // plafonul scoate doar intrările care nu mai țin nimic (după reîncărcare oricum dau cheie nouă)
        if (!tineCheia(r.stare)) libere.push({ k, ora: r.ora })
        else tinute++
      }
      const peste = libere.length + tinute - MAX_INTRARI
      if (peste > 0) libere.sort((a, b) => a.ora - b.ora).slice(0, peste).forEach(v => sterge(v.k))
    } catch { /* curățarea e doar întreținere */ }
  }

  function get(id) {
    const m = mem.get(String(id))
    if (m?.autoritar || !stocare) return m?.stare ?? null
    let brut
    try { brut = stocare.getItem(cheieStocare(id)) } catch { return m?.stare ?? null }
    if (brut == null) return null
    const r = citesteIntrarea(brut, id, acum())
    if (r === 'expirat') { sterge(cheieStocare(id)); mem.delete(String(id)); return null }
    // r9b (Jakarinos r9 #2): coruptă → memoria devine sursa pentru utilaj în această instanță (și la citirile următoare, nu doar la prima)
    if (r === 'corupt') { sterge(cheieStocare(id)); if (m) mem.set(String(id), { ...m, autoritar: true }); return m?.stare ?? null }
    const s = r.stare
    const trimise = {}
    for (const [j, l] of Object.entries(s.trimise)) trimise[inapoi(j)] = l
    // același succes deja văzut de această instanță: păstrează răspunsul întreg din memorie (cu mesajul serverului), nu doar lista albă
    const rm = m?.stare?.cheie === s.cheie ? m.stare.rezultat : null
    const rezultat = s.rezultat && rm && rm.alimentare_id === s.rezultat.alimentare_id ? rm : s.rezultat
    const stare = { ...s, semnatura: s.semnatura === null ? null : inapoi(s.semnatura), trimise, alte: s.alte.map(inapoi), rezultat }
    mem.set(String(id), { stare, autoritar: false, creat: r.creat })
    return stare
  }

  function set(id, stare) {
    if (stare == null) return del(id)
    const k = String(id)
    const anterior = mem.get(k)
    const t = acum()
    // aceeași cheie = aceeași intrare (păstrează momentul creării); cheie nouă = intrare nouă
    const creat = anterior?.stare?.cheie === stare.cheie && Number.isFinite(anterior?.creat) ? anterior.creat : t
    mem.set(k, { stare, autoritar: true, creat })
    if (!stocare) return
    try {
      // r9b (Jakarinos r9 #3): jetoanele altor instanțe (UUID-uri; o semnătură nu e niciodată UUID) nu se mai potrivesc cu nimic, deci se
      // comasează câte unul pe (litri, refuzat cu CERERE_ALTA): „posibile” și „rămase” din rezultatIncheiat rămân exact aceleași, iar lista
      // nu mai crește cu fiecare reîncărcare. „alte” păstrează doar jetoanele din „trimise” (singurele pe care le citește rezultatIncheiat).
      const alteSet = new Set(stare.alte || [])
      const reprezentant = new Set()
      const trimise = {}, alte = []
      for (const [s, l] of Object.entries(stare.trimise || {})) {
        if (!Number.isFinite(l)) continue
        const exclus = alteSet.has(s)
        if (RE_UUID.test(s)) {
          const c = `${l}|${exclus}`
          if (reprezentant.has(c)) continue
          reprezentant.add(c)
        }
        const j = jetonPentru(s)
        trimise[j] = l
        if (exclus) alte.push(j)
      }
      const intrare = {
        v: 1, utilaj: k, sursa: 'oscar', cheie: stare.cheie,
        semnatura: stare.semnatura == null ? null : jetonPentru(stare.semnatura),
        inZbor: stare.inZbor || 0, nesigur: stare.nesigur === true, incheiata: stare.incheiata === true,
        rezultat: stare.rezultat == null ? null : rezultatPastrat(stare.rezultat),
        mesaj: textScurt(stare.mesaj) ? stare.mesaj : null,
        trimise, alte,
        creat: Math.min(creat, t), ora: t,
      }
      // ce se scrie trebuie să se poată citi înapoi (altfel memoria rămâne sursa, iar intrarea veche se scoate)
      const brut = JSON.stringify(intrare)
      if (typeof citesteIntrarea(brut, k, t) === 'string') throw new Error('intrare nevalidă')
      stocare.setItem(cheieStocare(k), brut)
      mem.set(k, { stare, autoritar: false, creat: intrare.creat })
      curata(t)
    } catch {
      // memoria rămâne sursa în această instanță; pentru celelalte (alt tab, pagina de după reîncărcare): o stare care ține cheia lasă
      // intrarea veche (aceeași cheie, ținută — mai prudent decât nimic); una care nu mai ține nimic o scoate (r9b, Jakarinos r9)
      if (!tineCheia(stare)) sterge(cheieStocare(k))
    }
  }

  function del(id) {
    const k = String(id)
    mem.set(k, { stare: null, autoritar: true, creat: null })
    if (!stocare) return
    try { stocare.removeItem(cheieStocare(k)); mem.delete(k) } catch { /* memoria (null) rămâne sursa în această instanță */ }
  }

  return { get, set, delete: del }
}
