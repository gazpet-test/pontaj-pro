// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: „Partajare” din telefon (Android, aplicația instalată), partea paginii, fără React.
// Drumul: meniul Partajare → POST pe /chat/partajare-primire → service worker-ul (public/sw.js) pune fișierele + textul într-un depozit
// local temporar (Cache Storage, un cache pe partajare, id aleator) → 303 spre /chat/partajare?id=<id> → pagina de alegere
// (ChatPartajare.jsx) citește depozitul de aici, omul alege O conversație și apasă Trimite (căile existente ale motorului).
// Numele și limitele sunt ACELEAȘI cu ale service worker-ului (testul de paritate din sw.test.js le compară).
// Siguranța: depozitul se șterge după trimitere, la Renunță, la ieșirea din cont și după o oră; contul logat la partajare e notat în
// depozit (marcajul scris aici de pagină), iar alt cont nu-l vede (se șterge). O partajare folosită (Trimite / Renunță) e notată ÎNAINTEA
// oricărei trimiteri: reîncărcarea paginii nu mai poate trimite a doua oară.
// iPhone-ul nu are „share_target”: nimic de aici nu se arată acolo.
// ════════════════════════════════════════════════════════════════════════════
import { TIPURI_DOCUMENT, MARIME_MAXIMA_DOCUMENT, verificaDocument, imagineCaPoza, formatMarime } from './chatDocumente.js'
import { MARIME_MAXIMA_POZA } from './chatMotor.js'

export const PARTAJARE_PRIMIRE = '/chat/partajare-primire'
export const PARTAJARE_PAGINA = '/chat/partajare'
export const PARTAJARE_DEPOZIT = 'gazpet-partajare-d-'
export const PARTAJARE_CONT = 'gazpet-partajare-cont'
export const PARTAJARE_CHEIE_DATE = '/chat/__partajare/date'
export const PARTAJARE_CHEIE_FISIER = '/chat/__partajare/f/'
export const PARTAJARE_CHEIE_CONT = '/chat/__partajare/cont'
export const PARTAJARE_MAX_FISIERE = 10
export const PARTAJARE_MAX_OCTETI = 26214400
export const PARTAJARE_MAX_TEXT = 4000
export const PARTAJARE_DURATA_MS = 3600000
export const CHEIE_FOLOSITE = 'gazpetChatPartajariFolosite'   // localStorage: { id: momentul folosirii }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// tipurile primite la Partajare (manifestul): documentele agrafei (extensii + tipuri, ca ACCEPT_DOCUMENTE) + orice imagine
export const ACCEPT_PARTAJARE = Object.freeze([
  ...Object.keys(TIPURI_DOCUMENT).map(e => '.' + e),
  ...new Set(Object.values(TIPURI_DOCUMENT)),
  'application/x-zip-compressed',
  'image/*',
])

export const idPartajareValid = id => typeof id === 'string' && UUID.test(id)
const cachesImplicit = () => { try { return globalThis.caches || null } catch { return null } }

/** marcajul contului logat (citit de service worker la partajare); fără Cache Storage = nimic */
export async function marcheazaCont(uid, caches = cachesImplicit()) {
  if (!caches || !idPartajareValid(String(uid || '').toLowerCase())) return false
  try {
    const c = await caches.open(PARTAJARE_CONT)
    await c.put(PARTAJARE_CHEIE_CONT, new Response(JSON.stringify({ cont: String(uid).toLowerCase() }), { headers: { 'content-type': 'application/json' } }))
    return true
  } catch { return false }
}
export async function stergeMarcajCont(caches = cachesImplicit()) {
  if (!caches) return
  try { await caches.delete(PARTAJARE_CONT) } catch { /* nimic */ }
}
/** ieșirea din cont: toate depozitele + marcajul */
export async function stergeToatePartajarile(caches = cachesImplicit()) {
  if (!caches) return
  try {
    for (const n of await caches.keys()) if (n.startsWith(PARTAJARE_DEPOZIT) || n === PARTAJARE_CONT) await caches.delete(n)
  } catch { /* nimic */ }
}
export async function stergePartajare(id, caches = cachesImplicit()) {
  if (!caches || !idPartajareValid(id)) return
  try { await caches.delete(PARTAJARE_DEPOZIT + id) } catch { /* nimic */ }
}

/** o partajare e încă valabilă la `acum`: creată acum mai puțin de o oră (nu din viitor) — aceeași regulă ca în service worker */
export const partajareValabila = (creat, acum) => Number.isSafeInteger(creat) && creat <= acum + 60000 && acum - creat < PARTAJARE_DURATA_MS

/**
 * Citește depozitul unei partajări pentru contul `uid`. Fișierele se copiază în memorie (File), ca trimiterea să nu depindă de depozit.
 * { stare: 'ok', creat, titlu, text, url, fisiere: [{ n, nume, tip, marime, fisier: File | null }], peste }
 * | { stare: 'lipsa' } (id greșit / inexistent / alt cont) | { stare: 'expirat' } | { stare: 'incomplet' } | { stare: 'eroare' } (Cache Storage indisponibil / citire eșuată)
 * Expirat, incomplet, alt cont: depozitul se șterge.
 */
export async function citestePartajare(id, uid, { caches = cachesImplicit(), acum = Date.now() } = {}) {
  if (!idPartajareValid(id)) return { stare: 'lipsa' }
  if (!caches) return { stare: 'eroare' }
  const nume = PARTAJARE_DEPOZIT + id
  try {
    if (!(await caches.has(nume))) return { stare: 'lipsa' }
    const c = await caches.open(nume)
    const r = await c.match(PARTAJARE_CHEIE_DATE)
    const d = r ? await r.json() : null
    const sterge = async stare => { await caches.delete(nume).catch(() => {}); return { stare } }
    if (!d || typeof d !== 'object' || d.v !== 1) return sterge('incomplet')
    if (!partajareValabila(d.creat, acum)) return sterge('expirat')
    // contul de la partajare (dacă era cunoscut) trebuie să fie cel logat acum; altfel nu se arată nimic (și nu se spune de ce)
    if (d.cont != null && String(d.cont).toLowerCase() !== String(uid || '').toLowerCase()) return sterge('lipsa')
    if (d.complet !== true || !Array.isArray(d.fisiere)) return sterge('incomplet')
    const fisiere = []
    for (const el of d.fisiere.slice(0, PARTAJARE_MAX_FISIERE)) {
      const marime = Number(el?.marime)
      const x = { n: Number(el?.n), nume: String(el?.nume ?? ''), tip: String(el?.tip ?? ''), marime: Number.isFinite(marime) ? marime : 0, fisier: null }
      if (el?.salvat === true) {
        const rf = await c.match(PARTAJARE_CHEIE_FISIER + x.n)
        if (rf) x.fisier = new File([await rf.arrayBuffer()], x.nume, { type: x.tip })
      }
      fisiere.push(x)
    }
    const text = v => (typeof v === 'string' ? v.slice(0, PARTAJARE_MAX_TEXT) : '')
    return { stare: 'ok', creat: d.creat, titlu: text(d.titlu), text: text(d.text), url: text(d.url), fisiere, peste: Number.isSafeInteger(d.peste) && d.peste > 0 ? d.peste : 0 }
  } catch { return { stare: 'eroare' } }
}

/**
 * Textul de propus în câmpul mesajului: titlul, textul și linkul partajate, fără repetări (Android pune des linkul și în „text”, iar
 * titlul paginii și la început). O bucată cuprinsă în alta se scoate; ordinea rămâne titlu, text, link.
 */
export function textPropus({ titlu, text, url } = {}) {
  const parti = []
  for (const p of [titlu, text, url].map(x => String(x ?? '').trim()).filter(Boolean)) {
    if (parti.some(q => q.includes(p))) continue
    for (let i = parti.length - 1; i >= 0; i--) if (p.includes(parti[i])) parti.splice(i, 1)
    parti.push(p)
  }
  return parti.join('\n')
}

/**
 * Ce se poate trimite din fișierul primit (verificările sincrone, aceleași ca la agrafă): o imagine → poză (max. 8 MB),
 * altfel document din lista pozitivă (max. 25 MB). { ok, fel: 'poza' | 'document', fisier, motiv }
 */
export function clasificaFisier(el, { docSuport = null } = {}) {
  if (!el?.fisier) {
    if (el?.marime > PARTAJARE_MAX_OCTETI) return { ok: false, motiv: `Fișierul e prea mare (${formatMarime(el.marime)}); se pot trimite cel mult 25 MB.` }
    if (!(el?.marime > 0)) return { ok: false, motiv: 'Fișierul e gol.' }
    return { ok: false, motiv: 'Fișierul nu a ajuns întreg; partajează-l din nou.' }
  }
  const poza = imagineCaPoza(el.fisier)
  if (poza) {
    if (poza.size > MARIME_MAXIMA_POZA) return { ok: false, motiv: 'Imaginea e prea mare (max. 8 MB).' }
    return { ok: true, fel: 'poza', fisier: poza }
  }
  const v = verificaDocument(el.fisier)
  if (!v.ok) return v
  if (docSuport === false) return { ok: false, motiv: 'Documentele nu sunt încă disponibile.' }
  if (v.marime > MARIME_MAXIMA_DOCUMENT) return { ok: false, motiv: 'Fișierul e prea mare (max. 25 MB).' }
  return { ok: true, fel: 'document', fisier: el.fisier }
}

// ─── partajările folosite (Trimite / Renunță): notate ÎNAINTEA trimiterii, ca reîncărcarea să nu retrimită ───
const folositeInMemorie = new Set()           // fără localStorage: cel puțin cât e deschisă pagina
const stocareImplicita = () => { try { return globalThis.localStorage || null } catch { return null } }
function citesteFolosite(stocare) {
  try { const o = JSON.parse(stocare?.getItem(CHEIE_FOLOSITE) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {} } catch { return {} }
}
/** notează partajarea ca folosită; true = notată și pe dispozitiv (rezistă la reîncărcare) */
export function marcheazaFolosita(id, { stocare = stocareImplicita(), acum = Date.now() } = {}) {
  let ok = false
  if (stocare) {
    try {
      const o = citesteFolosite(stocare)
      for (const k of Object.keys(o)) if (!(Number.isFinite(o[k]) && acum - o[k] < 2 * PARTAJARE_DURATA_MS)) delete o[k]   // după 2 ore nu mai contează
      o[id] = acum
      stocare.setItem(CHEIE_FOLOSITE, JSON.stringify(o))
      ok = citesteFolosite(stocare)[id] === acum
    } catch { ok = false }
  }
  if (!ok) folositeInMemorie.add(id)       // stocarea refuză (navigare privată): plasa rămâne cât e deschisă pagina
  return ok
}
export const eFolosita = (id, stocare = stocareImplicita()) => folositeInMemorie.has(id) || Object.prototype.hasOwnProperty.call(citesteFolosite(stocare), id)
